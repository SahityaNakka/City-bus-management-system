from datetime import date

from sqlalchemy import Boolean, Date, Float, ForeignKey, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class FareRule(Base, TimestampMixin):
    __tablename__ = "fare_rules"
    __table_args__ = (
        UniqueConstraint("route_id", "passenger_type", name="uq_fare_rule_route_passenger"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    route_id: Mapped[int] = mapped_column(
        ForeignKey("routes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    schedule_id: Mapped[int | None] = mapped_column(
        ForeignKey("schedules.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    passenger_type: Mapped[str] = mapped_column(String(30), nullable=False, default="regular")
    discount_percent: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    flat_fare_override: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    effective_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    route = relationship("Route", back_populates="fare_rules")
