from datetime import datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.exceptions import (
    AppException,
    ConflictException,
    ForbiddenException,
    NotFoundException,
)
from app.core.permissions import RoleName, has_permission
from app.models.booking import Booking
from app.models.bus import Bus
from app.models.engagement import IncidentReport, Notification, PassengerFeedback
from app.models.trip import Trip
from app.models.user import User
from app.schemas.engagement import (
    FeedbackCreate,
    FeedbackRead,
    IncidentCreate,
    IncidentRead,
    IncidentUpdate,
    NotificationRead,
)
from app.services.audit_service import record_audit
from app.services.trip_service import resolve_driver_for_user


def create_notification(
    db: Session,
    *,
    title: str,
    message: str,
    category: str = "system",
    severity: str = "info",
    user_id: int | None = None,
    target_role: str | None = None,
    related_trip_id: int | None = None,
) -> Notification:
    note = Notification(
        user_id=user_id,
        target_role=target_role,
        title=title,
        message=message,
        category=category,
        severity=severity,
        related_trip_id=related_trip_id,
        is_read=False,
    )
    db.add(note)
    return note


def notify_trip_passengers(
    db: Session,
    *,
    trip: Trip,
    title: str,
    message: str,
    category: str,
    severity: str = "warning",
) -> int:
    user_ids = set(
        db.scalars(
            select(Booking.user_id).where(
                Booking.trip_id == trip.id,
                Booking.status != "cancelled",
            )
        )
    )
    for uid in user_ids:
        create_notification(
            db,
            user_id=uid,
            title=title,
            message=message,
            category=category,
            severity=severity,
            related_trip_id=trip.id,
        )
    return len(user_ids)


def list_notifications_for_user(
    db: Session,
    *,
    actor: User,
    unread_only: bool = False,
    limit: int = 30,
) -> tuple[list[NotificationRead], int]:
    role_name = actor.role.name
    scope_cond = or_(
        Notification.user_id == actor.id,
        (Notification.user_id.is_(None)) & (Notification.target_role == role_name),
    )
    stmt = select(Notification).where(scope_cond)
    unread_stmt = select(func.count(Notification.id)).where(
        scope_cond, Notification.is_read.is_(False)
    )
    if unread_only:
        stmt = stmt.where(Notification.is_read.is_(False))

    unread_count = db.scalar(unread_stmt) or 0
    rows = list(
        db.scalars(stmt.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit))
    )
    return [NotificationRead.model_validate(r) for r in rows], unread_count


def mark_notification_read(db: Session, notification_id: int, *, actor: User) -> NotificationRead:
    note = db.get(Notification, notification_id)
    if not note:
        raise NotFoundException("Notification not found")
    role_name = actor.role.name
    allowed = note.user_id == actor.id or (note.user_id is None and note.target_role == role_name)
    if not allowed and role_name != RoleName.ADMIN.value:
        raise ForbiddenException("You can only mark your own notifications as read")
    if not note.is_read:
        note.is_read = True
        note.read_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(note)
    return NotificationRead.model_validate(note)


def mark_all_notifications_read(db: Session, *, actor: User) -> int:
    now = datetime.now(timezone.utc)
    role_name = actor.role.name
    rows = list(
        db.scalars(
            select(Notification).where(
                or_(
                    Notification.user_id == actor.id,
                    (Notification.user_id.is_(None)) & (Notification.target_role == role_name),
                ),
                Notification.is_read.is_(False),
            )
        )
    )
    for row in rows:
        row.is_read = True
        row.read_at = now
    db.commit()
    return len(rows)


def _to_incident_read(item: IncidentReport) -> IncidentRead:
    return IncidentRead(
        id=item.id,
        trip_id=item.trip_id,
        trip_code=item.trip.trip_code if item.trip else None,
        bus_id=item.bus_id,
        bus_number=item.bus.bus_number if item.bus else None,
        reported_by_user_id=item.reported_by_user_id,
        reported_by_name=item.reported_by.full_name if item.reported_by else "User",
        incident_type=item.incident_type,
        severity=item.severity,
        description=item.description,
        location_note=item.location_note,
        status=item.status,
        resolution_notes=item.resolution_notes,
        resolved_by_name=item.resolved_by.full_name if item.resolved_by else None,
        resolved_at=item.resolved_at,
        created_at=item.created_at,
    )


