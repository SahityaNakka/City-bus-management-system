from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

MaintenanceType = Literal["routine_service", "repair", "inspection", "tire_brake", "battery_hvac"]
MaintenanceStatus = Literal["scheduled", "in_progress", "completed"]
FuelUnitType = Literal["diesel", "cng", "kwh", "petrol"]
AttendanceShift = Literal["morning", "afternoon", "evening", "night"]
AttendanceStatus = Literal["scheduled", "checked_in", "completed", "absent", "on_leave"]


class MaintenanceCreate(BaseModel):
    bus_id: int
    maintenance_type: MaintenanceType = "routine_service"
    description: str = Field(min_length=3, max_length=500)
    service_date: date
    next_due_date: date | None = None
    odometer_km: int = Field(ge=0, default=0)
    cost: float = Field(ge=0, default=0.0)
    vendor: str | None = Field(default=None, max_length=120)
    status: MaintenanceStatus = "scheduled"


class MaintenanceUpdate(BaseModel):
    maintenance_type: MaintenanceType | None = None
    description: str | None = Field(default=None, min_length=3, max_length=500)
    service_date: date | None = None
    next_due_date: date | None = None
    odometer_km: int | None = Field(default=None, ge=0)
    cost: float | None = Field(default=None, ge=0)
    vendor: str | None = Field(default=None, max_length=120)
    status: MaintenanceStatus | None = None


class MaintenanceRead(BaseModel):
    id: int
    bus_id: int
    bus_number: str
    model: str
    maintenance_type: str
    description: str
    service_date: date
    next_due_date: date | None = None
    odometer_km: int
    cost: float
    vendor: str | None = None
    status: str
    recorded_by_name: str | None = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FuelLogCreate(BaseModel):
    bus_id: int
    trip_id: int | None = None
    fill_date: date
    liters_or_kwh: float = Field(gt=0)
    unit_type: FuelUnitType = "diesel"
    total_cost: float = Field(ge=0)
    odometer_km: int = Field(ge=0, default=0)
    station_name: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=500)


class FuelLogUpdate(BaseModel):
    fill_date: date | None = None
    liters_or_kwh: float | None = Field(default=None, gt=0)
    unit_type: FuelUnitType | None = None
    total_cost: float | None = Field(default=None, ge=0)
    odometer_km: int | None = Field(default=None, ge=0)
    station_name: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=500)


class FuelLogRead(BaseModel):
    id: int
    bus_id: int
    bus_number: str
    trip_id: int | None = None
    trip_code: str | None = None
    fill_date: date
    liters_or_kwh: float
    unit_type: str
    total_cost: float
    cost_per_unit: float
    odometer_km: int
    station_name: str | None = None
    notes: str | None = None
    recorded_by_name: str | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FleetOpsSummaryRead(BaseModel):
    scheduled_maintenance: int
    in_progress_maintenance: int
    completed_maintenance: int
    total_maintenance_cost: float
    total_fuel_cost: float
    total_fuel_units: float
    fuel_log_count: int


class AttendanceCreate(BaseModel):
    driver_id: int
    duty_date: date
    shift_name: AttendanceShift = "morning"
    status: AttendanceStatus = "scheduled"
    notes: str | None = Field(default=None, max_length=255)


class AttendanceUpdate(BaseModel):
    shift_name: AttendanceShift | None = None
    status: AttendanceStatus | None = None
    notes: str | None = Field(default=None, max_length=255)


class DriverSelfShiftRequest(BaseModel):
    shift_name: AttendanceShift = "morning"
    notes: str | None = Field(default=None, max_length=255)


class AttendanceRead(BaseModel):
    id: int
    driver_id: int
    employee_code: str
    driver_name: str
    duty_date: date
    shift_name: str
    status: str
    check_in_time: datetime | None = None
    check_out_time: datetime | None = None
    notes: str | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
