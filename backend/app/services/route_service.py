from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.models.fare_rule import FareRule
from app.models.route import Route
from app.models.route_stop import RouteStop
from app.models.schedule import Schedule
from app.models.stop import Stop
from app.models.trip import Trip
from app.models.user import User
from app.schemas.fare_rule import FareRuleCreate, FareRuleUpdate
from app.schemas.route import (
    RouteCreate,
    RouteEstimateResponse,
    RouteEstimateStopRead,
    RouteRead,
    RouteStopInput,
    RouteStopRead,
    RouteUpdate,
)
from app.services.audit_service import record_audit
from app.utils.geo import (
    compute_stop_timeline_metrics,
    estimate_duration_minutes,
    estimate_road_distance_km,
    lookup_place_coords,
)


def to_route_read(route: Route) -> RouteRead:
    stops = [
        RouteStopRead(
            id=rs.id,
            stop_id=rs.stop_id,
            stop_code=rs.stop.code,
            stop_name=rs.stop.name,
            stop_zone=rs.stop.zone,
            stop_order=rs.stop_order,
            distance_from_start_km=rs.distance_from_start_km,
            minutes_from_start=rs.minutes_from_start,
        )
        for rs in sorted(route.route_stops, key=lambda item: item.stop_order)
    ]
    return RouteRead(
        id=route.id,
        code=route.code,
        name=route.name,
        origin=route.origin,
        destination=route.destination,
        distance_km=route.distance_km,
        distance_note=route.distance_note,
        estimated_duration_min=route.estimated_duration_min,
        base_fare=float(route.base_fare),
        is_active=route.is_active,
        stops=stops,
        fare_rules=list(route.fare_rules),
        created_at=route.created_at,
        updated_at=route.updated_at,
    )


def _sync_route_stops(db: Session, route: Route, stop_inputs: list[RouteStopInput]) -> None:
    seen_orders: set[int] = set()
    seen_stops: set[int] = set()
    route.route_stops.clear()
    db.flush()

    ordered_inputs = sorted(stop_inputs, key=lambda item: item.stop_order)
    resolved_stops: list[Stop] = []
    coords_list: list[tuple[float, float] | None] = []

    for item in ordered_inputs:
        if item.stop_order in seen_orders:
            raise ValidationException(f"Duplicate stop sequence {item.stop_order}")
        if item.stop_id in seen_stops:
            raise ValidationException(f"Stop {item.stop_id} cannot appear twice on the same route")
        stop = db.get(Stop, item.stop_id)
        if not stop:
            raise NotFoundException(f"Stop {item.stop_id} not found")
        if not stop.is_active:
            raise ValidationException(f"Stop '{stop.name}' is inactive and cannot be added to a route")
        seen_orders.add(item.stop_order)
        seen_stops.add(item.stop_id)
        resolved_stops.append(stop)
        if stop.latitude is not None and stop.longitude is not None:
            coords_list.append((stop.latitude, stop.longitude))
        else:
            coords_list.append(lookup_place_coords(stop.name))

    computed_metrics, _total_km, _total_min = compute_stop_timeline_metrics(coords_list)

    for idx, item in enumerate(ordered_inputs):
        calc_dist, calc_min = computed_metrics[idx] if idx < len(computed_metrics) else (0.0, 0)
        needs_auto = (
            item.stop_order > 1
            and item.distance_from_start_km == 0
            and item.minutes_from_start == 0
        )
        route.route_stops.append(
            RouteStop(
                stop_id=item.stop_id,
                stop_order=item.stop_order,
                distance_from_start_km=calc_dist if needs_auto else item.distance_from_start_km,
                minutes_from_start=calc_min if needs_auto else item.minutes_from_start,
            )
        )


