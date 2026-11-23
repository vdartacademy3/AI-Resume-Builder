"""Candidate notification emails (shortlisted / not selected)."""

from __future__ import annotations

import logging
import smtplib
from html import escape

from django.conf import settings
from django.core.validators import validate_email
from django.core.exceptions import ValidationError

from accounts.emailing import build_message, delivery_mode, open_connection

from ..models import CandidateResume, EmailLog

logger = logging.getLogger(__name__)

MAX_RECIPIENTS = 100


def default_templates() -> dict:
    org = settings.RECRUITING_ORG_NAME
    return {
        "shortlisted": {
            "subject": "Congratulations! You have been shortlisted for the next round",
            "body": (
                "Dear {name},\n\n"
                "We are pleased to let you know that you have been shortlisted for the next round "
                "of our selection process. Our team will contact you shortly with details about "
                "the interview schedule.\n\n"
                "Thank you for your interest.\n\n"
                f"Best regards,\n{org}"
            ),
        },
        "rejected": {
            "subject": "Update on your application",
            "body": (
                "Dear {name},\n\n"
                "Thank you for your interest and the time you invested in applying. After careful "
                "review, we have decided to move forward with other candidates for this role.\n\n"
                "We encourage you to keep your resume up to date and apply for future openings "
                "that match your skills.\n\n"
                f"Best regards,\n{org}"
            ),
        },
    }


def _render(template: str, name: str) -> str:
    # Only {name} is substituted; any other braces are left untouched.
    return template.replace("{name}", name or "Candidate")


def _html(body: str) -> str:
    paragraphs = "".join(
        f"<p>{escape(block).replace(chr(10), '<br>')}</p>" for block in body.split("\n\n")
    )
    return f'<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6">{paragraphs}</div>'


def send_notifications(resumes, kind: str, subject: str, body: str, sent_by) -> dict:
    """Email each resume's candidate and update their status. Requires email configuration."""
    from accounts.orgs import org_of

    from .scope import update_status

    organization = org_of(sent_by)
    mode = delivery_mode()
    connection = open_connection()
    sent, failed, skipped = [], [], []
    new_status = (
        CandidateResume.Status.SHORTLISTED
        if kind == "shortlisted"
        else CandidateResume.Status.REJECTED
    )
    try:
        connection.open()
    except (smtplib.SMTPException, OSError) as error:
        logger.warning("Could not connect to the mail server: %s", type(error).__name__)
        raise ConnectionError(
            "Could not connect to the mail server. Check EMAIL_HOST, EMAIL_PORT and the "
            "credentials in .env."
        ) from error
    try:
        for resume in resumes:
            recipient = (resume.email or "").strip()
            try:
                validate_email(recipient)
            except ValidationError:
                skipped.append(
                    {
                        "resume_id": resume.pk,
                        "name": resume.name,
                        "reason": "No valid email address",
                    }
                )
                continue
            rendered = _render(body, resume.name)
            log = EmailLog(
                sent_by=sent_by,
                organization=organization,
                resume=resume,
                recipient=recipient,
                kind=kind,
                subject=subject[:200],
                delivery=mode,
            )
            try:
                build_message(
                    subject, rendered, recipient, html=_html(rendered), connection=connection
                ).send()
            except smtplib.SMTPAuthenticationError as error:
                log.error = "Authentication with the mail server failed."
                log.save()
                raise ConnectionError(
                    "The mail server rejected the configured credentials. For Gmail, use an app "
                    "password in EMAIL_HOST_PASSWORD."
                ) from error
            except (smtplib.SMTPException, OSError) as error:
                log.error = f"{type(error).__name__}: {error}"[:300]
                log.save()
                failed.append({"resume_id": resume.pk, "email": recipient, "error": log.error})
                continue
            log.success = True
            log.save()
            update_status([resume.pk], organization.pk if organization else None, new_status)
            sent.append({"resume_id": resume.pk, "email": recipient})
    finally:
        connection.close()
    return {"delivery": mode, "sent": sent, "failed": failed, "skipped": skipped}
