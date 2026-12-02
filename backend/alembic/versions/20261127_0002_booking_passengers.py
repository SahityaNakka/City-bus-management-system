"""Add booking contact fields and booking_passengers table

Revision ID: 0002_booking_passengers
Revises: 0001_initial_schema
Create Date: 2026-11-27 11:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_booking_passengers"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("bookings", sa.Column("contact_phone", sa.String(length=30), nullable=True))
    op.add_column("bookings", sa.Column("contact_email", sa.String(length=255), nullable=True))

    op.create_table(
        "booking_passengers",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("booking_id", sa.Integer(), nullable=False),
        sa.Column("seat_label", sa.String(length=20), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("age", sa.Integer(), nullable=False),
        sa.Column("gender", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_booking_passengers_booking_id"),
        "booking_passengers",
        ["booking_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_booking_passengers_booking_id"), table_name="booking_passengers")
    op.drop_table("booking_passengers")
    op.drop_column("bookings", "contact_email")
    op.drop_column("bookings", "contact_phone")
