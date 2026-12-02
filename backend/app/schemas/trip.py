from datetime import date, datetime
from typing import List, Literal

from pydantic import BaseModel, ConfigDict, Field

TripStatus = Literal[
    "scheduled",
    "assigned",
    "boarding",
    "in_progress",
    "delayed",
    "completed",
    "cancelled",
]

DelayReason = Literal[
    "traffic",
    "weather",
    "mechanical",
    "driver_delay",
    "route_diversion",
    "other",
]


class TripCreate(BaseModel):
    trip_code: str | None = Field(default=None, max_length=40)
    route_id: int
    schedule_id: int | None = None
    bus_id: int | None = None
    driver_id: int | None = None
    service_date: date
    scheduled_departure: datetime
    scheduled_arrival: datetime
    fare_amount: float | None = Field(default=None, ge=0)
    notes: str | None = None


class TripUpdate(BaseModel):
    bus_id: int | None = None
    driver_id: int | None = None
    scheduled_departure: datetime | None = None
    scheduled_arrival: datetime | None = None
    fare_amount: float | None = Field(default=None, ge=0)
    notes: str | None = None


class TripAssignmentUpdate(BaseModel):
    bus_id: int
    driver_id: int
    reason: str | None = Field(default=None, max_length=255)


class TripStatusUpdate(BaseModel):
    status: TripStatus
    delay_minutes: int | None = Field(default=None, ge=0, le=600)
    delay_reason: DelayReason | None = None
    cancellation_reason: str | None = Field(default=None, max_length=255)
    stop_id: int | None = None
    notes: str | None = None


class TripEventCreate(BaseModel):
    event_type: Literal["departure", "arrival", "delay", "passenger_count", "note"]
    stop_id: int | None = None
    passenger_count: int | None = Field(default=None, ge=0, le=200)
    delay_minutes: int | None = Field(default=None, ge=0, le=600)
    delay_reason: DelayReason | None = None
    notes: str | None = Field(default=None, max_length=500)


class TripEventRead(BaseModel):
    id: int
    trip_id: int
    event_type: str
    status: str
    stop_id: int | None = None
    stop_name: str | None = None
    recorded_by_user_id: int | None = None
    recorded_by_name: str | None = None
    passenger_count: int | None = None
    delay_reason: str | None = None
    notes: str | None = None
    recorded_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TripRead(BaseModel):
    id: int
    trip_code: str
    route_id: int
    route_code: str
    route_name: str
    origin: str
    destination: str
    schedule_id: int | None = None
    bus_id: int | None = None
    bus_number: str | None = None
    bus_name: str | None = None
    bus_type: str | None = None
    driver_id: int | None = None
    driver_name: str | None = None
    service_date: date
    scheduled_departure: datetime
    scheduled_arrival: datetime
    actual_departure: datetime | None = None
    actual_arrival: datetime | None = None
    status: str
    total_seats: int
    booked_seats: int
    available_seats: int
    passenger_count: int | None = None
    fare_amount: float
    delay_minutes: int
    delay_reason: str | None = None
    cancellation_reason: str | None = None
    notes: str | None = None
    events: List[TripEventRead] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class SeatStatusItem(BaseModel):
    seat_number: int
    seat_label: str
    row: int
    column: int
    status: Literal["available", "booked", "unavailable"]


class TripSeatMapRead(BaseModel):
    trip_id: int
    trip_code: str
    trip_status: str
    bus_number: str | None = None
    bus_type: str | None = None
    total_seats: int
    booked_seats: int
    available_seats: int
    unavailable_seats: int = 0
    fare_amount: float
    seats: List[SeatStatusItem] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)
