"""Units, batches and the stock ledger.

All quantities are in units (the smallest thing sold). A product with pack_size 100 and strip_size 10
holds 100 tablets per box and 10 per strip.
"""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..models import Batch, Company, MovementKind, Product, StockMovement, User

CENT = Decimal("0.01")
UNIT_CHOICES = ("pack", "strip", "unit")


def money(value: Decimal | float | int) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def unit_multiplier(product: Product, unit: str) -> int:
    if unit == "pack":
        return max(product.pack_size, 1)
    if unit == "strip":
        if not product.strip_size:
            raise HTTPException(422, f"{product.brand} isn't sold by strip")
        return product.strip_size
    if unit == "unit":
        if not product.sell_loose and product.pack_size > 1:
            raise HTTPException(
                422,
                f"{product.brand} is sold only as a full {product.pack_label}",
            )
        return 1
    raise HTTPException(422, f"unknown unit {unit!r}")


def to_units(product: Product, quantity: int, unit: str) -> int:
    return quantity * unit_multiplier(product, unit)


def describe(product: Product, units: int) -> str:
    """3 boxes, 4 strips, 2 tablets  ->  '3 box · 4 strip · 2 tablet'."""
    if units == 0:
        return "0"
    sign = "-" if units < 0 else ""
    left = abs(units)
    parts: list[str] = []
    if product.pack_size > 1:
        packs, left = divmod(left, product.pack_size)
        if packs:
            parts.append(f"{packs} {product.pack_label}")
    if product.strip_size and product.strip_size > 1:
        strips, left = divmod(left, product.strip_size)
        if strips:
            parts.append(f"{strips} strip")
    if left or not parts:
        parts.append(f"{left} {product.unit_label if product.pack_size > 1 else product.pack_label}")
    return sign + " · ".join(parts)


def sellable_batches(db: Session, product_id: int, today: date) -> list[Batch]:
    """Batches that can be sold today, earliest expiry first (FEFO), locked against parallel sales."""
    query = (
        select(Batch)
        .where(Batch.product_id == product_id, Batch.quantity > 0, Batch.expiry > today)
        .order_by(Batch.expiry, Batch.id)
    )
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        query = query.with_for_update()
    return list(db.scalars(query))


def available_units(db: Session, product_id: int, today: date) -> int:
    return int(
        db.scalar(
            select(func.coalesce(func.sum(Batch.quantity), 0)).where(
                Batch.product_id == product_id, Batch.quantity > 0, Batch.expiry > today
            )
        )
        or 0
    )


@dataclass
class Allocation:
    batch: Batch
    quantity: int


def allocate_fefo(db: Session, product: Product, units: int, today: date) -> tuple[list[Allocation], int]:
    """Split a quantity across batches, the one that expires first first. Returns (allocations, shortfall)."""
    allocations: list[Allocation] = []
    left = units
    for batch in sellable_batches(db, product.id, today):
        if left == 0:
            break
        take = min(batch.quantity, left)
        allocations.append(Allocation(batch, take))
        left -= take
    return allocations, left


def move(
    db: Session,
    batch: Batch,
    quantity: int,
    kind: MovementKind,
    user: User | None,
    *,
    ref_type: str = "",
    ref_id: int | None = None,
    reason: str = "",
    allow_negative: bool = False,
) -> StockMovement:
    """The only way stock changes. Updates the batch atomically and writes the ledger row."""
    if quantity == 0:
        raise ValueError("a movement needs a non-zero quantity")
    db.flush()
    condition = [Batch.id == batch.id]
    if quantity < 0 and not allow_negative:
        condition.append(Batch.quantity >= -quantity)
    result = db.execute(
        update(Batch)
        .where(*condition)
        .values(quantity=Batch.quantity + quantity)
        .returning(Batch.quantity)
        .execution_options(synchronize_session=False)
    ).first()
    if result is None:
        db.refresh(batch)
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"only {describe(batch.product, batch.quantity)} left in batch {batch.batch_no}",
        )
    batch.quantity = result[0]
    movement = StockMovement(
        company_id=batch.company_id,
        product_id=batch.product_id,
        batch_id=batch.id,
        kind=kind,
        quantity=quantity,
        balance_after=batch.quantity,
        unit_cost=batch.unit_cost,
        ref_type=ref_type,
        ref_id=ref_id,
        reason=reason,
        user_id=user.id if user else None,
    )
    db.add(movement)
    return movement


def find_or_create_batch(
    db: Session, company: Company, product: Product, batch_no: str, expiry: date
) -> tuple[Batch, bool]:
    batch_no = batch_no.strip().upper()
    batch = db.scalar(select(Batch).where(Batch.product_id == product.id, Batch.batch_no == batch_no))
    if batch is not None:
        if batch.expiry != expiry:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"batch {batch_no} of {product.brand} is already recorded with expiry {batch.expiry:%m/%Y}",
            )
        return batch, False
    batch = Batch(company_id=company.id, product_id=product.id, batch_no=batch_no, expiry=expiry, quantity=0)
    db.add(batch)
    db.flush()
    return batch, True


def stock_by_product(db: Session, company_id: int, today: date) -> dict[int, dict[str, int]]:
    """{product_id: {"sellable": n, "expired": n}} for every product with stock."""
    rows = db.execute(
        select(Batch.product_id, Batch.expiry, func.sum(Batch.quantity))
        .where(Batch.company_id == company_id, Batch.quantity > 0)
        .group_by(Batch.product_id, Batch.expiry)
    )
    out: dict[int, dict[str, int]] = {}
    for product_id, expiry, qty in rows:
        entry = out.setdefault(product_id, {"sellable": 0, "expired": 0})
        entry["sellable" if expiry > today else "expired"] += int(qty)
    return out
