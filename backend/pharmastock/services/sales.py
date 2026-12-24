"""Counter sales: FEFO allocation, discounts, prescription rules, udhaar, offline bills and returns."""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..models import (
    Company,
    Customer,
    CustomerPayment,
    MovementKind,
    PayMethod,
    Product,
    Role,
    Sale,
    SaleLine,
    SaleReturn,
    SaleStatus,
    Schedule,
    ShortItem,
    ShortStatus,
    User,
)
from .stock import allocate_fefo, describe, money, move, to_units


def next_number(db: Session, company: Company, field: str, prefix: str, width: int = 6) -> str:
    """Atomic per-company counter, so two counters never print the same bill number."""
    column = getattr(Company, field)
    value = db.execute(
        update(Company).where(Company.id == company.id).values({column: column + 1}).returning(column)
    ).scalar_one()
    setattr(company, field, value)
    return f"{prefix}-{value:0{width}d}"


def pct(value: Decimal) -> str:
    return format(Decimal(value).normalize(), "f")


@dataclass
class LineRequest:
    product: Product
    quantity: int
    unit: str
    discount_percent: Decimal


def max_discount_for(user: User, company: Company, product: Product) -> Decimal:
    limit = company.cashier_max_discount if user.role == Role.CASHIER else company.staff_max_discount
    if user.role == Role.OWNER:
        limit = Decimal(100)
    if product.max_discount is not None:
        limit = min(limit, product.max_discount)
    return Decimal(limit)


def customer_balance(db: Session, customer: Customer, exclude_sale_id: int | None = None) -> Decimal:
    credit = db.scalar(
        select(func.coalesce(func.sum(Sale.total), 0)).where(
            Sale.customer_id == customer.id,
            Sale.status == SaleStatus.COMPLETED,
            Sale.payment_method == PayMethod.CREDIT,
            Sale.id != (exclude_sale_id or 0),
        )
    )
    refunds = db.scalar(
        select(func.coalesce(func.sum(SaleReturn.refund), 0))
        .join(Sale, Sale.id == SaleReturn.sale_id)
        .where(Sale.customer_id == customer.id, SaleReturn.method == PayMethod.CREDIT)
    )
    paid = db.scalar(
        select(func.coalesce(func.sum(CustomerPayment.amount), 0)).where(
            CustomerPayment.customer_id == customer.id
        )
    )
    return money(Decimal(credit) - Decimal(refunds) - Decimal(paid))


def create_sale(
    db: Session,
    company: Company,
    user: User,
    *,
    client_ref: str,
    lines: list[LineRequest],
    today: date,
    payment_method: str,
    tendered: Decimal,
    customer: Customer | None,
    patient_name: str,
    doctor_name: str,
    prescription_ref: str,
    offline: bool,
    sold_at: datetime,
    allow_expired_override: bool = False,
) -> tuple[Sale, bool]:
    """Returns (sale, created). Sending the same client_ref twice returns the first sale unchanged."""
    existing = db.scalar(select(Sale).where(Sale.company_id == company.id, Sale.client_ref == client_ref))
    if existing is not None:
        return existing, False
    if not lines:
        raise HTTPException(422, "the bill is empty")

    schedules = {line.product.schedule for line in lines}
    if Schedule.CONTROLLED in schedules and user.role not in (Role.OWNER, Role.PHARMACIST):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "controlled medicines must be sold by the pharmacist")
    if schedules & {Schedule.RX, Schedule.CONTROLLED} and not doctor_name.strip():
        raise HTTPException(
            422,
            "this bill has prescription medicines: enter the doctor's name",
        )
    if Schedule.CONTROLLED in schedules and not (patient_name.strip() and prescription_ref.strip()):
        raise HTTPException(
            422,
            "controlled medicines need the patient's name and the prescription number for the register",
        )
    if payment_method == PayMethod.CREDIT and customer is None:
        raise HTTPException(422, "choose the customer for an udhaar sale")

    sale = Sale(
        company_id=company.id,
        number=next_number(db, company, "sale_seq", "INV"),
        client_ref=client_ref,
        customer_id=customer.id if customer else None,
        cashier_id=user.id,
        payment_method=payment_method,
        patient_name=patient_name.strip(),
        doctor_name=doctor_name.strip(),
        prescription_ref=prescription_ref.strip(),
        approved_by_id=user.id if schedules & {Schedule.RX, Schedule.CONTROLLED} else None,
        offline=offline,
        sold_at=sold_at,
    )
    db.add(sale)
    db.flush()

    subtotal = discount = cost = Decimal(0)
    for req in lines:
        product = req.product
        if req.quantity <= 0:
            raise HTTPException(422, "quantities must be positive")
        limit = max_discount_for(user, company, product)
        if req.discount_percent > limit:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                f"the most discount you can give on {product.brand} is {pct(limit)}%",
            )
        units = to_units(product, req.quantity, req.unit)
        allocations, shortfall = allocate_fefo(db, product, units, today)
        if shortfall and not offline:
            have = units - shortfall
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"only {describe(product, have)} of {product.display_name} in stock",
            )
        for alloc in allocations:
            batch = alloc.batch
            gross = money(batch.unit_mrp * alloc.quantity)
            off = money(gross * req.discount_percent / 100)
            sale.lines.append(
                SaleLine(
                    product_id=product.id,
                    batch_id=batch.id,
                    quantity=alloc.quantity,
                    unit_price=batch.unit_mrp,
                    discount=off,
                    total=gross - off,
                    unit_cost=batch.unit_cost,
                )
            )
            db.flush()
            move(db, batch, -alloc.quantity, MovementKind.SALE, user, ref_type="sale", ref_id=sale.id)
            subtotal += gross
            discount += off
            cost += money(batch.unit_cost * alloc.quantity)
        if shortfall:
            # The medicine left the shop while we were offline; keep the bill and flag it for a stock check.
            gross = money(product.unit_mrp * shortfall)
            off = money(gross * req.discount_percent / 100)
            sale.lines.append(
                SaleLine(
                    product_id=product.id,
                    batch_id=None,
                    quantity=shortfall,
                    unit_price=product.unit_mrp,
                    discount=off,
                    total=gross - off,
                    needs_review=True,
                    review_note="sold offline when no stock was recorded",
                )
            )
            subtotal += gross
            discount += off

    sale.subtotal, sale.discount, sale.total, sale.cost = (
        money(subtotal),
        money(discount),
        money(subtotal - discount),
        money(cost),
    )
    if payment_method == PayMethod.CASH:
        if tendered and tendered < sale.total:
            raise HTTPException(422, "cash received is less than the total")
        sale.tendered = money(tendered or sale.total)
    else:
        sale.tendered = sale.total
    if payment_method == PayMethod.CREDIT and customer is not None and not offline:
        balance = customer_balance(db, customer, exclude_sale_id=sale.id)
        if customer.credit_limit <= 0 or balance + sale.total > customer.credit_limit:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"udhaar limit reached: {customer.full_name} owes {company.currency} {balance:,.0f} "
                f"and the limit is {company.currency} {customer.credit_limit:,.0f}",
            )
    # A medicine on the short book that is now sold to someone closes nothing; arrivals close it.
    return sale, True


