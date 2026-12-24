"""Short book, order list, expiry and returns to distributors, cycle counts, adjustments and compliance."""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db, utcnow
from ..deps import audit, get_owned
from ..models import (
    Batch,
    ClaimLine,
    ClaimStatus,
    CountLine,
    CountStatus,
    MovementKind,
    Product,
    ReturnClaim,
    Sale,
    SaleLine,
    SaleStatus,
    Schedule,
    ShortItem,
    ShortStatus,
    StockCount,
    StockMovement,
    Supplier,
    TempLog,
    User,
)
from ..schemas import (
    AdjustIn,
    ClaimIn,
    ClaimLinesIn,
    CountIn,
    CountLineIn,
    CreditIn,
    ShortIn,
    ShortUpdate,
    TempIn,
)
from ..security import ALL_STAFF, CLINICAL, STOCK, require_roles
from ..services import pdf
from ..services.finance import day_bounds, local_today
from ..services.planning import expiry_risk, reorder_suggestions
from ..services.purchasing import send_claim
from ..services.sales import next_number
from ..services.stock import describe, money, move

router = APIRouter(prefix="/api", tags=["inventory"])
staff = require_roles(*ALL_STAFF)
stock_team = require_roles(*STOCK)
clinical = require_roles(*CLINICAL)


# ---------- short book ----------


def short_out(item: ShortItem) -> dict:
    return {
        "id": item.id,
        "product_id": item.product_id,
        "name": item.product.display_name if item.product else item.requested_name,
        "in_catalog": item.product_id is not None,
        "quantity": item.quantity,
        "quantity_text": describe(item.product, item.quantity) if item.product else str(item.quantity),
        "customer_name": item.customer_name,
        "customer_phone": item.customer_phone,
        "source": item.source,
        "status": item.status,
        "created_at": item.created_at,
        "closed_at": item.closed_at,
    }


@router.get("/short-items")
def list_shorts(status_filter: str = "open", user: User = Depends(staff), db: Session = Depends(get_db)):
    query = (
        select(ShortItem).where(ShortItem.company_id == user.company_id).order_by(ShortItem.created_at.desc())
    )
    if status_filter == "open":
        query = query.where(ShortItem.status.in_([ShortStatus.OPEN, ShortStatus.ORDERED]))
    elif status_filter in {s.value for s in ShortStatus}:
        query = query.where(ShortItem.status == status_filter)
    return [short_out(i) for i in db.scalars(query.limit(300))]


