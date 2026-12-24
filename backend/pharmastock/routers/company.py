from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import audit, get_owned
from ..models import Company, Role, User
from ..schemas import CompanyOut, CompanyUpdate, StaffIn, StaffUpdate, UserOut
from ..security import ALL_STAFF, get_current_user, hash_password, require_roles
from .auth import user_out

router = APIRouter(prefix="/api", tags=["company"])
owner_only = require_roles(Role.OWNER)


@router.get("/company", response_model=CompanyOut)
def get_company(user: User = Depends(get_current_user)):
    return user.company


@router.patch("/company", response_model=CompanyOut)
def update_company(
    data: CompanyUpdate, request: Request, user: User = Depends(owner_only), db: Session = Depends(get_db)
):
    company: Company = user.company
    changes = data.model_dump(exclude_unset=True)
    for key, value in changes.items():
        setattr(company, key, value)
    audit(
        db, user, company.id, "company.updated", "company", company.id, {"fields": sorted(changes)}, request
    )
    db.commit()
    return company


@router.get("/staff", response_model=list[UserOut])
def list_staff(user: User = Depends(require_roles(*ALL_STAFF)), db: Session = Depends(get_db)):
    users = db.scalars(select(User).where(User.company_id == user.company_id).order_by(User.full_name))
    return [user_out(u) for u in users]


@router.post("/staff", response_model=UserOut, status_code=201)
def add_staff(
    data: StaffIn, request: Request, user: User = Depends(owner_only), db: Session = Depends(get_db)
):
    email = data.email.lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "an account with this email already exists")
    member = User(
        company_id=user.company_id,
        email=email,
        full_name=data.full_name,
        role=data.role,
        password_hash=hash_password(data.password),
    )
    db.add(member)
    db.flush()
    audit(db, user, user.company_id, "staff.added", "user", member.id, {"role": data.role}, request)
    db.commit()
    return user_out(member)


@router.patch("/staff/{user_id}", response_model=UserOut)
def update_staff(
    user_id: int,
    data: StaffUpdate,
    request: Request,
    user: User = Depends(owner_only),
    db: Session = Depends(get_db),
):
    member = get_owned(db, User, user_id, user.company_id)
    changes = data.model_dump(exclude_unset=True)
    if member.id == user.id and (
        changes.get("is_active") is False or changes.get("role", Role.OWNER) != Role.OWNER
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "you can't deactivate or demote your own account")
    for key, value in changes.items():
        setattr(member, key, value)
    if changes.get("is_active") is False:
        member.session_version += 1
    audit(db, user, user.company_id, "staff.updated", "user", member.id, changes, request)
    db.commit()
    return user_out(member)
