"""Unified live job listings for candidates and internal candidate browsing for recruiters."""

from django.contrib.auth import get_user_model
from django.db.models import Prefetch, Q
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from django.conf import settings

from accounts.models import Profile
from accounts.permissions import IsCandidate, IsRecruiter
from recruiting.models import CandidateResume
from parsing.skills import role_type
from recruiting.services import jobs

from ..models import (
    UNAVAILABLE_JOB_STATUSES,
    Application,
    CandidateProfile,
    SavedExternalJob,
)
from ..serializers import candidate_display_name
from ..services.matching import score_candidate
from .common import Page, error, managed_jobs, not_found, number, org_id_of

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
    """A candidate's bookmarked live listings (stored as a snapshot)."""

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
    skills = (profile.skills if profile and profile.skills else None) or (
        resume.skills if resume else []
    )
    certifications = list(profile.certifications or []) if profile else []
    if not certifications and resume and resume.certifications:
        certifications = [
            line.strip(" -•*\t")
            for line in resume.certifications.splitlines()
            if line.strip(" -•*\t")
        ][:10]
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
        "job_status": profile.job_status if profile else "",
        "job_status_label": profile.get_job_status_display()
        if profile and profile.job_status
        else "Not stated",
        "job_status_updated_at": profile.job_status_updated_at if profile else None,
        "preferences": {
            "work_mode": profile.preferred_work_mode if profile else "",
            "employment_type": profile.preferred_employment_type if profile else "",
            "locations": profile.preferred_locations if profile else "",
        },
        "location": (profile.location if profile else "") or (resume.location if resume else ""),
        "skills": skills[:15],
        "role_type": role_type(skills),
        "category": (resume.predicted_category if resume else "") or "",
        "certifications": certifications,
        "years_experience": years,
        "education": education,
        "email": "" if hidden else user.email,
        "phone": ""
        if hidden
        else ((profile.phone if profile else "") or (resume.phone if resume else "")),
        "contact_hidden": hidden,
        "resume_id": resume.id if resume else None,
        "resume_count": len(getattr(user, "resumes_newest", []) or []),
        "github": ((profile.links or {}).get("github", "") if profile else "")
        or (resume.github if resume else ""),
        "updated_at": (profile.updated_at if profile else None)
        or (resume.updated_at if resume else None),
    }


def _match(user, job) -> dict:
    profile = getattr(user, "candidate_profile", None)
    resume = (getattr(user, "resumes_newest", None) or [None])[0]
    result = score_candidate(job, resume=resume, profile=profile)
    return {
        "score": round(result["score"], 1),
        "eligible": result["eligible"],
        "matched_skills": result["matched_skills"],
        "missing_skills": result["missing_skills"],
        "reasons": result.get("reasons", []),
        "components": result.get("components", {}),
    }


def _job_for(request):
    """The job to evaluate against, only from the recruiter's own organisation."""
    value = request.query_params.get("job", "")
    if not str(value).isdigit():
        return None, None
    job = managed_jobs(request.user).filter(pk=value).first()
    if job is None:
        return None, not_found("That job")
    return job, None


TEXT_FILTERS = {
    "education": (
        "candidate_profile__education__icontains",
        "candidate_resumes__highest_education__icontains",
        "candidate_resumes__education__icontains",
        "candidate_resumes__qualification__icontains",
    ),
    "certification": (
        "candidate_profile__certifications__icontains",
        "candidate_resumes__certifications__icontains",
    ),
    "preferred_location": ("candidate_profile__preferred_locations__icontains",),
}


