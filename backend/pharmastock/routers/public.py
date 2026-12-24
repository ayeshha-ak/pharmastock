"""The pharmacy's public page: customers check whether a medicine is available and ask for it.

Only availability (yes/no) and the printed price are shown, never quantities, costs or batches.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import request_limiter, search_limiter
from ..models import Company, Generic, Product, Schedule, ShortItem, ShortSource
from ..schemas import PublicRequestIn
from ..services.finance import local_today
from ..services.notify import notify_company
from ..services.stock import available_units

router = APIRouter(prefix="/api/public", tags=["public"])


def _company(db: Session, slug: str) -> Company:
    company = db.scalar(select(Company).where(Company.slug == slug))
    if company is None or not company.public_page_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "pharmacy not found")
    return company


@router.get("/p/{slug}")
def pharmacy(slug: str, db: Session = Depends(get_db)):
    c = _company(db, slug)
    return {
        "name": c.name,
        "slug": c.slug,
        "city": c.city,
        "address": c.address,
        "phone": c.phone,
        "license_no": c.license_no,
        "currency": c.currency,
    }


@router.get("/p/{slug}/search", dependencies=[Depends(search_limiter)])
def search(slug: str, q: str, db: Session = Depends(get_db)):
    company = _company(db, slug)
    term = q.strip().lower()
    if len(term) < 3:
        return []
    today = local_today(company)
    products = db.scalars(
        select(Product)
        .outerjoin(Generic, Generic.id == Product.generic_id)
        .where(
            Product.company_id == company.id,
            Product.is_active.is_(True),
            or_(func.lower(Product.brand).like(f"{term}%"), func.lower(Generic.name).like(f"%{term}%")),
        )
        .order_by(Product.brand)
        .limit(12)
    ).unique()
    out = []
    for p in products:
        available = available_units(db, p.id, today) > 0
        alternative = False
        if not available and p.generic_id:
            alternative = any(
                available_units(db, other, today) > 0
                for other in db.scalars(
                    select(Product.id).where(
                        Product.company_id == company.id,
                        Product.generic_id == p.generic_id,
                        Product.strength == p.strength,
                        Product.form == p.form,
                        Product.id != p.id,
                    )
                )
            )
        out.append(
            {
                "id": p.id,
                "name": p.display_name,
                "generic": p.generic.name if p.generic else "",
                "form": p.form,
                "pack": f"{p.pack_label} of {p.pack_size}" if p.pack_size > 1 else p.pack_label,
                "price": p.pack_mrp,
                "available": available,
                "alternative_available": alternative,
                "prescription_needed": p.schedule != Schedule.OTC,
            }
        )
    return out


@router.post("/p/{slug}/requests", status_code=201, dependencies=[Depends(request_limiter)])
def request_medicine(slug: str, data: PublicRequestIn, db: Session = Depends(get_db)):
    """Lands in the short book so the pharmacy orders it and calls the customer when it arrives."""
    company = _company(db, slug)
    product = None
    if data.product_id:
        product = db.get(Product, data.product_id)
        if product is None or product.company_id != company.id:
            product = None
    item = ShortItem(
        company_id=company.id,
        product_id=product.id if product else None,
        requested_name=data.medicine,
        quantity=data.quantity * (product.pack_size if product else 1),
        customer_name=data.full_name,
        customer_phone=data.phone,
        source=ShortSource.ONLINE,
    )
    db.add(item)
    db.flush()
    notify_company(
        db,
        company,
        "online_request",
        f"Medicine request: {data.medicine}",
        f"{data.full_name} ({data.phone}) asked for {data.quantity} x {data.medicine}.\n"
        "It is on the short book in PharmaStock.",
    )
    db.commit()
    return {"ok": True, "message": f"{company.name} will call you on {data.phone} when it is ready."}
