from datetime import timedelta
from typing import Optional
from fastapi import Cookie, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.models import Employee, UserRole
from app.core.clock import utc_now
from app.core.security import decode_token, ACCESS_TOKEN_COOKIE

_CRED_EXC = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Nicht authentifiziert. Bitte anmelden.",
)

# Wie oft last_seen_at höchstens neu geschrieben wird — verhindert einen DB-Write
# bei jeder einzelnen Anfrage (SQLite hat nur einen Writer), reicht aber locker,
# um den Online-Status im Frontend aktuell zu halten.
_LAST_SEEN_UPDATE_INTERVAL = timedelta(seconds=30)


def get_current_user(
    access_token: Optional[str] = Cookie(default=None, alias=ACCESS_TOKEN_COOKIE),
    db: Session = Depends(get_db),
) -> Employee:
    if not access_token:
        raise _CRED_EXC
    payload = decode_token(access_token)
    if not payload:
        raise _CRED_EXC
    user_id = payload.get("sub")
    if not user_id:
        raise _CRED_EXC
    user = db.get(Employee, int(user_id))
    if not user or not user.is_active:
        raise _CRED_EXC
    # Nach Logout oder Passwortwechsel ist die Version hochgezählt
    if payload.get("ver", 0) != user.token_version:
        raise _CRED_EXC

    now = utc_now()
    if user.last_seen_at is None or now - user.last_seen_at > _LAST_SEEN_UPDATE_INTERVAL:
        user.last_seen_at = now
        db.commit()

    return user


def require_planner(current_user: Employee = Depends(get_current_user)) -> Employee:
    if current_user.role not in (UserRole.ADMIN, UserRole.PLANNER):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Nur Planer und Administratoren haben Zugriff.",
        )
    return current_user


def require_admin(current_user: Employee = Depends(get_current_user)) -> Employee:
    if current_user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Nur Administratoren haben Zugriff.",
        )
    return current_user


def ensure_self_or_planner(
    current_user: Employee, target_employee_id: int,
    detail: str = "Kein Zugriff auf Daten anderer Mitarbeiter.",
) -> None:
    """Mitarbeiter (RESOURCE) dürfen nur ihre eigenen Daten sehen/verwalten;
    Planer und Admins dürfen das für jeden Mitarbeiter."""
    if current_user.role == UserRole.RESOURCE and current_user.id != target_employee_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def ensure_may_manage(current_user: Employee, target: Employee) -> None:
    """Admin-Konten darf nur ein Admin ändern oder deaktivieren — sonst könnte
    ein Planer einen Admin aussperren oder dessen E-Mail umbiegen."""
    if target.role == UserRole.ADMIN and current_user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Nur Administratoren dürfen Administrator-Konten ändern.",
        )
