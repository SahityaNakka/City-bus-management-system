from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.permissions import ROLE_DESCRIPTIONS, RoleName
from app.core.security import get_password_hash
from app.models.audit_log import AuditLog
from app.models.booking import Booking, BookingPassenger, TripSeatReservation
from app.models.bus import Bus
from app.models.driver import Driver
from app.models.engagement import IncidentReport, Notification, PassengerFeedback
from app.models.fare_rule import FareRule
from app.models.fleet_ops import DriverAttendance, FuelLog, MaintenanceRecord
from app.models.role import Role
from app.models.route import Route
from app.models.route_stop import RouteStop
from app.models.schedule import Schedule
from app.models.stop import Stop
from app.models.trip import Trip
from app.models.trip_event import TripEvent
from app.models.user import User
from app.utils.geo import compute_stop_timeline_metrics, local_today


def _get_or_create_user(
    db: Session,
    *,
    email: str,
    full_name: str,
    phone: str,
    hashed_password: str,
    role_id: int,
) -> User:
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        return existing
    user = User(
        email=email,
        full_name=full_name,
        phone=phone,
        hashed_password=hashed_password,
        role_id=role_id,
        is_active=True,
    )
    db.add(user)
    db.flush()
    return user


def _get_or_create_bus(db: Session, **kwargs) -> Bus:
    existing = db.scalar(select(Bus).where(Bus.bus_number == kwargs["bus_number"]))
    if existing:
        return existing
    bus = Bus(**kwargs)
    db.add(bus)
    db.flush()
    return bus


def _get_or_create_driver(db: Session, **kwargs) -> Driver:
    existing = db.scalar(select(Driver).where(Driver.employee_code == kwargs["employee_code"]))
    if existing:
        return existing
    driver = Driver(**kwargs)
    db.add(driver)
    db.flush()
    return driver


def _get_or_create_stop(db: Session, **kwargs) -> Stop:
    existing = db.scalar(select(Stop).where(Stop.code == kwargs["code"]))
    if existing:
        if existing.latitude is None and kwargs.get("latitude") is not None:
            existing.latitude = kwargs["latitude"]
        if existing.longitude is None and kwargs.get("longitude") is not None:
            existing.longitude = kwargs["longitude"]
        return existing
    stop = Stop(**kwargs)
    db.add(stop)
    db.flush()
    return stop


def _get_or_create_route(db: Session, **kwargs) -> tuple[Route, bool]:
    existing = db.scalar(select(Route).where(Route.code == kwargs["code"]))
    if existing:
        return existing, False
    route = Route(**kwargs)
    db.add(route)
    db.flush()
    return route, True


