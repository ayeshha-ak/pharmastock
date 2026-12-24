"""Database tables.

Stock is always counted in the smallest unit a product is sold in (a tablet, a bottle, a tube). Packs and
strips are only a way of displaying and entering that number. Every change to stock is written to
stock_movements, and batches.quantity is a running total of those movements.
"""

import secrets
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base, UTCDateTime, utcnow

Money = Numeric(14, 2)
UnitMoney = Numeric(14, 4)  # price of one tablet can be Rs 3.4567


def new_code() -> str:
    return secrets.token_urlsafe(9)


class Role(StrEnum):
    OWNER = "owner"
    PHARMACIST = "pharmacist"
    CASHIER = "cashier"
    STOREKEEPER = "storekeeper"


class Form(StrEnum):
    TABLET = "tablet"
    CAPSULE = "capsule"
    SYRUP = "syrup"
    SUSPENSION = "suspension"
    INJECTION = "injection"
    DROPS = "drops"
    CREAM = "cream"
    INHALER = "inhaler"
    SACHET = "sachet"
    DEVICE = "device"
    OTHER = "other"


class Schedule(StrEnum):
    OTC = "otc"  # over the counter
    RX = "rx"  # needs a prescription
    CONTROLLED = "controlled"  # needs a prescription, a pharmacist and an entry in the register


class MovementKind(StrEnum):
    PURCHASE = "purchase"
    SALE = "sale"
    SALE_RETURN = "sale_return"
    SUPPLIER_RETURN = "supplier_return"
    COUNT = "count"
    ADJUSTMENT = "adjustment"
    WRITE_OFF = "write_off"


class PurchaseStatus(StrEnum):
    DRAFT = "draft"
    POSTED = "posted"


class PayMethod(StrEnum):
    CASH = "cash"
    CARD = "card"
    MOBILE_WALLET = "mobile_wallet"
    BANK_TRANSFER = "bank_transfer"
    CREDIT = "credit"  # udhaar: added to the customer's account


class SaleStatus(StrEnum):
    COMPLETED = "completed"
    VOIDED = "voided"


class ClaimStatus(StrEnum):
    DRAFT = "draft"
    SENT = "sent"
    CREDITED = "credited"
    REJECTED = "rejected"


class ShortStatus(StrEnum):
    OPEN = "open"
    ORDERED = "ordered"
    ARRIVED = "arrived"
    CANCELLED = "cancelled"


class ShortSource(StrEnum):
    COUNTER = "counter"
    ONLINE = "online"  # customer request from the public page


class CountStatus(StrEnum):
    OPEN = "open"
    POSTED = "posted"


class Company(Base):
    """A pharmacy (one shop). Every other row belongs to exactly one company."""

    __tablename__ = "companies"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    slug: Mapped[str] = mapped_column(String(60), unique=True, index=True)
    city: Mapped[str] = mapped_column(String(80), default="")
    address: Mapped[str] = mapped_column(String(200), default="")
    phone: Mapped[str] = mapped_column(String(30), default="")
    email: Mapped[str] = mapped_column(String(160), default="")
    license_no: Mapped[str] = mapped_column(String(60), default="")
    timezone: Mapped[str] = mapped_column(String(60), default="Asia/Karachi")
    currency: Mapped[str] = mapped_column(String(8), default="PKR")
    # Rules
    near_expiry_days: Mapped[int] = mapped_column(Integer, default=90)
    dead_stock_days: Mapped[int] = mapped_column(Integer, default=90)
    cover_days: Mapped[int] = mapped_column(Integer, default=14)  # how many days of stock an order covers
    cashier_max_discount: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("5"))
    staff_max_discount: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("15"))
    fridge_min_c: Mapped[Decimal] = mapped_column(Numeric(4, 1), default=Decimal("2"))
    fridge_max_c: Mapped[Decimal] = mapped_column(Numeric(4, 1), default=Decimal("8"))
    receipt_footer: Mapped[str] = mapped_column(
        String(300), default="Medicines once sold are returned only in sealed packs with this receipt."
    )
    public_page_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # Counters for document numbers
    sale_seq: Mapped[int] = mapped_column(Integer, default=0)
    purchase_seq: Mapped[int] = mapped_column(Integer, default=0)
    claim_seq: Mapped[int] = mapped_column(Integer, default=0)
    return_seq: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    users: Mapped[list["User"]] = relationship(back_populates="company")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(160), unique=True)
    full_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(20), default=Role.CASHIER)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    session_version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    company: Mapped[Company] = relationship(back_populates="users", lazy="joined")


