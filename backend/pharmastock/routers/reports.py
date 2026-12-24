"""Dashboard and business reports."""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import (
    AuditLog,
    Batch,
    ClaimStatus,
    Expense,
    Generic,
    MovementKind,
    Notification,
    Product,
    Refill,
    ReturnClaim,
    Sale,
    SaleLine,
    SaleReturn,
    SaleStatus,
    ShortItem,
    ShortStatus,
    StockMovement,
    Supplier,
    TempLog,
    User,
)
from ..security import ALL_STAFF, CLINICAL, OWNER, SEES_COST, require_roles
from ..services.finance import day_bounds, local_today
from ..services.planning import daily_rates, dead_stock, expiry_risk
from ..services.purchasing import supplier_due_soon
from ..services.stock import describe, money, stock_by_product

router = APIRouter(prefix="/api", tags=["reports"])
staff = require_roles(*ALL_STAFF)
cost_roles = require_roles(*SEES_COST)


def _sales_between(db: Session, company_id: int, start, end):
    return (
        db.scalars(
            select(Sale)
            .options(selectinload(Sale.lines))
            .where(
                Sale.company_id == company_id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.sold_at >= start,
                Sale.sold_at < end,
            )
        )
        .unique()
        .all()
    )


def _sum_sales(sales) -> dict:
    total = sum((s.total for s in sales), Decimal(0))
    cost = sum((s.cost for s in sales), Decimal(0))
    return {
        "total": money(total),
        "bills": len(sales),
        "profit": money(total - cost),
        "discount": money(sum((s.discount for s in sales), Decimal(0))),
        "average": money(total / len(sales)) if sales else Decimal(0),
    }


@router.get("/dashboard")
def dashboard(user: User = Depends(staff), db: Session = Depends(get_db)):
    company = user.company
    today = local_today(company)
    tz = ZoneInfo(company.timezone)
    see_cost = user.role in SEES_COST
    start, end = day_bounds(company, today)
    y_start, _ = day_bounds(company, today - timedelta(days=1))
    today_sales = _sales_between(db, company.id, start, end)
    yesterday_sales = _sales_between(db, company.id, y_start, start)
    t, y = _sum_sales(today_sales), _sum_sales(yesterday_sales)
    if not see_cost:
        t.pop("profit")
        y.pop("profit")

    hourly = [{"hour": h, "total": Decimal(0)} for h in range(24)]
    top: dict[int, dict] = {}
    for s in today_sales:
        hourly[s.sold_at.astimezone(tz).hour]["total"] += s.total
        for ln in s.lines:
            row = top.setdefault(
                ln.product_id, {"product": ln.product.display_name, "units": 0, "total": Decimal(0)}
            )
            row["units"] += ln.quantity
            row["total"] += ln.total
    trend = []
    for i in range(13, -1, -1):
        day = today - timedelta(days=i)
        lo, hi = day_bounds(company, day)
        total = db.scalar(
            select(func.coalesce(func.sum(Sale.total), 0)).where(
                Sale.company_id == company.id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.sold_at >= lo,
                Sale.sold_at < hi,
            )
        )
        trend.append({"day": day, "total": money(Decimal(total))})

    rates = daily_rates(db, company.id, today)
    stock = stock_by_product(db, company.id, today)
    out_of_stock = [
        pid for pid, rate in rates.items() if rate > 0 and stock.get(pid, {}).get("sellable", 0) == 0
    ]
    low = [
        pid
        for pid, rate in rates.items()
        if rate > 0 and 0 < stock.get(pid, {}).get("sellable", 0) <= rate * 5
    ]
    out_products = (
        db.scalars(select(Product).where(Product.id.in_(out_of_stock[:200]))).all() if out_of_stock else []
    )

    risk = expiry_risk(db, company, today) if user.role != "cashier" else []
    return_now = [r for r in risk if r.level == "return_now"]
    expired = [r for r in risk if r.level == "expired"]

    last_temp = db.scalar(
        select(TempLog).where(TempLog.company_id == company.id).order_by(TempLog.created_at.desc())
    )
    has_cold = bool(
        db.scalar(
            select(func.count())
            .select_from(Product)
            .where(
                Product.company_id == company.id, Product.cold_chain.is_(True), Product.is_active.is_(True)
            )
        )
    )
    review = db.scalar(
        select(func.count())
        .select_from(SaleLine)
        .join(Sale)
        .where(Sale.company_id == company.id, SaleLine.needs_review.is_(True))
    )
    dues = Decimal(0)
    if user.role != "cashier":
        for supplier in db.scalars(select(Supplier).where(Supplier.company_id == company.id)):
            dues += supplier_due_soon(db, supplier, today)
    claims_pending = db.scalar(
        select(func.coalesce(func.sum(ReturnClaim.value), 0)).where(
            ReturnClaim.company_id == company.id, ReturnClaim.status == ClaimStatus.SENT
        )
    )
    alerts = {
        "out_of_stock": len(out_of_stock),
        "out_of_stock_items": [p.display_name for p in out_products[:6]],
        "low_stock": len(low),
        "return_now_count": len(return_now),
        "return_now_value": money(sum((r.value for r in return_now), Decimal(0))) if see_cost else None,
        "expired_count": len(expired),
        "expired_value": money(sum((r.value for r in expired), Decimal(0))) if see_cost else None,
        "short_open": db.scalar(
            select(func.count())
            .select_from(ShortItem)
            .where(ShortItem.company_id == company.id, ShortItem.status == ShortStatus.OPEN)
        ),
        "refills_due": db.scalar(
            select(func.count())
            .select_from(Refill)
            .where(
                Refill.company_id == company.id,
                Refill.is_active.is_(True),
                Refill.next_due <= today + timedelta(days=3),
            )
        ),
        "fridge_needed": has_cold,
        "fridge_logged_today": bool(last_temp and last_temp.created_at >= start),
        "fridge_last": {
            "temperature": last_temp.temperature,
            "at": last_temp.created_at,
            "in_range": company.fridge_min_c <= last_temp.temperature <= company.fridge_max_c,
        }
        if last_temp
        else None,
        "offline_review": review,
        "supplier_dues_7d": money(dues) if user.role != "cashier" else None,
        "claims_pending_value": money(Decimal(claims_pending)) if see_cost else None,
    }
    return {
        "today": t,
        "yesterday": y,
        "hourly": [{"hour": h["hour"], "total": money(h["total"])} for h in hourly],
        "trend": trend,
        "top_today": sorted(top.values(), key=lambda r: r["total"], reverse=True)[:6],
        "alerts": alerts,
    }


