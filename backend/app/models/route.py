from sqlalchemy import Boolean, Float, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class Route(Base, TimestampMixin):
    __tablename__ = "routes"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    origin: Mapped[str] = mapped_column(String(120), nullable=False)
    destination: Mapped[str] = mapped_column(String(120), nullable=False)
    distance_km: Mapped[float] = mapped_column(Float, nullable=False, default=10.0)
    distance_note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    estimated_duration_min: Mapped[int] = mapped_column(Integer, nullable=False, default=35)
    base_fare: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False, default=2.50)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    route_stops = relationship(
        "RouteStop",
        back_populates="route",
        cascade="all, delete-orphan",
        order_by="RouteStop.stop_order",
    )
    fare_rules = relationship("FareRule", back_populates="route", cascade="all, delete-orphan")
    schedules = relationship("Schedule", back_populates="route")
    trips = relationship("Trip", back_populates="route")