class Generic(Base):
    """A salt or formula, e.g. Paracetamol. Brands with the same generic and strength are substitutes."""

    __tablename__ = "generics"
    __table_args__ = (UniqueConstraint("company_id", "name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(60), default="")  # e.g. Analgesic, Antibiotic
    caution: Mapped[str] = mapped_column(String(300), default="")  # shown at the counter


class Supplier(Base):
    """A distributor the pharmacy buys from."""

    __tablename__ = "suppliers"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    contact_person: Mapped[str] = mapped_column(String(120), default="")
    phone: Mapped[str] = mapped_column(String(30), default="")
    email: Mapped[str] = mapped_column(String(160), default="")
    address: Mapped[str] = mapped_column(String(200), default="")
    manufacturers: Mapped[str] = mapped_column(String(300), default="")  # companies they distribute
    credit_days: Mapped[int] = mapped_column(Integer, default=30)
    lead_time_days: Mapped[int] = mapped_column(Integer, default=2)
    # They take back stock until this many days before expiry (0 = until the expiry day).
    return_cutoff_days: Mapped[int] = mapped_column(Integer, default=30)
    notes: Mapped[str] = mapped_column(Text, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (
        UniqueConstraint("company_id", "barcode"),
        Index("ix_products_company_name", "company_id", "brand"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    brand: Mapped[str] = mapped_column(String(160))
    generic_id: Mapped[int | None] = mapped_column(ForeignKey("generics.id", ondelete="SET NULL"))
    strength: Mapped[str] = mapped_column(String(60), default="")
    form: Mapped[str] = mapped_column(String(20), default=Form.TABLET)
    manufacturer: Mapped[str] = mapped_column(String(120), default="")
    barcode: Mapped[str | None] = mapped_column(String(60))
    rack: Mapped[str] = mapped_column(String(20), default="")  # shelf location shown at the counter
    schedule: Mapped[str] = mapped_column(String(12), default=Schedule.OTC)
    cold_chain: Mapped[bool] = mapped_column(Boolean, default=False)
    # Pack structure: a pack holds pack_size units; a strip (optional) holds strip_size units.
    unit_label: Mapped[str] = mapped_column(String(20), default="tablet")
    pack_label: Mapped[str] = mapped_column(String(20), default="box")
    pack_size: Mapped[int] = mapped_column(Integer, default=1)
    strip_size: Mapped[int | None] = mapped_column(Integer)
    sell_loose: Mapped[bool] = mapped_column(Boolean, default=True)
    pack_mrp: Mapped[Decimal] = mapped_column(Money, default=0)  # latest printed price of a pack
    max_discount: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))  # e.g. 0 for no-discount items
    reorder_level: Mapped[int | None] = mapped_column(Integer)  # in units; None = worked out from sales
    preferred_supplier_id: Mapped[int | None] = mapped_column(ForeignKey("suppliers.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    generic: Mapped[Generic | None] = relationship(lazy="joined")
    preferred_supplier: Mapped[Supplier | None] = relationship()
    batches: Mapped[list["Batch"]] = relationship(back_populates="product", order_by="Batch.expiry")

    @property
    def display_name(self) -> str:
        return " ".join(x for x in [self.brand, self.strength] if x)

    @property
    def unit_mrp(self) -> Decimal:
        return Decimal(self.pack_mrp) / max(self.pack_size, 1)


class Batch(Base):
    __tablename__ = "batches"
    __table_args__ = (UniqueConstraint("product_id", "batch_no"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    batch_no: Mapped[str] = mapped_column(String(40))
    expiry: Mapped[date] = mapped_column(Date, index=True)
    quantity: Mapped[int] = mapped_column(Integer, default=0)  # units on the shelf
    unit_cost: Mapped[Decimal] = mapped_column(UnitMoney, default=0)  # after bonus and discount
    unit_mrp: Mapped[Decimal] = mapped_column(UnitMoney, default=0)  # printed price on this batch
    supplier_id: Mapped[int | None] = mapped_column(ForeignKey("suppliers.id", ondelete="SET NULL"))
    received_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    product: Mapped[Product] = relationship(back_populates="batches")
    supplier: Mapped[Supplier | None] = relationship()


class StockMovement(Base):
    """Append-only ledger. Rows are never edited or deleted."""

    __tablename__ = "stock_movements"
    __table_args__ = (Index("ix_movements_product_time", "product_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("batches.id", ondelete="SET NULL"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    quantity: Mapped[int] = mapped_column(Integer)  # + in, - out (units)
    balance_after: Mapped[int] = mapped_column(Integer, default=0)  # batch balance after this movement
    unit_cost: Mapped[Decimal] = mapped_column(UnitMoney, default=0)
    ref_type: Mapped[str] = mapped_column(String(20), default="")
    ref_id: Mapped[int | None] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(200), default="")
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    user: Mapped[User | None] = relationship()
    batch: Mapped[Batch | None] = relationship()


class Purchase(Base):
    """A distributor's invoice. Drafts can come from the order list; posting adds the stock."""

    __tablename__ = "purchases"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(String(20))
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id", ondelete="RESTRICT"), index=True)
    supplier_invoice_no: Mapped[str] = mapped_column(String(60), default="")
    invoice_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(10), default=PurchaseStatus.DRAFT)
    extra_discount: Mapped[Decimal] = mapped_column(Money, default=0)  # invoice-level discount
    tax: Mapped[Decimal] = mapped_column(Money, default=0)
    total: Mapped[Decimal] = mapped_column(Money, default=0)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    posted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    supplier: Mapped[Supplier] = relationship(lazy="joined")
    lines: Mapped[list["PurchaseLine"]] = relationship(
        back_populates="purchase", cascade="all, delete-orphan", order_by="PurchaseLine.position"
    )


class PurchaseLine(Base):
    __tablename__ = "purchase_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_id: Mapped[int] = mapped_column(ForeignKey("purchases.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="RESTRICT"))
    position: Mapped[int] = mapped_column(Integer, default=0)
    batch_no: Mapped[str] = mapped_column(String(40), default="")
    expiry: Mapped[date | None] = mapped_column(Date)
    packs: Mapped[int] = mapped_column(Integer, default=0)
    bonus_packs: Mapped[int] = mapped_column(Integer, default=0)  # "10 + 1" schemes
    pack_price: Mapped[Decimal] = mapped_column(Money, default=0)  # trade price
    discount_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0)
    pack_mrp: Mapped[Decimal] = mapped_column(Money, default=0)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("batches.id", ondelete="SET NULL"))

    purchase: Mapped[Purchase] = relationship(back_populates="lines")
    product: Mapped[Product] = relationship(lazy="joined")


class SupplierPayment(Base):
    __tablename__ = "supplier_payments"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id", ondelete="CASCADE"), index=True)
    amount: Mapped[Decimal] = mapped_column(Money)
    method: Mapped[str] = mapped_column(String(20), default=PayMethod.BANK_TRANSFER)
    reference: Mapped[str] = mapped_column(String(80), default="")
    paid_on: Mapped[date] = mapped_column(Date)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (UniqueConstraint("company_id", "phone"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    full_name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(30))
    email: Mapped[str] = mapped_column(String(160), default="")
    allergies: Mapped[str] = mapped_column(String(300), default="")  # warned at the counter
    notes: Mapped[str] = mapped_column(Text, default="")
    credit_limit: Mapped[Decimal] = mapped_column(Money, default=0)  # 0 = no udhaar
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class CustomerPayment(Base):
    """Money a customer pays against their udhaar balance."""

    __tablename__ = "customer_payments"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"), index=True)
    amount: Mapped[Decimal] = mapped_column(Money)
    method: Mapped[str] = mapped_column(String(20), default=PayMethod.CASH)
    note: Mapped[str] = mapped_column(String(200), default="")
    received_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Refill(Base):
    """A regular medicine a customer buys, e.g. a monthly BP tablet, with the next date it runs out."""

    __tablename__ = "refills"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    quantity: Mapped[int] = mapped_column(Integer)  # units per refill
    every_days: Mapped[int] = mapped_column(Integer, default=30)
    next_due: Mapped[date] = mapped_column(Date, index=True)
    last_contacted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    reminded_for: Mapped[date | None] = mapped_column(Date)  # due date the last email was about
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    customer: Mapped[Customer] = relationship(lazy="joined")
    product: Mapped[Product] = relationship(lazy="joined")


class Sale(Base):
    __tablename__ = "sales"
    __table_args__ = (
        UniqueConstraint("company_id", "client_ref"),
        Index("ix_sales_company_time", "company_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(String(20))
    client_ref: Mapped[str] = mapped_column(String(64))  # set by the counter; makes retries safe
    status: Mapped[str] = mapped_column(String(10), default=SaleStatus.COMPLETED)
    customer_id: Mapped[int | None] = mapped_column(ForeignKey("customers.id", ondelete="SET NULL"))
    cashier_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    subtotal: Mapped[Decimal] = mapped_column(Money, default=0)  # at printed prices
    discount: Mapped[Decimal] = mapped_column(Money, default=0)
    total: Mapped[Decimal] = mapped_column(Money, default=0)
    cost: Mapped[Decimal] = mapped_column(Money, default=0)
    payment_method: Mapped[str] = mapped_column(String(20), default=PayMethod.CASH)
    tendered: Mapped[Decimal] = mapped_column(Money, default=0)
    # Prescription details, required when the bill has prescription or controlled medicines
    patient_name: Mapped[str] = mapped_column(String(120), default="")
    doctor_name: Mapped[str] = mapped_column(String(120), default="")
    prescription_ref: Mapped[str] = mapped_column(String(80), default="")
    approved_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    offline: Mapped[bool] = mapped_column(Boolean, default=False)
    sold_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)  # time at the counter
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)  # time it reached us
    void_reason: Mapped[str] = mapped_column(String(200), default="")

    customer: Mapped[Customer | None] = relationship(lazy="joined")
    cashier: Mapped[User | None] = relationship(foreign_keys=[cashier_id], lazy="joined")
    approved_by: Mapped[User | None] = relationship(foreign_keys=[approved_by_id])
    lines: Mapped[list["SaleLine"]] = relationship(
        back_populates="sale", cascade="all, delete-orphan", order_by="SaleLine.id"
    )


class SaleLine(Base):
    __tablename__ = "sale_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="RESTRICT"), index=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("batches.id", ondelete="SET NULL"))
    quantity: Mapped[int] = mapped_column(Integer)  # units
    unit_price: Mapped[Decimal] = mapped_column(UnitMoney)
    discount: Mapped[Decimal] = mapped_column(Money, default=0)
    total: Mapped[Decimal] = mapped_column(Money, default=0)
    unit_cost: Mapped[Decimal] = mapped_column(UnitMoney, default=0)
    returned: Mapped[int] = mapped_column(Integer, default=0)
    # Offline bills can sell stock the server thinks is gone; those lines wait for a stock check.
    needs_review: Mapped[bool] = mapped_column(Boolean, default=False)
    review_note: Mapped[str] = mapped_column(String(200), default="")

    sale: Mapped[Sale] = relationship(back_populates="lines")
    product: Mapped[Product] = relationship(lazy="joined")
    batch: Mapped[Batch | None] = relationship(lazy="joined")


class SaleReturn(Base):
    __tablename__ = "sale_returns"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(String(20))
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id", ondelete="CASCADE"), index=True)
    refund: Mapped[Decimal] = mapped_column(Money, default=0)
    method: Mapped[str] = mapped_column(String(20), default=PayMethod.CASH)
    reason: Mapped[str] = mapped_column(String(200), default="")
    restocked: Mapped[bool] = mapped_column(Boolean, default=True)
    items: Mapped[list] = mapped_column(JSON, default=list)  # [{sale_line_id, quantity, amount}]
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class ReturnClaim(Base):
    """Stock sent back to a distributor, usually because it is close to expiry."""

    __tablename__ = "return_claims"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(String(20))
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id", ondelete="RESTRICT"), index=True)
    status: Mapped[str] = mapped_column(String(10), default=ClaimStatus.DRAFT)
    value: Mapped[Decimal] = mapped_column(Money, default=0)  # at cost
    credited_amount: Mapped[Decimal] = mapped_column(Money, default=0)
    credit_note_no: Mapped[str] = mapped_column(String(60), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    sent_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    supplier: Mapped[Supplier] = relationship(lazy="joined")
    lines: Mapped[list["ClaimLine"]] = relationship(back_populates="claim", cascade="all, delete-orphan")


class ClaimLine(Base):
    __tablename__ = "claim_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    claim_id: Mapped[int] = mapped_column(ForeignKey("return_claims.id", ondelete="CASCADE"), index=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id", ondelete="RESTRICT"))
    quantity: Mapped[int] = mapped_column(Integer)
    unit_cost: Mapped[Decimal] = mapped_column(UnitMoney, default=0)

    claim: Mapped[ReturnClaim] = relationship(back_populates="lines")
    batch: Mapped[Batch] = relationship(lazy="joined")


class ShortItem(Base):
    """The short book: something a customer asked for that we didn't have."""

    __tablename__ = "short_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="SET NULL"))
    requested_name: Mapped[str] = mapped_column(String(160), default="")
    quantity: Mapped[int] = mapped_column(Integer, default=1)  # units
    customer_name: Mapped[str] = mapped_column(String(120), default="")
    customer_phone: Mapped[str] = mapped_column(String(30), default="")
    source: Mapped[str] = mapped_column(String(10), default=ShortSource.COUNTER)
    status: Mapped[str] = mapped_column(String(10), default=ShortStatus.OPEN)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    product: Mapped[Product | None] = relationship(lazy="joined")


class StockCount(Base):
    """A cycle count: count one rack or a few products, then post the differences."""

    __tablename__ = "stock_counts"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(10), default=CountStatus.OPEN)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    posted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    lines: Mapped[list["CountLine"]] = relationship(
        back_populates="count", cascade="all, delete-orphan", order_by="CountLine.id"
    )


class CountLine(Base):
    __tablename__ = "count_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    count_id: Mapped[int] = mapped_column(ForeignKey("stock_counts.id", ondelete="CASCADE"), index=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id", ondelete="CASCADE"))
    expected: Mapped[int] = mapped_column(Integer)
    counted: Mapped[int | None] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(120), default="")

    count: Mapped[StockCount] = relationship(back_populates="lines")
    batch: Mapped[Batch] = relationship(lazy="joined")