@router.get("/reports")
def reports(
    days: int = Query(30, ge=7, le=365),
    user: User = Depends(require_roles(*CLINICAL)),
    db: Session = Depends(get_db),
):
    company = user.company
    today = local_today(company)
    first = today - timedelta(days=days - 1)
    start, _ = day_bounds(company, first)
    _, end = day_bounds(company, today)
    tz = ZoneInfo(company.timezone)
    sales = _sales_between(db, company.id, start, end)

    by_day: dict = {
        first + timedelta(days=i): {"total": Decimal(0), "profit": Decimal(0), "bills": 0}
        for i in range(days)
    }
    by_method: dict[str, Decimal] = defaultdict(Decimal)
    by_cashier: dict[str, dict] = defaultdict(
        lambda: {"total": Decimal(0), "bills": 0, "discount": Decimal(0)}
    )
    by_product: dict[int, dict] = {}
    by_category: dict[str, dict] = defaultdict(lambda: {"total": Decimal(0), "profit": Decimal(0)})
    by_maker: dict[str, dict] = defaultdict(lambda: {"total": Decimal(0), "profit": Decimal(0)})
    by_hour = [Decimal(0)] * 24
    rx_bills = 0
    for s in sales:
        local = s.sold_at.astimezone(tz)
        d = by_day.get(local.date())
        if d is not None:
            d["total"] += s.total
            d["profit"] += s.total - s.cost
            d["bills"] += 1
        by_method[s.payment_method] += s.total
        c = by_cashier[s.cashier.full_name if s.cashier else "Unknown"]
        c["total"] += s.total
        c["bills"] += 1
        c["discount"] += s.discount
        by_hour[local.hour] += s.total
        if s.doctor_name:
            rx_bills += 1
        for ln in s.lines:
            p = ln.product
            profit = ln.total - Decimal(ln.unit_cost) * ln.quantity
            row = by_product.setdefault(
                p.id,
                {
                    "product": p.display_name,
                    "units": 0,
                    "total": Decimal(0),
                    "profit": Decimal(0),
                    "pack_size": p.pack_size,
                },
            )
            row["units"] += ln.quantity
            row["total"] += ln.total
            row["profit"] += profit
            category = p.generic.category if p.generic and p.generic.category else "Other"
            by_category[category]["total"] += ln.total
            by_category[category]["profit"] += profit
            by_maker[p.manufacturer or "Unknown"]["total"] += ln.total
            by_maker[p.manufacturer or "Unknown"]["profit"] += profit

    gross = sum((s.total for s in sales), Decimal(0))
    cost = sum((s.cost for s in sales), Decimal(0))
    returns = db.scalar(
        select(func.coalesce(func.sum(SaleReturn.refund), 0)).where(
            SaleReturn.company_id == company.id, SaleReturn.created_at >= start, SaleReturn.created_at < end
        )
    )
    expenses = defaultdict(Decimal)
    for e in db.scalars(
        select(Expense).where(
            Expense.company_id == company.id, Expense.spent_on >= first, Expense.spent_on <= today
        )
    ):
        expenses[e.category] += e.amount
    losses = defaultdict(Decimal)
    for kind, qty, unit_cost in db.execute(
        select(StockMovement.kind, StockMovement.quantity, StockMovement.unit_cost).where(
            StockMovement.company_id == company.id,
            StockMovement.created_at >= start,
            StockMovement.created_at < end,
            StockMovement.kind.in_([MovementKind.WRITE_OFF, MovementKind.COUNT, MovementKind.ADJUSTMENT]),
        )
    ):
        losses[kind] += Decimal(qty) * Decimal(unit_cost)

    # Valuation
    valuation = {"cost": Decimal(0), "mrp": Decimal(0), "items": 0}
    for b in db.scalars(
        select(Batch).where(Batch.company_id == company.id, Batch.quantity > 0, Batch.expiry > today)
    ):
        valuation["cost"] += Decimal(b.unit_cost) * b.quantity
        valuation["mrp"] += Decimal(b.unit_mrp) * b.quantity
        valuation["items"] += 1

    def ranked(d: dict, key="total", n=12):
        return sorted(
            (
                {"name": k, **{kk: money(vv) if isinstance(vv, Decimal) else vv for kk, vv in v.items()}}
                for k, v in d.items()
            ),
            key=lambda r: r[key],
            reverse=True,
        )[:n]

    gross_profit = gross - cost
    total_expenses = sum(expenses.values(), Decimal(0))
    return {
        "range": {"start": first, "end": today, "days": days},
        "summary": {
            "sales": money(gross),
            "bills": len(sales),
            "average_bill": money(gross / len(sales)) if sales else 0,
            "gross_profit": money(gross_profit),
            "margin_percent": money(gross_profit / gross * 100) if gross else 0,
            "discount": money(sum((s.discount for s in sales), Decimal(0))),
            "returns": money(Decimal(returns)),
            "expenses": money(total_expenses),
            "net_profit": money(gross_profit - total_expenses),
            "prescription_bills": rx_bills,
        },
        "by_day": [
            {"day": k, "total": money(v["total"]), "profit": money(v["profit"]), "bills": v["bills"]}
            for k, v in by_day.items()
        ],
        "by_method": [
            {"method": k, "total": money(v)} for k, v in sorted(by_method.items(), key=lambda x: -x[1])
        ],
        "by_cashier": ranked(by_cashier),
        "by_hour": [{"hour": h, "total": money(v)} for h, v in enumerate(by_hour)],
        "top_products": sorted(
            (
                {
                    "product_id": k,
                    **{kk: money(vv) if isinstance(vv, Decimal) else vv for kk, vv in v.items()},
                }
                for k, v in by_product.items()
            ),
            key=lambda r: r["total"],
            reverse=True,
        )[:15],
        "top_profit": sorted(
            (
                {
                    "product_id": k,
                    "product": v["product"],
                    "profit": money(v["profit"]),
                    "margin": money(v["profit"] / v["total"] * 100) if v["total"] else 0,
                }
                for k, v in by_product.items()
            ),
            key=lambda r: r["profit"],
            reverse=True,
        )[:10],
        "by_category": ranked(by_category),
        "by_manufacturer": ranked(by_maker, n=8),
        "expenses": [
            {"category": k, "amount": money(v)} for k, v in sorted(expenses.items(), key=lambda x: -x[1])
        ],
        "stock_losses": {k: money(v) for k, v in losses.items()},
        "valuation": {
            "cost": money(valuation["cost"]),
            "mrp": money(valuation["mrp"]),
            "batches": valuation["items"],
            "potential_margin": money(valuation["mrp"] - valuation["cost"]),
        },
    }


