from conftest import add_product, add_supplier, days, login_as, make_client, receive, register


def test_register_with_starter_catalog_and_session():
    client = make_client()
    me = register(client, starter=True)
    assert me["user"]["role"] == "owner"
    products = client.get("/api/products").json()
    assert len(products) > 60
    assert any(p["schedule"] == "controlled" for p in products)
    assert client.get("/api/auth/me").status_code == 200
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401


def test_reserved_and_duplicate_slugs():
    client = make_client()
    register(client)
    r = client.post(
        "/api/auth/register",
        json={
            "pharmacy_name": "X",
            "slug": "pricing",
            "full_name": "A",
            "email": "x@example.com",
            "password": "longenough1",
        },
    )
    assert r.status_code == 409


def test_pack_structure_and_stock_text(owner):
    supplier = add_supplier(owner)
    p = add_product(owner)
    receive(
        owner,
        supplier,
        [
            {
                "product_id": p["id"],
                "batch_no": "b1",
                "expiry": days(400),
                "packs": 3,
                "bonus_packs": 0,
                "pack_price": 340,
                "pack_mrp": 400,
            }
        ],
    )
    got = owner.get(f"/api/products/{p['id']}").json()
    assert got["stock"] == 300
    assert got["stock_text"] == "3 box"
    assert float(got["unit_mrp"]) == 4.00
    assert got["batches"][0]["batch_no"] == "B1"  # batch numbers are stored in capitals


def test_bonus_and_discount_give_the_real_unit_cost(owner):
    supplier = add_supplier(owner)
    p = add_product(owner)
    # 10 boxes at 340 with 5% off, plus 1 free box: 3230 / 1100 tablets
    result = receive(
        owner,
        supplier,
        [
            {
                "product_id": p["id"],
                "batch_no": "b1",
                "expiry": days(400),
                "packs": 10,
                "bonus_packs": 1,
                "pack_price": 340,
                "discount_percent": 5,
                "pack_mrp": 400,
            }
        ],
    )
    purchase = result["purchase"]
    assert float(purchase["total"]) == 3230.00
    assert float(purchase["lines"][0]["unit_cost"]) == 2.9364
    assert float(purchase["bonus_value"]) == 340.00
    batch = owner.get(f"/api/products/{p['id']}").json()["batches"][0]
    assert float(batch["unit_cost"]) == 2.9364
    assert batch["quantity"] == 1100


def test_purchase_validation(owner):
    supplier = add_supplier(owner)
    p = add_product(owner)
    r = owner.post(
        "/api/purchases",
        json={
            "supplier_id": supplier["id"],
            "lines": [
                {"product_id": p["id"], "batch_no": "old", "expiry": days(-1), "packs": 1, "pack_price": 1}
            ],
        },
    ).json()
    assert owner.post(f"/api/purchases/{r['id']}/post").status_code == 422  # expired on arrival
    r = owner.post(
        "/api/purchases",
        json={"supplier_id": supplier["id"], "lines": [{"product_id": p["id"], "packs": 1, "pack_price": 1}]},
    ).json()
    assert "batch number" in owner.post(f"/api/purchases/{r['id']}/post").json()["detail"]
    receive(
        owner,
        supplier,
        [
            {
                "product_id": p["id"],
                "batch_no": "X1",
                "expiry": days(300),
                "packs": 1,
                "pack_price": 1,
                "pack_mrp": 400,
            }
        ],
    )
    r = owner.post(
        "/api/purchases",
        json={
            "supplier_id": supplier["id"],
            "lines": [
                {"product_id": p["id"], "batch_no": "x1", "expiry": days(500), "packs": 1, "pack_price": 1}
            ],
        },
    ).json()
    assert owner.post(f"/api/purchases/{r['id']}/post").status_code == 409  # same batch, different expiry


def test_purchase_warnings_and_mrp_update(owner):
    supplier = add_supplier(owner)
    p = add_product(owner)
    result = receive(
        owner,
        supplier,
        [
            {
                "product_id": p["id"],
                "batch_no": "b1",
                "expiry": days(90),
                "packs": 1,
                "pack_price": 300,
                "pack_mrp": 450,
            }
        ],
    )
    text = " ".join(result["warnings"])
    assert "short dated" in text and "printed price changed" in text
    assert owner.get(f"/api/products/{p['id']}").json()["pack_mrp"] == "450.00"


