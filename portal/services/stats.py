"""Dashboard statistics for each portal, computed from live database records."""

from __future__ import annotations

from collections import Counter
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone

from accounts.models import Profile
from recruiting.models import CandidateResume

from ..models import (
    CandidateEmail,
    PAST_SHORTLIST,
    ActivityLog,
    Application,
    CandidateProfile,
    ExternalSearchLog,
    Interview,
    JobPost,
    JobReport,
    Notification,
)
from ..serializers import candidate_display_name
from .lifecycle import close_expired_jobs
from .matching import score_candidate

User = get_user_model()
S = Application.Status


def public_jobs():
    close_expired_jobs()
    return JobPost.objects.filter(status=JobPost.Status.OPEN, hidden_by_admin=False)


def _upcoming(interviews):
    return interviews.filter(
        scheduled_at__gte=timezone.now(), status=Interview.Status.SCHEDULED
    ).select_related("application__job", "application__candidate__candidate_profile")


def _interview_row(interview):
    return {
        "id": interview.id,
        "application_id": interview.application_id,
        "scheduled_at": interview.scheduled_at,
        "mode": interview.get_mode_display(),
        "location": interview.location,
        "job_title": interview.application.job.title,
        "company": interview.application.job.company,
        "candidate": candidate_display_name(interview.application.candidate),
    }


def _application_row(application):
    return {
        "id": application.id,
        "job_id": application.job_id,
        "job_title": application.job.title,
        "company": application.job.company,
        "candidate": candidate_display_name(application.candidate),
        "status": application.status,
        "status_label": application.get_status_display(),
        "match_score": application.match_score,
        "eligible": application.eligible,
        "created_at": application.created_at,
    }


def candidate_dashboard(user) -> dict:
    applications = Application.objects.filter(candidate=user).select_related("job", "candidate")
    counts = Counter(applications.values_list("status", flat=True))
    profile = CandidateProfile.objects.filter(user=user).first()
    resumes = CandidateResume.objects.filter(owner=user)
    resume = resumes.first()
    applied_ids = set(applications.values_list("job_id", flat=True))

    recommended = []
    for job in public_jobs().exclude(pk__in=applied_ids).order_by("-created_at")[:20]:
        match = score_candidate(job, resume=resume, profile=profile)
        recommended.append(
            {
                "id": job.id,
                "title": job.title,
                "company": job.company,
                "location": job.location,
                "score": match["score"],
                "eligible": match["eligible"],
            }
        )
    recommended.sort(key=lambda row: row["score"], reverse=True)

    return {
        "role": "candidate",
        "stats": {
            "applied": sum(count for status, count in counts.items() if status != S.WITHDRAWN),
            "under_review": counts[S.APPLIED] + counts[S.UNDER_REVIEW],
            "shortlisted": sum(counts[status] for status in PAST_SHORTLIST),
            "rejected": counts[S.REJECTED],
            "interviews": _upcoming(Interview.objects.filter(application__candidate=user)).count(),
            "available_jobs": public_jobs().count(),
        },
        "profile_completion": (
            profile.completion(has_resume=resume is not None) if profile else (10 if resume else 0)
        ),
        "resume_count": resumes.count(),
        "job_status": profile.job_status if profile else "",
        "has_applied": applications.exists(),
        "recent_applications": [_application_row(a) for a in applications[:5]],
        "upcoming_interviews": [
            _interview_row(i)
            for i in _upcoming(Interview.objects.filter(application__candidate=user))[:5]
        ],
        "recommended_jobs": recommended[:4],
    }


def recruiter_dashboard(user) -> dict:
    close_expired_jobs()
    from accounts.orgs import org_of

    organization = org_of(user)
    org_id = organization.pk if organization else -1
    jobs = JobPost.objects.filter(organization_id=org_id)
    applications = Application.objects.filter(job__organization_id=org_id).select_related(
        "job", "candidate"
    )
    counts = Counter(applications.values_list("status", flat=True))
    interviews = Interview.objects.filter(application__job__organization_id=org_id)
    pool = CandidateResume.objects.filter(Q(organization_id=org_id) | Q(owner__isnull=False))
    return {
        "role": "recruiter",
        "organization": organization.name if organization else "",
        "organization_domain": organization.domain if organization else "",
        "team_size": organization.members.count() if organization else 1,
        "has_messages": CandidateEmail.objects.filter(organization_id=org_id).exists(),
        "stats": {
            "candidates": pool.count(),
            "eligible": applications.filter(eligible=True)
            .exclude(status=S.WITHDRAWN)
            .values("candidate")
            .distinct()
            .count(),
            "applications": sum(c for status, c in counts.items() if status != S.WITHDRAWN),
            "shortlisted": sum(counts[status] for status in PAST_SHORTLIST),
            "rejected": counts[S.REJECTED],
            "interviews": _upcoming(interviews).count(),
            "active_posts": jobs.filter(status=JobPost.Status.OPEN).count(),
            "closed_posts": jobs.filter(status=JobPost.Status.CLOSED).count(),
        },
        "recent_applications": [
            _application_row(a) for a in applications.exclude(status=S.WITHDRAWN)[:6]
        ],
        "upcoming_interviews": [_interview_row(i) for i in _upcoming(interviews)[:5]],
        "jobs": [
            {
                "id": job.id,
                "title": job.title,
                "status": job.status,
                "applications": job.application_count,
                "created_at": job.created_at,
            }
            for job in jobs.annotate(
                application_count=Count("applications", filter=~Q(applications__status=S.WITHDRAWN))
            ).order_by("-created_at")[:6]
        ],
    }


