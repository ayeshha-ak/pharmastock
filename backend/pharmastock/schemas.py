from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator

from .models import Form, PayMethod, Role, Schedule

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)]
Slug = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[a-z0-9][a-z0-9-]{2,58}$")
]
Percent = Annotated[Decimal, Field(ge=0, le=100)]
Amount = Annotated[Decimal, Field(ge=0, le=100_000_000)]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- auth and company ----------


class RegisterIn(BaseModel):
    pharmacy_name: Name
    slug: Slug
    full_name: Name
    email: EmailStr
    password: Annotated[str, Field(min_length=8, max_length=128)]
    city: Short = ""
    phone: Phone = ""
    starter_catalog: bool = True


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class PasswordChangeIn(BaseModel):
    current_password: str
    new_password: Annotated[str, Field(min_length=8, max_length=128)]


class CompanyOut(ORM):
    id: int
    name: str
    slug: str
    city: str
    address: str
    phone: str
    email: str
    license_no: str
    timezone: str
    currency: str
    near_expiry_days: int
    dead_stock_days: int
    cover_days: int
    cashier_max_discount: Decimal
    staff_max_discount: Decimal
    fridge_min_c: Decimal
    fridge_max_c: Decimal
    receipt_footer: str
    public_page_enabled: bool


class CompanyUpdate(BaseModel):
    name: Name | None = None
    city: Short | None = None
    address: Short | None = None
    phone: Phone | None = None
    email: EmailStr | None = None
    license_no: Short | None = None
    timezone: Short | None = None
    near_expiry_days: Annotated[int, Field(ge=7, le=365)] | None = None
    dead_stock_days: Annotated[int, Field(ge=30, le=365)] | None = None
    cover_days: Annotated[int, Field(ge=3, le=90)] | None = None
    cashier_max_discount: Percent | None = None
    staff_max_discount: Percent | None = None
    fridge_min_c: Annotated[Decimal, Field(ge=-30, le=30)] | None = None
    fridge_max_c: Annotated[Decimal, Field(ge=-30, le=30)] | None = None
    receipt_footer: Annotated[str, StringConstraints(max_length=300)] | None = None
    public_page_enabled: bool | None = None


class UserOut(ORM):
    id: int
    email: str
    full_name: str
    role: Role
    is_active: bool
    last_login_at: datetime | None


class MeOut(BaseModel):
    user: UserOut
    company: CompanyOut


class StaffIn(BaseModel):
    full_name: Name
    email: EmailStr
    role: Role
    password: Annotated[str, Field(min_length=8, max_length=128)]


class StaffUpdate(BaseModel):
    full_name: Name | None = None
    role: Role | None = None
    is_active: bool | None = None


# ---------- catalog ----------


class GenericIn(BaseModel):
    name: Name
    category: Short = ""
    caution: Short = ""


class GenericOut(ORM):
    id: int
    name: str
    category: str
    caution: str


class ProductIn(BaseModel):
    brand: Name
    generic: Short = ""  # name; created if new
    strength: Short = ""
    form: Form = Form.TABLET
    manufacturer: Short = ""
    barcode: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None = None
    rack: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, max_length=20)] = ""
    schedule: Schedule = Schedule.OTC
    cold_chain: bool = False
    unit_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)] = (
        "tablet"
    )
    pack_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)] = "box"
    pack_size: Annotated[int, Field(ge=1, le=10000)] = 1
    strip_size: Annotated[int, Field(ge=1, le=1000)] | None = None
    sell_loose: bool = True
    pack_mrp: Amount = Decimal(0)
    max_discount: Percent | None = None
    reorder_level: Annotated[int, Field(ge=0)] | None = None
    preferred_supplier_id: int | None = None

    @field_validator("barcode")
    @classmethod
    def blank_barcode(cls, v: str | None) -> str | None:
        return v or None


class ProductUpdate(BaseModel):
    brand: Name | None = None
    generic: Short | None = None
    strength: Short | None = None
    form: Form | None = None
    manufacturer: Short | None = None
    barcode: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None = None
    rack: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, max_length=20)] | None = None
    schedule: Schedule | None = None
    cold_chain: bool | None = None
    unit_label: Short | None = None
    pack_label: Short | None = None
    pack_size: Annotated[int, Field(ge=1, le=10000)] | None = None
    strip_size: Annotated[int, Field(ge=1, le=1000)] | None = None
    sell_loose: bool | None = None
    pack_mrp: Amount | None = None
    max_discount: Percent | None = None
    reorder_level: Annotated[int, Field(ge=0)] | None = None
    preferred_supplier_id: int | None = None
    is_active: bool | None = None


