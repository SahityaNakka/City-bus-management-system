from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.core.security import get_password_hash
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.driver import Driver
from app.models.role import Role
from app.models.trip_event import TripEvent
from app.models.user import User
from app.schemas.user import UserCreate, UserRead, UserUpdate
from app.services.audit_service import record_audit


def to_user_read(user: User) -> UserRead:
    return UserRead(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        is_active=user.is_active,
        role_id=user.role_id,
        role_name=user.role.name,
        created_at=user.created_at,
        updated_at=user.updated_at,
    )


def list_roles(db: Session) -> list[Role]:
    return list(db.scalars(select(Role).order_by(Role.id.asc())))


def list_users(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    role_name: str | None = None,
    is_active: bool | None = None,
) -> tuple[list[UserRead], int]:
    stmt = select(User).options(joinedload(User.role))
    count_stmt = select(func.count(User.id))

    if role_name:
        stmt = stmt.join(Role).where(Role.name == role_name)
        count_stmt = count_stmt.join(Role).where(Role.name == role_name)

    if search:
        term = f"%{search.strip()}%"
        cond = or_(User.email.ilike(term), User.full_name.ilike(term), User.phone.ilike(term))
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if is_active is not None:
        stmt = stmt.where(User.is_active == is_active)
        count_stmt = count_stmt.where(User.is_active == is_active)

    total = db.scalar(count_stmt) or 0
    users = list(
        db.scalars(
            stmt.order_by(User.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    return [to_user_read(u) for u in users], total


def get_user(db: Session, user_id: int) -> User:
    user = db.scalar(select(User).options(joinedload(User.role)).where(User.id == user_id))
    if not user:
        raise NotFoundException("User not found")
    return user


def create_user(db: Session, payload: UserCreate, *, actor: User | None = None) -> UserRead:
    email = payload.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise ConflictException("A user with this email already exists")

    role = db.scalar(select(Role).where(Role.name == payload.role_name))
    if not role:
        raise ValidationException(f"Unknown role '{payload.role_name}'")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        phone=payload.phone,
        hashed_password=get_password_hash(payload.password),
        role_id=role.id,
        is_active=payload.is_active,
    )
    db.add(user)
    db.flush()
    db.refresh(user, ["role"])

    record_audit(
        db,
        action="create",
        entity_type="user",
        entity_id=user.id,
        details=f"Created user {user.email} with role {role.name}",
        actor=actor,
    )
    db.commit()
    db.refresh(user, ["role"])
    return to_user_read(user)


def update_user(
    db: Session,
    user_id: int,
    payload: UserUpdate,
    *,
    actor: User | None = None,
) -> UserRead:
    user = get_user(db, user_id)

    if payload.email is not None:
        normalized_email = payload.email.lower()
        if normalized_email != user.email:
            if db.scalar(select(User).where(User.email == normalized_email)):
                raise ConflictException("A user with this email already exists")
            user.email = normalized_email

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.phone is not None:
        user.phone = payload.phone
    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.password:
        user.hashed_password = get_password_hash(payload.password)
    if payload.role_name is not None:
        role = db.scalar(select(Role).where(Role.name == payload.role_name))
        if not role:
            raise ValidationException(f"Unknown role '{payload.role_name}'")
        user.role_id = role.id

    record_audit(
        db,
        action="update",
        entity_type="user",
        entity_id=user.id,
        details=f"Updated user {user.email}",
        actor=actor,
    )
    db.commit()
    db.refresh(user, ["role"])
    return to_user_read(user)


def delete_user(db: Session, user_id: int, *, actor: User | None = None) -> str:
    user = get_user(db, user_id)
    if actor and actor.id == user.id:
        raise ConflictException("You cannot delete your own active administrator account")

    has_driver = db.scalar(select(Driver.id).where(Driver.user_id == user_id).limit(1))
    has_booking = db.scalar(select(Booking.id).where(Booking.user_id == user_id).limit(1))
    has_event = db.scalar(select(TripEvent.id).where(TripEvent.recorded_by_user_id == user_id).limit(1))
    has_audit = db.scalar(select(AuditLog.id).where(AuditLog.actor_user_id == user_id).limit(1))

    if has_driver or has_booking or has_event or has_audit:
        user.is_active = False
        record_audit(
            db,
            action="deactivate",
            entity_type="user",
            entity_id=user.id,
            details=f"Deactivated user {user.email} (referenced by existing records)",
            actor=actor,
        )
        db.commit()
        return f"User {user.email} deactivated because existing records reference this account"

    record_audit(
        db,
        action="delete",
        entity_type="user",
        entity_id=user.id,
        details=f"Deleted user {user.email}",
        actor=actor,
    )
    try:
        db.delete(user)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictException(
            "Cannot hard-delete user referenced by existing records; deactivate it instead"
        ) from exc
    return f"User {user.email} deleted"
