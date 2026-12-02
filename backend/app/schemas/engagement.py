from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

IncidentType = Literal["breakdown", "accident", "medical", "traffic_block", "passenger_issue", "other"]
IncidentSeverity = Literal["low", "medium", "high", "critical"]
IncidentStatus = Literal["open", "investigating", "resolved"]
FeedbackCategory = Literal["punctuality", "cleanliness", "driver_behavior", "comfort", "ticketing"]
FeedbackStatus = Literal["open", "reviewed"]


class NotificationRead(BaseModel):
    id: int
    user_id: int | None = None
    target_role: str | None = None
    title: str
    message: str
    category: str
    severity: str
    related_trip_id: int | None = None
    is_read: bool
    read_at: datetime | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class IncidentCreate(BaseModel):
    trip_id: int | None = None
    bus_id: int | None = None
    incident_type: IncidentType = "breakdown"
    severity: IncidentSeverity = "medium"
    description: str = Field(min_length=5, max_length=1000)
    location_note: str | None = Field(default=None, max_length=200)


class IncidentUpdate(BaseModel):
    status: IncidentStatus | None = None
    severity: IncidentSeverity | None = None
    resolution_notes: str | None = Field(default=None, max_length=1000)


class IncidentRead(BaseModel):
    id: int
    trip_id: int | None = None
    trip_code: str | None = None
    bus_id: int | None = None
    bus_number: str | None = None
    reported_by_user_id: int
    reported_by_name: str
    incident_type: str
    severity: str
    description: str
    location_note: str | None = None
    status: str
    resolution_notes: str | None = None
    resolved_by_name: str | None = None
    resolved_at: datetime | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FeedbackCreate(BaseModel):
    trip_id: int | None = None
    booking_id: int | None = None
    rating: int = Field(ge=1, le=5)
    category: FeedbackCategory = "punctuality"
    comment: str = Field(min_length=4, max_length=1000)


class FeedbackRespondRequest(BaseModel):
    staff_response: str = Field(min_length=3, max_length=1000)


class FeedbackRead(BaseModel):
    id: int
    user_id: int
    passenger_name: str
    trip_id: int | None = None
    trip_code: str | None = None
    booking_id: int | None = None
    booking_reference: str | None = None
    rating: int
    category: str
    comment: str
    staff_response: str | None = None
    responded_by_name: str | None = None
    status: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