def seed_database(db: Session) -> None:
    """Idempotently populate Hyderabad training/demo dataset across all Transit modules."""
    today = local_today()
    tomorrow = today + timedelta(days=1)

    # 1. Roles
    roles_by_name: dict[str, Role] = {}
    for role_enum in RoleName:
        desired_desc = ROLE_DESCRIPTIONS.get(role_enum.value, "")
        role = db.scalar(select(Role).where(Role.name == role_enum.value))
        if not role:
            role = Role(name=role_enum.value, description=desired_desc)
            db.add(role)
            db.flush()
        elif role.description != desired_desc:
            role.description = desired_desc
            db.flush()
        roles_by_name[role_enum.value] = role

    # 2. Demo Role Users
    demo_password_hash = get_password_hash("Demo@1234")
    admin_user = _get_or_create_user(
        db,
        email="admin@citybus.com",
        full_name="Elena Vance (Admin)",
        phone="+91-90000-00100",
        hashed_password=demo_password_hash,
        role_id=roles_by_name[RoleName.ADMIN.value].id,
    )
    _get_or_create_user(
        db,
        email="manager@citybus.com",
        full_name="Priya Nair (Transport Manager)",
        phone="+91-90000-00105",
        hashed_password=demo_password_hash,
        role_id=roles_by_name[RoleName.TRANSPORT_MANAGER.value].id,
    )
    dispatcher_user = _get_or_create_user(
        db,
        email="dispatcher@citybus.com",
        full_name="Marcus Chen (Dispatcher)",
        phone="+91-90000-00101",
        hashed_password=demo_password_hash,
        role_id=roles_by_name[RoleName.DISPATCHER.value].id,
    )
    driver_user = _get_or_create_user(
        db,
        email="driver@citybus.com",
        full_name="Ramesh Reddy (Driver)",
        phone="+91-90000-00102",
        hashed_password=demo_password_hash,
        role_id=roles_by_name[RoleName.DRIVER.value].id,
    )
    _get_or_create_user(
        db,
        email="clerk@citybus.com",
        full_name="Jordan Blake (Booking Clerk)",
        phone="+91-90000-00106",
        hashed_password=demo_password_hash,
        role_id=roles_by_name[RoleName.BOOKING_CLERK.value].id,
    )
    passenger_user = _get_or_create_user(
        db,
        email="passenger@citybus.com",
        full_name="Ananya Sharma (Passenger)",
        phone="+91-90000-00103",
        hashed_password=demo_password_hash,
        role_id=roles_by_name[RoleName.PASSENGER.value].id,
    )
    _get_or_create_user(
        db,
        email="auditor@citybus.com",
        full_name="Liam Foster (Auditor)",
        phone="+91-90000-00107",
        hashed_password=demo_password_hash,
        role_id=roles_by_name[RoleName.AUDITOR.value].id,
    )

    # 3. Buses (12 buses; first 4 keep predictable IDs for test_trips / test_reports)
    bus_specs = [
        dict(
            bus_number="HYD-101",
            plate_number="TS-09-DEMO-101",
            model="Olectra K9 eBuzz AC",
            bus_type="AC Electric",
            capacity=45,
            status="assigned",
            is_active=True,
            mileage_km=42850,
            last_service_date=today - timedelta(days=18),
            notes="Secunderabad - HITEC City electric shuttle",
        ),
        dict(
            bus_number="HYD-102",
            plate_number="TS-09-DEMO-102",
            model="Volvo 8400 Pushpak AC",
            bus_type="Metro Express",
            capacity=50,
            status="available",
            is_active=True,
            mileage_km=67120,
            last_service_date=today - timedelta(days=25),
            notes="Airport Pushpak express corridor unit",
        ),
        dict(
            bus_number="HYD-103",
            plate_number="TS-09-DEMO-103",
            model="Tata Starbus Metro Deluxe",
            bus_type="Deluxe",
            capacity=40,
            status="available",
            is_active=True,
            mileage_km=51300,
            last_service_date=today - timedelta(days=10),
        ),
        dict(
            bus_number="HYD-104",
            plate_number="TS-09-DEMO-104",
            model="Ashok Leyland Circuit EV",
            bus_type="AC Electric",
            capacity=38,
            status="maintenance",
            is_active=True,
            mileage_km=89400,
            last_service_date=today - timedelta(days=2),
            notes="Scheduled battery thermal check",
        ),
        dict(
            bus_number="HYD-105",
            plate_number="TS-09-DEMO-105",
            model="Olectra K9 Low-Floor EV",
            bus_type="AC Electric",
            capacity=48,
            status="assigned",
            is_active=True,
            mileage_km=31200,
            last_service_date=today - timedelta(days=14),
            notes="Patancheru / Miyapur rapid corridor unit",
        ),
        dict(
            bus_number="HYD-106",
            plate_number="TS-09-DEMO-106",
            model="Eicher Skyline Pro Metro",
            bus_type="Metro Express",
            capacity=52,
            status="available",
            is_active=True,
            mileage_km=58400,
            last_service_date=today - timedelta(days=20),
        ),
        dict(
            bus_number="HYD-107",
            plate_number="TS-09-DEMO-107",
            model="Tata Ultra AC Deluxe",
            bus_type="Deluxe",
            capacity=42,
            status="assigned",
            is_active=True,
            mileage_km=44900,
            last_service_date=today - timedelta(days=11),
        ),
        dict(
            bus_number="HYD-108",
            plate_number="TS-09-DEMO-108",
            model="Ashok Leyland Viking City",
            bus_type="City Ordinary",
            capacity=36,
            status="available",
            is_active=True,
            mileage_km=72600,
            last_service_date=today - timedelta(days=16),
        ),
        dict(
            bus_number="HYD-109",
            plate_number="TS-09-DEMO-109",
            model="Tata Marcopolo Urban",
            bus_type="City Ordinary",
            capacity=44,
            status="assigned",
            is_active=True,
            mileage_km=63450,
            last_service_date=today - timedelta(days=9),
        ),
        dict(
            bus_number="HYD-110",
            plate_number="TS-09-DEMO-110",
            model="Volvo 7900 Metro Express",
            bus_type="Metro Express",
            capacity=46,
            status="available",
            is_active=True,
            mileage_km=28100,
            last_service_date=today - timedelta(days=7),
        ),
        dict(
            bus_number="HYD-111",
            plate_number="TS-09-DEMO-111",
            model="Tata Starbus Hybrid Deluxe",
            bus_type="Deluxe",
            capacity=40,
            status="maintenance",
            is_active=True,
            mileage_km=95200,
            last_service_date=today - timedelta(days=1),
            notes="Brake pad inspection at Uppal depot",
        ),
        dict(
            bus_number="HYD-112",
            plate_number="TS-09-DEMO-112",
            model="Ashok Leyland Lynx Reserve",
            bus_type="City Ordinary",
            capacity=38,
            status="inactive",
            is_active=False,
            mileage_km=112000,
            last_service_date=today - timedelta(days=45),
            notes="Reserve spare fleet awaiting overhaul",
        ),
    ]
    buses = {spec["bus_number"]: _get_or_create_bus(db, **spec) for spec in bus_specs}

    # 4. Drivers (11 drivers; first 3 preserve predictable IDs)
    driver_specs = [
        dict(
            user_id=driver_user.id,
            employee_code="DRV-001",
            full_name="Ramesh Reddy",
            phone="+91-90000-00102",
            license_number="TS-DEMO-DL-88412",
            license_expiry=today + timedelta(days=480),
            status="assigned",
        ),
        dict(
            employee_code="DRV-002",
            full_name="Suresh Kumar",
            phone="+91-90000-00144",
            license_number="TS-DEMO-DL-99201",
            license_expiry=today + timedelta(days=365),
            status="available",
        ),
        dict(
            employee_code="DRV-003",
            full_name="Farhan Ali",
            phone="+91-90000-00188",
            license_number="TS-DEMO-DL-77120",
            license_expiry=today + timedelta(days=610),
            status="available",
        ),
        dict(
            employee_code="DRV-004",
            full_name="Vikram Rao",
            phone="+91-90000-00204",
            license_number="TS-DEMO-DL-66318",
            license_expiry=today + timedelta(days=520),
            status="assigned",
        ),
        dict(
            employee_code="DRV-005",
            full_name="Deepika Verma",
            phone="+91-90000-00205",
            license_number="TS-DEMO-DL-54922",
            license_expiry=today + timedelta(days=410),
            status="assigned",
        ),
        dict(
            employee_code="DRV-006",
            full_name="Karthikeya Nair",
            phone="+91-90000-00206",
            license_number="TS-DEMO-DL-44109",
            license_expiry=today + timedelta(days=590),
            status="available",
        ),
        dict(
            employee_code="DRV-007",
            full_name="Mohammed Tariq",
            phone="+91-90000-00207",
            license_number="TS-DEMO-DL-38911",
            license_expiry=today + timedelta(days=310),
            status="assigned",
        ),
        dict(
            employee_code="DRV-008",
            full_name="Lakshmi Narayana",
            phone="+91-90000-00208",
            license_number="TS-DEMO-DL-29844",
            license_expiry=today + timedelta(days=700),
            status="available",
        ),
        dict(
            employee_code="DRV-009",
            full_name="Arjun Deshmukh",
            phone="+91-90000-00209",
            license_number="TS-DEMO-DL-19402",
            license_expiry=today + timedelta(days=275),
            status="on_leave",
        ),
        dict(
            employee_code="DRV-010",
            full_name="Srinivas Goud",
            phone="+91-90000-00210",
            license_number="TS-DEMO-DL-81503",
            license_expiry=today + timedelta(days=450),
            status="available",
        ),
        dict(
            employee_code="DRV-011",
            full_name="Harsha Vardhan",
            phone="+91-90000-00211",
            license_number="TS-DEMO-DL-73209",
            license_expiry=today + timedelta(days=390),
            status="on_leave",
        ),
    ]
    drivers = {spec["employee_code"]: _get_or_create_driver(db, **spec) for spec in driver_specs}

    # 5. Hyderabad Demo Bus Stops (18 stops with demo coordinates)
    stop_specs = [
        dict(code="HYD-01", name="Secunderabad Junction", zone="North", address="Station Road, Secunderabad", latitude=17.4344, longitude=78.5013),
        dict(code="HYD-02", name="Paradise Circle", zone="North", address="MG Road, Secunderabad", latitude=17.4417, longitude=78.4877),
        dict(code="HYD-03", name="Ameerpet Metro Hub", zone="Central", address="SR Nagar Main Rd, Ameerpet", latitude=17.4375, longitude=78.4483),
        dict(code="HYD-04", name="HITEC City Cyber Towers", zone="West", address="Madhapur Main Rd, HITEC City", latitude=17.4504, longitude=78.3808),
        dict(code="HYD-05", name="Gachibowli Circle", zone="West", address="Outer Ring Rd Junction, Gachibowli", latitude=17.4401, longitude=78.3489),
        dict(code="HYD-06", name="Koti Bus Terminal", zone="Central", address="Sultan Bazar, Koti", latitude=17.3850, longitude=78.4867),
        dict(code="HYD-07", name="Charminar Bus Stand", zone="South", address="Laad Bazar Rd, Charminar", latitude=17.3616, longitude=78.4747),
        dict(code="HYD-08", name="RGIA Airport (Shamshabad)", zone="Airport", address="Airport Approach Rd, Shamshabad", latitude=17.2403, longitude=78.4294),
        dict(code="HYD-09", name="Begumpet Metro", zone="Central", address="Sardar Patel Rd, Begumpet", latitude=17.4447, longitude=78.4664),
        dict(code="HYD-10", name="Jubilee Hills Checkpost", zone="West", address="Road No. 36, Jubilee Hills", latitude=17.4285, longitude=78.4126),
        dict(code="HYD-11", name="Madhapur", zone="West", address="Hitech City Main Rd, Madhapur", latitude=17.4483, longitude=78.3915),
        dict(code="HYD-12", name="Miyapur X Roads", zone="North-West", address="NH 65 Junction, Miyapur", latitude=17.4968, longitude=78.3614),
        dict(code="HYD-13", name="Kukatpally (KPHB)", zone="North-West", address="KPHB Main Rd, Kukatpally", latitude=17.4933, longitude=78.4024),
        dict(code="HYD-14", name="LB Nagar Ring Road", zone="East", address="Inner Ring Rd Junction, LB Nagar", latitude=17.3457, longitude=78.5522),
        dict(code="HYD-15", name="Dilsukhnagar Bus Depot", zone="East", address="NH 65, Dilsukhnagar", latitude=17.3688, longitude=78.5247),
        dict(code="HYD-16", name="Mehdipatnam Rythu Bazar", zone="South-West", address="PVNR Expressway Ramp, Mehdipatnam", latitude=17.3958, longitude=78.4312),
        dict(code="HYD-17", name="Uppal X Roads", zone="East", address="Warangal Highway Junction, Uppal", latitude=17.4058, longitude=78.5591),
        dict(code="HYD-18", name="Patancheru Terminal", zone="North-West", address="ORR Exit 3, Patancheru", latitude=17.5287, longitude=78.2667),
        dict(code="HYD-19", name="JBS (Jubilee Bus Station)", zone="North", address="Picket Rd, Secunderabad", latitude=17.4452, longitude=78.4979),
        dict(code="HYD-20", name="Habsiguda", zone="East", address="Uppal Main Rd, Habsiguda", latitude=17.4177, longitude=78.5396),
        dict(code="HYD-21", name="Tarnaka", zone="East", address="Tarnaka X Roads, Hyderabad", latitude=17.4278, longitude=78.5326),
        dict(code="HYD-22", name="Nacharam", zone="East", address="Nacharam Industrial Rd, Hyderabad", latitude=17.4326, longitude=78.5554),
    ]
    stops = {spec["code"]: _get_or_create_stop(db, **spec) for spec in stop_specs}

    # 6. Routes & Ordered Stop Timelines (7 active corridors)
    route_definitions = [
        {
            "code": "HYD-10K",
            "name": "Secunderabad – HITEC City IT Express",
            "origin": "Secunderabad Junction",
            "destination": "HITEC City Cyber Towers",
            "base_fare": 35.00,
            "stop_codes": ["HYD-01", "HYD-02", "HYD-09", "HYD-03", "HYD-11", "HYD-04"],
            "note": "Via Paradise Circle, Begumpet, Ameerpet & Madhapur",
        },
        {
            "code": "HYD-20A",
            "name": "Koti – Shamshabad Airport Pushpak",
            "origin": "Koti Bus Terminal",
            "destination": "RGIA Airport (Shamshabad)",
            "base_fare": 250.00,
            "stop_codes": ["HYD-06", "HYD-07", "HYD-16", "HYD-08"],
            "note": "Via Charminar, Mehdipatnam & PVNR Expressway",
        },
        {
            "code": "HYD-30G",
            "name": "LB Nagar – Gachibowli Outer Express",
            "origin": "LB Nagar Ring Road",
            "destination": "Gachibowli Circle",
            "base_fare": 45.00,
            "stop_codes": ["HYD-14", "HYD-15", "HYD-06", "HYD-16", "HYD-05"],
            "note": "Via Dilsukhnagar, Koti & Mehdipatnam",
        },
        {
            "code": "HYD-219",
            "name": "Secunderabad – Patancheru / Miyapur Corridor",
            "origin": "Secunderabad Junction",
            "destination": "Patancheru Terminal",
            "base_fare": 40.00,
            "stop_codes": ["HYD-01", "HYD-03", "HYD-13", "HYD-12", "HYD-18"],
            "note": "Via Ameerpet, KPHB Colony & Miyapur X Roads",
        },
        {
            "code": "HYD-49M",
            "name": "Secunderabad – Mehdipatnam Metro Link",
            "origin": "Secunderabad Junction",
            "destination": "Mehdipatnam Rythu Bazar",
            "base_fare": 30.00,
            "stop_codes": ["HYD-01", "HYD-02", "HYD-09", "HYD-10", "HYD-16"],
            "note": "Via Paradise Circle, Begumpet & Jubilee Hills Checkpost",
        },
        {
            "code": "HYD-90L",
            "name": "Uppal – LB Nagar Ring Service",
            "origin": "Uppal X Roads",
            "destination": "LB Nagar Ring Road",
            "base_fare": 32.00,
            "stop_codes": ["HYD-17", "HYD-01", "HYD-06", "HYD-15", "HYD-14"],
            "note": "Via Secunderabad, Koti & Dilsukhnagar",
        },
        {
            "code": "HYD-118",
            "name": "Koti – KPHB Colony Express",
            "origin": "Koti Bus Terminal",
            "destination": "Kukatpally (KPHB)",
            "base_fare": 35.00,
            "stop_codes": ["HYD-06", "HYD-03", "HYD-10", "HYD-11", "HYD-13"],
            "note": "Via Ameerpet, Jubilee Hills Checkpost & Madhapur",
        },
        {
            "code": "HYD-25S",
            "name": "JBS – Uppal East Corridor",
            "origin": "JBS (Jubilee Bus Station)",
            "destination": "Uppal X Roads",
            "base_fare": 40.00,
            "stop_codes": ["HYD-19", "HYD-20", "HYD-21", "HYD-22", "HYD-17"],
            "note": "JBS -> Habsiguda -> Tarnaka -> Nacharam -> Uppal",
        },
    ]

    routes: dict[str, Route] = {}
    for rdef in route_definitions:
        stop_objs = [stops[code] for code in rdef["stop_codes"]]
        coords = [(s.latitude, s.longitude) for s in stop_objs]
        metrics, total_km, total_min = compute_stop_timeline_metrics(coords)

        route, created = _get_or_create_route(
            db,
            code=rdef["code"],
            name=rdef["name"],
            origin=rdef["origin"],
            destination=rdef["destination"],
            distance_km=total_km,
            distance_note=f"{total_km} km • {rdef['note']}",
            estimated_duration_min=total_min,
            base_fare=rdef["base_fare"],
            is_active=True,
        )
        routes[rdef["code"]] = route

        has_stops = db.scalar(
            select(RouteStop.id).where(RouteStop.route_id == route.id).limit(1)
        )
        if created or not has_stops:
            for idx, st in enumerate(stop_objs):
                dist_km, mins_start = metrics[idx]
                db.add(
                    RouteStop(
                        route_id=route.id,
                        stop_id=st.id,
                        stop_order=idx + 1,
                        distance_from_start_km=dist_km,
                        minutes_from_start=mins_start,
                    )
                )
            db.flush()

    # 7. Fare Rules
    fare_rule_specs = [
        ("HYD-10K", "student", 25.0, None),
        ("HYD-10K", "senior", 40.0, None),
        ("HYD-20A", "student", 15.0, None),
        ("HYD-20A", "child", 0.0, 120.00),
        ("HYD-30G", "student", 20.0, None),
        ("HYD-219", "senior", 35.0, None),
        ("HYD-49M", "student", 20.0, None),
        ("HYD-90L", "senior", 30.0, None),
        ("HYD-118", "child", 50.0, None),
    ]
    for r_code, p_type, disc, flat_override in fare_rule_specs:
        r_id = routes[r_code].id
        existing_rule = db.scalar(
            select(FareRule).where(
                FareRule.route_id == r_id,
                FareRule.schedule_id.is_(None),
                FareRule.passenger_type == p_type,
            )
        )
        if not existing_rule:
            db.add(
                FareRule(
                    route_id=r_id,
                    passenger_type=p_type,
                    discount_percent=disc,
                    flat_fare_override=flat_override,
                    effective_date=today,
                    is_active=True,
                )
            )
    db.flush()

    # 8. Service Schedules (12 published schedules across all 7 active routes)
    schedule_specs = [
        ("HYD-10K", "HYD-101", "DRV-001", time(8, 0)),
        ("HYD-20A", "HYD-102", "DRV-002", time(9, 30)),
        ("HYD-30G", "HYD-103", "DRV-003", time(14, 0)),
        ("HYD-219", "HYD-105", "DRV-004", time(7, 15)),
        ("HYD-49M", "HYD-107", "DRV-005", time(11, 0)),
        ("HYD-90L", None, None, time(12, 0)),
        ("HYD-118", "HYD-109", "DRV-007", time(9, 0)),
        ("HYD-10K", "HYD-106", "DRV-006", time(17, 30)),
        ("HYD-219", "HYD-101", "DRV-001", time(14, 30)),
        ("HYD-30G", "HYD-108", "DRV-008", time(16, 15)),
        ("HYD-49M", None, None, time(18, 30)),
        ("HYD-90L", "HYD-110", "DRV-010", time(19, 15)),
        ("HYD-25S", "HYD-110", "DRV-010", time(10, 0)),
    ]
    schedules: list[Schedule] = []
    for r_code, b_num, d_code, dep_t in schedule_specs:
        route = routes[r_code]
        dur = route.estimated_duration_min or 45
        arr_dt = datetime.combine(today, dep_t) + timedelta(minutes=dur)
        existing_sched = db.scalar(
            select(Schedule).where(
                Schedule.route_id == route.id,
                Schedule.departure_time == dep_t,
            )
        )
        if existing_sched:
            schedules.append(existing_sched)
            continue
        sched = Schedule(
            route_id=route.id,
            bus_id=buses[b_num].id if b_num else None,
            driver_id=drivers[d_code].id if d_code else None,
            departure_time=dep_t,
            arrival_time=arr_dt.time(),
            duration_minutes=dur,
            fare=float(route.base_fare),
            days_of_week="Mon,Tue,Wed,Thu,Fri,Sat,Sun",
            is_published=True,
            is_active=True,
        )
        db.add(sched)
        db.flush()
        schedules.append(sched)

    # 9. Today's Trips across EVERY status (14 trips today + 2 tomorrow trips)
    def _dt(svc_date: date, t_val: time) -> datetime:
        return datetime.combine(svc_date, t_val, tzinfo=timezone.utc)

    trip_specs = [
        # --- TODAY (14 trips covering all 7 statuses) ---
        dict(
            trip_code="HYD10K-TODAY-01",
            route_code="HYD-10K",
            schedule_idx=0,
            bus_num="HYD-101",
            driver_code="DRV-001",
            service_date=today,
            dep_time=time(8, 0),
            actual_dep_time=time(8, 3),
            status="in_progress",
            booked_seats=18,
            passenger_count=16,
            delay_minutes=3,
            notes="Morning IT corridor trip passing Paradise Circle",
        ),
        dict(
            trip_code="HYD20A-TODAY-01",
            route_code="HYD-20A",
            schedule_idx=1,
            bus_num="HYD-102",
            driver_code="DRV-002",
            service_date=today,
            dep_time=time(9, 30),
            status="assigned",
            booked_seats=12,
            delay_minutes=0,
            notes="Airport Pushpak express awaiting boarding",
        ),
        dict(
            trip_code="HYD30G-TODAY-01",
            route_code="HYD-30G",
            schedule_idx=2,
            bus_num="HYD-103",
            driver_code="DRV-003",
            service_date=today,
            dep_time=time(14, 0),
            status="delayed",
            booked_seats=9,
            delay_minutes=10,
            delay_reason="traffic",
            notes="Minor traffic near Mehdipatnam flyover",
        ),
        dict(
            trip_code="HYD219-TODAY-01",
            route_code="HYD-219",
            schedule_idx=3,
            bus_num="HYD-105",
            driver_code="DRV-004",
            service_date=today,
            dep_time=time(7, 15),
            actual_dep_time=time(7, 15),
            actual_arr_offset=0,
            status="completed",
            booked_seats=31,
            passenger_count=30,
            delay_minutes=0,
            notes="Completed morning Secunderabad–Patancheru service",
        ),
        dict(
            trip_code="HYD49M-TODAY-01",
            route_code="HYD-49M",
            schedule_idx=4,
            bus_num="HYD-107",
            driver_code="DRV-005",
            service_date=today,
            dep_time=time(11, 0),
            status="boarding",
            booked_seats=14,
            passenger_count=11,
            delay_minutes=0,
            notes="Boarding at Secunderabad Junction Platform 4",
        ),
        dict(
            trip_code="HYD90L-TODAY-01",
            route_code="HYD-90L",
            schedule_idx=5,
            bus_num=None,
            driver_code=None,
            service_date=today,
            dep_time=time(12, 0),
            status="scheduled",
            booked_seats=4,
            delay_minutes=0,
            notes="Midday Uppal–LB Nagar trip awaiting bus & driver assignment",
        ),
        dict(
            trip_code="HYD118-TODAY-01",
            route_code="HYD-118",
            schedule_idx=6,
            bus_num="HYD-109",
            driver_code="DRV-007",
            service_date=today,
            dep_time=time(9, 0),
            actual_dep_time=time(9, 2),
            status="in_progress",
            booked_seats=22,
            passenger_count=20,
            delay_minutes=2,
            notes="En route past Jubilee Hills Checkpost",
        ),
        dict(
            trip_code="HYD10K-TODAY-02",
            route_code="HYD-10K",
            schedule_idx=7,
            bus_num="HYD-106",
            driver_code="DRV-006",
            service_date=today,
            dep_time=time(6, 30),
            actual_dep_time=time(6, 31),
            actual_arr_offset=1,
            status="completed",
            booked_seats=28,
            passenger_count=27,
            delay_minutes=1,
            notes="Early morning IT shift completed on schedule",
        ),
        dict(
            trip_code="HYD219-TODAY-02",
            route_code="HYD-219",
            schedule_idx=8,
            bus_num="HYD-101",
            driver_code="DRV-001",
            service_date=today,
            dep_time=time(14, 30),
            status="assigned",
            booked_seats=8,
            delay_minutes=0,
            notes="Afternoon shift assigned to Ramesh Reddy",
        ),
        dict(
            trip_code="HYD30G-TODAY-02",
            route_code="HYD-30G",
            schedule_idx=9,
            bus_num="HYD-108",
            driver_code="DRV-008",
            service_date=today,
            dep_time=time(16, 15),
            status="boarding",
            booked_seats=15,
            passenger_count=12,
            delay_minutes=0,
            notes="Evening boarding open at LB Nagar Ring Road",
        ),
        dict(
            trip_code="HYD49M-TODAY-02",
            route_code="HYD-49M",
            schedule_idx=10,
            bus_num=None,
            driver_code=None,
            service_date=today,
            dep_time=time(18, 30),
            status="scheduled",
            booked_seats=0,
            delay_minutes=0,
            notes="Evening peak dispatch pending resource allocation",
        ),
        dict(
            trip_code="HYD90L-TODAY-02",
            route_code="HYD-90L",
            schedule_idx=11,
            bus_num="HYD-110",
            driver_code="DRV-010",
            service_date=today,
            dep_time=time(19, 15),
            status="cancelled",
            booked_seats=0,
            delay_minutes=0,
            cancellation_reason="Temporary road diversion near Uppal Metro",
            notes="Cancelled due to corridor diversion",
        ),
        dict(
            trip_code="HYD118-TODAY-02",
            route_code="HYD-118",
            schedule_idx=6,
            bus_num="HYD-106",
            driver_code="DRV-006",
            service_date=today,
            dep_time=time(15, 0),
            status="delayed",
            booked_seats=11,
            delay_minutes=12,
            delay_reason="traffic",
            notes="Heavy traffic at Ameerpet Metro Hub",
        ),
        dict(
            trip_code="HYD20A-TODAY-02",
            route_code="HYD-20A",
            schedule_idx=1,
            bus_num="HYD-102",
            driver_code="DRV-002",
            service_date=today,
            dep_time=time(6, 0),
            actual_dep_time=time(6, 0),
            actual_arr_offset=0,
            status="completed",
            booked_seats=26,
            passenger_count=26,
            delay_minutes=0,
            notes="Early morning Airport Pushpak arrival",
        ),
        # --- TOMORROW (for advance booking & cancellation tests) ---
        dict(
            trip_code="HYD10K-TMR-01",
            route_code="HYD-10K",
            schedule_idx=0,
            bus_num="HYD-101",
            driver_code="DRV-001",
            service_date=tomorrow,
            dep_time=time(8, 0),
            status="assigned",
            booked_seats=0,
            delay_minutes=0,
        ),
        dict(
            trip_code="HYD20A-TMR-02",
            route_code="HYD-20A",
            schedule_idx=1,
            bus_num=None,
            driver_code=None,
            service_date=tomorrow,
            dep_time=time(16, 0),
            status="scheduled",
            booked_seats=0,
            delay_minutes=0,
            notes="Awaiting dispatcher bus & driver assignment",
        ),
        dict(
            trip_code="HYD25S-TODAY-01",
            route_code="HYD-25S",
            schedule_idx=12,
            bus_num="HYD-110",
            driver_code="DRV-010",
            service_date=today,
            dep_time=time(10, 0),
            status="assigned",
            booked_seats=0,
            delay_minutes=0,
            notes="JBS -> Habsiguda -> Tarnaka -> Nacharam -> Uppal corridor",
        ),
        dict(
            trip_code="HYD25S-TMR-01",
            route_code="HYD-25S",
            schedule_idx=12,
            bus_num="HYD-110",
            driver_code="DRV-010",
            service_date=tomorrow,
            dep_time=time(10, 0),
            status="assigned",
            booked_seats=0,
            delay_minutes=0,
            notes="JBS -> Habsiguda -> Tarnaka -> Nacharam -> Uppal advance trip",
        ),
    ]

    trips_by_code: dict[str, Trip] = {}
    for spec in trip_specs:
        existing_trip = db.scalar(select(Trip).where(Trip.trip_code == spec["trip_code"]))
        if existing_trip:
            trips_by_code[spec["trip_code"]] = existing_trip
            continue

        route = routes[spec["route_code"]]
        bus = buses[spec["bus_num"]] if spec["bus_num"] else None
        driver = drivers[spec["driver_code"]] if spec["driver_code"] else None
        dur = route.estimated_duration_min or 45
        sched_dep = _dt(spec["service_date"], spec["dep_time"])
        sched_arr = sched_dep + timedelta(minutes=dur)
        actual_dep = _dt(spec["service_date"], spec["actual_dep_time"]) if spec.get("actual_dep_time") else None
        actual_arr = (
            sched_arr + timedelta(minutes=spec["actual_arr_offset"])
            if "actual_arr_offset" in spec
            else None
        )

        t = Trip(
            trip_code=spec["trip_code"],
            route_id=route.id,
            schedule_id=schedules[spec["schedule_idx"]].id,
            bus_id=bus.id if bus else None,
            driver_id=driver.id if driver else None,
            service_date=spec["service_date"],
            scheduled_departure=sched_dep,
            scheduled_arrival=sched_arr,
            actual_departure=actual_dep,
            actual_arrival=actual_arr,
            status=spec["status"],
            total_seats=bus.capacity if bus else 40,
            booked_seats=spec["booked_seats"],
            passenger_count=spec.get("passenger_count"),
            fare_amount=float(route.base_fare),
            delay_minutes=spec["delay_minutes"],
            delay_reason=spec.get("delay_reason"),
            cancellation_reason=spec.get("cancellation_reason"),
            notes=spec.get("notes"),
        )
        db.add(t)
        db.flush()
        trips_by_code[spec["trip_code"]] = t

    # 10. Trip Events
    event_specs = [
        ("HYD10K-TODAY-01", "departure", "in_progress", "HYD-02", driver_user.id, 16, None, "Departed Paradise Circle toward Ameerpet"),
        ("HYD30G-TODAY-01", "delay", "delayed", "HYD-16", dispatcher_user.id, None, "traffic", "10 min Mehdipatnam flyover congestion"),
        ("HYD219-TODAY-01", "arrival", "completed", "HYD-18", driver_user.id, 30, None, "Completed run at Patancheru Terminal"),
        ("HYD49M-TODAY-01", "boarding", "boarding", "HYD-01", dispatcher_user.id, 11, None, "Boarding open at Secunderabad Platform 4"),
        ("HYD118-TODAY-01", "departure", "in_progress", "HYD-10", driver_user.id, 20, None, "Crossed Jubilee Hills Checkpost on schedule"),
        ("HYD10K-TODAY-02", "arrival", "completed", "HYD-04", driver_user.id, 27, None, "Arrived at HITEC City Cyber Towers"),
        ("HYD118-TODAY-02", "delay", "delayed", "HYD-03", dispatcher_user.id, None, "traffic", "12 min Ameerpet junction delay"),
    ]
    for t_code, ev_type, ev_status, stop_code, actor_id, pax, d_reason, note in event_specs:
        trip = trips_by_code[t_code]
        exists = db.scalar(
            select(TripEvent.id).where(
                TripEvent.trip_id == trip.id,
                TripEvent.event_type == ev_type,
                TripEvent.notes == note,
            )
        )
        if not exists:
            db.add(
                TripEvent(
                    trip_id=trip.id,
                    event_type=ev_type,
                    status=ev_status,
                    stop_id=stops[stop_code].id,
                    recorded_by_user_id=actor_id,
                    passenger_count=pax,
                    delay_reason=d_reason,
                    notes=note,
                )
            )
    db.flush()

    # 11. Demo Bookings & Passenger Manifests
    booking_specs = [
        ("CB-HYD1001", "HYD10K-TODAY-01", "Ananya Sharma", "9000000103", "passenger@citybus.com", "regular", "HYD-01", "HYD-04", 2, "1,2", 70.00, "demo_paid", "confirmed", [("S1", "Ananya Sharma", 24, "Female"), ("S2", "Vikram Sharma", 27, "Male")]),
        ("CB-HYD1002", "HYD20A-TODAY-01", "Ananya Sharma", "9000000103", "passenger@citybus.com", "student", "HYD-06", "HYD-08", 1, "1", 212.50, "demo_paid", "confirmed", [("S1", "Ananya Sharma", 22, "Female")]),
        ("CB-HYD1003", "HYD219-TODAY-01", "Rohan Kulkarni", "9000000301", "rohan.k@citybus.com", "regular", "HYD-01", "HYD-12", 3, "5,6,7", 120.00, "demo_paid", "completed", [("S5", "Rohan Kulkarni", 31, "Male"), ("S6", "Sneha Kulkarni", 29, "Female"), ("S7", "Aarav Kulkarni", 7, "Male")]),
        ("CB-HYD1004", "HYD49M-TODAY-01", "Meera Krishnan", "9000000302", "meera.k@citybus.com", "student", "HYD-01", "HYD-16", 2, "3,4", 48.00, "demo_paid", "confirmed", [("S3", "Meera Krishnan", 20, "Female"), ("S4", "Divya Nair", 21, "Female")]),
        ("CB-HYD1005", "HYD118-TODAY-01", "Siddharth Joshi", "9000000303", "siddharth.j@citybus.com", "regular", "HYD-06", "HYD-13", 2, "8,9", 70.00, "demo_paid", "confirmed", [("S8", "Siddharth Joshi", 34, "Male"), ("S9", "Pooja Joshi", 31, "Female")]),
        ("CB-HYD1006", "HYD30G-TODAY-01", "Kavya Menon", "9000000304", "kavya.m@citybus.com", "senior", "HYD-14", "HYD-05", 1, "2", 45.00, "demo_paid", "confirmed", [("S2", "Kavya Menon", 64, "Female")]),
        ("CB-HYD1007", "HYD20A-TODAY-02", "Nikhil Varma", "9000000305", "nikhil.v@citybus.com", "regular", "HYD-06", "HYD-08", 2, "10,11", 500.00, "demo_paid", "completed", [("S10", "Nikhil Varma", 36, "Male"), ("S11", "Aditi Varma", 33, "Female")]),
        ("CB-HYD1008", "HYD90L-TODAY-02", "Pranav Iyer", "9000000306", "pranav.i@citybus.com", "regular", "HYD-17", "HYD-14", 1, "4", 32.00, "demo_refunded", "cancelled", [("S4", "Pranav Iyer", 28, "Male")]),
    ]
    for ref, t_code, p_name, p_phone, p_email, p_type, b_stop, a_stop, seats, s_nums, fare, pay_st, st, pax_rows in booking_specs:
        booking_obj = db.scalar(select(Booking).where(Booking.booking_reference == ref))
        if not booking_obj:
            booking_obj = Booking(
                booking_reference=ref,
                trip_id=trips_by_code[t_code].id,
                user_id=passenger_user.id,
                passenger_name=p_name,
                passenger_phone=p_phone,
                contact_phone=p_phone,
                contact_email=p_email,
                passenger_type=p_type,
                boarding_stop_id=stops[b_stop].id,
                alighting_stop_id=stops[a_stop].id,
                seat_count=seats,
                seat_numbers=s_nums,
                total_fare=fare,
                payment_status=pay_st,
                status=st,
            )
            db.add(booking_obj)
            db.flush()
        else:
            if not booking_obj.contact_phone:
                booking_obj.contact_phone = p_phone
            if not booking_obj.contact_email:
                booking_obj.contact_email = p_email

        has_pax = db.scalar(
            select(BookingPassenger.id).where(BookingPassenger.booking_id == booking_obj.id).limit(1)
        )
        if not has_pax:
            for seat_lbl, pax_name, pax_age, pax_gender in pax_rows:
                db.add(
                    BookingPassenger(
                        booking_id=booking_obj.id,
                        seat_label=seat_lbl,
                        name=pax_name,
                        age=pax_age,
                        gender=pax_gender,
                    )
                )

        if booking_obj.status != "cancelled":
            for part in s_nums.split(","):
                s_num = int(part.strip())
                lock_exists = db.scalar(
                    select(TripSeatReservation.id).where(
                        TripSeatReservation.trip_id == booking_obj.trip_id,
                        TripSeatReservation.seat_number == s_num,
                    )
                )
                if not lock_exists:
                    db.add(
                        TripSeatReservation(
                            trip_id=booking_obj.trip_id,
                            booking_id=booking_obj.id,
                            seat_number=s_num,
                        )
                    )

    # Mark crew/accessible unavailable seats and keep seeded trip booked_seats synced with active seat locks
    for t_code, unavail in [("HYD10K-TODAY-01", "4"), ("HYD20A-TODAY-01", "2")]:
        t_obj = trips_by_code.get(t_code)
        if t_obj and t_obj.unavailable_seats is None:
            t_obj.unavailable_seats = unavail

    db.flush()
    for t_obj in trips_by_code.values():
        active_lock_count = len(
            list(
                db.scalars(
                    select(TripSeatReservation.id).where(TripSeatReservation.trip_id == t_obj.id)
                )
            )
        )
        t_obj.booked_seats = active_lock_count

    # 12. Fleet Maintenance, Fuel Logs, Driver Attendance, Notifications, Incidents & Feedback
    if not db.scalar(select(MaintenanceRecord.id).limit(1)):
        db.add_all(
            [
                MaintenanceRecord(
                    bus_id=buses["HYD-104"].id,
                    maintenance_type="battery_hvac",
                    description="HV battery thermal coolant flush & HVAC compressor diagnostics",
                    service_date=today,
                    next_due_date=today + timedelta(days=90),
                    odometer_km=89400,
                    cost=14500.0,
                    vendor="Olectra EV Service Bay — Miyapur",
                    status="in_progress",
                    recorded_by_user_id=admin_user.id,
                ),
                MaintenanceRecord(
                    bus_id=buses["HYD-111"].id,
                    maintenance_type="tire_brake",
                    description="Front axle brake pad & air-brake chamber inspection",
                    service_date=today - timedelta(days=1),
                    next_due_date=today + timedelta(days=60),
                    odometer_km=95200,
                    cost=8200.0,
                    vendor="Uppal Depot Workshop",
                    status="completed",
                    recorded_by_user_id=admin_user.id,
                ),
                MaintenanceRecord(
                    bus_id=buses["HYD-101"].id,
                    maintenance_type="routine_service",
                    description="10,000 km scheduled EV traction & inverter inspection",
                    service_date=today + timedelta(days=5),
                    next_due_date=today + timedelta(days=95),
                    odometer_km=42150,
                    cost=4200.0,
                    vendor="MetroTransit Central Garage",
                    status="scheduled",
                    recorded_by_user_id=admin_user.id,
                ),
            ]
        )

    if not db.scalar(select(FuelLog.id).limit(1)):
        db.add_all(
            [
                FuelLog(
                    bus_id=buses["HYD-101"].id,
                    trip_id=trips_by_code.get("HYD10K-TODAY-01").id if trips_by_code.get("HYD10K-TODAY-01") else None,
                    fill_date=today,
                    liters_or_kwh=142.5,
                    unit_type="kwh",
                    total_cost=1282.5,
                    odometer_km=42150,
                    station_name="Secunderabad EV Fast Bay",
                    notes="Full overnight depot charge",
                    recorded_by_user_id=dispatcher_user.id,
                ),
                FuelLog(
                    bus_id=buses["HYD-103"].id,
                    fill_date=today - timedelta(days=1),
                    liters_or_kwh=68.0,
                    unit_type="diesel",
                    total_cost=6460.0,
                    odometer_km=51300,
                    station_name="Uppal Depot Diesel Pump",
                    notes="Routine corridor refill",
                    recorded_by_user_id=dispatcher_user.id,
                ),
                FuelLog(
                    bus_id=buses["HYD-102"].id,
                    fill_date=today,
                    liters_or_kwh=118.0,
                    unit_type="kwh",
                    total_cost=1062.0,
                    odometer_km=64800,
                    station_name="RGIA Airport Charging Hub",
                    recorded_by_user_id=dispatcher_user.id,
                ),
            ]
        )

    if not db.scalar(select(DriverAttendance.id).limit(1)):
        now_utc = datetime.now(timezone.utc)
        db.add_all(
            [
                DriverAttendance(
                    driver_id=drivers["DRV-001"].id,
                    duty_date=today,
                    shift_name="morning",
                    status="checked_in",
                    check_in_time=now_utc - timedelta(hours=3),
                    notes="On route duty for HYD-10K",
                    recorded_by_user_id=driver_user.id,
                ),
                DriverAttendance(
                    driver_id=drivers["DRV-002"].id,
                    duty_date=today,
                    shift_name="afternoon",
                    status="scheduled",
                    notes="Standby express roster",
                    recorded_by_user_id=dispatcher_user.id,
                ),
                DriverAttendance(
                    driver_id=drivers["DRV-003"].id,
                    duty_date=today,
                    shift_name="morning",
                    status="completed",
                    check_in_time=now_utc - timedelta(hours=7),
                    check_out_time=now_utc - timedelta(hours=1),
                    notes="Completed early shift",
                    recorded_by_user_id=dispatcher_user.id,
                ),
            ]
        )

    if not db.scalar(select(IncidentReport.id).limit(1)):
        delay_trip = trips_by_code.get("HYD30X-TODAY-01")
        db.add(
            IncidentReport(
                trip_id=delay_trip.id if delay_trip else None,
                bus_id=buses["HYD-104"].id,
                reported_by_user_id=driver_user.id,
                incident_type="traffic_block",
                severity="medium",
                description="Heavy congestion near Paradise Flyover; minor corridor delay expected.",
                location_note="Paradise Circle Junction",
                status="investigating",
            )
        )

    if not db.scalar(select(PassengerFeedback.id).limit(1)):
        sample_trip = trips_by_code.get("HYD10K-TODAY-01")
        db.add(
            PassengerFeedback(
                user_id=passenger_user.id,
                trip_id=sample_trip.id if sample_trip else None,
                rating=5,
                category="comfort",
                comment="Clean AC electric coach and smooth boarding experience.",
                staff_response="Thank you for riding with MetroTransit!",
                responded_by_user_id=admin_user.id,
                status="reviewed",
            )
        )

    if not db.scalar(select(Notification.id).limit(1)):
        db.add_all(
            [
                Notification(
                    user_id=passenger_user.id,
                    title="Welcome to MetroTransit Alerts",
                    message="You will receive automatic alerts here whenever your booked trips are delayed or cancelled.",
                    category="system",
                    severity="info",
                    is_read=False,
                ),
                Notification(
                    target_role=RoleName.DISPATCHER.value,
                    title="Maintenance Active on HYD-104",
                    message="HYD-104 is currently in maintenance bay for battery thermal diagnostics.",
                    category="maintenance",
                    severity="warning",
                    is_read=False,
                ),
            ]
        )

    # 13. Audit Log marker (only on initial seed)
    if not db.scalar(select(AuditLog.id).where(AuditLog.action == "seed", AuditLog.entity_id == "init")):
        db.add(
            AuditLog(
                actor_user_id=admin_user.id,
                actor_email=admin_user.email,
                action="seed",
                entity_type="system",
                entity_id="init",
                details="Initialized Hyderabad training/demo City Bus dataset",
            )
        )
    db.commit()
