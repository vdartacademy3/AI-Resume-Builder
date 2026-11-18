"""Outgoing email, configured entirely from environment variables.

``EMAIL_DELIVERY`` (derived in settings) is ``"smtp"`` when an SMTP host is configured,
``"console"`` when ``EMAIL_BACKEND=console`` is set for local development (messages are printed
to the server terminal, not delivered), and empty when email is not configured. Features that
send email report a clear 503 error in the last case instead of pretending to succeed.
"""

from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection


class EmailNotConfigured(Exception):
    pass


def delivery_mode() -> str:
    return settings.EMAIL_DELIVERY


def require_email() -> str:
    mode = delivery_mode()
    if not mode:
        raise EmailNotConfigured(
            "Email is not configured on this server. Set EMAIL_HOST, EMAIL_HOST_USER and "
            "EMAIL_HOST_PASSWORD (or EMAIL_BACKEND=console for local testing) in .env."
        )
    return mode


def open_connection():
    require_email()
    return get_connection(fail_silently=False)


def build_message(subject, body, recipient, html=None, connection=None):
    sender = settings.DEFAULT_FROM_EMAIL
    if settings.EMAIL_FROM_NAME:
        sender = f"{settings.EMAIL_FROM_NAME} <{settings.DEFAULT_FROM_EMAIL}>"
    message = EmailMultiAlternatives(
        subject=subject,
        body=body,
        from_email=sender,
        to=[recipient],
        connection=connection,
    )
    if html:
        message.attach_alternative(html, "text/html")
    return message
