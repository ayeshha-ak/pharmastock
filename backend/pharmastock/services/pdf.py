"""Printable documents (fpdf2, pure Python): an 80 mm counter receipt, distributor order list,
return claim note and the controlled-medicines register."""

from decimal import Decimal
from zoneinfo import ZoneInfo

from fpdf import FPDF

from ..models import Company, ReturnClaim, Sale, Supplier
from .stock import describe

INK = (11, 46, 51)
MINT = (31, 150, 128)
GREY = (100, 110, 115)


def _t(value: object) -> str:
    return str(value if value is not None else "").encode("latin-1", "replace").decode("latin-1")


def _m(company: Company, amount: Decimal | float) -> str:
    return f"{company.currency} {Decimal(amount):,.2f}"


def receipt_pdf(company: Company, sale: Sale) -> bytes:
    """Narrow receipt for thermal printers (80 mm paper, height grows with the bill)."""
    height = 120 + 9 * len(sale.lines)
    doc = FPDF(format=(80, height))
    doc.set_margins(4, 4, 4)
    doc.set_auto_page_break(False)
    doc.add_page()
    w = 72
    doc.set_font("Helvetica", "B", 12)
    doc.cell(w, 6, _t(company.name), align="C", new_x="LMARGIN", new_y="NEXT")
    doc.set_font("Helvetica", "", 7)
    for line in [
        company.address,
        company.city,
        f"Tel {company.phone}" if company.phone else "",
        f"Licence {company.license_no}" if company.license_no else "",
    ]:
        if line:
            doc.cell(w, 3.5, _t(line), align="C", new_x="LMARGIN", new_y="NEXT")
    doc.ln(1)
    local = sale.sold_at.astimezone(ZoneInfo(company.timezone))
    doc.set_font("Helvetica", "B", 8)
    doc.cell(w / 2, 4, _t(sale.number))
    doc.set_font("Helvetica", "", 8)
    doc.cell(w / 2, 4, local.strftime("%d %b %Y %H:%M"), align="R", new_x="LMARGIN", new_y="NEXT")
    who = [f"Cashier: {sale.cashier.full_name}" if sale.cashier else ""]
    if sale.customer:
        who.append(f"Customer: {sale.customer.full_name}")
    if sale.patient_name:
        who.append(f"Patient: {sale.patient_name}")
    if sale.doctor_name:
        who.append(f"Dr: {sale.doctor_name}  Rx: {sale.prescription_ref}")
    doc.set_font("Helvetica", "", 7)
    for line in who:
        if line:
            doc.cell(w, 3.5, _t(line), new_x="LMARGIN", new_y="NEXT")
    if sale.status != "completed":
        doc.set_font("Helvetica", "B", 10)
        doc.set_text_color(200, 40, 40)
        doc.cell(w, 6, "VOID", align="C", new_x="LMARGIN", new_y="NEXT")
        doc.set_text_color(0, 0, 0)
    doc.line(4, doc.get_y() + 1, 76, doc.get_y() + 1)
    doc.ln(2)
    for ln in sale.lines:
        doc.set_font("Helvetica", "B", 8)
        doc.cell(52, 4, _t(ln.product.display_name)[:34])
        doc.cell(20, 4, f"{Decimal(ln.total):,.2f}", align="R", new_x="LMARGIN", new_y="NEXT")
        doc.set_font("Helvetica", "", 6.5)
        batch = f"B:{ln.batch.batch_no} Exp:{ln.batch.expiry:%m/%y}" if ln.batch else ""
        off = f" -{Decimal(ln.discount):,.2f}" if ln.discount else ""
        doc.cell(
            w,
            3.5,
            _t(f"{describe(ln.product, ln.quantity)} x {Decimal(ln.unit_price):,.2f}{off}  {batch}"),
            new_x="LMARGIN",
            new_y="NEXT",
        )
        doc.ln(0.5)
    doc.line(4, doc.get_y() + 1, 76, doc.get_y() + 1)
    doc.ln(2)

    def row(label, value, bold=False):
        doc.set_font("Helvetica", "B" if bold else "", 9 if bold else 8)
        doc.cell(40, 4.5, _t(label))
        doc.cell(32, 4.5, _t(value), align="R", new_x="LMARGIN", new_y="NEXT")

    row("Subtotal", _m(company, sale.subtotal))
    if sale.discount:
        row("Discount", "-" + _m(company, sale.discount))
    row("Total", _m(company, sale.total), bold=True)
    method = sale.payment_method.replace("_", " ").title()
    if sale.payment_method == "credit":
        method = "Udhaar (on account)"
    row("Paid by", method)
    if sale.payment_method == "cash" and sale.tendered > sale.total:
        row("Cash", _m(company, sale.tendered))
        row("Change", _m(company, Decimal(sale.tendered) - Decimal(sale.total)))
    doc.ln(2)
    doc.set_font("Helvetica", "", 6.5)
    doc.multi_cell(w, 3, _t(company.receipt_footer), align="C")
    doc.ln(1)
    doc.cell(w, 3, "Get well soon", align="C")
    return bytes(doc.output())


