from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.schedule import GenerateTripsRequest, ScheduleCreate, ScheduleRead, ScheduleUpdate
from app.services.schedule_service import (
    create_schedule,
    delete_schedule,
    generate_trips_for_date,
    generate_trips_for_schedule,
    get_schedule_model,
    list_schedules,
    to_schedule_read,
    update_schedule,
)

router = APIRouter(prefix="/schedules", tags=["Schedules"])


@router.get("", response_model=PaginatedResponse[ScheduleRead])
def get_schedules(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    route_id: int | None = None,
    is_active: bool | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("schedules:read")),
) -> PaginatedResponse[ScheduleRead]:
    items, total = list_schedules(
        db,
        page=page,
        page_size=page_size,
        route_id=route_id,
        is_active=is_active,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.get("/{schedule_id}", response_model=ScheduleRead)
def get_schedule_detail(
    schedule_id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("schedules:read")),
) -> ScheduleRead:
    return to_schedule_read(get_schedule_model(db, schedule_id))


@router.post("", response_model=ScheduleRead, status_code=201)
def create_new_schedule(
    payload: ScheduleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("schedules:write")),
) -> ScheduleRead:
    return create_schedule(db, payload, actor=current_user)


@router.put("/{schedule_id}", response_model=ScheduleRead)
@router.patch("/{schedule_id}", response_model=ScheduleRead)
def update_existing_schedule(
    schedule_id: int,
    payload: ScheduleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("schedules:write")),
) -> ScheduleRead:
    return update_schedule(db, schedule_id, payload, actor=current_user)


@router.delete("/{schedule_id}", response_model=MessageResponse)
def remove_schedule(
    schedule_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("schedules:write")),
) -> MessageResponse:
    delete_schedule(db, schedule_id, actor=current_user)
    return MessageResponse(message="Schedule deleted")


@router.post("/generate-trips", response_model=MessageResponse)
def generate_trips(
    payload: GenerateTripsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("schedules:write")),
) -> MessageResponse:
    created = generate_trips_for_date(db, payload.service_date, actor=current_user)
    return MessageResponse(
        message=f"Generated {created} trip(s) for {payload.service_date.isoformat()}"
    )


@router.post("/{schedule_id}/generate-trips", response_model=MessageResponse)
def generate_trips_single_schedule(
    schedule_id: int,
    payload: GenerateTripsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("schedules:write")),
) -> MessageResponse:
    created = generate_trips_for_schedule(db, schedule_id, payload.service_date, actor=current_user)
    return MessageResponse(
        message=f"Generated {created} trip(s) for schedule #{schedule_id} on {payload.service_date.isoformat()}"
    )
