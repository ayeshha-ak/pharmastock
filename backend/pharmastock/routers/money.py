"""Expenses and the end-of-day cash count."""

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import audit, get_owned
from ..models import CashClose, Expense, User
from ..schemas import CashCloseIn, ExpenseIn
from ..security import CLINICAL, COUNTER, OWNER, require_roles
from ..services.finance import cash_summary, local_today
from ..services.stock import money

router = APIRouter(prefix="/api", tags=["money"])
managers = require_roles(*CLINICAL)
counter = require_roles(*COUNTER)

EXPENSE_CATEGORIES = [
    "Rent",
    "Electricity",
    "Salaries",
    "Transport",
    "Packaging",
    "Repairs",
    "Tea and food",
    "Other",
]


def expense_out(e: Expense) -> dict:
    return {
        "id": e.id,
        "category": e.category,
        "description": e.description,
        "amount": e.amount,
        "paid_from_cash": e.paid_from_cash,
        "spent_on": e.spent_on,
        "created_at": e.created_at,
    }


@router.get("/expenses")
def list_expenses(
    start: date | None = None,
    end: date | None = None,
    user: User = Depends(managers),
    db: Session = Depends(get_db),
):
    today = local_today(user.company)
    start = start or today.replace(day=1)
    end = end or today
    rows = db.scalars(
        select(Expense)
        .where(Expense.company_id == user.company_id, Expense.spent_on >= start, Expense.spent_on <= end)
        .order_by(Expense.spent_on.desc(), Expense.id.desc())
    )
    return {"categories": EXPENSE_CATEGORIES, "expenses": [expense_out(e) for e in rows]}


@router.post("/expenses", status_code=201)
def add_expense(
    data: ExpenseIn, request: Request, user: User = Depends(counter), db: Session = Depends(get_db)
):
    expense = Expense(
        company_id=user.company_id,
        created_by_id=user.id,
        category=data.category,
        description=data.description,
        amount=data.amount,
        paid_from_cash=data.paid_from_cash,
        spent_on=data.spent_on or local_today(user.company),
    )
    db.add(expense)
    db.flush()
    audit(
        db,
        user,
        user.company_id,
        "expense.added",
        "expense",
        expense.id,
        {"amount": str(data.amount)},
        request,
    )
    db.commit()
    return expense_out(expense)


@router.delete("/expenses/{expense_id}", status_code=204)
def delete_expense(
    expense_id: int,
    request: Request,
    user: User = Depends(require_roles(*OWNER)),
    db: Session = Depends(get_db),
):
    expense = get_owned(db, Expense, expense_id, user.company_id)
    if db.scalar(
        select(CashClose.id).where(CashClose.company_id == user.company_id, CashClose.day == expense.spent_on)
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "that day's cash is already closed")
    audit(
        db,
        user,
        user.company_id,
        "expense.deleted",
        "expense",
        expense.id,
        {"amount": str(expense.amount)},
        request,
    )
    db.delete(expense)
    db.commit()


def close_out(c: CashClose | None) -> dict | None:
    if c is None:
        return None
    return {
        "id": c.id,
        "day": c.day,
        "opening_float": c.opening_float,
        "expected": c.expected,
        "counted": c.counted,
        "difference": c.difference,
        "note": c.note,
        "closed_by": c.closed_by.full_name if c.closed_by else None,
        "created_at": c.created_at,
    }


@router.get("/cash/{day}")
def get_cash(day: date, user: User = Depends(counter), db: Session = Depends(get_db)):
    summary = cash_summary(db, user.company, day)
    closed = summary.pop("closed")
    if closed:
        summary = cash_summary(db, user.company, day, closed.opening_float)
        summary.pop("closed")
    previous = db.scalar(
        select(CashClose)
        .where(CashClose.company_id == user.company_id, CashClose.day < day)
        .order_by(CashClose.day.desc())
    )
    return {
        **summary,
        "closed": close_out(closed),
        "previous_counted": previous.counted if previous else None,
    }


@router.post("/cash/{day}/close")
def close_cash(
    day: date,
    data: CashCloseIn,
    request: Request,
    user: User = Depends(counter),
    db: Session = Depends(get_db),
):
    company = user.company
    if day > local_today(company):
        raise HTTPException(422, "you can't close a day that hasn't happened")
    if day < local_today(company) - timedelta(days=7) and user.role == "cashier":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "ask the owner to close older days")
    if db.scalar(select(CashClose.id).where(CashClose.company_id == company.id, CashClose.day == day)):
        raise HTTPException(status.HTTP_409_CONFLICT, "this day is already closed")
    summary = cash_summary(db, company, day, data.opening_float)
    summary.pop("closed")
    difference = money(data.counted - summary["expected"])
    record = CashClose(
        company_id=company.id,
        day=day,
        opening_float=data.opening_float,
        expected=summary["expected"],
        counted=data.counted,
        difference=difference,
        note=data.note,
        closed_by_id=user.id,
        breakdown={
            k: str(v) if not isinstance(v, dict) else {kk: str(vv) for kk, vv in v.items()}
            for k, v in summary.items()
            if k != "day"
        },
    )
    db.add(record)
    db.flush()
    audit(
        db,
        user,
        company.id,
        "cash.closed",
        "cash",
        record.id,
        {"day": day.isoformat(), "difference": str(difference)},
        request,
    )
    db.commit()
    return get_cash(day, user, db)


@router.get("/cash-history")
def cash_history(user: User = Depends(managers), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(CashClose)
        .where(CashClose.company_id == user.company_id)
        .order_by(CashClose.day.desc())
        .limit(60)
    )
    return [close_out(c) for c in rows]
