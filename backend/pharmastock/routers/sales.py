"""The counter: bills, offline sync, voids, returns and receipts."""

from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db, utcnow
from ..deps import audit, get_owned
from ..models import Customer, Product, Refill, Sale, SaleLine, SaleStatus, User
from ..schemas import ResolveIn, ReturnIn, SaleIn, SaleOut, SyncIn, VoidIn
from ..security import CLINICAL, COUNTER, require_roles
from ..services import pdf
from ..services.finance import day_bounds, local_today
from ..services.sales import LineRequest, create_sale, return_items, void_sale
from ..views import sale_out

router = APIRouter(prefix="/api", tags=["sales"])
counter = require_roles(*COUNTER)
clinical = require_roles(*CLINICAL)


def _load(db: Session, sale_id: int, company_id: int) -> Sale:
    sale = db.scalar(
        select(Sale)
        .options(selectinload(Sale.lines))
        .where(Sale.id == sale_id, Sale.company_id == company_id)
    )
    if sale is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "bill not found")
    return sale


def _advance_refills(db: Session, sale: Sale, today: date) -> None:
    """Buying a regular medicine moves its refill reminder forward."""
    if sale.customer_id is None:
        return
    product_ids = {line.product_id for line in sale.lines}
    for refill in db.scalars(
        select(Refill).where(
            Refill.customer_id == sale.customer_id,
            Refill.product_id.in_(product_ids),
            Refill.is_active.is_(True),
        )
    ):
        refill.next_due = sale.sold_at.date() + timedelta(days=refill.every_days)
        refill.reminded_for = None


def _make(db: Session, data: SaleIn, user: User, request: Request | None) -> tuple[Sale, bool]:
    company = user.company
    today = local_today(company)
    customer = get_owned(db, Customer, data.customer_id, company.id) if data.customer_id else None
    lines = []
    for line in data.lines:
        product = get_owned(db, Product, line.product_id, company.id)
        lines.append(LineRequest(product, line.quantity, line.unit, line.discount_percent))
    sold_at = data.sold_at or utcnow()
    if data.sold_at and (sold_at > utcnow() + timedelta(minutes=5) or sold_at < utcnow() - timedelta(days=7)):
        raise HTTPException(422, "offline bills must be synced within 7 days")
    sale, created = create_sale(
        db,
        company,
        user,
        client_ref=data.client_ref,
        lines=lines,
        today=today,
        payment_method=data.payment_method,
        tendered=data.tendered,
        customer=customer,
        patient_name=data.patient_name,
        doctor_name=data.doctor_name,
        prescription_ref=data.prescription_ref,
        offline=data.offline,
        sold_at=sold_at,
    )
    if created:
        _advance_refills(db, sale, today)
        if data.offline or any(ln.discount > 0 for ln in sale.lines):
            audit(
                db,
                user,
                company.id,
                "sale.created",
                "sale",
                sale.id,
                {"total": str(sale.total), "discount": str(sale.discount), "offline": data.offline},
                request,
            )
    return sale, created


@router.post("/sales", response_model=SaleOut)
def create(
    data: SaleIn,
    request: Request,
    response_obj: Response,
    user: User = Depends(counter),
    db: Session = Depends(get_db),
):
    sale, created = _make(db, data, user, request)
    db.commit()
    response_obj.status_code = 201 if created else 200
    return sale_out(_load(db, sale.id, user.company_id), user)


@router.post("/sales/sync")
def sync(data: SyncIn, request: Request, user: User = Depends(counter), db: Session = Depends(get_db)):
    """Upload bills made while the internet was down. Each bill is saved on its own, so one bad bill
    doesn't block the rest; bills already received are recognised by their client_ref."""
    results = []
    for item in data.sales:
        item.offline = True
        try:
            with db.begin_nested():
                sale, created = _make(db, item, user, request)
            db.commit()
            results.append(
                {
                    "client_ref": item.client_ref,
                    "ok": True,
                    "number": sale.number,
                    "created": created,
                    "needs_review": any(line.needs_review for line in sale.lines),
                }
            )
        except HTTPException as exc:
            db.rollback()
            results.append({"client_ref": item.client_ref, "ok": False, "error": exc.detail})
    return {"results": results}