def estimate_route_metrics(
    db: Session,
    *,
    origin: str | None = None,
    destination: str | None = None,
    stop_ids: list[int] | None = None,
) -> RouteEstimateResponse:
    all_stops = list(db.scalars(select(Stop).where(Stop.is_active.is_(True))))
    stop_coord_rows = [(s.name, s.latitude, s.longitude) for s in all_stops]

    if stop_ids and len(stop_ids) >= 2:
        stop_by_id = {s.id: s for s in all_stops}
        ordered_stops = [stop_by_id[sid] for sid in stop_ids if sid in stop_by_id]
        if len(ordered_stops) >= 2:
            coords_list = [
                (s.latitude, s.longitude)
                if (s.latitude is not None and s.longitude is not None)
                else lookup_place_coords(s.name, stop_coord_rows)
                for s in ordered_stops
            ]
            if all(c is not None for c in coords_list):
                metrics, total_km, total_min = compute_stop_timeline_metrics(coords_list)
                est_stops = [
                    RouteEstimateStopRead(
                        stop_id=st.id,
                        stop_code=st.code,
                        stop_name=st.name,
                        stop_order=idx + 1,
                        distance_from_start_km=metrics[idx][0],
                        minutes_from_start=metrics[idx][1],
                    )
                    for idx, st in enumerate(ordered_stops)
                ]
                return RouteEstimateResponse(
                    matched=True,
                    distance_km=total_km,
                    estimated_duration_min=total_min,
                    stops=est_stops,
                )

    origin_coords = lookup_place_coords(origin, stop_coord_rows)
    dest_coords = lookup_place_coords(destination, stop_coord_rows)
    if origin_coords and dest_coords:
        dist_km = estimate_road_distance_km(
            origin_coords[0], origin_coords[1], dest_coords[0], dest_coords[1]
        )
        intermediate = max(0, len(stop_ids) - 2) if stop_ids else 0
        dur_min = estimate_duration_minutes(dist_km, intermediate_stops=intermediate)
        return RouteEstimateResponse(
            matched=True,
            distance_km=dist_km,
            estimated_duration_min=dur_min,
            stops=[],
        )

    return RouteEstimateResponse(matched=False, distance_km=None, estimated_duration_min=None, stops=[])


