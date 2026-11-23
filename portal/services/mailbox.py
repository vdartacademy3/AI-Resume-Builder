"""Recruiter-candidate conversations: templates, sending, replies and stage suggestions.

Every message is stored against the candidate (``CandidateEmail``), so the whole conversation is
on their profile. Outbound messages are emailed through the configured SMTP server and always
shown to registered candidates in their portal; when email is not configured they are delivered
in the portal only, and the record says so. Each email ends with a reference (``AIRH-…``) so a
reply fetched from a mailbox can be matched back to its conversation.
"""

from __future__ import annotations

import smtplib

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.utils import timezone

from accounts.emailing import EmailNotConfigured, build_message, delivery_mode, open_connection

from ..models import Application, CandidateEmail, Interview
from .email_analysis import analyse
from .platform import log_activity, notify

K = CandidateEmail.Kind

TEMPLATES = {
    K.INTERVIEW_INVITATION: {
        "subject": "Interview invitation: {job_title} at {company}",
        "body": (
            "Hello {candidate_name},\n\n"
            "Thank you for applying for the {job_title} role at {company}. We were impressed by "
            "your profile and would like to invite you to an interview.\n\n"
            "Please reply with the days and times that suit you this week, and we will confirm "
            "the slot.\n\n"
            "Best regards,\n{recruiter_name}\n{organization}"
        ),
    },
    K.INTERVIEW_SCHEDULING: {
        "subject": "Your interview for {job_title}: {interview_when}",
        "body": (
            "Hello {candidate_name},\n\n"
            "Your interview for the {job_title} role is scheduled:\n\n"
            "{interview_details}\n\n"
            "Please reply to confirm, or let us know if you need a different time.\n\n"
            "Best regards,\n{recruiter_name}\n{organization}"
        ),
    },
    K.FOLLOW_UP: {
        "subject": "Following up: {job_title} at {company}",
        "body": (
            "Hello {candidate_name},\n\n"
            "I wanted to follow up on your application for the {job_title} role. Are you still "
            "interested in moving forward? Please reply when you have a moment.\n\n"
            "Best regards,\n{recruiter_name}\n{organization}"
        ),
    },
    K.OFFER_LETTER: {
        "subject": "Offer of employment: {job_title} at {company}",
        "body": (
            "Hello {candidate_name},\n\n"
            "We are delighted to offer you the position of {job_title} at {company}.\n\n"
            "[Add the start date, compensation and any conditions here, or attach the formal "
            "offer letter.]\n\n"
            "Please reply to accept or decline this offer, and let us know if you have any "
            "questions.\n\n"
            "Congratulations,\n{recruiter_name}\n{organization}"
        ),
    },
    K.REJECTION: {
        "subject": "Your application for {job_title}",
        "body": (
            "Hello {candidate_name},\n\n"
            "Thank you for your interest in the {job_title} role at {company} and for the time "
            "you invested in the process. After careful consideration we have decided not to "
            "move forward with your application at this time.\n\n"
            "We will keep your details and may contact you about future openings. We wish you "
            "every success.\n\n"
            "Kind regards,\n{recruiter_name}\n{organization}"
        ),
    },
    K.GENERAL: {
        "subject": "{job_title} at {company}",
        "body": "Hello {candidate_name},\n\n\n\nBest regards,\n{recruiter_name}\n{organization}",
    },
}

# The stage a message usually means, offered as a default when sending (never forced).
SUGGESTED_STAGE = {
    K.INTERVIEW_INVITATION: Application.Status.EMAIL_SENT,
    K.FOLLOW_UP: Application.Status.EMAIL_SENT,
    K.GENERAL: Application.Status.EMAIL_SENT,
    K.OFFER_LETTER: Application.Status.OFFER_SENT,
    K.REJECTION: Application.Status.REJECTED,
}
# "Email sent" only applies to candidates who have not gone further than shortlisted.
EARLY = {
    Application.Status.APPLIED,
    Application.Status.UNDER_REVIEW,
    Application.Status.SHORTLISTED,
}


class _Blank(dict):
    def __missing__(self, key):
        return ""


def reference(email: CandidateEmail) -> str:
    """Matches a mailbox reply to its conversation (pool messages also name the organisation)."""
    if email.application_id:
        return f"AIRH-A{email.application_id}"
    return f"AIRH-R{email.resume_id}-{email.organization_id or 0}"


