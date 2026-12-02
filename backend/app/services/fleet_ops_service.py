from datetime import date, datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.exceptions import ConflictException, ForbiddenException, NotFoundException
from app.core.permissions import RoleName
from app.models.bus import Bus
from app.models.driver import Driver
from app.models.fleet_ops import DriverAttendance, FuelLog, MaintenanceRecord
from app.models.trip import Trip
from app.models.user import User
from app.schemas.fleet_ops import (
    AttendanceCreate,
    AttendanceRead,
    AttendanceUpdate,
    FleetOpsSummaryRead,
    FuelLogCreate,
    FuelLogRead,
    FuelLogUpdate,
    MaintenanceCreate,
    MaintenanceRead,
    MaintenanceUpdate,
)
from app.services.audit_service import record_audit
from app.services.trip_service import resolve_driver_for_user
from app.utils.geo import local_today


def _to_maintenance_read(row: MaintenanceRecord) -> MaintenanceRead:
    return MaintenanceRead(
        id=row.id,
        bus_id=row.bus_id,
        bus_number=row.bus.bus_number if row.bus else f"Bus #{row.bus_id}",
        model=row.bus.model if row.bus else "",
        maintenance_type=row.maintenance_type,
        description=row.description,
        service_date=row.service_date,
        next_due_date=row.next_due_date,
        odometer_km=row.odometer_km,
        cost=float(row.cost),
        vendor=row.vendor,
        status=row.status,
        recorded_by_name=row.recorded_by.full_name if row.recorded_by else None,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _to_fuel_read(row: FuelLog) -> FuelLogRead:
    units = float(row.liters_or_kwh or 0)
    cost = float(row.total_cost or 0)
    cpu = round(cost / units, 2) if units > 0 else 0.0
    return FuelLogRead(
        id=row.id,
        bus_id=row.bus_id,
        bus_number=row.bus.bus_number if row.bus else f"Bus #{row.bus_id}",
        trip_id=row.trip_id,
        trip_code=row.trip.trip_code if row.trip else None,
        fill_date=row.fill_date,
        liters_or_kwh=units,
        unit_type=row.unit_type,
        total_cost=cost,
        cost_per_unit=cpu,
        odometer_km=row.odometer_km,
        station_name=row.station_name,
        notes=row.notes,
        recorded_by_name=row.recorded_by.full_name if row.recorded_by else None,
        created_at=row.created_at,
    )


def _to_attendance_read(row: DriverAttendance) -> AttendanceRead:
    return AttendanceRead(
        id=row.id,
        driver_id=row.driver_id,
        employee_code=row.driver.employee_code if row.driver else "",
        driver_name=row.driver.full_name if row.driver else f"Driver #{row.driver_id}",
        duty_date=row.duty_date,
        shift_name=row.shift_name,
        status=row.status,
        check_in_time=row.check_in_time,
        check_out_time=row.check_out_time,
        notes=row.notes,
        created_at=row.created_at,
    )


def get_fleet_ops_summary(db: Session) -> FleetOpsSummaryRead:
    maint_rows = list(db.scalars(select(MaintenanceRecord)))
    fuel_rows = list(db.scalars(select(FuelLog)))
    return FleetOpsSummaryRead(
        scheduled_maintenance=sum(1 for m in maint_rows if m.status == "scheduled"),
        in_progress_maintenance=sum(1 for m in maint_rows if m.status == "in_progress"),
        completed_maintenance=sum(1 for m in maint_rows if m.status == "completed"),
        total_maintenance_cost=round(sum(float(m.cost) for m in maint_rows), 2),
        total_fuel_cost=round(sum(float(f.total_cost) for f in fuel_rows), 2),
        total_fuel_units=round(sum(float(f.liters_or_kwh) for f in fuel_rows), 2),
        fuel_log_count=len(fuel_rows),
    )


def list_maintenance_records(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 10,
    bus_id: int | None = None,
    status: str | None = None,
    search: str | None = None,
) -> tuple[list[MaintenanceRead], int]:
    stmt = (
        select(MaintenanceRecord)
        .join(Bus, MaintenanceRecord.bus_id == Bus.id)
        .options(joinedload(MaintenanceRecord.bus), joinedload(MaintenanceRecord.recorded_by))
    )
    count_stmt = select(func.count(MaintenanceRecord.id)).join(Bus, MaintenanceRecord.bus_id == Bus.id)
    if bus_id is not None:
        stmt = stmt.where(MaintenanceRecord.bus_id == bus_id)
        count_stmt = count_stmt.where(MaintenanceRecord.bus_id == bus_id)
    if status:
        stmt = stmt.where(MaintenanceRecord.status == status)
        count_stmt = count_stmt.where(MaintenanceRecord.status == status)
    if search:
        term = f"%{search.strip()}%"
        cond = Bus.bus_number.ilike(term) | MaintenanceRecord.description.ilike(term)
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    total = db.scalar(count_stmt) or 0
    rows = list(
        db.scalars(
            stmt.order_by(MaintenanceRecord.service_date.desc(), MaintenanceRecord.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).unique()
    )
    return [_to_maintenance_read(r) for r in rows], total


def _sync_bus_after_maintenance(bus: Bus, record: MaintenanceRecord) -> None:
    if record.odometer_km and record.odometer_km > bus.mileage_km:
        bus.mileage_km = record.odometer_km
    if record.status == "completed":
        if bus.last_service_date is None or record.service_date > bus.last_service_date:
            bus.last_service_date = record.service_date
        if bus.status == "maintenance":
            bus.status = "available"
    elif record.status == "in_progress":
        bus.status = "maintenance"


def create_maintenance_record(
    db: Session,
    payload: MaintenanceCreate,
    *,
    actor: User,
) -> MaintenanceRead:
    bus = db.get(Bus, payload.bus_id)
    if not bus:
        raise NotFoundException("Bus not found")

    record = MaintenanceRecord(
        bus_id=payload.bus_id,
        maintenance_type=payload.maintenance_type,
        description=payload.description.strip(),
        service_date=payload.service_date,
        next_due_date=payload.next_due_date,
        odometer_km=payload.odometer_km,
        cost=payload.cost,
        vendor=payload.vendor.strip() if payload.vendor else None,
        status=payload.status,
        recorded_by_user_id=actor.id,
    )
    db.add(record)
    _sync_bus_after_maintenance(bus, record)
    db.flush()

    record_audit(
        db,
        action="create",
        entity_type="maintenance_record",
        entity_id=record.id,
        details=f"Logged {payload.maintenance_type} for {bus.bus_number} ({payload.status})",
        actor=actor,
    )
    db.commit()
    loaded = db.scalar(
        select(MaintenanceRecord)
        .options(joinedload(MaintenanceRecord.bus), joinedload(MaintenanceRecord.recorded_by))
        .where(MaintenanceRecord.id == record.id)
    )
    return _to_maintenance_read(loaded)


def update_maintenance_record(
    db: Session,
    record_id: int,
    payload: MaintenanceUpdate,
    *,
    actor: User,
) -> MaintenanceRead:
    record = db.scalar(
        select(MaintenanceRecord)
        .options(joinedload(MaintenanceRecord.bus), joinedload(MaintenanceRecord.recorded_by))
        .where(MaintenanceRecord.id == record_id)
    )
    if not record:
        raise NotFoundException("Maintenance record not found")

    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(record, field, val)
    _sync_bus_after_maintenance(record.bus, record)

    record_audit(
        db,
        action="update",
        entity_type="maintenance_record",
        entity_id=record.id,
        details=f"Updated maintenance #{record.id} for {record.bus.bus_number} -> {record.status}",
        actor=actor,
    )
    db.commit()
    db.refresh(record)
    return _to_maintenance_read(record)


def delete_maintenance_record(db: Session, record_id: int, *, actor: User) -> None:
    record = db.get(MaintenanceRecord, record_id)
    if not record:
        raise NotFoundException("Maintenance record not found")
    record_audit(
        db,
        action="delete",
        entity_type="maintenance_record",
        entity_id=record.id,
        details=f"Deleted maintenance record #{record.id}",
        actor=actor,
    )
    db.delete(record)
    db.commit()


def list_fuel_logs(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 10,
    bus_id: int | None = None,
    unit_type: str | None = None,
    search: str | None = None,
) -> tuple[list[FuelLogRead], int]:
    stmt = (
        select(FuelLog)
        .join(Bus, FuelLog.bus_id == Bus.id)
        .options(
            joinedload(FuelLog.bus),
            joinedload(FuelLog.trip),
            joinedload(FuelLog.recorded_by),
        )
    )
    count_stmt = select(func.count(FuelLog.id)).join(Bus, FuelLog.bus_id == Bus.id)
    if bus_id is not None:
        stmt = stmt.where(FuelLog.bus_id == bus_id)
        count_stmt = count_stmt.where(FuelLog.bus_id == bus_id)
    if unit_type:
        stmt = stmt.where(FuelLog.unit_type == unit_type)
        count_stmt = count_stmt.where(FuelLog.unit_type == unit_type)
    if search:
        term = f"%{search.strip()}%"
        cond = Bus.bus_number.ilike(term) | FuelLog.station_name.ilike(term)
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    total = db.scalar(count_stmt) or 0
    rows = list(
        db.scalars(
            stmt.order_by(FuelLog.fill_date.desc(), FuelLog.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).unique()
    )
    return [_to_fuel_read(r) for r in rows], total


def create_fuel_log(db: Session, payload: FuelLogCreate, *, actor: User) -> FuelLogRead:
    bus = db.get(Bus, payload.bus_id)
    if not bus:
        raise NotFoundException("Bus not found")
    if payload.trip_id is not None and not db.get(Trip, payload.trip_id):
        raise NotFoundException("Trip not found")

    log = FuelLog(
        bus_id=payload.bus_id,
        trip_id=payload.trip_id,
        fill_date=payload.fill_date,
        liters_or_kwh=payload.liters_or_kwh,
        unit_type=payload.unit_type,
        total_cost=payload.total_cost,
        odometer_km=payload.odometer_km,
        station_name=payload.station_name.strip() if payload.station_name else None,
        notes=payload.notes.strip() if payload.notes else None,
        recorded_by_user_id=actor.id,
    )
    db.add(log)
    if payload.odometer_km > bus.mileage_km:
        bus.mileage_km = payload.odometer_km
    db.flush()

    record_audit(
        db,
        action="create",
        entity_type="fuel_log",
        entity_id=log.id,
        details=f"Fuel log for {bus.bus_number}: {payload.liters_or_kwh} {payload.unit_type}",
        actor=actor,
    )
    db.commit()
    loaded = db.scalar(
        select(FuelLog)
        .options(joinedload(FuelLog.bus), joinedload(FuelLog.trip), joinedload(FuelLog.recorded_by))
        .where(FuelLog.id == log.id)
    )
    return _to_fuel_read(loaded)


def update_fuel_log(
    db: Session,
    log_id: int,
    payload: FuelLogUpdate,
    *,
    actor: User,
) -> FuelLogRead:
    log = db.scalar(
        select(FuelLog)
        .options(joinedload(FuelLog.bus), joinedload(FuelLog.trip), joinedload(FuelLog.recorded_by))
        .where(FuelLog.id == log_id)
    )
    if not log:
        raise NotFoundException("Fuel log not found")
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(log, field, val)
    if log.odometer_km > log.bus.mileage_km:
        log.bus.mileage_km = log.odometer_km
    record_audit(
        db,
        action="update",
        entity_type="fuel_log",
        entity_id=log.id,
        details=f"Updated fuel log #{log.id} for {log.bus.bus_number}",
        actor=actor,
    )
    db.commit()
    db.refresh(log)
    return _to_fuel_read(log)


def delete_fuel_log(db: Session, log_id: int, *, actor: User) -> None:
    log = db.get(FuelLog, log_id)
    if not log:
        raise NotFoundException("Fuel log not found")
    record_audit(
        db,
        action="delete",
        entity_type="fuel_log",
        entity_id=log.id,
        details=f"Deleted fuel log #{log.id}",
        actor=actor,
    )
    db.delete(log)
    db.commit()


def list_driver_attendance(
    db: Session,
    *,
    actor: User,
    page: int = 1,
    page_size: int = 10,
    driver_id: int | None = None,
    duty_date: date | None = None,
    status: str | None = None,
) -> tuple[list[AttendanceRead], int]:
    stmt = select(DriverAttendance).options(joinedload(DriverAttendance.driver))
    count_stmt = select(func.count(DriverAttendance.id))

    effective_driver_id = driver_id
    if actor.role.name == RoleName.DRIVER.value:
        drv = resolve_driver_for_user(db, actor)
        if not drv:
            return [], 0
        effective_driver_id = drv.id

    if effective_driver_id is not None:
        stmt = stmt.where(DriverAttendance.driver_id == effective_driver_id)
        count_stmt = count_stmt.where(DriverAttendance.driver_id == effective_driver_id)
    if duty_date is not None:
        stmt = stmt.where(DriverAttendance.duty_date == duty_date)
        count_stmt = count_stmt.where(DriverAttendance.duty_date == duty_date)
    if status:
        stmt = stmt.where(DriverAttendance.status == status)
        count_stmt = count_stmt.where(DriverAttendance.status == status)

    total = db.scalar(count_stmt) or 0
    rows = list(
        db.scalars(
            stmt.order_by(DriverAttendance.duty_date.desc(), DriverAttendance.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).unique()
    )
    return [_to_attendance_read(r) for r in rows], total


def create_attendance_record(
    db: Session,
    payload: AttendanceCreate,
    *,
    actor: User,
) -> AttendanceRead:
    drv = db.get(Driver, payload.driver_id)
    if not drv:
        raise NotFoundException("Driver not found")

    dup = db.scalar(
        select(DriverAttendance).where(
            DriverAttendance.driver_id == payload.driver_id,
            DriverAttendance.duty_date == payload.duty_date,
            DriverAttendance.shift_name == payload.shift_name,
        )
    )
    if dup:
        raise ConflictException(
            f"Attendance for {drv.full_name} on {payload.duty_date} ({payload.shift_name} shift) already exists"
        )

    now = datetime.now(timezone.utc)
    rec = DriverAttendance(
        driver_id=payload.driver_id,
        duty_date=payload.duty_date,
        shift_name=payload.shift_name,
        status=payload.status,
        check_in_time=now if payload.status in {"checked_in", "completed"} else None,
        check_out_time=now if payload.status == "completed" else None,
        notes=payload.notes,
        recorded_by_user_id=actor.id,
    )
    db.add(rec)
    db.flush()
    record_audit(
        db,
        action="create",
        entity_type="driver_attendance",
        entity_id=rec.id,
        details=f"Scheduled/logged attendance for {drv.full_name} ({payload.duty_date}, {payload.shift_name})",
        actor=actor,
    )
    db.commit()
    loaded = db.scalar(
        select(DriverAttendance)
        .options(joinedload(DriverAttendance.driver))
        .where(DriverAttendance.id == rec.id)
    )
    return _to_attendance_read(loaded)


def update_attendance_record(
    db: Session,
    attendance_id: int,
    payload: AttendanceUpdate,
    *,
    actor: User,
) -> AttendanceRead:
    rec = db.scalar(
        select(DriverAttendance)
        .options(joinedload(DriverAttendance.driver))
        .where(DriverAttendance.id == attendance_id)
    )
    if not rec:
        raise NotFoundException("Attendance record not found")

    now = datetime.now(timezone.utc)
    if payload.shift_name is not None:
        rec.shift_name = payload.shift_name
    if payload.notes is not None:
        rec.notes = payload.notes
    if payload.status is not None:
        rec.status = payload.status
        if payload.status == "checked_in" and rec.check_in_time is None:
            rec.check_in_time = now
        elif payload.status == "completed":
            if rec.check_in_time is None:
                rec.check_in_time = now
            rec.check_out_time = now

    record_audit(
        db,
        action="update",
        entity_type="driver_attendance",
        entity_id=rec.id,
        details=f"Updated attendance #{rec.id} for {rec.driver.full_name} -> {rec.status}",
        actor=actor,
    )
    db.commit()
    db.refresh(rec)
    return _to_attendance_read(rec)


def driver_self_check_in(
    db: Session,
    *,
    shift_name: str,
    notes: str | None,
    actor: User,
) -> AttendanceRead:
    drv = resolve_driver_for_user(db, actor)
    if not drv:
        raise ForbiddenException("No driver profile linked to this account")
    today = local_today()
    now = datetime.now(timezone.utc)
    rec = db.scalar(
        select(DriverAttendance)
        .options(joinedload(DriverAttendance.driver))
        .where(
            DriverAttendance.driver_id == drv.id,
            DriverAttendance.duty_date == today,
            DriverAttendance.shift_name == shift_name,
        )
    )
    if rec:
        if rec.status == "completed":
            raise ConflictException(f"Shift '{shift_name}' for today is already completed")
        rec.status = "checked_in"
        if rec.check_in_time is None:
            rec.check_in_time = now
        if notes:
            rec.notes = notes
    else:
        rec = DriverAttendance(
            driver_id=drv.id,
            duty_date=today,
            shift_name=shift_name,
            status="checked_in",
            check_in_time=now,
            notes=notes or "Driver self check-in",
            recorded_by_user_id=actor.id,
        )
        db.add(rec)
        db.flush()

    if drv.status == "on_leave":
        drv.status = "available"

    record_audit(
        db,
        action="check_in",
        entity_type="driver_attendance",
        entity_id=rec.id,
        details=f"Driver {drv.full_name} checked in ({today}, {shift_name})",
        actor=actor,
    )
    db.commit()
    loaded = db.scalar(
        select(DriverAttendance)
        .options(joinedload(DriverAttendance.driver))
        .where(DriverAttendance.id == rec.id)
    )
    return _to_attendance_read(loaded)


def driver_self_check_out(
    db: Session,
    *,
    shift_name: str,
    notes: str | None,
    actor: User,
) -> AttendanceRead:
    drv = resolve_driver_for_user(db, actor)
    if not drv:
        raise ForbiddenException("No driver profile linked to this account")
    today = local_today()
    rec = db.scalar(
        select(DriverAttendance)
        .options(joinedload(DriverAttendance.driver))
        .where(
            DriverAttendance.driver_id == drv.id,
            DriverAttendance.duty_date == today,
            DriverAttendance.shift_name == shift_name,
        )
    )
    if not rec or rec.check_in_time is None:
        raise ConflictException(f"Check in to '{shift_name}' shift first before checking out")

    rec.status = "completed"
    rec.check_out_time = datetime.now(timezone.utc)
    if notes:
        rec.notes = notes

    record_audit(
        db,
        action="check_out",
        entity_type="driver_attendance",
        entity_id=rec.id,
        details=f"Driver {drv.full_name} checked out ({today}, {shift_name})",
        actor=actor,
    )
    db.commit()
    db.refresh(rec)
    return _to_attendance_read(rec)
