"""Bring candidates' email replies from a mailbox into their conversations.

Messages sent from the platform end with ``Reference: AIRH-A<application>`` (or ``AIRH-R<resume>``
for talent-pool candidates). A reply quotes that line, so unread messages in the configured IMAP
folder that contain a reference are stored as replies, analysed, and marked as read. Messages
without a reference are left untouched. Each message is imported once (by its Message-ID).
"""

from __future__ import annotations

import email
import imaplib
import re
from email.header import decode_header, make_header
from email.utils import parseaddr

from django.conf import settings

from ..models import Application, CandidateEmail

REFERENCE = re.compile(r"AIRH-([AR])(\d+)(?:-(\d+))?", re.I)


class ImapNotConfigured(Exception):
    pass


def _text(message) -> str:
    if message.is_multipart():
        for part in message.walk():
            disposition = str(part.get("Content-Disposition") or "")
            if part.get_content_type() == "text/plain" and "attachment" not in disposition:
                payload = part.get_payload(decode=True) or b""
                return payload.decode(part.get_content_charset() or "utf-8", "replace")
        for part in message.walk():
            if part.get_content_type() == "text/html":
                payload = part.get_payload(decode=True) or b""
                html = payload.decode(part.get_content_charset() or "utf-8", "replace")
                return re.sub(r"<[^>]+>", " ", html)
        return ""
    payload = message.get_payload(decode=True) or b""
    return payload.decode(message.get_content_charset() or "utf-8", "replace")


def import_message(raw: bytes) -> str:
    """Store one raw email if it is a reply to a platform message. Returns what happened."""
    from . import mailbox

    message = email.message_from_bytes(raw)
    message_id = (message.get("Message-ID") or "").strip()
    subject = str(make_header(decode_header(message.get("Subject") or "")))
    body = _text(message)
    match = REFERENCE.search(f"{subject}\n{body}")
    if not match:
        return "skipped"
    if message_id and CandidateEmail.objects.filter(external_id=message_id[:255]).exists():
        return "duplicate"
    kind, number = match.group(1).upper(), int(match.group(2))
    org_id = int(match.group(3)) if match.group(3) and match.group(3) != "0" else None
    sender = parseaddr(message.get("From") or "")[1]
    if kind == "A":
        application = (
            Application.objects.select_related("job", "candidate").filter(pk=number).first()
        )
        if application is None:
            return "unknown"
        if (
            sender
            and application.candidate.email
            and sender.lower() != application.candidate.email.lower()
        ):
            return "sender_mismatch"  # only the candidate's own address may add to the thread
        mailbox.receive(
            body=body,
            subject=subject,
            application=application,
            channel=CandidateEmail.Channel.IMAP,
            from_email=sender,
            external_id=message_id,
        )
        return "imported"
    from recruiting.models import CandidateResume

    resume = CandidateResume.objects.filter(pk=number).first()
    if resume is None:
        return "unknown"
    if sender and resume.email and sender.lower() != resume.email.lower():
        return "sender_mismatch"
    from accounts.models import Organization

    mailbox.receive(
        body=body,
        subject=subject,
        resume=resume,
        channel=CandidateEmail.Channel.IMAP,
        from_email=sender,
        external_id=message_id,
        organization=Organization.objects.filter(pk=org_id).first() if org_id else None,
    )
    return "imported"


def fetch(limit: int = 200) -> dict:
    if not (settings.IMAP_HOST and settings.IMAP_USER and settings.IMAP_PASSWORD):
        raise ImapNotConfigured(
            "Set IMAP_HOST, IMAP_USER and IMAP_PASSWORD in .env to read replies from a mailbox."
        )
    counts: dict[str, int] = {}
    with imaplib.IMAP4_SSL(settings.IMAP_HOST, settings.IMAP_PORT, timeout=30) as client:
        client.login(settings.IMAP_USER, settings.IMAP_PASSWORD)
        client.select(settings.IMAP_FOLDER)
        _, data = client.search(None, "UNSEEN")
        for number in (data[0].split() if data and data[0] else [])[:limit]:
            _, parts = client.fetch(number, "(BODY.PEEK[])")
            raw = next((p[1] for p in parts if isinstance(p, tuple)), b"")
            outcome = import_message(raw)
            counts[outcome] = counts.get(outcome, 0) + 1
            if outcome in {"imported", "duplicate"}:
                client.store(number, "+FLAGS", "\\Seen")
    return counts
