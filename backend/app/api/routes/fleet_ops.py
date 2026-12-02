from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.core.exceptions import ForbiddenException
from app.core.permissions import RoleName, has_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.fleet_ops import (
    AttendanceCreate,
    AttendanceRead,
    AttendanceUpdate,
    DriverSelfShiftRequest,
    FleetOpsSummaryRead,
    FuelLogCreate,
    FuelLogRead,
    FuelLogUpdate,
    MaintenanceCreate,
    MaintenanceRead,
    MaintenanceUpdate,
)
from app.services.fleet_ops_service import (
    create_attendance_record,
    create_fuel_log,
    create_maintenance_record,
    delete_fuel_log,
    delete_maintenance_record,
    driver_self_check_in,
    driver_self_check_out,
    get_fleet_ops_summary,
    list_driver_attendance,
    list_fuel_logs,
    list_maintenance_records,
    update_attendance_record,
    update_fuel_log,
    update_maintenance_record,
)

router = APIRouter(prefix="/fleet-ops", tags=["Fleet & Duty Operations"])


@router.get("/summary", response_model=FleetOpsSummaryRead)
def read_fleet_ops_summary(
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("fleet_ops:read")),
) -> FleetOpsSummaryRead:
    return get_fleet_ops_summary(db)


@router.get("/maintenance", response_model=PaginatedResponse[MaintenanceRead])
def get_maintenance_records(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    bus_id: int | None = None,
    status: str | None = None,
    search: str | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("fleet_ops:read")),
) -> PaginatedResponse[MaintenanceRead]:
    items, total = list_maintenance_records(
        db,
        page=page,
        page_size=page_size,
        bus_id=bus_id,
        status=status,
        search=search,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.post("/maintenance", response_model=MaintenanceRead, status_code=201)
def add_maintenance_record(
    payload: MaintenanceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("fleet_ops:write")),
) -> MaintenanceRead:
    return create_maintenance_record(db, payload, actor=current_user)


@router.put("/maintenance/{record_id}", response_model=MaintenanceRead)
@router.patch("/maintenance/{record_id}", response_model=MaintenanceRead)
def edit_maintenance_record(
    record_id: int,
    payload: MaintenanceUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("fleet_ops:write")),
) -> MaintenanceRead:
    return update_maintenance_record(db, record_id, payload, actor=current_user)


@router.delete("/maintenance/{record_id}", response_model=MessageResponse)
def remove_maintenance_record(
    record_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("fleet_ops:write")),
) -> MessageResponse:
    delete_maintenance_record(db, record_id, actor=current_user)
    return MessageResponse(message="Maintenance record deleted")


@router.get("/fuel-logs", response_model=PaginatedResponse[FuelLogRead])
def get_fuel_logs(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    bus_id: int | None = None,
    unit_type: str | None = None,
    search: str | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("fleet_ops:read")),
) -> PaginatedResponse[FuelLogRead]:
    items, total = list_fuel_logs(
        db,
        page=page,
        page_size=page_size,
        bus_id=bus_id,
        unit_type=unit_type,
        search=search,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.post("/fuel-logs", response_model=FuelLogRead, status_code=201)
def add_fuel_log(
    payload: FuelLogCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("fleet_ops:write")),
) -> FuelLogRead:
    return create_fuel_log(db, payload, actor=current_user)


@router.put("/fuel-logs/{log_id}", response_model=FuelLogRead)
@router.patch("/fuel-logs/{log_id}", response_model=FuelLogRead)
def edit_fuel_log(
    log_id: int,
    payload: FuelLogUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("fleet_ops:write")),
) -> FuelLogRead:
    return update_fuel_log(db, log_id, payload, actor=current_user)


@router.delete("/fuel-logs/{log_id}", response_model=MessageResponse)
def remove_fuel_log(
    log_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("fleet_ops:write")),
) -> MessageResponse:
    delete_fuel_log(db, log_id, actor=current_user)
    return MessageResponse(message="Fuel log deleted")


@router.get("/attendance", response_model=PaginatedResponse[AttendanceRead])
def get_driver_attendance(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    driver_id: int | None = None,
    duty_date: date | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PaginatedResponse[AttendanceRead]:
    role = current_user.role.name
    if role != RoleName.DRIVER.value and not has_permission(role, "drivers:read"):
        raise ForbiddenException("Not authorized to view driver attendance")
    items, total = list_driver_attendance(
        db,
        actor=current_user,
        page=page,
        page_size=page_size,
        driver_id=driver_id,
        duty_date=duty_date,
        status=status,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.post("/attendance", response_model=AttendanceRead, status_code=201)
def schedule_driver_attendance(
    payload: AttendanceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("fleet_ops:write")),
) -> AttendanceRead:
    return create_attendance_record(db, payload, actor=current_user)


@router.patch("/attendance/{attendance_id}", response_model=AttendanceRead)
def edit_driver_attendance(
    attendance_id: int,
    payload: AttendanceUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("fleet_ops:write")),
) -> AttendanceRead:
    return update_attendance_record(db, attendance_id, payload, actor=current_user)


@router.post("/attendance/check-in", response_model=AttendanceRead)
def self_check_in(
    payload: DriverSelfShiftRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AttendanceRead:
    if current_user.role.name != RoleName.DRIVER.value:
        raise ForbiddenException("Only driver accounts can check in for duty")
    return driver_self_check_in(db, shift_name=payload.shift_name, notes=payload.notes, actor=current_user)


@router.post("/attendance/check-out", response_model=AttendanceRead)
def self_check_out(
    payload: DriverSelfShiftRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AttendanceRead:
    if current_user.role.name != RoleName.DRIVER.value:
        raise ForbiddenException("Only driver accounts can check out from duty")
    return driver_self_check_out(db, shift_name=payload.shift_name, notes=payload.notes, actor=current_user)
