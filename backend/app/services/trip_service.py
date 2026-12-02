from datetime import date, datetime, timezone
import uuid

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased, joinedload

from app.core.exceptions import (
    ConflictException,
    ForbiddenException,
    NotFoundException,
    ValidationException,
)
from app.core.permissions import RoleName
from app.models.booking import Booking
from app.models.bus import Bus
from app.models.driver import Driver
from app.models.route import Route
from app.models.route_stop import RouteStop
from app.models.schedule import Schedule
from app.models.stop import Stop
from app.models.trip import Trip
from app.models.trip_event import TripEvent
from app.models.user import User
from app.schemas.trip import (
    TripAssignmentUpdate,
    TripCreate,
    TripEventCreate,
    TripEventRead,
    TripRead,
    TripStatusUpdate,
    TripUpdate,
)
from app.services.audit_service import record_audit

ALLOWED_TRIP_TRANSITIONS: dict[str, set[str]] = {
    "scheduled": {"assigned", "boarding", "in_progress", "delayed", "cancelled"},
    "assigned": {"boarding", "in_progress", "delayed", "cancelled"},
    "boarding": {"in_progress", "delayed", "cancelled"},
    "in_progress": {"delayed", "completed", "cancelled"},
    "delayed": {"assigned", "boarding", "in_progress", "completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}


def to_trip_event_read(event: TripEvent) -> TripEventRead:
    return TripEventRead(
        id=event.id,
        trip_id=event.trip_id,
        event_type=event.event_type,
        status=event.status,
        stop_id=event.stop_id,
        stop_name=event.stop.name if event.stop else None,
        recorded_by_user_id=event.recorded_by_user_id,
        recorded_by_name=event.recorded_by.full_name if event.recorded_by else None,
        passenger_count=event.passenger_count,
        delay_reason=event.delay_reason,
        notes=event.notes,
        recorded_at=event.recorded_at,
    )


def _count_unavailable_seats(csv_str: str | None, total_seats: int) -> int:
    if not csv_str:
        return 0
    seen: set[int] = set()
    for part in str(csv_str).split(","):
        cleaned = part.strip().upper().lstrip("S")
        if cleaned.isdigit():
            val = int(cleaned)
            if 1 <= val <= total_seats:
                seen.add(val)
    return len(seen)


def to_trip_read(trip: Trip) -> TripRead:
    unavail_count = _count_unavailable_seats(trip.unavailable_seats, trip.total_seats)
    return TripRead(
        id=trip.id,
        trip_code=trip.trip_code,
        route_id=trip.route_id,
        route_code=trip.route.code,
        route_name=trip.route.name,
        origin=trip.route.origin,
        destination=trip.route.destination,
        schedule_id=trip.schedule_id,
        bus_id=trip.bus_id,
        bus_number=trip.bus.bus_number if trip.bus else None,
        bus_name=trip.bus.model if trip.bus else None,
        bus_type=trip.bus.bus_type if trip.bus else None,
        driver_id=trip.driver_id,
        driver_name=trip.driver.full_name if trip.driver else None,
        service_date=trip.service_date,
        scheduled_departure=trip.scheduled_departure,
        scheduled_arrival=trip.scheduled_arrival,
        actual_departure=trip.actual_departure,
        actual_arrival=trip.actual_arrival,
        status=trip.status,
        total_seats=trip.total_seats,
        booked_seats=trip.booked_seats,
        available_seats=max(0, trip.total_seats - trip.booked_seats - unavail_count),
        passenger_count=trip.passenger_count,
        fare_amount=float(trip.fare_amount),
        delay_minutes=trip.delay_minutes,
        delay_reason=trip.delay_reason,
        cancellation_reason=trip.cancellation_reason,
        notes=trip.notes,
        events=[to_trip_event_read(ev) for ev in trip.events],
        created_at=trip.created_at,
        updated_at=trip.updated_at,
    )


def _check_bus_and_driver_availability(
    db: Session,
    *,
    bus_id: int | None,
    driver_id: int | None,
    service_date: date,
    dep: datetime,
    arr: datetime,
    min_capacity: int = 0,
    exclude_trip_id: int | None = None,
) -> tuple[Bus | None, Driver | None]:
    bus: Bus | None = None
    driver: Driver | None = None

    if bus_id is not None:
        bus = db.get(Bus, bus_id)
        if not bus:
            raise NotFoundException("Bus not found")
        if not bus.is_active or bus.status in {"maintenance", "inactive"}:
            raise ConflictException(
                f"Bus {bus.bus_number} is currently '{bus.status}' and cannot be assigned"
            )
        if bus.capacity < min_capacity:
            raise ValidationException(
                f"Bus {bus.bus_number} capacity ({bus.capacity}) is smaller than booked seats ({min_capacity})"
            )

        bus_conflict_stmt = select(Trip).where(
            Trip.bus_id == bus_id,
            Trip.service_date == service_date,
            Trip.status.notin_(["cancelled", "completed"]),
            Trip.scheduled_departure < arr,
            Trip.scheduled_arrival > dep,
        )
        if exclude_trip_id is not None:
            bus_conflict_stmt = bus_conflict_stmt.where(Trip.id != exclude_trip_id)
        conflict_trip = db.scalar(bus_conflict_stmt.limit(1))
        if conflict_trip:
            raise ConflictException(
                f"Bus {bus.bus_number} is already assigned to overlapping trip {conflict_trip.trip_code}"
            )

    if driver_id is not None:
        driver = db.get(Driver, driver_id)
        if not driver:
            raise NotFoundException("Driver not found")
        if driver.status in {"on_leave", "inactive"}:
            raise ConflictException(
                f"Driver {driver.full_name} is currently '{driver.status}' and cannot be assigned"
            )

        drv_conflict_stmt = select(Trip).where(
            Trip.driver_id == driver_id,
            Trip.service_date == service_date,
            Trip.status.notin_(["cancelled", "completed"]),
            Trip.scheduled_departure < arr,
            Trip.scheduled_arrival > dep,
        )
        if exclude_trip_id is not None:
            drv_conflict_stmt = drv_conflict_stmt.where(Trip.id != exclude_trip_id)
        conflict_trip = db.scalar(drv_conflict_stmt.limit(1))
        if conflict_trip:
            raise ConflictException(
                f"Driver {driver.full_name} is already assigned to overlapping trip {conflict_trip.trip_code}"
            )

    return bus, driver


def list_trips(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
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
) -> tuple[list[TripRead], int]:
    stmt = (
        select(Trip)
        .join(Route, Trip.route_id == Route.id)
        .outerjoin(Schedule, Trip.schedule_id == Schedule.id)
        .options(
            joinedload(Trip.route),
            joinedload(Trip.bus),
            joinedload(Trip.driver),
            joinedload(Trip.events).joinedload(TripEvent.stop),
            joinedload(Trip.events).joinedload(TripEvent.recorded_by),
        )
    )
    count_stmt = (
        select(func.count(Trip.id))
        .join(Route, Trip.route_id == Route.id)
        .outerjoin(Schedule, Trip.schedule_id == Schedule.id)
    )

    if search:
        term = f"%{search.strip()}%"
        cond = or_(
            Trip.trip_code.ilike(term),
            Route.code.ilike(term),
            Route.name.ilike(term),
            Route.origin.ilike(term),
            Route.destination.ilike(term),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if route_id is not None:
        stmt = stmt.where(Trip.route_id == route_id)
        count_stmt = count_stmt.where(Trip.route_id == route_id)

    if driver_id is not None:
        stmt = stmt.where(Trip.driver_id == driver_id)
        count_stmt = count_stmt.where(Trip.driver_id == driver_id)

    if bus_id is not None:
        stmt = stmt.where(Trip.bus_id == bus_id)
        count_stmt = count_stmt.where(Trip.bus_id == bus_id)

    if service_date is not None:
        stmt = stmt.where(Trip.service_date == service_date)
        count_stmt = count_stmt.where(Trip.service_date == service_date)

    if status:
        stmt = stmt.where(Trip.status == status)
        count_stmt = count_stmt.where(Trip.status == status)

    if origin and destination:
        o_term = f"%{origin.strip()}%"
        d_term = f"%{destination.strip()}%"
        rs1 = aliased(RouteStop)
        rs2 = aliased(RouteStop)
        s1 = aliased(Stop)
        s2 = aliased(Stop)
        stop_pair_match = exists(
            select(rs1.id)
            .join(s1, rs1.stop_id == s1.id)
            .join(rs2, rs2.route_id == rs1.route_id)
            .join(s2, rs2.stop_id == s2.id)
            .where(
                rs1.route_id == Route.id,
                rs1.stop_order < rs2.stop_order,
                or_(s1.name.ilike(o_term), s1.code.ilike(o_term)),
                or_(s2.name.ilike(d_term), s2.code.ilike(d_term)),
            )
        )
        cond = or_(
            and_(Route.origin.ilike(o_term), Route.destination.ilike(d_term)),
            stop_pair_match,
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)
    elif origin:
        o_term = f"%{origin.strip()}%"
        rs1 = aliased(RouteStop)
        s1 = aliased(Stop)
        stop_match = exists(
            select(rs1.id)
            .join(s1, rs1.stop_id == s1.id)
            .where(rs1.route_id == Route.id, or_(s1.name.ilike(o_term), s1.code.ilike(o_term)))
        )
        cond = or_(Route.origin.ilike(o_term), stop_match)
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)
    elif destination:
        d_term = f"%{destination.strip()}%"
        rs2 = aliased(RouteStop)
        s2 = aliased(Stop)
        stop_match = exists(
            select(rs2.id)
            .join(s2, rs2.stop_id == s2.id)
            .where(
                rs2.route_id == Route.id,
                rs2.stop_order > 1,
                or_(s2.name.ilike(d_term), s2.code.ilike(d_term)),
            )
        )
        cond = or_(Route.destination.ilike(d_term), stop_match)
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if only_available:
        avail_cond = (Trip.total_seats - Trip.booked_seats) > 0
        stmt = stmt.where(avail_cond)
        count_stmt = count_stmt.where(avail_cond)

    if published_only:
        pub_cond = (
            Route.is_active.is_(True)
            & Trip.status.notin_(["cancelled", "completed"])
            & or_(Trip.schedule_id.is_(None), Schedule.is_published.is_(True))
        )
        stmt = stmt.where(pub_cond)
        count_stmt = count_stmt.where(pub_cond)

    total = db.scalar(count_stmt) or 0
    trips = list(
        db.scalars(
            stmt.order_by(Trip.scheduled_departure.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).unique()
    )
    return [to_trip_read(t) for t in trips], total


def get_trip_model(db: Session, trip_id: int) -> Trip:
    trip = db.scalar(
        select(Trip)
        .options(
            joinedload(Trip.route),
            joinedload(Trip.bus),
            joinedload(Trip.driver),
            joinedload(Trip.events).joinedload(TripEvent.stop),
            joinedload(Trip.events).joinedload(TripEvent.recorded_by),
        )
        .where(Trip.id == trip_id)
    )
    if not trip:
        raise NotFoundException("Trip not found")
    return trip


def get_trip(db: Session, trip_id: int) -> TripRead:
    return to_trip_read(get_trip_model(db, trip_id))


def create_trip(db: Session, payload: TripCreate, *, actor: User | None = None) -> TripRead:
    route = db.get(Route, payload.route_id)
    if not route:
        raise NotFoundException("Route not found")
    if not route.is_active:
        raise ValidationException("Inactive routes cannot be used for new trips")
    if payload.scheduled_arrival <= payload.scheduled_departure:
        raise ValidationException("scheduled_arrival must be after scheduled_departure")

    bus, _driver = _check_bus_and_driver_availability(
        db,
        bus_id=payload.bus_id,
        driver_id=payload.driver_id,
        service_date=payload.service_date,
        dep=payload.scheduled_departure,
        arr=payload.scheduled_arrival,
    )

    trip_code = (
        payload.trip_code.strip()
        if payload.trip_code
        else f"{route.code}-{payload.service_date.strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}"
    )
    if db.scalar(select(Trip).where(Trip.trip_code == trip_code)):
        raise ConflictException("Trip code already exists")

    initial_status = "assigned" if (payload.bus_id and payload.driver_id) else "scheduled"

    trip = Trip(
        trip_code=trip_code,
        route_id=route.id,
        schedule_id=payload.schedule_id,
        bus_id=payload.bus_id,
        driver_id=payload.driver_id,
        service_date=payload.service_date,
        scheduled_departure=payload.scheduled_departure,
        scheduled_arrival=payload.scheduled_arrival,
        status=initial_status,
        total_seats=bus.capacity if bus else 40,
        booked_seats=0,
        fare_amount=payload.fare_amount if payload.fare_amount is not None else float(route.base_fare),
        delay_minutes=0,
        notes=payload.notes,
    )
    db.add(trip)
    db.flush()

    db.add(
        TripEvent(
            trip_id=trip.id,
            event_type="created",
            status=initial_status,
            recorded_by_user_id=actor.id if actor else None,
            notes=payload.notes or "Trip created",
        )
    )

    record_audit(
        db,
        action="create",
        entity_type="trip",
        entity_id=trip.id,
        details=f"Created trip {trip.trip_code} ({initial_status})",
        actor=actor,
    )
    db.commit()
    return get_trip(db, trip.id)


def assign_trip(
    db: Session,
    trip_id: int,
    payload: TripAssignmentUpdate,
    *,
    actor: User,
) -> TripRead:
    trip = get_trip_model(db, trip_id)
    if trip.status in {"completed", "cancelled"}:
        raise ConflictException(f"Cannot reassign a {trip.status} trip")

    bus, driver = _check_bus_and_driver_availability(
        db,
        bus_id=payload.bus_id,
        driver_id=payload.driver_id,
        service_date=trip.service_date,
        dep=trip.scheduled_departure,
        arr=trip.scheduled_arrival,
        min_capacity=trip.booked_seats,
        exclude_trip_id=trip.id,
    )

    prev_info = f"bus={trip.bus.bus_number if trip.bus else 'unassigned'}, driver={trip.driver.full_name if trip.driver else 'unassigned'}"
    trip.bus_id = bus.id
    trip.driver_id = driver.id
    trip.total_seats = bus.capacity
    if trip.status == "scheduled":
        trip.status = "assigned"

    reason_text = payload.reason or "Dispatcher assignment"
    db.add(
        TripEvent(
            trip_id=trip.id,
            event_type="assignment",
            status=trip.status,
            recorded_by_user_id=actor.id,
            notes=f"Assigned {bus.bus_number} & {driver.full_name} ({reason_text})",
        )
    )
    record_audit(
        db,
        action="assign",
        entity_type="trip",
        entity_id=trip.id,
        details=f"Trip {trip.trip_code} reassigned from [{prev_info}] to [bus={bus.bus_number}, driver={driver.full_name}]. Reason: {reason_text}",
        actor=actor,
    )
    db.commit()
    return get_trip(db, trip.id)


def update_trip(
    db: Session,
    trip_id: int,
    payload: TripUpdate,
    *,
    actor: User | None = None,
) -> TripRead:
    trip = get_trip_model(db, trip_id)
    if trip.status in {"completed", "cancelled"}:
        raise ConflictException("Cannot edit a completed or cancelled trip")

    dep = payload.scheduled_departure or trip.scheduled_departure
    arr = payload.scheduled_arrival or trip.scheduled_arrival
    if arr <= dep:
        raise ValidationException("scheduled_arrival must be after scheduled_departure")

    target_bus_id = payload.bus_id if payload.bus_id is not None else trip.bus_id
    target_driver_id = payload.driver_id if payload.driver_id is not None else trip.driver_id

    bus, _driver = _check_bus_and_driver_availability(
        db,
        bus_id=target_bus_id,
        driver_id=target_driver_id,
        service_date=trip.service_date,
        dep=dep,
        arr=arr,
        min_capacity=trip.booked_seats,
        exclude_trip_id=trip.id,
    )

    trip.bus_id = target_bus_id
    trip.driver_id = target_driver_id
    if bus:
        trip.total_seats = bus.capacity
    trip.scheduled_departure = dep
    trip.scheduled_arrival = arr
    if trip.status == "scheduled" and trip.bus_id and trip.driver_id:
        trip.status = "assigned"

    if payload.fare_amount is not None:
        trip.fare_amount = payload.fare_amount
    if payload.notes is not None:
        trip.notes = payload.notes

    record_audit(
        db,
        action="update",
        entity_type="trip",
        entity_id=trip.id,
        details=f"Updated trip {trip.trip_code}",
        actor=actor,
    )
    db.commit()
    return get_trip(db, trip.id)


def resolve_driver_for_user(db: Session, user: User) -> Driver | None:
    driver = db.scalar(select(Driver).where(Driver.user_id == user.id))
    if driver:
        return driver
    if user.phone:
        candidates = list(
            db.scalars(
                select(Driver).where(Driver.user_id.is_(None), Driver.phone == user.phone)
            )
        )
        if len(candidates) == 1:
            return candidates[0]
    return None


def update_trip_status(
    db: Session,
    trip_id: int,
    payload: TripStatusUpdate,
    *,
    actor: User,
) -> TripRead:
    trip = get_trip_model(db, trip_id)

    if actor.role.name == RoleName.DRIVER.value:
        driver = resolve_driver_for_user(db, actor)
        if not driver or trip.driver_id != driver.id:
            raise ForbiddenException("Drivers can only update trips assigned to them")
        if payload.status == "cancelled":
            raise ForbiddenException("Drivers cannot cancel trips; contact a dispatcher or manager")

    if payload.status != trip.status:
        allowed = ALLOWED_TRIP_TRANSITIONS.get(trip.status, set())
        if payload.status not in allowed:
            raise ValidationException(
                f"Cannot transition trip from '{trip.status}' to '{payload.status}'"
            )

    now = datetime.now(timezone.utc)
    trip.status = payload.status
    if payload.delay_minutes is not None:
        trip.delay_minutes = payload.delay_minutes
    if payload.delay_reason is not None:
        trip.delay_reason = payload.delay_reason
    if payload.cancellation_reason is not None:
        trip.cancellation_reason = payload.cancellation_reason

    if payload.status == "in_progress" and trip.actual_departure is None:
        trip.actual_departure = now
        if trip.driver and trip.driver.status == "available":
            trip.driver.status = "assigned"
    elif payload.status == "completed":
        if trip.actual_departure is None:
            trip.actual_departure = now
        trip.actual_arrival = now
        if trip.driver and trip.driver.status == "assigned":
            trip.driver.status = "available"
    elif payload.status == "cancelled":
        if trip.driver and trip.driver.status == "assigned":
            trip.driver.status = "available"

    db.add(
        TripEvent(
            trip_id=trip.id,
            event_type="status_change",
            status=payload.status,
            stop_id=payload.stop_id,
            recorded_by_user_id=actor.id,
            delay_reason=payload.delay_reason,
            notes=payload.notes or payload.cancellation_reason or f"Status updated to {payload.status}",
        )
    )

    if payload.status in {"delayed", "cancelled"}:
        from app.models.engagement import Notification

        booked_users = set(
            db.scalars(
                select(Booking.user_id).where(Booking.trip_id == trip.id, Booking.status != "cancelled")
            )
        )
        for uid in booked_users:
            db.add(
                Notification(
                    user_id=uid,
                    title=(
                        f"Trip {trip.trip_code} Delayed"
                        if payload.status == "delayed"
                        else f"Trip {trip.trip_code} Cancelled"
                    ),
                    message=(
                        payload.delay_reason
                        or payload.cancellation_reason
                        or payload.notes
                        or f"Your booked trip {trip.trip_code} status is now {payload.status}."
                    ),
                    category="delay" if payload.status == "delayed" else "cancellation",
                    severity="warning" if payload.status == "delayed" else "critical",
                    related_trip_id=trip.id,
                    is_read=False,
                )
            )

    record_audit(
        db,
        action="status_update",
        entity_type="trip",
        entity_id=trip.id,
        details=f"Trip {trip.trip_code} -> {payload.status}",
        actor=actor,
    )
    db.commit()
    return get_trip(db, trip.id)


def record_trip_event(
    db: Session,
    trip_id: int,
    payload: TripEventCreate,
    *,
    actor: User,
) -> TripRead:
    trip = get_trip_model(db, trip_id)

    if actor.role.name == RoleName.DRIVER.value:
        driver = resolve_driver_for_user(db, actor)
        if not driver or trip.driver_id != driver.id:
            raise ForbiddenException("Drivers can only log events for their own assigned trips")

    if trip.status in {"completed", "cancelled"}:
        raise ConflictException(f"Cannot record events on a {trip.status} trip")

    if payload.stop_id is not None and not db.get(Stop, payload.stop_id):
        raise NotFoundException("Stop not found")

    if payload.passenger_count is not None:
        if payload.passenger_count < 0 or payload.passenger_count > trip.total_seats:
            raise ValidationException(
                f"Passenger count must be between 0 and bus capacity ({trip.total_seats})"
            )
        trip.passenger_count = payload.passenger_count

    now = datetime.now(timezone.utc)
    if payload.event_type == "departure":
        if trip.actual_departure is None:
            trip.actual_departure = now
        if trip.status in {"scheduled", "assigned", "boarding"}:
            trip.status = "in_progress"
    elif payload.event_type == "arrival":
        if trip.actual_departure is None:
            trip.actual_departure = now
        trip.actual_arrival = now
        trip.status = "completed"
    elif payload.event_type == "delay":
        trip.status = "delayed"
        if payload.delay_minutes is not None:
            trip.delay_minutes = payload.delay_minutes
        if payload.delay_reason is not None:
            trip.delay_reason = payload.delay_reason

    db.add(
        TripEvent(
            trip_id=trip.id,
            event_type=payload.event_type,
            status=trip.status,
            stop_id=payload.stop_id,
            recorded_by_user_id=actor.id,
            passenger_count=payload.passenger_count,
            delay_reason=payload.delay_reason,
            notes=payload.notes or f"Recorded {payload.event_type}",
        )
    )
    if payload.event_type == "delay":
        from app.models.engagement import Notification

        booked_users = set(
            db.scalars(
                select(Booking.user_id).where(Booking.trip_id == trip.id, Booking.status != "cancelled")
            )
        )
        for uid in booked_users:
            db.add(
                Notification(
                    user_id=uid,
                    title=f"Trip {trip.trip_code} Delay Alert",
                    message=payload.notes or f"Delay reported ({payload.delay_reason or 'traffic'}) on {trip.trip_code}.",
                    category="delay",
                    severity="warning",
                    related_trip_id=trip.id,
                    is_read=False,
                )
            )
    record_audit(
        db,
        action=f"trip_{payload.event_type}",
        entity_type="trip",
        entity_id=trip.id,
        details=f"Trip {trip.trip_code}: {payload.event_type} (pax={payload.passenger_count}, notes={payload.notes})",
        actor=actor,
    )
    db.commit()
    return get_trip(db, trip.id)


def delete_trip(db: Session, trip_id: int, *, actor: User | None = None) -> None:
    trip = get_trip_model(db, trip_id)
    has_bookings = db.scalar(select(Booking.id).where(Booking.trip_id == trip_id).limit(1))
    if trip.booked_seats > 0 or has_bookings:
        raise ConflictException("Cannot delete a trip with booking records; cancel it instead")

    record_audit(
        db,
        action="delete",
        entity_type="trip",
        entity_id=trip.id,
        details=f"Deleted trip {trip.trip_code}",
        actor=actor,
    )
    try:
        db.delete(trip)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictException("Cannot delete a trip referenced by existing bookings; cancel it instead") from exc
