"""Score a candidate against a job post with the shared, explainable scorer."""

from __future__ import annotations

from parsing.scoring import build_job_profile, score_resume
from parsing.skills import normalize_skill_list

from .platform import get_setting


def job_profile(job):
    return build_job_profile(
        job.description,
        title=job.title,
        location=job.location,
        skills=job.skills or [],
    )


def candidate_material(resume=None, profile=None) -> dict:
    """Combine the uploaded resume and the profile into what the scorer needs."""
    text_parts: list[str] = []
    skills: list[str] = []
    months = 0
    location = ""
    projects = ""
    if resume is not None:
        text_parts.append(resume.text or "")
        skills.extend(resume.skills or [])
        months = resume.experience_months or 0
        location = resume.location or ""
        projects = resume.projects or ""
    if profile is not None:
        text_parts.extend([profile.headline, profile.about])
        skills.extend(profile.skills or [])
        months = max(months, round((profile.years_experience or 0) * 12))
        location = location or profile.location
        for item in profile.experience or []:
            if isinstance(item, dict):
                text_parts.append(" ".join(str(v) for v in item.values()))
    return {
        "text": "\n".join(part for part in text_parts if part),
        "skills": normalize_skill_list(skills),
        "experience_months": months,
        "location": location,
        "projects": projects,
    }


def score_candidate(job, resume=None, profile=None) -> dict:
    """Return score, explanation and whether the candidate meets the job's minimums."""
    material = candidate_material(resume, profile)
    if not material["text"] and not material["skills"]:
        return {
            "score": 0.0,
            "components": {},
            "matched_skills": [],
            "missing_skills": list(job.skills or []),
            "eligible": False,
            "reasons": ["No resume or profile details to compare yet."],
        }
    result = score_resume(job=job_profile(job), **material)
    years = material["experience_months"] / 12
    threshold = get_setting("eligibility_threshold")
    reasons = []
    if years + 1e-9 < (job.experience_min or 0):
        reasons.append(f"Needs {job.experience_min:g}+ years of experience (has {years:.1f}).")
    if result["score"] < threshold:
        reasons.append(f"Match score {result['score']:.0f} is below {threshold}.")
    result["eligible"] = not reasons
    result["reasons"] = reasons
    result["years"] = round(years, 1)
    return result
