from datetime import datetime, timedelta
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.models import Employee, UserRole
from app.core.security import decode_token

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

_CRED_EXC = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Nicht authentifiziert. Bitte anmelden.",
    headers={"WWW-Authenticate": "Bearer"},
)

# Wie oft last_seen_at höchstens neu geschrieben wird — verhindert einen DB-Write
# bei jeder einzelnen Anfrage (SQLite hat nur einen Writer), reicht aber locker,
# um den Online-Status im Frontend aktuell zu halten.
_LAST_SEEN_UPDATE_INTERVAL = timedelta(seconds=30)


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> Employee:
    payload = decode_token(token)
    if not payload:
        raise _CRED_EXC
    user_id = payload.get("sub")
    if not user_id:
        raise _CRED_EXC
    user = db.get(Employee, int(user_id))
    if not user or not user.is_active:
        raise _CRED_EXC

    now = datetime.utcnow()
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
