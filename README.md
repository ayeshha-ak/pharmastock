# PharmaStock

[![CI](https://github.com/ayeshha-ak/pharmastock/actions/workflows/ci.yml/badge.svg)](https://github.com/ayeshha-ak/pharmastock/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.12%2B-3776ab)
![FastAPI](https://img.shields.io/badge/API-FastAPI-009688)
![Next.js](https://img.shields.io/badge/Web-Next.js%2016-000000)
![PostgreSQL](https://img.shields.io/badge/DB-PostgreSQL-336791)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

**Counter sales, batches and expiry, deliveries, the short book and the night's cash count for independent pharmacies.**

A small pharmacy rarely loses money on the medicines it sells. It loses it on stock that expires on the back
shelf after the distributor's return window has closed, on the new batch being sold while the old one goes out of
date, on customers who ask for a brand that isn't there and never come back, on bonus schemes that make the real
cost of a tablet a guess, and on a cash drawer that is short with nobody knowing why. PharmaStock is built around
those leaks.

![PharmaStock landing page](docs/screenshots/landing.png)

## What it does

**At the counter**
- Search by brand, salt or barcode, across every word typed ("para 500", "omez"). Results show the rack, what is
  left in boxes, strips and tablets, and the nearest expiry.
- Sell by **box, strip or loose tablet**. Stock is kept in the smallest unit, so a box opened for one strip is
  still counted correctly.
- Every bill takes stock from the batch that **expires first (FEFO)**. The salesman never chooses.
- When a brand is out, the **same salt and strength in other brands** is offered, cheapest first, with a one-click
  **short book** entry so the customer is called when it arrives.
- **Prescription medicines** need the doctor's name. **Controlled medicines** can only be sold by the pharmacist,
  with patient and prescription number, and go straight into the register.
- The customer's **allergies** and the salt's **caution** ("max 4 g a day", "take before breakfast") show before payment.
- Discount limits per role and per product, cash received and change, card, mobile wallet or **udhaar** (store credit
  with a limit), and an 80 mm **thermal receipt** PDF.
- **Works through load-shedding:** if the internet drops, bills are saved in the browser and uploaded when it comes
  back. Each bill carries its own reference, so uploading twice is harmless. If an offline bill sold stock the
  system didn't have, it is flagged for a stock check instead of being lost.
- Keyboard first: F2 to search, arrows and Enter to add, F9 to take payment.

**Stock**
- **Deliveries** with batch number, expiry month, packs, **bonus packs** ("10 + 1"), trade price, discounts and the
  printed price. The real cost per unit is worked out after bonus and invoice discount, and the margin is shown
  before you save. Short-dated stock and printed-price changes are flagged.
- **Expiry and returns:** each distributor has its own rule for how close to expiry it takes stock back. PharmaStock
  looks at how fast each medicine sells and how much is in earlier batches, and works out how much of every batch
  will still be on the shelf when the window closes: *return now*, *push or discount*, or *fine*. Select batches
  to draft a **return claim**, mark it sent (stock leaves the shop), and record the **credit note** against the
  distributor's balance, or put the stock back if the claim is rejected.
- **Order list** per distributor: enough for the delivery time plus a set number of days of sales, everything on the
  short book, and items that are out. One click turns it into a draft delivery; a PDF order sheet is ready to send.
- **Blind cycle counts** one rack at a time: the storekeeper counts without seeing the system number, the
  pharmacist posts the difference, and sales made during the count are accounted for.
- Adjustments for breakage with a reason, write-off of expired stock, and a full **stock history** per batch.
- **CSV import and export** of the catalogue, and a starter catalogue of 72 common medicines for new pharmacies.

**Money and records**
- **Cash close** each night: opening float, cash bills, udhaar collected, refunds and petty expenses add up to what
  should be in the drawer. Count notes by denomination and the difference is kept on record.
- **Distributors:** ledger of invoices, payments and credit notes, credit days and what falls due this week.
- **Customers:** udhaar balances and payments, allergies, purchase history and **refill reminders** for regular
  medicines (a call list, and an email two days before they run out).
- **Controlled medicines register** built from the stock ledger, with patient, doctor and prescription, as a PDF.
- **Fridge log** for insulin and vaccines, with out-of-range readings flagged.
- **Reports:** sales and profit by day, payment methods, busiest hours, best sellers, highest earners, sales by
  medicine group and manufacturer, staff sales and discounts, expenses, net profit, stock value and stock that
  hasn't sold in 90 days.
- **Morning summary email** with batches to return, items to order and bills due.
- **Public medicine page** (`/p/<pharmacy>`): customers check whether a medicine is available (yes or no and the
  printed price, never quantities or costs) and ask for it; the request lands on the short book.

**Everyone sees what their job needs**

| Role | Can do |
| --- | --- |
| Owner | Everything, including cost, profit, users, settings and the audit log |
| Pharmacist | Controlled and prescription sales, voids, counts, corrections, the register and reports |
| Counter | Bills, returns, customers and udhaar. Never sees cost or profit, in the screen or the API |
| Store | Deliveries, distributors, claims and blind counts. No sales screen |

## Try it

```bash
git clone https://github.com/ayeshha-ak/pharmastock.git
cd pharmastock
docker compose up --build -d
docker compose run --rm api python -m pharmastock.seed     # fictional demo pharmacy, about two minutes
```

Open <http://localhost:3000> and choose **Open the demo**. All demo logins use the password `demo12345`:

| Role | Email |
| --- | --- |
| Owner | `owner@example.com` |
| Pharmacist | `pharmacist@example.com` |
| Counter | `counter@example.com` |
| Store | `store@example.com` |

"Green Crescent Pharmacy" has 72 medicines, five distributors, two months of bills, near-expiry and expired batches,
claims, an open short book, regular customers and an offline bill waiting for a stock check. Its public page is at
<http://localhost:3000/p/green-crescent>. **Every person, distributor, brand name and price in the demo is made up**;
only the generic names, strengths and pack shapes are real.

## Screenshots

| | |
| --- | --- |
| ![Today](docs/screenshots/dashboard.png) **Today: what needs attention** | ![Counter](docs/screenshots/counter-bill.png) **Counter with cautions and prescription details** |
| ![Expiry](docs/screenshots/expiry.png) **Expiry risk against return deadlines** | ![Claims](docs/screenshots/claims.png) **Return claims and credit notes** |
| ![Order list](docs/screenshots/orders.png) **Order list per distributor** | ![Medicine](docs/screenshots/product.png) **Batches and stock history** |
| ![Cash](docs/screenshots/cash.png) **Night cash count** | ![Reports](docs/screenshots/reports.png) **Reports** |
| ![Register](docs/screenshots/compliance.png) **Controlled register and fridge log** | ![Public page](docs/screenshots/public-search.png) **Public medicine page** |

## Architecture

```mermaid
flowchart LR
    counter([Counter PC or tablet]) --> web
    staff([Owner, pharmacist, store]) --> web
    customer([Customer's phone]) --> web
    subgraph web [Next.js web app]
        pages[React pages] --> queue[(Offline bill queue in the browser)]
        pages --> proxy["/api/* rewrite"]
        queue --> proxy
    end
    proxy --> api[FastAPI]
    api --> db[(PostgreSQL)]
    api --> pdf[Receipts, order sheets, claims, register]
    worker[Reminder and summary worker] --> db
    worker --> smtp[SMTP or console]
```

- The browser only talks to the Next.js server; `/api/*` is rewritten to FastAPI, so the session cookie is
  first-party, httpOnly and SameSite=Lax.
- **FastAPI** keeps the rules in a `services` layer (stock, sales, purchasing, planning, finance, PDFs, email) shared
  by the API and the worker. **SQLAlchemy 2**, **Alembic**, **Pydantic v2**, **fpdf2**.
- **Next.js 16 (App Router), TypeScript, Tailwind CSS 4**, SWR, Recharts and Framer Motion. Fonts are self-hosted.

### Data model

```mermaid
erDiagram
    COMPANY ||--o{ USER : employs
    COMPANY ||--o{ GENERIC : lists
    GENERIC ||--o{ PRODUCT : "is sold as"
    COMPANY ||--o{ SUPPLIER : "buys from"
    PRODUCT ||--o{ BATCH : "is stocked in"
    BATCH ||--o{ STOCK_MOVEMENT : "changes by"
    SUPPLIER ||--o{ PURCHASE : invoices
    PURCHASE ||--o{ PURCHASE_LINE : lists
    PURCHASE_LINE }o--|| BATCH : creates
    SUPPLIER ||--o{ SUPPLIER_PAYMENT : "is paid by"
    SUPPLIER ||--o{ RETURN_CLAIM : "receives"
    RETURN_CLAIM ||--o{ CLAIM_LINE : lists
    CUSTOMER ||--o{ SALE : buys
    SALE ||--o{ SALE_LINE : lists
    SALE_LINE }o--o| BATCH : "takes from"
    SALE ||--o{ SALE_RETURN : "is returned by"
    CUSTOMER ||--o{ CUSTOMER_PAYMENT : "pays udhaar"
    CUSTOMER ||--o{ REFILL : "takes regularly"
    COMPANY ||--o{ SHORT_ITEM : "short book"
    COMPANY ||--o{ STOCK_COUNT : counts
    COMPANY ||--o{ CASH_CLOSE : "closes the day"
    COMPANY ||--o{ TEMP_LOG : "logs the fridge"
    COMPANY ||--o{ AUDIT_LOG : records
```

## Design decisions

| Problem | Approach |
| --- | --- |
| Boxes, strips and loose tablets | Stock is stored in the smallest unit. Packs and strips exist only for entering and showing numbers ("3 box, 4 strip, 2 tablet"). Pack size can't change while stock exists in the old size. |
| Stock that drifts from the shelf | Every change goes through one function that updates the batch atomically (`UPDATE … WHERE quantity >= n RETURNING`) and writes an append-only ledger row. Tests check that the ledger always adds up to the batch quantity. |
| Two counters selling the last strip | The conditional update refuses to go below zero, and batches are locked while a bill is allocated on PostgreSQL. |
| Which batch to sell | First expiry, first out, splitting a bill line across batches when needed. Expired batches can't be sold. |
| Real cost with bonus schemes | Line amount after discount, times the invoice's discount and tax factor, divided by paid plus free units. A batch received twice keeps a weighted average. |
| When stock becomes a loss | Expiry risk uses the distributor's return cut-off, the 60-day sales rate and stock in earlier batches, so a fast seller with a near date is fine and a slow one with a far date is not. |
| Offline billing | The browser queues bills with a client reference; the server treats the reference as unique, so retries can't double a sale. A shortfall is recorded and flagged rather than rejected, because the medicine has already left the shop. |
| Who sees cost and profit | Removed from API responses for the counter role on the server, not just hidden in the UI. |
| Controlled medicines | Role check, required patient and prescription, and a register generated from the ledger so it can't disagree with stock. |
| Pharmacies seeing each other's data | Every lookup goes through `get_owned()`, which answers 404 for another pharmacy's rows. |
| Document numbers | Atomic per-pharmacy counters, so bill and claim numbers never repeat. |

## Local development

Requirements: Python 3.12+, Node 22+, PostgreSQL 16 (or SQLite for a quick try).

```bash
# API
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env              # set PHARMA_DATABASE_URL and PHARMA_SECRET_KEY
alembic upgrade head
python -m pharmastock.seed        # optional demo data
uvicorn pharmastock.main:app --reload
python -m pharmastock.worker      # in another terminal, for reminders and the morning summary

# Web app
cd frontend
npm install
npm run dev                       # http://localhost:3000, proxies /api to :8000
```

Interactive API docs: <http://localhost:8000/api/docs>. All backend settings are environment variables prefixed with
`PHARMA_` (see [`backend/.env.example`](backend/.env.example)). In production the app refuses to start without a
long random secret key and secure cookies. The web app needs `BACKEND_URL` at build time.

## Tests

```bash
cd backend && pytest --cov=pharmastock          # 40 tests; set TEST_DATABASE_URL to run on PostgreSQL
cd frontend && npm run typecheck && npx playwright test   # needs the API (with demo data) and the web app running
```

The backend suite covers units and FEFO allocation, purchases with bonus and discount, validation of batches and
expiry, supplier balances, discount limits by role, prescription and controlled-medicine rules, udhaar limits,
idempotent and offline bills, voids and returns, refills, expiry risk, claims, reorder suggestions, blind counts,
adjustments and write-offs, the cash close, the fridge log, the public page, tenant isolation, reports, the worker,
the demo seed and the stock ledger. CI runs it on **PostgreSQL and SQLite**, checks that migrations match the models,
builds the web app, runs **Playwright** in a real browser (counter sale with change, substitute and controlled-medicine
rules, an offline bill that uploads later, a delivery with bonus packs, a public request reaching the short book, a
return claim, and the sign-in redirect), and starts the stack with Docker Compose.

## Limitations and ideas

- Offline mode covers billing; searching works from the last catalogue loaded. Other screens need the internet.
- Email only; SMS or WhatsApp reminders would need a paid provider.
- Payments are recorded, not processed. There is no FBR or tax-authority integration.
- One shop per account. Ideas: branch transfers, purchase orders sent straight to distributors, barcode label printing.
- Rules for controlled medicines and record keeping differ by province; check them with your drug inspector.

## About

Built by [Ayesha Kanwal](https://github.com/ayeshha-ak) as a portfolio project. Developed with the help of an AI
coding assistant (Claude); the behaviour is covered by the automated tests and CI described above. The demo pharmacy
and all its data are fictional, and the app is not medical advice.

Released under the [MIT License](LICENSE).
