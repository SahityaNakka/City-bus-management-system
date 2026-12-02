from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models.booking import Booking
from app.models.bus import Bus
from app.models.driver import Driver
from app.models.route import Route
from app.models.route_stop import RouteStop
from app.models.schedule import Schedule
from app.models.stop import Stop
from app.models.trip import Trip
from app.models.trip_event import TripEvent
from app.schemas.report import (
    CancellationReportItem,
    DailyBookingTrendItem,
    DriverAssignmentItem,
    FleetUtilizationItem,
    PeakHourDemandItem,
    ReportOverview,
    RouteRevenueItem,
    RouteScheduleReportItem,
    TripOperationsReportItem,
)
from app.services.dashboard_service import get_dashboard_summary  # noqa: F401
from app.utils.geo import IST_TZ


def _compute_daily_trends(bookings: list[Booking], trip_by_id: dict[int, Trip]) -> list[DailyBookingTrendItem]:
    daily_map: dict[str, dict[str, float | int]] = {}
    for b in bookings:
        if b.status == "cancelled":
            continue
        t = trip_by_id.get(b.trip_id)
        key = t.service_date.isoformat() if t else b.booked_at.date().isoformat()
        bucket = daily_map.setdefault(key, {"bookings_count": 0, "seats_sold": 0, "revenue": 0.0})
        bucket["bookings_count"] += 1
        bucket["seats_sold"] += b.seat_count
        bucket["revenue"] += float(b.total_fare)

    return [
        DailyBookingTrendItem(
            service_date=day,
            bookings_count=int(vals["bookings_count"]),
            seats_sold=int(vals["seats_sold"]),
            revenue=round(float(vals["revenue"]), 2),
        )
        for day, vals in sorted(daily_map.items())
    ]


def get_booking_summary_report(
    db: Session,
    *,
    date_from: date | None = None,
    date_to: date | None = None,
    route_id: int | None = None,
    trip_id: int | None = None,
) -> list[RouteRevenueItem]:
    stmt = select(Booking).options(joinedload(Booking.trip).joinedload(Trip.route))
    if trip_id is not None:
        stmt = stmt.where(Booking.trip_id == trip_id)

    bookings = list(db.scalars(stmt))
    routes = list(db.scalars(select(Route).order_by(Route.code.asc())))
    trips = list(db.scalars(select(Trip)))

    if route_id is not None:
        routes = [r for r in routes if r.id == route_id]

    result: list[RouteRevenueItem] = []
    for r in routes:
        r_trips = [
            t
            for t in trips
            if t.route_id == r.id
            and (date_from is None or t.service_date >= date_from)
            and (date_to is None or t.service_date <= date_to)
            and (trip_id is None or t.id == trip_id)
        ]
        r_trip_ids = {t.id for t in r_trips}
        all_r_bookings = [b for b in bookings if b.trip_id in r_trip_ids]
        active_r_bookings = [b for b in all_r_bookings if b.status != "cancelled"]

        seats_sold = sum(b.seat_count for b in active_r_bookings)
        cap = sum(t.total_seats for t in r_trips if t.status != "cancelled")
        rev = round(sum(float(b.total_fare) for b in active_r_bookings), 2)
        occ = round((seats_sold / cap) * 100, 1) if cap > 0 else 0.0
        result.append(
            RouteRevenueItem(
                route_id=r.id,
                route_code=r.code,
                route_name=r.name,
                trips_count=len(r_trips),
                bookings_count=len(active_r_bookings),
                confirmed_count=sum(1 for b in all_r_bookings if b.status == "confirmed"),
                cancelled_count=sum(1 for b in all_r_bookings if b.status == "cancelled"),
                completed_count=sum(1 for b in all_r_bookings if b.status == "completed"),
                seats_sold=seats_sold,
                revenue=rev,
                occupancy_percent=occ,
            )
        )
    return result


