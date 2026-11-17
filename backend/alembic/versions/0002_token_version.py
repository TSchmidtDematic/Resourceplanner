"""employees.token_version: Login-Tokens widerrufbar machen

Revision ID: 0002_token_version
Revises: ae6f94a3b951
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002_token_version"
down_revision: Union[str, None] = "ae6f94a3b951"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("employees") as batch:
        batch.add_column(sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    with op.batch_alter_table("employees") as batch:
        batch.drop_column("token_version")
