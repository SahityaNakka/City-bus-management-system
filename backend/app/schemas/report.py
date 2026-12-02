from datetime import datetime
from typing import List

from pydantic import BaseModel


class RecentOperationalEvent(BaseModel):
    id: int
    trip_id: int
    trip_code: str
    event_type: str
    status: str
    notes: str | None = None
    recorded_at: datetime


class RouteRevenueItem(BaseModel):
    route_id: int
    route_code: str
    route_name: str
    trips_count: int
    bookings_count: int
    confirmed_count: int = 0
    cancelled_count: int = 0
    completed_count: int = 0
    seats_sold: int
    revenue: float
    occupancy_percent: float


class DailyBookingTrendItem(BaseModel):
    service_date: str
    bookings_count: int
    seats_sold: int
    revenue: float


class PeakHourDemandItem(BaseModel):
    hour_slot: str
    trips_count: int
    seats_sold: int
    total_capacity: int
    load_factor_percent: float
    revenue: float


class DashboardSummary(BaseModel):
    service_date: str
    total_buses: int
    active_buses: int
    maintenance_buses: int
    total_drivers: int
    available_drivers: int
    assigned_drivers: int
    active_routes: int
    active_stops: int
    today_trips: int
    total_today: int
    unassigned_count: int
    today_scheduled_trips: int
    today_completed_trips: int
    today_cancelled_trips: int
    unassigned_trips: int
    active_trips: int
    delayed_trips: int
    status_breakdown: dict[str, int] = {}
    total_bookings: int
    confirmed_bookings: int
    total_revenue: float
    bookings_by_route: List[RouteRevenueItem] = []
    bookings_by_date: List[DailyBookingTrendItem] = []
    recent_events: List[RecentOperationalEvent] = []


class PassengerDashboardSummary(BaseModel):
    total_bookings: int
    confirmed_bookings: int
    upcoming_trips: int
    cancelled_bookings: int
    reserved_seats: int
    total_spent: float
    published_trips_available: int


class FleetUtilizationItem(BaseModel):
    bus_id: int
    bus_number: str
    model: str
    bus_type: str
    status: str
    capacity: int
    trips_assigned: int
    completed_trips: int
    passenger_count_total: int
    mileage_km: int


class DriverAssignmentItem(BaseModel):
    driver_id: int
    employee_code: str
    full_name: str
    status: str
    trips_assigned: int
    completed_trips: int


class CancellationReportItem(BaseModel):
    entity_type: str
    reference: str
    route_code: str
    cancelled_at: datetime | None = None
    reason: str | None = None
    actor_email: str | None = None


class RouteScheduleReportItem(BaseModel):
    schedule_id: int
    route_code: str
    route_name: str
    stop_sequence: str
    departure_time: str
    arrival_time: str
    days_of_week: str
    is_published: bool
    is_active: bool


class TripOperationsReportItem(BaseModel):
    trip_id: int
    trip_code: str
    service_date: str
    route_code: str
    route_name: str
    bus_number: str | None = None
    driver_name: str | None = None
    scheduled_departure: datetime
    scheduled_arrival: datetime
    actual_departure: datetime | None = None
    actual_arrival: datetime | None = None
    status: str
    delay_minutes: int
    delay_reason: str | None = None
    booked_seats: int
    passenger_count: int | None = None


class ReportOverview(BaseModel):
    total_trips: int
    completed_trips: int
    cancelled_trips: int
    on_time_rate_percent: float
    total_bookings: int
    cancelled_bookings: int
    total_revenue: float
    route_performance: List[RouteRevenueItem]
    route_schedules: List[RouteScheduleReportItem]
    fleet_utilization: List[FleetUtilizationItem]
    driver_assignments: List[DriverAssignmentItem]
    cancellations: List[CancellationReportItem]
    daily_trends: List[DailyBookingTrendItem]
    peak_hours: List[PeakHourDemandItem] = []
