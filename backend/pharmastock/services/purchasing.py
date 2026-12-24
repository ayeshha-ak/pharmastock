"""Purchases, supplier balances and returns to suppliers."""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import utcnow
from ..models import (
    ClaimStatus,
    Company,
    MovementKind,
    Purchase,
    PurchaseLine,
    PurchaseStatus,
    ReturnClaim,
    Supplier,
    SupplierPayment,
    User,
)
from .sales import close_shorts_for
from .stock import find_or_create_batch, money, move


def line_amount(line: PurchaseLine) -> Decimal:
    gross = Decimal(line.pack_price) * line.packs
    return money(gross - gross * Decimal(line.discount_percent) / 100)


def effective_unit_cost(line: PurchaseLine, invoice_factor: Decimal) -> Decimal:
    """Cost of one unit after the line discount, the invoice discount/tax and the free bonus packs."""
    units = (line.packs + line.bonus_packs) * max(line.product.pack_size, 1)
    if units == 0:
        return Decimal(0)
    return (line_amount(line) * invoice_factor / units).quantize(Decimal("0.0001"))


def purchase_totals(purchase: Purchase) -> dict[str, Decimal]:
    subtotal = sum((line_amount(line) for line in purchase.lines), Decimal(0))
    total = money(subtotal - Decimal(purchase.extra_discount) + Decimal(purchase.tax))
    bonus_value = sum((Decimal(line.pack_price) * line.bonus_packs for line in purchase.lines), Decimal(0))
    mrp_value = sum(
        (Decimal(line.pack_mrp) * (line.packs + line.bonus_packs) for line in purchase.lines), Decimal(0)
    )
    margin = money((mrp_value - total) / mrp_value * 100) if mrp_value else Decimal(0)
    return {
        "subtotal": money(subtotal),
        "total": total,
        "bonus_value": money(bonus_value),
        "mrp_value": money(mrp_value),
        "margin_percent": margin,
    }


def post_purchase(db: Session, company: Company, purchase: Purchase, user: User, today: date) -> list[str]:
    """Add the stock. Returns warnings (price changes, short expiry) for the person receiving."""
    if purchase.status != PurchaseStatus.DRAFT:
        raise HTTPException(status.HTTP_409_CONFLICT, "this purchase is already posted")
    if not purchase.lines:
        raise HTTPException(422, "add at least one item")
    warnings: list[str] = []
    totals = purchase_totals(purchase)
    subtotal = totals["subtotal"]
    factor = (totals["total"] / subtotal) if subtotal else Decimal(1)
    seen: set[tuple[int, str]] = set()
    for line in purchase.lines:
        product = line.product
        if not line.batch_no.strip() or line.expiry is None:
            raise HTTPException(422, f"enter the batch number and expiry for {product.brand}")
        if line.packs + line.bonus_packs <= 0:
            raise HTTPException(422, f"enter a quantity for {product.brand}")
        if line.expiry <= today:
            raise HTTPException(
                422,
                f"{product.brand} batch {line.batch_no} is already expired",
            )
        key = (product.id, line.batch_no.strip().upper())
        if key in seen:
            raise HTTPException(422, f"{product.brand} batch {line.batch_no} is listed twice")
        seen.add(key)
        if line.expiry < today + timedelta(days=180):
            warnings.append(f"{product.brand} batch {line.batch_no} expires {line.expiry:%b %Y}: short dated")
        if line.pack_mrp and product.pack_mrp and Decimal(line.pack_mrp) != Decimal(product.pack_mrp):
            warnings.append(
                f"{product.brand}: printed price changed from {product.pack_mrp:,.2f} to {line.pack_mrp:,.2f}"
            )
        batch, created = find_or_create_batch(db, company, product, line.batch_no, line.expiry)
        unit_cost = effective_unit_cost(line, factor)
        units = (line.packs + line.bonus_packs) * max(product.pack_size, 1)
        if created or batch.quantity == 0:
            batch.unit_cost = unit_cost
        else:  # weighted average when the same batch arrives again
            batch.unit_cost = (
                (Decimal(batch.unit_cost) * batch.quantity + unit_cost * units) / (batch.quantity + units)
            ).quantize(Decimal("0.0001"))
        mrp = Decimal(line.pack_mrp or product.pack_mrp)
        batch.unit_mrp = (mrp / max(product.pack_size, 1)).quantize(Decimal("0.0001"))
        batch.supplier_id = purchase.supplier_id
        line.batch_id = batch.id
        move(db, batch, units, MovementKind.PURCHASE, user, ref_type="purchase", ref_id=purchase.id)
        if line.pack_mrp:
            product.pack_mrp = line.pack_mrp
        if product.preferred_supplier_id is None:
            product.preferred_supplier_id = purchase.supplier_id
        closed = close_shorts_for(db, company.id, product.id, utcnow())
        if closed:
            warnings.append(
                f"{product.brand} arrived: {closed} customer request(s) on the short book can be called"
            )
    purchase.total = totals["total"]
    purchase.status = PurchaseStatus.POSTED
    purchase.posted_at = utcnow()
    if purchase.due_date is None:
        purchase.due_date = purchase.invoice_date + timedelta(days=purchase.supplier.credit_days)
    return warnings


