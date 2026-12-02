from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictException, NotFoundException
from app.models.booking import Booking
from app.models.route_stop import RouteStop
from app.models.stop import Stop
from app.models.trip_event import TripEvent
from app.models.user import User
from app.schemas.stop import StopCreate, StopUpdate
from app.services.audit_service import record_audit
from app.utils.geo import lookup_place_coords


def list_stops(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    zone: str | None = None,
    is_active: bool | None = None,
) -> tuple[list[Stop], int]:
    stmt = select(Stop)
    count_stmt = select(func.count(Stop.id))

    if search:
        term = f"%{search.strip()}%"
        cond = or_(
            Stop.code.ilike(term),
            Stop.name.ilike(term),
            Stop.zone.ilike(term),
            Stop.address.ilike(term),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if zone:
        stmt = stmt.where(Stop.zone == zone)
        count_stmt = count_stmt.where(Stop.zone == zone)

    if is_active is not None:
        stmt = stmt.where(Stop.is_active == is_active)
        count_stmt = count_stmt.where(Stop.is_active == is_active)

    total = db.scalar(count_stmt) or 0
    items = list(
        db.scalars(
            stmt.order_by(Stop.code.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    return items, total


def get_stop(db: Session, stop_id: int) -> Stop:
    stop = db.get(Stop, stop_id)
    if not stop:
        raise NotFoundException("Stop not found")
    return stop


def create_stop(db: Session, payload: StopCreate, *, actor: User | None = None) -> Stop:
    if db.scalar(select(Stop).where(Stop.code == payload.code.strip())):
        raise ConflictException("A stop with this code already exists")

    lat = payload.latitude
    lng = payload.longitude
    if lat is None or lng is None:
        inferred = lookup_place_coords(payload.name)
        if inferred:
            lat = lat if lat is not None else inferred[0]
            lng = lng if lng is not None else inferred[1]

    stop = Stop(
        code=payload.code.strip(),
        name=payload.name.strip(),
        zone=payload.zone.strip(),
        address=payload.address,
        latitude=lat,
        longitude=lng,
        is_active=payload.is_active,
    )
    db.add(stop)
    db.flush()

    record_audit(
        db,
        action="create",
        entity_type="stop",
        entity_id=stop.id,
        details=f"Created stop {stop.code} - {stop.name}",
        actor=actor,
    )
    db.commit()
    db.refresh(stop)
    return stop


def update_stop(
    db: Session,
    stop_id: int,
    payload: StopUpdate,
    *,
    actor: User | None = None,
) -> Stop:
    stop = get_stop(db, stop_id)

    if payload.code and payload.code.strip() != stop.code:
        if db.scalar(select(Stop).where(Stop.code == payload.code.strip())):
            raise ConflictException("A stop with this code already exists")
        stop.code = payload.code.strip()

    for field in ("name", "zone", "address", "latitude", "longitude", "is_active"):
        val = getattr(payload, field)
        if val is not None:
            setattr(stop, field, val.strip() if isinstance(val, str) else val)

    record_audit(
        db,
        action="update",
        entity_type="stop",
        entity_id=stop.id,
        details=f"Updated stop {stop.code} - {stop.name}",
        actor=actor,
    )
    db.commit()
    db.refresh(stop)
    return stop


def delete_stop(db: Session, stop_id: int, *, actor: User | None = None) -> None:
    stop = get_stop(db, stop_id)
    in_route = db.scalar(select(RouteStop.id).where(RouteStop.stop_id == stop_id).limit(1))
    in_event = db.scalar(select(TripEvent.id).where(TripEvent.stop_id == stop_id).limit(1))
    in_booking = db.scalar(
        select(Booking.id)
        .where(or_(Booking.boarding_stop_id == stop_id, Booking.alighting_stop_id == stop_id))
        .limit(1)
    )
    if in_route or in_event or in_booking:
        raise ConflictException(
            "Cannot delete a stop referenced by routes, trip events, or bookings; deactivate it instead"
        )

    record_audit(
        db,
        action="delete",
        entity_type="stop",
        entity_id=stop.id,
        details=f"Deleted stop {stop.code}",
        actor=actor,
    )
    try:
        db.delete(stop)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictException(
            "Cannot delete a stop referenced by existing records; deactivate it instead"
        ) from exc
