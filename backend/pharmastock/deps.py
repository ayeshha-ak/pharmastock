"""Shared helpers for routers: tenant-scoped lookups, audit logging, rate limiting."""

import time
from collections import defaultdict, deque
from threading import Lock
from typing import TypeVar

from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from .config import get_settings
from .models import AuditLog, User

T = TypeVar("T")


def get_owned[T](db: Session, model: type[T], obj_id: int, company_id: int) -> T:
    """Load a row only if it belongs to the caller's company. Other companies' rows look like 404s."""
    obj = db.get(model, obj_id)
    if obj is None or obj.company_id != company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{model.__name__.lower()} not found")
    return obj


def client_ip(request: Request | None) -> str:
    if request is None or request.client is None:
        return ""
    return request.client.host[:45]


def audit(
    db: Session,
    user: User | None,
    company_id: int,
    action: str,
    entity: str,
    entity_id: int | None = None,
    details: dict | None = None,
    request: Request | None = None,
) -> None:
    db.add(
        AuditLog(
            company_id=company_id,
            user_id=user.id if user else None,
            action=action,
            entity=entity,
            entity_id=entity_id,
            details=details or {},
            ip=client_ip(request),
        )
    )


class RateLimiter:
    """Sliding-window limiter keyed by client IP and route.

    In-memory, so limits are per process. For several instances, back it with Redis.
    """

    def __init__(self, limit: int, window_seconds: int, name: str):
        self.limit = limit
        self.window = window_seconds
        self.name = name
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()

    def __call__(self, request: Request) -> None:
        if not get_settings().rate_limit_enabled:
            return
        key = f"{self.name}:{client_ip(request)}"
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and hits[0] <= now - self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                retry = int(self.window - (now - hits[0])) + 1
                raise HTTPException(
                    status.HTTP_429_TOO_MANY_REQUESTS,
                    "too many requests, please try again later",
                    headers={"Retry-After": str(retry)},
                )
            hits.append(now)


login_limiter = RateLimiter(10, 60, "login")
register_limiter = RateLimiter(5, 3600, "register")
search_limiter = RateLimiter(60, 600, "public_search")
request_limiter = RateLimiter(10, 600, "public_request")
ALL_LIMITERS = (login_limiter, register_limiter, search_limiter, request_limiter)