class _A4(FPDF):
    def __init__(self, company: Company, title: str, subtitle: str = "", landscape: bool = False):
        super().__init__(orientation="L" if landscape else "P", format="A4")
        self.company, self.title_text, self.subtitle = company, title, subtitle
        self.set_auto_page_break(True, margin=16)
        self.add_page()

    def header(self):
        width = self.w
        self.set_fill_color(*INK)
        self.rect(0, 0, width, 24, "F")
        self.set_xy(10, 7)
        self.set_font("Helvetica", "B", 15)
        self.set_text_color(255, 255, 255)
        self.cell(width / 2, 7, _t(self.company.name))
        self.set_font("Helvetica", "B", 11)
        self.set_text_color(140, 230, 205)
        self.cell(width / 2 - 20, 7, _t(self.title_text), align="R", new_x="LMARGIN", new_y="NEXT")
        self.set_x(10)
        self.set_font("Helvetica", "", 8)
        self.set_text_color(210, 230, 230)
        contact = " | ".join(x for x in [self.company.address, self.company.city, self.company.phone] if x)
        self.cell(width / 2, 5, _t(contact))
        self.cell(width / 2 - 20, 5, _t(self.subtitle), align="R")
        self.set_y(30)
        self.set_text_color(25, 25, 25)

    def footer(self):
        self.set_y(-10)
        self.set_font("Helvetica", "", 7)
        self.set_text_color(*GREY)
        self.cell(0, 5, f"PharmaStock - page {self.page_no()}", align="C")

    def table(self, widths: list[float], headers: list[str], rows: list[list[str]], aligns: str = ""):
        self.set_font("Helvetica", "B", 8)
        self.set_fill_color(228, 244, 240)
        for w, h in zip(widths, headers, strict=True):
            self.cell(w, 7, _t(h), fill=True)
        self.ln()
        self.set_font("Helvetica", "", 8)
        for i, r in enumerate(rows):
            if i % 2:
                self.set_fill_color(248, 250, 250)
            for j, (w, v) in enumerate(zip(widths, r, strict=True)):
                align = aligns[j] if j < len(aligns) else "L"
                self.cell(w, 6, _t(v)[:60], align=align, fill=bool(i % 2))
            self.ln()


def order_pdf(company: Company, supplier: Supplier, items: list[dict]) -> bytes:
    doc = _A4(company, "PURCHASE ORDER", supplier.name)
    doc.set_font("Helvetica", "", 9)
    doc.cell(
        0,
        5,
        _t(f"To: {supplier.name}  {supplier.contact_person}  {supplier.phone}"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    doc.ln(3)
    rows = [
        [
            str(i + 1),
            it["product"],
            f"{it['suggested_packs']} {it['pack_label']}",
            it["on_hand_text"],
            ", ".join(it["reasons"]),
        ]
        for i, it in enumerate(items)
    ]
    doc.table([10, 70, 30, 35, 45], ["#", "Product", "Order", "In stock", "Why"], rows, "LLRRL")
    doc.ln(6)
    doc.set_font("Helvetica", "", 8)
    doc.set_text_color(*GREY)
    doc.multi_cell(
        0,
        4,
        "Please mention batch numbers and expiry dates on the invoice. Short-dated stock "
        "(less than 6 months) is accepted only by prior agreement.",
    )
    return bytes(doc.output())


def claim_pdf(company: Company, claim: ReturnClaim) -> bytes:
    doc = _A4(company, "RETURN CLAIM", claim.number)
    doc.set_font("Helvetica", "", 9)
    doc.cell(
        0,
        5,
        _t(f"Distributor: {claim.supplier.name}   Status: {claim.status}"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    doc.ln(3)
    rows, total = [], Decimal(0)
    for ln in claim.lines:
        value = Decimal(ln.unit_cost or ln.batch.unit_cost) * ln.quantity
        total += value
        rows.append(
            [
                ln.batch.product.display_name,
                ln.batch.batch_no,
                f"{ln.batch.expiry:%m/%Y}",
                describe(ln.batch.product, ln.quantity),
                f"{value:,.2f}",
            ]
        )
    doc.table(
        [70, 30, 25, 35, 30], ["Product", "Batch", "Expiry", "Quantity", "Value at cost"], rows, "LLLRR"
    )
    doc.ln(2)
    doc.set_font("Helvetica", "B", 10)
    doc.cell(160, 7, "Total", align="R")
    doc.cell(30, 7, f"{total:,.2f}", align="R", new_x="LMARGIN", new_y="NEXT")
    doc.ln(14)
    doc.set_font("Helvetica", "", 8)
    doc.cell(90, 5, "Handed over by: ______________________")
    doc.cell(90, 5, "Received by (distributor): ______________________")
    return bytes(doc.output())


def register_pdf(company: Company, data: dict) -> bytes:
    doc = _A4(
        company,
        "CONTROLLED MEDICINES REGISTER",
        f"{data['start']:%d %b %Y} - {data['end']:%d %b %Y}",
        landscape=True,
    )
    for product in data["products"]:
        doc.set_font("Helvetica", "B", 10)
        doc.set_text_color(*INK)
        doc.cell(
            0,
            7,
            _t(f"{product['product']}  (balance {product['balance']} {product['unit_label']})"),
            new_x="LMARGIN",
            new_y="NEXT",
        )
        doc.set_text_color(25, 25, 25)
        rows = [
            [
                f"{e['at']:%d %b %H:%M}",
                e["kind"].replace("_", " "),
                e["batch_no"] or "",
                str(e["in"] or ""),
                str(e["out"] or ""),
                str(e["balance"]),
                e["patient"],
                e["doctor"],
                e["prescription"],
                e["by"],
            ]
            for e in product["entries"]
        ] or [["", "No movements in this period", "", "", "", "", "", "", "", ""]]
        doc.table(
            [26, 24, 22, 14, 14, 16, 38, 38, 32, 34],
            ["Date", "Type", "Batch", "In", "Out", "Balance", "Patient", "Doctor", "Prescription", "By"],
            rows,
            "LLLRRRLLLL",
        )
        doc.ln(4)
    doc.set_font("Helvetica", "", 8)
    doc.cell(0, 6, "Pharmacist signature: ______________________", new_x="LMARGIN", new_y="NEXT")
    return bytes(doc.output())
