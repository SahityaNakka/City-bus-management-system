from datetime import datetime, timedelta, timezone
import re
import uuid

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.exceptions import (
    AppException,
    ConflictException,
    ForbiddenException,
    NotFoundException,
    ValidationException,
)
from app.core.permissions import RoleName
from app.models.booking import Booking, BookingPassenger, TripSeatReservation
from app.models.engagement import Notification
from app.models.fare_rule import FareRule
from app.models.route_stop import RouteStop
from app.models.stop import Stop
from app.models.trip import Trip
from app.models.user import User
from app.schemas.booking import (
    BookingCreate,
    BookingRead,
    BookingStatusUpdate,
    FareQuoteRead,
    PassengerItem,
    TicketVerifyRequest,
    TicketVerifyResponse,
)
from app.schemas.trip import SeatStatusItem, TripSeatMapRead
from app.services.audit_service import record_audit
from app.services.trip_service import resolve_driver_for_user

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _parse_seat_token(token: int | str) -> int:
    if isinstance(token, bool):
        raise AppException("Invalid seat number", status_code=400, code="bad_request")
    if isinstance(token, int):
        num = token
    else:
        raw = str(token).strip().upper()
        if raw.startswith("S"):
            raw = raw[1:].strip()
        if not raw.isdigit():
            raise AppException(f"Invalid seat label '{token}'", status_code=400, code="bad_request")
        num = int(raw)
    if num < 1:
        raise AppException(f"Seat number must be >= 1 (got {num})", status_code=400, code="bad_request")
    return num


def _parse_seat_csv(csv_str: str | None) -> list[int]:
    if not csv_str:
        return []
    result: list[int] = []
    for part in str(csv_str).split(","):
        cleaned = part.strip().upper()
        if cleaned.startswith("S"):
            cleaned = cleaned[1:].strip()
        if cleaned.isdigit():
            val = int(cleaned)
            if val >= 1 and val not in result:
                result.append(val)
    return result


def _get_trip_seat_sets(db: Session, trip: Trip) -> tuple[set[int], set[int]]:
    reserved_nums = set(
        db.scalars(
            select(TripSeatReservation.seat_number).where(TripSeatReservation.trip_id == trip.id)
        )
    )

    # Backfill seat locks for any existing non-cancelled bookings missing TripSeatReservation rows
    active_bookings = list(
        db.scalars(
            select(Booking).where(
                Booking.trip_id == trip.id,
                Booking.status != "cancelled",
            )
        )
    )
    active_booking_ids_with_locks = set(
        db.scalars(
            select(TripSeatReservation.booking_id).where(TripSeatReservation.trip_id == trip.id)
        )
    )
    for bk in active_bookings:
        if bk.id in active_booking_ids_with_locks:
            continue
        parsed = _parse_seat_csv(bk.seat_numbers)
        for s_num in parsed:
            if 1 <= s_num <= trip.total_seats and s_num not in reserved_nums:
                db.add(TripSeatReservation(trip_id=trip.id, booking_id=bk.id, seat_number=s_num))
                reserved_nums.add(s_num)

    unavailable_set = {
        s_num
        for s_num in _parse_seat_csv(trip.unavailable_seats)
        if 1 <= s_num <= trip.total_seats and s_num not in reserved_nums
    }
    return reserved_nums, unavailable_set


