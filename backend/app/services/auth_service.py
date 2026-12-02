from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.exceptions import ConflictException, UnauthorizedException
from app.core.permissions import RoleName
from app.core.security import create_access_token, get_password_hash, verify_password
from app.models.role import Role
from app.models.user import User
from app.schemas.auth import AuthUserResponse, LoginRequest, RegisterRequest, TokenResponse
from app.services.audit_service import record_audit


def build_auth_user(user: User) -> AuthUserResponse:
    return AuthUserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        role=user.role.name,
        is_active=user.is_active,
    )


def build_token_response(user: User) -> TokenResponse:
    token = create_access_token(subject=user.id, role=user.role.name)
    return TokenResponse(access_token=token, user=build_auth_user(user))


def authenticate_user(db: Session, payload: LoginRequest, ip_address: str | None = None) -> TokenResponse:
    user = db.scalar(
        select(User).options(joinedload(User.role)).where(User.email == payload.email.lower())
    )
    if not user or not verify_password(payload.password, user.hashed_password):
        raise UnauthorizedException("Invalid email or password")
    if not user.is_active:
        raise UnauthorizedException("User account is inactive")

    record_audit(
        db,
        action="login",
        entity_type="auth",
        entity_id=user.id,
        details=f"User {user.email} signed in",
        actor=user,
        ip_address=ip_address,
    )
    db.commit()
    return build_token_response(user)


def register_passenger(
    db: Session,
    payload: RegisterRequest,
    ip_address: str | None = None,
) -> TokenResponse:
    email = payload.email.lower()
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        raise ConflictException("An account with this email already exists")

    passenger_role = db.scalar(select(Role).where(Role.name == RoleName.PASSENGER.value))
    if not passenger_role:
        passenger_role = Role(name=RoleName.PASSENGER.value, description="Passenger role")
        db.add(passenger_role)
        db.flush()

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        phone=payload.phone,
        hashed_password=get_password_hash(payload.password),
        role_id=passenger_role.id,
        is_active=True,
    )
    db.add(user)
    db.flush()
    db.refresh(user, ["role"])

    record_audit(
        db,
        action="register",
        entity_type="user",
        entity_id=user.id,
        details=f"Passenger {user.email} registered",
        actor=user,
        ip_address=ip_address,
    )
    db.commit()
    return build_token_response(user)
