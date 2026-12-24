"""Create a fictional demo pharmacy with three months of history.

    python -m pharmastock.seed            # create it if it doesn't exist
    python -m pharmastock.seed --reset    # delete and recreate it

Sign in as owner@example.com, pharmacist@example.com, counter@example.com or store@example.com,
all with the password demo12345. Every person, distributor and brand in the demo is made up.
"""

import argparse
import random
import uuid
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import SessionLocal, set_clock
from .models import (
    Batch,
    CashClose,
    ClaimLine,
    ClaimStatus,
    Company,
    CountLine,
    CountStatus,
    Customer,
    CustomerPayment,
    Expense,
    MovementKind,
    PayMethod,
    Product,
    Purchase,
    PurchaseLine,
    Refill,
    ReturnClaim,
    Role,
    Sale,
    SaleLine,
    ShortItem,
    ShortSource,
    ShortStatus,
    StockCount,
    Supplier,
    SupplierPayment,
    TempLog,
    User,
)
from .security import hash_password
from .services.finance import cash_summary
from .services.planning import expiry_risk
from .services.purchasing import post_purchase, send_claim, supplier_balances
from .services.sales import LineRequest, create_sale, next_number, return_items
from .services.stock import available_units, money, move
from .starter import load_starter_catalog

SLUG = "green-crescent"
PASSWORD = "demo12345"
TZ = ZoneInfo("Asia/Karachi")
HISTORY_DAYS = 60

SUPPLIERS = [
    ("Lahore Medical Distributors", "Imran Qureshi", "Indus Pharma", 30, 1, 30),
    ("Punjab Pharma Traders", "Kashif Mehmood", "Ravi Labs", 21, 2, 45),
    ("City Medicos", "Adnan Butt", "Karakoram Health", 30, 2, 30),
    ("Crescent Distribution", "Faisal Iqbal", "Margalla Pharma", 15, 1, 60),
    ("Ravi Health Supplies", "Sajid Ali", "Chenab Life Sciences", 30, 3, 30),
]
FIRST = [
    "Ahmed",
    "Fatima",
    "Bilal",
    "Ayesha",
    "Usman",
    "Zainab",
    "Hassan",
    "Maryam",
    "Ali",
    "Sana",
    "Hamza",
    "Amna",
    "Omar",
    "Hira",
    "Saad",
    "Noor",
    "Tariq",
    "Rabia",
    "Kamran",
    "Iqra",
    "Waqas",
    "Mehwish",
    "Asad",
    "Saima",
    "Farhan",
    "Nida",
    "Junaid",
    "Sadia",
    "Imran",
    "Kiran",
]
LAST = [
    "Khan",
    "Malik",
    "Butt",
    "Sheikh",
    "Chaudhry",
    "Qureshi",
    "Raza",
    "Hussain",
    "Iqbal",
    "Siddiqui",
    "Mirza",
]
DOCTORS = ["Dr. Sana Javed", "Dr. Kamran Aslam", "Dr. Rubina Farooq", "Dr. Adeel Shah", "Dr. Mariam Zafar"]
NOT_IN_CATALOG = ["Lactulose syrup", "Vitamin B12 injection", "Nebulizer mask (child)", "Gripe water"]

# How many bills a day a product appears on, roughly, by generic category
POPULARITY = {
    "Analgesic": 5.0,
    "Antacid / PPI": 3.0,
    "Antihistamine": 2.5,
    "Antibiotic": 2.2,
    "Cough": 2.0,
    "Rehydration": 1.6,
    "Antidiabetic": 1.8,
    "Antihypertensive": 1.8,
    "Cholesterol": 1.2,
    "Supplement": 1.4,
    "Antiplatelet": 1.0,
    "Anti-asthma": 0.9,
    "Antiemetic": 1.0,
    "Antidiarrhoeal": 0.8,
    "Thyroid": 0.6,
    "Insulin": 0.5,
    "Steroid": 0.5,
    "Antifungal": 0.6,
    "Antibiotic (skin)": 0.5,
    "Eye": 0.6,
    "Nasal": 0.7,
    "Device": 0.4,
    "Anxiolytic": 0.25,
    "Analgesic (opioid)": 0.15,
    "Anticonvulsant": 0.2,
}
DEAD = {"Thyrozen", "Glarzen Pen", "Chloreye", "ThermoNex"}  # stocked but nobody buys them