def get_trip_seat_map(db: Session, trip_id: int) -> TripSeatMapRead:
    trip = db.scalar(
        select(Trip).options(joinedload(Trip.bus)).where(Trip.id == trip_id)
    )
    if not trip:
        raise NotFoundException("Trip not found")

    booked_set, unavailable_set = _get_trip_seat_sets(db, trip)
    db.flush()

    coach_unavailable = (
        trip.status in {"completed", "cancelled"}
        or (trip.bus is not None and (not trip.bus.is_active or trip.bus.status in {"maintenance", "inactive"}))
    )

    seats: list[SeatStatusItem] = []
    for seat_num in range(1, trip.total_seats + 1):
        row = ((seat_num - 1) // 4) + 1
        col = ((seat_num - 1) % 4) + 1
        if seat_num in booked_set:
            st = "booked"
        elif coach_unavailable or seat_num in unavailable_set:
            st = "unavailable"
        else:
            st = "available"
        seats.append(
            SeatStatusItem(
                seat_number=seat_num,
                seat_label=f"S{seat_num}",
                row=row,
                column=col,
                status=st,
            )
        )

    booked_count = sum(1 for s in seats if s.status == "booked")
    unavailable_count = sum(1 for s in seats if s.status == "unavailable")
    available_count = sum(1 for s in seats if s.status == "available")

    return TripSeatMapRead(
        trip_id=trip.id,
        trip_code=trip.trip_code,
        trip_status=trip.status,
        bus_number=trip.bus.bus_number if trip.bus else None,
        bus_type=trip.bus.bus_type if trip.bus else None,
        total_seats=trip.total_seats,
        booked_seats=booked_count,
        available_seats=available_count,
        unavailable_seats=unavailable_count,
        fare_amount=float(trip.fare_amount),
        seats=seats,
    )


def to_booking_read(booking: Booking) -> BookingRead:
    trip = booking.trip
    route = trip.route
    return BookingRead(
        id=booking.id,
        booking_reference=booking.booking_reference,
        trip_id=booking.trip_id,
        trip_code=trip.trip_code,
        trip_status=trip.status,
        route_code=route.code,
        route_name=route.name,
        origin=route.origin,
        destination=route.destination,
        scheduled_departure=trip.scheduled_departure,
        scheduled_arrival=trip.scheduled_arrival,
        bus_number=trip.bus.bus_number if trip.bus else None,
        bus_name=trip.bus.model if trip.bus else None,
        bus_type=trip.bus.bus_type if trip.bus else None,
        user_id=booking.user_id,
        passenger_name=booking.passenger_name,
        passenger_phone=booking.passenger_phone,
        contact_phone=booking.contact_phone or booking.passenger_phone,
        contact_email=booking.contact_email,
        passenger_type=booking.passenger_type,
        boarding_stop_id=booking.boarding_stop_id,
        boarding_stop_name=booking.boarding_stop.name if booking.boarding_stop else route.origin,
        alighting_stop_id=booking.alighting_stop_id,
        alighting_stop_name=booking.alighting_stop.name if booking.alighting_stop else route.destination,
        travel_distance_km=booking.travel_distance_km if booking.travel_distance_km is not None else float(route.distance_km),
        boarding_time=booking.boarding_time or trip.scheduled_departure,
        expected_arrival_time=booking.expected_arrival_time or trip.scheduled_arrival,
        seat_count=booking.seat_count,
        seat_numbers=booking.seat_numbers,
        passengers=[
            PassengerItem(
                seat_label=p.seat_label,
                name=p.name,
                age=p.age,
                gender=p.gender,
            )
            for p in (booking.passengers or [])
        ],
        total_fare=float(booking.total_fare),
        payment_status=booking.payment_status,
        payment_method=booking.payment_method,
        payment_reference=booking.payment_reference,
        status=booking.status,
        cancellation_reason=booking.cancellation_reason,
        booked_at=booking.booked_at,
        cancelled_at=booking.cancelled_at,
        boarded_at=booking.boarded_at,
        qr_payload=f"CBMS|{booking.booking_reference}|{trip.trip_code}|S:{booking.seat_numbers or ''}",
        created_at=booking.created_at,
        updated_at=booking.updated_at,
    )


def calculate_segment_fare_info(
    db: Session,
    trip: Trip,
    passenger_type: str,
    *,
    boarding_stop_id: int | None = None,
    alighting_stop_id: int | None = None,
) -> dict[str, object]:
    base = float(trip.fare_amount)
    route_dist = float(trip.route.distance_km or 0.0) if trip.route else 0.0
    segment_base = base
    seg_dist_km: float | None = round(route_dist, 1) if route_dist > 0 else None
    resolved_board_id: int | None = boarding_stop_id
    resolved_alight_id: int | None = alighting_stop_id
    boarding_name: str | None = trip.route.origin if trip.route else None
    alighting_name: str | None = trip.route.destination if trip.route else None
    boarding_time = trip.scheduled_departure
    expected_arrival_time = trip.scheduled_arrival

    route_stops = list(
        db.scalars(
            select(RouteStop)
            .options(joinedload(RouteStop.stop))
            .where(RouteStop.route_id == trip.route_id)
            .order_by(RouteStop.stop_order.asc())
        )
    )
    if route_stops:
        by_stop_id = {rs.stop_id: rs for rs in route_stops}
        first_rs = route_stops[0]
        last_rs = route_stops[-1]

        board_rs = by_stop_id.get(boarding_stop_id) if boarding_stop_id is not None else first_rs
        alight_rs = by_stop_id.get(alighting_stop_id) if alighting_stop_id is not None else last_rs

        if boarding_stop_id is not None and not board_rs:
            raise AppException("Selected boarding stop does not belong to this route", status_code=400, code="bad_request")
        if alighting_stop_id is not None and not alight_rs:
            raise AppException("Selected alighting stop does not belong to this route", status_code=400, code="bad_request")

        if board_rs and alight_rs:
            if board_rs.stop_order >= alight_rs.stop_order:
                raise AppException(
                    "Destination stop must come after the boarding point along this route",
                    status_code=400,
                    code="bad_request",
                )
            resolved_board_id = board_rs.stop_id
            resolved_alight_id = alight_rs.stop_id
            boarding_name = board_rs.stop.name if board_rs.stop else boarding_name
            alighting_name = alight_rs.stop.name if alight_rs.stop else alighting_name
            total_route_dist = route_dist or float(last_rs.distance_from_start_km or 0.0)
            route_dist = total_route_dist
            seg_dist_km = round(
                max(0.5, float(alight_rs.distance_from_start_km) - float(board_rs.distance_from_start_km)),
                1,
            )
            if (boarding_stop_id is not None or alighting_stop_id is not None) and total_route_dist > 0 and seg_dist_km > 0:
                ratio = min(1.0, seg_dist_km / total_route_dist)
                segment_base = round(min(base, max(5.0, base * ratio)), 2)

            total_sched_min = max(1.0, (trip.scheduled_arrival - trip.scheduled_departure).total_seconds() / 60.0)
            total_stop_min = float(last_rs.minutes_from_start or 0)
            if total_stop_min > 0:
                b_mins = int(round((float(board_rs.minutes_from_start) / total_stop_min) * total_sched_min))
                a_mins = int(round((float(alight_rs.minutes_from_start) / total_stop_min) * total_sched_min))
                boarding_time = trip.scheduled_departure + timedelta(minutes=b_mins)
                expected_arrival_time = trip.scheduled_departure + timedelta(minutes=max(b_mins + 1, a_mins))
    elif boarding_stop_id is not None or alighting_stop_id is not None:
        raise AppException("This route does not have intermediate stops configured", status_code=400, code="bad_request")

    rule = None
    if trip.schedule_id is not None:
        rule = db.scalar(
            select(FareRule).where(
                FareRule.route_id == trip.route_id,
                FareRule.schedule_id == trip.schedule_id,
                FareRule.passenger_type == passenger_type,
                FareRule.is_active.is_(True),
            )
        )
    if not rule:
        rule = db.scalar(
            select(FareRule).where(
                FareRule.route_id == trip.route_id,
                FareRule.schedule_id.is_(None),
                FareRule.passenger_type == passenger_type,
                FareRule.is_active.is_(True),
            )
        )
    if rule and rule.effective_date and trip.service_date < rule.effective_date:
        rule = None

    unit_fare = round(segment_base, 2)
    if rule:
        if rule.flat_fare_override is not None:
            ratio = (segment_base / base) if base > 0 else 1.0
            unit_fare = round(max(5.0, float(rule.flat_fare_override) * ratio), 2)
        else:
            unit_fare = round(max(0.0, segment_base * (1.0 - (rule.discount_percent / 100.0))), 2)

    duration_min = max(1, int(round((expected_arrival_time - boarding_time).total_seconds() / 60.0)))
    rate_per_km = round(unit_fare / seg_dist_km, 2) if seg_dist_km and seg_dist_km > 0 else None

    return {
        "trip_id": trip.id,
        "route_code": trip.route.code if trip.route else "",
        "bus_number": trip.bus.bus_number if trip.bus else None,
        "bus_name": trip.bus.model if trip.bus else None,
        "bus_type": trip.bus.bus_type if trip.bus else None,
        "passenger_type": passenger_type,
        "base_fare": round(base, 2),
        "segment_fare": round(segment_base, 2),
        "unit_fare": unit_fare,
        "segment_distance_km": seg_dist_km,
        "route_distance_km": round(route_dist, 1),
        "rate_per_km": rate_per_km,
        "boarding_stop_id": resolved_board_id,
        "alighting_stop_id": resolved_alight_id,
        "boarding_stop_name": boarding_name,
        "alighting_stop_name": alighting_name,
        "boarding_time": boarding_time,
        "expected_arrival_time": expected_arrival_time,
        "travel_duration_min": duration_min,
    }


def calculate_unit_fare(
    db: Session,
    trip: Trip,
    passenger_type: str,
    *,
    boarding_stop_id: int | None = None,
    alighting_stop_id: int | None = None,
) -> float:
    info = calculate_segment_fare_info(
        db,
        trip,
        passenger_type,
        boarding_stop_id=boarding_stop_id,
        alighting_stop_id=alighting_stop_id,
    )
    return float(info["unit_fare"])


def quote_trip_fare(
    db: Session,
    trip_id: int,
    *,
    passenger_type: str = "regular",
    boarding_stop_id: int | None = None,
    alighting_stop_id: int | None = None,
) -> FareQuoteRead:
    trip = db.scalar(
        select(Trip).options(joinedload(Trip.route), joinedload(Trip.bus)).where(Trip.id == trip_id)
    )
    if not trip:
        raise NotFoundException("Trip not found")
    info = calculate_segment_fare_info(
        db,
        trip,
        passenger_type,
        boarding_stop_id=boarding_stop_id,
        alighting_stop_id=alighting_stop_id,
    )
    return FareQuoteRead(**info)


def list_bookings(
    db: Session,
    *,
    actor: User,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    status: str | None = None,
    trip_id: int | None = None,
    only_mine: bool = False,
) -> tuple[list[BookingRead], int]:
    stmt = (
        select(Booking)
        .join(Trip, Booking.trip_id == Trip.id)
        .options(
            joinedload(Booking.trip).joinedload(Trip.route),
            joinedload(Booking.trip).joinedload(Trip.bus),
            joinedload(Booking.boarding_stop),
            joinedload(Booking.alighting_stop),
            joinedload(Booking.passengers),
        )
    )
    count_stmt = select(func.count(Booking.id)).join(Trip, Booking.trip_id == Trip.id)

    if only_mine or actor.role.name == RoleName.PASSENGER.value:
        stmt = stmt.where(Booking.user_id == actor.id)
        count_stmt = count_stmt.where(Booking.user_id == actor.id)

    if search:
        term = f"%{search.strip()}%"
        cond = or_(
            Booking.booking_reference.ilike(term),
            Booking.passenger_name.ilike(term),
            Trip.trip_code.ilike(term),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if status:
        stmt = stmt.where(Booking.status == status)
        count_stmt = count_stmt.where(Booking.status == status)

    if trip_id is not None:
        stmt = stmt.where(Booking.trip_id == trip_id)
        count_stmt = count_stmt.where(Booking.trip_id == trip_id)

    total = db.scalar(count_stmt) or 0
    bookings = list(
        db.scalars(
            stmt.order_by(Booking.booked_at.desc(), Booking.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).unique()
    )
    return [to_booking_read(b) for b in bookings], total


def get_booking_model(db: Session, booking_id: int) -> Booking:
    booking = db.scalar(
        select(Booking)
        .options(
            joinedload(Booking.trip).joinedload(Trip.route),
            joinedload(Booking.trip).joinedload(Trip.bus),
            joinedload(Booking.boarding_stop),
            joinedload(Booking.alighting_stop),
            joinedload(Booking.passengers),
        )
        .where(Booking.id == booking_id)
    )
    if not booking:
        raise NotFoundException("Booking not found")
    return booking


def get_booking(db: Session, booking_id: int, *, actor: User) -> BookingRead:
    booking = get_booking_model(db, booking_id)
    if actor.role.name == RoleName.PASSENGER.value and booking.user_id != actor.id:
        raise ForbiddenException("You can only view your own bookings")
    return to_booking_read(booking)


def create_booking(
    db: Session,
    payload: BookingCreate,
    *,
    actor: User,
    idempotency_key: str | None = None,
) -> BookingRead:
    effective_idem_key = (idempotency_key or payload.idempotency_key or "").strip() or None
    if effective_idem_key:
        existing_idem = db.scalar(
            select(Booking).where(Booking.idempotency_key == effective_idem_key)
        )
        if existing_idem:
            if existing_idem.user_id != actor.id:
                raise ConflictException(
                    "Idempotency key already belongs to another booking; please submit a fresh request."
                )
            return to_booking_read(get_booking_model(db, existing_idem.id))

    requested_seats: list[int] | None = None
    if payload.selected_seats is not None:
        if len(payload.selected_seats) == 0:
            raise AppException("Select at least one seat", status_code=400, code="bad_request")
        parsed_req: list[int] = []
        for token in payload.selected_seats:
            num = _parse_seat_token(token)
            if num in parsed_req:
                raise AppException(f"Duplicate seat S{num} selected", status_code=400, code="bad_request")
            parsed_req.append(num)
        requested_seats = parsed_req
    elif payload.passengers is not None:
        parsed_from_pax: list[int] = []
        for p in payload.passengers:
            num = _parse_seat_token(p.seat_label)
            if num in parsed_from_pax:
                raise AppException(f"Duplicate seat S{num} in passenger list", status_code=400, code="bad_request")
            parsed_from_pax.append(num)
        requested_seats = parsed_from_pax

    if payload.quantity is not None and requested_seats is not None and len(requested_seats) != payload.quantity:
        raise AppException(
            f"Selected seats count ({len(requested_seats)}) must match quantity ({payload.quantity})",
            status_code=400,
            code="bad_request",
        )

    effective_qty = (
        len(requested_seats)
        if requested_seats is not None
        else (payload.quantity if payload.quantity is not None else payload.seat_count)
    )
    if effective_qty <= 0:
        raise AppException("Seat quantity must be greater than 0", status_code=400, code="bad_request")

    checkout_mode = payload.quantity is not None or payload.passengers is not None
    clean_phone: str | None = None
    clean_email: str | None = None
    validated_passengers: list[PassengerItem] = []

    if checkout_mode:
        clean_phone = (payload.contact_phone or "").strip()
        digits = re.sub(r"\D", "", clean_phone)
        if not clean_phone or len(digits) < 10:
            raise AppException(
                "Valid 10-digit demo contact phone number is required",
                status_code=400,
                code="bad_request",
            )
        clean_email = (payload.contact_email or "").strip()
        if not clean_email or not EMAIL_RE.match(clean_email):
            raise AppException(
                "Valid contact email address is required",
                status_code=400,
                code="bad_request",
            )
        if payload.passengers is None or len(payload.passengers) != effective_qty:
            raise AppException(
                f"Passenger details count ({len(payload.passengers or [])}) must match selected seat quantity ({effective_qty})",
                status_code=400,
                code="bad_request",
            )
        for p in payload.passengers:
            p_name = (p.name or "").strip()
            p_seat = (p.seat_label or "").strip()
            if not p_seat or len(p_name) < 2:
                raise AppException(
                    "Each passenger row must include a seat label and full name (min 2 characters)",
                    status_code=400,
                    code="bad_request",
                )
            validated_passengers.append(
                PassengerItem(
                    seat_label=p_seat,
                    name=p_name,
                    age=p.age,
                    gender=p.gender,
                )
            )

    trip = db.scalar(
        select(Trip)
        .options(joinedload(Trip.route), joinedload(Trip.bus))
        .where(Trip.id == payload.trip_id)
    )
    if not trip:
        raise NotFoundException("Trip not found")
    if trip.status in {"completed", "cancelled"}:
        raise ConflictException(f"Cannot book seats on a {trip.status} trip")
    if trip.bus is not None and (not trip.bus.is_active or trip.bus.status in {"maintenance", "inactive"}):
        raise ConflictException(f"Bus {trip.bus.bus_number} is {trip.bus.status} and unavailable for booking")

    if payload.boarding_stop_id is not None and not db.get(Stop, payload.boarding_stop_id):
        raise NotFoundException("Boarding stop not found")
    if payload.alighting_stop_id is not None and not db.get(Stop, payload.alighting_stop_id):
        raise NotFoundException("Alighting stop not found")

    seg_info = calculate_segment_fare_info(
        db,
        trip,
        payload.passenger_type,
        boarding_stop_id=payload.boarding_stop_id,
        alighting_stop_id=payload.alighting_stop_id,
    )

    booked_set, unavailable_set = _get_trip_seat_sets(db, trip)
    if requested_seats is not None:
        invalid_range = [s for s in requested_seats if s < 1 or s > trip.total_seats]
        if invalid_range:
            raise AppException(
                f"Invalid seat number(s): {', '.join(f'S{s}' for s in invalid_range)} (valid 1–{trip.total_seats})",
                status_code=400,
                code="bad_request",
            )
        unavail_hits = [s for s in requested_seats if s in unavailable_set]
        if unavail_hits:
            raise ConflictException(
                f"Seat(s) {', '.join(f'S{s}' for s in unavail_hits)} are unavailable for booking"
            )
        already_booked = [s for s in requested_seats if s in booked_set]
        if already_booked:
            raise ConflictException(
                f"Seat(s) {', '.join(f'S{s}' for s in already_booked)} are already booked. Please select other available seats."
            )
        chosen_seats = list(requested_seats)
    else:
        blocked = booked_set | unavailable_set
        available_pool = [s for s in range(1, trip.total_seats + 1) if s not in blocked]
        if len(available_pool) < effective_qty:
            raise ConflictException(f"Only {len(available_pool)} seat(s) remaining on this trip")
        chosen_seats = available_pool[:effective_qty]

    # Transaction-safe atomic seat reservation to prevent concurrent overbooking
    max_bookable = max(0, trip.total_seats - len(unavailable_set))
    res = db.execute(
        update(Trip)
        .where(
            Trip.id == payload.trip_id,
            Trip.status.notin_(["completed", "cancelled"]),
            (max_bookable - Trip.booked_seats) >= effective_qty,
        )
        .values(booked_seats=Trip.booked_seats + effective_qty)
    )
    if res.rowcount != 1:
        db.rollback()
        available = max(0, max_bookable - trip.booked_seats)
        raise ConflictException(f"Only {available} seat(s) remaining on this trip")

    db.refresh(trip)
    seat_list = [str(n) for n in chosen_seats]
    unit_fare = float(seg_info["unit_fare"])
    total_fare = round(unit_fare * effective_qty, 2)
    reference = f"CB-{uuid.uuid4().hex[:8].upper()}"
    pay_ref = f"PAY-{uuid.uuid4().hex[:10].upper()}"
    pay_method = (payload.payment_method or "upi").strip() or "upi"

    primary_name = (
        validated_passengers[0].name
        if validated_passengers
        else (payload.passenger_name or actor.full_name).strip()
    )
    primary_phone = clean_phone or payload.passenger_phone or actor.phone

    booking = Booking(
        booking_reference=reference,
        idempotency_key=effective_idem_key,
        trip_id=trip.id,
        user_id=actor.id,
        passenger_name=primary_name,
        passenger_phone=primary_phone,
        contact_phone=clean_phone or primary_phone,
        contact_email=clean_email or actor.email,
        passenger_type=payload.passenger_type,
        boarding_stop_id=seg_info["boarding_stop_id"],
        alighting_stop_id=seg_info["alighting_stop_id"],
        seat_count=effective_qty,
        seat_numbers=",".join(seat_list),
        travel_distance_km=seg_info["segment_distance_km"],
        boarding_time=seg_info["boarding_time"],
        expected_arrival_time=seg_info["expected_arrival_time"],
        total_fare=total_fare,
        payment_status="demo_paid",
        payment_method=pay_method,
        payment_reference=pay_ref,
        status="confirmed",
    )
    db.add(booking)
    try:
        db.flush()
        for idx, seat_num in enumerate(chosen_seats):
            db.add(
                TripSeatReservation(
                    trip_id=trip.id,
                    booking_id=booking.id,
                    seat_number=seat_num,
                )
            )
            if idx < len(validated_passengers):
                pax = validated_passengers[idx]
                db.add(
                    BookingPassenger(
                        booking_id=booking.id,
                        seat_label=f"S{seat_num}",
                        name=pax.name,
                        age=pax.age,
                        gender=pax.gender,
                    )
                )
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictException(
            "One or more selected seats were just booked by another passenger. Please choose different seats."
        ) from exc

    db.add(
        Notification(
            user_id=actor.id,
            title=f"Booking Confirmed: {reference}",
            message=(
                f"{effective_qty} seat(s) ({', '.join(f'S{n}' for n in chosen_seats)}) reserved on "
                f"{trip.trip_code} ({seg_info['boarding_stop_name'] or trip.route.origin} -> "
                f"{seg_info['alighting_stop_name'] or trip.route.destination}, {seg_info['segment_distance_km'] or ''} km). "
                f"Paid INR {total_fare:.2f}."
            ),
            category="booking",
            severity="info",
            related_trip_id=trip.id,
            is_read=False,
        )
    )
    record_audit(
        db,
        action="create",
        entity_type="booking",
        entity_id=booking.id,
        details=f"Demo booking {reference} ({effective_qty} seat(s)) on trip {trip.trip_code}",
        actor=actor,
    )
    db.commit()
    return to_booking_read(get_booking_model(db, booking.id))


def update_booking_status(
    db: Session,
    booking_id: int,
    payload: BookingStatusUpdate,
    *,
    actor: User,
) -> BookingRead:
    booking = get_booking_model(db, booking_id)

    if actor.role.name == RoleName.PASSENGER.value:
        if booking.user_id != actor.id:
            raise ForbiddenException("You can only modify your own bookings")
        if payload.status != "cancelled":
            raise ForbiddenException("Passengers can only cancel their own bookings")

    if booking.status == "cancelled":
        raise ConflictException("Cancelled bookings cannot be modified")
    if booking.status == "completed" and payload.status != "completed":
        raise ConflictException("Completed bookings cannot be changed")

    if payload.status == "cancelled":
        if booking.trip.status in {"in_progress", "completed"}:
            raise ValidationException("Cannot cancel booking once the trip is in progress or completed")

        if actor.role.name == RoleName.PASSENGER.value:
            dep = booking.trip.scheduled_departure
            if dep.tzinfo is None:
                dep = dep.replace(tzinfo=timezone.utc)
            cutoff = dep - timedelta(minutes=settings.BOOKING_CANCELLATION_CUTOFF_MINUTES)
            if datetime.now(timezone.utc) > cutoff:
                raise ValidationException(
                    f"Self-cancellation is only allowed at least {settings.BOOKING_CANCELLATION_CUTOFF_MINUTES} minutes before scheduled departure"
                )

        db.execute(
            delete(TripSeatReservation).where(TripSeatReservation.booking_id == booking.id)
        )
        booking.trip.booked_seats = max(0, booking.trip.booked_seats - booking.seat_count)
        booking.cancelled_at = datetime.now(timezone.utc)
        booking.cancellation_reason = payload.reason or "Cancelled by user"
        booking.cancelled_by_user_id = actor.id
        booking.payment_status = "demo_refunded"

    booking.status = payload.status
    if payload.status == "cancelled":
        db.add(
            Notification(
                user_id=booking.user_id,
                title=f"Booking Cancelled: {booking.booking_reference}",
                message=f"Seats released for {booking.trip.trip_code}. Refund status: {booking.payment_status}.",
                category="cancellation",
                severity="warning",
                related_trip_id=booking.trip_id,
                is_read=False,
            )
        )

    record_audit(
        db,
        action="cancel" if payload.status == "cancelled" else "status_update",
        entity_type="booking",
        entity_id=booking.id,
        details=f"Booking {booking.booking_reference} -> {payload.status}"
        + (f" ({payload.reason})" if payload.reason else ""),
        actor=actor,
    )
    db.commit()
    return to_booking_read(get_booking_model(db, booking.id))


def verify_and_check_in_ticket(
    db: Session,
    payload: TicketVerifyRequest,
    *,
    actor: User,
) -> TicketVerifyResponse:
    raw = payload.ticket_code.strip()
    if raw.startswith("CBMS|"):
        parts = raw.split("|")
        ref = parts[1].strip().upper() if len(parts) > 1 else raw.upper()
    else:
        ref = raw.upper()

    booking = db.scalar(
        select(Booking)
        .options(
            joinedload(Booking.trip).joinedload(Trip.route),
            joinedload(Booking.trip).joinedload(Trip.bus),
            joinedload(Booking.boarding_stop),
            joinedload(Booking.alighting_stop),
            joinedload(Booking.passengers),
        )
        .where(func.upper(Booking.booking_reference) == ref)
    )
    if not booking:
        raise NotFoundException(f"No ticket found matching reference '{ref}'")

    if actor.role.name == RoleName.DRIVER.value:
        drv = resolve_driver_for_user(db, actor)
        if not drv or booking.trip.driver_id != drv.id:
            raise ForbiddenException("Drivers can only verify tickets for trips assigned to them")

    if booking.status == "cancelled":
        return TicketVerifyResponse(
            valid=False,
            already_boarded=False,
            message=f"Ticket {booking.booking_reference} was cancelled and is not valid for travel.",
            booking=to_booking_read(booking),
        )

    already_boarded = booking.boarded_at is not None
    if payload.mark_boarded and not already_boarded:
        booking.boarded_at = datetime.now(timezone.utc)
        booking.boarded_by_user_id = actor.id
        record_audit(
            db,
            action="verify_ticket",
            entity_type="booking",
            entity_id=booking.id,
            details=f"Ticket {booking.booking_reference} verified & checked in on {booking.trip.trip_code}",
            actor=actor,
        )
        db.commit()
        booking = get_booking_model(db, booking.id)
        msg = f"Ticket {booking.booking_reference} verified and passenger checked in."
    elif already_boarded:
        msg = f"Ticket {booking.booking_reference} already checked in previously."
    else:
        msg = f"Valid {booking.status} ticket for trip {booking.trip.trip_code}."

    return TicketVerifyResponse(
        valid=True,
        already_boarded=already_boarded,
        message=msg,
        booking=to_booking_read(booking),
    )
