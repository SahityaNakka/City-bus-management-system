from datetime import date

from sqlalchemy import Boolean, Date, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class Bus(Base, TimestampMixin):
    __tablename__ = "buses"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    bus_number: Mapped[str] = mapped_column(String(30), unique=True, nullable=False, index=True)
    plate_number: Mapped[str] = mapped_column(String(30), unique=True, nullable=False, index=True)
    model: Mapped[str] = mapped_column(String(100), nullable=False)
    bus_type: Mapped[str] = mapped_column(String(50), nullable=False, default="Standard")
    capacity: Mapped[int] = mapped_column(Integer, nullable=False, default=40)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="available", index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    mileage_km: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_service_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    schedules = relationship("Schedule", back_populates="bus")
    trips = relationship("Trip", back_populates="bus")
