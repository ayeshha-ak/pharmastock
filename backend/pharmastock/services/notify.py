"""Emails. The console backend writes them to the log, so no mail account is needed to try the app.
Every attempt is stored in the notifications table, which the app shows as an email log."""

import logging
import smtplib
from email.message import EmailMessage

from sqlalchemy.orm import Session

from ..config import Settings, get_settings
from ..models import Company, Notification

log = logging.getLogger("pharmastock.email")


def send_email(settings: Settings, to: str, subject: str, body: str) -> None:
    if settings.email_backend == "smtp":
        msg = EmailMessage()
        msg["From"] = settings.smtp_from
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(body)
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
            smtp.starttls()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
    else:
        log.info("email to=%s subject=%s\n%s", to, subject, body)


def deliver(db: Session, company: Company, kind: str, to: str, subject: str, body: str) -> Notification:
    settings = get_settings()
    note = Notification(company_id=company.id, kind=kind, recipient=to, subject=subject, body=body)
    if not to:
        note.status, note.error = "skipped", "no email address"
    else:
        try:
            send_email(settings, to, subject, body)
        except Exception as exc:  # store the failure, don't break the request
            note.status, note.error = "failed", str(exc)[:300]
    db.add(note)
    return note


def notify_company(db: Session, company: Company, kind: str, subject: str, body: str) -> Notification:
    return deliver(db, company, kind, company.email, subject, f"{body}\n\n- PharmaStock for {company.name}\n")
