from datetime import UTC, date, datetime, timedelta

from conftest import add_product, add_supplier, days, login_as, make_client, receive, register, sell
from sqlalchemy import select

from pharmastock.db import SessionLocal
from pharmastock.models import Batch, Company, Notification, Refill
from pharmastock.services.planning import expiry_risk


def test_expiry_risk_accounts_for_sales_and_earlier_batches(owner):
    supplier = add_supplier(owner, return_cutoff_days=30)
    p = add_product(owner)
    receive(
        owner,
        supplier,
        [
            {
                "product_id": p["id"],
                "batch_no": "first",
                "expiry": days(70),
                "packs": 1,
                "pack_price": 300,
                "pack_mrp": 400,
            },
            {
                "product_id": p["id"],
                "batch_no": "second",
                "expiry": days(80),
                "packs": 1,
                "pack_price": 300,
                "pack_mrp": 400,
            },
        ],
    )
    # Sell 60 tablets now: a rate of 1 tablet/day over the 60-day window
    sell(owner, [{"product_id": p["id"], "quantity": 6, "unit": "strip"}])
    with SessionLocal() as db:
        company = db.scalar(select(Company))
        rows = {r.batch.batch_no: r for r in expiry_risk(db, company, date.today())}
    # FIRST: 40 left, ~40 days to its deadline at 1/day -> nothing at risk.
    # SECOND: 100 left, deadline in 50 days, but the first 40 days of sales go to FIRST -> ~90 at risk.
    assert "FIRST" not in rows
    assert rows["SECOND"].at_risk == 90
    assert rows["SECOND"].level == "discount"
    risk = owner.get("/api/expiry/risk").json()
    assert risk["rows"][0]["batch_no"] == "SECOND" and float(risk["totals"]["discount"]) == 270.00
    months = owner.get("/api/expiry/calendar").json()
    assert len(months) == 12 and sum(float(m["value"]) for m in months) > 0


def test_claim_send_credit_and_reject(owner, shop):
    batch_id = owner.get(f"/api/products/{shop['para']['id']}").json()["batches"][0]["id"]
    claim = owner.post(
        "/api/claims",
        json={"supplier_id": shop["supplier"]["id"], "lines": [{"batch_id": batch_id, "quantity": 50}]},
    ).json()
    assert claim["status"] == "draft" and float(claim["value"]) == 170.00
    too_much = owner.put(
        f"/api/claims/{claim['id']}", json={"lines": [{"batch_id": batch_id, "quantity": 9999}]}
    )
    assert too_much.status_code == 422
    sent = owner.post(f"/api/claims/{claim['id']}/send").json()
    assert sent["status"] == "sent"
    assert owner.get(f"/api/products/{shop['para']['id']}").json()["stock"] == 250
    credited = owner.post(
        f"/api/claims/{claim['id']}/credit", json={"amount": 150, "credit_note_no": "CN-9"}
    ).json()
    assert credited["status"] == "credited"
    supplier = next(s for s in owner.get("/api/suppliers").json() if s["id"] == shop["supplier"]["id"])
    assert float(supplier["balance"]) == 870.00  # 1020 billed - 150 credit note
    second = owner.post(
        "/api/claims",
        json={"supplier_id": shop["supplier"]["id"], "lines": [{"batch_id": batch_id, "quantity": 10}]},
    ).json()
    owner.post(f"/api/claims/{second['id']}/send")
    assert owner.post(f"/api/claims/{second['id']}/reject").json()["status"] == "rejected"
    assert owner.get(f"/api/products/{shop['para']['id']}").json()["stock"] == 250
    assert owner.get(f"/api/claims/{second['id']}/pdf").content[:4] == b"%PDF"


