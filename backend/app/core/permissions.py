from enum import Enum
from typing import FrozenSet


class RoleName(str, Enum):
    ADMIN = "admin"
    TRANSPORT_MANAGER = "transport_manager"
    DISPATCHER = "dispatcher"
    DRIVER = "driver"
    BOOKING_CLERK = "booking_clerk"
    PASSENGER = "passenger"
    AUDITOR = "auditor"


ROLE_DESCRIPTIONS = {
    RoleName.ADMIN.value: "Manage users, buses, routes, stops, schedules, fares, and system settings.",
    RoleName.TRANSPORT_MANAGER.value: "Create routes and schedules; assign buses/drivers; review trip operations.",
    RoleName.DISPATCHER.value: "View daily trips, assignments, and operational status; update permitted trip status.",
    RoleName.DRIVER.value: "View assigned trips and record departure, arrival, passenger count, and trip notes.",
    RoleName.BOOKING_CLERK.value: "Search trips, create passenger bookings, cancel eligible bookings, and view booking records.",
    RoleName.PASSENGER.value: "Search published trips and manage own demo bookings.",
    RoleName.AUDITOR.value: "Read permitted operational reports and audit events.",
}


ROLE_PERMISSIONS: dict[str, FrozenSet[str]] = {
    RoleName.ADMIN.value: frozenset({"*"}),
    RoleName.TRANSPORT_MANAGER.value: frozenset(
        {
            "dashboard:read",
            "buses:read",
            "buses:write",
            "drivers:read",
            "drivers:write",
            "stops:read",
            "stops:write",
            "routes:read",
            "routes:write",
            "schedules:read",
            "schedules:write",
            "trips:read",
            "trips:write",
            "trips:assign",
            "trips:operate",
            "bookings:read",
            "reports:read",
        }
    ),
    RoleName.DISPATCHER.value: frozenset(
        {
            "dashboard:read",
            "buses:read",
            "drivers:read",
            "stops:read",
            "routes:read",
            "schedules:read",
            "trips:read",
            "trips:assign",
            "trips:operate",
            "bookings:read",
            "fleet_ops:read",
            "fleet_ops:write",
            "incidents:read",
            "incidents:write",
            "feedback:read_all",
            "reports:read",
        }
    ),
    RoleName.DISPATCHER.value: frozenset(
        {
            "dashboard:read",
            "buses:read",
            "drivers:read",
            "stops:read",
            "routes:read",
            "schedules:read",
            "trips:read",
            "trips:assign",
            "trips:operate",
            "bookings:verify",
            "fleet_ops:read",
            "fleet_ops:write",
            "incidents:read",
            "incidents:write",
            "reports:read",
        }
    ),
    RoleName.DRIVER.value: frozenset(
        {
            "dashboard:read",
            "stops:read",
            "routes:read",
            "trips:read",
            "trips:operate",
            "bookings:verify",
            "incidents:read",
            "incidents:write",
        }
    ),
    RoleName.BOOKING_CLERK.value: frozenset(
        {
            "dashboard:read",
            "stops:read",
            "routes:read",
            "trips:read",
            "bookings:read",
            "bookings:write",
            "bookings:verify",
            "reports:read",
        }
    ),
    RoleName.PASSENGER.value: frozenset(
        {
            "stops:read",
            "routes:read",
            "trips:read",
            "bookings:read_own",
            "bookings:write_own",
        }
    ),
    RoleName.AUDITOR.value: frozenset(
        {
            "dashboard:read",
            "buses:read",
            "drivers:read",
            "stops:read",
            "routes:read",
            "schedules:read",
            "trips:read",
            "fleet_ops:read",
            "incidents:read",
            "feedback:read_all",
            "reports:read",
            "audit_logs:read",
        }
    ),
}


def has_permission(role_name: str, permission: str) -> bool:
    perms = ROLE_PERMISSIONS.get(role_name, frozenset())
    return "*" in perms or permission in perms