class CandidateDirectoryView(APIView):
    """Recruiters browse candidates registered on the platform, technical or not.

    Filters: ``search``, ``skill``, ``location``, ``availability``, ``min_experience``,
    ``education``, ``certification``, ``work_mode`` / ``employment_type`` (preferences),
    ``preferred_location`` and ``role_type`` (``technical`` or ``non_technical``). With ``job``
    (one of the organisation's posts) every candidate is scored against it and the best fit is
    listed first.
    """

    permission_classes = [permissions.IsAuthenticated, IsRecruiter]

    def get(self, request):
        params = request.query_params
        job, problem = _job_for(request)
        if problem:
            return problem
        queryset = _candidates()
        search = (params.get("search") or "").strip()
        if search:
            queryset = queryset.filter(
                Q(username__icontains=search)
                | Q(candidate_profile__full_name__icontains=search)
                | Q(candidate_profile__headline__icontains=search)
                | Q(candidate_profile__preferred_role__icontains=search)
                | Q(candidate_profile__skills__icontains=search)
                | Q(candidate_profile__certifications__icontains=search)
                | Q(candidate_resumes__skills__icontains=search)
                | Q(candidate_resumes__name__icontains=search)
                | Q(candidate_resumes__predicted_category__icontains=search)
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
        for name, lookups in TEXT_FILTERS.items():
            term = (params.get(name) or "").strip()
            if term:
                condition = Q()
                for lookup in lookups:
                    condition |= Q(**{lookup: term})
                queryset = queryset.filter(condition)
        if params.get("availability"):
            queryset = queryset.filter(candidate_profile__availability=params["availability"])
        job_status = params.get("job_status", "")
        if job_status == "available":
            # Skip people who are hired or not looking (no profile or no status counts as open).
            queryset = queryset.exclude(candidate_profile__job_status__in=UNAVAILABLE_JOB_STATUSES)
        elif job_status in CandidateProfile.JobStatus.values:
            queryset = queryset.filter(candidate_profile__job_status=job_status)
        if params.get("work_mode"):
            queryset = queryset.filter(
                Q(candidate_profile__preferred_work_mode=params["work_mode"])
                | Q(candidate_profile__preferred_work_mode="")
            )
        if params.get("employment_type"):
            queryset = queryset.filter(
                Q(candidate_profile__preferred_employment_type=params["employment_type"])
                | Q(candidate_profile__preferred_employment_type="")
            )
        queryset = queryset.distinct().order_by("-date_joined")
        users = list(queryset[:2000])
        rows = [_summary(user) for user in users]
        min_years = number(params.get("min_experience"))
        if min_years:
            rows = [row for row in rows if (row["years_experience"] or 0) >= min_years]
        if params.get("role_type") in {"technical", "non_technical"}:
            rows = [row for row in rows if row["role_type"] == params["role_type"]]
        if job is not None:
            by_id = {user.pk: user for user in users}
            for row in rows:
                row["match"] = _match(by_id[row["id"]], job)
            # Best fit first, but people who are hired or not looking go last.
            rows.sort(
                key=lambda row: (
                    row["job_status"] not in UNAVAILABLE_JOB_STATUSES,
                    row["match"]["score"],
                ),
                reverse=True,
            )
        paginator = Page()
        page = paginator.paginate_queryset(rows, request, view=self)
        response = paginator.get_paginated_response(page)
        if job is not None:
            response.data["job"] = {"id": job.id, "title": job.title, "skills": job.skills}
        return response


class CandidateDirectoryDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsRecruiter]

    def get(self, request, pk):
        user = _candidates().filter(pk=pk).first()
        if user is None:
            return not_found("That candidate")
        job, problem = _job_for(request)
        if problem:
            return problem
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
                # Only applications to this organisation's posts (all for admins).
                "applications": [
                    {
                        "id": app.id,
                        "job": app.job.title,
                        "status": app.status,
                        "status_label": app.get_status_display(),
                        "created_at": app.created_at,
                    }
                    for app in Application.objects.filter(candidate=user)
                    .filter(
                        Q(job__organization_id=org_id_of(request.user) or -1)
                        if not request.user.is_staff
                        else Q()
                    )
                    .select_related("job")[:20]
                ],
            }
        )
        if job is not None:
            data["match"] = _match(user, job)
        return Response(data)


