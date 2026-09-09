"""Test setup: isolates the app against a throwaway SQLite file so tests never
touch the real resource_planner.db. Env vars must be set before anything under
app.* is imported, since Settings/engine are both built at import time."""
import os
import tempfile

import pytest
from fastapi.testclient import TestClient

_db_fd, _DB_PATH = tempfile.mkstemp(suffix=".db")
os.close(_db_fd)
os.environ["DATABASE_URL"] = f"sqlite:///{_DB_PATH}"
os.environ["SECRET_KEY"] = "test-secret-key-not-for-production"
os.environ["ALLOWED_ORIGINS"] = "http://testserver"

from app.main import app  # noqa: E402
from app.core import rate_limit  # noqa: E402
from app.core.migrations import run_migrations  # noqa: E402
from app.db.database import Base, SessionLocal, engine  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.models import (  # noqa: E402
    Department, Employee, Location, MachineCategory, MachineType,
    PSPTemplate, Skill, SkillCategory, UserRole,
)

# Einmalig die Alembic-Kette durchlaufen, damit die Tabelle `alembic_version`
# existiert und auf "head" steht. Nötig, seit der Anwendungsstart im
# lifespan-Kontext steckt (app/main.py) statt beim Import zu passieren: Der
# `client`-Fixture startet die Anwendung richtig, und deren `run_migrations()`
# würde ohne diesen Stand versuchen, das Schema ein zweites Mal anzulegen.
#
# `_fresh_db` setzt danach pro Test nur die Anwendungstabellen zurück —
# `alembic_version` steht nicht in Base.metadata und überlebt, der Aufruf im
# lifespan bleibt damit ein schneller No-op.
run_migrations()


def _seed_default_psp_templates(session) -> None:
    """Mirrors the one-time seed in app/main.py so PSP auto-generation has the
    same template data to work with as in production."""
    session.add_all([
        PSPTemplate(machine_category=None, code_template="{num}-20-200-220-100",
                    description="Projektmanagement", trade_id="PM", sort_order=0),
        PSPTemplate(machine_category=MachineCategory.UNITLOAD, code_template="{num}-20-350-440-100",
                    description="Mechanik", trade_id="100", sort_order=10),
        PSPTemplate(machine_category=MachineCategory.UNITLOAD, code_template="{num}-20-350-440-200",
                    description="Elektrik", trade_id="200", sort_order=20),
        PSPTemplate(machine_category=MachineCategory.UNITLOAD, code_template="{num}-20-350-440-300",
                    description="Software", trade_id="300", sort_order=30),
        PSPTemplate(machine_category=MachineCategory.UNITLOAD, code_template="{num}-20-350-440-400",
                    description="Inbetriebnahme", trade_id="400", sort_order=40),
        PSPTemplate(machine_category=MachineCategory.MINILOAD, code_template="{num}-20-350-450-100",
                    description="Mechanik", trade_id="100", sort_order=10),
        PSPTemplate(machine_category=MachineCategory.MINILOAD, code_template="{num}-20-350-450-200",
                    description="Elektrik", trade_id="200", sort_order=20),
        PSPTemplate(machine_category=MachineCategory.MINILOAD, code_template="{num}-20-350-450-300",
                    description="Software", trade_id="300", sort_order=30),
        PSPTemplate(machine_category=MachineCategory.MINILOAD, code_template="{num}-20-350-450-400",
                    description="Inbetriebnahme", trade_id="400", sort_order=40),
    ])
    session.commit()


@pytest.fixture(autouse=True)
def _fresh_db():
    """Recreates the schema before every test so tests can't see each other's
    data, then reinserts the PSPTemplate baseline that PSP-generation depends on.

    Leert außerdem die Login-Sperre, die im Prozessspeicher lebt
    (app/core/rate_limit.py) und Testfälle sonst voneinander abhängig machte."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as session:
        _seed_default_psp_templates(session)
    rate_limit.reset_all()
    yield


@pytest.fixture(scope="session", autouse=True)
def _cleanup_db_file():
    yield
    engine.dispose()
    try:
        os.remove(_DB_PATH)
    except OSError:
        pass


@pytest.fixture()
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def make_department(db, **overrides) -> Department:
    defaults = dict(name="Elektrisches Engineering", code=2, hourly_rate=80.0)
    defaults.update(overrides)
    dept = Department(**defaults)
    db.add(dept)
    db.commit()
    db.refresh(dept)
    return dept


def make_location(db, **overrides) -> Location:
    defaults = dict(name="Musterstadt", country_code="DE")
    defaults.update(overrides)
    loc = Location(**defaults)
    db.add(loc)
    db.commit()
    db.refresh(loc)
    return loc


def make_employee(db, *, role: UserRole = UserRole.RESOURCE, password: str = "Password123", **overrides) -> Employee:
    defaults = dict(
        first_name="Test",
        last_name="User",
        email=f"{role.value.lower()}-{os.urandom(4).hex()}@example.com",
        role=role,
        password_hash=hash_password(password),
        is_active=True,
    )
    defaults.update(overrides)
    emp = Employee(**defaults)
    db.add(emp)
    db.commit()
    db.refresh(emp)
    return emp


def make_machine_type(db, **overrides) -> MachineType:
    defaults = dict(
        name="Shuttle-Regal",
        model_code=f"SR-{os.urandom(3).hex()}",
        category=MachineCategory.UNITLOAD,
    )
    defaults.update(overrides)
    mt = MachineType(**defaults)
    db.add(mt)
    db.commit()
    db.refresh(mt)
    return mt


def make_skill(db, **overrides) -> Skill:
    defaults = dict(name=f"Skill-{os.urandom(3).hex()}", category=SkillCategory.MACHINE_TYPE)
    defaults.update(overrides)
    skill = Skill(**defaults)
    db.add(skill)
    db.commit()
    db.refresh(skill)
    return skill


def login(client: TestClient, employee: Employee, password: str = "Password123") -> None:
    """Logs the given employee in on `client`; the httpOnly cookie is then
    reused automatically for subsequent requests on the same client instance."""
    resp = client.post(
        "/api/auth/login",
        data={"username": employee.email, "password": password},
    )
    assert resp.status_code == 200, resp.text
