from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class Trip(Base, TimestampMixin):
    __tablename__ = "trips"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    trip_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    route_id: Mapped[int] = mapped_column(
        ForeignKey("routes.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    schedule_id: Mapped[int | None] = mapped_column(
        ForeignKey("schedules.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    bus_id: Mapped[int | None] = mapped_column(
        ForeignKey("buses.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    driver_id: Mapped[int | None] = mapped_column(
        ForeignKey("drivers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    service_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    scheduled_departure: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    scheduled_arrival: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    actual_departure: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    actual_arrival: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="scheduled",
        index=True,
    )
    total_seats: Mapped[int] = mapped_column(Integer, nullable=False, default=40)
    booked_seats: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    unavailable_seats: Mapped[str | None] = mapped_column(String(120), nullable=True)
    passenger_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fare_amount: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False, default=2.50)
    delay_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    delay_reason: Mapped[str | None] = mapped_column(String(60), nullable=True)
    cancellation_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    route = relationship("Route", back_populates="trips")
    schedule = relationship("Schedule", back_populates="trips")
    bus = relationship("Bus", back_populates="trips")
    driver = relationship("Driver", back_populates="trips")
    events = relationship(
        "TripEvent",
        back_populates="trip",
        cascade="all, delete-orphan",
        order_by="TripEvent.recorded_at.desc()",
    )
    bookings = relationship("Booking", back_populates="trip")
    seat_reservations = relationship(
        "TripSeatReservation",
        back_populates="trip",
        cascade="all, delete-orphan",
    )
