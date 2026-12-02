from datetime import datetime
from typing import List, Literal

from pydantic import BaseModel, ConfigDict, Field

PassengerType = Literal["regular", "student", "senior", "child"]
PassengerGender = Literal["Male", "Female", "Other"]
BookingStatus = Literal["confirmed", "cancelled", "completed", "no_show"]
PaymentStatus = Literal["demo_unpaid", "demo_paid", "demo_refunded"]


class PassengerItem(BaseModel):
    seat_label: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=120)
    age: int = Field(ge=1, le=120)
    gender: PassengerGender

    model_config = ConfigDict(from_attributes=True)


class BookingCreate(BaseModel):
    trip_id: int
    quantity: int | None = Field(default=None, le=10)
    selected_seats: List[int | str] | None = None
    contact_phone: str | None = Field(default=None, max_length=30)
    contact_email: str | None = Field(default=None, max_length=255)
    passengers: List[PassengerItem] | None = None
    passenger_name: str | None = Field(default=None, min_length=2, max_length=120)
    passenger_phone: str | None = Field(default=None, max_length=30)
    passenger_type: PassengerType = "regular"
    boarding_stop_id: int | None = None
    alighting_stop_id: int | None = None
    seat_count: int = Field(ge=1, le=10, default=1)
    payment_method: str | None = Field(default="upi", max_length=40)
    idempotency_key: str | None = Field(default=None, max_length=64)


class BookingStatusUpdate(BaseModel):
    status: BookingStatus
    reason: str | None = Field(default=None, max_length=255)


class BookingCancelRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=255)


class BookingRead(BaseModel):
    id: int
    booking_reference: str
    trip_id: int
    trip_code: str
    trip_status: str
    route_code: str
    route_name: str
    origin: str
    destination: str
    scheduled_departure: datetime
    scheduled_arrival: datetime | None = None
    bus_number: str | None = None
    bus_name: str | None = None
    bus_type: str | None = None
    user_id: int
    passenger_name: str
    passenger_phone: str | None = None
    contact_phone: str | None = None
    contact_email: str | None = None
    passenger_type: str
    boarding_stop_id: int | None = None
    boarding_stop_name: str | None = None
    alighting_stop_id: int | None = None
    alighting_stop_name: str | None = None
    travel_distance_km: float | None = None
    boarding_time: datetime | None = None
    expected_arrival_time: datetime | None = None
    seat_count: int
    seat_numbers: str | None = None
    passengers: List[PassengerItem] = Field(default_factory=list)
    total_fare: float
    payment_status: str
    payment_method: str | None = None
    payment_reference: str | None = None
    status: str
    cancellation_reason: str | None = None
    booked_at: datetime
    cancelled_at: datetime | None = None
    boarded_at: datetime | None = None
    qr_payload: str | None = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FareQuoteRead(BaseModel):
    trip_id: int
    route_code: str
    bus_number: str | None = None
    bus_name: str | None = None
    bus_type: str | None = None
    passenger_type: str
    base_fare: float
    segment_fare: float
    unit_fare: float
    segment_distance_km: float | None = None
    route_distance_km: float
    rate_per_km: float | None = None
    boarding_stop_id: int | None = None
    alighting_stop_id: int | None = None
    boarding_stop_name: str | None = None
    alighting_stop_name: str | None = None
    boarding_time: datetime | None = None
    expected_arrival_time: datetime | None = None
    travel_duration_min: int | None = None


class TicketVerifyRequest(BaseModel):
    ticket_code: str = Field(min_length=3, max_length=160)
    mark_boarded: bool = False


class TicketVerifyResponse(BaseModel):
    valid: bool
    already_boarded: bool
    message: str
    booking: BookingRead
