from datetime import date, datetime, time

from pydantic import BaseModel, ConfigDict, Field


class ScheduleCreate(BaseModel):
    route_id: int
    bus_id: int | None = None
    driver_id: int | None = None
    departure_time: time
    arrival_time: time
    duration_minutes: int | None = Field(default=None, gt=0)
    fare: float | None = Field(default=None, ge=0)
    days_of_week: str = Field(min_length=3, max_length=40, default="Mon,Tue,Wed,Thu,Fri,Sat,Sun")
    effective_from: date | None = None
    effective_to: date | None = None
    is_published: bool = True
    is_active: bool = True


class ScheduleUpdate(BaseModel):
    route_id: int | None = None
    bus_id: int | None = None
    driver_id: int | None = None
    departure_time: time | None = None
    arrival_time: time | None = None
    duration_minutes: int | None = Field(default=None, gt=0)
    fare: float | None = Field(default=None, ge=0)
    days_of_week: str | None = Field(default=None, min_length=3, max_length=40)
    effective_from: date | None = None
    effective_to: date | None = None
    is_published: bool | None = None
    is_active: bool | None = None


class ScheduleRead(BaseModel):
    id: int
    route_id: int
    route_code: str
    route_name: str
    bus_id: int | None = None
    bus_number: str | None = None
    driver_id: int | None = None
    driver_name: str | None = None
    departure_time: time
    arrival_time: time
    duration_minutes: int
    fare: float
    days_of_week: str
    effective_from: date | None = None
    effective_to: date | None = None
    is_published: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class GenerateTripsRequest(BaseModel):
    service_date: date