ASSESS_PROMPT = (
    "You are an experienced recruiter. Assess how well a candidate fits a job, for technical and "
    "non-technical roles alike (for example HR, sales, marketing, finance). Use only the data "
    "given. Return JSON with: summary (two or three sentences), strengths (array of short "
    "strings), gaps (array of short strings), recommendation (one of: strong fit, possible fit, "
    "not a fit) and interview_questions (array of three short questions that probe the gaps)."
)


class CandidateAssessmentView(APIView):
    """POST ``{"job": id}``: an explainable fit assessment of one candidate for one job.

    Always includes the rule-based score breakdown. When an AI model is configured it also
    writes a short assessment from the resume and profile (marked ``source: ai``).
    """

    permission_classes = [permissions.IsAuthenticated, IsRecruiter]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "portal_write"

    def post(self, request, pk):
        user = _candidates().filter(pk=pk).first()
        if user is None:
            return not_found("That candidate")
        job_id = request.data.get("job")
        job = (
            managed_jobs(request.user).filter(pk=job_id).first() if str(job_id).isdigit() else None
        )
        if job is None:
            return error("Choose one of your organisation's jobs.")
        match = _match(user, job)
        summary = _summary(user)
        result = {
            "job": {"id": job.id, "title": job.title},
            "match": match,
            "source": "rules",
            "summary": (
                f"Matches {len(match['matched_skills'])} of "
                f"{len(match['matched_skills']) + len(match['missing_skills'])} job skills with a "
                f"score of {match['score']:.0f}/100."
                + (f" {' '.join(match['reasons'])}" if match["reasons"] else "")
            ),
            "strengths": [f"Has {skill}" for skill in match["matched_skills"][:6]],
            "gaps": [f"No evidence of {skill}" for skill in match["missing_skills"][:6]],
            "recommendation": (
                "strong fit"
                if match["score"] >= 70
                else "possible fit"
                if match["score"] >= 45
                else "not a fit"
            ),
            "interview_questions": [],
        }
        if settings.LLM_PROVIDER and settings.LLM_MODEL:
            from ai.services.llm import AIConfigurationError, AIServiceError, generate_json

            profile = getattr(user, "candidate_profile", None)
            resume = (getattr(user, "resumes_newest", None) or [None])[0]
            data = {
                "job": {
                    "title": job.title,
                    "description": job.description[:3000],
                    "skills": job.skills,
                    "qualifications": job.qualifications[:1000],
                    "minimum_years": job.experience_min,
                },
                "candidate": {
                    "headline": summary["headline"],
                    "preferred_role": summary["preferred_role"],
                    "skills": summary["skills"],
                    "certifications": summary["certifications"],
                    "years_experience": summary["years_experience"],
                    "education": summary["education"],
                    "about": (profile.about if profile else "")[:1500],
                    "resume_text": (resume.text if resume else "")[:5000],
                },
                "rule_based_score": match["score"],
            }
            try:
                ai = generate_json(ASSESS_PROMPT, data)
            except (AIConfigurationError, AIServiceError, ValueError):
                ai = None
            if isinstance(ai, dict) and isinstance(ai.get("summary"), str):
                result.update(
                    {
                        "source": "ai",
                        "summary": ai["summary"][:800],
                        "strengths": [str(x)[:200] for x in ai.get("strengths") or []][:6],
                        "gaps": [str(x)[:200] for x in ai.get("gaps") or []][:6],
                        "interview_questions": [
                            str(x)[:300] for x in ai.get("interview_questions") or []
                        ][:3],
                    }
                )
                if ai.get("recommendation") in {"strong fit", "possible fit", "not a fit"}:
                    result["recommendation"] = ai["recommendation"]
        return Response(result)


__all__ = [
    "CandidateAssessmentView",
    "CandidateDirectoryDetailView",
    "CandidateDirectoryView",
    "CandidateProfile",
    "LiveJobsView",
    "SavedLiveJobsView",
]
