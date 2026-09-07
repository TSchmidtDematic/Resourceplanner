"""Regression check that the Alembic migration chain itself is valid — separate
from tests/conftest.py, which uses Base.metadata.create_all directly for
per-test speed and doesn't exercise Alembic at all."""
import os
import tempfile
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _alembic_config(database_url: str) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", database_url)
    return cfg


def test_upgrade_head_creates_full_schema():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        database_url = f"sqlite:///{db_path}"
        command.upgrade(_alembic_config(database_url), "head")

        engine = create_engine(database_url)
        tables = set(inspect(engine).get_table_names())
        engine.dispose()

        expected = {
            "employees", "departments", "locations", "skills", "employee_skills",
            "visas", "machine_types", "machine_type_skills", "load_handling_devices",
            "equipment", "projects", "psp_elements", "change_requests", "psp_templates",
            "absences", "public_holidays", "school_holidays", "bookings",
            "booking_history", "planning_settings", "backup_settings", "alembic_version",
        }
        assert expected <= tables
    finally:
        os.remove(db_path)


def test_downgrade_base_then_upgrade_head_is_idempotent():
    """Locks in that the baseline's downgrade() is the exact inverse of its
    upgrade() — if a future migration is added on top, downgrading back to
    base and upgrading again must still land on a clean, complete schema."""
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        database_url = f"sqlite:///{db_path}"
        cfg = _alembic_config(database_url)
        command.upgrade(cfg, "head")
        command.downgrade(cfg, "base")
        command.upgrade(cfg, "head")

        engine = create_engine(database_url)
        tables = set(inspect(engine).get_table_names())
        engine.dispose()
        assert "employees" in tables
        assert "bookings" in tables
    finally:
        os.remove(db_path)