def context_for(*, application=None, resume=None, recruiter=None) -> dict:
    from accounts.orgs import org_of

    from ..serializers import candidate_display_name

    organization = org_of(recruiter) if recruiter else None
    values = {
        "recruiter_name": recruiter.get_username() if recruiter else "",
        "organization": organization.name if organization else "",
        "interview_when": "",
        "interview_details": "[Date, time and meeting link]",
    }
    if application is not None:
        job = application.job
        values.update(
            {
                "candidate_name": candidate_display_name(application.candidate),
                "job_title": job.title,
                "company": job.company,
            }
        )
        interview = (
            application.interviews.filter(status=Interview.Status.SCHEDULED)
            .order_by("scheduled_at")
            .first()
        )
        if interview:
            when = timezone.localtime(interview.scheduled_at).strftime("%A %d %B %Y, %H:%M")
            values["interview_when"] = when
            details = [f"When: {when} ({interview.duration_minutes} minutes)"]
            details.append(f"How: {interview.get_mode_display()}")
            if interview.location:
                details.append(f"Where: {interview.location}")
            values["interview_details"] = "\n".join(details)
    elif resume is not None:
        values.update(
            {
                "candidate_name": resume.name or "there",
                "job_title": "the role",
                "company": values["organization"] or "our company",
            }
        )
    return values


def render_templates(**kwargs) -> list[dict]:
    values = _Blank(context_for(**kwargs))
    return [
        {
            "kind": kind,
            "label": K(kind).label,
            "subject": template["subject"].format_map(values).strip(" :"),
            "body": template["body"].format_map(values),
        }
        for kind, template in TEMPLATES.items()
    ]


def recipient_of(*, application=None, resume=None) -> str:
    if application is not None:
        return application.candidate.email or ""
    return (resume.email or "") if resume else ""


def send(
    *, sender, kind: str, subject: str, body: str, application=None, resume=None
) -> CandidateEmail:
    """Store an outbound message and email it. Returns the stored message (check ``delivery``)."""
    from accounts.orgs import org_of

    to_email = recipient_of(application=application, resume=resume)
    organization = (
        application.job.organization if application is not None else org_of(sender)
    ) or org_of(sender)
    email = CandidateEmail.objects.create(
        organization=organization,
        application=application,
        resume=resume if application is None else application.resume,
        candidate=application.candidate if application is not None else resume.owner,
        direction=CandidateEmail.Direction.OUTBOUND,
        kind=kind,
        channel=CandidateEmail.Channel.EMAIL,
        subject=subject[:200],
        body=body,
        from_email=settings.DEFAULT_FROM_EMAIL,
        to_email=to_email,
        sent_by=sender,
    )
    footer = f"\n\n--\nReference: {reference(email)}. Reply to this email to answer."
    in_portal = email.candidate_id is not None
    try:
        validate_email(to_email)
        connection = open_connection()
        message = build_message(subject, body + footer, to_email, connection=connection)
        reply_to = getattr(settings, "CANDIDATE_REPLY_TO", "") or (
            sender.email if sender.email else ""
        )
        if reply_to:
            message.reply_to = [reply_to]
        message.send()
        email.delivery = CandidateEmail.Delivery.SENT
    except (EmailNotConfigured, ValidationError) as error:
        if not in_portal:
            email.delivery = CandidateEmail.Delivery.FAILED
            email.error = (
                "Email is not configured on this server."
                if isinstance(error, EmailNotConfigured)
                else "The candidate has no valid email address."
            )
        else:
            email.delivery = CandidateEmail.Delivery.IN_APP_ONLY
            email.channel = CandidateEmail.Channel.IN_APP
            email.error = (
                "Email is not configured, so the message was delivered in AI Resume Hub only."
                if isinstance(error, EmailNotConfigured)
                else "No valid email address; delivered in AI Resume Hub only."
            )
    except smtplib.SMTPException as error:
        email.delivery = (
            CandidateEmail.Delivery.IN_APP_ONLY if in_portal else CandidateEmail.Delivery.FAILED
        )
        email.error = f"The mail server refused the message ({type(error).__name__})."
    except OSError:
        email.delivery = (
            CandidateEmail.Delivery.IN_APP_ONLY if in_portal else CandidateEmail.Delivery.FAILED
        )
        email.error = "The mail server could not be reached."
    email.save(update_fields=["delivery", "error", "channel"])
    if in_portal:
        notify(
            email.candidate,
            f"New message from {organization.name if organization else 'a recruiter'}",
            subject[:200],
            "/my-tracking",
        )
    log_activity(
        sender, "email.send", f"Emailed {to_email or 'a candidate'}: {subject[:80]}", email
    )
    return email


