"""Split resume text into named sections (summary, experience, education, ...)."""

from __future__ import annotations

import re

# Canonical section key -> heading phrases that introduce it. Phrases are compared after
# lower-casing and removing punctuation, so "WORK EXPERIENCE:" matches "work experience".
SECTION_ALIASES: dict[str, tuple[str, ...]] = {
    "summary": (
        "summary",
        "professional summary",
        "career summary",
        "profile",
        "professional profile",
        "profile summary",
        "career profile",
        "about me",
        "objective",
        "career objective",
        "professional objective",
        "executive summary",
        "overview",
        "summary of qualifications",
    ),
    "experience": (
        "experience",
        "work experience",
        "professional experience",
        "employment",
        "employment history",
        "work history",
        "career history",
        "professional background",
        "relevant experience",
        "experience summary",
        "professional experience summary",
        "industry experience",
    ),
    "education": (
        "education",
        "educational background",
        "educational qualifications",
        "education and training",
        "academic qualifications",
        "academic background",
        "academics",
        "qualifications",
        "academic details",
        "education details",
    ),
    "skills": (
        "skills",
        "technical skills",
        "key skills",
        "core skills",
        "core competencies",
        "competencies",
        "skill set",
        "skillset",
        "technologies",
        "technical expertise",
        "areas of expertise",
        "expertise",
        "tools and technologies",
        "technical proficiency",
        "it skills",
        "soft skills",
        "skills summary",
    ),
    "projects": (
        "projects",
        "project",
        "academic projects",
        "personal projects",
        "key projects",
        "major projects",
        "technical projects",
        "relevant projects",
        "project experience",
        "project work",
        "project details",
        "portfolio",
    ),
    "internships": ("internships", "internship", "internship experience", "industrial training"),
    "certifications": (
        "certifications",
        "certification",
        "certificates",
        "licenses and certifications",
        "licenses",
        "courses",
        "training",
        "trainings",
        "professional development",
    ),
    "achievements": (
        "achievements",
        "accomplishments",
        "awards",
        "honors",
        "honours",
        "awards and achievements",
        "honors and awards",
        "extracurricular activities",
        "activities",
    ),
    "languages": ("languages", "language proficiency"),
    "interests": ("interests", "hobbies", "hobbies and interests"),
    "publications": ("publications", "research"),
    "volunteer": ("volunteer", "volunteering", "volunteer experience"),
    "personal": ("personal details", "personal information", "personal profile", "declaration"),
    "references": ("references",),
}

_HEADING_LOOKUP = {phrase: key for key, phrases in SECTION_ALIASES.items() for phrase in phrases}
# Labels that commonly appear *inside* an experience entry ("Project: Billing portal",
# "Technologies: Java, Spring"). They only start a section when they stand alone on a line.
_NOT_INLINE_HEADINGS = {
    "project",
    "projects",
    "technologies",
    "tools and technologies",
    "expertise",
    "experience",
    "training",
    "courses",
    "activities",
    "overview",
    "profile",
    "research",
    "employment",
    "qualifications",
    "languages",
}
_BULLET_PREFIX = re.compile(r"^[\s\-\u2022\u25cf\u25aa\u2023\u2043\*•·>]+")
_TRAILING_PUNCT = re.compile(r"[\s:\-\u2013\u2014|]+$")


def _normalize_heading(line: str) -> str:
    stripped = _BULLET_PREFIX.sub("", line)
    stripped = _TRAILING_PUNCT.sub("", stripped)
    stripped = stripped.replace("&", " and ")
    stripped = re.sub(r"[^A-Za-z ]+", " ", stripped)
    return re.sub(r"\s+", " ", stripped).strip().lower()


def match_heading(line: str) -> tuple[str, str] | None:
    """Return ``(section_key, inline_content)`` when the line is a section heading.

    Handles plain headings ("EDUCATION"), headings with a colon ("Skills:") and headings that
    carry content on the same line ("Skills: Python, SQL").
    """
    raw = line.strip()
    if not raw or len(raw) > 80:
        return None
    if ":" in raw:
        head, rest = raw.split(":", 1)
        normalized_head = _normalize_heading(head)
        key = _HEADING_LOOKUP.get(normalized_head)
        if key and len(head.split()) <= 5:
            if not rest.strip() or normalized_head not in _NOT_INLINE_HEADINGS:
                return key, rest.strip()
            return None
    words = raw.split()
    if len(words) > 5:
        return None
    key = _HEADING_LOOKUP.get(_normalize_heading(raw))
    if key:
        return key, ""
    return None


def split_sections(text: str) -> dict[str, str]:
    """Group resume lines under the most recent heading.

    Lines before the first heading are stored under ``"header"`` (usually name and contact
    details). Repeated headings are appended to the same section.
    """
    sections: dict[str, list[str]] = {"header": []}
    current = "header"
    for line in (text or "").splitlines():
        heading = match_heading(line)
        if heading:
            current, inline = heading
            sections.setdefault(current, [])
            if inline:
                sections[current].append(inline)
            continue
        if line.strip():
            sections.setdefault(current, []).append(line.strip())
    return {key: "\n".join(lines).strip() for key, lines in sections.items() if lines}
