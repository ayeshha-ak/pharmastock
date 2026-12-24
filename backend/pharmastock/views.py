"""Turn rows into API responses, hiding cost and profit from roles that shouldn't see them."""

from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from .models import Batch, Product, Refill, Sale, StockMovement, User
from .schemas import BatchOut, MovementOut, ProductOut, RefillOut, SaleLineOut, SaleOut
from .security import SEES_COST
from .services.stock import describe, money


def sees_cost(user: User) -> bool:
    return user.role in SEES_COST


def batch_state(batch: Batch, today: date, near_days: int) -> str:
    if batch.expiry <= today:
        return "expired"
    if (batch.expiry - today).days <= near_days:
        return "near"
    return "fresh"


def batch_out(batch: Batch, user: User, today: date, near_days: int) -> BatchOut:
    return BatchOut(
        id=batch.id,
        batch_no=batch.batch_no,
        expiry=batch.expiry,
        quantity=batch.quantity,
        quantity_text=describe(batch.product, batch.quantity),
        unit_mrp=batch.unit_mrp,
        unit_cost=batch.unit_cost if sees_cost(user) else None,
        supplier=batch.supplier.name if batch.supplier else None,
        days_to_expiry=(batch.expiry - today).days,
        state=batch_state(batch, today, near_days),
    )


def low_point(product: Product, rate: float | None) -> int:
    if product.reorder_level is not None:
        return product.reorder_level
    if rate:
        return max(int(rate * 5), 1)
    return 0


def product_out(
    product: Product,
    user: User,
    today: date,
    near_days: int,
    *,
    rate: float | None = None,
    with_batches: bool = False,
) -> ProductOut:
    live = [b for b in product.batches if b.quantity > 0]
    fresh = [b for b in live if b.expiry > today]
    stock = sum(b.quantity for b in fresh)
    expired = sum(b.quantity for b in live if b.expiry <= today)
    point = low_point(product, rate)
    state = "out" if stock == 0 else ("low" if stock <= point else "ok")
    value = money(sum((Decimal(b.unit_cost) * b.quantity for b in fresh), Decimal(0)))
    return ProductOut(
        id=product.id,
        brand=product.brand,
        display_name=product.display_name,
        generic=product.generic.name if product.generic else "",
        generic_id=product.generic_id,
        caution=product.generic.caution if product.generic else "",
        strength=product.strength,
        form=product.form,
        manufacturer=product.manufacturer,
        barcode=product.barcode,
        rack=product.rack,
        schedule=product.schedule,
        cold_chain=product.cold_chain,
        unit_label=product.unit_label,
        pack_label=product.pack_label,
        pack_size=product.pack_size,
        strip_size=product.strip_size,
        sell_loose=product.sell_loose,
        pack_mrp=product.pack_mrp,
        unit_mrp=Decimal(product.unit_mrp).quantize(Decimal("0.01")),
        max_discount=product.max_discount,
        reorder_level=product.reorder_level,
        preferred_supplier_id=product.preferred_supplier_id,
        preferred_supplier=product.preferred_supplier.name if product.preferred_supplier else None,
        is_active=product.is_active,
        stock=stock,
        stock_text=describe(product, stock),
        expired_stock=expired,
        nearest_expiry=min((b.expiry for b in fresh), default=None),
        stock_value=value if sees_cost(user) else None,
        status=state,
        batches=[batch_out(b, user, today, near_days) for b in live] if with_batches else [],
    )


def movement_out(m: StockMovement, product: Product) -> MovementOut:
    return MovementOut(
        id=m.id,
        kind=m.kind,
        quantity=m.quantity,
        quantity_text=describe(product, m.quantity),
        balance_after=m.balance_after,
        batch_no=m.batch.batch_no if m.batch else None,
        ref_type=m.ref_type,
        ref_id=m.ref_id,
        reason=m.reason,
        user=m.user.full_name if m.user else None,
        created_at=m.created_at,
    )


def sale_out(sale: Sale, user: User, db: Session | None = None) -> SaleOut:
    returned = sum(
        (line.total * line.returned / line.quantity for line in sale.lines if line.returned), Decimal(0)
    )
    profit = money(sale.total - sale.cost) if sees_cost(user) else None
    return SaleOut(
        id=sale.id,
        number=sale.number,
        client_ref=sale.client_ref,
        status=sale.status,
        customer_id=sale.customer_id,
        customer=sale.customer.full_name if sale.customer else None,
        cashier=sale.cashier.full_name if sale.cashier else None,
        subtotal=sale.subtotal,
        discount=sale.discount,
        total=sale.total,
        profit=profit,
        payment_method=sale.payment_method,
        tendered=sale.tendered,
        change=money(max(Decimal(sale.tendered) - Decimal(sale.total), Decimal(0))),
        patient_name=sale.patient_name,
        doctor_name=sale.doctor_name,
        prescription_ref=sale.prescription_ref,
        offline=sale.offline,
        sold_at=sale.sold_at,
        void_reason=sale.void_reason,
        returned_amount=money(returned),
        lines=[
            SaleLineOut(
                id=line.id,
                product_id=line.product_id,
                product=line.product.display_name,
                batch_no=line.batch.batch_no if line.batch else None,
                expiry=line.batch.expiry if line.batch else None,
                quantity=line.quantity,
                quantity_text=describe(line.product, line.quantity),
                unit_price=line.unit_price,
                discount=line.discount,
                total=line.total,
                returned=line.returned,
                needs_review=line.needs_review,
                review_note=line.review_note,
                schedule=line.product.schedule,
            )
            for line in sale.lines
        ],
    )


def refill_out(r: Refill, in_stock: bool) -> RefillOut:
    return RefillOut(
        id=r.id,
        customer_id=r.customer_id,
        customer=r.customer.full_name,
        phone=r.customer.phone,
        product_id=r.product_id,
        product=r.product.display_name,
        quantity=r.quantity,
        quantity_text=describe(r.product, r.quantity),
        every_days=r.every_days,
        next_due=r.next_due,
        last_contacted_at=r.last_contacted_at,
        is_active=r.is_active,
        in_stock=in_stock,
    )
