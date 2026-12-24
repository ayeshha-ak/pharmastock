from datetime import timedelta

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db, utcnow
from .models import Role, User

COOKIE_NAME = "ps_session"
ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


# A real hash to compare against when the email is unknown, so response time doesn't reveal accounts.
_DUMMY_HASH = hash_password("timing-equaliser")


def check_login(user: User | None, password: str) -> bool:
    if user is None:
        verify_password(password, _DUMMY_HASH)
        return False
    return verify_password(password, user.password_hash) and user.is_active


def create_session_token(user: User) -> str:
    settings = get_settings()
    now = utcnow()
    payload = {
        "sub": str(user.id),
        "cid": user.company_id,
        "ver": user.session_version,
        "iat": now,
        "exp": now + timedelta(hours=settings.session_hours),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def set_session_cookie(response: Response, user: User) -> None:
    settings = get_settings()
    response.set_cookie(
        COOKIE_NAME,
        create_session_token(user),
        max_age=settings.session_hours * 3600,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, path="/")


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    unauthorized = HTTPException(status.HTTP_401_UNAUTHORIZED, "not signed in")
    token = request.cookies.get(COOKIE_NAME)
    auth = request.headers.get("authorization", "")
    if not token and auth.lower().startswith("bearer "):
        token = auth[7:]
    if not token:
        raise unauthorized
    try:
        payload = jwt.decode(token, get_settings().secret_key, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise unauthorized from None
    user = db.get(User, int(payload.get("sub", 0)))
    # session_version lets "sign out everywhere" and password changes revoke old tokens.
    if user is None or not user.is_active or payload.get("ver") != user.session_version:
        raise unauthorized
    return user


def require_roles(*roles: Role):
    def dependency(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "your role can't do this")
        return user

    return dependency


ALL_STAFF = (Role.OWNER, Role.PHARMACIST, Role.CASHIER, Role.STOREKEEPER)
COUNTER = (Role.OWNER, Role.PHARMACIST, Role.CASHIER)  # can sell
STOCK = (Role.OWNER, Role.PHARMACIST, Role.STOREKEEPER)  # purchases, counts, returns to suppliers
CLINICAL = (Role.OWNER, Role.PHARMACIST)  # controlled medicines, approvals, voids
OWNER = (Role.OWNER,)
SEES_COST = (Role.OWNER, Role.PHARMACIST, Role.STOREKEEPER)  # cashiers never see cost or profit
