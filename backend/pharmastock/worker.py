"""Background jobs: refill reminders to customers and a morning summary for the owner.

python -m pharmastock.worker          # runs forever, checking every 10 minutes
python -m pharmastock.worker --once   # one pass (for cron)
"""

import argparse
import logging
import signal
import time
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import SessionLocal
from .models import Company, Notification, Refill, Supplier
from .services.finance import local_today
from .services.notify import deliver, notify_company
from .services.planning import expiry_risk, reorder_suggestions
from .services.purchasing import supplier_due_soon
from .services.stock import available_units

log = logging.getLogger("pharmastock.worker")
INTERVAL_SECONDS = 600
DIGEST_HOUR = 9


def send_refill_reminders(db: Session) -> int:
    """Email customers two days before their regular medicine runs out, once per due date."""
    sent = 0
    for company in db.scalars(select(Company)):
        today = local_today(company)
        refills = db.scalars(
            select(Refill).where(
                Refill.company_id == company.id,
                Refill.is_active.is_(True),
                Refill.next_due <= today + timedelta(days=2),
            )
        ).all()
        for refill in refills:
            if refill.reminded_for == refill.next_due or not refill.customer.email:
                continue
            ready = available_units(db, refill.product_id, today) >= refill.quantity
            body = (
                f"Dear {refill.customer.full_name},\n\n"
                f"Your {refill.product.display_name} is due for a refill on {refill.next_due:%d %B}. "
                + (
                    "It is in stock and we can keep it ready for you. "
                    if ready
                    else "We are ordering it now and will call you when it arrives. "
                )
                + f"Call us on {company.phone} if you'd like it delivered.\n\n{company.name}\n"
            )
            deliver(
                db,
                company,
                "refill_reminder",
                refill.customer.email,
                f"Refill reminder: {refill.product.display_name}",
                body,
            )
            refill.reminded_for = refill.next_due
            sent += 1
    db.commit()
    return sent


def send_morning_digest(db: Session, now: datetime | None = None) -> int:
    """One email per pharmacy each morning: what to return, what to order, which bills are due."""
    sent = 0
    for company in db.scalars(select(Company)):
        local_now = (now or datetime.now(ZoneInfo(company.timezone))).astimezone(ZoneInfo(company.timezone))
        if local_now.hour < DIGEST_HOUR:
            continue
        today = local_now.date()
        already = db.scalar(
            select(Notification.id).where(
                Notification.company_id == company.id,
                Notification.kind == "morning_digest",
                Notification.subject.like(f"%{today:%d %b %Y}%"),
            )
        )
        if already:
            continue
        risk = expiry_risk(db, company, today)
        return_now = [r for r in risk if r.level == "return_now"]
        order = reorder_suggestions(db, company, today)
        dues = sum(
            (
                supplier_due_soon(db, s, today)
                for s in db.scalars(select(Supplier).where(Supplier.company_id == company.id))
            ),
            Decimal(0),
        )
        lines = [
            f"Return to distributors now: {len(return_now)} batch(es), "
            f"{company.currency} {sum((r.value for r in return_now), Decimal(0)):,.0f} at cost.",
            f"Items to order: {len(order)}.",
            f"Distributor bills due in the next 7 days: {company.currency} {dues:,.0f}.",
        ]
        lines += [
            f"  - {r.batch.product.display_name} batch {r.batch.batch_no}, return by {r.deadline:%d %b}"
            for r in return_now[:10]
        ]
        notify_company(
            db, company, "morning_digest", f"PharmaStock summary for {today:%d %b %Y}", "\n".join(lines)
        )
        sent += 1
    db.commit()
    return sent


def run_once() -> None:
    with SessionLocal() as db:
        reminders = send_refill_reminders(db)
        digests = send_morning_digest(db)
    if reminders or digests:
        log.info("sent %s refill reminders and %s morning summaries", reminders, digests)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    if args.once:
        run_once()
        return
    running = True

    def stop(*_):
        nonlocal running
        running = False

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    log.info("worker started, checking every %ss", INTERVAL_SECONDS)
    while running:
        try:
            run_once()
        except Exception:  # keep running; the next pass retries
            log.exception("worker pass failed")
        for _ in range(INTERVAL_SECONDS):
            if not running:
                break
            time.sleep(1)


if __name__ == "__main__":
    main()
