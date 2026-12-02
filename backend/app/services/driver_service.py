from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictException, NotFoundException
from app.models.driver import Driver
from app.models.schedule import Schedule
from app.models.trip import Trip
from app.models.user import User
from app.schemas.driver import DriverCreate, DriverUpdate
from app.services.audit_service import record_audit


def list_drivers(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    status: str | None = None,
) -> tuple[list[Driver], int]:
    stmt = select(Driver)
    count_stmt = select(func.count(Driver.id))

    if search:
        term = f"%{search.strip()}%"
        cond = or_(
            Driver.employee_code.ilike(term),
            Driver.full_name.ilike(term),
            Driver.phone.ilike(term),
            Driver.license_number.ilike(term),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if status:
        stmt = stmt.where(Driver.status == status)
        count_stmt = count_stmt.where(Driver.status == status)

    total = db.scalar(count_stmt) or 0
    items = list(
        db.scalars(
            stmt.order_by(Driver.employee_code.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    return items, total


def get_driver(db: Session, driver_id: int) -> Driver:
    driver = db.get(Driver, driver_id)
    if not driver:
        raise NotFoundException("Driver not found")
    return driver


def create_driver(db: Session, payload: DriverCreate, *, actor: User | None = None) -> Driver:
    if db.scalar(select(Driver).where(Driver.employee_code == payload.employee_code.strip())):
        raise ConflictException("A driver with this employee code already exists")
    if db.scalar(select(Driver).where(Driver.license_number == payload.license_number.strip())):
        raise ConflictException("A driver with this license number already exists")
    if payload.user_id is not None and db.scalar(select(Driver).where(Driver.user_id == payload.user_id)):
        raise ConflictException("This user account is already linked to a driver profile")

    driver = Driver(
        user_id=payload.user_id,
        employee_code=payload.employee_code.strip(),
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip(),
        license_number=payload.license_number.strip(),
        license_expiry=payload.license_expiry,
        status=payload.status,
    )
    db.add(driver)
    db.flush()

    record_audit(
        db,
        action="create",
        entity_type="driver",
        entity_id=driver.id,
        details=f"Added driver {driver.full_name} ({driver.employee_code})",
        actor=actor,
    )
    db.commit()
    db.refresh(driver)
    return driver


def update_driver(
    db: Session,
    driver_id: int,
    payload: DriverUpdate,
    *,
    actor: User | None = None,
) -> Driver:
    driver = get_driver(db, driver_id)

    if payload.employee_code and payload.employee_code.strip() != driver.employee_code:
        if db.scalar(select(Driver).where(Driver.employee_code == payload.employee_code.strip())):
            raise ConflictException("A driver with this employee code already exists")
        driver.employee_code = payload.employee_code.strip()

    if payload.license_number and payload.license_number.strip() != driver.license_number:
        if db.scalar(select(Driver).where(Driver.license_number == payload.license_number.strip())):
            raise ConflictException("A driver with this license number already exists")
        driver.license_number = payload.license_number.strip()

    for field in ("full_name", "phone", "license_expiry", "status", "user_id"):
        val = getattr(payload, field)
        if val is not None:
            setattr(driver, field, val.strip() if isinstance(val, str) else val)

    record_audit(
        db,
        action="update",
        entity_type="driver",
        entity_id=driver.id,
        details=f"Updated driver {driver.full_name}",
        actor=actor,
    )
    db.commit()
    db.refresh(driver)
    return driver


def delete_driver(db: Session, driver_id: int, *, actor: User | None = None) -> None:
    driver = get_driver(db, driver_id)
    in_use_schedule = db.scalar(select(Schedule.id).where(Schedule.driver_id == driver_id).limit(1))
    in_use_trip = db.scalar(select(Trip.id).where(Trip.driver_id == driver_id).limit(1))
    if in_use_schedule or in_use_trip:
        raise ConflictException(
            "Cannot delete a driver assigned to schedules or trips; set status to on_leave or inactive instead"
        )

    record_audit(
        db,
        action="delete",
        entity_type="driver",
        entity_id=driver.id,
        details=f"Deleted driver {driver.full_name}",
        actor=actor,
    )
    try:
        db.delete(driver)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictException(
            "Cannot delete a driver referenced by schedules or trips; set status to on_leave or inactive instead"
        ) from exc