def receive(
    *,
    body: str,
    subject: str = "",
    application=None,
    resume=None,
    channel: str = CandidateEmail.Channel.IN_APP,
    logged_by=None,
    from_email: str = "",
    external_id: str = "",
    organization=None,
) -> CandidateEmail:
    """Store a candidate's reply, analyse it and tell the organisation's recruiters.

    For talent-pool candidates (no application) ``organization`` says whose conversation it is.
    """
    if application is not None:
        previous = CandidateEmail.objects.filter(
            application=application, direction=CandidateEmail.Direction.OUTBOUND
        )
    else:
        previous = CandidateEmail.objects.filter(
            resume=resume,
            application__isnull=True,
            direction=CandidateEmail.Direction.OUTBOUND,
            organization=organization,
        )
    previous = previous.order_by("-created_at").first()
    current = application.status if application is not None else ""
    analysis = analyse(body, current, previous.kind if previous else "")
    if application is not None:
        organization = application.job.organization
    suggested = analysis.get("suggested_status", "")
    if application is None:
        suggested = ""  # stages belong to applications
    email = CandidateEmail.objects.create(
        organization=organization,
        application=application,
        resume=resume if application is None else application.resume,
        candidate=application.candidate if application is not None else resume.owner,
        direction=CandidateEmail.Direction.INBOUND,
        kind=CandidateEmail.Kind.REPLY,
        channel=channel,
        subject=(subject or (f"Re: {previous.subject}" if previous else "Reply"))[:200],
        body=body,
        from_email=from_email or recipient_of(application=application, resume=resume),
        sent_by=logged_by,
        delivery=CandidateEmail.Delivery.RECEIVED,
        analysis=analysis,
        suggested_status=suggested,
        suggestion=CandidateEmail.Suggestion.PENDING if suggested else "",
        external_id=external_id[:255],
        read_by_candidate=True,
    )
    if application is not None:
        for recruiter in recruiters_of(application.job):
            notify(
                recruiter,
                f"Reply from {application.candidate.get_username()}: {application.job.title}",
                analysis.get("summary", "")[:300],
                f"/candidate-tracking?application={application.pk}",
            )
    return email


def recruiters_of(job):
    """Everyone who should hear about a job's candidates: its organisation, or its poster."""
    from django.contrib.auth import get_user_model

    if job.organization_id is None:  # posted by an administrator without a workspace
        return [job.recruiter]
    return list(
        get_user_model().objects.filter(
            profile__organization_id=job.organization_id,
            profile__role="recruiter",
            profile__approved=True,
            is_active=True,
        )
    )


def apply_suggestion(email: CandidateEmail, user, accept: bool) -> str | None:
    """A recruiter approves or dismisses the stage a reply suggested. Returns an error or None."""
    if email.suggestion != CandidateEmail.Suggestion.PENDING or not email.suggested_status:
        return "This suggestion has already been handled."
    if not accept:
        email.suggestion = CandidateEmail.Suggestion.DISMISSED
        email.save(update_fields=["suggestion"])
        return None
    application = email.application
    if application is None:
        return "Only application stages can be updated."
    if application.status == Application.Status.WITHDRAWN:
        return "The candidate withdrew this application."
    last_change = (application.history or [{}])[-1].get("at", "")
    if last_change and last_change > email.created_at.isoformat():
        email.suggestion = CandidateEmail.Suggestion.DISMISSED
        email.save(update_fields=["suggestion"])
        return (
            "The stage was changed after this reply arrived, so the suggestion is out of date. "
            "Check the reply and set the stage yourself."
        )
    from ..views.applications import record_status

    record_status(
        application,
        email.suggested_status,
        user,
        note=f"Suggested from the candidate's reply ({email.analysis.get('source', 'rules')})",
    )
    email.suggestion = CandidateEmail.Suggestion.APPLIED
    email.save(update_fields=["suggestion"])
    return None


__all__ = [
    "EARLY",
    "SUGGESTED_STAGE",
    "TEMPLATES",
    "apply_suggestion",
    "delivery_mode",
    "receive",
    "reference",
    "render_templates",
    "send",
]
