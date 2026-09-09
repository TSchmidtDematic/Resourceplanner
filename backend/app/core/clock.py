"""Lokale Zeit für alles, was Menschen zu sehen bekommen.

Auf Windows entsprach `datetime.now()` automatisch der Ortszeit. Ein
Linux-Container läuft dagegen standardmäßig in UTC — ohne diese Umrechnung
würde ein auf 02:00 gestellter Backup-Job real um 03:00/04:00 Ortszeit feuern
und Backup-Dateinamen sowie die Anzeige "zuletzt gelaufen" wären um 1–2
Stunden verschoben.

Bewusst *nicht* betroffen sind die technischen Zeitstempel `created_at` und
`last_seen_at` (models.py, deps.py): die stehen konsistent in UTC und werden
nur untereinander verglichen, nie angezeigt.
"""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from app.core.config import settings


def utc_now() -> datetime:
    """Naive UTC-Zeit — Ersatz für das veraltete `datetime.utcnow()`.

    `utcnow()` ist seit Python 3.12 deprecated und wird entfernt. Der Rückgabe-
    wert bleibt bewusst naiv (ohne tzinfo), weil die DateTime-Spalten im Modell
    naiv sind: Ein tz-bewusster Wert ließe sich nicht mit den bereits
    gespeicherten Zeilen vergleichen.

    Für alles, was Menschen zu sehen bekommen, ist `local_now()` zuständig —
    diese Funktion hier ist für technische Zeitstempel (created_at,
    last_seen_at), die nur untereinander verglichen werden.
    """
    return datetime.now(timezone.utc).replace(tzinfo=None)


def local_now() -> datetime:
    """Aktuelle Ortszeit ohne tzinfo.

    Naiv, weil die DateTime-Spalten im Modell naiv sind — ein tz-bewusster
    Wert würde beim Vergleich mit bestehenden Zeilen scheitern.
    """
    return datetime.now(ZoneInfo(settings.timezone)).replace(tzinfo=None)


def local_from_timestamp(epoch_seconds: float) -> datetime:
    """Unix-Zeitstempel (z. B. st_mtime) als naive Ortszeit.

    Ohne die explizite Zone würde `datetime.fromtimestamp` der Systemzeit des
    Containers folgen und die angezeigten Backup-Zeiten wichen von den
    Zeitstempeln in den Dateinamen ab.
    """
    return datetime.fromtimestamp(epoch_seconds, ZoneInfo(settings.timezone)).replace(tzinfo=None)
