"""Distributor invoices: draft, receive (batch + expiry), post."""

from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..deps import audit, get_owned
from ..models import Product, Purchase, PurchaseLine, PurchaseStatus, Supplier, User
from ..schemas import FromSuggestionsIn, PurchaseIn
from ..security import STOCK, require_roles
from ..services.finance import local_today
from ..services.purchasing import effective_unit_cost, line_amount, post_purchase, purchase_totals
from ..services.sales import next_number

router = APIRouter(prefix="/api/purchases", tags=["purchases"])
stock_team = require_roles(*STOCK)


def _load(db: Session, purchase_id: int, company_id: int) -> Purchase:
    purchase = db.scalar(
        select(Purchase)
        .options(selectinload(Purchase.lines).joinedload(PurchaseLine.product))
        .where(Purchase.id == purchase_id, Purchase.company_id == company_id)
    )
    if purchase is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "purchase not found")
    return purchase


def purchase_out(p: Purchase) -> dict:
    totals = purchase_totals(p)
    factor = (totals["total"] / totals["subtotal"]) if totals["subtotal"] else Decimal(1)
    return {
        "id": p.id,
        "number": p.number,
        "status": p.status,
        "supplier_id": p.supplier_id,
        "supplier": p.supplier.name,
        "supplier_invoice_no": p.supplier_invoice_no,
        "invoice_date": p.invoice_date,
        "due_date": p.due_date,
        "extra_discount": p.extra_discount,
        "tax": p.tax,
        "notes": p.notes,
        "created_at": p.created_at,
        "posted_at": p.posted_at,
        **totals,
        "lines": [
            {
                "id": line.id,
                "product_id": line.product_id,
                "product": line.product.display_name,
                "pack_label": line.product.pack_label,
                "pack_size": line.product.pack_size,
                "batch_no": line.batch_no,
                "expiry": line.expiry,
                "packs": line.packs,
                "bonus_packs": line.bonus_packs,
                "pack_price": line.pack_price,
                "discount_percent": line.discount_percent,
                "pack_mrp": line.pack_mrp,
                "amount": line_amount(line),
                "unit_cost": effective_unit_cost(line, factor),
                "unit_mrp": (Decimal(line.pack_mrp) / max(line.product.pack_size, 1)).quantize(
                    Decimal("0.01")
                ),
            }
            for line in p.lines
        ],
    }


def _fill(db: Session, purchase: Purchase, data: PurchaseIn, company_id: int) -> None:
    supplier = get_owned(db, Supplier, data.supplier_id, company_id)
    purchase.supplier_id = supplier.id
    purchase.supplier = supplier
    purchase.supplier_invoice_no = data.supplier_invoice_no
    purchase.invoice_date = data.invoice_date or purchase.invoice_date
    purchase.due_date = data.due_date
    purchase.extra_discount = data.extra_discount
    purchase.tax = data.tax
    purchase.notes = data.notes
    purchase.lines.clear()
    db.flush()
    for i, line in enumerate(data.lines):
        product = get_owned(db, Product, line.product_id, company_id)
        purchase.lines.append(
            PurchaseLine(
                product_id=product.id,
                product=product,
                position=i,
                batch_no=line.batch_no.upper(),
                expiry=line.expiry,
                packs=line.packs,
                bonus_packs=line.bonus_packs,
                pack_price=line.pack_price,
                discount_percent=line.discount_percent,
                pack_mrp=line.pack_mrp or product.pack_mrp,
            )
        )
    purchase.total = purchase_totals(purchase)["total"]


@router.get("")
def list_purchases(status_filter: str = "", user: User = Depends(stock_team), db: Session = Depends(get_db)):
    query = (
        select(Purchase)
        .options(selectinload(Purchase.lines).joinedload(PurchaseLine.product))
        .where(Purchase.company_id == user.company_id)
        .order_by(Purchase.created_at.desc())
        .limit(300)
    )
    if status_filter in (PurchaseStatus.DRAFT, PurchaseStatus.POSTED):
        query = query.where(Purchase.status == status_filter)
    return [purchase_out(p) for p in db.scalars(query).unique()]


@router.post("", status_code=201)
def create_purchase(
    data: PurchaseIn, request: Request, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    company = user.company
    purchase = Purchase(
        company_id=company.id,
        number=next_number(db, company, "purchase_seq", "PUR", 5),
        invoice_date=data.invoice_date or local_today(company),
        created_by_id=user.id,
        supplier_id=data.supplier_id,
    )
    db.add(purchase)
    _fill(db, purchase, data, company.id)
    db.flush()
    audit(db, user, company.id, "purchase.created", "purchase", purchase.id, request=request)
    db.commit()
    return purchase_out(_load(db, purchase.id, company.id))


@router.post("/from-suggestions", status_code=201)
def from_suggestions(
    data: FromSuggestionsIn, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    """Turn the order list for one distributor into a draft purchase to fill in when the goods arrive."""
    lines = []
    for item in data.items:
        try:
            product_id, packs = int(item["product_id"]), int(item.get("packs", 1))
        except (KeyError, TypeError, ValueError):
            raise HTTPException(422, "each item needs product_id and packs") from None
        if packs > 0:
            lines.append({"product_id": product_id, "packs": packs})
    if not lines:
        raise HTTPException(422, "nothing to order")
    return create_purchase(
        PurchaseIn(supplier_id=data.supplier_id, notes="Created from the order list", lines=lines),
        None,
        user,
        db,
    )


@router.get("/{purchase_id}")
def get_purchase(purchase_id: int, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    return purchase_out(_load(db, purchase_id, user.company_id))


@router.put("/{purchase_id}")
def update_purchase(
    purchase_id: int, data: PurchaseIn, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    purchase = _load(db, purchase_id, user.company_id)
    if purchase.status != PurchaseStatus.DRAFT:
        raise HTTPException(status.HTTP_409_CONFLICT, "posted purchases can't be changed")
    _fill(db, purchase, data, user.company_id)
    db.commit()
    return purchase_out(_load(db, purchase_id, user.company_id))


@router.post("/{purchase_id}/post")
def post(purchase_id: int, request: Request, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    company = user.company
    purchase = _load(db, purchase_id, company.id)
    warnings = post_purchase(db, company, purchase, user, local_today(company))
    audit(
        db,
        user,
        company.id,
        "purchase.posted",
        "purchase",
        purchase.id,
        {"total": str(purchase.total), "lines": len(purchase.lines)},
        request,
    )
    db.commit()
    return {"purchase": purchase_out(_load(db, purchase_id, company.id)), "warnings": warnings}


@router.delete("/{purchase_id}", status_code=204)
def delete_draft(purchase_id: int, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    purchase = _load(db, purchase_id, user.company_id)
    if purchase.status != PurchaseStatus.DRAFT:
        raise HTTPException(status.HTTP_409_CONFLICT, "posted purchases can't be deleted")
    db.delete(purchase)
    db.commit()
