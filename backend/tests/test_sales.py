from datetime import UTC, datetime, timedelta

from conftest import add_product, days, login_as, receive, ref, sell
from sqlalchemy import func, select

from pharmastock.db import SessionLocal
from pharmastock.models import Batch, StockMovement


def batches(client, product_id):
    return {b["batch_no"]: b["quantity"] for b in client.get(f"/api/products/{product_id}").json()["batches"]}


def test_fefo_sells_the_batch_that_expires_first(owner, shop):
    pid = shop["para"]["id"]
    sale = sell(owner, [{"product_id": pid, "quantity": 12, "unit": "strip"}])  # 120 tablets
    assert float(sale["total"]) == 480.00
    # 100 from the batch that expires soonest, 20 from the later one
    assert [(ln["batch_no"], ln["quantity"]) for ln in sale["lines"]] == [("SOON1", 100), ("LATE1", 20)]
    assert batches(owner, pid) == {"LATE1": 180}


def test_cannot_sell_more_than_stock_or_expired_stock(owner, shop):
    pid = shop["para"]["id"]
    r = sell(owner, [{"product_id": pid, "quantity": 4, "unit": "pack"}], expect=409)
    assert "only 3 box" in r["detail"]
    with SessionLocal() as db:  # make the late batch expired
        b = db.scalar(select(Batch).where(Batch.batch_no == "LATE1"))
        b.expiry = datetime.now(UTC).date() - timedelta(days=1)
        db.commit()
    r = sell(owner, [{"product_id": pid, "quantity": 2, "unit": "pack"}], expect=409)
    assert "only 1 box" in r["detail"]


def test_loose_units_and_strip_rules(owner, shop):
    syrup = add_product(
        owner,
        brand="Coughzen",
        generic="Dextromethorphan",
        strength="120 ml",
        form="syrup",
        pack_size=1,
        strip_size=None,
        pack_mrp=180,
        unit_label="bottle",
        pack_label="bottle",
    )
    receive(
        owner,
        shop["supplier"],
        [
            {
                "product_id": syrup["id"],
                "batch_no": "s1",
                "expiry": days(300),
                "packs": 5,
                "pack_price": 150,
                "pack_mrp": 180,
            }
        ],
    )
    sell(owner, [{"product_id": syrup["id"], "quantity": 1, "unit": "strip"}], expect=422)
    sale = sell(
        owner,
        [
            {"product_id": shop["para"]["id"], "quantity": 7, "unit": "unit"},
            {"product_id": syrup["id"], "quantity": 2, "unit": "pack"},
        ],
    )
    assert float(sale["total"]) == 7 * 4 + 2 * 180


def test_same_client_ref_is_saved_once(owner, shop):
    body = {
        "client_ref": ref(),
        "lines": [{"product_id": shop["para"]["id"], "quantity": 1, "unit": "strip"}],
    }
    first = owner.post("/api/sales", json=body)
    again = owner.post("/api/sales", json=body)
    assert first.status_code == 201 and again.status_code == 200
    assert first.json()["number"] == again.json()["number"]
    assert sum(batches(owner, shop["para"]["id"]).values()) == 290


def test_discount_limits_by_role(owner, shop):
    cashier = login_as(owner, "cashier", "cashier@example.com")
    pid = shop["para"]["id"]
    r = sell(
        cashier, [{"product_id": pid, "quantity": 1, "unit": "strip", "discount_percent": 10}], expect=403
    )
    assert "5%" in r["detail"]
    ok = sell(cashier, [{"product_id": pid, "quantity": 1, "unit": "strip", "discount_percent": 5}])
    assert float(ok["discount"]) == 2.00 and ok["profit"] is None  # cashiers don't see profit
    owner.patch(f"/api/products/{pid}", json={"max_discount": 0})
    sell(owner, [{"product_id": pid, "quantity": 1, "unit": "strip", "discount_percent": 1}], expect=403)