def supplier_balances(db: Session, company_id: int) -> dict[int, dict[str, Decimal]]:
    """{supplier_id: {"billed", "paid", "credited", "balance"}}"""
    out: dict[int, dict[str, Decimal]] = defaultdict(
        lambda: {"billed": Decimal(0), "paid": Decimal(0), "credited": Decimal(0), "balance": Decimal(0)}
    )
    for sid, total in db.execute(
        select(Purchase.supplier_id, func.sum(Purchase.total))
        .where(Purchase.company_id == company_id, Purchase.status == PurchaseStatus.POSTED)
        .group_by(Purchase.supplier_id)
    ):
        out[sid]["billed"] = Decimal(total or 0)
    for sid, total in db.execute(
        select(SupplierPayment.supplier_id, func.sum(SupplierPayment.amount))
        .where(SupplierPayment.company_id == company_id)
        .group_by(SupplierPayment.supplier_id)
    ):
        out[sid]["paid"] = Decimal(total or 0)
    for sid, total in db.execute(
        select(ReturnClaim.supplier_id, func.sum(ReturnClaim.credited_amount))
        .where(ReturnClaim.company_id == company_id, ReturnClaim.status == ClaimStatus.CREDITED)
        .group_by(ReturnClaim.supplier_id)
    ):
        out[sid]["credited"] = Decimal(total or 0)
    for row in out.values():
        row["balance"] = money(row["billed"] - row["paid"] - row["credited"])
    return out


def supplier_due_soon(db: Session, supplier: Supplier, today: date, days: int = 7) -> Decimal:
    """Unpaid amount on invoices due within `days`, paying the oldest invoices first."""
    balances = supplier_balances(db, supplier.company_id).get(supplier.id)
    if not balances or balances["balance"] <= 0:
        return Decimal(0)
    paid = balances["paid"] + balances["credited"]
    due = Decimal(0)
    for purchase in db.scalars(
        select(Purchase)
        .where(Purchase.supplier_id == supplier.id, Purchase.status == PurchaseStatus.POSTED)
        .order_by(Purchase.due_date, Purchase.id)
    ):
        amount = Decimal(purchase.total)
        covered = min(paid, amount)
        paid -= covered
        if amount - covered > 0 and purchase.due_date and purchase.due_date <= today + timedelta(days=days):
            due += amount - covered
    return money(due)


def send_claim(db: Session, claim: ReturnClaim, user: User) -> None:
    """Take the stock out of the shop and mark the claim as sent to the distributor."""
    if claim.status != ClaimStatus.DRAFT:
        raise HTTPException(status.HTTP_409_CONFLICT, "only a draft claim can be sent")
    if not claim.lines:
        raise HTTPException(422, "add items to the claim first")
    value = Decimal(0)
    for line in claim.lines:
        move(
            db,
            line.batch,
            -line.quantity,
            MovementKind.SUPPLIER_RETURN,
            user,
            ref_type="claim",
            ref_id=claim.id,
            reason=f"returned to {claim.supplier.name}",
        )
        line.unit_cost = line.batch.unit_cost
        value += Decimal(line.batch.unit_cost) * line.quantity
    claim.value = money(value)
    claim.status = ClaimStatus.SENT
    claim.sent_at = utcnow()
