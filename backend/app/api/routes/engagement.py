from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.core.exceptions import ForbiddenException
from app.core.permissions import RoleName, has_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import PaginatedResponse
from app.schemas.engagement import (
    FeedbackCreate,
    FeedbackRead,
    FeedbackRespondRequest,
    IncidentCreate,
    IncidentRead,
    IncidentUpdate,
    NotificationRead,
)
from app.services.engagement_service import (
    create_feedback,
    create_incident,
    list_feedback,
    list_incidents,
    list_notifications_for_user,
    mark_all_notifications_read,
    mark_notification_read,
    respond_to_feedback,
    update_incident,
)

router = APIRouter(prefix="/engagement", tags=["Notifications, Incidents & Feedback"])


class NotificationListResponse(BaseModel):
    items: list[NotificationRead]
    unread_count: int


@router.get("/notifications", response_model=NotificationListResponse)
def get_my_notifications(
    unread_only: bool = False,
    limit: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NotificationListResponse:
    items, unread = list_notifications_for_user(
        db,
        actor=current_user,
        unread_only=unread_only,
        limit=limit,
    )
    return NotificationListResponse(items=items, unread_count=unread)


@router.patch("/notifications/{notification_id}/read", response_model=NotificationRead)
def read_single_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NotificationRead:
    return mark_notification_read(db, notification_id, actor=current_user)


@router.post("/notifications/read-all")
def read_all_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, int]:
    count = mark_all_notifications_read(db, actor=current_user)
    return {"marked_read": count}


@router.get("/incidents", response_model=PaginatedResponse[IncidentRead])
def get_incidents(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    status: str | None = None,
    severity: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("incidents:read")),
) -> PaginatedResponse[IncidentRead]:
    items, total = list_incidents(
        db,
        actor=current_user,
        page=page,
        page_size=page_size,
        status=status,
        severity=severity,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.post("/incidents", response_model=IncidentRead, status_code=201)
def submit_incident(
    payload: IncidentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("incidents:write")),
) -> IncidentRead:
    return create_incident(db, payload, actor=current_user)


@router.patch("/incidents/{incident_id}", response_model=IncidentRead)
def modify_incident(
    incident_id: int,
    payload: IncidentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("incidents:write")),
) -> IncidentRead:
    return update_incident(db, incident_id, payload, actor=current_user)


@router.get("/feedback", response_model=PaginatedResponse[FeedbackRead])
def get_feedback_list(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    category: str | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PaginatedResponse[FeedbackRead]:
    role = current_user.role.name
    if role != RoleName.PASSENGER.value and not has_permission(role, "feedback:read_all"):
        raise ForbiddenException("Not authorized to view passenger feedback")
    items, total = list_feedback(
        db,
        actor=current_user,
        page=page,
        page_size=page_size,
        category=category,
        status=status,
    )
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.post("/feedback", response_model=FeedbackRead, status_code=201)
def submit_feedback(
    payload: FeedbackCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FeedbackRead:
    if current_user.role.name not in {RoleName.PASSENGER.value, RoleName.ADMIN.value}:
        raise ForbiddenException("Only passenger accounts submit rider feedback")
    return create_feedback(db, payload, actor=current_user)


@router.patch("/feedback/{feedback_id}/respond", response_model=FeedbackRead)
def reply_to_feedback(
    feedback_id: int,
    payload: FeedbackRespondRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FeedbackRead:
    return respond_to_feedback(db, feedback_id, payload.staff_response, actor=current_user)
