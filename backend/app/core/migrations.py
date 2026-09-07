"""Runs the Alembic migration chain up to head. Shared by app.main (on every
backend start) and seed.py (so a fresh install works schema-first regardless
of whether seed.py or the backend is run first) — both must go through
Alembic instead of Base.metadata.create_all so the alembic_version table is
always created together with the schema."""
from pathlib import Path

from alembic import command
from alembic.config import Config

_BACKEND_DIR = Path(__file__).resolve().parent.parent.parent


def run_migrations() -> None:
    cfg = Config(str(_BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(_BACKEND_DIR / "alembic"))
    command.upgrade(cfg, "head")