@router.get("/sales", response_model=list[SaleOut])
def list_sales(
    day: date | None = None,
    q: str = "",
    customer_id: int | None = None,
    user: User = Depends(counter),
    db: Session = Depends(get_db),
):
    company = user.company
    query = (
        select(Sale)
        .options(selectinload(Sale.lines))
        .where(Sale.company_id == company.id)
        .order_by(Sale.sold_at.desc())
    )
    if customer_id:
        query = query.where(Sale.customer_id == customer_id).limit(100)
    elif q.strip():
        term = q.strip()
        query = (
            query.outerjoin(Customer, Customer.id == Sale.customer_id)
            .where(
                or_(
                    Sale.number.ilike(f"%{term}%"),
                    Customer.full_name.ilike(f"%{term}%"),
                    Customer.phone.ilike(f"%{term}%"),
                    Sale.patient_name.ilike(f"%{term}%"),
                )
            )
            .limit(100)
        )
    else:
        start, end = day_bounds(company, day or local_today(company))
        query = query.where(Sale.sold_at >= start, Sale.sold_at < end)
    return [sale_out(s, user) for s in db.scalars(query).unique()]


@router.get("/sales/review")
def review_list(user: User = Depends(clinical), db: Session = Depends(get_db)):
    """Lines of offline bills that sold stock the system didn't have. Fix with a stock count, then resolve."""
    lines = db.scalars(
        select(SaleLine)
        .join(Sale)
        .where(Sale.company_id == user.company_id, SaleLine.needs_review.is_(True))
        .order_by(Sale.sold_at.desc())
    )
    return [
        {
            "id": ln.id,
            "sale_id": ln.sale_id,
            "number": ln.sale.number,
            "sold_at": ln.sale.sold_at,
            "product_id": ln.product_id,
            "product": ln.product.display_name,
            "quantity": ln.quantity,
            "cashier": ln.sale.cashier.full_name if ln.sale.cashier else None,
            "note": ln.review_note,
        }
        for ln in lines
    ]


@router.post("/sale-lines/{line_id}/resolve", status_code=204)
def resolve_line(
    line_id: int,
    data: ResolveIn,
    request: Request,
    user: User = Depends(clinical),
    db: Session = Depends(get_db),
):
    line = db.get(SaleLine, line_id)
    if line is None or line.sale.company_id != user.company_id or not line.needs_review:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "nothing to review")
    line.needs_review = False
    line.review_note = f"resolved: {data.note}"
    audit(
        db, user, user.company_id, "sale.review_resolved", "sale", line.sale_id, {"note": data.note}, request
    )
    db.commit()


@router.get("/sales/{sale_id}", response_model=SaleOut)
def get_sale(sale_id: int, user: User = Depends(counter), db: Session = Depends(get_db)):
    return sale_out(_load(db, sale_id, user.company_id), user)


@router.post("/sales/{sale_id}/void", response_model=SaleOut)
def void(
    sale_id: int,
    data: VoidIn,
    request: Request,
    user: User = Depends(clinical),
    db: Session = Depends(get_db),
):
    sale = _load(db, sale_id, user.company_id)
    void_sale(db, sale, user, data.reason)
    audit(
        db,
        user,
        user.company_id,
        "sale.voided",
        "sale",
        sale.id,
        {"total": str(sale.total), "reason": data.reason},
        request,
    )
    db.commit()
    return sale_out(_load(db, sale_id, user.company_id), user)


@router.post("/sales/{sale_id}/returns", status_code=201)
def create_return(
    sale_id: int,
    data: ReturnIn,
    request: Request,
    user: User = Depends(counter),
    db: Session = Depends(get_db),
):
    company = user.company
    sale = _load(db, sale_id, company.id)
    record = return_items(
        db,
        company,
        sale,
        user,
        [(i.sale_line_id, i.quantity) for i in data.items],
        data.reason,
        data.restock,
        local_today(company),
    )
    audit(
        db,
        user,
        company.id,
        "sale.returned",
        "sale",
        sale.id,
        {"refund": str(record.refund), "return": record.number},
        request,
    )
    db.commit()
    return {
        "number": record.number,
        "refund": record.refund,
        "method": record.method,
        "sale": sale_out(_load(db, sale_id, company.id), user),
    }


@router.get("/sales/{sale_id}/receipt.pdf")
def receipt(sale_id: int, user: User = Depends(counter), db: Session = Depends(get_db)):
    sale = _load(db, sale_id, user.company_id)
    return Response(
        pdf.receipt_pdf(user.company, sale),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{sale.number}.pdf"'},
    )


@router.get("/counter/summary")
def counter_summary(user: User = Depends(counter), db: Session = Depends(get_db)):
    """Today's figures for the person at the counter (no cost or profit)."""
    company = user.company
    start, end = day_bounds(company, local_today(company))
    mine = db.scalars(
        select(Sale).where(
            Sale.company_id == company.id,
            Sale.cashier_id == user.id,
            Sale.status == SaleStatus.COMPLETED,
            Sale.sold_at >= start,
            Sale.sold_at < end,
        )
    ).all()
    return {"bills": len(mine), "total": sum((s.total for s in mine), Decimal(0))}