def test_prescription_and_controlled_rules(owner, shop):
    rx = add_product(
        owner,
        brand="Azitrex",
        generic="Azithromycin",
        strength="500 mg",
        pack_size=6,
        strip_size=6,
        pack_mrp=690,
        schedule="rx",
    )
    ctrl = add_product(
        owner,
        brand="Alpranex",
        generic="Alprazolam",
        strength="0.5 mg",
        pack_size=30,
        strip_size=10,
        pack_mrp=290,
        schedule="controlled",
    )
    receive(
        owner,
        shop["supplier"],
        [
            {
                "product_id": rx["id"],
                "batch_no": "r1",
                "expiry": days(300),
                "packs": 5,
                "pack_price": 600,
                "pack_mrp": 690,
            },
            {
                "product_id": ctrl["id"],
                "batch_no": "c1",
                "expiry": days(300),
                "packs": 5,
                "pack_price": 250,
                "pack_mrp": 290,
            },
        ],
    )
    r = sell(owner, [{"product_id": rx["id"], "quantity": 1, "unit": "pack"}], expect=422)
    assert "doctor" in r["detail"]
    sell(owner, [{"product_id": rx["id"], "quantity": 1, "unit": "pack"}], doctor_name="Dr. Sana")
    cashier = login_as(owner, "cashier", "cashier@example.com")
    r = sell(
        cashier,
        [{"product_id": ctrl["id"], "quantity": 1, "unit": "strip"}],
        expect=403,
        doctor_name="Dr. Sana",
        patient_name="Ali",
        prescription_ref="RX-1",
    )
    assert "pharmacist" in r["detail"]
    sell(
        owner,
        [{"product_id": ctrl["id"], "quantity": 1, "unit": "strip"}],
        expect=422,
        doctor_name="Dr. Sana",
    )
    sell(
        owner,
        [{"product_id": ctrl["id"], "quantity": 1, "unit": "strip"}],
        doctor_name="Dr. Sana",
        patient_name="Ali Khan",
        prescription_ref="RX-1",
    )
    register = owner.get("/api/controlled-register").json()
    product = next(p for p in register["products"] if p["product_id"] == ctrl["id"])
    sale_entry = next(e for e in product["entries"] if e["kind"] == "sale")
    assert sale_entry["patient"] == "Ali Khan" and sale_entry["out"] == 10
    assert product["balance"] == 140
    assert owner.get("/api/controlled-register.pdf").content[:4] == b"%PDF"


def test_udhaar_limit_payments_and_balance(owner, shop):
    customer = owner.post(
        "/api/customers", json={"full_name": "Sara", "phone": "03001112222", "credit_limit": 100}
    ).json()
    pid = shop["para"]["id"]
    sell(
        owner,
        [{"product_id": pid, "quantity": 2, "unit": "strip"}],
        payment_method="credit",
        customer_id=customer["id"],
    )
    r = sell(
        owner,
        [{"product_id": pid, "quantity": 6, "unit": "strip"}],
        expect=409,
        payment_method="credit",
        customer_id=customer["id"],
    )
    assert "limit" in r["detail"]
    sell(owner, [{"product_id": pid, "quantity": 1, "unit": "strip"}], expect=422, payment_method="credit")
    assert owner.get(f"/api/customers/{customer['id']}").json()["customer"]["balance"] == "80.00"
    assert owner.post(f"/api/customers/{customer['id']}/payments", json={"amount": 100}).status_code == 422
    paid = owner.post(f"/api/customers/{customer['id']}/payments", json={"amount": 50}).json()
    assert float(paid["balance"]) == 30.00
    assert [c["full_name"] for c in owner.get("/api/customers?owing=true").json()] == ["Sara"]


def test_cash_change_and_short_cash(owner, shop):
    pid = shop["para"]["id"]
    sale = sell(owner, [{"product_id": pid, "quantity": 1, "unit": "strip"}], tendered=100)
    assert float(sale["change"]) == 60.00
    sell(owner, [{"product_id": pid, "quantity": 1, "unit": "strip"}], expect=422, tendered=10)


def test_offline_sync_flags_stock_shortfalls(owner, shop):
    pid = shop["para"]["id"]
    sold_at = (datetime.now(UTC) - timedelta(hours=3)).isoformat()
    payload = {
        "sales": [
            {
                "client_ref": ref(),
                "lines": [{"product_id": pid, "quantity": 2, "unit": "pack"}],
                "sold_at": sold_at,
            },
            {
                "client_ref": ref(),
                "lines": [{"product_id": pid, "quantity": 2, "unit": "pack"}],
                "sold_at": sold_at,
            },
            {"client_ref": ref(), "lines": [{"product_id": 99999, "quantity": 1}], "sold_at": sold_at},
        ]
    }
    results = owner.post("/api/sales/sync", json=payload).json()["results"]
    assert [r["ok"] for r in results] == [True, True, False]
    assert results[1]["needs_review"] is True  # only 1 box was left for the second bill
    review = owner.get("/api/sales/review").json()
    assert len(review) == 1 and review[0]["quantity"] == 100
    # Syncing the same bills again changes nothing
    again = owner.post("/api/sales/sync", json=payload).json()["results"]
    assert again[0]["created"] is False
    assert (
        owner.post(
            f"/api/sale-lines/{review[0]['id']}/resolve", json={"note": "found a box in the back"}
        ).status_code
        == 204
    )
    assert owner.get("/api/sales/review").json() == []


