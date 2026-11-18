"""Unified live job listings for job seekers and internal candidate browsing for recruiters."""

from django.contrib.auth import get_user_model
from django.db.models import Prefetch, Q
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.models import Profile
from accounts.permissions import IsCandidate, IsRecruiter
from recruiting.models import CandidateResume
from recruiting.services import jobs

from ..models import Application, CandidateProfile, SavedExternalJob
from ..serializers import candidate_display_name
from .common import Page, error, not_found, number

User = get_user_model()

FILTERS = ("location", "category", "level", "work_mode", "employment_type")


class LiveJobsView(APIView):
    """GET: one listing from every enabled job provider, filtered, sorted and paginated."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "live_jobs"

    def get_throttles(self):
        # Forced refreshes always reach the job boards, so they have a tighter limit.
        if self.request.query_params.get("refresh") in {"1", "true"}:
            self.throttle_scope = "job_search"
        return [ScopedRateThrottle()]

    def get(self, request):
        params = request.query_params
        country = params.get("country")
        if country == "any":
            country = ""  # every provider, no country filter
        if country is not None and country not in jobs.COUNTRIES and country != "":
            return error(f"Choose one of: {', '.join(jobs.COUNTRIES)}.")
        sort = params.get("sort", "relevance")
        if sort not in {"relevance", "newest"}:
            return error("Sort by relevance or newest.")
        try:
            outcome = jobs.search(
                params.get("q", ""),
                country=country,
                sort=sort,
                page=number(params.get("page"), int) or 1,
                page_size=number(params.get("page_size"), int) or jobs.PAGE_SIZE,
                refresh=params.get("refresh") in {"1", "true"},
                **{name: (params.get(name) or "").strip() for name in FILTERS if name != "level"},
                level=(params.get("level") or "").strip(),
            )
        except jobs.JobSearchError as problem:
            return error(str(problem), status.HTTP_502_BAD_GATEWAY)
        saved = set(
            SavedExternalJob.objects.filter(user=request.user).values_list("external_id", flat=True)
        )
        for job in outcome["results"]:
            job["saved"] = job["id"] in saved
        outcome["countries"] = jobs.COUNTRIES
        outcome["default_country"] = jobs.default_country()
        return Response(outcome)


SNAPSHOT_FIELDS = (
    "id",
    "url",
    "title",
    "company",
    "company_logo",
    "location",
    "work_mode",
    "work_mode_label",
    "employment_label",
    "experience_label",
    "category",
    "salary_min",
    "salary_max",
    "salary_currency",
    "salary_text",
    "excerpt",
    "source",
    "created",
    "expires",
)


NUMBER_FIELDS = {"salary_min", "salary_max"}
TEXT_LIMITS = {"title": 200, "excerpt": 400}


def _snapshot(data: dict, job_id: str, url: str) -> dict:
    """Only the listing fields, as short text or numbers (the client sends the snapshot)."""
    snapshot = {}
    for field in SNAPSHOT_FIELDS:
        value = data.get(field)
        if field in NUMBER_FIELDS:
            snapshot[field] = number(value)
        else:
            snapshot[field] = str(value or "")[: TEXT_LIMITS.get(field, 300)]
    snapshot.update({"id": job_id, "url": url})
    snapshot["title"] = snapshot["title"] or "Untitled role"
    if not snapshot["company_logo"].startswith("https://"):
        snapshot["company_logo"] = ""
    return snapshot


class SavedLiveJobsView(APIView):
    """A job seeker's bookmarked live listings (stored as a snapshot)."""

    permission_classes = [permissions.IsAuthenticated, IsCandidate]

    def get(self, request):
        rows = SavedExternalJob.objects.filter(user=request.user)
        return Response({"results": [{**row.data, "saved": True} for row in rows]})

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        job_id = str(data.get("id") or "").strip()[:120]
        url = str(data.get("url") or "").strip()
        if not job_id or not url.startswith(("http://", "https://")) or len(url) > 2000:
            return error("A job id and a valid link are required.")
        mine = SavedExternalJob.objects.filter(user=request.user)
        if not mine.filter(external_id=job_id).exists() and mine.count() >= 200:
            return error("You can save up to 200 jobs. Remove some first.")
        SavedExternalJob.objects.update_or_create(
            user=request.user, external_id=job_id, defaults={"data": _snapshot(data, job_id, url)}
        )
        return Response({"saved": True}, status=status.HTTP_201_CREATED)

    def delete(self, request):
        job_id = (request.query_params.get("id") or "").strip()
        deleted, _ = SavedExternalJob.objects.filter(user=request.user, external_id=job_id).delete()
        if not deleted:
            return not_found("That saved job")
        return Response(status=status.HTTP_204_NO_CONTENT)


