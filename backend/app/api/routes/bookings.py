from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.exceptions import ForbiddenException
from app.core.permissions import has_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.booking import (
    BookingCancelRequest,
    BookingCreate,
    BookingRead,
    BookingStatusUpdate,
    TicketVerifyRequest,
    TicketVerifyResponse,
)
from app.schemas.common import PaginatedResponse
from app.services.booking_service import (
    create_booking,
    get_booking,
    list_bookings,
    update_booking_status,
    verify_and_check_in_ticket,
)

router = APIRouter(prefix="/bookings", tags=["Bookings"])


@router.get("", response_model=PaginatedResponse[BookingRead])
def get_bookings(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    search: str | None = None,
    status: str | None = None,
    trip_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PaginatedResponse[BookingRead]:
    role = current_user.role.name
    if not (has_permission(role, "bookings:read") or has_permission(role, "bookings:read_own")):
        raise ForbiddenException("Not authorized to view bookings")

    items, total = list_bookings(
        db,
        actor=current_user,
        page=page,
        page_size=page_size,
        search=search,
        status=status,
        trip_id=trip_id,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.get("/me", response_model=PaginatedResponse[BookingRead])
def get_my_bookings(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    search: str | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PaginatedResponse[BookingRead]:
    items, total = list_bookings(
        db,
        actor=current_user,
        page=page,
        page_size=page_size,
        search=search,
        status=status,
        only_mine=True,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.get("/{booking_id}", response_model=BookingRead)
def get_booking_detail(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> BookingRead:
    role = current_user.role.name
    if not (has_permission(role, "bookings:read") or has_permission(role, "bookings:read_own")):
        raise ForbiddenException("Not authorized to view bookings")
    return get_booking(db, booking_id, actor=current_user)


@router.post("", response_model=BookingRead, status_code=201)
def create_new_booking(
    payload: BookingCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> BookingRead:
    role = current_user.role.name
    if not (has_permission(role, "bookings:write") or has_permission(role, "bookings:write_own")):
        raise ForbiddenException("Not authorized to create bookings")
    return create_booking(db, payload, actor=current_user, idempotency_key=idempotency_key)


@router.patch("/{booking_id}/status", response_model=BookingRead)
def change_booking_status(
    booking_id: int,
    payload: BookingStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> BookingRead:
    role = current_user.role.name
    if not (has_permission(role, "bookings:write") or has_permission(role, "bookings:write_own")):
        raise ForbiddenException("Not authorized to update bookings")
    return update_booking_status(db, booking_id, payload, actor=current_user)


@router.patch("/{booking_id}/cancel", response_model=BookingRead)
def cancel_booking(
    booking_id: int,
    payload: BookingCancelRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> BookingRead:
    role = current_user.role.name
    if not (has_permission(role, "bookings:write") or has_permission(role, "bookings:write_own")):
        raise ForbiddenException("Not authorized to cancel bookings")
    return update_booking_status(
        db,
        booking_id,
        BookingStatusUpdate(status="cancelled", reason=payload.reason if payload else None),
        actor=current_user,
    )


@router.post("/verify-ticket", response_model=TicketVerifyResponse)
def verify_ticket_qr(
    payload: TicketVerifyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TicketVerifyResponse:
    role = current_user.role.name
    if not has_permission(role, "bookings:verify"):
        raise ForbiddenException("Not authorized to verify tickets")
    return verify_and_check_in_ticket(db, payload, actor=current_user)