def void_sale(db: Session, sale: Sale, user: User, reason: str) -> None:
    if sale.status != SaleStatus.COMPLETED:
        raise HTTPException(status.HTTP_409_CONFLICT, "this bill is already voided")
    if any(line.returned for line in sale.lines):
        raise HTTPException(status.HTTP_409_CONFLICT, "part of this bill was returned; use a return instead")
    for line in sale.lines:
        if line.batch is not None:
            move(
                db,
                line.batch,
                line.quantity,
                MovementKind.SALE_RETURN,
                user,
                ref_type="void",
                ref_id=sale.id,
                reason=reason,
            )
    sale.status = SaleStatus.VOIDED
    sale.void_reason = reason


def return_items(
    db: Session,
    company: Company,
    sale: Sale,
    user: User,
    items: list[tuple[int, int]],
    reason: str,
    restock: bool,
    today: date,
) -> SaleReturn:
    """items: [(sale_line_id, units)]. Restocked items go back into the same batch."""
    if sale.status != SaleStatus.COMPLETED:
        raise HTTPException(status.HTTP_409_CONFLICT, "voided bills can't be returned")
    by_id = {line.id: line for line in sale.lines}
    record = SaleReturn(
        company_id=company.id,
        number=next_number(db, company, "return_seq", "RTN", 5),
        sale_id=sale.id,
        reason=reason,
        restocked=restock,
        method=PayMethod.CREDIT if sale.payment_method == PayMethod.CREDIT else PayMethod.CASH,
        created_by_id=user.id,
    )
    db.add(record)
    db.flush()
    refund = Decimal(0)
    stored = []
    for line_id, qty in items:
        line = by_id.get(line_id)
        if line is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "that item isn't on this bill")
        if qty <= 0 or qty > line.quantity - line.returned:
            raise HTTPException(
                422,
                f"you can return at most {line.quantity - line.returned} of {line.product.brand}",
            )
        amount = money(line.total * qty / line.quantity)
        line.returned += qty
        refund += amount
        stored.append({"sale_line_id": line.id, "quantity": qty, "amount": str(amount)})
        if line.batch is not None:
            kind = MovementKind.SALE_RETURN
            move(db, line.batch, qty, kind, user, ref_type="return", ref_id=record.id, reason=reason)
            if not restock or line.batch.expiry <= today:
                move(
                    db,
                    line.batch,
                    -qty,
                    MovementKind.WRITE_OFF,
                    user,
                    ref_type="return",
                    ref_id=record.id,
                    reason="returned item not fit for resale",
                )
    record.refund = money(refund)
    record.items = stored
    return record


def close_shorts_for(db: Session, company_id: int, product_id: int, now: datetime) -> int:
    """When stock of a product arrives, mark its open short-book requests as arrived."""
    items = db.scalars(
        select(ShortItem).where(
            ShortItem.company_id == company_id,
            ShortItem.product_id == product_id,
            ShortItem.status.in_([ShortStatus.OPEN, ShortStatus.ORDERED]),
        )
    ).all()
    for item in items:
        item.status = ShortStatus.ARRIVED
        item.closed_at = now
    return len(items)
