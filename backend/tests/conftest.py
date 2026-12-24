import os
import tempfile
import uuid
from datetime import date, timedelta

_tmp = tempfile.mkdtemp()
os.environ["PHARMA_DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", f"sqlite:///{_tmp}/test.db")
os.environ["PHARMA_SECRET_KEY"] = "test-secret-key-that-is-long-enough-123"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from pharmastock.db import Base, engine  # noqa: E402
from pharmastock.deps import ALL_LIMITERS  # noqa: E402
from pharmastock.main import app  # noqa: E402

PASSWORD = "s3cure-pass"


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    for limiter in ALL_LIMITERS:
        limiter.reset()
    yield


def make_client() -> TestClient:
    return TestClient(app, base_url="http://testserver")


def register(
    client: TestClient, slug: str = "city-pharmacy", email: str = "owner@example.com", starter: bool = False
) -> dict:
    response = client.post(
        "/api/auth/register",
        json={
            "pharmacy_name": f"Pharmacy {slug}",
            "slug": slug,
            "full_name": "Owner Person",
            "email": email,
            "password": PASSWORD,
            "city": "Lahore",
            "starter_catalog": starter,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def login_as(owner: TestClient, role: str, email: str) -> TestClient:
    r = owner.post(
        "/api/staff",
        json={"full_name": f"{role.title()} Person", "email": email, "role": role, "password": PASSWORD},
    )
    assert r.status_code == 201, r.text
    other = make_client()
    assert other.post("/api/auth/login", json={"email": email, "password": PASSWORD}).status_code == 200
    return other


def days(n: int) -> str:
    return (date.today() + timedelta(days=n)).isoformat()


def ref() -> str:
    return uuid.uuid4().hex


@pytest.fixture
def owner() -> TestClient:
    client = make_client()
    register(client)
    return client


def add_product(client: TestClient, **extra) -> dict:
    body = {
        "brand": "Paranex",
        "generic": "Paracetamol",
        "strength": "500 mg",
        "form": "tablet",
        "pack_size": 100,
        "strip_size": 10,
        "pack_mrp": 400,
        "unit_label": "tablet",
        "pack_label": "box",
        **extra,
    }
    r = client.post("/api/products", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def add_supplier(client: TestClient, **extra) -> dict:
    r = client.post("/api/suppliers", json={"name": "City Distributors", "credit_days": 30, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def receive(client: TestClient, supplier: dict, lines: list[dict], **extra) -> dict:
    """Create and post a purchase; returns the post response."""
    r = client.post("/api/purchases", json={"supplier_id": supplier["id"], "lines": lines, **extra})
    assert r.status_code == 201, r.text
    posted = client.post(f"/api/purchases/{r.json()['id']}/post")
    assert posted.status_code == 200, posted.text
    return posted.json()


def sell(client: TestClient, lines: list[dict], expect: int = 201, **extra) -> dict:
    r = client.post("/api/sales", json={"client_ref": ref(), "lines": lines, **extra})
    assert r.status_code == expect, r.text
    return r.json()


@pytest.fixture
def shop(owner):
    """A supplier and two brands of paracetamol, the main one stocked in two batches."""
    supplier = add_supplier(owner)
    para = add_product(owner)
    other = add_product(owner, brand="Fevrex", pack_mrp=360)
    receive(
        owner,
        supplier,
        [
            {
                "product_id": para["id"],
                "batch_no": "late1",
                "expiry": days(600),
                "packs": 2,
                "bonus_packs": 0,
                "pack_price": 340,
                "pack_mrp": 400,
            },
            {
                "product_id": para["id"],
                "batch_no": "soon1",
                "expiry": days(200),
                "packs": 1,
                "bonus_packs": 0,
                "pack_price": 340,
                "pack_mrp": 400,
            },
        ],
    )
    return {"supplier": supplier, "para": para, "other": other}
