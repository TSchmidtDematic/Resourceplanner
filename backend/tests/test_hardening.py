"""Tests für die Härtungsmaßnahmen: SQLite-Pragmas, Healthcheck, Startvorgang
und die Login-Bremse."""
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core import rate_limit
from app.core.backup_scheduler import scheduler
from app.db.database import engine
from app.main import app

from tests.conftest import login, make_employee


# ─── Startvorgang ────────────────────────────────────────────────────────────

def test_scheduler_haengt_am_lebenszyklus_nicht_am_import():
    """Früher startete der Backup-Scheduler beim Import von app.main — jedes
    Hilfsskript und jedes Alembic-Autogenerate zog ihn damit hoch."""
    assert not scheduler.running, "Scheduler läuft außerhalb des Anwendungslaufs."

    with TestClient(app):
        assert scheduler.running, "Scheduler wurde beim Start nicht hochgefahren."

    assert not scheduler.running, "Scheduler wurde beim Herunterfahren nicht gestoppt."


def test_anwendung_laesst_sich_mehrfach_starten_und_stoppen():
    """Absicherung gegen einen Scheduler, der sich nach dem Herunterfahren
    nicht erneut starten lässt — das bräche die gesamte Test-Suite."""
    for _ in range(3):
        with TestClient(app) as c:
            assert c.get("/api/health").status_code == 200
        assert not scheduler.running


# ─── SQLite-Pragmas ──────────────────────────────────────────────────────────

def test_sqlite_laeuft_im_wal_modus():
    """Im Default-Journalmodus blockiert ein Schreiber alle Leser — bei
    mehreren gleichzeitig buchenden Planern führt das zu
    'database is locked'."""
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA journal_mode")).scalar().lower() == "wal"


def test_sqlite_wartet_statt_sofort_abzubrechen():
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA busy_timeout")).scalar() >= 10000


# ─── Healthcheck ─────────────────────────────────────────────────────────────

def test_health_meldet_ok_bei_erreichbarer_datenbank(client):
    resp = client.get("/api/health")

    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_health_schlaegt_fehl_wenn_die_datenbank_nicht_antwortet(client, monkeypatch):
    """Der Docker-Healthcheck hängt hieran und der Reverse Proxy startet über
    `depends_on: service_healthy` erst danach. Eine unbesehene 'ok'-Antwort
    hätte einen DB-Ausfall verschwiegen."""
    from app.db import database

    class KaputteSession:
        def execute(self, *_args, **_kwargs):
            raise RuntimeError("disk I/O error")

        def close(self):
            pass

    monkeypatch.setattr(database, "SessionLocal", lambda: KaputteSession())

    resp = client.get("/api/health")

    assert resp.status_code == 503
    assert "Datenbank nicht erreichbar" in resp.json()["detail"]


# ─── Login-Bremse ────────────────────────────────────────────────────────────

def test_zu_viele_fehlversuche_werden_gesperrt(client, db):
    mitarbeiter = make_employee(db)

    for _ in range(rate_limit.MAX_ATTEMPTS):
        resp = client.post(
            "/api/auth/login",
            data={"username": mitarbeiter.email, "password": "falsch"},
        )
        assert resp.status_code == 401

    gesperrt = client.post(
        "/api/auth/login",
        data={"username": mitarbeiter.email, "password": "falsch"},
    )
    assert gesperrt.status_code == 429
    assert "Retry-After" in gesperrt.headers


def test_sperre_gilt_auch_fuer_das_richtige_passwort(client, db):
    """Sonst ließe sich die Bremse mit einem Treffer einfach überholen."""
    mitarbeiter = make_employee(db)

    for _ in range(rate_limit.MAX_ATTEMPTS):
        client.post(
            "/api/auth/login",
            data={"username": mitarbeiter.email, "password": "falsch"},
        )

    resp = client.post(
        "/api/auth/login",
        data={"username": mitarbeiter.email, "password": "Password123"},
    )
    assert resp.status_code == 429


def test_erfolgreiche_anmeldung_setzt_den_zaehler_zurueck(client, db):
    """Wer sich zweimal vertippt und es dann richtig macht, darf nicht kurz
    darauf gesperrt werden."""
    mitarbeiter = make_employee(db)

    for _ in range(rate_limit.MAX_ATTEMPTS - 1):
        client.post(
            "/api/auth/login",
            data={"username": mitarbeiter.email, "password": "falsch"},
        )

    login(client, mitarbeiter)

    # Nach dem Zurücksetzen steht wieder das volle Kontingent zur Verfügung.
    for _ in range(rate_limit.MAX_ATTEMPTS - 1):
        resp = client.post(
            "/api/auth/login",
            data={"username": mitarbeiter.email, "password": "falsch"},
        )
        assert resp.status_code == 401


def test_sperre_trifft_nur_das_betroffene_konto(client, db):
    """Schlüssel ist IP *und* E-Mail — sonst sperrte ein Kollege mit
    vertipptem Passwort alle anderen hinter derselben Firmen-IP aus."""
    opfer = make_employee(db)
    unbeteiligt = make_employee(db)

    for _ in range(rate_limit.MAX_ATTEMPTS + 1):
        client.post(
            "/api/auth/login",
            data={"username": opfer.email, "password": "falsch"},
        )

    resp = client.post(
        "/api/auth/login",
        data={"username": unbeteiligt.email, "password": "Password123"},
    )
    assert resp.status_code == 200


def test_unbekannte_und_falsche_konten_geben_dieselbe_meldung(client, db):
    """Sonst ließe sich über die Anmeldung herausfinden, welche
    E-Mail-Adressen existieren."""
    mitarbeiter = make_employee(db)

    falsches_passwort = client.post(
        "/api/auth/login",
        data={"username": mitarbeiter.email, "password": "falsch"},
    )
    unbekannt = client.post(
        "/api/auth/login",
        data={"username": "gibtsnicht@example.com", "password": "falsch"},
    )

    assert falsches_passwort.status_code == unbekannt.status_code == 401
    assert falsches_passwort.json()["detail"] == unbekannt.json()["detail"]