def _candidates():
    resumes = Prefetch(
        "candidate_resumes",
        queryset=CandidateResume.objects.order_by("-created_at"),
        to_attr="resumes_newest",
    )
    return (
        User.objects.filter(is_active=True, is_staff=False, profile__role=Profile.Role.CANDIDATE)
        .filter(Q(candidate_profile__isnull=False) | Q(candidate_resumes__isnull=False))
        .select_related("candidate_profile")
        .prefetch_related(resumes)
        .distinct()
    )


def _summary(user) -> dict:
    profile = getattr(user, "candidate_profile", None)
    resume = (getattr(user, "resumes_newest", None) or [None])[0]
    hidden = profile is not None and not profile.contact_visible
    education = ""
    if profile and profile.education and isinstance(profile.education[0], dict):
        first = profile.education[0]
        education = " · ".join(
            part for part in (first.get("degree"), first.get("institution")) if part
        )
    education = education or (resume.highest_education if resume else "")
    years = (profile.years_experience if profile and profile.years_experience else 0) or (
        round(resume.experience_months / 12, 1) if resume else 0
    )
    return {
        "id": user.id,
        "name": (profile.full_name if profile else "")
        or (resume.name if resume else "")
        or candidate_display_name(user),
        "headline": profile.headline if profile else "",
        "preferred_role": profile.preferred_role if profile else "",
        "availability": profile.availability if profile else "",
        "availability_label": profile.get_availability_display()
        if profile and profile.availability
        else "",
        "location": (profile.location if profile else "") or (resume.location if resume else ""),
        "skills": (
            (profile.skills if profile and profile.skills else None)
            or (resume.skills if resume else [])
        )[:15],
        "years_experience": years,
        "education": education,
        "email": "" if hidden else user.email,
        "phone": ""
        if hidden
        else ((profile.phone if profile else "") or (resume.phone if resume else "")),
        "contact_hidden": hidden,
        "resume_id": resume.id if resume else None,
        "resume_count": len(getattr(user, "resumes_newest", []) or []),
        "updated_at": (profile.updated_at if profile else None)
        or (resume.updated_at if resume else None),
    }


class CandidateDirectoryView(APIView):
    """Recruiters browse candidates registered on the platform."""

    permission_classes = [permissions.IsAuthenticated, IsRecruiter]

    def get(self, request):
        params = request.query_params
        queryset = _candidates()
        search = (params.get("search") or "").strip()
        if search:
            queryset = queryset.filter(
                Q(username__icontains=search)
                | Q(candidate_profile__full_name__icontains=search)
                | Q(candidate_profile__headline__icontains=search)
                | Q(candidate_profile__preferred_role__icontains=search)
                | Q(candidate_profile__skills__icontains=search)
                | Q(candidate_resumes__skills__icontains=search)
                | Q(candidate_resumes__name__icontains=search)
            )
        if params.get("skill"):
            skill = params["skill"].strip()
            queryset = queryset.filter(
                Q(candidate_profile__skills__icontains=skill)
                | Q(candidate_resumes__skills__icontains=skill)
            )
        if params.get("location"):
            place = params["location"].strip()
            queryset = queryset.filter(
                Q(candidate_profile__location__icontains=place)
                | Q(candidate_resumes__location__icontains=place)
            )
        if params.get("availability"):
            queryset = queryset.filter(candidate_profile__availability=params["availability"])
        queryset = queryset.distinct().order_by("-date_joined")
        rows = [_summary(user) for user in queryset[:2000]]
        min_years = number(params.get("min_experience"))
        if min_years:
            rows = [row for row in rows if (row["years_experience"] or 0) >= min_years]
        paginator = Page()
        page = paginator.paginate_queryset(rows, request, view=self)
        return paginator.get_paginated_response(page)


class CandidateDirectoryDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsRecruiter]

    def get(self, request, pk):
        user = _candidates().filter(pk=pk).first()
        if user is None:
            return not_found("That candidate")
        data = _summary(user)
        profile = getattr(user, "candidate_profile", None)
        data.update(
            {
                "about": profile.about if profile else "",
                "education_list": profile.education if profile else [],
                "experience_list": profile.experience if profile else [],
                "links": profile.links if profile else {},
                "resumes": [
                    {
                        "id": resume.id,
                        "filename": resume.original_filename or resume.name,
                        "created_at": resume.created_at,
                        "has_file": bool(resume.file),
                    }
                    for resume in getattr(user, "resumes_newest", []) or []
                ],
                # Only the applications to this recruiter's own posts (all for admins).
                "applications": [
                    {
                        "id": app.id,
                        "job": app.job.title,
                        "status": app.status,
                        "status_label": app.get_status_display(),
                        "created_at": app.created_at,
                    }
                    for app in Application.objects.filter(candidate=user)
                    .filter(Q(job__recruiter=request.user) if not request.user.is_staff else Q())
                    .select_related("job")[:20]
                ],
            }
        )
        return Response(data)


__all__ = [
    "CandidateDirectoryDetailView",
    "CandidateDirectoryView",
    "CandidateProfile",
    "LiveJobsView",
    "SavedLiveJobsView",
]
