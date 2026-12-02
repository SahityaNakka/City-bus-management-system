from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

BusStatus = Literal["available", "assigned", "maintenance", "inactive"]


class BusCreate(BaseModel):
    bus_number: str = Field(min_length=2, max_length=30)
    plate_number: str = Field(min_length=3, max_length=30)
    model: str = Field(min_length=2, max_length=100)
    bus_type: str = Field(min_length=2, max_length=50, default="Standard")
    capacity: int = Field(gt=0, le=120, default=40)
    status: BusStatus = "available"
    is_active: bool = True
    mileage_km: int = Field(ge=0, default=0)
    last_service_date: date | None = None
    notes: str | None = None


class BusUpdate(BaseModel):
    bus_number: str | None = Field(default=None, min_length=2, max_length=30)
    plate_number: str | None = Field(default=None, min_length=3, max_length=30)
    model: str | None = Field(default=None, min_length=2, max_length=100)
    bus_type: str | None = Field(default=None, min_length=2, max_length=50)
    capacity: int | None = Field(default=None, gt=0, le=120)
    status: BusStatus | None = None
    is_active: bool | None = None
    mileage_km: int | None = Field(default=None, ge=0)
    last_service_date: date | None = None
    notes: str | None = None


class BusRead(BaseModel):
    id: int
    bus_number: str
    plate_number: str
    model: str
    bus_type: str
    capacity: int
    status: str
    is_active: bool
    mileage_km: int
    last_service_date: date | None = None
    notes: str | None = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
