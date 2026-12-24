"""Products, generics (salts) and distributors."""

import csv
import io
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..deps import audit, get_owned
from ..models import (
    Batch,
    Company,
    Form,
    Generic,
    Product,
    Purchase,
    PurchaseStatus,
    ReturnClaim,
    Schedule,
    StockMovement,
    Supplier,
    SupplierPayment,
    User,
)
from ..schemas import (
    GenericIn,
    GenericOut,
    ImportIn,
    MovementOut,
    ProductIn,
    ProductOut,
    ProductUpdate,
    SupplierIn,
    SupplierOut,
    SupplierPaymentIn,
)
from ..security import ALL_STAFF, STOCK, require_roles
from ..services.finance import local_today
from ..services.planning import daily_rates
from ..services.purchasing import supplier_balances, supplier_due_soon
from ..services.stock import money
from ..views import movement_out, product_out

router = APIRouter(prefix="/api", tags=["catalog"])
staff = require_roles(*ALL_STAFF)
stock_team = require_roles(*STOCK)


def _generic_by_name(db: Session, company_id: int, name: str) -> Generic | None:
    name = name.strip()
    if not name:
        return None
    generic = db.scalar(
        select(Generic).where(Generic.company_id == company_id, func.lower(Generic.name) == name.lower())
    )
    if generic is None:
        generic = Generic(company_id=company_id, name=name)
        db.add(generic)
        db.flush()
    return generic


def _load(db: Session, product_id: int, company_id: int) -> Product:
    product = db.scalar(
        select(Product)
        .options(selectinload(Product.batches).selectinload(Batch.supplier))
        .where(Product.id == product_id, Product.company_id == company_id)
    )
    if product is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "product not found")
    return product


# ---------- generics ----------


@router.get("/generics", response_model=list[GenericOut])
def list_generics(user: User = Depends(staff), db: Session = Depends(get_db)):
    return db.scalars(select(Generic).where(Generic.company_id == user.company_id).order_by(Generic.name))


@router.post("/generics", response_model=GenericOut, status_code=201)
def create_generic(data: GenericIn, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    generic = Generic(company_id=user.company_id, **data.model_dump())
    db.add(generic)
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "that generic already exists") from None
    return generic


