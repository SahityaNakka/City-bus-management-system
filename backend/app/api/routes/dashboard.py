from datetime import date

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.core.exceptions import ForbiddenException
from app.core.permissions import RoleName, has_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.report import DashboardSummary, PassengerDashboardSummary
from app.services.dashboard_service import (
    get_dashboard_summary,
    get_passenger_dashboard_summary,
)

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get("", response_model=DashboardSummary | PassengerDashboardSummary)
def role_scoped_dashboard(
    response: Response,
    service_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DashboardSummary | PassengerDashboardSummary:
    response.headers["Cache-Control"] = "no-store, max-age=0"
    if current_user.role.name == RoleName.PASSENGER.value:
        return get_passenger_dashboard_summary(db, current_user=current_user)
    if not has_permission(current_user.role.name, "dashboard:read"):
        raise ForbiddenException("Missing required permission: dashboard:read")
    return get_dashboard_summary(db, service_date=service_date)


@router.get("/passenger-summary", response_model=PassengerDashboardSummary)
def passenger_dashboard_summary(
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PassengerDashboardSummary:
    response.headers["Cache-Control"] = "no-store, max-age=0"
    return get_passenger_dashboard_summary(db, current_user=current_user)


@router.get("/summary", response_model=DashboardSummary)
def dashboard_summary(
    response: Response,
    service_date: date | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("dashboard:read")),
) -> DashboardSummary:
    response.headers["Cache-Control"] = "no-store, max-age=0"
    return get_dashboard_summary(db, service_date=service_date)
