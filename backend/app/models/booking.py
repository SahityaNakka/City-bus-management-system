from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, utc_now


class Booking(Base, TimestampMixin):
    __tablename__ = "bookings"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    booking_reference: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True, index=True)
    trip_id: Mapped[int] = mapped_column(
        ForeignKey("trips.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    passenger_name: Mapped[str] = mapped_column(String(120), nullable=False)
    passenger_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    contact_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    contact_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    passenger_type: Mapped[str] = mapped_column(String(30), nullable=False, default="regular")
    boarding_stop_id: Mapped[int | None] = mapped_column(
        ForeignKey("stops.id", ondelete="SET NULL"),
        nullable=True,
    )
    alighting_stop_id: Mapped[int | None] = mapped_column(
        ForeignKey("stops.id", ondelete="SET NULL"),
        nullable=True,
    )
    seat_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    seat_numbers: Mapped[str | None] = mapped_column(String(120), nullable=True)
    travel_distance_km: Mapped[float | None] = mapped_column(nullable=True)
    boarding_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expected_arrival_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    total_fare: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    payment_status: Mapped[str] = mapped_column(String(30), nullable=False, default="demo_paid")
    payment_method: Mapped[str | None] = mapped_column(String(40), nullable=True)
    payment_reference: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="confirmed", index=True)
    cancellation_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    cancelled_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    booked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    boarded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    boarded_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    trip = relationship("Trip", back_populates="bookings")
    user = relationship("User", back_populates="bookings", foreign_keys=[user_id])
    cancelled_by = relationship("User", foreign_keys=[cancelled_by_user_id])
    boarded_by = relationship("User", foreign_keys=[boarded_by_user_id])
    boarding_stop = relationship("Stop", foreign_keys=[boarding_stop_id])
    alighting_stop = relationship("Stop", foreign_keys=[alighting_stop_id])
    passengers = relationship(
        "BookingPassenger",
        back_populates="booking",
        cascade="all, delete-orphan",
        order_by="BookingPassenger.id",
    )
    seat_reservations = relationship(
        "TripSeatReservation",
        back_populates="booking",
        cascade="all, delete-orphan",
    )


class BookingPassenger(Base, TimestampMixin):
    __tablename__ = "booking_passengers"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    booking_id: Mapped[int] = mapped_column(
        ForeignKey("bookings.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    seat_label: Mapped[str] = mapped_column(String(20), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    age: Mapped[int] = mapped_column(Integer, nullable=False)
    gender: Mapped[str] = mapped_column(String(20), nullable=False)

    booking = relationship("Booking", back_populates="passengers")


class TripSeatReservation(Base, TimestampMixin):
    __tablename__ = "trip_seat_reservations"
    __table_args__ = (
        UniqueConstraint("trip_id", "seat_number", name="uq_trip_seat_reservation"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    trip_id: Mapped[int] = mapped_column(
        ForeignKey("trips.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    booking_id: Mapped[int] = mapped_column(
        ForeignKey("bookings.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    seat_number: Mapped[int] = mapped_column(Integer, nullable=False)

    trip = relationship("Trip", back_populates="seat_reservations")
    booking = relationship("Booking", back_populates="seat_reservations")