def list_incidents(
    db: Session,
    *,
    actor: User,
    page: int = 1,
    page_size: int = 10,
    status: str | None = None,
    severity: str | None = None,
) -> tuple[list[IncidentRead], int]:
    stmt = select(IncidentReport).options(
        joinedload(IncidentReport.trip),
        joinedload(IncidentReport.bus),
        joinedload(IncidentReport.reported_by),
        joinedload(IncidentReport.resolved_by),
    )
    count_stmt = select(func.count(IncidentReport.id))

    if actor.role.name == RoleName.DRIVER.value:
        stmt = stmt.where(IncidentReport.reported_by_user_id == actor.id)
        count_stmt = count_stmt.where(IncidentReport.reported_by_user_id == actor.id)

    if status:
        stmt = stmt.where(IncidentReport.status == status)
        count_stmt = count_stmt.where(IncidentReport.status == status)
    if severity:
        stmt = stmt.where(IncidentReport.severity == severity)
        count_stmt = count_stmt.where(IncidentReport.severity == severity)

    total = db.scalar(count_stmt) or 0
    rows = list(
        db.scalars(
            stmt.order_by(IncidentReport.created_at.desc(), IncidentReport.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).unique()
    )
    return [_to_incident_read(r) for r in rows], total


def create_incident(db: Session, payload: IncidentCreate, *, actor: User) -> IncidentRead:
    trip: Trip | None = None
    if payload.trip_id is not None:
        trip = db.get(Trip, payload.trip_id)
        if not trip:
            raise NotFoundException("Trip not found")
        if actor.role.name == RoleName.DRIVER.value:
            driver = resolve_driver_for_user(db, actor)
            if not driver or trip.driver_id != driver.id:
                raise ForbiddenException("Drivers can only report incidents for trips assigned to them")

    bus_id = payload.bus_id if payload.bus_id is not None else (trip.bus_id if trip else None)
    if bus_id is not None and not db.get(Bus, bus_id):
        raise NotFoundException("Bus not found")

    item = IncidentReport(
        trip_id=payload.trip_id,
        bus_id=bus_id,
        reported_by_user_id=actor.id,
        incident_type=payload.incident_type,
        severity=payload.severity,
        description=payload.description.strip(),
        location_note=payload.location_note.strip() if payload.location_note else None,
        status="open",
    )
    db.add(item)
    db.flush()

    for target_role in (RoleName.ADMIN.value, RoleName.TRANSPORT_MANAGER.value, RoleName.DISPATCHER.value):
        create_notification(
            db,
            target_role=target_role,
            title=f"{payload.severity.upper()} Incident: {payload.incident_type.replace('_', ' ').title()}",
            message=f"{actor.full_name} reported: {item.description[:140]}",
            category="incident",
            severity="critical" if payload.severity in {"high", "critical"} else "warning",
            related_trip_id=payload.trip_id,
        )

    record_audit(
        db,
        action="create",
        entity_type="incident_report",
        entity_id=item.id,
        details=f"Incident ({payload.severity} / {payload.incident_type}) reported",
        actor=actor,
    )
    db.commit()
    loaded = db.scalar(
        select(IncidentReport)
        .options(
            joinedload(IncidentReport.trip),
            joinedload(IncidentReport.bus),
            joinedload(IncidentReport.reported_by),
            joinedload(IncidentReport.resolved_by),
        )
        .where(IncidentReport.id == item.id)
    )
    return _to_incident_read(loaded)


def update_incident(
    db: Session,
    incident_id: int,
    payload: IncidentUpdate,
    *,
    actor: User,
) -> IncidentRead:
    if actor.role.name not in {
        RoleName.ADMIN.value,
        RoleName.TRANSPORT_MANAGER.value,
        RoleName.DISPATCHER.value,
    }:
        raise ForbiddenException("Only operations staff can update or resolve incidents")

    item = db.scalar(
        select(IncidentReport)
        .options(
            joinedload(IncidentReport.trip),
            joinedload(IncidentReport.bus),
            joinedload(IncidentReport.reported_by),
            joinedload(IncidentReport.resolved_by),
        )
        .where(IncidentReport.id == incident_id)
    )
    if not item:
        raise NotFoundException("Incident report not found")

    if payload.severity is not None:
        item.severity = payload.severity
    if payload.resolution_notes is not None:
        item.resolution_notes = payload.resolution_notes.strip() or None
    if payload.status is not None:
        item.status = payload.status
        if payload.status == "resolved":
            item.resolved_at = datetime.now(timezone.utc)
            item.resolved_by_user_id = actor.id
            create_notification(
                db,
                user_id=item.reported_by_user_id,
                title=f"Incident #{item.id} Resolved",
                message=item.resolution_notes or "Your incident report has been marked resolved.",
                category="incident",
                severity="info",
                related_trip_id=item.trip_id,
            )

    record_audit(
        db,
        action="update",
        entity_type="incident_report",
        entity_id=item.id,
        details=f"Incident #{item.id} updated -> {item.status}",
        actor=actor,
    )
    db.commit()
    db.refresh(item)
    return _to_incident_read(item)


def _to_feedback_read(item: PassengerFeedback) -> FeedbackRead:
    return FeedbackRead(
        id=item.id,
        user_id=item.user_id,
        passenger_name=item.user.full_name if item.user else "Passenger",
        trip_id=item.trip_id,
        trip_code=item.trip.trip_code if item.trip else None,
        booking_id=item.booking_id,
        booking_reference=item.booking.booking_reference if item.booking else None,
        rating=item.rating,
        category=item.category,
        comment=item.comment,
        staff_response=item.staff_response,
        responded_by_name=item.responded_by.full_name if item.responded_by else None,
        status=item.status,
        created_at=item.created_at,
    )


def list_feedback(
    db: Session,
    *,
    actor: User,
    page: int = 1,
    page_size: int = 10,
    category: str | None = None,
    status: str | None = None,
) -> tuple[list[FeedbackRead], int]:
    stmt = select(PassengerFeedback).options(
        joinedload(PassengerFeedback.user),
        joinedload(PassengerFeedback.trip),
        joinedload(PassengerFeedback.booking),
        joinedload(PassengerFeedback.responded_by),
    )
    count_stmt = select(func.count(PassengerFeedback.id))

    if not has_permission(actor.role.name, "feedback:read_all"):
        stmt = stmt.where(PassengerFeedback.user_id == actor.id)
        count_stmt = count_stmt.where(PassengerFeedback.user_id == actor.id)

    if category:
        stmt = stmt.where(PassengerFeedback.category == category)
        count_stmt = count_stmt.where(PassengerFeedback.category == category)
    if status:
        stmt = stmt.where(PassengerFeedback.status == status)
        count_stmt = count_stmt.where(PassengerFeedback.status == status)

    total = db.scalar(count_stmt) or 0
    rows = list(
        db.scalars(
            stmt.order_by(PassengerFeedback.created_at.desc(), PassengerFeedback.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).unique()
    )
    return [_to_feedback_read(r) for r in rows], total


def create_feedback(db: Session, payload: FeedbackCreate, *, actor: User) -> FeedbackRead:
    trip_id = payload.trip_id
    if payload.booking_id is not None:
        bk = db.get(Booking, payload.booking_id)
        if not bk:
            raise NotFoundException("Booking not found")
        if actor.role.name == RoleName.PASSENGER.value and bk.user_id != actor.id:
            raise ForbiddenException("You can only submit feedback for your own bookings")
        trip_id = trip_id or bk.trip_id

    if trip_id is not None and not db.get(Trip, trip_id):
        raise NotFoundException("Trip not found")

    if payload.booking_id is not None:
        dup = db.scalar(
            select(PassengerFeedback).where(
                PassengerFeedback.booking_id == payload.booking_id,
                PassengerFeedback.user_id == actor.id,
            )
        )
        if dup:
            raise ConflictException("Feedback has already been submitted for this booking")

    item = PassengerFeedback(
        user_id=actor.id,
        trip_id=trip_id,
        booking_id=payload.booking_id,
        rating=payload.rating,
        category=payload.category,
        comment=payload.comment.strip(),
        status="open",
    )
    db.add(item)
    db.flush()

    record_audit(
        db,
        action="create",
        entity_type="passenger_feedback",
        entity_id=item.id,
        details=f"Feedback submitted ({payload.rating}/5 stars, {payload.category})",
        actor=actor,
    )
    db.commit()
    loaded = db.scalar(
        select(PassengerFeedback)
        .options(
            joinedload(PassengerFeedback.user),
            joinedload(PassengerFeedback.trip),
            joinedload(PassengerFeedback.booking),
            joinedload(PassengerFeedback.responded_by),
        )
        .where(PassengerFeedback.id == item.id)
    )
    return _to_feedback_read(loaded)


def respond_to_feedback(
    db: Session,
    feedback_id: int,
    staff_response: str,
    *,
    actor: User,
) -> FeedbackRead:
    if actor.role.name not in {RoleName.ADMIN.value, RoleName.TRANSPORT_MANAGER.value}:
        raise ForbiddenException("Only Admin or Transport Manager can respond to passenger feedback")

    item = db.scalar(
        select(PassengerFeedback)
        .options(
            joinedload(PassengerFeedback.user),
            joinedload(PassengerFeedback.trip),
            joinedload(PassengerFeedback.booking),
            joinedload(PassengerFeedback.responded_by),
        )
        .where(PassengerFeedback.id == feedback_id)
    )
    if not item:
        raise NotFoundException("Feedback item not found")

    clean_resp = staff_response.strip()
    if len(clean_resp) < 3:
        raise AppException("Response must be at least 3 characters", status_code=400, code="bad_request")

    item.staff_response = clean_resp
    item.responded_by_user_id = actor.id
    item.status = "reviewed"

    create_notification(
        db,
        user_id=item.user_id,
        title="Response to Your Feedback",
        message=clean_resp[:180],
        category="system",
        severity="info",
        related_trip_id=item.trip_id,
    )
    record_audit(
        db,
        action="respond",
        entity_type="passenger_feedback",
        entity_id=item.id,
        details=f"Staff response recorded for feedback #{item.id}",
        actor=actor,
    )
    db.commit()
    db.refresh(item)
    return _to_feedback_read(item)
