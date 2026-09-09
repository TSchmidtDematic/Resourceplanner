"""Tests für den Wartungsmodus beim Wiederherstellen der Datenbank.

Ohne ihn liefen normale Anfragen weiter, während die Live-Datenbank Seite für
Seite überschrieben wurde — sie lasen dann einen Zwischenstand, den es in
keiner der beiden Versionen gab.
"""
import threading

import pytest

from app.core import maintenance

from tests.conftest import login, make_employee


@pytest.fixture(autouse=True)
def _wartungsmodus_zuruecksetzen():
    """Der Zustand lebt im Prozessspeicher und würde sonst in den nächsten
    Test hineinlecken."""
    maintenance.reset()
    yield
    maintenance.reset()


def test_anfragen_werden_waehrend_der_wartung_abgewiesen(client, db):
    mitarbeiter = make_employee(db)
    login(client, mitarbeiter)

    with maintenance.maintenance_mode(drain_timeout=0.1):
        resp = client.get("/api/auth/me")

    assert resp.status_code == 503
    assert resp.headers["Retry-After"] == "10"
    assert "wiederhergestellt" in resp.json()["detail"]


def test_healthcheck_bleibt_waehrend_der_wartung_gruen(client):
    """Sonst stufte Docker den Container mitten in der Wiederherstellung als
    ungesund ein und startete ihn neu."""
    with maintenance.maintenance_mode(drain_timeout=0.1):
        resp = client.get("/api/health")

    assert resp.status_code == 200
    assert resp.json() == {"status": "maintenance"}


def test_nach_der_wartung_geht_es_normal_weiter(client, db):
    mitarbeiter = make_employee(db)
    login(client, mitarbeiter)

    with maintenance.maintenance_mode(drain_timeout=0.1):
        assert client.get("/api/auth/me").status_code == 503

    assert client.get("/api/auth/me").status_code == 200


def test_zweite_wiederherstellung_wird_abgelehnt():
    with maintenance.maintenance_mode(drain_timeout=0.1):
        with pytest.raises(RuntimeError, match="bereits eine Wiederherstellung"):
            with maintenance.maintenance_mode(drain_timeout=0.1):
                pass


def test_wartung_wartet_auf_laufende_anfragen():
    """Kern der Absicherung: Erst wenn keine Anfrage mehr läuft, darf die
    Datei überschrieben werden."""
    assert maintenance.try_begin_request() is True

    durchgelassen = threading.Event()

    def wartung():
        with maintenance.maintenance_mode(drain_timeout=5):
            durchgelassen.set()

    t = threading.Thread(target=wartung)
    t.start()

    # Solange die Anfrage läuft, darf der Wartungsmodus nicht durchstarten.
    assert not durchgelassen.wait(timeout=0.3), "Wartung lief trotz offener Anfrage an."

    maintenance.end_request()

    assert durchgelassen.wait(timeout=5), "Wartung startete nach Anfrageende nicht."
    t.join(timeout=5)


def test_wartung_gibt_nach_zeitueberschreitung_trotzdem_frei():
    """Eine hängende Leseanfrage darf die Wiederherstellung nicht dauerhaft
    blockieren."""
    assert maintenance.try_begin_request() is True
    try:
        with maintenance.maintenance_mode(drain_timeout=0.2):
            pass  # Kommt trotz offener Anfrage hier an.
    finally:
        maintenance.end_request()


def test_anfrage_wird_waehrend_der_wartung_gar_nicht_erst_angenommen():
    with maintenance.maintenance_mode(drain_timeout=0.1):
        assert maintenance.try_begin_request() is False