def test_void_puts_stock_back_and_needs_pharmacist(owner, shop):
    pid = shop["para"]["id"]
    sale = sell(owner, [{"product_id": pid, "quantity": 3, "unit": "strip"}])
    cashier = login_as(owner, "cashier", "c@example.com")
    assert cashier.post(f"/api/sales/{sale['id']}/void", json={"reason": "mistake"}).status_code == 403
    voided = owner.post(f"/api/sales/{sale['id']}/void", json={"reason": "wrong customer"}).json()
    assert voided["status"] == "voided"
    assert sum(batches(owner, pid).values()) == 300
    assert owner.post(f"/api/sales/{sale['id']}/void", json={"reason": "again"}).status_code == 409


def test_returns_restock_or_write_off(owner, shop):
    pid = shop["para"]["id"]
    sale = sell(owner, [{"product_id": pid, "quantity": 2, "unit": "strip"}])
    line = sale["lines"][0]
    r = owner.post(
        f"/api/sales/{sale['id']}/returns",
        json={"items": [{"sale_line_id": line["id"], "quantity": 10}], "reason": "sealed strip"},
    ).json()
    assert float(r["refund"]) == 40.00 and float(r["sale"]["returned_amount"]) == 40.00
    assert sum(batches(owner, pid).values()) == 290
    r = owner.post(
        f"/api/sales/{sale['id']}/returns",
        json={
            "items": [{"sale_line_id": line["id"], "quantity": 10}],
            "reason": "opened strip",
            "restock": False,
        },
    )
    assert r.status_code == 201
    assert sum(batches(owner, pid).values()) == 290  # came back and was written off
    too_many = owner.post(
        f"/api/sales/{sale['id']}/returns",
        json={"items": [{"sale_line_id": line["id"], "quantity": 1}], "reason": "more"},
    )
    assert too_many.status_code == 422


def test_refill_moves_forward_when_customer_buys(owner, shop):
    customer = owner.post("/api/customers", json={"full_name": "Kamran", "phone": "03004445555"}).json()
    refill = owner.post(
        f"/api/customers/{customer['id']}/refills",
        json={"product_id": shop["para"]["id"], "quantity": 30, "every_days": 30, "next_due": days(1)},
    ).json()
    assert refill["in_stock"] is True
    assert [r["id"] for r in owner.get("/api/refills/due?days=3").json()] == [refill["id"]]
    sell(
        owner,
        [{"product_id": shop["para"]["id"], "quantity": 3, "unit": "strip"}],
        customer_id=customer["id"],
    )
    assert owner.get("/api/refills/due?days=3").json() == []
    assert owner.post(f"/api/refills/{refill['id']}/contacted").json()["last_contacted_at"]


def test_allergy_is_returned_with_the_customer(owner):
    c = owner.post(
        "/api/customers", json={"full_name": "Hira", "phone": "03007778888", "allergies": "Penicillin"}
    ).json()
    assert c["allergies"] == "Penicillin"
    assert owner.post("/api/customers", json={"full_name": "Dup", "phone": "03007778888"}).status_code == 409


def test_ledger_always_matches_batch_quantities(owner, shop):
    pid = shop["para"]["id"]
    sale = sell(owner, [{"product_id": pid, "quantity": 15, "unit": "strip"}])
    owner.post(
        f"/api/sales/{sale['id']}/returns",
        json={"items": [{"sale_line_id": sale["lines"][0]["id"], "quantity": 5}], "reason": "return"},
    )
    with SessionLocal() as db:
        for batch in db.scalars(select(Batch)):
            total = db.scalar(
                select(func.sum(StockMovement.quantity)).where(StockMovement.batch_id == batch.id)
            )
            assert total == batch.quantity


def test_receipt_pdf_and_sales_list(owner, shop):
    sale = sell(owner, [{"product_id": shop["para"]["id"], "quantity": 1, "unit": "strip"}])
    pdf = owner.get(f"/api/sales/{sale['id']}/receipt.pdf")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    assert [s["number"] for s in owner.get("/api/sales").json()] == [sale["number"]]
    assert owner.get(f"/api/sales?q={sale['number']}").json()[0]["id"] == sale["id"]
    assert owner.get("/api/counter/summary").json()["bills"] == 1
