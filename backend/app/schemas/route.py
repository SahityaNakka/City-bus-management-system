from datetime import datetime
from typing import List

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.fare_rule import FareRuleRead


class RouteStopInput(BaseModel):
    stop_id: int
    stop_order: int = Field(ge=1)
    distance_from_start_km: float = Field(ge=0, default=0.0)
    minutes_from_start: int = Field(ge=0, default=0)


class RouteStopRead(BaseModel):
    id: int
    stop_id: int
    stop_code: str
    stop_name: str
    stop_zone: str
    stop_order: int
    distance_from_start_km: float
    minutes_from_start: int


class RouteCreate(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    name: str = Field(min_length=2, max_length=150)
    origin: str = Field(min_length=2, max_length=120)
    destination: str = Field(min_length=2, max_length=120)
    distance_km: float = Field(gt=0, default=10.0)
    distance_note: str | None = Field(default=None, max_length=255)
    estimated_duration_min: int = Field(gt=0, default=35)
    base_fare: float = Field(ge=0, default=2.50)
    is_active: bool = True
    stops: List[RouteStopInput] = Field(default_factory=list)


class RouteUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=2, max_length=30)
    name: str | None = Field(default=None, min_length=2, max_length=150)
    origin: str | None = Field(default=None, min_length=2, max_length=120)
    destination: str | None = Field(default=None, min_length=2, max_length=120)
    distance_km: float | None = Field(default=None, gt=0)
    distance_note: str | None = Field(default=None, max_length=255)
    estimated_duration_min: int | None = Field(default=None, gt=0)
    base_fare: float | None = Field(default=None, ge=0)
    is_active: bool | None = None
    stops: List[RouteStopInput] | None = None


class RouteEstimateStopRead(BaseModel):
    stop_id: int
    stop_code: str
    stop_name: str
    stop_order: int
    distance_from_start_km: float
    minutes_from_start: int


class RouteEstimateResponse(BaseModel):
    matched: bool
    distance_km: float | None = None
    estimated_duration_min: int | None = None
    stops: List[RouteEstimateStopRead] = Field(default_factory=list)


class RouteRead(BaseModel):
    id: int
    code: str
    name: str
    origin: str
    destination: str
    distance_km: float
    distance_note: str | None = None
    estimated_duration_min: int
    base_fare: float
    is_active: bool
    stops: List[RouteStopRead] = Field(default_factory=list)
    fare_rules: List[FareRuleRead] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
