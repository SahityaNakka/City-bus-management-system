from app.schemas.audit_log import AuditLogRead
from app.schemas.auth import AuthUserResponse, LoginRequest, RegisterRequest, TokenResponse
from app.schemas.booking import (
    BookingCancelRequest,
    BookingCreate,
    BookingRead,
    BookingStatusUpdate,
)
from app.schemas.bus import BusCreate, BusRead, BusUpdate
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.driver import DriverCreate, DriverRead, DriverUpdate
from app.schemas.fare_rule import FareRuleCreate, FareRuleRead, FareRuleUpdate
from app.schemas.report import (
    CancellationReportItem,
    DailyBookingTrendItem,
    DashboardSummary,
    DriverAssignmentItem,
    FleetUtilizationItem,
    RecentOperationalEvent,
    ReportOverview,
    RouteRevenueItem,
    TripOperationsReportItem,
)
from app.schemas.route import RouteCreate, RouteRead, RouteStopInput, RouteStopRead, RouteUpdate
from app.schemas.schedule import GenerateTripsRequest, ScheduleCreate, ScheduleRead, ScheduleUpdate
from app.schemas.stop import StopCreate, StopRead, StopUpdate
from app.schemas.trip import (
    TripAssignmentUpdate,
    TripCreate,
    TripEventCreate,
    TripEventRead,
    TripRead,
    TripStatusUpdate,
    TripUpdate,
)
from app.schemas.user import RoleRead, UserCreate, UserRead, UserUpdate

__all__ = [
    "AuditLogRead",
    "AuthUserResponse",
    "BookingCancelRequest",
    "BookingCreate",
    "BookingRead",
    "BookingStatusUpdate",
    "BusCreate",
    "BusRead",
    "BusUpdate",
    "CancellationReportItem",
    "DailyBookingTrendItem",
    "DashboardSummary",
    "DriverAssignmentItem",
    "DriverCreate",
    "DriverRead",
    "DriverUpdate",
    "FareRuleCreate",
    "FareRuleRead",
    "FareRuleUpdate",
    "FleetUtilizationItem",
    "GenerateTripsRequest",
    "LoginRequest",
    "MessageResponse",
    "PaginatedResponse",
    "RecentOperationalEvent",
    "RegisterRequest",
    "ReportOverview",
    "RoleRead",
    "RouteCreate",
    "RouteRead",
    "RouteRevenueItem",
    "RouteStopInput",
    "RouteStopRead",
    "RouteUpdate",
    "ScheduleCreate",
    "ScheduleRead",
    "ScheduleUpdate",
    "StopCreate",
    "StopRead",
    "StopUpdate",
    "TokenResponse",
    "TripAssignmentUpdate",
    "TripCreate",
    "TripEventCreate",
    "TripEventRead",
    "TripOperationsReportItem",
    "TripRead",
    "TripStatusUpdate",
    "TripUpdate",
    "UserCreate",
    "UserRead",
    "UserUpdate",
]
