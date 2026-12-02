"""Add trip_seat_reservations table and trip unavailable_seats column

Revision ID: 0003_trip_seat_reservations
Revises: 0002_booking_passengers
Create Date: 2026-11-27 13:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_trip_seat_reservations"
down_revision: Union[str, None] = "0002_booking_passengers"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("trips", sa.Column("unavailable_seats", sa.String(length=120), nullable=True))

    op.create_table(
        "trip_seat_reservations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("booking_id", sa.Integer(), nullable=False),
        sa.Column("seat_number", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("trip_id", "seat_number", name="uq_trip_seat_reservation"),
    )
    op.create_index(
        op.f("ix_trip_seat_reservations_trip_id"),
        "trip_seat_reservations",
        ["trip_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_trip_seat_reservations_booking_id"),
        "trip_seat_reservations",
        ["booking_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_trip_seat_reservations_booking_id"), table_name="trip_seat_reservations")
    op.drop_index(op.f("ix_trip_seat_reservations_trip_id"), table_name="trip_seat_reservations")
    op.drop_table("trip_seat_reservations")
    op.drop_column("trips", "unavailable_seats")
