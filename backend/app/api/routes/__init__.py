from fastapi import APIRouter

from app.api.routes import (
    audit_logs,
    auth,
    bookings,
    buses,
    dashboard,
    drivers,
    engagement,
    fleet_ops,
    reports,
    routes,
    schedules,
    stops,
    trips,
    users,
)

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(dashboard.router)
api_router.include_router(buses.router)
api_router.include_router(drivers.router)
api_router.include_router(fleet_ops.router)
api_router.include_router(stops.router)
api_router.include_router(routes.router)
api_router.include_router(schedules.router)
api_router.include_router(trips.router)
api_router.include_router(trips.public_router)
api_router.include_router(bookings.router)
api_router.include_router(engagement.router)
api_router.include_router(reports.router)
api_router.include_router(users.router)
api_router.include_router(audit_logs.router)
