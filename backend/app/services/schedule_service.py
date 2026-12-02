from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.models.bus import Bus
from app.models.driver import Driver
from app.models.route import Route
from app.models.route_stop import RouteStop
from app.models.schedule import Schedule
from app.models.trip import Trip
from app.models.trip_event import TripEvent
from app.models.user import User
from app.schemas.schedule import ScheduleCreate, ScheduleRead, ScheduleUpdate
from app.services.audit_service import record_audit

WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def to_schedule_read(schedule: Schedule) -> ScheduleRead:
    return ScheduleRead(
        id=schedule.id,
        route_id=schedule.route_id,
        route_code=schedule.route.code,
        route_name=schedule.route.name,
        bus_id=schedule.bus_id,
        bus_number=schedule.bus.bus_number if schedule.bus else None,
        driver_id=schedule.driver_id,
        driver_name=schedule.driver.full_name if schedule.driver else None,
        departure_time=schedule.departure_time,
        arrival_time=schedule.arrival_time,
        duration_minutes=schedule.duration_minutes,
        fare=float(schedule.fare),
        days_of_week=schedule.days_of_week,
        effective_from=schedule.effective_from,
        effective_to=schedule.effective_to,
        is_published=schedule.is_published,
        is_active=schedule.is_active,
        created_at=schedule.created_at,
        updated_at=schedule.updated_at,
    )


def _validate_route_ready_for_schedule(db: Session, route_id: int, require_two_stops: bool) -> Route:
    route = db.scalar(
        select(Route)
        .options(joinedload(Route.route_stops).joinedload(RouteStop.stop))
        .where(Route.id == route_id)
    )
    if not route:
        raise NotFoundException("Route not found")
    if not route.is_active:
        raise ValidationException("Inactive routes cannot be scheduled")
    if require_two_stops:
        active_distinct_stops = {
            rs.stop_id for rs in route.route_stops if rs.stop and rs.stop.is_active
        }
        if len(active_distinct_stops) < 2:
            raise ValidationException(
                "Route must have at least two distinct active stops before publishing a schedule"
            )
    return route


def _validate_optional_refs(
    db: Session,
    bus_id: int | None,
    driver_id: int | None,
) -> tuple[Bus | None, Driver | None]:
    bus = None
    driver = None
    if bus_id is not None:
        bus = db.get(Bus, bus_id)
        if not bus:
            raise NotFoundException("Bus not found")
        if not bus.is_active or bus.status in {"maintenance", "inactive"}:
            raise ValidationException(f"Bus {bus.bus_number} is {bus.status} and cannot be assigned")
    if driver_id is not None:
        driver = db.get(Driver, driver_id)
        if not driver:
            raise NotFoundException("Driver not found")
        if driver.status in {"on_leave", "inactive"}:
            raise ValidationException(f"Driver {driver.full_name} is {driver.status} and cannot be assigned")
    return bus, driver


