"""Forecasts from sales history: expiry risk, what to order, and what isn't moving."""

import math
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    Batch,
    Company,
    Product,
    Purchase,
    PurchaseLine,
    PurchaseStatus,
    Sale,
    SaleLine,
    SaleStatus,
    ShortItem,
    ShortStatus,
    Supplier,
)
from .stock import money, stock_by_product

RATE_WINDOW_DAYS = 60


def day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=UTC)


def daily_rates(
    db: Session, company_id: int, today: date, window: int = RATE_WINDOW_DAYS
) -> dict[int, float]:
    """Average units sold per day for each product over the last `window` days (net of returns)."""
    since = day_start(today - timedelta(days=window))
    rows = db.execute(
        select(SaleLine.product_id, func.sum(SaleLine.quantity - SaleLine.returned))
        .join(Sale)
        .where(Sale.company_id == company_id, Sale.status == SaleStatus.COMPLETED, Sale.sold_at >= since)
        .group_by(SaleLine.product_id)
    )
    return {pid: max(float(qty or 0), 0) / window for pid, qty in rows}


def return_deadline(batch: Batch, supplier: Supplier | None) -> date:
    cutoff = supplier.return_cutoff_days if supplier else 30
    return batch.expiry - timedelta(days=cutoff)


@dataclass
class RiskRow:
    batch: Batch
    deadline: date
    at_risk: int
    value: Decimal
    level: str  # expired | return_now | discount | watch
    rate: float


def expiry_risk(db: Session, company: Company, today: date, horizon_days: int = 365) -> list[RiskRow]:
    """For every batch, how much will still be on the shelf when the distributor stops taking it back.

    Sales are assumed to continue at the recent daily rate and to use batches in expiry order, so stock in
    earlier batches is sold first.
    """
    rates = daily_rates(db, company.id, today)
    batches = db.scalars(
        select(Batch)
        .where(
            Batch.company_id == company.id,
            Batch.quantity > 0,
            Batch.expiry <= today + timedelta(days=horizon_days),
        )
        .order_by(Batch.product_id, Batch.expiry, Batch.id)
    ).all()
    # Earlier stock (including batches beyond the horizon doesn't matter: they expire later)
    rows: list[RiskRow] = []
    ahead: dict[int, int] = defaultdict(int)  # units in earlier, still sellable batches of the product
    for batch in batches:
        rate = rates.get(batch.product_id, 0.0)
        supplier = batch.supplier or batch.product.preferred_supplier
        deadline = return_deadline(batch, supplier)
        if batch.expiry <= today:
            rows.append(
                RiskRow(
                    batch, deadline, batch.quantity, money(batch.quantity * batch.unit_cost), "expired", rate
                )
            )
            continue
        days_left = max((deadline - today).days, 0)
        will_sell = rate * days_left - ahead[batch.product_id]
        at_risk = batch.quantity - max(0, min(batch.quantity, math.floor(max(will_sell, 0))))
        ahead[batch.product_id] += batch.quantity
        if at_risk <= 0:
            continue
        if deadline <= today + timedelta(days=30):
            level = "return_now"
        elif deadline <= today + timedelta(days=company.near_expiry_days):
            level = "discount"
        else:
            level = "watch"
        rows.append(RiskRow(batch, deadline, at_risk, money(at_risk * batch.unit_cost), level, rate))
    order = {"expired": 0, "return_now": 1, "discount": 2, "watch": 3}
    rows.sort(key=lambda r: (order[r.level], r.deadline))
    return rows


@dataclass
class Suggestion:
    product: Product
    on_hand: int
    on_order: int
    rate: float
    reorder_point: int
    suggested_units: int
    suggested_packs: int
    short_requests: int
    reasons: list[str] = field(default_factory=list)


def on_order_units(db: Session, company_id: int) -> dict[int, int]:
    rows = db.execute(
        select(PurchaseLine.product_id, PurchaseLine.packs + PurchaseLine.bonus_packs, Product.pack_size)
        .join(Purchase)
        .join(Product, Product.id == PurchaseLine.product_id)
        .where(Purchase.company_id == company_id, Purchase.status == PurchaseStatus.DRAFT)
    )
    out: dict[int, int] = defaultdict(int)
    for pid, packs, size in rows:
        out[pid] += int(packs or 0) * max(size, 1)
    return out