@router.get("/reports/dead-stock")
def dead(user: User = Depends(cost_roles), db: Session = Depends(get_db)):
    company = user.company
    rows = dead_stock(db, company, local_today(company))
    return [
        {
            "product_id": r["product"].id,
            "product": r["product"].display_name,
            "rack": r["product"].rack,
            "quantity": r["quantity"],
            "quantity_text": describe(r["product"], r["quantity"]),
            "value": r["value"],
            "last_sold": r["last_sold"],
        }
        for r in rows
    ]


@router.get("/generics-summary")
def generics_summary(user: User = Depends(staff), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Generic.id, Generic.name, Generic.category, func.count(Product.id))
        .outerjoin(Product, Product.generic_id == Generic.id)
        .where(Generic.company_id == user.company_id)
        .group_by(Generic.id)
        .order_by(Generic.name)
    )
    return [{"id": i, "name": n, "category": c, "brands": b} for i, n, c, b in rows]


@router.get("/audit")
def audit_log(user: User = Depends(require_roles(*OWNER)), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(AuditLog)
        .where(AuditLog.company_id == user.company_id)
        .order_by(AuditLog.created_at.desc())
        .limit(300)
    )
    return [
        {
            "id": a.id,
            "action": a.action,
            "entity": a.entity,
            "entity_id": a.entity_id,
            "details": a.details,
            "user": a.user.full_name if a.user else None,
            "ip": a.ip,
            "created_at": a.created_at,
        }
        for a in rows
    ]


@router.get("/notifications")
def notifications(user: User = Depends(require_roles(*CLINICAL)), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Notification)
        .where(Notification.company_id == user.company_id)
        .order_by(Notification.created_at.desc())
        .limit(200)
    )
    return [
        {
            "id": n.id,
            "kind": n.kind,
            "recipient": n.recipient,
            "subject": n.subject,
            "body": n.body,
            "status": n.status,
            "error": n.error,
            "created_at": n.created_at,
        }
        for n in rows
    ]
