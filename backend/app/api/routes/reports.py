from datetime import date
from typing import List

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.report import (
    ReportOverview,
    RouteRevenueItem,
    RouteScheduleReportItem,
    TripOperationsReportItem,
)
from app.services.report_service import (
    get_booking_summary_report,
    get_report_overview,
    get_route_schedule_report,
    get_trip_operations_report,
)

router = APIRouter(prefix="/reports", tags=["Reports"])


@router.get("/overview", response_model=ReportOverview)
def reports_overview(
    service_date: date | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    route_id: int | None = None,
    bus_id: int | None = None,
    driver_id: int | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("reports:read")),
) -> ReportOverview:
    return get_report_overview(
        db,
        service_date=service_date,
        date_from=date_from,
        date_to=date_to,
        route_id=route_id,
        bus_id=bus_id,
        driver_id=driver_id,
    )


@router.get("/trips", response_model=List[TripOperationsReportItem])
def trip_operations_report(
    service_date: date | None = None,
    route_id: int | None = None,
    bus_id: int | None = None,
    driver_id: int | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("reports:read")),
) -> List[TripOperationsReportItem]:
    return get_trip_operations_report(
        db,
        service_date=service_date,
        route_id=route_id,
        bus_id=bus_id,
        driver_id=driver_id,
        status=status,
    )


@router.get("/bookings", response_model=List[RouteRevenueItem])
def booking_summary_report(
    date_from: date | None = None,
    date_to: date | None = None,
    route_id: int | None = None,
    trip_id: int | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("reports:read")),
) -> List[RouteRevenueItem]:
    return get_booking_summary_report(
        db,
        date_from=date_from,
        date_to=date_to,
        route_id=route_id,
        trip_id=trip_id,
    )


@router.get("/route-schedules", response_model=List[RouteScheduleReportItem])
def route_schedule_report(
    route_id: int | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("reports:read")),
) -> List[RouteScheduleReportItem]:
    return get_route_schedule_report(db, route_id=route_id)
