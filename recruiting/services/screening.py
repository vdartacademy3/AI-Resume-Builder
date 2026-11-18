"""Rank talent-pool resumes against a job description and manage the shortlist."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone

from parsing.scoring import build_job_profile, score_resume

from ..models import CandidateResume, ScreeningResult, ScreeningRun

MAX_RESUMES_PER_RUN = 2000


def run_screening(run: ScreeningRun, resumes) -> ScreeningRun:
    job = build_job_profile(
        run.job_description,
        title=run.job_title,
        location=run.job_location,
    )
    run.job_title = run.job_title or job.title
    run.job_location = run.job_location or job.location
    run.job_skills = job.skills
    run.required_years = job.required_years

    scored = []
    for resume in resumes:
        result = score_resume(
            text=resume.text,
            skills=resume.skills,
            experience_months=resume.experience_months,
            location=resume.location,
            projects=resume.projects,
            job=job,
        )
        scored.append((resume, result))
    scored.sort(key=lambda pair: pair[1]["score"], reverse=True)

    with transaction.atomic():
        run.save()
        ScreeningResult.objects.bulk_create(
            [
                ScreeningResult(
                    run=run,
                    resume=resume,
                    score=result["score"],
                    rank=rank,
                    breakdown=result["components"],
                    matched_skills=result["matched_skills"],
                    missing_skills=result["missing_skills"],
                )
                for rank, (resume, result) in enumerate(scored, start=1)
            ]
        )
        ids = [resume.pk for resume, _ in scored]
        CandidateResume.objects.filter(pk__in=ids, status=CandidateResume.Status.NEW).update(
            status=CandidateResume.Status.SCREENED, status_updated_at=timezone.now()
        )
    return run


def _sync_resume_status(results, shortlisted: bool):
    now = timezone.now()
    ids = [result.resume_id for result in results]
    if shortlisted:
        CandidateResume.objects.filter(pk__in=ids).exclude(
            status=CandidateResume.Status.SHORTLISTED
        ).update(status=CandidateResume.Status.SHORTLISTED, status_updated_at=now)
    else:
        CandidateResume.objects.filter(
            pk__in=ids, status=CandidateResume.Status.SHORTLISTED
        ).update(status=CandidateResume.Status.SCREENED, status_updated_at=now)


def shortlist_by_range(run: ScreeningRun, min_score: float, max_score: float, top_n: int) -> int:
    """Shortlist the top ``top_n`` results whose score is within ``[min_score, max_score]``.

    This mirrors the original "update shortlist" action: the shortlist for the run is replaced.
    """
    with transaction.atomic():
        results = list(run.results.select_for_update().order_by("rank"))
        selected = [r for r in results if min_score <= r.score <= max_score][:top_n]
        selected_ids = {r.pk for r in selected}
        removed = [r for r in results if r.shortlisted and r.pk not in selected_ids]
        run.results.update(shortlisted=False)
        run.results.filter(pk__in=selected_ids).update(shortlisted=True)
        _sync_resume_status(removed, shortlisted=False)
        _sync_resume_status(selected, shortlisted=True)
    return len(selected)


def set_shortlisted(run: ScreeningRun, result_ids, shortlisted: bool) -> int:
    with transaction.atomic():
        results = list(run.results.filter(pk__in=result_ids))
        run.results.filter(pk__in=[r.pk for r in results]).update(shortlisted=shortlisted)
        _sync_resume_status(results, shortlisted=shortlisted)
    return len(results)
