from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.config import settings
from app.core.permissions import RoleName
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.user import RoleRead, UserCreate, UserRead, UserUpdate
from app.services.user_service import (
    create_user,
    delete_user,
    get_user,
    list_roles,
    list_users,
    to_user_read,
    update_user,
)

router = APIRouter(prefix="/users", tags=["Users"])


@router.get("/roles", response_model=list[RoleRead])
def get_roles(
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_roles(RoleName.ADMIN.value)),
) -> list[RoleRead]:
    return [RoleRead.model_validate(r) for r in list_roles(db)]


@router.get("/system-settings")
def get_system_settings(
    _current_user: User = Depends(require_roles(RoleName.ADMIN.value)),
) -> dict[str, object]:
    return {
        "app_name": settings.APP_NAME,
        "app_env": settings.APP_ENV,
        "booking_cancellation_cutoff_minutes": settings.BOOKING_CANCELLATION_CUTOFF_MINUTES,
        "access_token_expire_minutes": settings.ACCESS_TOKEN_EXPIRE_MINUTES,
    }


@router.get("", response_model=PaginatedResponse[UserRead])
def get_users(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    search: str | None = None,
    role_name: str | None = None,
    is_active: bool | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_roles(RoleName.ADMIN.value)),
) -> PaginatedResponse[UserRead]:
    items, total = list_users(
        db,
        page=page,
        page_size=page_size,
        search=search,
        role_name=role_name,
        is_active=is_active,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.get("/{user_id}", response_model=UserRead)
def get_user_detail(
    user_id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_roles(RoleName.ADMIN.value)),
) -> UserRead:
    return to_user_read(get_user(db, user_id))


@router.post("", response_model=UserRead, status_code=201)
def create_new_user(
    payload: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(RoleName.ADMIN.value)),
) -> UserRead:
    return create_user(db, payload, actor=current_user)


@router.put("/{user_id}", response_model=UserRead)
@router.patch("/{user_id}", response_model=UserRead)
def update_existing_user(
    user_id: int,
    payload: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(RoleName.ADMIN.value)),
) -> UserRead:
    return update_user(db, user_id, payload, actor=current_user)


@router.delete("/{user_id}", response_model=MessageResponse)
def remove_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(RoleName.ADMIN.value)),
) -> MessageResponse:
    msg = delete_user(db, user_id, actor=current_user)
    return MessageResponse(message=msg)
