"""Time-based changes: closing expired posts, interview clashes and calendar invites."""

from __future__ import annotations

from datetime import UTC, timedelta

from django.db.models import Q
from django.utils import timezone

from ..models import Interview, JobPost


def close_expired_jobs() -> int:
    """Close open posts whose closing date has passed. Cheap enough to run on every read."""
    return JobPost.objects.filter(
        status=JobPost.Status.OPEN, closes_on__lt=timezone.localdate()
    ).update(status=JobPost.Status.CLOSED, updated_at=timezone.now())


def clashing_interview(recruiter, start, minutes: int, exclude_id=None):
    """Return a scheduled interview of this recruiter that overlaps the given slot, if any.

    A recruiter's interviews are the ones they scheduled (older ones without a scheduler belong
    to the job's poster).
    """
    end = start + timedelta(minutes=minutes)
    candidates = Interview.objects.filter(
        Q(created_by=recruiter) | Q(created_by__isnull=True, application__job__recruiter=recruiter),
        status=Interview.Status.SCHEDULED,
        scheduled_at__lt=end,
        scheduled_at__gt=start - timedelta(hours=8),
    ).select_related("application__candidate", "application__job")
    if exclude_id:
        candidates = candidates.exclude(pk=exclude_id)
    for interview in candidates:
        if interview.scheduled_at + timedelta(minutes=interview.duration_minutes) > start:
            return interview
    return None


def _ics_text(value: str) -> str:
    return (
        (value or "")
        .replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
    )


def interview_ics(interview) -> str:
    """An iCalendar (RFC 5545) invite that calendar apps can import."""
    start = interview.scheduled_at.astimezone(UTC)
    end = start + timedelta(minutes=interview.duration_minutes)
    stamp = timezone.now().astimezone(UTC)
    fmt = "%Y%m%dT%H%M%SZ"
    job = interview.application.job
    description = f"{interview.get_mode_display()} interview for {job.title} at {job.company}."
    if interview.notes:
        description += f"\n\n{interview.notes}"
    status = "CANCELLED" if interview.status == Interview.Status.CANCELLED else "CONFIRMED"
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//AI Resume Hub//Interviews//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:interview-{interview.pk}@airesumehub",
        f"DTSTAMP:{stamp.strftime(fmt)}",
        f"DTSTART:{start.strftime(fmt)}",
        f"DTEND:{end.strftime(fmt)}",
        f"SUMMARY:{_ics_text(f'Interview: {job.title} ({job.company})')}",
        f"DESCRIPTION:{_ics_text(description)}",
        f"LOCATION:{_ics_text(interview.location)}",
        f"STATUS:{status}",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "\r\n".join(lines) + "\r\n"
