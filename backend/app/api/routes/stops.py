from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.stop import StopCreate, StopRead, StopUpdate
from app.services.stop_service import create_stop, delete_stop, get_stop, list_stops, update_stop

router = APIRouter(prefix="/stops", tags=["Stops"])


@router.get("", response_model=PaginatedResponse[StopRead])
def get_stops(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=200),
    search: str | None = None,
    zone: str | None = None,
    is_active: bool | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("stops:read")),
) -> PaginatedResponse[StopRead]:
    items, total = list_stops(
        db,
        page=page,
        page_size=page_size,
        search=search,
        zone=zone,
        is_active=is_active,
    )
    return PaginatedResponse.create(
        items=[StopRead.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{stop_id}", response_model=StopRead)
def get_stop_detail(
    stop_id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("stops:read")),
) -> StopRead:
    return StopRead.model_validate(get_stop(db, stop_id))


@router.post("", response_model=StopRead, status_code=201)
def create_new_stop(
    payload: StopCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("stops:write")),
) -> StopRead:
    return StopRead.model_validate(create_stop(db, payload, actor=current_user))


@router.put("/{stop_id}", response_model=StopRead)
@router.patch("/{stop_id}", response_model=StopRead)
def update_existing_stop(
    stop_id: int,
    payload: StopUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("stops:write")),
) -> StopRead:
    return StopRead.model_validate(update_stop(db, stop_id, payload, actor=current_user))


@router.delete("/{stop_id}", response_model=MessageResponse)
def remove_stop(
    stop_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("stops:write")),
) -> MessageResponse:
    delete_stop(db, stop_id, actor=current_user)
    return MessageResponse(message="Stop deleted")
