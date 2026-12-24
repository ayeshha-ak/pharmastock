"""Customers, udhaar accounts and refill reminders."""

from datetime import timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db, utcnow
from ..deps import audit, get_owned
from ..models import Customer, CustomerPayment, PayMethod, Product, Refill, Sale, SaleStatus, User
from ..schemas import (
    CustomerIn,
    CustomerOut,
    CustomerPaymentIn,
    CustomerUpdate,
    RefillIn,
    RefillOut,
    RefillUpdate,
)
from ..security import COUNTER, require_roles
from ..services.finance import local_today
from ..services.sales import customer_balance
from ..services.stock import available_units
from ..views import refill_out

router = APIRouter(prefix="/api", tags=["customers"])
counter = require_roles(*COUNTER)


def _out(db: Session, c: Customer) -> CustomerOut:
    out = CustomerOut.model_validate(c)
    out.balance = customer_balance(db, c)
    visits, spent, last = db.execute(
        select(func.count(Sale.id), func.coalesce(func.sum(Sale.total), 0), func.max(Sale.sold_at)).where(
            Sale.customer_id == c.id, Sale.status == SaleStatus.COMPLETED
        )
    ).one()
    out.visits, out.spent, out.last_visit = visits, Decimal(spent), last
    return out


@router.get("/customers", response_model=list[CustomerOut])
def list_customers(
    q: str = "", owing: bool = False, user: User = Depends(counter), db: Session = Depends(get_db)
):
    query = select(Customer).where(Customer.company_id == user.company_id).order_by(Customer.full_name)
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.where(or_(Customer.full_name.ilike(like), Customer.phone.ilike(like)))
    rows = [_out(db, c) for c in db.scalars(query.limit(300))]
    if owing:
        rows = [r for r in rows if r.balance > 0]
    return rows


@router.post("/customers", response_model=CustomerOut, status_code=201)
def create_customer(
    data: CustomerIn, request: Request, user: User = Depends(counter), db: Session = Depends(get_db)
):
    values = data.model_dump()
    values["email"] = values["email"] or ""
    customer = Customer(company_id=user.company_id, **values)
    db.add(customer)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "a customer with this phone number already exists"
        ) from None
    audit(db, user, user.company_id, "customer.created", "customer", customer.id, request=request)
    db.commit()
    return _out(db, customer)


@router.get("/customers/{customer_id}")
def get_customer(customer_id: int, user: User = Depends(counter), db: Session = Depends(get_db)):
    customer = get_owned(db, Customer, customer_id, user.company_id)
    today = local_today(user.company)
    payments = db.scalars(
        select(CustomerPayment)
        .where(CustomerPayment.customer_id == customer.id)
        .order_by(CustomerPayment.created_at.desc())
    )
    refills = db.scalars(select(Refill).where(Refill.customer_id == customer.id).order_by(Refill.next_due))
    return {
        "customer": _out(db, customer),
        "payments": [
            {"id": p.id, "amount": p.amount, "method": p.method, "note": p.note, "created_at": p.created_at}
            for p in payments
        ],
        "refills": [refill_out(r, available_units(db, r.product_id, today) >= r.quantity) for r in refills],
    }


@router.patch("/customers/{customer_id}", response_model=CustomerOut)
def update_customer(
    customer_id: int,
    data: CustomerUpdate,
    request: Request,
    user: User = Depends(counter),
    db: Session = Depends(get_db),
):
    customer = get_owned(db, Customer, customer_id, user.company_id)
    changes = data.model_dump(exclude_unset=True)
    if "credit_limit" in changes and user.role == "cashier":
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "only the owner or pharmacist can change an udhaar limit"
        )
    if "email" in changes:
        changes["email"] = changes["email"] or ""
    for key, value in changes.items():
        setattr(customer, key, value)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "a customer with this phone number already exists"
        ) from None
    audit(
        db,
        user,
        user.company_id,
        "customer.updated",
        "customer",
        customer.id,
        {"fields": sorted(changes)},
        request,
    )
    db.commit()
    return _out(db, customer)


@router.post("/customers/{customer_id}/payments", status_code=201)
def receive_payment(
    customer_id: int,
    data: CustomerPaymentIn,
    request: Request,
    user: User = Depends(counter),
    db: Session = Depends(get_db),
):
    customer = get_owned(db, Customer, customer_id, user.company_id)
    if data.method == PayMethod.CREDIT:
        raise HTTPException(422, "choose how the money was paid")
    balance = customer_balance(db, customer)
    if data.amount > balance:
        raise HTTPException(
            422,
            f"{customer.full_name} owes only {user.company.currency} {balance:,.0f}",
        )
    payment = CustomerPayment(
        company_id=user.company_id,
        customer_id=customer.id,
        amount=data.amount,
        method=data.method,
        note=data.note,
        received_by_id=user.id,
    )
    db.add(payment)
    db.flush()
    audit(
        db,
        user,
        user.company_id,
        "customer.paid",
        "customer",
        customer.id,
        {"amount": str(data.amount)},
        request,
    )
    db.commit()
    return {"id": payment.id, "balance": customer_balance(db, customer)}


# ---------- refills ----------


@router.post("/customers/{customer_id}/refills", response_model=RefillOut, status_code=201)
def add_refill(
    customer_id: int, data: RefillIn, user: User = Depends(counter), db: Session = Depends(get_db)
):
    customer = get_owned(db, Customer, customer_id, user.company_id)
    product = get_owned(db, Product, data.product_id, user.company_id)
    today = local_today(user.company)
    refill = Refill(
        company_id=user.company_id,
        customer_id=customer.id,
        product_id=product.id,
        quantity=data.quantity,
        every_days=data.every_days,
        next_due=data.next_due or today + timedelta(days=data.every_days),
    )
    db.add(refill)
    db.commit()
    db.refresh(refill)
    return refill_out(refill, available_units(db, product.id, today) >= refill.quantity)


@router.patch("/refills/{refill_id}", response_model=RefillOut)
def update_refill(
    refill_id: int, data: RefillUpdate, user: User = Depends(counter), db: Session = Depends(get_db)
):
    refill = get_owned(db, Refill, refill_id, user.company_id)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(refill, key, value)
    db.commit()
    return refill_out(
        refill, available_units(db, refill.product_id, local_today(user.company)) >= refill.quantity
    )


@router.get("/refills/due", response_model=list[RefillOut])
def refills_due(days: int = 7, user: User = Depends(counter), db: Session = Depends(get_db)):
    """Customers whose regular medicine runs out within `days` (including overdue): the call list."""
    today = local_today(user.company)
    rows = db.scalars(
        select(Refill)
        .where(
            Refill.company_id == user.company_id,
            Refill.is_active.is_(True),
            Refill.next_due <= today + timedelta(days=days),
        )
        .order_by(Refill.next_due)
    )
    return [refill_out(r, available_units(db, r.product_id, today) >= r.quantity) for r in rows]


@router.post("/refills/{refill_id}/contacted", response_model=RefillOut)
def mark_contacted(refill_id: int, user: User = Depends(counter), db: Session = Depends(get_db)):
    refill = get_owned(db, Refill, refill_id, user.company_id)
    refill.last_contacted_at = utcnow()
    db.commit()
    return refill_out(
        refill, available_units(db, refill.product_id, local_today(user.company)) >= refill.quantity
    )
