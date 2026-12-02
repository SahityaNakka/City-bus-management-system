from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

PassengerType = Literal["regular", "student", "senior", "child"]


class FareRuleCreate(BaseModel):
    schedule_id: int | None = None
    passenger_type: PassengerType
    discount_percent: float = Field(ge=0, le=100, default=0.0)
    flat_fare_override: float | None = Field(default=None, ge=0)
    effective_date: date | None = None
    is_active: bool = True


class FareRuleUpdate(BaseModel):
    schedule_id: int | None = None
    discount_percent: float | None = Field(default=None, ge=0, le=100)
    flat_fare_override: float | None = Field(default=None, ge=0)
    effective_date: date | None = None
    is_active: bool | None = None


class FareRuleRead(BaseModel):
    id: int
    route_id: int
    schedule_id: int | None = None
    passenger_type: str
    discount_percent: float
    flat_fare_override: float | None = None
    effective_date: date | None = None
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
