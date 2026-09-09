"""Bremse für wiederholt fehlgeschlagene Logins.

Bewusst im Prozessspeicher statt in der Datenbank: Der Zähler soll gerade dann
funktionieren, wenn jemand die Anmeldung mit Anfragen flutet — dann wäre ein
DB-Write pro Versuch das eigentliche Problem. Das setzt voraus, dass das
Backend als *ein* Prozess läuft; genau das ist ohnehin Bedingung wegen des
Backup-Schedulers (siehe DEPLOYMENT.md, "ohne --workers").

Absicht ist nicht der Schutz vor einem verteilten Angriff, sondern gegen das
geduldige Durchprobieren von Passwörtern im LAN.
"""
import threading
from collections import defaultdict, deque
from typing import Deque, Dict

from app.core.clock import utc_now

# Nach so vielen Fehlversuchen innerhalb des Zeitfensters wird gesperrt.
MAX_ATTEMPTS = 8
WINDOW_SECONDS = 300
LOCKOUT_SECONDS = 300

_lock = threading.Lock()
_failures: Dict[str, Deque[float]] = defaultdict(deque)


def _now() -> float:
    return utc_now().timestamp()


def _prune(attempts: Deque[float], now: float) -> None:
    while attempts and now - attempts[0] > WINDOW_SECONDS:
        attempts.popleft()


def seconds_until_unblocked(key: str) -> int:
    """0, wenn ein Login-Versuch erlaubt ist, sonst die Restsperrzeit."""
    now = _now()
    with _lock:
        attempts = _failures.get(key)
        if not attempts:
            return 0
        _prune(attempts, now)
        if len(attempts) < MAX_ATTEMPTS:
            return 0
        rest = LOCKOUT_SECONDS - (now - attempts[-1])
        return max(0, int(rest) + 1)


def register_failure(key: str) -> None:
    now = _now()
    with _lock:
        attempts = _failures[key]
        _prune(attempts, now)
        attempts.append(now)


def reset(key: str) -> None:
    """Nach erfolgreicher Anmeldung — sonst bliebe jemand gesperrt, der sein
    Passwort mehrfach vertippt und es dann richtig eingibt."""
    with _lock:
        _failures.pop(key, None)


def reset_all() -> None:
    """Nur für Tests: Der Zähler lebt im Prozessspeicher und überdauert sonst
    einzelne Testfälle, was sie voneinander abhängig machen würde."""
    with _lock:
        _failures.clear()
