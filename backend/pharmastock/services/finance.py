"""Daily cash, profit and the drawer count."""

from datetime import date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    CashClose,
    Company,
    CustomerPayment,
    Expense,
    PayMethod,
    Sale,
    SaleReturn,
    SaleStatus,
    SupplierPayment,
)
from .stock import money


def local_today(company: Company) -> date:
    return datetime.now(ZoneInfo(company.timezone)).date()


def day_bounds(company: Company, day: date) -> tuple[datetime, datetime]:
    """Start and end of a local calendar day, as aware datetimes."""
    tz = ZoneInfo(company.timezone)
    start = datetime.combine(day, time.min, tzinfo=tz)
    return start, start + timedelta(days=1)


def cash_summary(db: Session, company: Company, day: date, opening_float: Decimal = Decimal(0)) -> dict:
    start, end = day_bounds(company, day)

    def total(query) -> Decimal:
        return Decimal(db.scalar(query) or 0)

    sales_by_method = {
        method: Decimal(amount or 0)
        for method, amount in db.execute(
            select(Sale.payment_method, func.sum(Sale.total))
            .where(
                Sale.company_id == company.id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.sold_at >= start,
                Sale.sold_at < end,
            )
            .group_by(Sale.payment_method)
        )
    }
    cash_refunds = total(
        select(func.sum(SaleReturn.refund)).where(
            SaleReturn.company_id == company.id,
            SaleReturn.method == PayMethod.CASH,
            SaleReturn.created_at >= start,
            SaleReturn.created_at < end,
        )
    )
    udhaar_collected = total(
        select(func.sum(CustomerPayment.amount)).where(
            CustomerPayment.company_id == company.id,
            CustomerPayment.method == PayMethod.CASH,
            CustomerPayment.created_at >= start,
            CustomerPayment.created_at < end,
        )
    )
    cash_expenses = total(
        select(func.sum(Expense.amount)).where(
            Expense.company_id == company.id, Expense.paid_from_cash.is_(True), Expense.spent_on == day
        )
    )
    supplier_cash = total(
        select(func.sum(SupplierPayment.amount)).where(
            SupplierPayment.company_id == company.id,
            SupplierPayment.method == PayMethod.CASH,
            SupplierPayment.paid_on == day,
        )
    )
    cash_sales = sales_by_method.get(PayMethod.CASH, Decimal(0))
    expected = opening_float + cash_sales + udhaar_collected - cash_refunds - cash_expenses - supplier_cash
    return {
        "day": day,
        "opening_float": money(opening_float),
        "sales_by_method": {k: money(v) for k, v in sales_by_method.items()},
        "cash_sales": money(cash_sales),
        "udhaar_collected": money(udhaar_collected),
        "cash_refunds": money(cash_refunds),
        "cash_expenses": money(cash_expenses),
        "supplier_cash": money(supplier_cash),
        "expected": money(expected),
        "closed": db.scalar(
            select(CashClose).where(CashClose.company_id == company.id, CashClose.day == day)
        ),
    }
