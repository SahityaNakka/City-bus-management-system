from datetime import date

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.core.exceptions import ForbiddenException
from app.core.permissions import RoleName
from app.db.session import get_db
from app.models.user import User
from app.schemas.booking import FareQuoteRead, PassengerType
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.trip import (
    TripAssignmentUpdate,
    TripCreate,
    TripEventCreate,
    TripRead,
    TripSeatMapRead,
    TripStatusUpdate,
    TripUpdate,
)
from app.services.booking_service import get_trip_seat_map, quote_trip_fare
from app.services.trip_service import (
    assign_trip,
    create_trip,
    delete_trip,
    get_trip,
    list_trips,
    record_trip_event,
    resolve_driver_for_user,
    update_trip,
    update_trip_status,
)

router = APIRouter(prefix="/trips", tags=["Trips"])
public_router = APIRouter(prefix="/public/trips", tags=["Public Trips"])


@public_router.get("/search", response_model=PaginatedResponse[TripRead])
def search_public_trips(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    search: str | None = None,
    origin: str | None = None,
    destination: str | None = None,
    service_date: date | None = None,
    db: Session = Depends(get_db),
) -> PaginatedResponse[TripRead]:
    items, total = list_trips(
        db,
        page=page,
        page_size=page_size,
        search=search,
        origin=origin,
        destination=destination,
        service_date=service_date,
        only_available=True,
        published_only=True,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@public_router.get("/{trip_id}/seats", response_model=TripSeatMapRead)
def get_public_trip_seats(
    trip_id: int,
    response: Response,
    db: Session = Depends(get_db),
) -> TripSeatMapRead:
    response.headers["Cache-Control"] = "no-store, max-age=0"
    return get_trip_seat_map(db, trip_id)


@public_router.get("/{trip_id}/fare-quote", response_model=FareQuoteRead)
def get_public_trip_fare_quote(
    trip_id: int,
    passenger_type: PassengerType = "regular",
    boarding_stop_id: int | None = None,
    alighting_stop_id: int | None = None,
    db: Session = Depends(get_db),
) -> FareQuoteRead:
    return quote_trip_fare(
        db,
        trip_id,
        passenger_type=passenger_type,
        boarding_stop_id=boarding_stop_id,
        alighting_stop_id=alighting_stop_id,
    )


@router.get("", response_model=PaginatedResponse[TripRead])
def get_trips(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    search: str | None = None,
    route_id: int | None = None,
    driver_id: int | None = None,
    bus_id: int | None = None,
    service_date: date | None = None,
    status: str | None = None,
    origin: str | None = None,
    destination: str | None = None,
    only_available: bool = False,
    published_only: bool = False,
    mine: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:read")),
) -> PaginatedResponse[TripRead]:
    effective_driver_id = driver_id
    if mine or current_user.role.name == RoleName.DRIVER.value:
        driver = resolve_driver_for_user(db, current_user)
        if driver:
            effective_driver_id = driver.id
        elif current_user.role.name == RoleName.DRIVER.value:
            return PaginatedResponse.create(items=[], total=0, page=page, page_size=page_size)

    items, total = list_trips(
        db,
        page=page,
        page_size=page_size,
        search=search,
        route_id=route_id,
        driver_id=effective_driver_id,
        bus_id=bus_id,
        service_date=service_date,
        status=status,
        origin=origin,
        destination=destination,
        only_available=only_available,
        published_only=published_only,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.get("/{trip_id}", response_model=TripRead)
def get_trip_detail(
    trip_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:read")),
) -> TripRead:
    trip = get_trip(db, trip_id)
    if current_user.role.name == RoleName.DRIVER.value:
        driver = resolve_driver_for_user(db, current_user)
        if not driver or trip.driver_id != driver.id:
            raise ForbiddenException("Drivers can only view trips assigned to them")
    return trip


@router.get("/{trip_id}/seats", response_model=TripSeatMapRead)
def get_trip_seats(
    trip_id: int,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:read")),
) -> TripSeatMapRead:
    if current_user.role.name == RoleName.DRIVER.value:
        trip = get_trip(db, trip_id)
        driver = resolve_driver_for_user(db, current_user)
        if not driver or trip.driver_id != driver.id:
            raise ForbiddenException("Drivers can only view trips assigned to them")
    response.headers["Cache-Control"] = "no-store, max-age=0"
    return get_trip_seat_map(db, trip_id)


@router.post("", response_model=TripRead, status_code=201)
def create_new_trip(
    payload: TripCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:write")),
) -> TripRead:
    return create_trip(db, payload, actor=current_user)


@router.put("/{trip_id}", response_model=TripRead)
@router.patch("/{trip_id}", response_model=TripRead)
def update_existing_trip(
    trip_id: int,
    payload: TripUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:write")),
) -> TripRead:
    return update_trip(db, trip_id, payload, actor=current_user)


@router.patch("/{trip_id}/assignment", response_model=TripRead)
def assign_bus_and_driver(
    trip_id: int,
    payload: TripAssignmentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:assign")),
) -> TripRead:
    return assign_trip(db, trip_id, payload, actor=current_user)


@router.patch("/{trip_id}/status", response_model=TripRead)
def change_trip_status(
    trip_id: int,
    payload: TripStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:operate")),
) -> TripRead:
    return update_trip_status(db, trip_id, payload, actor=current_user)


@router.post("/{trip_id}/events", response_model=TripRead, status_code=201)
def add_trip_event(
    trip_id: int,
    payload: TripEventCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:operate")),
) -> TripRead:
    return record_trip_event(db, trip_id, payload, actor=current_user)


@router.delete("/{trip_id}", response_model=MessageResponse)
def remove_trip(
    trip_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("trips:write")),
) -> MessageResponse:
    delete_trip(db, trip_id, actor=current_user)
    return MessageResponse(message="Trip deleted")
