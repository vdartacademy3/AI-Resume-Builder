"""Explainable resume-to-job matching.

The score combines the two approaches the original parser used: a TF-IDF cosine similarity of
the full texts, and a weighted rubric of skills, experience, projects and location. Components
that do not apply (for example, a job description that states no location) are left out and
the remaining weights are re-normalized, so a resume is never penalized for missing data that
the job never asked for.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from . import fields as f
from .skills import find_skills, normalize_skill_list

WEIGHTS = {
    "skills": 0.35,
    "text_similarity": 0.25,
    "experience": 0.20,
    "projects": 0.10,
    "location": 0.10,
}
COMPONENT_LABELS = {
    "skills": "Skills match",
    "text_similarity": "Overall text similarity",
    "experience": "Experience",
    "projects": "Project relevance",
    "location": "Location",
}


@dataclass
class JobProfile:
    description: str
    title: str = ""
    location: str = ""
    skills: list = field(default_factory=list)
    required_years: float = 0.0


def build_job_profile(description: str, title="", location="", skills=None) -> JobProfile:
    description = (description or "").strip()
    job_skills = normalize_skill_list(skills or []) if skills else []
    for skill in find_skills(f"{title}\n{description}", include_list_only=False):
        if skill.lower() not in {s.lower() for s in job_skills}:
            job_skills.append(skill)
    return JobProfile(
        description=description,
        title=(title or f.extract_job_title(description)).strip()[:200],
        location=(location or f.extract_job_location(description)).strip()[:150],
        skills=job_skills,
        required_years=f.required_years(description),
    )


def text_similarity(first: str, second: str) -> float:
    """TF-IDF cosine similarity in percent (0-100)."""
    if not (first or "").strip() or not (second or "").strip():
        return 0.0
    try:
        vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), sublinear_tf=True)
        vectors = vectorizer.fit_transform([first, second])
    except ValueError:  # only stop words
        return 0.0
    return round(float(cosine_similarity(vectors[0], vectors[1])[0][0]) * 100, 1)


def _location_matches(candidate: str, job: str) -> bool:
    candidate, job = candidate.lower().strip(), job.lower().strip()
    if not candidate or not job:
        return False
    aliases = [
        {"bangalore", "bengaluru", "banglore"},
        {"gurgaon", "gurugram"},
        {"trivandrum", "thiruvananthapuram"},
    ]
    job_city = job.split(",")[0].strip()
    if job_city in candidate or candidate.split(",")[0].strip() in job:
        return True
    return any(job_city in group and any(a in candidate for a in group) for group in aliases)


def score_resume(
    *,
    text: str,
    skills: list,
    experience_months: int,
    location: str,
    projects: str,
    job: JobProfile,
) -> dict:
    """Score one resume against a job profile and explain the result."""
    components: dict[str, dict] = {}
    resume_skill_keys = {s.lower(): s for s in skills or []}
    matched = [s for s in job.skills if s.lower() in resume_skill_keys]
    missing = [s for s in job.skills if s.lower() not in resume_skill_keys]

    if job.skills:
        components["skills"] = {"score": 100 * len(matched) / len(job.skills)}
    components["text_similarity"] = {"score": text_similarity(text, job.description)}
    if job.required_years > 0:
        ratio = (experience_months / 12) / job.required_years
        components["experience"] = {"score": min(ratio, 1.0) * 100}
    if (projects or "").strip():
        components["projects"] = {"score": text_similarity(projects, job.description)}
    if job.location and job.location.lower() != "remote":
        components["location"] = {
            "score": 100.0 if _location_matches(location, job.location) else 0.0
        }

    total_weight = sum(WEIGHTS[name] for name in components)
    total = 0.0
    for name, component in components.items():
        weight = WEIGHTS[name] / total_weight
        component["score"] = round(component["score"], 1)
        component["weight"] = round(weight, 3)
        component["label"] = COMPONENT_LABELS[name]
        total += component["score"] * weight
    return {
        "score": round(total, 1),
        "components": components,
        "matched_skills": matched,
        "missing_skills": missing,
    }
