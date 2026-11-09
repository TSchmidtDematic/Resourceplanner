"""Prüft eine bestehende Datenbank auf verwaiste Fremdschlüssel.

Hintergrund: SQLite prüft Fremdschlüssel nur, wenn `PRAGMA foreign_keys=ON`
gesetzt ist — und das war bis zur Linux-Umstellung nicht der Fall. In einer
gewachsenen Datenbank können deshalb Zeilen stehen, die auf inzwischen
gelöschte Datensätze zeigen (etwa Mitarbeiter mit einer Abteilung, die es
nicht mehr gibt). Das Einschalten der Prüfung räumt die nicht rückwirkend ab,
es verhindert nur neue Verstöße.

Vor dem Umzug einmal ausführen:

    python check_integrity.py                    # nutzt DATABASE_URL
    python check_integrity.py /pfad/zur/datei.db # oder eine Datei direkt

Beendet sich mit Code 0, wenn alles sauber ist, sonst mit 1.
"""
import os
import sqlite3
import sys
from pathlib import Path


def _datenbankpfad() -> Path:
    if len(sys.argv) > 1:
        return Path(sys.argv[1]).expanduser().resolve()

    url = os.environ.get("DATABASE_URL", "sqlite:///./resource_planner.db")
    if not url.startswith("sqlite:///"):
        print(f"Nur SQLite wird unterstützt, DATABASE_URL ist: {url}")
        sys.exit(2)
    return Path(url.removeprefix("sqlite:///")).resolve()


def main() -> int:
    pfad = _datenbankpfad()
    if not pfad.is_file():
        print(f"Datenbank nicht gefunden: {pfad}")
        return 2

    print(f"Prüfe {pfad}\n")
    conn = sqlite3.connect(str(pfad))
    try:
        # Liefert je Verstoß: (Tabelle, rowid, Zieltabelle, Nummer des FK)
        verstoesse = conn.execute("PRAGMA foreign_key_check").fetchall()
    finally:
        conn.close()

    if not verstoesse:
        print("Keine verwaisten Verweise gefunden. Die Fremdschlüssel-Prüfung")
        print("kann gefahrlos aktiv bleiben.")
        return 0

    # Nach Tabellenpaar gruppieren, sonst wird die Liste bei vielen Zeilen
    # unlesbar.
    gruppen: dict[tuple[str, str], list] = {}
    for tabelle, rowid, zieltabelle, _fk_nr in verstoesse:
        gruppen.setdefault((tabelle, zieltabelle), []).append(rowid)

    print(f"{len(verstoesse)} verwaiste Verweise gefunden:\n")
    for (tabelle, zieltabelle), rowids in sorted(gruppen.items()):
        beispiele = ", ".join(str(r) for r in rowids[:10])
        weitere = f" (und {len(rowids) - 10} weitere)" if len(rowids) > 10 else ""
        print(f"  {tabelle} -> {zieltabelle}: {len(rowids)} Zeile(n)")
        print(f"      betroffene rowids: {beispiele}{weitere}")

    print(
        "\nDiese Zeilen zeigen auf nicht mehr vorhandene Datensätze. Sie sind"
        "\nvor der Umstellung zu bereinigen — entweder auf einen gültigen"
        "\nDatensatz umhängen oder löschen. Beispiel:"
        "\n"
        "\n  UPDATE employees SET department_id = NULL"
        "\n   WHERE department_id NOT IN (SELECT id FROM departments);"
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