def get_trip_operations_report(
    db: Session,
    *,
    service_date: date | None = None,
    route_id: int | None = None,
    bus_id: int | None = None,
    driver_id: int | None = None,
    status: str | None = None,
) -> list[TripOperationsReportItem]:
    stmt = select(Trip).options(
        joinedload(Trip.route),
        joinedload(Trip.bus),
        joinedload(Trip.driver),
    )
    if service_date is not None:
        stmt = stmt.where(Trip.service_date == service_date)
    if route_id is not None:
        stmt = stmt.where(Trip.route_id == route_id)
    if bus_id is not None:
        stmt = stmt.where(Trip.bus_id == bus_id)
    if driver_id is not None:
        stmt = stmt.where(Trip.driver_id == driver_id)
    if status:
        stmt = stmt.where(Trip.status == status)

    trips = list(db.scalars(stmt.order_by(Trip.scheduled_departure.desc())))
    return [
        TripOperationsReportItem(
            trip_id=t.id,
            trip_code=t.trip_code,
            service_date=t.service_date.isoformat(),
            route_code=t.route.code,
            route_name=t.route.name,
            bus_number=t.bus.bus_number if t.bus else None,
            driver_name=t.driver.full_name if t.driver else None,
            scheduled_departure=t.scheduled_departure,
            scheduled_arrival=t.scheduled_arrival,
            actual_departure=t.actual_departure,
            actual_arrival=t.actual_arrival,
            status=t.status,
            delay_minutes=t.delay_minutes,
            delay_reason=t.delay_reason,
            booked_seats=t.booked_seats,
            passenger_count=t.passenger_count,
        )
        for t in trips
    ]


def get_route_schedule_report(
    db: Session,
    *,
    route_id: int | None = None,
) -> list[RouteScheduleReportItem]:
    stmt = select(Schedule).options(
        joinedload(Schedule.route).joinedload(Route.route_stops).joinedload(RouteStop.stop)
    )
    if route_id is not None:
        stmt = stmt.where(Schedule.route_id == route_id)

    schedules = list(db.scalars(stmt.order_by(Schedule.departure_time.asc())).unique())
    items: list[RouteScheduleReportItem] = []
    for s in schedules:
        ordered = sorted(s.route.route_stops, key=lambda rs: rs.stop_order)
        seq_str = " → ".join(
            f"#{rs.stop_order} {rs.stop.name}" for rs in ordered if rs.stop
        ) or "No stops"
        items.append(
            RouteScheduleReportItem(
                schedule_id=s.id,
                route_code=s.route.code,
                route_name=s.route.name,
                stop_sequence=seq_str,
                departure_time=s.departure_time.strftime("%H:%M"),
                arrival_time=s.arrival_time.strftime("%H:%M"),
                days_of_week=s.days_of_week,
                is_published=s.is_published,
                is_active=s.is_active,
            )
        )
    return items


