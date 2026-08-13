from datetime import datetime, timedelta
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.database import get_db
from app.models.models import Employee, UserRole, GermanState, EmployeeCountry
from app.core.security import verify_password, hash_password, create_access_token, ACCESS_TOKEN_COOKIE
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
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    user = db.query(Employee).filter(Employee.email == form_data.username).first()
    if not user or not user.password_hash:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Ungültige E-Mail oder Passwort.",
        )
    if not verify_password(form_data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Ungültige E-Mail oder Passwort.",
        )
    token = create_access_token({"sub": str(user.id), "role": user.role})
    # httpOnly-Cookie statt Token im Response-Body: JS (und damit ein XSS-
    # Payload) kann das Token so nicht auslesen. SameSite=lax reicht als
    # CSRF-Schutz, weil Frontend/Backend dieselbe Origin (Hostname) nutzen,
    # nur auf unterschiedlichen Ports (siehe client.ts/DEPLOYMENT.md).
    response.set_cookie(
        key=ACCESS_TOKEN_COOKIE,
        value=token,
        httponly=True,
        samesite="lax",
        secure=False,  # App läuft laut Lastenheft bewusst nur über HTTP im LAN
        max_age=settings.access_token_expire_minutes * 60,
        path="/",
    )
    return LoginResult()


@router.post("/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(key=ACCESS_TOKEN_COOKIE, path="/")


@router.get("/me", response_model=UserMe)
def get_me(current_user: Employee = Depends(get_current_user)):
    return current_user


@router.get("/online-users", response_model=List[OnlineUserRead])
def get_online_users(
    _: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cutoff = datetime.utcnow() - ONLINE_THRESHOLD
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
    _admin: Employee = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin setzt das Passwort eines beliebigen Mitarbeiters."""
    user = db.get(Employee, data.employee_id)
    if not user:
        raise HTTPException(404, "Mitarbeiter nicht gefunden")
    _validate_password_strength(data.new_password)
    user.password_hash = hash_password(data.new_password)
    db.commit()


@router.post("/change-password", status_code=204)
def change_password(
    data: ChangePasswordRequest,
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
    db.commit()
