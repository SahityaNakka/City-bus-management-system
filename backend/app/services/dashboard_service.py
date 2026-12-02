from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models.booking import Booking
from app.models.bus import Bus
from app.models.driver import Driver
from app.models.route import Route
from app.models.schedule import Schedule
from app.models.stop import Stop
from app.models.trip import Trip
from app.models.trip_event import TripEvent
from app.models.user import User
from app.schemas.report import (
    DashboardSummary,
    PassengerDashboardSummary,
    RecentOperationalEvent,
)
from app.utils.geo import local_today

ALL_TRIP_STATUSES = (
    "scheduled",
    "assigned",
    "boarding",
    "in_progress",
    "completed",
    "delayed",
    "cancelled",
)


def get_dashboard_summary(db: Session, *, service_date: date | None = None) -> DashboardSummary:
    from app.services.report_service import _compute_daily_trends, get_booking_summary_report

    target_date = service_date or local_today()

    total_buses = db.scalar(select(func.count(Bus.id))) or 0
    active_buses = (
        db.scalar(
            select(func.count(Bus.id)).where(
                Bus.is_active.is_(True), Bus.status.in_(["available", "assigned"])
            )
        )
        or 0
    )
    maintenance_buses = (
        db.scalar(
            select(func.count(Bus.id)).where(
                Bus.status.in_(["maintenance", "inactive"]) | Bus.is_active.is_(False)
            )
        )
        or 0
    )

    total_drivers = db.scalar(select(func.count(Driver.id))) or 0
    available_drivers = db.scalar(select(func.count(Driver.id)).where(Driver.status == "available")) or 0
    assigned_drivers = db.scalar(select(func.count(Driver.id)).where(Driver.status == "assigned")) or 0

    active_routes = db.scalar(select(func.count(Route.id)).where(Route.is_active.is_(True))) or 0
    active_stops = db.scalar(select(func.count(Stop.id)).where(Stop.is_active.is_(True))) or 0

    # Single date-filtered query so Dashboard KPIs and Today's Trip Status Breakdown always match 100%
    date_trips = list(db.scalars(select(Trip).where(Trip.service_date == target_date)))
    date_trip_ids = {t.id for t in date_trips}

    status_breakdown: dict[str, int] = {status: 0 for status in ALL_TRIP_STATUSES}
    for t in date_trips:
        status_breakdown[t.status] = status_breakdown.get(t.status, 0) + 1

    total_today = len(date_trips)
    unassigned_count = sum(
        1
        for t in date_trips
        if t.status not in ("completed", "cancelled") and (t.bus_id is None or t.driver_id is None)
    )

    today_scheduled_trips = status_breakdown["scheduled"] + status_breakdown["assigned"]
    active_trips = status_breakdown["boarding"] + status_breakdown["in_progress"]
    delayed_trips = status_breakdown["delayed"]
    today_completed_trips = status_breakdown["completed"]
    today_cancelled_trips = status_breakdown["cancelled"]

    all_trips = list(db.scalars(select(Trip)))
    all_bookings = list(db.scalars(select(Booking)))
    trip_by_id = {t.id: t for t in all_trips}

    date_bookings = [b for b in all_bookings if b.trip_id in date_trip_ids]
    total_bookings = len(date_bookings)
    confirmed_bookings = sum(1 for b in date_bookings if b.status in ("confirmed", "completed"))
    total_revenue = round(
        sum(float(b.total_fare) for b in date_bookings if b.status != "cancelled"),
        2,
    )

    events = list(
        db.scalars(
            select(TripEvent)
            .options(joinedload(TripEvent.trip))
            .order_by(TripEvent.recorded_at.desc())
            .limit(8)
        )
    )
    recent_events = [
        RecentOperationalEvent(
            id=ev.id,
            trip_id=ev.trip_id,
            trip_code=ev.trip.trip_code if ev.trip else f"Trip #{ev.trip_id}",
            event_type=ev.event_type,
            status=ev.status,
            notes=ev.notes,
            recorded_at=ev.recorded_at,
        )
        for ev in events
    ]

    return DashboardSummary(
        service_date=target_date.isoformat(),
        total_buses=total_buses,
        active_buses=active_buses,
        maintenance_buses=maintenance_buses,
        total_drivers=total_drivers,
        available_drivers=available_drivers,
        assigned_drivers=assigned_drivers,
        active_routes=active_routes,
        active_stops=active_stops,
        today_trips=total_today,
        total_today=total_today,
        unassigned_count=unassigned_count,
        today_scheduled_trips=today_scheduled_trips,
        today_completed_trips=today_completed_trips,
        today_cancelled_trips=today_cancelled_trips,
        unassigned_trips=unassigned_count,
        active_trips=active_trips,
        delayed_trips=delayed_trips,
        status_breakdown=status_breakdown,
        total_bookings=total_bookings,
        confirmed_bookings=confirmed_bookings,
        total_revenue=total_revenue,
        bookings_by_route=get_booking_summary_report(
            db, date_from=target_date, date_to=target_date
        ),
        bookings_by_date=_compute_daily_trends(all_bookings, trip_by_id),
        recent_events=recent_events,
    )


def get_passenger_dashboard_summary(db: Session, *, current_user: User) -> PassengerDashboardSummary:
    from app.services.trip_service import list_trips

    own_bookings = list(
        db.scalars(
            select(Booking)
            .options(joinedload(Booking.trip))
            .where(Booking.user_id == current_user.id)
        )
    )
    total_bookings = len(own_bookings)
    confirmed_bookings = sum(1 for b in own_bookings if b.status == "confirmed")
    cancelled_bookings = sum(1 for b in own_bookings if b.status == "cancelled")
    upcoming_trips = sum(
        1
        for b in own_bookings
        if b.status == "confirmed" and b.trip is not None and b.trip.status not in ("completed", "cancelled")
    )
    reserved_seats = sum(b.seat_count for b in own_bookings if b.status == "confirmed")
    total_spent = round(sum(float(b.total_fare) for b in own_bookings if b.status != "cancelled"), 2)
    _, published_trips_available = list_trips(
        db,
        page=1,
        page_size=1,
        only_available=True,
        published_only=True,
    )

    return PassengerDashboardSummary(
        total_bookings=total_bookings,
        confirmed_bookings=confirmed_bookings,
        upcoming_trips=upcoming_trips,
        cancelled_bookings=cancelled_bookings,
        reserved_seats=reserved_seats,
        total_spent=total_spent,
        published_trips_available=published_trips_available,
    )
