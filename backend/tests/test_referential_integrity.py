"""Tests für die Fremdschlüssel-Durchsetzung.

SQLite prüft Fremdschlüssel im Auslieferungszustand nicht. Sämtliche
Constraints des Modells waren damit wirkungslos: Das Löschen einer Abteilung
ließ verwaiste `employees.department_id` zurück, mit denen die
Auslastungsauswertung anschließend falsch rechnete. Seit
`PRAGMA foreign_keys=ON` (app/db/database.py) greifen sie — und die
Delete-Endpunkte melden das verständlich statt mit einem 500er.
"""
import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.core.referential import blocking_references
from app.db.database import engine
from app.models.models import Absence, Department, Employee, Location, UserRole

from tests.conftest import login, make_department, make_employee, make_location


def test_fremdschluessel_pruefung_ist_aktiv():
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA foreign_keys")).scalar() == 1


def test_datenbank_lehnt_verwaisten_verweis_ab(db):
    """Der Kern: Vorher legte SQLite eine solche Zeile klaglos an."""
    with pytest.raises(IntegrityError):
        db.add(Employee(
            first_name="Waise", last_name="Test",
            email="waise@example.com", role=UserRole.RESOURCE,
            is_active=True, department_id=999999,
        ))
        db.commit()
    db.rollback()


def test_abteilung_mit_mitarbeitern_laesst_sich_nicht_loeschen(client, db):
    abteilung = make_department(db)
    make_employee(db, department_id=abteilung.id)
    admin = make_employee(db, role=UserRole.ADMIN)
    login(client, admin)

    resp = client.delete(f"/api/master/departments/{abteilung.id}")

    assert resp.status_code == 409, resp.text
    detail = resp.json()["detail"]
    assert "1 Mitarbeiter" in detail
    assert abteilung.name in detail
    # Und die Abteilung steht noch. expunge_all(), damit die Datenbank
    # tatsächlich gefragt wird und nicht der Identity-Map-Cache antwortet.
    abteilung_id = abteilung.id
    db.expunge_all()
    assert db.get(Department, abteilung_id) is not None


def test_freie_abteilung_laesst_sich_weiterhin_loeschen(client, db):
    """Die Prüfung darf den Normalfall nicht blockieren."""
    abteilung = make_department(db, name="Ungenutzt", code=99)
    admin = make_employee(db, role=UserRole.ADMIN)
    login(client, admin)

    resp = client.delete(f"/api/master/departments/{abteilung.id}")

    assert resp.status_code == 204, resp.text
    abteilung_id = abteilung.id
    db.expunge_all()
    assert db.get(Department, abteilung_id) is None


def test_standort_mit_mitarbeitern_laesst_sich_nicht_loeschen(client, db):
    standort = make_location(db)
    make_employee(db, location_id=standort.id)
    admin = make_employee(db, role=UserRole.ADMIN)
    login(client, admin)

    resp = client.delete(f"/api/master/locations/{standort.id}")

    assert resp.status_code == 409, resp.text
    assert "Mitarbeiter" in resp.json()["detail"]
    standort_id = standort.id
    db.expunge_all()
    assert db.get(Location, standort_id) is not None


def test_cascade_verweise_blockieren_nicht(db):
    """Abwesenheiten hängen mit ondelete=CASCADE am Mitarbeiter — die räumt
    die Datenbank selbst ab, sie dürfen also nicht als Hindernis zählen."""
    from datetime import date

    mitarbeiter = make_employee(db)
    db.add(Absence(
        employee_id=mitarbeiter.id,
        start_date=date(2026, 3, 2), end_date=date(2026, 3, 6),
    ))
    db.commit()

    assert blocking_references(db, mitarbeiter) == []


def test_cascade_raeumt_abhaengige_zeilen_tatsaechlich_ab(db):
    """Vorher war die CASCADE-Angabe reine Deklaration ohne Wirkung."""
    from datetime import date

    mitarbeiter = make_employee(db)
    db.add(Absence(
        employee_id=mitarbeiter.id,
        start_date=date(2026, 3, 2), end_date=date(2026, 3, 6),
    ))
    db.commit()
    mitarbeiter_id = mitarbeiter.id

    db.delete(mitarbeiter)
    db.commit()

    verbleibend = db.query(Absence).filter(Absence.employee_id == mitarbeiter_id).count()
    assert verbleibend == 0