@router.post("/short-items", status_code=201)
def add_short(data: ShortIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    if data.product_id:
        get_owned(db, Product, data.product_id, user.company_id)
    elif not data.requested_name:
        raise HTTPException(422, "choose a product or type what was asked for")
    item = ShortItem(company_id=user.company_id, created_by_id=user.id, **data.model_dump())
    db.add(item)
    db.commit()
    return short_out(item)


@router.patch("/short-items/{item_id}")
def update_short(item_id: int, data: ShortUpdate, user: User = Depends(staff), db: Session = Depends(get_db)):
    item = get_owned(db, ShortItem, item_id, user.company_id)
    if data.status not in {s.value for s in ShortStatus}:
        raise HTTPException(422, "unknown status")
    item.status = data.status
    item.closed_at = utcnow() if data.status in (ShortStatus.ARRIVED, ShortStatus.CANCELLED) else None
    db.commit()
    return short_out(item)


# ---------- order list ----------


@router.get("/reorder")
def reorder(user: User = Depends(stock_team), db: Session = Depends(get_db)):
    """Suggested orders grouped by distributor, plus short-book items that aren't in the catalog yet."""
    company = user.company
    groups: dict[int | None, dict] = {}
    for s in reorder_suggestions(db, company, local_today(company)):
        supplier = s.product.preferred_supplier
        key = supplier.id if supplier else None
        group = groups.setdefault(
            key,
            {
                "supplier_id": key,
                "supplier": supplier.name if supplier else "No distributor set",
                "items": [],
                "estimated_cost": Decimal(0),
            },
        )
        last_cost = max((b.unit_cost for b in s.product.batches), default=Decimal(0))
        estimate = money(Decimal(last_cost) * s.suggested_packs * s.product.pack_size)
        group["estimated_cost"] += estimate
        group["items"].append(
            {
                "product_id": s.product.id,
                "product": s.product.display_name,
                "pack_label": s.product.pack_label,
                "pack_size": s.product.pack_size,
                "on_hand": s.on_hand,
                "on_hand_text": describe(s.product, s.on_hand),
                "on_order": s.on_order,
                "daily_sales": round(s.rate, 2),
                "reorder_point": s.reorder_point,
                "suggested_packs": s.suggested_packs,
                "short_requests": s.short_requests,
                "reasons": s.reasons,
                "estimated_cost": estimate,
            }
        )
    unlisted = db.scalars(
        select(ShortItem).where(
            ShortItem.company_id == company.id,
            ShortItem.product_id.is_(None),
            ShortItem.status == ShortStatus.OPEN,
        )
    )
    return {
        "groups": sorted(groups.values(), key=lambda g: (g["supplier_id"] is None, g["supplier"])),
        "not_in_catalog": [short_out(i) for i in unlisted],
    }


@router.get("/reorder/{supplier_id}.pdf")
def reorder_pdf(supplier_id: int, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    supplier = get_owned(db, Supplier, supplier_id, user.company_id)
    data = reorder(user, db)
    group = next((g for g in data["groups"] if g["supplier_id"] == supplier.id), None)
    items = group["items"] if group else []
    return Response(
        pdf.order_pdf(user.company, supplier, items),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="order-{supplier.id}.pdf"'},
    )


# ---------- expiry ----------


@router.get("/expiry/risk")
def risk(user: User = Depends(stock_team), db: Session = Depends(get_db)):
    company = user.company
    today = local_today(company)
    rows = expiry_risk(db, company, today)
    totals: dict[str, Decimal] = defaultdict(Decimal)
    out = []
    for r in rows:
        totals[r.level] += r.value
        b = r.batch
        supplier = b.supplier or b.product.preferred_supplier
        out.append(
            {
                "batch_id": b.id,
                "product_id": b.product_id,
                "product": b.product.display_name,
                "batch_no": b.batch_no,
                "expiry": b.expiry,
                "quantity": b.quantity,
                "quantity_text": describe(b.product, b.quantity),
                "at_risk": r.at_risk,
                "at_risk_text": describe(b.product, r.at_risk),
                "value": r.value,
                "deadline": r.deadline,
                "days_to_deadline": (r.deadline - today).days,
                "level": r.level,
                "daily_sales": round(r.rate, 2),
                "supplier_id": supplier.id if supplier else None,
                "supplier": supplier.name if supplier else None,
                "rack": b.product.rack,
            }
        )
    return {"rows": out, "totals": {k: money(v) for k, v in totals.items()}}


@router.get("/expiry/calendar")
def expiry_calendar(user: User = Depends(stock_team), db: Session = Depends(get_db)):
    """Stock value (at cost) expiring in each of the next 12 months."""
    today = local_today(user.company)
    months: list[dict] = []
    first = today.replace(day=1)
    for i in range(12):
        year, month = divmod(first.month - 1 + i, 12)
        start = date(first.year + year, month + 1, 1)
        months.append({"month": start.isoformat()[:7], "value": Decimal(0), "batches": 0})
    index = {m["month"]: m for m in months}
    for b in db.scalars(
        select(Batch).where(Batch.company_id == user.company_id, Batch.quantity > 0, Batch.expiry > today)
    ):
        key = b.expiry.isoformat()[:7]
        if key in index:
            index[key]["value"] += Decimal(b.unit_cost) * b.quantity
            index[key]["batches"] += 1
    for m in months:
        m["value"] = money(m["value"])
    return months


# ---------- return claims ----------


def claim_out(c: ReturnClaim) -> dict:
    return {
        "id": c.id,
        "number": c.number,
        "status": c.status,
        "supplier_id": c.supplier_id,
        "supplier": c.supplier.name,
        "value": c.value
        if c.status != ClaimStatus.DRAFT
        else money(sum((Decimal(ln.batch.unit_cost) * ln.quantity for ln in c.lines), Decimal(0))),
        "credited_amount": c.credited_amount,
        "credit_note_no": c.credit_note_no,
        "notes": c.notes,
        "created_at": c.created_at,
        "sent_at": c.sent_at,
        "closed_at": c.closed_at,
        "lines": [
            {
                "id": ln.id,
                "batch_id": ln.batch_id,
                "product": ln.batch.product.display_name,
                "batch_no": ln.batch.batch_no,
                "expiry": ln.batch.expiry,
                "quantity": ln.quantity,
                "quantity_text": describe(ln.batch.product, ln.quantity),
                "value": money(Decimal(ln.unit_cost or ln.batch.unit_cost) * ln.quantity),
            }
            for ln in c.lines
        ],
    }


def _claim(db: Session, claim_id: int, company_id: int) -> ReturnClaim:
    claim = db.scalar(
        select(ReturnClaim)
        .options(selectinload(ReturnClaim.lines))
        .where(ReturnClaim.id == claim_id, ReturnClaim.company_id == company_id)
    )
    if claim is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "claim not found")
    return claim


def _set_lines(db: Session, claim: ReturnClaim, lines: list[dict], company_id: int) -> None:
    claim.lines.clear()
    db.flush()
    seen = set()
    for raw in lines:
        try:
            batch_id, qty = int(raw["batch_id"]), int(raw["quantity"])
        except (KeyError, TypeError, ValueError):
            raise HTTPException(422, "each line needs batch_id and quantity") from None
        batch = get_owned(db, Batch, batch_id, company_id)
        if batch_id in seen:
            raise HTTPException(422, f"batch {batch.batch_no} is listed twice")
        seen.add(batch_id)
        if qty <= 0 or qty > batch.quantity:
            raise HTTPException(
                422,
                f"batch {batch.batch_no} has only {describe(batch.product, batch.quantity)}",
            )
        claim.lines.append(ClaimLine(batch_id=batch.id, batch=batch, quantity=qty, unit_cost=batch.unit_cost))


@router.get("/claims")
def list_claims(user: User = Depends(stock_team), db: Session = Depends(get_db)):
    claims = db.scalars(
        select(ReturnClaim)
        .options(selectinload(ReturnClaim.lines))
        .where(ReturnClaim.company_id == user.company_id)
        .order_by(ReturnClaim.created_at.desc())
    )
    return [claim_out(c) for c in claims]


@router.post("/claims", status_code=201)
def create_claim(
    data: ClaimIn, request: Request, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    company = user.company
    supplier = get_owned(db, Supplier, data.supplier_id, company.id)
    claim = ReturnClaim(
        company_id=company.id,
        supplier_id=supplier.id,
        supplier=supplier,
        notes=data.notes,
        number=next_number(db, company, "claim_seq", "CLM", 5),
    )
    db.add(claim)
    _set_lines(db, claim, data.lines, company.id)
    db.flush()
    audit(db, user, company.id, "claim.created", "claim", claim.id, request=request)
    db.commit()
    return claim_out(_claim(db, claim.id, company.id))


@router.get("/claims/{claim_id}")
def get_claim(claim_id: int, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    return claim_out(_claim(db, claim_id, user.company_id))


@router.put("/claims/{claim_id}")
def update_claim(
    claim_id: int, data: ClaimLinesIn, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    claim = _claim(db, claim_id, user.company_id)
    if claim.status != ClaimStatus.DRAFT:
        raise HTTPException(status.HTTP_409_CONFLICT, "only a draft claim can be changed")
    _set_lines(db, claim, data.lines, user.company_id)
    if data.notes is not None:
        claim.notes = data.notes
    db.commit()
    return claim_out(_claim(db, claim_id, user.company_id))


@router.post("/claims/{claim_id}/send")
def send(claim_id: int, request: Request, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    claim = _claim(db, claim_id, user.company_id)
    send_claim(db, claim, user)
    audit(db, user, user.company_id, "claim.sent", "claim", claim.id, {"value": str(claim.value)}, request)
    db.commit()
    return claim_out(_claim(db, claim_id, user.company_id))


@router.post("/claims/{claim_id}/credit")
def credit(
    claim_id: int,
    data: CreditIn,
    request: Request,
    user: User = Depends(stock_team),
    db: Session = Depends(get_db),
):
    claim = _claim(db, claim_id, user.company_id)
    if claim.status != ClaimStatus.SENT:
        raise HTTPException(status.HTTP_409_CONFLICT, "only a sent claim can be credited")
    claim.status = ClaimStatus.CREDITED
    claim.credited_amount = data.amount
    claim.credit_note_no = data.credit_note_no
    claim.closed_at = utcnow()
    audit(
        db, user, user.company_id, "claim.credited", "claim", claim.id, {"amount": str(data.amount)}, request
    )
    db.commit()
    return claim_out(_claim(db, claim_id, user.company_id))


@router.post("/claims/{claim_id}/reject")
def reject(claim_id: int, request: Request, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    """The distributor refused and sent the goods back: they return to the shelf (or can be written off)."""
    claim = _claim(db, claim_id, user.company_id)
    if claim.status != ClaimStatus.SENT:
        raise HTTPException(status.HTTP_409_CONFLICT, "only a sent claim can be rejected")
    for line in claim.lines:
        move(
            db,
            line.batch,
            line.quantity,
            MovementKind.SUPPLIER_RETURN,
            user,
            ref_type="claim",
            ref_id=claim.id,
            reason="claim rejected, stock came back",
        )
    claim.status = ClaimStatus.REJECTED
    claim.closed_at = utcnow()
    audit(db, user, user.company_id, "claim.rejected", "claim", claim.id, request=request)
    db.commit()
    return claim_out(_claim(db, claim_id, user.company_id))


@router.get("/claims/{claim_id}/pdf")
def claim_pdf(claim_id: int, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    claim = _claim(db, claim_id, user.company_id)
    return Response(
        pdf.claim_pdf(user.company, claim),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{claim.number}.pdf"'},
    )


# ---------- adjustments ----------


@router.post("/batches/{batch_id}/adjust")
def adjust(
    batch_id: int,
    data: AdjustIn,
    request: Request,
    user: User = Depends(clinical),
    db: Session = Depends(get_db),
):
    """Breakage, damage, a found strip: a one-off correction with a reason, visible in the ledger."""
    batch = get_owned(db, Batch, batch_id, user.company_id)
    if data.quantity == 0:
        raise HTTPException(422, "enter how many units to add or remove")
    move(db, batch, data.quantity, MovementKind.ADJUSTMENT, user, ref_type="adjustment", reason=data.reason)
    audit(
        db,
        user,
        user.company_id,
        "stock.adjusted",
        "batch",
        batch.id,
        {
            "quantity": data.quantity,
            "reason": data.reason,
            "value": str(money(batch.unit_cost * data.quantity)),
        },
        request,
    )
    db.commit()
    return {"quantity": batch.quantity, "quantity_text": describe(batch.product, batch.quantity)}


@router.post("/batches/{batch_id}/write-off")
def write_off(batch_id: int, request: Request, user: User = Depends(clinical), db: Session = Depends(get_db)):
    """Remove an expired batch that no distributor will take back."""
    batch = get_owned(db, Batch, batch_id, user.company_id)
    if batch.expiry > local_today(user.company):
        raise HTTPException(status.HTTP_409_CONFLICT, "only expired stock can be written off here")
    if batch.quantity <= 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "nothing left in this batch")
    value = money(batch.unit_cost * batch.quantity)
    move(db, batch, -batch.quantity, MovementKind.WRITE_OFF, user, ref_type="write_off", reason="expired")
    audit(db, user, user.company_id, "stock.written_off", "batch", batch.id, {"value": str(value)}, request)
    db.commit()
    return {"written_off": value}


# ---------- cycle counts ----------


def count_out(c: StockCount, show_expected: bool) -> dict:
    lines = []
    for ln in c.lines:
        product = ln.batch.product
        diff = (ln.counted - ln.expected) if ln.counted is not None else None
        lines.append(
            {
                "id": ln.id,
                "batch_id": ln.batch_id,
                "product": product.display_name,
                "rack": product.rack,
                "batch_no": ln.batch.batch_no,
                "expiry": ln.batch.expiry,
                "pack_size": product.pack_size,
                "unit_label": product.unit_label,
                "expected": ln.expected if show_expected else None,
                "counted": ln.counted,
                "difference": diff if show_expected else None,
                "difference_value": money(Decimal(ln.batch.unit_cost) * diff)
                if diff and show_expected
                else None,
                "reason": ln.reason,
            }
        )
    return {
        "id": c.id,
        "title": c.title,
        "status": c.status,
        "created_at": c.created_at,
        "posted_at": c.posted_at,
        "counted": sum(1 for ln in c.lines if ln.counted is not None),
        "total": len(c.lines),
        "lines": lines,
    }


def _count(db: Session, count_id: int, company_id: int) -> StockCount:
    count = db.scalar(
        select(StockCount)
        .options(selectinload(StockCount.lines))
        .where(StockCount.id == count_id, StockCount.company_id == company_id)
    )
    if count is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "count not found")
    return count


@router.get("/counts")
def list_counts(user: User = Depends(stock_team), db: Session = Depends(get_db)):
    counts = db.scalars(
        select(StockCount)
        .options(selectinload(StockCount.lines))
        .where(StockCount.company_id == user.company_id)
        .order_by(StockCount.created_at.desc())
        .limit(50)
    )
    return [count_out(c, True) | {"lines": []} for c in counts]


@router.post("/counts", status_code=201)
def create_count(data: CountIn, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    """Start a count of one rack or a list of products. Counters see the shelf, not the expected number."""
    query = select(Batch).join(Product).where(Batch.company_id == user.company_id, Batch.quantity > 0)
    if data.rack:
        query = query.where(Product.rack == data.rack)
    elif data.product_ids:
        query = query.where(Product.id.in_(data.product_ids))
    else:
        raise HTTPException(422, "choose a rack or some products to count")
    batches = db.scalars(query.order_by(Product.brand, Batch.expiry)).all()
    if not batches:
        raise HTTPException(422, "no stock recorded there to count")
    title = data.title or (f"Rack {data.rack}" if data.rack else f"{len(data.product_ids)} products")
    count = StockCount(company_id=user.company_id, title=title, created_by_id=user.id)
    for b in batches:
        count.lines.append(CountLine(batch_id=b.id, batch=b, expected=b.quantity))
    db.add(count)
    db.commit()
    return count_out(_count(db, count.id, user.company_id), user.role != "storekeeper")


@router.get("/counts/{count_id}")
def get_count(count_id: int, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    count = _count(db, count_id, user.company_id)
    # Blind count: storekeepers don't see the system quantity until it's posted.
    return count_out(count, user.role != "storekeeper" or count.status == CountStatus.POSTED)


@router.put("/counts/{count_id}/lines")
def save_count_lines(
    count_id: int, data: list[CountLineIn], user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    count = _count(db, count_id, user.company_id)
    if count.status != CountStatus.OPEN:
        raise HTTPException(status.HTTP_409_CONFLICT, "this count is already posted")
    by_id = {ln.id: ln for ln in count.lines}
    for item in data:
        line = by_id.get(item.line_id)
        if line is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "line not in this count")
        line.counted = item.counted
        line.reason = item.reason
    db.commit()
    return get_count(count_id, user, db)


@router.post("/counts/{count_id}/post")
def post_count(
    count_id: int, request: Request, user: User = Depends(clinical), db: Session = Depends(get_db)
):
    """Apply the differences. Sales made since the count started are taken into account."""
    count = _count(db, count_id, user.company_id)
    if count.status != CountStatus.OPEN:
        raise HTTPException(status.HTTP_409_CONFLICT, "this count is already posted")
    missing = [ln for ln in count.lines if ln.counted is None]
    if missing:
        raise HTTPException(422, f"{len(missing)} line(s) still need a count")
    value = Decimal(0)
    changed = 0
    for ln in count.lines:
        diff = ln.counted - ln.expected
        if diff == 0:
            continue
        changed += 1
        value += Decimal(ln.batch.unit_cost) * diff
        move(
            db,
            ln.batch,
            diff,
            MovementKind.COUNT,
            user,
            ref_type="count",
            ref_id=count.id,
            reason=ln.reason or "cycle count",
            allow_negative=True,
        )
        if ln.batch.quantity < 0:  # sold since the count began and then found short
            move(
                db,
                ln.batch,
                -ln.batch.quantity,
                MovementKind.COUNT,
                user,
                ref_type="count",
                ref_id=count.id,
                reason="floor at zero",
            )
    count.status = CountStatus.POSTED
    count.posted_at = utcnow()
    audit(
        db,
        user,
        user.company_id,
        "count.posted",
        "count",
        count.id,
        {"lines_changed": changed, "value": str(money(value))},
        request,
    )
    db.commit()
    return count_out(_count(db, count_id, user.company_id), True)


# ---------- compliance ----------


@router.get("/controlled-register")
def controlled_register(
    start: date | None = None,
    end: date | None = None,
    user: User = Depends(clinical),
    db: Session = Depends(get_db),
):
    """Every movement of controlled medicines with the prescription details and a running balance."""
    company = user.company
    today = local_today(company)
    start = start or today - timedelta(days=30)
    end = end or today
    lo, _ = day_bounds(company, start)
    _, hi = day_bounds(company, end)
    products = db.scalars(
        select(Product)
        .where(Product.company_id == company.id, Product.schedule == Schedule.CONTROLLED)
        .order_by(Product.brand)
    ).all()
    out = []
    for product in products:
        moves = db.scalars(
            select(StockMovement)
            .where(StockMovement.product_id == product.id)
            .order_by(StockMovement.created_at, StockMovement.id)
        ).all()
        balance = 0
        entries = []
        for m in moves:
            before = balance
            balance += m.quantity
            if m.created_at < lo or m.created_at >= hi:
                continue
            sale = db.get(Sale, m.ref_id) if m.ref_type == "sale" and m.ref_id else None
            entries.append(
                {
                    "at": m.created_at,
                    "kind": m.kind,
                    "batch_no": m.batch.batch_no if m.batch else None,
                    "in": m.quantity if m.quantity > 0 else 0,
                    "out": -m.quantity if m.quantity < 0 else 0,
                    "balance": balance,
                    "opening": before,
                    "patient": sale.patient_name if sale else "",
                    "doctor": sale.doctor_name if sale else "",
                    "prescription": sale.prescription_ref if sale else "",
                    "bill": sale.number if sale else "",
                    "by": m.user.full_name if m.user else "",
                    "note": m.reason,
                }
            )
        out.append(
            {
                "product_id": product.id,
                "product": product.display_name,
                "unit_label": product.unit_label,
                "balance": balance,
                "entries": entries,
            }
        )
    return {"start": start, "end": end, "products": out}


@router.get("/controlled-register.pdf")
def controlled_register_pdf(
    start: date | None = None,
    end: date | None = None,
    user: User = Depends(clinical),
    db: Session = Depends(get_db),
):
    data = controlled_register(start, end, user, db)
    return Response(
        pdf.register_pdf(user.company, data),
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="controlled-register.pdf"'},
    )


@router.get("/temps")
def list_temps(user: User = Depends(staff), db: Session = Depends(get_db)):
    company = user.company
    rows = db.scalars(
        select(TempLog).where(TempLog.company_id == company.id).order_by(TempLog.created_at.desc()).limit(120)
    )
    return [
        {
            "id": t.id,
            "temperature": t.temperature,
            "note": t.note,
            "created_at": t.created_at,
            "by": t.recorded_by.full_name if t.recorded_by else None,
            "in_range": company.fridge_min_c <= t.temperature <= company.fridge_max_c,
        }
        for t in rows
    ]


@router.post("/temps", status_code=201)
def add_temp(data: TempIn, request: Request, user: User = Depends(staff), db: Session = Depends(get_db)):
    company = user.company
    log = TempLog(company_id=company.id, temperature=data.temperature, note=data.note, recorded_by_id=user.id)
    db.add(log)
    db.flush()
    ok = company.fridge_min_c <= data.temperature <= company.fridge_max_c
    if not ok:
        audit(
            db,
            user,
            company.id,
            "fridge.out_of_range",
            "temp",
            log.id,
            {"temperature": str(data.temperature)},
            request,
        )
    db.commit()
    return {"id": log.id, "in_range": ok}


@router.get("/sold-today/{product_id}")
def sold_recently(product_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    """How much of a product left the shop today (helps answer 'did someone just sell the last one?')."""
    company = user.company
    start, end = day_bounds(company, local_today(company))
    lines = db.scalars(
        select(SaleLine)
        .join(Sale)
        .where(
            Sale.company_id == company.id,
            SaleLine.product_id == product_id,
            Sale.status == SaleStatus.COMPLETED,
            Sale.sold_at >= start,
            Sale.sold_at < end,
        )
    )
    return {"units": sum(ln.quantity - ln.returned for ln in lines)}