def at(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute), tzinfo=TZ).astimezone(UTC)


def _reset(db: Session) -> None:
    company = db.scalar(select(Company).where(Company.slug == SLUG))
    if company is None:
        return
    # Children that reference products/batches with RESTRICT go first.
    for model in (ClaimLine,):
        db.execute(
            delete(model).where(
                model.claim_id.in_(select(ReturnClaim.id).where(ReturnClaim.company_id == company.id))
            )
        )
    db.execute(delete(ReturnClaim).where(ReturnClaim.company_id == company.id))
    db.execute(
        delete(SaleLine).where(SaleLine.sale_id.in_(select(Sale.id).where(Sale.company_id == company.id)))
    )
    db.execute(
        delete(PurchaseLine).where(
            PurchaseLine.purchase_id.in_(select(Purchase.id).where(Purchase.company_id == company.id))
        )
    )
    db.execute(delete(Purchase).where(Purchase.company_id == company.id))
    db.execute(delete(User).where(User.company_id == company.id))
    db.delete(company)
    db.commit()


class Demo:
    def __init__(self, db: Session):
        self.db = db
        self.rng = random.Random(7)

    def build(self) -> Company:
        db, rng = self.db, self.rng
        today = datetime.now(TZ).date()
        self.today = today
        start = today - timedelta(days=HISTORY_DAYS)
        set_clock(at(start - timedelta(days=45), 10))
        company = Company(
            name="Green Crescent Pharmacy",
            slug=SLUG,
            city="Lahore",
            address="12 Main Market, Gulberg (demo address)",
            phone="+92 42 0000000",
            email="pharmacy@example.com",
            license_no="DEMO-LHR-0421",
        )
        db.add(company)
        db.flush()
        self.company = company

        def mk(email: str, name: str, role: Role) -> User:
            return User(
                company_id=company.id,
                email=email,
                full_name=name,
                role=role,
                password_hash=hash_password(PASSWORD),
            )

        self.owner = mk("owner@example.com", "Ayesha Kanwal", Role.OWNER)
        self.pharmacist = mk("pharmacist@example.com", "Hamza Rauf", Role.PHARMACIST)
        self.cashier = mk("counter@example.com", "Usman Tariq", Role.CASHIER)
        self.store = mk("store@example.com", "Nadia Akram", Role.STOREKEEPER)
        db.add_all([self.owner, self.pharmacist, self.cashier, self.store])
        db.flush()

        suppliers = {}
        for name, contact, maker, credit, lead, cutoff in SUPPLIERS:
            s = Supplier(
                company_id=company.id,
                name=name,
                contact_person=contact,
                manufacturers=maker,
                phone=f"+92 300 {rng.randint(1000000, 9999999)}",
                credit_days=credit,
                lead_time_days=lead,
                return_cutoff_days=cutoff,
                email="",
            )
            db.add(s)
            suppliers[maker] = s
        db.flush()
        load_starter_catalog(db, company.id)
        products = db.scalars(select(Product).where(Product.company_id == company.id)).all()
        for p in products:
            p.preferred_supplier_id = suppliers[p.manufacturer].id
            # Barcodes for packaged items, like most real stock
            p.barcode = f"896{p.id:09d}" if rng.random() < 0.7 else None
        db.flush()
        self.products = products
        self.suppliers = suppliers
        self.demand = {
            p.id: (
                0.0 if p.brand in DEAD else POPULARITY.get(p.generic.category, 0.5) * rng.uniform(0.5, 1.3)
            )
            for p in products
        }

        self._customers()
        # Opening stock 100 days ago, with a few awkward batches on purpose
        self._opening_stock(today - timedelta(days=100))
        for offset in range(HISTORY_DAYS, -1, -1):
            day = today - timedelta(days=offset)
            self._restock(day)
            self._day_of_sales(day, partial=offset == 0)
            if offset > 0:
                self._day_end(day)
        set_clock(None)
        self._finishing_touches()
        db.commit()
        return company

    # ---------- people ----------

    def _customers(self):
        rng, db = self.rng, self.db
        self.customers = []
        for i in range(32):
            c = Customer(
                company_id=self.company.id,
                full_name=f"{FIRST[i % len(FIRST)]} {rng.choice(LAST)}",
                phone=f"0300 {1000000 + i * 7919:07d}",
                email=f"customer{i}@example.com" if i % 3 == 0 else "",
                credit_limit=Decimal(rng.choice([0, 0, 5000, 10000, 20000])) if i < 20 else Decimal(0),
            )
            if i in (2, 9):
                c.allergies = "Penicillin" if i == 2 else "Aspirin / NSAIDs"
            db.add(c)
            self.customers.append(c)
        db.flush()

    # ---------- stock ----------

    def _purchase(self, supplier: Supplier, day: date, lines: list[tuple[Product, int, int, date, str]]):
        """lines: (product, packs, bonus, expiry, batch_no)."""
        db, rng = self.db, self.rng
        set_clock(at(day, 11, rng.randint(0, 59)))
        purchase = Purchase(
            company_id=self.company.id,
            number=next_number(db, self.company, "purchase_seq", "PUR", 5),
            supplier_id=supplier.id,
            supplier=supplier,
            invoice_date=day,
            supplier_invoice_no=f"{supplier.name.split()[0][:3].upper()}-{rng.randint(10000, 99999)}",
            created_by_id=self.store.id,
        )
        db.add(purchase)
        for i, (p, packs, bonus, expiry, batch_no) in enumerate(lines):
            trade = (Decimal(p.pack_mrp) * Decimal("0.85")).quantize(Decimal("0.01"))
            purchase.lines.append(
                PurchaseLine(
                    product_id=p.id,
                    product=p,
                    position=i,
                    batch_no=batch_no,
                    expiry=expiry,
                    packs=packs,
                    bonus_packs=bonus,
                    pack_price=trade,
                    discount_percent=Decimal(rng.choice([0, 0, 2, 5])),
                    pack_mrp=p.pack_mrp,
                )
            )
        db.flush()
        post_purchase(db, self.company, purchase, self.store, day)
        return purchase

    def _batch_no(self, p: Product) -> str:
        return f"{p.brand[:2].upper()}{self.rng.randint(1000, 9999)}{self.rng.choice('ABCDEFGH')}"

    def _packs_for(self, p: Product, days: int) -> int:
        units = self.demand[p.id] * self._units_per_bill(p) * days
        return max(1, round(units / max(p.pack_size, 1)))

    def _units_per_bill(self, p: Product) -> float:
        if p.pack_size == 1:
            return 1.2
        if p.strip_size:
            return p.strip_size * 1.6
        return min(p.pack_size, 10)

    def _opening_stock(self, day: date):
        rng = self.rng
        by_supplier: dict[int, list] = {}
        for p in self.products:
            packs = self._packs_for(p, 30) if self.demand[p.id] else rng.randint(2, 4)
            expiry = day + timedelta(days=rng.randint(420, 900))
            lines = [(p, packs, packs // 10, expiry, self._batch_no(p))]
            by_supplier.setdefault(p.preferred_supplier_id, []).extend(lines)
        # Awkward batches that make the expiry page interesting
        special = {
            "Coughzen": 55,
            "Ventonex Inhaler": 120,
            "Rehydrex ORS": 75,
            "Fexonex": 160,
            "Montifix": 95,
            "Paranex Syrup": 210,
            "Chloreye": 130,
            "Ibuzen": 40,
        }
        for p in self.products:
            if p.brand in special:
                extra = max(3, self._packs_for(p, 100)) if self.demand[p.id] else 3
                exp = self.today + timedelta(days=special[p.brand])
                by_supplier[p.preferred_supplier_id].append((p, extra, 0, exp, self._batch_no(p)))
        for sid, lines in by_supplier.items():
            supplier = next(s for s in self.suppliers.values() if s.id == sid)
            self._purchase(supplier, day, lines)
        # Two batches that will have expired by today
        for brand, qty_packs in (("Chloreye", 6), ("Thyrozen", 2)):
            p = next(x for x in self.products if x.brand == brand)
            supplier = next(s for s in self.suppliers.values() if s.id == p.preferred_supplier_id)
            self._purchase(
                supplier, day, [(p, qty_packs, 0, self.today - timedelta(days=12), self._batch_no(p))]
            )

    def _restock(self, day: date):
        db = self.db
        if day.weekday() == 6:  # Sunday: no deliveries
            return
        stock = dict(
            db.execute(
                select(Batch.product_id, Batch.quantity).where(
                    Batch.company_id == self.company.id, Batch.quantity > 0, Batch.expiry > day
                )
            ).all()
        )
        totals: dict[int, int] = {}
        for b in db.scalars(
            select(Batch).where(Batch.company_id == self.company.id, Batch.quantity > 0, Batch.expiry > day)
        ):
            totals[b.product_id] = totals.get(b.product_id, 0) + b.quantity
        del stock
        orders: dict[int, list] = {}
        for p in self.products:
            if not self.demand[p.id]:
                continue
            daily = self.demand[p.id] * self._units_per_bill(p)
            if totals.get(p.id, 0) < daily * 6 and self.rng.random() < 0.8:
                packs = self._packs_for(p, 21)
                orders.setdefault(p.preferred_supplier_id, []).append(
                    (
                        p,
                        packs,
                        packs // 10,
                        day + timedelta(days=self.rng.randint(300, 800)),
                        self._batch_no(p),
                    )
                )
        for sid, lines in orders.items():
            # A few items stop arriving, so the order list and "out of stock" have something to show
            if day > self.today - timedelta(days=25):
                lines = [ln for ln in lines if ln[0].brand not in {"Azitrex", "Esonex", "Losanex"}]
            if lines:
                supplier = next(s for s in self.suppliers.values() if s.id == sid)
                self._purchase(supplier, day, lines)

    # ---------- sales ----------

    def _day_of_sales(self, day: date, partial: bool):
        rng, db = self.rng, self.db
        weekend_boost = 1.25 if day.weekday() in (4, 5) else 1.0
        bills = int(rng.gauss(58, 7) * weekend_boost)
        now_local = datetime.now(TZ)
        close_hour = now_local.hour if partial else 23
        if partial and close_hour < 10:
            return
        catalog = [p for p in self.products if self.demand[p.id]]
        weights = [self.demand[p.id] for p in catalog]
        times = sorted(
            rng.uniform(9.0, close_hour - 0.1)
            for _ in range(bills if not partial else int(bills * (close_hour - 9) / 14))
        )
        for t in times:
            sale = None
            sold_at = at(day, int(t), int((t % 1) * 60))
            set_clock(sold_at)
            n = rng.choice([1, 1, 1, 2, 2, 3, 4])
            picks = {p.id: p for p in rng.choices(catalog, weights=weights, k=n)}.values()
            lines = []
            needs_rx = False
            controlled = False
            for p in picks:
                if p.pack_size == 1:
                    qty, unit = rng.choice([1, 1, 1, 2]), "pack"
                elif p.generic.category in ("Antidiabetic", "Antihypertensive", "Cholesterol", "Thyroid"):
                    qty, unit = (
                        (1, "pack")
                        if rng.random() < 0.5
                        else (rng.choice([2, 3]), "strip" if p.strip_size else "unit")
                    )
                elif p.strip_size:
                    qty, unit = rng.choice([1, 1, 2, 3]), "strip"
                else:
                    qty, unit = rng.choice([5, 10, 10]), "unit"
                if unit == "unit" and not p.sell_loose:
                    qty, unit = 1, "pack"
                needs_rx |= p.schedule in ("rx", "controlled")
                controlled |= p.schedule == "controlled"
                lines.append(LineRequest(p, qty, unit, Decimal(0)))
            seller = self.pharmacist if controlled or rng.random() < 0.35 else self.cashier
            customer = rng.choice(self.customers) if rng.random() < 0.3 else None
            method = rng.choices(
                [PayMethod.CASH, PayMethod.CARD, PayMethod.MOBILE_WALLET], weights=[72, 12, 16]
            )[0]
            if customer and customer.credit_limit > 0 and rng.random() < 0.35:
                method = PayMethod.CREDIT
            if rng.random() < 0.15:
                for ln in lines:
                    ln.discount_percent = Decimal(rng.choice([2, 3, 5]))
            try:
                with db.begin_nested():
                    sale, _ = create_sale(
                        db,
                        self.company,
                        seller,
                        client_ref=uuid.uuid4().hex,
                        lines=lines,
                        today=day,
                        payment_method=method,
                        tendered=Decimal(0),
                        customer=customer,
                        patient_name=(
                            customer.full_name if customer else f"{rng.choice(FIRST)} {rng.choice(LAST)}"
                        )
                        if controlled
                        else (customer.full_name if customer and needs_rx else ""),
                        doctor_name=rng.choice(DOCTORS) if needs_rx else "",
                        prescription_ref=f"RX-{rng.randint(10000, 99999)}" if needs_rx else "",
                        offline=False,
                        sold_at=sold_at,
                    )
                if method == PayMethod.CASH and rng.random() < 0.5:
                    sale.tendered = money((int(sale.total) // 500 + 1) * 500)
            except Exception:
                # Out of stock or udhaar limit reached: record it like the counter would
                if rng.random() < 0.5:
                    p = lines[0].product
                    db.add(
                        ShortItem(
                            company_id=self.company.id,
                            product_id=p.id,
                            quantity=p.strip_size or 1,
                            created_by_id=seller.id,
                            status=ShortStatus.ARRIVED,
                            closed_at=sold_at,
                        )
                    )
            # Occasional returns of a sealed strip
            if sale is not None and rng.random() < 0.01 and sale.lines:
                line = sale.lines[0]
                if line.quantity > 1 and line.batch_id:
                    return_items(
                        db,
                        self.company,
                        sale,
                        self.pharmacist,
                        [(line.id, 1)],
                        "wrong medicine bought",
                        True,
                        day,
                    )
        # Udhaar payments
        for c in self.customers:
            if c.credit_limit > 0 and rng.random() < 0.06:
                from .services.sales import customer_balance

                owed = customer_balance(db, c)
                if owed > 0:
                    set_clock(at(day, 18, rng.randint(0, 59)))
                    db.add(
                        CustomerPayment(
                            company_id=self.company.id,
                            customer_id=c.id,
                            amount=money(owed * Decimal(rng.choice(["0.5", "1"]))),
                            method=PayMethod.CASH,
                            received_by_id=self.cashier.id,
                        )
                    )
        db.flush()

    def _day_end(self, day: date):
        rng, db = self.rng, self.db
        # Fridge readings
        for hour in (10, 18):
            set_clock(at(day, hour, rng.randint(0, 20)))
            temp = Decimal(str(round(rng.uniform(3.2, 7.4), 1)))
            if day == self.today - timedelta(days=9) and hour == 18:
                temp = Decimal("10.5")  # power cut
            db.add(
                TempLog(
                    company_id=self.company.id,
                    temperature=temp,
                    recorded_by_id=self.pharmacist.id,
                    note="power cut, generator started late" if temp > 8 else "",
                )
            )
        # Expenses
        db.add(
            Expense(
                company_id=self.company.id,
                category="Tea and food",
                amount=Decimal(rng.choice([300, 450, 600])),
                paid_from_cash=True,
                spent_on=day,
                created_by_id=self.cashier.id,
            )
        )
        if day.day == 1:
            for cat, amount, cash in (
                ("Rent", 45000, False),
                ("Salaries", 95000, False),
                ("Electricity", 21000, False),
            ):
                db.add(
                    Expense(
                        company_id=self.company.id,
                        category=cat,
                        amount=Decimal(amount),
                        paid_from_cash=cash,
                        spent_on=day,
                        created_by_id=self.owner.id,
                    )
                )
        if day.weekday() == 2:
            db.add(
                Expense(
                    company_id=self.company.id,
                    category="Transport",
                    amount=Decimal(rng.choice([800, 1200])),
                    description="Delivery rider fuel",
                    paid_from_cash=True,
                    spent_on=day,
                    created_by_id=self.cashier.id,
                )
            )
        db.flush()
        # Supplier payments on due invoices (weekly)
        if day.weekday() == 0:
            for s in self.suppliers.values():
                bal = supplier_balances(db, self.company.id).get(s.id)
                due = db.scalars(
                    select(Purchase).where(Purchase.supplier_id == s.id, Purchase.due_date <= day)
                ).all()
                due_total = sum((x.total for x in due), Decimal(0))
                paid = bal["paid"] if bal else Decimal(0)
                if due_total - paid > 0:
                    set_clock(at(day, 15))
                    db.add(
                        SupplierPayment(
                            company_id=self.company.id,
                            supplier_id=s.id,
                            amount=money(due_total - paid),
                            method=PayMethod.BANK_TRANSFER,
                            reference=f"IBFT-{rng.randint(100000, 999999)}",
                            paid_on=day,
                            created_by_id=self.owner.id,
                        )
                    )
            db.flush()
        # Cash close
        set_clock(at(day, 23, 30))
        summary = cash_summary(db, self.company, day, Decimal(5000))
        diff = Decimal(rng.choice([0, 0, 0, 0, -50, 20, -100, 0]))
        db.add(
            CashClose(
                company_id=self.company.id,
                day=day,
                opening_float=Decimal(5000),
                expected=summary["expected"],
                counted=summary["expected"] + diff,
                difference=diff,
                closed_by_id=self.cashier.id,
                note="short change given" if diff < 0 else "",
            )
        )
        db.flush()

    # ---------- the current state of things ----------

    def _finishing_touches(self):
        db, rng, company, today = self.db, self.rng, self.company, self.today
        by_brand = {p.brand: p for p in self.products}
        # Short book: customers asking for things today
        for brand, name, phone, source in (
            ("Azitrex", "Saima Raza", "0301 2223344", ShortSource.COUNTER),
            ("Esonex", "", "", ShortSource.COUNTER),
            ("Losanex", "Tariq Mirza", "0333 4455667", ShortSource.ONLINE),
        ):
            p = by_brand[brand]
            db.add(
                ShortItem(
                    company_id=company.id,
                    product_id=p.id,
                    quantity=p.strip_size or p.pack_size,
                    customer_name=name,
                    customer_phone=phone,
                    source=source,
                    created_by_id=self.cashier.id,
                )
            )
        for name in NOT_IN_CATALOG[:3]:
            db.add(
                ShortItem(
                    company_id=company.id,
                    requested_name=name,
                    quantity=1,
                    created_by_id=self.cashier.id,
                    customer_name=rng.choice(FIRST),
                    customer_phone=f"0321 {rng.randint(1000000, 9999999)}",
                )
            )
        # Refills for chronic patients
        chronic = [
            p
            for p in self.products
            if p.generic.category in ("Antidiabetic", "Antihypertensive", "Cholesterol", "Thyroid", "Insulin")
        ]
        for i, c in enumerate(self.customers[:12]):
            p = chronic[i % len(chronic)]
            db.add(
                Refill(
                    company_id=company.id,
                    customer_id=c.id,
                    product_id=p.id,
                    quantity=p.pack_size if p.pack_size <= 30 else 30,
                    every_days=30,
                    next_due=today + timedelta(days=rng.randint(-2, 20)),
                )
            )
        # Return claims: one credited, one sent, one draft built from the expiry page
        risk = [r for r in expiry_risk(db, company, today) if r.level in ("return_now", "discount")]
        for i, r in enumerate(risk[:3]):
            supplier = r.batch.supplier or r.batch.product.preferred_supplier
            set_clock(datetime.now(UTC) - timedelta(days=(3 - i) * 6))
            claim = ReturnClaim(
                company_id=company.id,
                supplier_id=supplier.id,
                supplier=supplier,
                number=next_number(db, company, "claim_seq", "CLM", 5),
            )
            claim.lines.append(
                ClaimLine(
                    batch_id=r.batch.id,
                    batch=r.batch,
                    quantity=max(1, r.at_risk // 2),
                    unit_cost=r.batch.unit_cost,
                )
            )
            db.add(claim)
            db.flush()
            if i < 2:
                send_claim(db, claim, self.store)
            if i == 0:
                claim.status = ClaimStatus.CREDITED
                claim.credited_amount = money(claim.value * Decimal("0.9"))
                claim.credit_note_no = f"CN-{rng.randint(1000, 9999)}"
                claim.closed_at = datetime.now(UTC) - timedelta(days=2)
        set_clock(None)
        # A posted cycle count with a small shortage, and an open one
        rack_batches = db.scalars(
            select(Batch)
            .join(Product)
            .where(Product.company_id == company.id, Product.rack == "A1", Batch.quantity > 0)
        ).all()
        count = StockCount(company_id=company.id, title="Rack A1", created_by_id=self.store.id)
        for j, b in enumerate(rack_batches):
            counted = b.quantity - (10 if j == 1 else 0)
            count.lines.append(
                CountLine(
                    batch_id=b.id,
                    batch=b,
                    expected=b.quantity,
                    counted=counted,
                    reason="strip missing" if j == 1 else "",
                )
            )
        db.add(count)
        db.flush()
        for ln in count.lines:
            if ln.counted != ln.expected:
                move(
                    db,
                    ln.batch,
                    ln.counted - ln.expected,
                    MovementKind.COUNT,
                    self.pharmacist,
                    ref_type="count",
                    ref_id=count.id,
                    reason=ln.reason,
                )
        count.status = CountStatus.POSTED
        count.posted_at = datetime.now(UTC) - timedelta(days=3)
        c2 = StockCount(company_id=company.id, title="Rack C1 (antibiotics)", created_by_id=self.store.id)
        for b in db.scalars(
            select(Batch)
            .join(Product)
            .where(Product.company_id == company.id, Product.rack == "C1", Batch.quantity > 0)
        ):
            c2.lines.append(CountLine(batch_id=b.id, batch=b, expected=b.quantity))
        db.add(c2)
        # One offline bill that sold more than the system had
        p = by_brand["Azitrex"]
        left = available_units(db, p.id, today)
        if left:  # a clinic bought the last boxes yesterday evening
            set_clock(at(today - timedelta(days=1), 20, 15))
            create_sale(
                db,
                company,
                self.pharmacist,
                client_ref=uuid.uuid4().hex,
                lines=[LineRequest(p, left, "unit", Decimal(0))],
                today=today - timedelta(days=1),
                payment_method=PayMethod.CASH,
                tendered=Decimal(0),
                customer=None,
                patient_name="City Care Clinic (demo)",
                doctor_name="Dr. Kamran Aslam",
                prescription_ref="RX-CLINIC-1",
                offline=False,
                sold_at=at(today - timedelta(days=1), 20, 15),
            )
            set_clock(None)
        extra = 6
        sale, _ = create_sale(
            db,
            company,
            self.cashier,
            client_ref=uuid.uuid4().hex,
            lines=[LineRequest(p, extra, "unit", Decimal(0))],
            today=today,
            payment_method=PayMethod.CASH,
            tendered=Decimal(0),
            customer=None,
            patient_name="",
            doctor_name="Dr. Adeel Shah",
            prescription_ref="RX-55120",
            offline=True,
            sold_at=datetime.now(UTC) - timedelta(hours=2),
        )
        db.flush()


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--reset", action="store_true", help="delete the demo pharmacy first")
    args = parser.parse_args()
    with SessionLocal() as db:
        if args.reset:
            _reset(db)
        elif db.scalar(select(Company.id).where(Company.slug == SLUG)):
            print("Demo pharmacy already exists. Use --reset to recreate it.")
            return
        company = Demo(db).build()
        print(f"Created demo pharmacy '{company.name}'. Sign in as owner@example.com / {PASSWORD}")


if __name__ == "__main__":
    main()