class BatchOut(BaseModel):
    id: int
    batch_no: str
    expiry: date
    quantity: int
    quantity_text: str
    unit_mrp: Decimal
    unit_cost: Decimal | None
    supplier: str | None
    days_to_expiry: int
    state: str  # fresh | near | expired


class ProductOut(BaseModel):
    id: int
    brand: str
    display_name: str
    generic: str
    generic_id: int | None
    caution: str
    strength: str
    form: str
    manufacturer: str
    barcode: str | None
    rack: str
    schedule: str
    cold_chain: bool
    unit_label: str
    pack_label: str
    pack_size: int
    strip_size: int | None
    sell_loose: bool
    pack_mrp: Decimal
    unit_mrp: Decimal
    max_discount: Decimal | None
    reorder_level: int | None
    preferred_supplier_id: int | None
    preferred_supplier: str | None
    is_active: bool
    stock: int
    stock_text: str
    expired_stock: int
    nearest_expiry: date | None
    stock_value: Decimal | None  # at cost; hidden from cashiers
    status: str  # ok | low | out
    batches: list[BatchOut] = []


class MovementOut(BaseModel):
    id: int
    kind: str
    quantity: int
    quantity_text: str
    balance_after: int
    batch_no: str | None
    ref_type: str
    ref_id: int | None
    reason: str
    user: str | None
    created_at: datetime


class ImportIn(BaseModel):
    csv: Annotated[str, StringConstraints(max_length=2_000_000)]


class SupplierIn(BaseModel):
    name: Name
    contact_person: Short = ""
    phone: Phone = ""
    email: EmailStr | None = None
    address: Short = ""
    manufacturers: Short = ""
    credit_days: Annotated[int, Field(ge=0, le=180)] = 30
    lead_time_days: Annotated[int, Field(ge=0, le=60)] = 2
    return_cutoff_days: Annotated[int, Field(ge=-90, le=365)] = 30
    notes: Annotated[str, StringConstraints(max_length=2000)] = ""
    is_active: bool = True


class SupplierOut(ORM):
    id: int
    name: str
    contact_person: str
    phone: str
    email: str
    address: str
    manufacturers: str
    credit_days: int
    lead_time_days: int
    return_cutoff_days: int
    notes: str
    is_active: bool
    balance: Decimal = Decimal(0)
    due_soon: Decimal = Decimal(0)


class SupplierPaymentIn(BaseModel):
    amount: Annotated[Decimal, Field(gt=0, le=100_000_000)]
    method: PayMethod = PayMethod.BANK_TRANSFER
    reference: Short = ""
    paid_on: date | None = None


# ---------- purchases ----------


class PurchaseLineIn(BaseModel):
    product_id: int
    batch_no: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] = ""
    expiry: date | None = None
    packs: Annotated[int, Field(ge=0, le=100000)] = 0
    bonus_packs: Annotated[int, Field(ge=0, le=100000)] = 0
    pack_price: Amount = Decimal(0)
    discount_percent: Percent = Decimal(0)
    pack_mrp: Amount = Decimal(0)


class PurchaseIn(BaseModel):
    supplier_id: int
    supplier_invoice_no: Short = ""
    invoice_date: date | None = None
    due_date: date | None = None
    extra_discount: Amount = Decimal(0)
    tax: Amount = Decimal(0)
    notes: Annotated[str, StringConstraints(max_length=2000)] = ""
    lines: list[PurchaseLineIn] = []


class FromSuggestionsIn(BaseModel):
    supplier_id: int
    items: list[dict] = Field(default_factory=list)  # [{product_id, packs}]


# ---------- sales ----------


class SaleLineIn(BaseModel):
    product_id: int
    quantity: Annotated[int, Field(ge=1, le=100000)]
    unit: str = "unit"  # pack | strip | unit
    discount_percent: Percent = Decimal(0)


class SaleIn(BaseModel):
    client_ref: Annotated[str, StringConstraints(strip_whitespace=True, min_length=8, max_length=64)]
    lines: list[SaleLineIn]
    payment_method: PayMethod = PayMethod.CASH
    tendered: Amount = Decimal(0)
    customer_id: int | None = None
    patient_name: Short = ""
    doctor_name: Short = ""
    prescription_ref: Short = ""
    offline: bool = False
    sold_at: datetime | None = None  # counter time for offline bills


class SyncIn(BaseModel):
    sales: Annotated[list[SaleIn], Field(max_length=200)]


class SaleLineOut(BaseModel):
    id: int
    product_id: int
    product: str
    batch_no: str | None
    expiry: date | None
    quantity: int
    quantity_text: str
    unit_price: Decimal
    discount: Decimal
    total: Decimal
    returned: int
    needs_review: bool
    review_note: str
    schedule: str


