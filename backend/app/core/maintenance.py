"""Wartungsmodus für das Wiederherstellen der Datenbank.

Beim Restore wird die Live-Datenbank Seite für Seite überschrieben
(app/core/backup.py). Ohne Absicherung laufen dabei ganz normale Anfragen
weiter und lesen einen halb wiederhergestellten Stand — eine Auswertung
könnte dann Zahlen liefern, die es so in keiner der beiden Versionen gab.

Der Ablauf hier:

1. Der Wartungsmodus wird gesetzt; ab sofort werden neue Anfragen abgewiesen.
2. Es wird auf das Auslaufen der bereits angenommenen Anfragen gewartet.
3. Erst dann wird die Datei überschrieben.

Der Zustand liegt im Prozessspeicher. Das ist ausreichend, weil das Backend
ohnehin als einzelner Prozess laufen muss (siehe DEPLOYMENT.md, "ohne
--workers") — mit mehreren Workern hätte auch der Backup-Scheduler doppelt
gefeuert.
"""
import threading
from contextlib import contextmanager

# Schützt beide Zähler und weckt Wartende beim Auslaufen einer Anfrage.
_zustand = threading.Condition()
_wartung_aktiv = False
_laufende_anfragen = 0


def is_active() -> bool:
    with _zustand:
        return _wartung_aktiv


def try_begin_request() -> bool:
    """Meldet eine Anfrage an. False heißt: gerade läuft eine Wiederherstellung.

    Prüfung und Hochzählen passieren unter demselben Lock, damit keine Anfrage
    zwischen beidem durchrutschen und dann während des Restores weiterlaufen
    kann.
    """
    global _laufende_anfragen
    with _zustand:
        if _wartung_aktiv:
            return False
        _laufende_anfragen += 1
        return True


def end_request() -> None:
    global _laufende_anfragen
    with _zustand:
        _laufende_anfragen -= 1
        _zustand.notify_all()


@contextmanager
def maintenance_mode(drain_timeout: float = 10.0):
    """Sperrt den Betrieb für die Dauer des Blocks.

    Läuft nach `drain_timeout` noch eine Anfrage — etwa ein langer
    Excel-Export —, wird trotzdem fortgefahren: Eine Wiederherstellung
    unbegrenzt aufzuschieben wäre schlechter, als sie einmal gegen eine
    laufende Leseanfrage durchzuziehen.
    """
    global _wartung_aktiv
    with _zustand:
        if _wartung_aktiv:
            raise RuntimeError("Es läuft bereits eine Wiederherstellung.")
        _wartung_aktiv = True
        _zustand.wait_for(lambda: _laufende_anfragen == 0, timeout=drain_timeout)
    try:
        yield
    finally:
        with _zustand:
            _wartung_aktiv = False
            _zustand.notify_all()


def reset() -> None:
    """Nur für Tests."""
    global _wartung_aktiv, _laufende_anfragen
    with _zustand:
        _wartung_aktiv = False
        _laufende_anfragen = 0
        _zustand.notify_all()
