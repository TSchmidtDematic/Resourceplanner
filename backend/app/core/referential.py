"""Verständliche Fehlermeldungen statt roher Datenbankfehler beim Löschen.

Seit `PRAGMA foreign_keys=ON` (app/db/database.py) lehnt SQLite das Löschen
eines Datensatzes ab, auf den noch verwiesen wird. Ohne diese Prüfung käme
das als `IntegrityError` und damit als HTTP 500 beim Benutzer an — technisch
korrekt, aber unbrauchbar: Es stünde nirgends, *was* der Löschung im Weg steht.

Die Verweise werden aus den Modell-Metadaten abgeleitet statt von Hand
gepflegt. Kommt später eine Tabelle mit einem Fremdschlüssel dazu, greift die
Prüfung automatisch mit.
"""
from typing import List, Tuple

from fastapi import HTTPException
from sqlalchemy import func, inspect as sa_inspect, select
from sqlalchemy.orm import Session

from app.db.database import Base

# Tabellenname -> Klartext für die Fehlermeldung. Fehlt ein Eintrag, wird der
# Tabellenname selbst angezeigt — unschön, aber nie falsch.
_KLARTEXT = {
    "employees": "Mitarbeiter",
    "departments": "Abteilungen",
    "locations": "Standorte",
    "skills": "Qualifikationen",
    "employee_skills": "Qualifikationszuordnungen",
    "machine_types": "Maschinentypen",
    "machine_type_skills": "Maschinentyp-Qualifikationen",
    "load_handling_devices": "Lastaufnahmemittel",
    "equipment": "Ausrüstungsgegenstände",
    "projects": "Projekte",
    "psp_elements": "PSP-Elemente",
    "psp_templates": "PSP-Vorlagen",
    "bookings": "Buchungen",
    "booking_history": "Buchungshistorie",
    "change_requests": "Änderungsanträge",
    "absences": "Abwesenheiten",
    "visas": "Visa",
}


def blocking_references(db: Session, obj) -> List[Tuple[str, int]]:
    """Zählt Zeilen, die das Löschen von `obj` verhindern würden.

    Übersprungen werden Fremdschlüssel mit `ondelete="CASCADE"` — die räumt
    die Datenbank selbst mit ab, sie stehen dem Löschen also nicht im Weg.
    """
    ziel_tabelle = sa_inspect(type(obj)).local_table
    schluessel = getattr(obj, "id", None)
    if ziel_tabelle is None or schluessel is None:
        return []

    treffer: List[Tuple[str, int]] = []
    for tabelle in Base.metadata.tables.values():
        if tabelle is ziel_tabelle:
            continue
        for fremdschluessel in tabelle.foreign_keys:
            if fremdschluessel.column.table is not ziel_tabelle:
                continue
            if (fremdschluessel.ondelete or "").upper() == "CASCADE":
                continue
            anzahl = db.execute(
                select(func.count())
                .select_from(tabelle)
                .where(fremdschluessel.parent == schluessel)
            ).scalar_one()
            if anzahl:
                treffer.append((tabelle.name, anzahl))
    return treffer


def ensure_deletable(db: Session, obj, bezeichnung: str) -> None:
    """Bricht mit 409 ab, wenn noch etwas auf `obj` verweist."""
    treffer = blocking_references(db, obj)
    if not treffer:
        return

    details = ", ".join(
        f"{anzahl} {_KLARTEXT.get(tabelle, tabelle)}" for tabelle, anzahl in treffer
    )
    raise HTTPException(
        409,
        f"{bezeichnung} kann nicht gelöscht werden, weil noch darauf verwiesen "
        f"wird: {details}. Bitte diese Zuordnungen zuerst ändern.",
    )
