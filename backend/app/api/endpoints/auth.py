from datetime import datetime, timedelta
from typing import List, Optional
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core import rate_limit
from app.core.clock import utc_now
from app.core.config import settings
from app.db.database import get_db
from app.models.models import Employee, UserRole, GermanState, EmployeeCountry
from app.core.security import verify_password, hash_password, create_access_token, decode_token, ACCESS_TOKEN_COOKIE
from app.core.audit import audit, employee_label
from app.core.deps import get_current_user, require_admin

router = APIRouter()

# Nutzer gilt als "online", wenn seine letzte authentifizierte Anfrage nicht
# länger als diese Zeitspanne zurückliegt (siehe get_current_user).
ONLINE_THRESHOLD = timedelta(minutes=2)


class LoginResult(BaseModel):
    status: str = "ok"


class UserMe(BaseModel):
    id: int
    first_name: str
    last_name: str
    email: str
    role: UserRole
    department_id: Optional[int] = None
    country_code: EmployeeCountry = EmployeeCountry.DE
    german_state: Optional[GermanState] = None
    model_config = {"from_attributes": True}


class OnlineUserRead(BaseModel):
    id: int
    first_name: str
    last_name: str
    role: UserRole
    last_seen_at: Optional[datetime]
    model_config = {"from_attributes": True}


class SetPasswordRequest(BaseModel):
    employee_id: int
    new_password: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


def _validate_password_strength(password: str) -> None:
    if (
        len(password) < 8
        or not any(c.isalpha() for c in password)
        or not any(c.isdigit() for c in password)
    ):
        raise HTTPException(
            422,
            "Passwort muss mindestens 8 Zeichen lang sein und Buchstaben "
            "und Zahlen enthalten.",
        )


@router.post("/login", response_model=LoginResult)
def login(
    request: Request,
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    # Schlüssel aus Absender-IP *und* E-Mail: Eine gemeinsame Firmen-IP soll
    # nicht dazu führen, dass Fehlversuche einer Person alle anderen aussperren.
    client_ip = request.client.host if request.client else "unbekannt"
    limit_key = f"{client_ip}|{form_data.username.strip().lower()}"

    gesperrt_fuer = rate_limit.seconds_until_unblocked(limit_key)
    if gesperrt_fuer:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                "Zu viele fehlgeschlagene Anmeldeversuche. Bitte "
                f"{gesperrt_fuer} Sekunden warten."
            ),
            headers={"Retry-After": str(gesperrt_fuer)},
        )

    # E-Mail-Adressen sind case-insensitiv; gespeichert ist, was beim Anlegen
    # getippt wurde ("Tobias.Schmidt@..."), angemeldet wird oft kleingeschrieben.
    email = form_data.username.strip().lower()
    user = db.query(Employee).filter(func.lower(Employee.email) == email).first()
    if not user or not user.password_hash or not verify_password(
        form_data.password, user.password_hash
    ):
        # Bewusst eine gemeinsame Meldung für "Konto unbekannt" und "Passwort
        # falsch", damit sich über die Anmeldung nicht herausfinden lässt,
        # welche E-Mail-Adressen existieren.
        rate_limit.register_failure(limit_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Ungültige E-Mail oder Passwort.",
        )

    rate_limit.reset(limit_key)
    _set_login_cookie(response, user)
    return LoginResult()


def _set_login_cookie(response: Response, user: Employee) -> None:
    token = create_access_token({"sub": str(user.id), "role": user.role, "ver": user.token_version})
    # httpOnly-Cookie statt Token im Response-Body: JS (und damit ein XSS-
    # Payload) kann das Token so nicht auslesen. SameSite=lax reicht als
    # CSRF-Schutz, weil Frontend und API über denselben Reverse Proxy unter
    # derselben Origin laufen (proxy/Caddyfile, client.ts).
    response.set_cookie(
        key=ACCESS_TOKEN_COOKIE,
        value=token,
        httponly=True,
        samesite="lax",
        # Beim Docker-/Linux-Betrieb steht Caddy mit HTTPS davor, dort auf
        # true (COOKIE_SECURE in docker-compose.yml). Default aus, damit ein
        # reiner HTTP-Zugriff im LAN nicht stillschweigend das Login bricht.
        secure=settings.cookie_secure,
        max_age=settings.access_token_expire_minutes * 60,
        path="/",
    )


@router.post("/logout", status_code=204)
def logout(
    response: Response,
    access_token: Optional[str] = Cookie(default=None, alias=ACCESS_TOKEN_COOKIE),
    db: Session = Depends(get_db),
):
    # Cookie löschen genügt nicht: Ein kopiertes Token bliebe bis zum Ablauf
    # gültig. Hochzählen der Version widerruft es — und damit bewusst auch
    # die Sitzungen dieses Kontos auf anderen Geräten.
    payload = decode_token(access_token) if access_token else None
    user = db.get(Employee, int(payload["sub"])) if payload and payload.get("sub") else None
    if user and payload.get("ver", 0) == user.token_version:
        user.token_version += 1
        db.commit()
    response.delete_cookie(key=ACCESS_TOKEN_COOKIE, path="/")


@router.get("/me", response_model=UserMe)
def get_me(current_user: Employee = Depends(get_current_user)):
    return current_user


@router.get("/online-users", response_model=List[OnlineUserRead])
def get_online_users(
    _: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cutoff = utc_now() - ONLINE_THRESHOLD
    return (
        db.query(Employee)
        .filter(
            Employee.is_active.is_(True),
            Employee.last_seen_at.isnot(None),
            Employee.last_seen_at >= cutoff,
        )
        .order_by(Employee.first_name, Employee.last_name)
        .all()
    )


@router.post("/set-password", status_code=204)
def set_password(
    data: SetPasswordRequest,
    admin: Employee = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin setzt das Passwort eines beliebigen Mitarbeiters."""
    user = db.get(Employee, data.employee_id)
    if not user:
        raise HTTPException(404, "Mitarbeiter nicht gefunden")
    _validate_password_strength(data.new_password)
    user.password_hash = hash_password(data.new_password)
    user.token_version += 1
    audit(db, admin, "PASSWORD_RESET", employee_label(user))
    db.commit()


@router.post("/change-password", status_code=204)
def change_password(
    data: ChangePasswordRequest,
    response: Response,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Eingeloggter Nutzer ändert sein eigenes Passwort."""
    if not current_user.password_hash:
        raise HTTPException(400, "Kein Passwort gesetzt. Bitte Administrator kontaktieren.")
    if not verify_password(data.current_password, current_user.password_hash):
        raise HTTPException(400, "Aktuelles Passwort ist falsch.")
    _validate_password_strength(data.new_password)
    current_user.password_hash = hash_password(data.new_password)
    # Andere Sitzungen (z. B. mit dem alten Passwort auf fremdem Rechner)
    # abmelden, die aktuelle mit neuem Token weiterführen.
    current_user.token_version += 1
    db.commit()
    _set_login_cookie(response, current_user)