def _users_with_role(role):
    return User.objects.filter(is_staff=False, profile__role=role)


def admin_dashboard() -> dict:
    since = timezone.now() - timedelta(days=13)
    days = [(timezone.localdate() - timedelta(days=offset)) for offset in range(13, -1, -1)]

    def per_day(queryset, field="created_at"):
        rows = (
            queryset.filter(**{f"{field}__gte": since})
            .annotate(day=TruncDate(field))
            .values("day")
            .annotate(total=Count("id"))
        )
        found = {row["day"]: row["total"] for row in rows}
        return [found.get(day, 0) for day in days]

    applications = Application.objects.all()
    return {
        "role": "admin",
        "stats": {
            "candidates": _users_with_role(Profile.Role.CANDIDATE).count(),
            "recruiters": _users_with_role(Profile.Role.RECRUITER).count(),
            "pending_recruiters": _users_with_role(Profile.Role.RECRUITER)
            .filter(profile__approved=False)
            .count(),
            "active_jobs": public_jobs().count(),
            "applications": applications.exclude(status=S.WITHDRAWN).count(),
            "shortlisted": applications.filter(status__in=PAST_SHORTLIST).count(),
            "placements": applications.filter(status=S.HIRED).count(),
            "external_searches": ExternalSearchLog.objects.count(),
            "open_reports": JobReport.objects.filter(status=JobReport.Status.OPEN).count(),
            "talent_pool": CandidateResume.objects.count(),
        },
        "activity": {
            "days": [day.isoformat() for day in days],
            "signups": per_day(User.objects.all(), "date_joined"),
            "applications": per_day(applications),
            "jobs": per_day(JobPost.objects.all()),
        },
        "recent_activity": [
            {
                "id": log.id,
                "actor": log.actor.username if log.actor else "",
                "action": log.action,
                "description": log.description,
                "created_at": log.created_at,
            }
            for log in ActivityLog.objects.select_related("actor")[:8]
        ],
    }


def platform_analytics(days: int = 30) -> dict:
    days = max(7, min(days, 180))
    since = timezone.now() - timedelta(days=days - 1)
    day_list = [
        (timezone.localdate() - timedelta(days=offset)) for offset in range(days - 1, -1, -1)
    ]

    def series(queryset, field="created_at"):
        rows = (
            queryset.filter(**{f"{field}__gte": since})
            .annotate(day=TruncDate(field))
            .values("day")
            .annotate(total=Count("id"))
        )
        found = {row["day"]: row["total"] for row in rows}
        return [found.get(day, 0) for day in day_list]

    job_skills: Counter = Counter()
    for skills in JobPost.objects.values_list("skills", flat=True):
        job_skills.update(skills or [])
    candidate_skills: Counter = Counter()
    for skills in CandidateResume.objects.values_list("skills", flat=True)[:5000]:
        candidate_skills.update(skills or [])

    labels = dict(S.choices)
    job_labels = dict(JobPost.Status.choices)
    return {
        "days": [day.isoformat() for day in day_list],
        "series": {
            "signups": series(User.objects.all(), "date_joined"),
            "applications": series(Application.objects.all()),
            "jobs": series(JobPost.objects.all()),
            "external_searches": series(ExternalSearchLog.objects.all()),
        },
        "applications_by_status": [
            {"status": status, "label": labels.get(status, status), "total": total}
            for status, total in Application.objects.values_list("status")
            .annotate(total=Count("id"))
            .order_by("-total")
        ],
        "jobs_by_status": [
            {"status": status, "label": job_labels.get(status, status), "total": total}
            for status, total in JobPost.objects.values_list("status")
            .annotate(total=Count("id"))
            .order_by("-total")
        ],
        "top_job_skills": [{"skill": s, "total": n} for s, n in job_skills.most_common(10)],
        "top_candidate_skills": [
            {"skill": s, "total": n} for s, n in candidate_skills.most_common(10)
        ],
        "external_by_provider": [
            {"provider": provider, "total": total}
            for provider, total in ExternalSearchLog.objects.values_list("provider")
            .annotate(total=Count("id"))
            .order_by("-total")
        ],
        "totals": {
            "users": User.objects.count(),
            "jobs": JobPost.objects.count(),
            "applications": Application.objects.count(),
            "interviews": Interview.objects.count(),
            "notifications": Notification.objects.count(),
        },
    }