def reorder_suggestions(db: Session, company: Company, today: date) -> list[Suggestion]:
    """What to buy: enough to cover lead time plus `cover_days`, minus what is on the shelf or on order.

    Products the short book asked for are always included, even without sales history.
    """
    rates = daily_rates(db, company.id, today)
    stock = stock_by_product(db, company.id, today)
    ordered = on_order_units(db, company.id)
    shorts: dict[int, int] = defaultdict(int)
    for pid, qty in db.execute(
        select(ShortItem.product_id, func.sum(ShortItem.quantity))
        .where(
            ShortItem.company_id == company.id,
            ShortItem.status == ShortStatus.OPEN,
            ShortItem.product_id.is_not(None),
        )
        .group_by(ShortItem.product_id)
    ):
        shorts[pid] = int(qty)
    products = db.scalars(
        select(Product).where(Product.company_id == company.id, Product.is_active.is_(True))
    ).all()
    out: list[Suggestion] = []
    for p in products:
        rate = rates.get(p.id, 0.0)
        on_hand = stock.get(p.id, {}).get("sellable", 0)
        on_order = ordered.get(p.id, 0)
        lead = p.preferred_supplier.lead_time_days if p.preferred_supplier else 2
        point = p.reorder_level if p.reorder_level is not None else math.ceil(rate * (lead + 3))
        target = math.ceil(rate * (lead + company.cover_days))
        reasons: list[str] = []
        need = 0
        if rate > 0 and on_hand + on_order <= point:
            need = target - on_hand - on_order
            reasons.append("below reorder point" if on_hand else "out of stock")
        elif p.reorder_level is not None and on_hand + on_order <= p.reorder_level:
            need = max(p.reorder_level * 2 - on_hand - on_order, 1)
            reasons.append("below minimum")
        if shorts.get(p.id):
            need = max(need, shorts[p.id] - on_hand - on_order, shorts[p.id] if on_hand == 0 else 0)
            reasons.append(f"customers asked for {shorts[p.id]}")
        if need <= 0:
            continue
        packs = math.ceil(need / max(p.pack_size, 1))
        out.append(Suggestion(p, on_hand, on_order, rate, point, need, packs, shorts.get(p.id, 0), reasons))
    out.sort(
        key=lambda s: (
            s.product.preferred_supplier.name if s.product.preferred_supplier else "~",
            s.product.brand,
        )
    )
    return out


def dead_stock(db: Session, company: Company, today: date) -> list[dict]:
    """Products with stock that haven't sold for `dead_stock_days` (money sitting on the shelf)."""
    since = day_start(today - timedelta(days=company.dead_stock_days))
    sold = set(
        db.scalars(
            select(SaleLine.product_id)
            .join(Sale)
            .where(Sale.company_id == company.id, Sale.status == SaleStatus.COMPLETED, Sale.sold_at >= since)
            .distinct()
        )
    )
    last_sold = dict(
        db.execute(
            select(SaleLine.product_id, func.max(Sale.sold_at))
            .join(Sale)
            .where(Sale.company_id == company.id, Sale.status == SaleStatus.COMPLETED)
            .group_by(SaleLine.product_id)
        ).all()
    )
    rows = db.execute(
        select(Product, func.sum(Batch.quantity), func.sum(Batch.quantity * Batch.unit_cost))
        .join(Batch, Batch.product_id == Product.id)
        .where(Product.company_id == company.id, Batch.quantity > 0, Batch.expiry > today)
        .group_by(Product.id)
    ).all()
    out = []
    for product, qty, value in rows:
        if product.id in sold:
            continue
        # Stock received recently hasn't had time to sell yet
        first_in = min((b.received_at for b in product.batches if b.quantity > 0), default=None)
        if first_in and first_in > since:
            continue
        out.append(
            {
                "product": product,
                "quantity": int(qty),
                "value": money(value or 0),
                "last_sold": last_sold.get(product.id),
            }
        )
    out.sort(key=lambda r: r["value"], reverse=True)
    return out