def get_report_overview(
    db: Session,
    *,
    service_date: date | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    route_id: int | None = None,
    bus_id: int | None = None,
    driver_id: int | None = None,
) -> ReportOverview:
    trips = list(db.scalars(select(Trip).options(joinedload(Trip.route))))
    bookings = list(
        db.scalars(
            select(Booking).options(
                joinedload(Booking.trip).joinedload(Trip.route),
                joinedload(Booking.cancelled_by),
            )
        )
    )
    buses = list(db.scalars(select(Bus).order_by(Bus.bus_number.asc())))
    drivers = list(db.scalars(select(Driver).order_by(Driver.employee_code.asc())))

    if service_date is not None:
        trips = [t for t in trips if t.service_date == service_date]
    if date_from is not None:
        trips = [t for t in trips if t.service_date >= date_from]
    if date_to is not None:
        trips = [t for t in trips if t.service_date <= date_to]
    if route_id is not None:
        trips = [t for t in trips if t.route_id == route_id]

    trip_ids = {t.id for t in trips}
    filtered_bookings = [b for b in bookings if b.trip_id in trip_ids]

    total_trips = len(trips)
    completed_trips = sum(1 for t in trips if t.status == "completed")
    cancelled_trips = sum(1 for t in trips if t.status == "cancelled")
    non_cancelled_trips = [t for t in trips if t.status != "cancelled"]
    on_time_trips = sum(
        1 for t in non_cancelled_trips if t.delay_minutes <= 5 and t.status != "delayed"
    )
    on_time_rate = round((on_time_trips / len(non_cancelled_trips)) * 100, 1) if non_cancelled_trips else 100.0

    total_bookings = len(filtered_bookings)
    cancelled_bookings = sum(1 for b in filtered_bookings if b.status == "cancelled")
    active_bookings = [b for b in filtered_bookings if b.status != "cancelled"]
    total_revenue = round(sum(float(b.total_fare) for b in active_bookings), 2)

    trip_by_id = {t.id: t for t in trips}

    route_performance = get_booking_summary_report(
        db,
        date_from=date_from or service_date,
        date_to=date_to or service_date,
        route_id=route_id,
    )
    route_schedules = get_route_schedule_report(db, route_id=route_id)

    fleet_utilization: list[FleetUtilizationItem] = []
    for bus in buses:
        if bus_id is not None and bus.id != bus_id:
            continue
        b_trips = [t for t in trips if t.bus_id == bus.id]
        fleet_utilization.append(
            FleetUtilizationItem(
                bus_id=bus.id,
                bus_number=bus.bus_number,
                model=bus.model,
                bus_type=bus.bus_type,
                status=bus.status,
                capacity=bus.capacity,
                trips_assigned=len(b_trips),
                completed_trips=sum(1 for t in b_trips if t.status == "completed"),
                passenger_count_total=sum((t.passenger_count or t.booked_seats) for t in b_trips),
                mileage_km=bus.mileage_km,
            )
        )

    driver_assignments: list[DriverAssignmentItem] = []
    for drv in drivers:
        if driver_id is not None and drv.id != driver_id:
            continue
        d_trips = [t for t in trips if t.driver_id == drv.id]
        driver_assignments.append(
            DriverAssignmentItem(
                driver_id=drv.id,
                employee_code=drv.employee_code,
                full_name=drv.full_name,
                status=drv.status,
                trips_assigned=len(d_trips),
                completed_trips=sum(1 for t in d_trips if t.status == "completed"),
            )
        )

    cancellations: list[CancellationReportItem] = []
    for b in filtered_bookings:
        if b.status == "cancelled":
            cancellations.append(
                CancellationReportItem(
                    entity_type="booking",
                    reference=b.booking_reference,
                    route_code=b.trip.route.code if b.trip and b.trip.route else "—",
                    cancelled_at=b.cancelled_at,
                    reason=b.cancellation_reason,
                    actor_email=b.cancelled_by.email if b.cancelled_by else None,
                )
            )
    for t in trips:
        if t.status == "cancelled":
            cancellations.append(
                CancellationReportItem(
                    entity_type="trip",
                    reference=t.trip_code,
                    route_code=t.route.code if t.route else "—",
                    cancelled_at=t.updated_at,
                    reason=t.cancellation_reason or t.notes,
                    actor_email=None,
                )
            )

    daily_trends = _compute_daily_trends(filtered_bookings, trip_by_id)

    hourly_map: dict[int, dict[str, float | int]] = {}
    for t in trips:
        if t.status == "cancelled":
            continue
        dep = t.scheduled_departure
        local_dep = dep.astimezone(IST_TZ) if dep.tzinfo else dep
        hr = local_dep.hour
        bucket = hourly_map.setdefault(
            hr,
            {"trips_count": 0, "seats_sold": 0, "total_capacity": 0, "revenue": 0.0},
        )
        bucket["trips_count"] += 1
        bucket["total_capacity"] += int(t.total_seats or 0)

    for b in active_bookings:
        t = trip_by_id.get(b.trip_id)
        if not t or t.status == "cancelled":
            continue
        dep = t.scheduled_departure
        local_dep = dep.astimezone(IST_TZ) if dep.tzinfo else dep
        hr = local_dep.hour
        bucket = hourly_map.setdefault(
            hr,
            {"trips_count": 0, "seats_sold": 0, "total_capacity": 0, "revenue": 0.0},
        )
        bucket["seats_sold"] += int(b.seat_count or 0)
        bucket["revenue"] += float(b.total_fare or 0)

    peak_hours = [
        PeakHourDemandItem(
            hour_slot=f"{hr:02d}:00–{hr:02d}:59",
            trips_count=int(vals["trips_count"]),
            seats_sold=int(vals["seats_sold"]),
            total_capacity=int(vals["total_capacity"]),
            load_factor_percent=(
                round((float(vals["seats_sold"]) / float(vals["total_capacity"])) * 100.0, 1)
                if vals["total_capacity"] > 0
                else 0.0
            ),
            revenue=round(float(vals["revenue"]), 2),
        )
        for hr, vals in sorted(hourly_map.items())
    ]

    return ReportOverview(
        total_trips=total_trips,
        completed_trips=completed_trips,
        cancelled_trips=cancelled_trips,
        on_time_rate_percent=on_time_rate,
        total_bookings=total_bookings,
        cancelled_bookings=cancelled_bookings,
        total_revenue=total_revenue,
        route_performance=route_performance,
        route_schedules=route_schedules,
        fleet_utilization=fleet_utilization,
        driver_assignments=driver_assignments,
        cancellations=cancellations,
        daily_trends=daily_trends,
        peak_hours=peak_hours,
    )