def list_schedules(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
    route_id: int | None = None,
    is_active: bool | None = None,
) -> tuple[list[ScheduleRead], int]:
    stmt = select(Schedule).options(
        joinedload(Schedule.route),
        joinedload(Schedule.bus),
        joinedload(Schedule.driver),
    )
    count_stmt = select(func.count(Schedule.id))

    if route_id is not None:
        stmt = stmt.where(Schedule.route_id == route_id)
        count_stmt = count_stmt.where(Schedule.route_id == route_id)

    if is_active is not None:
        stmt = stmt.where(Schedule.is_active == is_active)
        count_stmt = count_stmt.where(Schedule.is_active == is_active)

    total = db.scalar(count_stmt) or 0
    items = list(
        db.scalars(
            stmt.order_by(Schedule.departure_time.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    return [to_schedule_read(s) for s in items], total


def get_schedule_model(db: Session, schedule_id: int) -> Schedule:
    schedule = db.scalar(
        select(Schedule)
        .options(
            joinedload(Schedule.route).joinedload(Route.route_stops).joinedload(RouteStop.stop),
            joinedload(Schedule.bus),
            joinedload(Schedule.driver),
        )
        .where(Schedule.id == schedule_id)
    )
    if not schedule:
        raise NotFoundException("Schedule not found")
    return schedule


def _calc_duration(dep_time, arr_time) -> int:
    dep_dt = datetime.combine(date.today(), dep_time)
    arr_dt = datetime.combine(date.today(), arr_time)
    return int((arr_dt - dep_dt).total_seconds() // 60)


def create_schedule(db: Session, payload: ScheduleCreate, *, actor: User | None = None) -> ScheduleRead:
    route = _validate_route_ready_for_schedule(
        db, payload.route_id, require_two_stops=payload.is_published
    )
    _validate_optional_refs(db, payload.bus_id, payload.driver_id)
    if payload.arrival_time <= payload.departure_time:
        raise ValidationException("arrival_time must be after departure_time")

    duration = payload.duration_minutes or _calc_duration(payload.departure_time, payload.arrival_time)
    fare = payload.fare if payload.fare is not None else float(route.base_fare)

    schedule = Schedule(
        route_id=payload.route_id,
        bus_id=payload.bus_id,
        driver_id=payload.driver_id,
        departure_time=payload.departure_time,
        arrival_time=payload.arrival_time,
        duration_minutes=duration,
        fare=fare,
        days_of_week=payload.days_of_week,
        effective_from=payload.effective_from,
        effective_to=payload.effective_to,
        is_published=payload.is_published,
        is_active=payload.is_active,
    )
    db.add(schedule)
    db.flush()

    record_audit(
        db,
        action="create",
        entity_type="schedule",
        entity_id=schedule.id,
        details=f"Created schedule #{schedule.id} for route {route.code}",
        actor=actor,
    )
    db.commit()
    return to_schedule_read(get_schedule_model(db, schedule.id))


def update_schedule(
    db: Session,
    schedule_id: int,
    payload: ScheduleUpdate,
    *,
    actor: User | None = None,
) -> ScheduleRead:
    schedule = get_schedule_model(db, schedule_id)

    new_route_id = payload.route_id if payload.route_id is not None else schedule.route_id
    new_published = payload.is_published if payload.is_published is not None else schedule.is_published
    _validate_route_ready_for_schedule(db, new_route_id, require_two_stops=new_published)

    new_bus_id = payload.bus_id if payload.bus_id is not None else schedule.bus_id
    new_driver_id = payload.driver_id if payload.driver_id is not None else schedule.driver_id
    _validate_optional_refs(db, new_bus_id, new_driver_id)

    dep_time = payload.departure_time or schedule.departure_time
    arr_time = payload.arrival_time or schedule.arrival_time
    if arr_time <= dep_time:
        raise ValidationException("arrival_time must be after departure_time")

    for field in (
        "route_id",
        "bus_id",
        "driver_id",
        "departure_time",
        "arrival_time",
        "duration_minutes",
        "fare",
        "days_of_week",
        "effective_from",
        "effective_to",
        "is_published",
        "is_active",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(schedule, field, val)

    if payload.duration_minutes is None and (payload.departure_time or payload.arrival_time):
        schedule.duration_minutes = _calc_duration(schedule.departure_time, schedule.arrival_time)

    record_audit(
        db,
        action="update",
        entity_type="schedule",
        entity_id=schedule.id,
        details=f"Updated schedule #{schedule.id}",
        actor=actor,
    )
    db.commit()
    return to_schedule_read(get_schedule_model(db, schedule.id))


def delete_schedule(db: Session, schedule_id: int, *, actor: User | None = None) -> None:
    schedule = get_schedule_model(db, schedule_id)
    if db.scalar(select(Trip.id).where(Trip.schedule_id == schedule_id).limit(1)):
        raise ConflictException("Cannot delete a schedule with generated trips; deactivate it instead")

    record_audit(
        db,
        action="delete",
        entity_type="schedule",
        entity_id=schedule.id,
        details=f"Deleted schedule #{schedule.id}",
        actor=actor,
    )
    try:
        db.delete(schedule)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictException(
            "Cannot delete a schedule with generated trips or fare rules; deactivate it instead"
        ) from exc


def _create_trip_from_schedule(
    db: Session,
    sched: Schedule,
    service_date: date,
    *,
    actor: User | None = None,
) -> Trip | None:
    if not sched.route.is_active:
        return None
    active_stops = {rs.stop_id for rs in sched.route.route_stops if rs.stop and rs.stop.is_active}
    if len(active_stops) < 2:
        return None

    existing = db.scalar(
        select(Trip.id).where(
            Trip.schedule_id == sched.id,
            Trip.service_date == service_date,
        )
    )
    if existing:
        return None

    dep_dt = datetime.combine(service_date, sched.departure_time, tzinfo=timezone.utc)
    arr_dt = datetime.combine(service_date, sched.arrival_time, tzinfo=timezone.utc)
    if arr_dt <= dep_dt:
        arr_dt += timedelta(days=1)

    has_assignment = sched.bus_id is not None and sched.driver_id is not None
    total_seats = sched.bus.capacity if sched.bus else 40
    code = f"{sched.route.code}-{service_date.strftime('%Y%m%d')}-S{sched.id}"

    trip = Trip(
        trip_code=code,
        route_id=sched.route_id,
        schedule_id=sched.id,
        bus_id=sched.bus_id,
        driver_id=sched.driver_id,
        service_date=service_date,
        scheduled_departure=dep_dt,
        scheduled_arrival=arr_dt,
        status="assigned" if has_assignment else "scheduled",
        total_seats=total_seats,
        booked_seats=0,
        fare_amount=float(sched.fare or sched.route.base_fare),
        delay_minutes=0,
    )
    db.add(trip)
    db.flush()
    db.add(
        TripEvent(
            trip_id=trip.id,
            event_type="created",
            status=trip.status,
            recorded_by_user_id=actor.id if actor else None,
            notes=f"Generated from schedule #{sched.id}",
        )
    )
    return trip


def generate_trips_for_schedule(
    db: Session,
    schedule_id: int,
    service_date: date,
    *,
    actor: User | None = None,
) -> int:
    sched = get_schedule_model(db, schedule_id)
    if not sched.is_active or not sched.is_published:
        raise ValidationException("Schedule must be active and published to generate trips")
    _validate_route_ready_for_schedule(db, sched.route_id, require_two_stops=True)

    trip = _create_trip_from_schedule(db, sched, service_date, actor=actor)
    created = 1 if trip else 0
    record_audit(
        db,
        action="generate_trips",
        entity_type="schedule",
        entity_id=sched.id,
        details=f"Generated {created} trip(s) from schedule #{sched.id} for {service_date.isoformat()}",
        actor=actor,
    )
    db.commit()
    return created


def generate_trips_for_date(
    db: Session,
    service_date: date,
    *,
    actor: User | None = None,
) -> int:
    weekday = WEEKDAY_NAMES[service_date.weekday()]
    schedules = list(
        db.scalars(
            select(Schedule)
            .options(
                joinedload(Schedule.route).joinedload(Route.route_stops).joinedload(RouteStop.stop),
                joinedload(Schedule.bus),
            )
            .where(Schedule.is_active.is_(True), Schedule.is_published.is_(True))
        ).unique()
    )

    created_count = 0
    for sched in schedules:
        active_days = [d.strip() for d in sched.days_of_week.split(",") if d.strip()]
        if weekday not in active_days:
            continue
        if sched.effective_from and service_date < sched.effective_from:
            continue
        if sched.effective_to and service_date > sched.effective_to:
            continue

        if _create_trip_from_schedule(db, sched, service_date, actor=actor):
            created_count += 1

    record_audit(
        db,
        action="generate_trips",
        entity_type="schedule",
        details=f"Generated {created_count} trips for {service_date.isoformat()}",
        actor=actor,
    )
    db.commit()
    return created_count