def test_reorder_list_uses_sales_and_short_book(owner, shop):
    pid = shop["para"]["id"]
    sell(owner, [{"product_id": pid, "quantity": 28, "unit": "strip"}])  # 280 sold, 20 left
    owner.post(
        "/api/short-items",
        json={
            "product_id": shop["other"]["id"],
            "quantity": 20,
            "customer_name": "Ali",
            "customer_phone": "0300",
        },
    )
    owner.post("/api/short-items", json={"requested_name": "Gripe water"})
    data = owner.get("/api/reorder").json()
    items = {i["product"]: i for g in data["groups"] for i in g["items"]}
    assert items["Paranex 500 mg"]["suggested_packs"] >= 1
    assert "customers asked for 20" in items["Fevrex 500 mg"]["reasons"]
    assert [i["name"] for i in data["not_in_catalog"]] == ["Gripe water"]
    # Receiving the asked-for product closes its short-book entry
    receive(
        owner,
        shop["supplier"],
        [
            {
                "product_id": shop["other"]["id"],
                "batch_no": "f1",
                "expiry": days(400),
                "packs": 1,
                "pack_price": 300,
                "pack_mrp": 360,
            }
        ],
    )
    open_items = owner.get("/api/short-items").json()
    assert [i["name"] for i in open_items] == ["Gripe water"]


def test_blind_cycle_count_and_post(owner, shop):
    owner.patch(f"/api/products/{shop['para']['id']}", json={"rack": "a1"})
    store = login_as(owner, "storekeeper", "store@example.com")
    count = store.post("/api/counts", json={"rack": "A1"}).json()
    assert count["title"] == "Rack A1" and all(ln["expected"] is None for ln in count["lines"])
    sell(owner, [{"product_id": shop["para"]["id"], "quantity": 1, "unit": "strip"}])  # sale during the count
    lines = [
        {"line_id": ln["id"], "counted": 100 if ln["batch_no"] == "SOON1" else 195, "reason": "strip missing"}
        for ln in count["lines"]
    ]
    store.put(f"/api/counts/{count['id']}/lines", json=lines)
    assert store.post(f"/api/counts/{count['id']}/post").status_code == 403  # pharmacist or owner posts
    posted = owner.post(f"/api/counts/{count['id']}/post").json()
    assert posted["status"] == "posted"
    late = next(ln for ln in posted["lines"] if ln["batch_no"] == "LATE1")
    assert late["difference"] == -5
    # 300 - 10 sold - 5 missing
    assert owner.get(f"/api/products/{shop['para']['id']}").json()["stock"] == 285


def test_adjust_and_write_off_expired(owner, shop):
    batch = owner.get(f"/api/products/{shop['para']['id']}").json()["batches"][0]
    r = owner.post(f"/api/batches/{batch['id']}/adjust", json={"quantity": -10, "reason": "strip damaged"})
    assert r.json()["quantity"] == 90
    assert owner.post(f"/api/batches/{batch['id']}/write-off").status_code == 409  # not expired
    with SessionLocal() as db:
        b = db.get(Batch, batch["id"])
        b.expiry = date.today() - timedelta(days=3)
        db.commit()
    assert owner.post(f"/api/batches/{batch['id']}/write-off").json()["written_off"] == 306.0
    moves = owner.get(f"/api/products/{shop['para']['id']}/movements").json()
    assert [m["kind"] for m in moves[:2]] == ["write_off", "adjustment"]


def test_cash_close(owner, shop):
    sell(owner, [{"product_id": shop["para"]["id"], "quantity": 5, "unit": "strip"}])  # 200 cash
    sell(owner, [{"product_id": shop["para"]["id"], "quantity": 2, "unit": "strip"}], payment_method="card")
    owner.post("/api/expenses", json={"category": "Tea and food", "amount": 50})
    today = date.today().isoformat()
    summary = owner.get(f"/api/cash/{today}").json()
    assert float(summary["cash_sales"]) == 200.00 and float(summary["sales_by_method"]["card"]) == 80.00
    closed = owner.post(f"/api/cash/{today}/close", json={"opening_float": 1000, "counted": 1140}).json()
    assert float(closed["closed"]["expected"]) == 1150.00 and float(closed["closed"]["difference"]) == -10.00
    assert owner.post(f"/api/cash/{today}/close", json={"counted": 1}).status_code == 409


def test_fridge_log(owner):
    assert owner.post("/api/temps", json={"temperature": 5}).json()["in_range"] is True
    assert owner.post("/api/temps", json={"temperature": 11}).json()["in_range"] is False
    assert len(owner.get("/api/temps").json()) == 2


