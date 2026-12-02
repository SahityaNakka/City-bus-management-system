from typing import List

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.fare_rule import FareRuleCreate, FareRuleRead, FareRuleUpdate
from app.schemas.route import (
    RouteCreate,
    RouteEstimateResponse,
    RouteRead,
    RouteStopInput,
    RouteStopRead,
    RouteUpdate,
)
from app.services.route_service import (
    create_fare_rule,
    create_route,
    delete_fare_rule,
    delete_route,
    estimate_route_metrics,
    get_route,
    list_routes,
    replace_route_stops,
    update_fare_rule,
    update_route,
)

router = APIRouter(prefix="/routes", tags=["Routes"])


@router.get("", response_model=PaginatedResponse[RouteRead])
def get_routes(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    search: str | None = None,
    is_active: bool | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("routes:read")),
) -> PaginatedResponse[RouteRead]:
    items, total = list_routes(db, page=page, page_size=page_size, search=search, is_active=is_active)
    return PaginatedResponse.create(items=items, total=total, page=page, page_size=page_size)


@router.get("/estimate", response_model=RouteEstimateResponse)
def estimate_route(
    origin: str | None = None,
    destination: str | None = None,
    stop_ids: str | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("routes:read")),
) -> RouteEstimateResponse:
    parsed_stop_ids: list[int] | None = None
    if stop_ids:
        parsed_stop_ids = [
            int(part.strip()) for part in stop_ids.split(",") if part.strip().isdigit()
        ]
    return estimate_route_metrics(
        db,
        origin=origin,
        destination=destination,
        stop_ids=parsed_stop_ids,
    )


@router.get("/{route_id}", response_model=RouteRead)
def get_route_detail(
    route_id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("routes:read")),
) -> RouteRead:
    return get_route(db, route_id)


@router.get("/{route_id}/stops", response_model=List[RouteStopRead])
def get_route_stops(
    route_id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_permission("routes:read")),
) -> List[RouteStopRead]:
    return get_route(db, route_id).stops


@router.post("/{route_id}/stops", response_model=List[RouteStopRead])
def update_route_stops(
    route_id: int,
    stops: List[RouteStopInput],
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("routes:write")),
) -> List[RouteStopRead]:
    return replace_route_stops(db, route_id, stops, actor=current_user)


@router.post("", response_model=RouteRead, status_code=201)
def create_new_route(
    payload: RouteCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("routes:write")),
) -> RouteRead:
    return create_route(db, payload, actor=current_user)


@router.put("/{route_id}", response_model=RouteRead)
@router.patch("/{route_id}", response_model=RouteRead)
def update_existing_route(
    route_id: int,
    payload: RouteUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("routes:write")),
) -> RouteRead:
    return update_route(db, route_id, payload, actor=current_user)


@router.delete("/{route_id}", response_model=MessageResponse)
def remove_route(
    route_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("routes:write")),
) -> MessageResponse:
    delete_route(db, route_id, actor=current_user)
    return MessageResponse(message="Route deleted")


@router.post("/{route_id}/fare-rules", response_model=FareRuleRead, status_code=201)
def add_fare_rule(
    route_id: int,
    payload: FareRuleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("routes:write")),
) -> FareRuleRead:
    return FareRuleRead.model_validate(create_fare_rule(db, route_id, payload, actor=current_user))


@router.put("/{route_id}/fare-rules/{rule_id}", response_model=FareRuleRead)
@router.patch("/{route_id}/fare-rules/{rule_id}", response_model=FareRuleRead)
def edit_fare_rule(
    route_id: int,
    rule_id: int,
    payload: FareRuleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("routes:write")),
) -> FareRuleRead:
    return FareRuleRead.model_validate(update_fare_rule(db, route_id, rule_id, payload, actor=current_user))


@router.delete("/{route_id}/fare-rules/{rule_id}", response_model=MessageResponse)
def remove_fare_rule(
    route_id: int,
    rule_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("routes:write")),
) -> MessageResponse:
    delete_fare_rule(db, route_id, rule_id, actor=current_user)
    return MessageResponse(message="Fare rule deleted")
