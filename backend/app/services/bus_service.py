from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictException, NotFoundException
from app.models.bus import Bus
from app.models.schedule import Schedule
from app.models.trip import Trip
from app.models.user import User
from app.schemas.bus import BusCreate, BusUpdate
from app.services.audit_service import record_audit


def list_buses(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    status: str | None = None,
    is_active: bool | None = None,
) -> tuple[list[Bus], int]:
    stmt = select(Bus)
    count_stmt = select(func.count(Bus.id))

    if search:
        term = f"%{search.strip()}%"
        cond = or_(
            Bus.bus_number.ilike(term),
            Bus.plate_number.ilike(term),
            Bus.model.ilike(term),
            Bus.bus_type.ilike(term),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if status:
        stmt = stmt.where(Bus.status == status)
        count_stmt = count_stmt.where(Bus.status == status)

    if is_active is not None:
        stmt = stmt.where(Bus.is_active == is_active)
        count_stmt = count_stmt.where(Bus.is_active == is_active)

    total = db.scalar(count_stmt) or 0
    items = list(
        db.scalars(
            stmt.order_by(Bus.bus_number.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    return items, total


def get_bus(db: Session, bus_id: int) -> Bus:
    bus = db.get(Bus, bus_id)
    if not bus:
        raise NotFoundException("Bus not found")
    return bus


def create_bus(db: Session, payload: BusCreate, *, actor: User | None = None) -> Bus:
    if db.scalar(select(Bus).where(Bus.bus_number == payload.bus_number.strip())):
        raise ConflictException("A bus with this bus number already exists")
    if db.scalar(select(Bus).where(Bus.plate_number == payload.plate_number.strip())):
        raise ConflictException("A bus with this registration/plate number already exists")

    bus = Bus(
        bus_number=payload.bus_number.strip(),
        plate_number=payload.plate_number.strip(),
        model=payload.model.strip(),
        bus_type=payload.bus_type.strip(),
        capacity=payload.capacity,
        status=payload.status,
        is_active=payload.is_active if payload.status != "inactive" else False,
        mileage_km=payload.mileage_km,
        last_service_date=payload.last_service_date,
        notes=payload.notes,
    )
    db.add(bus)
    db.flush()

    record_audit(
        db,
        action="create",
        entity_type="bus",
        entity_id=bus.id,
        details=f"Added bus {bus.bus_number} ({bus.plate_number}, {bus.bus_type})",
        actor=actor,
    )
    db.commit()
    db.refresh(bus)
    return bus


def update_bus(
    db: Session,
    bus_id: int,
    payload: BusUpdate,
    *,
    actor: User | None = None,
) -> Bus:
    bus = get_bus(db, bus_id)

    if payload.bus_number and payload.bus_number.strip() != bus.bus_number:
        if db.scalar(select(Bus).where(Bus.bus_number == payload.bus_number.strip())):
            raise ConflictException("A bus with this bus number already exists")
        bus.bus_number = payload.bus_number.strip()

    if payload.plate_number and payload.plate_number.strip() != bus.plate_number:
        if db.scalar(select(Bus).where(Bus.plate_number == payload.plate_number.strip())):
            raise ConflictException("A bus with this registration/plate number already exists")
        bus.plate_number = payload.plate_number.strip()

    for field in (
        "model",
        "bus_type",
        "capacity",
        "status",
        "is_active",
        "mileage_km",
        "last_service_date",
        "notes",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(bus, field, val.strip() if isinstance(val, str) else val)

    if payload.status == "inactive":
        bus.is_active = False

    record_audit(
        db,
        action="update",
        entity_type="bus",
        entity_id=bus.id,
        details=f"Updated bus {bus.bus_number} (status={bus.status})",
        actor=actor,
    )
    db.commit()
    db.refresh(bus)
    return bus


def delete_bus(db: Session, bus_id: int, *, actor: User | None = None) -> None:
    bus = get_bus(db, bus_id)
    in_use_schedule = db.scalar(select(Schedule.id).where(Schedule.bus_id == bus_id).limit(1))
    in_use_trip = db.scalar(select(Trip.id).where(Trip.bus_id == bus_id).limit(1))
    if in_use_schedule or in_use_trip:
        raise ConflictException("Cannot delete a bus referenced by schedules or trips; mark it inactive instead")

    record_audit(
        db,
        action="delete",
        entity_type="bus",
        entity_id=bus.id,
        details=f"Deleted bus {bus.bus_number}",
        actor=actor,
    )
    try:
        db.delete(bus)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictException(
            "Cannot delete a bus referenced by schedules or trips; mark it inactive instead"
        ) from exc