class SaleOut(BaseModel):
    id: int
    number: str
    client_ref: str
    status: str
    customer_id: int | None
    customer: str | None
    cashier: str | None
    subtotal: Decimal
    discount: Decimal
    total: Decimal
    profit: Decimal | None
    payment_method: str
    tendered: Decimal
    change: Decimal
    patient_name: str
    doctor_name: str
    prescription_ref: str
    offline: bool
    sold_at: datetime
    void_reason: str
    returned_amount: Decimal
    lines: list[SaleLineOut]


class VoidIn(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]


class ReturnItemIn(BaseModel):
    sale_line_id: int
    quantity: Annotated[int, Field(ge=1)]


class ReturnIn(BaseModel):
    items: list[ReturnItemIn]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]
    restock: bool = True


class ResolveIn(BaseModel):
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]


# ---------- customers ----------


class CustomerIn(BaseModel):
    full_name: Name
    phone: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=30)]
    email: EmailStr | None = None
    allergies: Short = ""
    notes: Annotated[str, StringConstraints(max_length=2000)] = ""
    credit_limit: Amount = Decimal(0)


class CustomerUpdate(BaseModel):
    full_name: Name | None = None
    phone: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=30)] | None = None
    email: EmailStr | None = None
    allergies: Short | None = None
    notes: Annotated[str, StringConstraints(max_length=2000)] | None = None
    credit_limit: Amount | None = None


class CustomerOut(ORM):
    id: int
    full_name: str
    phone: str
    email: str
    allergies: str
    notes: str
    credit_limit: Decimal
    balance: Decimal = Decimal(0)
    last_visit: datetime | None = None
    visits: int = 0
    spent: Decimal = Decimal(0)


class CustomerPaymentIn(BaseModel):
    amount: Annotated[Decimal, Field(gt=0, le=100_000_000)]
    method: PayMethod = PayMethod.CASH
    note: Short = ""


class RefillIn(BaseModel):
    product_id: int
    quantity: Annotated[int, Field(ge=1, le=10000)]
    every_days: Annotated[int, Field(ge=1, le=365)] = 30
    next_due: date | None = None


class RefillUpdate(BaseModel):
    quantity: Annotated[int, Field(ge=1, le=10000)] | None = None
    every_days: Annotated[int, Field(ge=1, le=365)] | None = None
    next_due: date | None = None
    is_active: bool | None = None


class RefillOut(BaseModel):
    id: int
    customer_id: int
    customer: str
    phone: str
    product_id: int
    product: str
    quantity: int
    quantity_text: str
    every_days: int
    next_due: date
    last_contacted_at: datetime | None
    is_active: bool
    in_stock: bool


# ---------- operations ----------


class ShortIn(BaseModel):
    product_id: int | None = None
    requested_name: Short = ""
    quantity: Annotated[int, Field(ge=1, le=10000)] = 1
    customer_name: Short = ""
    customer_phone: Phone = ""


class ShortUpdate(BaseModel):
    status: str


class ClaimIn(BaseModel):
    supplier_id: int
    notes: Annotated[str, StringConstraints(max_length=2000)] = ""
    lines: list[dict] = Field(default_factory=list)  # [{batch_id, quantity}]


class ClaimLinesIn(BaseModel):
    lines: list[dict]
    notes: Annotated[str, StringConstraints(max_length=2000)] | None = None


class CreditIn(BaseModel):
    amount: Amount
    credit_note_no: Short = ""


class CountIn(BaseModel):
    title: Short = ""
    rack: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, max_length=20)] = ""
    product_ids: list[int] = []


class CountLineIn(BaseModel):
    line_id: int
    counted: Annotated[int, Field(ge=0)] | None
    reason: Short = ""


class AdjustIn(BaseModel):
    quantity: int  # + found, - damaged/lost (units)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]


class TempIn(BaseModel):
    temperature: Annotated[Decimal, Field(ge=-40, le=60)]
    note: Short = ""


class ExpenseIn(BaseModel):
    category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=40)]
    description: Short = ""
    amount: Annotated[Decimal, Field(gt=0, le=100_000_000)]
    paid_from_cash: bool = True
    spent_on: date | None = None


class CashCloseIn(BaseModel):
    opening_float: Amount = Decimal(0)
    counted: Amount
    note: Short = ""


# ---------- public ----------


class PublicRequestIn(BaseModel):
    full_name: Name
    phone: Annotated[str, StringConstraints(strip_whitespace=True, min_length=7, max_length=30)]
    medicine: Name
    product_id: int | None = None
    quantity: Annotated[int, Field(ge=1, le=50)] = 1
