from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.routes import api_router
from app.core.config import settings
from app.core.exceptions import register_exception_handlers
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.models import *  # noqa: F401, F403
from app.seed.seed_data import seed_database

SQLITE_COLUMN_PATCHES: dict[str, list[tuple[str, str]]] = {
    "buses": [
        ("bus_type", "VARCHAR(50) NOT NULL DEFAULT 'Standard'"),
        ("is_active", "BOOLEAN NOT NULL DEFAULT 1"),
    ],
    "routes": [
        ("distance_note", "VARCHAR(255)"),
    ],
    "fare_rules": [
        ("effective_date", "DATE"),
        ("schedule_id", "INTEGER"),
    ],
    "schedules": [
        ("duration_minutes", "INTEGER NOT NULL DEFAULT 35"),
        ("fare", "NUMERIC(10, 2) NOT NULL DEFAULT 2.50"),
        ("is_published", "BOOLEAN NOT NULL DEFAULT 1"),
    ],
    "trips": [
        ("unavailable_seats", "VARCHAR(120)"),
        ("passenger_count", "INTEGER"),
        ("delay_reason", "VARCHAR(60)"),
        ("cancellation_reason", "VARCHAR(255)"),
    ],
    "trip_events": [
        ("passenger_count", "INTEGER"),
        ("delay_reason", "VARCHAR(60)"),
    ],
    "bookings": [
        ("idempotency_key", "VARCHAR(64)"),
        ("contact_phone", "VARCHAR(30)"),
        ("contact_email", "VARCHAR(255)"),
        ("payment_status", "VARCHAR(30) NOT NULL DEFAULT 'demo_paid'"),
        ("cancellation_reason", "VARCHAR(255)"),
        ("cancelled_by_user_id", "INTEGER"),
        ("boarded_at", "DATETIME"),
        ("boarded_by_user_id", "INTEGER"),
        ("travel_distance_km", "FLOAT"),
        ("boarding_time", "DATETIME"),
        ("expected_arrival_time", "DATETIME"),
        ("payment_method", "VARCHAR(40)"),
        ("payment_reference", "VARCHAR(64)"),
    ],
}


def _ensure_sqlite_columns() -> None:
    if not settings.DATABASE_URL.startswith("sqlite"):
        return
    with engine.begin() as conn:
        for table_name, columns in SQLITE_COLUMN_PATCHES.items():
            existing = {
                row[1]
                for row in conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
            }
            if not existing:
                continue
            for col_name, col_def in columns:
                if col_name not in existing:
                    conn.execute(
                        text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}")
                    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_columns()
    if settings.AUTO_SEED_DEMO_DATA:
        db = SessionLocal()
        try:
            seed_database(db)
        finally:
            db.close()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.APP_NAME,
        description=(
            "Training/Demo City Bus Management System using fictional routes and records. "
            "Does not connect to real GPS devices, payment gateways, or live transit operations."
        ),
        version="1.2.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.BACKEND_CORS_ORIGINS,
        allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)
    app.include_router(api_router, prefix=settings.API_V1_PREFIX)
    app.include_router(api_router, prefix="/api", include_in_schema=False)

    @app.get("/", tags=["Health"])
    def root() -> dict[str, str]:
        return {
            "app": settings.APP_NAME,
            "status": "ok",
            "mode": "demo",
            "docs": "/docs",
            "health": "/health",
        }

    @app.get("/health", tags=["Health"])
    def health_check() -> dict[str, str]:
        return {"status": "ok", "app": settings.APP_NAME, "mode": "demo"}

    return app


app = create_app()
