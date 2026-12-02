from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.bus import BusCreate, BusRead, BusUpdate
from app.schemas.common import MessageResponse, PaginatedResponse
from app.services.bus_service import create_bus, delete_bus, get_bus, list_buses, update_bus

router = APIRouter(prefix="/buses", tags=["Buses"])


@router.get("", response_model=PaginatedResponse[BusRead])
def get_buses(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    search: str | None = None,
    status: str | None = None,
    is_active: bool | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("buses:read")),
) -> PaginatedResponse[BusRead]:
    items, total = list_buses(
        db,
        page=page,
        page_size=page_size,
        search=search,
        status=status,
        is_active=is_active,
    )
    return PaginatedResponse.create(
        items=[BusRead.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{bus_id}", response_model=BusRead)
def get_bus_detail(
    bus_id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("buses:read")),
) -> BusRead:
    return BusRead.model_validate(get_bus(db, bus_id))


@router.post("", response_model=BusRead, status_code=201)
def create_new_bus(
    payload: BusCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("buses:write")),
) -> BusRead:
    return BusRead.model_validate(create_bus(db, payload, actor=current_user))


@router.put("/{bus_id}", response_model=BusRead)
@router.patch("/{bus_id}", response_model=BusRead)
def update_existing_bus(
    bus_id: int,
    payload: BusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("buses:write")),
) -> BusRead:
    return BusRead.model_validate(update_bus(db, bus_id, payload, actor=current_user))


@router.delete("/{bus_id}", response_model=MessageResponse)
def remove_bus(
    bus_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("buses:write")),
) -> MessageResponse:
    delete_bus(db, bus_id, actor=current_user)
    return MessageResponse(message="Bus deleted")
