"""Aggregations for the recruiter analytics dashboard."""

from __future__ import annotations

from collections import Counter
from datetime import timedelta

from django.db.models import Avg, Count
from django.utils import timezone

from ..models import CandidateResume, ScreeningResult, ScreeningRun

SCORE_BUCKETS = [
    (0, 10),
    (11, 20),
    (21, 30),
    (31, 40),
    (41, 50),
    (51, 60),
    (61, 70),
    (71, 80),
    (81, 90),
    (91, 100),
]
EXPERIENCE_BUCKETS = [
    ("0-1", 0, 12),
    ("1-3", 12, 36),
    ("3-5", 36, 60),
    ("5-8", 60, 96),
    ("8-12", 96, 144),
    ("12+", 144, 10**6),
]


def bucket_label(score: float) -> str:
    value = int(round(score))
    for low, high in SCORE_BUCKETS:
        if low <= value <= high:
            return f"{low}-{high}"
    return "0-10"


def compute(filters: dict) -> dict:
    resumes = CandidateResume.objects.all()
    if filters.get("date"):
        resumes = resumes.filter(created_at__date=filters["date"])
    if filters.get("qualification"):
        resumes = resumes.filter(qualification=filters["qualification"])
    if filters.get("source"):
        resumes = resumes.filter(source=filters["source"])

    run = None
    if filters.get("run"):
        run = ScreeningRun.objects.filter(pk=filters["run"]).first()
    else:
        run = ScreeningRun.objects.order_by("-created_at").first()

    rows = list(
        resumes.values(
            "id", "qualification", "skills", "experience_months", "location", "status", "created_at"
        )
    )
    skill = (filters.get("skill") or "").lower()
    if skill:
        rows = [r for r in rows if skill in {s.lower() for s in r["skills"] or []}]

    scores = {}
    if run is not None:
        scores = dict(ScreeningResult.objects.filter(run=run).values_list("resume_id", "score"))
    bucket = filters.get("score_bucket")
    if bucket:
        rows = [r for r in rows if r["id"] in scores and bucket_label(scores[r["id"]]) == bucket]

    qualification_counts = Counter(r["qualification"] or "Not detected" for r in rows)
    skill_counts = Counter(s for r in rows for s in (r["skills"] or []))
    location_counts = Counter(r["location"].split(",")[0].strip() for r in rows if r["location"])
    status_counts = Counter(r["status"] for r in rows)
    experience_counts = Counter()
    for r in rows:
        for label, low, high in EXPERIENCE_BUCKETS:
            if low <= r["experience_months"] < high:
                experience_counts[label] += 1
                break
    row_ids = {r["id"] for r in rows}
    run_scores = [score for rid, score in scores.items() if rid in row_ids]
    score_counts = Counter(bucket_label(score) for score in run_scores)

    since = timezone.now() - timedelta(days=29)
    daily = Counter(
        timezone.localtime(r["created_at"]).date().isoformat()
        for r in rows
        if r["created_at"] >= since
    )
    days = [(since + timedelta(days=offset)).date().isoformat() for offset in range(30)]

    status_labels = dict(CandidateResume.Status.choices)
    all_resumes = CandidateResume.objects.all()
    return {
        "kpis": {
            "total_resumes": all_resumes.count(),
            "filtered_resumes": len(rows),
            "shortlisted": all_resumes.filter(status=CandidateResume.Status.SHORTLISTED).count(),
            "screening_runs": ScreeningRun.objects.count(),
            "mean_score": round(sum(run_scores) / len(run_scores), 1) if run_scores else None,
            "new_last_7_days": all_resumes.filter(
                created_at__gte=timezone.now() - timedelta(days=7)
            ).count(),
        },
        "run": (
            {"id": run.pk, "job_title": run.job_title, "created_at": run.created_at}
            if run
            else None
        ),
        "qualifications": [
            {"label": label, "count": count} for label, count in qualification_counts.most_common()
        ],
        "skills": [
            {"label": label, "count": count} for label, count in skill_counts.most_common(12)
        ],
        "locations": [
            {"label": label, "count": count} for label, count in location_counts.most_common(6)
        ],
        "experience": [
            {"label": label, "count": experience_counts.get(label, 0)}
            for label, _, _ in EXPERIENCE_BUCKETS
        ],
        "scores": [
            {"label": f"{low}-{high}", "count": score_counts.get(f"{low}-{high}", 0)}
            for low, high in SCORE_BUCKETS
        ],
        "statuses": [
            {"label": status_labels[key], "key": key, "count": status_counts.get(key, 0)}
            for key in CandidateResume.Status.values
        ],
        "uploads": [{"label": day, "count": daily.get(day, 0)} for day in days],
        "filters": {
            "qualifications": sorted(
                q
                for q in CandidateResume.objects.order_by()
                .values_list("qualification", flat=True)
                .distinct()
                if q
            ),
            "sources": sorted(
                s
                for s in CandidateResume.objects.order_by()
                .values_list("source", flat=True)
                .distinct()
                if s
            ),
            "skills": [
                label
                for label, _ in Counter(
                    s
                    for skills in CandidateResume.objects.values_list("skills", flat=True)
                    for s in skills or []
                ).most_common(40)
            ],
            "score_buckets": [f"{low}-{high}" for low, high in SCORE_BUCKETS],
            "runs": list(
                ScreeningRun.objects.annotate(
                    result_count=Count("results"), mean=Avg("results__score")
                )
                .order_by("-created_at")
                .values("id", "job_title", "created_at")[:20]
            ),
        },
    }
