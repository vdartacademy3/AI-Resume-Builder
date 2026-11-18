"""High-level resume parsing: text -> structured profile -> Resume Builder fields."""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field

from . import fields as f
from .sections import split_sections
from .skills import skills_from_resume
from .text import extract_document

_STUDYING_RE = re.compile(
    r"\b(?:pursuing|currently studying|expected\s+(?:graduation\s+)?(?:in\s+)?(?:\w+\s+)?20\d{2}"
    r"|(?:20\d{2})\s*[-–]\s*(?:present|current|ongoing))\b",
    re.IGNORECASE,
)


@dataclass
class ParsedResume:
    name: str = ""
    email: str = ""
    phone: str = ""
    location: str = ""
    links: dict = field(default_factory=dict)
    skills: list = field(default_factory=list)
    qualification: str = ""
    highest_education: str = ""
    summary: str = ""
    experience: str = ""
    education: str = ""
    projects: str = ""
    project_titles: list = field(default_factory=list)
    internships: str = ""
    certifications: str = ""
    achievements: str = ""
    experience_months: int = 0
    experience_label: str = ""
    visa_status: str = ""
    is_studying: bool = False
    text: str = ""
    warnings: list = field(default_factory=list)

    @property
    def years_of_experience(self) -> int:
        return self.experience_months // 12

    def as_dict(self, include_text: bool = False) -> dict:
        data = asdict(self)
        data["years_of_experience"] = self.years_of_experience
        if not include_text:
            data.pop("text")
        return data


def _experience_months(text: str, sections: dict) -> int:
    # The candidate's own "8+ years of experience" statement is preferred: a range ending in
    # "Present" is measured to today's date, which overstates experience on older resumes.
    intro = sections.get("summary", "") + "\n" + sections.get("header", "")
    stated = f.stated_years(intro if intro.strip() else text[:1500])
    if stated:
        return int(round(stated * 12))
    experience_text = "\n".join(
        sections.get(key, "") for key in ("experience", "internships") if sections.get(key)
    )
    if experience_text:
        return f.experience_months_from_ranges(experience_text)
    # No experience heading: use date ranges outside the education section only.
    education = sections.get("education", "")
    return f.experience_months_from_ranges(text.replace(education, "") if education else text)


def parse_text(text: str, hyperlinks=()) -> ParsedResume:
    """Extract a structured profile from plain resume text."""
    text = text or ""
    sections = split_sections(text)
    header = sections.get("header", "")
    qualification, highest_education = f.extract_qualification(text, sections.get("education", ""))
    months = _experience_months(text, sections)
    parsed = ParsedResume(
        name=f.extract_name(text, header),
        email=f.extract_email(text),
        phone=f.extract_phone(header or text) or f.extract_phone(text),
        location=f.extract_location(text, header),
        links=f.extract_links(text, hyperlinks),
        skills=skills_from_resume(text, sections.get("skills", "")),
        qualification=qualification,
        highest_education=highest_education,
        summary=sections.get("summary", ""),
        experience=sections.get("experience", ""),
        education=sections.get("education", ""),
        projects=sections.get("projects", ""),
        project_titles=f.extract_project_titles(sections.get("projects", "")),
        internships=sections.get("internships", ""),
        certifications=sections.get("certifications", ""),
        achievements=sections.get("achievements", ""),
        experience_months=months,
        experience_label=f.experience_label(months),
        visa_status=f.extract_visa_status(text),
        is_studying=bool(_STUDYING_RE.search(sections.get("education", ""))),
        text=text,
    )
    if not parsed.name:
        parsed.warnings.append("Name could not be detected.")
    if not parsed.email:
        parsed.warnings.append("No email address was found.")
    if not parsed.phone:
        parsed.warnings.append("No phone number was found.")
    if not any(sections.get(k) for k in ("experience", "education", "skills", "summary")):
        parsed.warnings.append(
            "No standard section headings were found, so section details may be incomplete."
        )
    return parsed


def parse_document(filename: str, content: bytes, allowed=None) -> ParsedResume:
    """Extract text from a PDF/DOCX/TXT file and parse it. Raises ``DocumentError``."""
    kwargs = {"allowed": allowed} if allowed else {}
    document = extract_document(filename, content, **kwargs)
    return parse_text(document.text, document.links)


def to_builder_fields(parsed: ParsedResume) -> dict:
    """Map a parsed profile onto the Resume Builder's resume fields."""
    from resumes.utils import detect_user_type

    years = min(parsed.years_of_experience, 80)
    user_type = detect_user_type(parsed.highest_education, years)
    experience = parsed.experience if user_type != "school" else ""
    links = {key: value for key, value in parsed.links.items() if value}
    return {
        "name": parsed.name[:100],
        "email": parsed.email if len(parsed.email) <= 254 else "",
        "phone": parsed.phone[:20],
        "location": parsed.location[:150],
        "links": links,
        "highest_education": parsed.highest_education,
        "is_studying": parsed.is_studying or (years == 0 and user_type != "professional"),
        "years_of_experience": years,
        "user_type": user_type,
        "skills": ", ".join(parsed.skills),
        "summary": parsed.summary,
        "experience": experience,
        "education": parsed.education,
        "projects": parsed.projects,
        "internships": parsed.internships,
        "certifications": parsed.certifications,
        "achievements": parsed.achievements,
    }
