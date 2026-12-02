from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DriverStatus = Literal["available", "assigned", "on_leave", "inactive"]


class DriverCreate(BaseModel):
    employee_code: str = Field(min_length=2, max_length=30)
    full_name: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=5, max_length=30)
    license_number: str = Field(min_length=3, max_length=60)
    license_expiry: date | None = None
    status: DriverStatus = "available"
    user_id: int | None = None


class DriverUpdate(BaseModel):
    employee_code: str | None = Field(default=None, min_length=2, max_length=30)
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, min_length=5, max_length=30)
    license_number: str | None = Field(default=None, min_length=3, max_length=60)
    license_expiry: date | None = None
    status: DriverStatus | None = None
    user_id: int | None = None


class DriverRead(BaseModel):
    id: int
    user_id: int | None = None
    employee_code: str
    full_name: str
    phone: str
    license_number: str
    license_expiry: date | None = None
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
