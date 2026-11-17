"""Indizes für die häufigsten Abfragen von Gantt, Dashboard und Urlaubsplaner

Buchungen und Abwesenheiten werden fast immer nach Mitarbeiter, Projekt und
Zeitraum gefiltert. SQLite legt für Fremdschlüssel keine Indizes an — ohne
sie liest jede dieser Abfragen die ganze Tabelle, was mit Jahren an Daten
spürbar wird.

Revision ID: 0003_indexes
Revises: 0002_token_version
"""
from typing import Sequence, Union

from alembic import op


revision: str = "0003_indexes"
down_revision: Union[str, None] = "0002_token_version"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_INDEXES = [
    ("bookings", "project_id"),
    ("bookings", "employee_id"),
    ("bookings", "start_date"),
    ("bookings", "end_date"),
    ("absences", "employee_id"),
    ("absences", "start_date"),
    ("absences", "end_date"),
]


def upgrade() -> None:
    for table, column in _INDEXES:
        op.create_index(f"ix_{table}_{column}", table, [column])


def downgrade() -> None:
    for table, column in _INDEXES:
        op.drop_index(f"ix_{table}_{column}", table_name=table)
