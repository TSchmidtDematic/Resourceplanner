import os
import secrets
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_INSECURE_DEFAULT = "change-me-in-production"
# Fällt nur dann zum Einsatz, wenn weder .env noch Umgebungsvariable einen
# SECRET_KEY setzen (siehe DEPLOYMENT.md 4.3) — hier auf keinen Fall den
# bekannten Default-String signieren lassen, sonst kann jeder gültige
# Login-Tokens fälschen.
_FALLBACK_SECRET_FILE = Path(__file__).resolve().parent.parent.parent / ".runtime_secret_key"


class Settings(BaseSettings):
    app_name: str = "Resource Planner"
    database_url: str = "sqlite:///./resource_planner.db"
    secret_key: str = _INSECURE_DEFAULT
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 600
    # Kommagetrennte Liste fester Origins (z. B. "http://192.168.1.50,http://resourceplanner")
    # — wenn gesetzt, wird NUR diese Liste erlaubt statt der weiten LAN-Regex
    # in main.py. Beim Betrieb hinter dem Reverse Proxy (proxy/Caddyfile) sind
    # Frontend und API dieselbe Origin, dann wird CORS gar nicht gebraucht.
    allowed_origins: str = ""

    # Secure-Flag des Login-Cookies. Muss aus sein, solange die App über
    # einfaches HTTP erreichbar ist (sonst schickt der Browser das Cookie nie
    # mit), und an, sobald HTTPS davor steht — beim Docker-Weg also immer,
    # dort per COOKIE_SECURE=true in docker-compose.yml gesetzt.
    cookie_secure: bool = False

    # Zeitzone für alles, was Menschen sehen: der Backup-Scheduler und die
    # Zeitstempel in Backup-Dateinamen (app/core/clock.py). Default kommt aus
    # TZ, damit Container-Systemzeit und App-Zeit dieselbe Quelle haben — ohne
    # das liefe ein Linux-Container in UTC, während Windows lokale Zeit nutzt.
    timezone: str = os.environ.get("TZ") or "Europe/Berlin"

    model_config = SettingsConfigDict(env_file=".env")


def _load_or_generate_fallback_secret() -> str:
    if _FALLBACK_SECRET_FILE.exists():
        return _FALLBACK_SECRET_FILE.read_text().strip()
    key = secrets.token_hex(32)
    _FALLBACK_SECRET_FILE.write_text(key)
    return key


settings = Settings()

if settings.secret_key == _INSECURE_DEFAULT:
    settings.secret_key = _load_or_generate_fallback_secret()
    print(
        "WARNUNG: Kein SECRET_KEY über backend/.env gesetzt — es wird ein "
        f"automatisch generierter Schlüssel aus {_FALLBACK_SECRET_FILE.name} "
        "verwendet. Für produktive Umgebungen bitte einen eigenen SECRET_KEY "
        "in backend/.env setzen (siehe DEPLOYMENT.md 4.3)."
    )