def test_public_page_shows_availability_only(owner, shop):
    anon = make_client()
    page = anon.get("/api/public/p/city-pharmacy").json()
    assert page["name"] == "Pharmacy city-pharmacy"
    results = anon.get("/api/public/p/city-pharmacy/search?q=paracetamol").json()
    by_name = {r["name"]: r for r in results}
    assert by_name["Paranex 500 mg"]["available"] is True
    assert (
        by_name["Fevrex 500 mg"]["available"] is False and by_name["Fevrex 500 mg"]["alternative_available"]
    )
    assert "stock" not in by_name["Paranex 500 mg"] and "quantity" not in by_name["Paranex 500 mg"]
    r = anon.post(
        "/api/public/p/city-pharmacy/requests",
        json={
            "full_name": "Ali",
            "phone": "03001234567",
            "medicine": "Fevrex",
            "product_id": shop["other"]["id"],
            "quantity": 2,
        },
    )
    assert r.status_code == 201
    shorts = owner.get("/api/short-items").json()
    assert shorts[0]["source"] == "online" and shorts[0]["quantity"] == 200
    owner.patch("/api/company", json={"public_page_enabled": False})
    assert anon.get("/api/public/p/city-pharmacy").status_code == 404


def test_pharmacies_cannot_see_each_other(owner, shop):
    other = make_client()
    register(other, slug="other-shop", email="other@example.com")
    pid = shop["para"]["id"]
    assert other.get(f"/api/products/{pid}").status_code == 404
    assert (
        other.post(
            "/api/sales", json={"client_ref": "x" * 10, "lines": [{"product_id": pid, "quantity": 1}]}
        ).status_code
        == 404
    )
    assert other.get(f"/api/suppliers/{shop['supplier']['id']}").status_code == 404
    assert other.get("/api/products").json() == []


def test_dashboard_and_reports_for_each_role(owner, shop):
    sell(owner, [{"product_id": shop["para"]["id"], "quantity": 2, "unit": "strip"}])
    dash = owner.get("/api/dashboard").json()
    assert dash["today"]["bills"] == 1 and float(dash["today"]["profit"]) == 12.00
    cashier = login_as(owner, "cashier", "cash@example.com")
    cdash = cashier.get("/api/dashboard").json()
    assert "profit" not in cdash["today"] and cdash["alerts"]["supplier_dues_7d"] is None
    assert cashier.get("/api/reports").status_code == 403
    report = owner.get("/api/reports?days=30").json()
    assert report["summary"]["bills"] == 1 and report["top_products"][0]["product"] == "Paranex 500 mg"
    assert report["valuation"]["batches"] == 2
    assert owner.get("/api/reports/dead-stock").status_code == 200
    assert owner.get("/api/audit").status_code == 200
    assert cashier.get("/api/audit").status_code == 403


def test_worker_sends_refill_reminder_once_and_digest(owner, shop):
    from pharmastock.worker import send_morning_digest, send_refill_reminders

    c = owner.post(
        "/api/customers", json={"full_name": "Rabia", "phone": "03009990000", "email": "rabia@example.com"}
    ).json()
    owner.post(
        f"/api/customers/{c['id']}/refills",
        json={"product_id": shop["para"]["id"], "quantity": 30, "next_due": days(1)},
    )
    with SessionLocal() as db:
        assert send_refill_reminders(db) == 1
        assert send_refill_reminders(db) == 0
        assert db.scalar(select(Refill)).reminded_for is not None
        noon = datetime.now(UTC).replace(hour=8)  # 13:00 in Karachi
        assert send_morning_digest(db, noon) == 1
        assert send_morning_digest(db, noon) == 0
        kinds = {n.kind for n in db.scalars(select(Notification))}
    assert kinds == {"refill_reminder", "morning_digest"}


def test_rate_limit_on_login(owner):
    client = make_client()
    codes = [
        client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "x"}).status_code
        for _ in range(11)
    ]
    assert codes[-1] == 429


def test_demo_seed_builds(monkeypatch):
    from pharmastock import seed

    monkeypatch.setattr(seed, "HISTORY_DAYS", 12)
    with SessionLocal() as db:
        company = seed.Demo(db).build()
        assert company.slug == "green-crescent"
    client = make_client()
    assert (
        client.post(
            "/api/auth/login", json={"email": "owner@example.com", "password": "demo12345"}
        ).status_code
        == 200
    )
    dash = client.get("/api/dashboard").json()
    assert dash["alerts"]["expired_count"] >= 1
    assert client.get("/api/reorder").status_code == 200
    with SessionLocal() as db:
        seed._reset(db)
        assert db.scalar(select(Company).where(Company.slug == "green-crescent")) is None