@router.patch("/generics/{generic_id}", response_model=GenericOut)
def update_generic(
    generic_id: int, data: GenericIn, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    generic = get_owned(db, Generic, generic_id, user.company_id)
    for key, value in data.model_dump().items():
        setattr(generic, key, value)
    db.commit()
    return generic


# ---------- products ----------

FILTERS = {"all", "low", "out", "near_expiry", "expired", "controlled", "rx", "cold", "inactive"}


@router.get("/products", response_model=list[ProductOut])
def list_products(
    q: str = "",
    filter: str = "all",
    rack: str = "",
    limit: int = Query(500, le=2000),
    user: User = Depends(staff),
    db: Session = Depends(get_db),
):
    if filter not in FILTERS:
        raise HTTPException(422, "unknown filter")
    company: Company = user.company
    today = local_today(company)
    query = (
        select(Product)
        .options(selectinload(Product.batches).selectinload(Batch.supplier))
        .where(Product.company_id == company.id)
        .order_by(Product.brand, Product.strength)
    )
    query = query.where(Product.is_active.is_(filter != "inactive"))
    if q.strip():
        like = f"%{q.strip().lower()}%"
        query = query.outerjoin(Generic, Generic.id == Product.generic_id).where(
            or_(
                func.lower(Product.brand).like(like),
                func.lower(Generic.name).like(like),
                Product.barcode == q.strip(),
                func.lower(Product.manufacturer).like(like),
            )
        )
    if rack:
        query = query.where(Product.rack == rack.upper())
    if filter == "controlled":
        query = query.where(Product.schedule == Schedule.CONTROLLED)
    elif filter == "rx":
        query = query.where(Product.schedule.in_([Schedule.RX, Schedule.CONTROLLED]))
    elif filter == "cold":
        query = query.where(Product.cold_chain.is_(True))
    rates = daily_rates(db, company.id, today)
    rows = [
        product_out(p, user, today, company.near_expiry_days, rate=rates.get(p.id))
        for p in db.scalars(query.limit(limit)).unique()
    ]
    if filter == "low":
        rows = [r for r in rows if r.status == "low"]
    elif filter == "out":
        rows = [r for r in rows if r.status == "out"]
    elif filter == "near_expiry":
        rows = [
            r
            for r in rows
            if r.nearest_expiry and (r.nearest_expiry - today).days <= company.near_expiry_days
        ]
    elif filter == "expired":
        rows = [r for r in rows if r.expired_stock > 0]
    return rows


@router.get("/products/search", response_model=list[ProductOut])
def counter_search(q: str, user: User = Depends(staff), db: Session = Depends(get_db)):
    """Fast search for the counter: exact barcode, then brand prefix, then generic or brand anywhere."""
    company: Company = user.company
    today = local_today(company)
    term = q.strip()
    if not term:
        return []
    base = (
        select(Product)
        .options(selectinload(Product.batches).selectinload(Batch.supplier))
        .where(Product.company_id == company.id, Product.is_active.is_(True))
    )
    exact = db.scalars(base.where(Product.barcode == term)).unique().all()
    if exact:
        found = list(exact)
    else:
        low = term.lower()
        prefix = db.scalars(
            base.where(func.lower(Product.brand).like(f"{low}%")).order_by(Product.brand).limit(15)
        )
        found = list(prefix.unique())
        if len(found) < 15:
            seen = {p.id for p in found}
            more = db.scalars(
                base.outerjoin(Generic, Generic.id == Product.generic_id)
                .where(
                    or_(func.lower(Generic.name).like(f"%{low}%"), func.lower(Product.brand).like(f"%{low}%"))
                )
                .order_by(Product.brand)
                .limit(30)
            ).unique()
            found += [p for p in more if p.id not in seen][: 15 - len(found)]
    rates = daily_rates(db, company.id, today)
    return [
        product_out(p, user, today, company.near_expiry_days, rate=rates.get(p.id), with_batches=True)
        for p in found
    ]


def _apply(db: Session, product: Product, changes: dict, company_id: int) -> None:
    with db.no_autoflush:
        _apply_values(db, product, changes, company_id)


def _apply_values(db: Session, product: Product, changes: dict, company_id: int) -> None:
    if "generic" in changes:
        generic = _generic_by_name(db, company_id, changes.pop("generic") or "")
        product.generic_id = generic.id if generic else None
    if changes.get("preferred_supplier_id"):
        get_owned(db, Supplier, changes["preferred_supplier_id"], company_id)
    for key, value in changes.items():
        setattr(product, key, value)
    if product.strip_size and product.strip_size > product.pack_size:
        raise HTTPException(422, "a strip can't hold more than a pack")


@router.post("/products", response_model=ProductOut, status_code=201)
def create_product(
    data: ProductIn, request: Request, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    product = Product(company_id=user.company_id)
    _apply(db, product, data.model_dump(), user.company_id)
    db.add(product)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "another product already has this barcode") from None
    audit(
        db, user, user.company_id, "product.created", "product", product.id, {"brand": product.brand}, request
    )
    db.commit()
    company = user.company
    return product_out(
        _load(db, product.id, company.id), user, local_today(company), company.near_expiry_days
    )


@router.get("/products/{product_id}", response_model=ProductOut)
def get_product(product_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    company = user.company
    today = local_today(company)
    product = _load(db, product_id, company.id)
    rate = daily_rates(db, company.id, today).get(product.id)
    return product_out(product, user, today, company.near_expiry_days, rate=rate, with_batches=True)


@router.patch("/products/{product_id}", response_model=ProductOut)
def update_product(
    product_id: int,
    data: ProductUpdate,
    request: Request,
    user: User = Depends(stock_team),
    db: Session = Depends(get_db),
):
    company = user.company
    product = _load(db, product_id, company.id)
    changes = data.model_dump(exclude_unset=True)
    if (
        "pack_size" in changes
        and changes["pack_size"] != product.pack_size
        and any(b.quantity for b in product.batches)
    ):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "pack size can't change while stock is recorded in the old pack size"
        )
    old_mrp = product.pack_mrp
    _apply(db, product, changes, company.id)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "another product already has this barcode") from None
    details = {"fields": sorted(changes)}
    if "pack_mrp" in changes and changes["pack_mrp"] != old_mrp:
        details["mrp"] = [str(old_mrp), str(changes["pack_mrp"])]
    audit(db, user, company.id, "product.updated", "product", product.id, details, request)
    db.commit()
    return get_product(product_id, user, db)


