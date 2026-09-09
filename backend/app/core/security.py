import bcrypt
from datetime import datetime, timedelta, timezone
from typing import Optional

# PyJWT statt python-jose: Letzteres hatte seinen letzten Release 2021 und
# signiert hier die Login-Tokens — für eine sicherheitsrelevante Abhängigkeit
# ein schlechter Zustand. PyJWT wird gepflegt und die API ist deckungsgleich.
import jwt
from jwt import InvalidTokenError

from app.core.config import settings

# Name des httpOnly-Cookies, in dem das JWT liegt (statt im localStorage, siehe
# auth.py/deps.py) — schützt den Token vor Auslesen durch injizierten JS-Code (XSS).
ACCESS_TOKEN_COOKIE = "access_token"


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode(), hashed.encode())


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def create_access_token(data: dict) -> str:
    payload = data.copy()
    payload["exp"] = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_expire_minutes)
    return jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)


def decode_token(token: str) -> Optional[dict]:
    # InvalidTokenError ist die gemeinsame Basisklasse aller PyJWT-Fehler,
    # inklusive abgelaufener Signatur — ein abgelaufenes Token führt damit wie
    # zuvor zu None und nicht zu einem 500er.
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
    except InvalidTokenError:
        return None