class TempLog(Base):
    """Fridge temperature readings for insulin, vaccines and other cold-chain items."""

    __tablename__ = "temp_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    temperature: Mapped[Decimal] = mapped_column(Numeric(4, 1))
    note: Mapped[str] = mapped_column(String(200), default="")
    recorded_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    recorded_by: Mapped[User | None] = relationship()


class Expense(Base):
    """Shop expenses: rent, electricity, salaries, petty cash."""

    __tablename__ = "expenses"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(200), default="")
    amount: Mapped[Decimal] = mapped_column(Money)
    paid_from_cash: Mapped[bool] = mapped_column(Boolean, default=True)  # out of the counter drawer
    spent_on: Mapped[date] = mapped_column(Date)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class CashClose(Base):
    """End-of-day drawer count: what should be in the drawer against what is."""

    __tablename__ = "cash_closes"
    __table_args__ = (UniqueConstraint("company_id", "day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date)
    opening_float: Mapped[Decimal] = mapped_column(Money, default=0)
    expected: Mapped[Decimal] = mapped_column(Money, default=0)
    counted: Mapped[Decimal] = mapped_column(Money, default=0)
    difference: Mapped[Decimal] = mapped_column(Money, default=0)
    breakdown: Mapped[dict] = mapped_column(JSON, default=dict)
    note: Mapped[str] = mapped_column(String(300), default="")
    closed_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    closed_by: Mapped[User | None] = relationship()


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(40))
    recipient: Mapped[str] = mapped_column(String(160))
    subject: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), default="sent")
    error: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(60))
    entity: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[int | None] = mapped_column(Integer)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    ip: Mapped[str] = mapped_column(String(45), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)

    user: Mapped[User | None] = relationship()
