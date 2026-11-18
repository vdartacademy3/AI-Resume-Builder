"""Platform settings, activity logging and in-app notifications."""

from __future__ import annotations

import logging
import smtplib
import threading

from django.conf import settings
from django.db import transaction

from ..models import ActivityLog, Notification, PlatformSetting

logger = logging.getLogger(__name__)

# Every setting an administrator can change, with its default and type.
SETTING_DEFAULTS: dict[str, object] = {
    "recruiter_approval_required": False,
    "external_search_enabled": True,
    "job_reports_enabled": True,
    "eligibility_threshold": 50,
    "announcement": "",
    "job_search_country": "",
    "disabled_integrations": [],
}

SETTING_HELP = {
    "recruiter_approval_required": "New recruiter accounts must be approved by an administrator "
    "before they can use recruiter features.",
    "external_search_enabled": "Allow recruiters to search external candidate sources.",
    "job_reports_enabled": "Let candidates report inappropriate job posts.",
    "eligibility_threshold": "Minimum match score (0-100) for an application to count as "
    "eligible, together with the minimum experience.",
    "announcement": "Short message shown at the top of every dashboard. Leave blank for none.",
    "job_search_country": "Default country for live job search. Blank uses JOB_SEARCH_COUNTRY "
    "from .env.",
    "disabled_integrations": "Integrations an administrator has turned off.",
}


def get_setting(key: str):
    default = SETTING_DEFAULTS[key]
    row = PlatformSetting.objects.filter(key=key).first()
    if row is None or row.value is None:
        return default
    return row.value


def all_settings() -> dict:
    stored = {row.key: row.value for row in PlatformSetting.objects.all()}
    return {
        key: stored.get(key, default) if stored.get(key) is not None else default
        for key, default in SETTING_DEFAULTS.items()
    }


def clean_setting(key: str, value):
    """Validate and coerce one setting. Raises ValueError with a readable message."""
    if key not in SETTING_DEFAULTS:
        raise ValueError(f"Unknown setting: {key}")
    default = SETTING_DEFAULTS[key]
    if isinstance(default, list):
        from .integrations import TOGGLEABLE

        if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
            raise ValueError(f"{key} must be a list of integration names.")
        unknown = sorted(set(value) - set(TOGGLEABLE))
        if unknown:
            raise ValueError(f"Unknown integration: {', '.join(unknown)}.")
        return sorted(set(value))
    if key == "job_search_country":
        from recruiting.services.jobs import COUNTRIES

        if not isinstance(value, str):
            raise ValueError("The country must be text.")
        value = value.strip()
        if value and value not in COUNTRIES:
            raise ValueError(f"Choose one of: {', '.join(COUNTRIES)}.")
        return value
    if isinstance(default, bool):
        if not isinstance(value, bool):
            raise ValueError(f"{key} must be true or false.")
        return value
    if isinstance(default, int):
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise ValueError(f"{key} must be a number.")
        value = int(value)
        if key == "eligibility_threshold" and not 0 <= value <= 100:
            raise ValueError("The eligibility threshold must be between 0 and 100.")
        return value
    if not isinstance(value, str):
        raise ValueError(f"{key} must be text.")
    return value.strip()[:300]


def set_setting(key: str, value) -> None:
    PlatformSetting.objects.update_or_create(key=key, defaults={"value": clean_setting(key, value)})


def log_activity(actor, action: str, description: str, target=None) -> None:
    """Record an auditable action. Never raises: logging must not break the request."""
    try:
        ActivityLog.objects.create(
            actor=actor if getattr(actor, "is_authenticated", False) else None,
            action=action,
            description=description[:300],
            target_type=type(target).__name__ if target is not None else "",
            target_id=str(getattr(target, "pk", "") or "") if target is not None else "",
        )
    except Exception:  # noqa: BLE001
        logger.exception("Could not write activity log for %s", action)


def _send_email(recipient: str, subject: str, body: str) -> None:
    from accounts.emailing import EmailNotConfigured, build_message, open_connection

    try:
        build_message(subject, body, recipient, connection=open_connection()).send()
    except EmailNotConfigured:
        return
    except (smtplib.SMTPException, OSError) as error:
        logger.warning("Notification email failed: %s", type(error).__name__)


def email_enabled() -> bool:
    return bool(getattr(settings, "EMAIL_DELIVERY", ""))


def notify(user, title: str, message: str = "", link: str = "", email: bool = False) -> None:
    """In-app notification; with ``email`` it is also emailed when SMTP is configured.

    Email goes out on a background thread after the database transaction commits, so a slow or
    failing mail server never delays or breaks the request.
    """
    if user is None:
        return
    Notification.objects.create(
        user=user, title=title[:150], message=message[:500], link=link[:200]
    )
    if not (email and user.email and email_enabled()):
        return
    body = f"Hello {user.get_username()},\n\n{message or title}\n"
    if link:
        body += f"\nOpen it here: {settings.FRONTEND_URL}{link}\n"
    body += f"\n{getattr(settings, 'RECRUITING_ORG_NAME', '')}".rstrip() + "\n"
    subject = f"AI Resume Hub: {title}"[:150]
    if getattr(settings, "PORTAL_EMAIL_SYNC", False):
        transaction.on_commit(lambda: _send_email(user.email, subject, body))
    else:
        transaction.on_commit(
            lambda: threading.Thread(
                target=_send_email, args=(user.email, subject, body), daemon=True
            ).start()
        )