def test_supplier_ledger_and_due_amounts(owner):
    supplier = add_supplier(owner, credit_days=0)
    p = add_product(owner)
    receive(
        owner,
        supplier,
        [
            {
                "product_id": p["id"],
                "batch_no": "b1",
                "expiry": days(400),
                "packs": 10,
                "pack_price": 300,
                "pack_mrp": 400,
            }
        ],
    )
    s = next(x for x in owner.get("/api/suppliers").json() if x["id"] == supplier["id"])
    assert float(s["balance"]) == 3000.00 and float(s["due_soon"]) == 3000.00
    assert owner.post(f"/api/suppliers/{supplier['id']}/payments", json={"amount": 1000}).status_code == 201
    ledger = owner.get(f"/api/suppliers/{supplier['id']}").json()
    assert float(ledger["supplier"]["balance"]) == 2000.00
    assert [e["kind"] for e in ledger["entries"]] == ["payment", "invoice"]


def test_draft_from_order_list_and_delete(owner):
    supplier = add_supplier(owner)
    p = add_product(owner)
    draft = owner.post(
        "/api/purchases/from-suggestions",
        json={"supplier_id": supplier["id"], "items": [{"product_id": p["id"], "packs": 4}]},
    )
    assert draft.status_code == 201
    assert draft.json()["status"] == "draft" and draft.json()["lines"][0]["packs"] == 4
    assert owner.delete(f"/api/purchases/{draft.json()['id']}").status_code == 204


def test_search_substitutes_and_barcode(owner):
    add_product(owner, barcode="8961234")
    add_product(owner, brand="Fevrex", pack_mrp=300)
    add_product(owner, brand="Ibuzen", generic="Ibuprofen", strength="400 mg")
    assert [p["brand"] for p in owner.get("/api/products/search?q=8961234").json()] == ["Paranex"]
    by_generic = {p["brand"] for p in owner.get("/api/products/search?q=paracet").json()}
    assert by_generic == {"Paranex", "Fevrex"}
    para = owner.get("/api/products/search?q=paran").json()[0]
    subs = owner.get(f"/api/products/{para['id']}/substitutes").json()
    assert [s["brand"] for s in subs] == ["Fevrex"]
    assert owner.post("/api/products", json={"brand": "Dup", "barcode": "8961234"}).status_code == 409


def test_pack_size_locked_while_stock_exists(owner, shop):
    r = owner.patch(f"/api/products/{shop['para']['id']}", json={"pack_size": 50})
    assert r.status_code == 409


def test_csv_import_creates_and_updates(owner):
    csv_text = (
        "brand,generic,strength,form,pack_size,strip_size,pack_mrp,barcode,rack,schedule\n"
        "Omezen,Omeprazole,20 mg,capsule,14,7,280,111,D1,otc\n"
        "Azitrex,Azithromycin,500 mg,tablet,6,6,690,,C1,rx\n"
        "Broken,,,,notanumber,,,,,\n"
    )
    result = owner.post("/api/products/import", json={"csv": csv_text}).json()
    assert result["created"] == 2 and len(result["errors"]) == 1
    again = owner.post(
        "/api/products/import", json={"csv": "brand,strength,pack_mrp\nOmezen,20 mg,300\n"}
    ).json()
    assert again["updated"] == 1
    assert owner.get("/api/products/search?q=111").json()[0]["pack_mrp"] == "300.00"
    assert "Omezen" in owner.get("/api/products-export.csv").text


def test_cashier_never_sees_cost(owner, shop):
    cashier = login_as(owner, "cashier", "cashier@example.com")
    product = cashier.get(f"/api/products/{shop['para']['id']}").json()
    assert product["stock_value"] is None and product["batches"][0]["unit_cost"] is None
    assert cashier.post("/api/products", json={"brand": "X"}).status_code == 403
    assert cashier.get("/api/purchases").status_code == 403