def list_routes(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    is_active: bool | None = None,
) -> tuple[list[RouteRead], int]:
    stmt = select(Route).options(
        joinedload(Route.route_stops).joinedload(RouteStop.stop),
        joinedload(Route.fare_rules),
    )
    count_stmt = select(func.count(Route.id))

    if search:
        term = f"%{search.strip()}%"
        cond = or_(
            Route.code.ilike(term),
            Route.name.ilike(term),
            Route.origin.ilike(term),
            Route.destination.ilike(term),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if is_active is not None:
        stmt = stmt.where(Route.is_active == is_active)
        count_stmt = count_stmt.where(Route.is_active == is_active)

    total = db.scalar(count_stmt) or 0
    items = list(
        db.scalars(
            stmt.order_by(Route.code.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).unique()
    )
    return [to_route_read(r) for r in items], total


def get_route_model(db: Session, route_id: int) -> Route:
    route = db.scalar(
        select(Route)
        .options(
            joinedload(Route.route_stops).joinedload(RouteStop.stop),
            joinedload(Route.fare_rules),
        )
        .where(Route.id == route_id)
    )
    if not route:
        raise NotFoundException("Route not found")
    return route


def get_route(db: Session, route_id: int) -> RouteRead:
    return to_route_read(get_route_model(db, route_id))


def replace_route_stops(
    db: Session,
    route_id: int,
    stop_inputs: list[RouteStopInput],
    *,
    actor: User | None = None,
) -> list[RouteStopRead]:
    route = get_route_model(db, route_id)
    _sync_route_stops(db, route, stop_inputs)
    record_audit(
        db,
        action="update_stops",
        entity_type="route",
        entity_id=route.id,
        details=f"Updated {len(stop_inputs)} ordered stops for route {route.code}",
        actor=actor,
    )
    db.commit()
    return get_route(db, route.id).stops


def create_route(db: Session, payload: RouteCreate, *, actor: User | None = None) -> RouteRead:
    if db.scalar(select(Route).where(Route.code == payload.code.strip())):
        raise ConflictException("A route with this code already exists")

    route = Route(
        code=payload.code.strip(),
        name=payload.name.strip(),
        origin=payload.origin.strip(),
        destination=payload.destination.strip(),
        distance_km=payload.distance_km,
        distance_note=payload.distance_note.strip() if payload.distance_note else None,
        estimated_duration_min=payload.estimated_duration_min,
        base_fare=payload.base_fare,
        is_active=payload.is_active,
    )
    db.add(route)
    db.flush()

    if payload.stops:
        _sync_route_stops(db, route, payload.stops)

    record_audit(
        db,
        action="create",
        entity_type="route",
        entity_id=route.id,
        details=f"Created route {route.code} ({route.origin} -> {route.destination})",
        actor=actor,
    )
    db.commit()
    return get_route(db, route.id)


def update_route(
    db: Session,
    route_id: int,
    payload: RouteUpdate,
    *,
    actor: User | None = None,
) -> RouteRead:
    route = get_route_model(db, route_id)

    if payload.code and payload.code.strip() != route.code:
        if db.scalar(select(Route).where(Route.code == payload.code.strip())):
            raise ConflictException("A route with this code already exists")
        route.code = payload.code.strip()

    for field in (
        "name",
        "origin",
        "destination",
        "distance_km",
        "distance_note",
        "estimated_duration_min",
        "base_fare",
        "is_active",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(route, field, val.strip() if isinstance(val, str) else val)

    if payload.stops is not None:
        _sync_route_stops(db, route, payload.stops)

    record_audit(
        db,
        action="update",
        entity_type="route",
        entity_id=route.id,
        details=f"Updated route {route.code}",
        actor=actor,
    )
    db.commit()
    return get_route(db, route.id)


def delete_route(db: Session, route_id: int, *, actor: User | None = None) -> None:
    route = get_route_model(db, route_id)
    if db.scalar(select(Schedule.id).where(Schedule.route_id == route_id).limit(1)) or db.scalar(
        select(Trip.id).where(Trip.route_id == route_id).limit(1)
    ):
        raise ConflictException("Cannot delete a route referenced by schedules or trips; deactivate it instead")

    record_audit(
        db,
        action="delete",
        entity_type="route",
        entity_id=route.id,
        details=f"Deleted route {route.code}",
        actor=actor,
    )
    try:
        db.delete(route)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictException(
            "Cannot delete a route referenced by schedules or trips; deactivate it instead"
        ) from exc


def create_fare_rule(
    db: Session,
    route_id: int,
    payload: FareRuleCreate,
    *,
    actor: User | None = None,
) -> FareRule:
    route = get_route_model(db, route_id)
    if payload.schedule_id is not None:
        sched = db.get(Schedule, payload.schedule_id)
        if not sched or sched.route_id != route_id:
            raise ValidationException("Selected schedule does not belong to this route")
    existing = db.scalar(
        select(FareRule).where(
            FareRule.route_id == route_id,
            FareRule.schedule_id == payload.schedule_id,
            FareRule.passenger_type == payload.passenger_type,
        )
    )
    if existing:
        raise ConflictException(f"Fare rule for '{payload.passenger_type}' already exists")

    rule = FareRule(
        route_id=route.id,
        schedule_id=payload.schedule_id,
        passenger_type=payload.passenger_type,
        discount_percent=payload.discount_percent,
        flat_fare_override=payload.flat_fare_override,
        effective_date=payload.effective_date,
        is_active=payload.is_active,
    )
    db.add(rule)
    db.flush()

    record_audit(
        db,
        action="create",
        entity_type="fare_rule",
        entity_id=rule.id,
        details=f"Added {rule.passenger_type} fare rule on route {route.code}",
        actor=actor,
    )
    db.commit()
    db.refresh(rule)
    return rule


def update_fare_rule(
    db: Session,
    route_id: int,
    rule_id: int,
    payload: FareRuleUpdate,
    *,
    actor: User | None = None,
) -> FareRule:
    rule = db.scalar(select(FareRule).where(FareRule.id == rule_id, FareRule.route_id == route_id))
    if not rule:
        raise NotFoundException("Fare rule not found")

    for field in ("discount_percent", "flat_fare_override", "effective_date", "is_active"):
        val = getattr(payload, field)
        if val is not None:
            setattr(rule, field, val)

    record_audit(
        db,
        action="update",
        entity_type="fare_rule",
        entity_id=rule.id,
        details=f"Updated fare rule #{rule.id} on route #{route_id}",
        actor=actor,
    )
    db.commit()
    db.refresh(rule)
    return rule


def delete_fare_rule(
    db: Session,
    route_id: int,
    rule_id: int,
    *,
    actor: User | None = None,
) -> None:
    rule = db.scalar(select(FareRule).where(FareRule.id == rule_id, FareRule.route_id == route_id))
    if not rule:
        raise NotFoundException("Fare rule not found")

    record_audit(
        db,
        action="delete",
        entity_type="fare_rule",
        entity_id=rule.id,
        details=f"Deleted fare rule #{rule.id} on route #{route_id}",
        actor=actor,
    )
    db.delete(rule)
    db.commit()