@router.get("/products/{product_id}/substitutes", response_model=list[ProductOut])
def substitutes(product_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    """Other brands with the same generic, strength and form: what to offer when a brand is out."""
    company = user.company
    today = local_today(company)
    product = _load(db, product_id, company.id)
    if product.generic_id is None:
        return []
    others = db.scalars(
        select(Product)
        .options(selectinload(Product.batches).selectinload(Batch.supplier))
        .where(
            Product.company_id == company.id,
            Product.generic_id == product.generic_id,
            Product.strength == product.strength,
            Product.form == product.form,
            Product.id != product.id,
            Product.is_active.is_(True),
        )
    ).unique()
    rows = [product_out(p, user, today, company.near_expiry_days, with_batches=True) for p in others]
    rows.sort(key=lambda r: (r.stock == 0, r.unit_mrp))
    return rows


@router.get("/products/{product_id}/movements", response_model=list[MovementOut])
def product_movements(
    product_id: int, user: User = Depends(require_roles(*STOCK)), db: Session = Depends(get_db)
):
    product = _load(db, product_id, user.company_id)
    moves = db.scalars(
        select(StockMovement)
        .where(StockMovement.product_id == product.id)
        .order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
        .limit(200)
    )
    return [movement_out(m, product) for m in moves]


CSV_FIELDS = [
    "brand",
    "generic",
    "strength",
    "form",
    "manufacturer",
    "pack_size",
    "strip_size",
    "pack_mrp",
    "barcode",
    "rack",
    "schedule",
    "cold_chain",
    "unit_label",
    "pack_label",
]


@router.post("/products/import")
def import_products(
    data: ImportIn, request: Request, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    """Import products from CSV (e.g. a distributor's price list). Existing brands+strength are updated."""
    reader = csv.DictReader(io.StringIO(data.csv.strip()))
    if not reader.fieldnames or "brand" not in [f.strip().lower() for f in reader.fieldnames]:
        raise HTTPException(422, "the first line must name the columns, including brand")
    created = updated = 0
    errors: list[str] = []
    columns = {f.strip().lower() for f in reader.fieldnames}
    for n, raw in enumerate(reader, start=2):
        row = {k.strip().lower(): (v or "").strip() for k, v in raw.items() if k}
        if not row.get("brand"):
            continue
        try:
            payload = {
                "brand": row["brand"],
                "generic": row.get("generic", ""),
                "strength": row.get("strength", ""),
                "form": row.get("form") or Form.TABLET,
                "manufacturer": row.get("manufacturer", ""),
                "pack_size": int(row.get("pack_size") or 1),
                "strip_size": int(row["strip_size"]) if row.get("strip_size") else None,
                "pack_mrp": row.get("pack_mrp") or 0,
                "barcode": row.get("barcode") or None,
                "rack": row.get("rack", ""),
                "schedule": row.get("schedule") or Schedule.OTC,
                "cold_chain": row.get("cold_chain", "").lower() in {"1", "yes", "true", "y"},
                "unit_label": row.get("unit_label") or "tablet",
                "pack_label": row.get("pack_label") or "box",
            }
            item = ProductIn.model_validate(payload)
        except (ValueError, TypeError) as exc:
            errors.append(f"line {n}: {str(exc).splitlines()[0][:120]}")
            continue
        existing = db.scalar(
            select(Product).where(
                Product.company_id == user.company_id,
                func.lower(Product.brand) == item.brand.lower(),
                Product.strength == item.strength,
            )
        )
        values = item.model_dump()
        if existing:  # only overwrite the columns the file has
            values = {k: v for k, v in values.items() if k in columns}
        try:
            with db.begin_nested():
                if existing:
                    if (
                        "pack_size" in values
                        and existing.pack_size != item.pack_size
                        and any(b.quantity for b in existing.batches)
                    ):
                        values.pop("pack_size")
                    _apply(db, existing, values, user.company_id)
                else:
                    product = Product(company_id=user.company_id)
                    _apply(db, product, values, user.company_id)
                    db.add(product)
                db.flush()
        except IntegrityError:
            errors.append(f"line {n}: barcode already used by another product")
            continue
        except HTTPException as exc:
            errors.append(f"line {n}: {exc.detail}")
            continue
        if existing:
            updated += 1
        else:
            created += 1
    audit(
        db,
        user,
        user.company_id,
        "products.imported",
        "product",
        None,
        {"created": created, "updated": updated, "errors": len(errors)},
        request,
    )
    db.commit()
    return {"created": created, "updated": updated, "errors": errors[:50]}


@router.get("/products-export.csv")
def export_products(user: User = Depends(stock_team), db: Session = Depends(get_db)):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(CSV_FIELDS)
    for p in db.scalars(select(Product).where(Product.company_id == user.company_id).order_by(Product.brand)):
        writer.writerow(
            [
                p.brand,
                p.generic.name if p.generic else "",
                p.strength,
                p.form,
                p.manufacturer,
                p.pack_size,
                p.strip_size or "",
                p.pack_mrp,
                p.barcode or "",
                p.rack,
                p.schedule,
                "yes" if p.cold_chain else "",
                p.unit_label,
                p.pack_label,
            ]
        )
    return Response(
        out.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="products.csv"'},
    )


@router.get("/racks")
def list_racks(user: User = Depends(staff), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Product.rack, func.count())
        .where(Product.company_id == user.company_id, Product.is_active.is_(True), Product.rack != "")
        .group_by(Product.rack)
        .order_by(Product.rack)
    )
    return [{"rack": rack, "products": n} for rack, n in rows]


# ---------- suppliers ----------


def _supplier_out(db: Session, s: Supplier, balances: dict, today: date) -> SupplierOut:
    out = SupplierOut.model_validate(s)
    out.balance = balances.get(s.id, {}).get("balance", 0)
    out.due_soon = supplier_due_soon(db, s, today) if out.balance > 0 else 0
    return out


@router.get("/suppliers", response_model=list[SupplierOut])
def list_suppliers(user: User = Depends(staff), db: Session = Depends(get_db)):
    balances = supplier_balances(db, user.company_id)
    today = local_today(user.company)
    return [
        _supplier_out(db, s, balances, today)
        for s in db.scalars(
            select(Supplier).where(Supplier.company_id == user.company_id).order_by(Supplier.name)
        )
    ]


@router.post("/suppliers", response_model=SupplierOut, status_code=201)
def create_supplier(
    data: SupplierIn, request: Request, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    values = data.model_dump()
    values["email"] = values["email"] or ""
    supplier = Supplier(company_id=user.company_id, **values)
    db.add(supplier)
    db.flush()
    audit(db, user, user.company_id, "supplier.created", "supplier", supplier.id, request=request)
    db.commit()
    return SupplierOut.model_validate(supplier)


@router.patch("/suppliers/{supplier_id}", response_model=SupplierOut)
def update_supplier(
    supplier_id: int, data: SupplierIn, user: User = Depends(stock_team), db: Session = Depends(get_db)
):
    supplier = get_owned(db, Supplier, supplier_id, user.company_id)
    values = data.model_dump()
    values["email"] = values["email"] or ""
    for key, value in values.items():
        setattr(supplier, key, value)
    db.commit()
    return _supplier_out(db, supplier, supplier_balances(db, user.company_id), local_today(user.company))


@router.get("/suppliers/{supplier_id}")
def supplier_ledger(supplier_id: int, user: User = Depends(stock_team), db: Session = Depends(get_db)):
    """Invoices, payments and credit notes in date order with a running balance."""
    supplier = get_owned(db, Supplier, supplier_id, user.company_id)
    entries = []
    for p in db.scalars(
        select(Purchase).where(Purchase.supplier_id == supplier.id, Purchase.status == PurchaseStatus.POSTED)
    ):
        entries.append(
            {
                "date": p.invoice_date,
                "kind": "invoice",
                "ref": p.supplier_invoice_no or p.number,
                "purchase_id": p.id,
                "debit": p.total,
                "credit": 0,
                "due_date": p.due_date,
            }
        )
    for pay in db.scalars(select(SupplierPayment).where(SupplierPayment.supplier_id == supplier.id)):
        entries.append(
            {
                "date": pay.paid_on,
                "kind": "payment",
                "ref": pay.reference or pay.method,
                "debit": 0,
                "credit": pay.amount,
            }
        )
    for claim in db.scalars(
        select(ReturnClaim).where(ReturnClaim.supplier_id == supplier.id, ReturnClaim.credited_amount > 0)
    ):
        entries.append(
            {
                "date": claim.closed_at.date() if claim.closed_at else claim.created_at.date(),
                "kind": "credit_note",
                "ref": claim.credit_note_no or claim.number,
                "claim_id": claim.id,
                "debit": 0,
                "credit": claim.credited_amount,
            }
        )
    entries.sort(key=lambda e: (e["date"], e["kind"] != "invoice"))
    running = 0
    for e in entries:
        running = money(running + e["debit"] - e["credit"])
        e["balance"] = running
    balances = supplier_balances(db, user.company_id)
    return {
        "supplier": _supplier_out(db, supplier, balances, local_today(user.company)),
        "entries": entries[::-1],
    }


@router.post("/suppliers/{supplier_id}/payments", status_code=201)
def pay_supplier(
    supplier_id: int,
    data: SupplierPaymentIn,
    request: Request,
    user: User = Depends(require_roles(*STOCK)),
    db: Session = Depends(get_db),
):
    supplier = get_owned(db, Supplier, supplier_id, user.company_id)
    payment = SupplierPayment(
        company_id=user.company_id,
        supplier_id=supplier.id,
        amount=data.amount,
        method=data.method,
        reference=data.reference,
        paid_on=data.paid_on or local_today(user.company),
        created_by_id=user.id,
    )
    db.add(payment)
    db.flush()
    audit(
        db,
        user,
        user.company_id,
        "supplier.paid",
        "supplier",
        supplier.id,
        {"amount": str(data.amount)},
        request,
    )
    db.commit()
    return {"id": payment.id}
