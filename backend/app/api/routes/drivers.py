from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.driver import DriverCreate, DriverRead, DriverUpdate
from app.services.driver_service import create_driver, delete_driver, get_driver, list_drivers, update_driver

router = APIRouter(prefix="/drivers", tags=["Drivers"])


@router.get("", response_model=PaginatedResponse[DriverRead])
def get_drivers(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    search: str | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("drivers:read")),
) -> PaginatedResponse[DriverRead]:
    items, total = list_drivers(db, page=page, page_size=page_size, search=search, status=status)
    return PaginatedResponse.create(
        items=[DriverRead.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{driver_id}", response_model=DriverRead)
def get_driver_detail(
    driver_id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("drivers:read")),
) -> DriverRead:
    return DriverRead.model_validate(get_driver(db, driver_id))


@router.post("", response_model=DriverRead, status_code=201)
def create_new_driver(
    payload: DriverCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("drivers:write")),
) -> DriverRead:
    return DriverRead.model_validate(create_driver(db, payload, actor=current_user))


@router.put("/{driver_id}", response_model=DriverRead)
@router.patch("/{driver_id}", response_model=DriverRead)
def update_existing_driver(
    driver_id: int,
    payload: DriverUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("drivers:write")),
) -> DriverRead:
    return DriverRead.model_validate(update_driver(db, driver_id, payload, actor=current_user))


@router.delete("/{driver_id}", response_model=MessageResponse)
def remove_driver(
    driver_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("drivers:write")),
) -> MessageResponse:
    delete_driver(db, driver_id, actor=current_user)
    return MessageResponse(message="Driver deleted")
