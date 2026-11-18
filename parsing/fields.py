"""Rule-based extraction of individual resume and job-description fields."""

from __future__ import annotations

import logging
import re
from datetime import date
from functools import lru_cache

logger = logging.getLogger(__name__)

EMAIL_RE = re.compile(r"(?<![\w.+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}(?![\w-])")
URL_RE = re.compile(r"(?:https?://|www\.)[^\s<>()\"'|,]+", re.IGNORECASE)
LINKEDIN_RE = re.compile(r"(?:https?://)?(?:[a-z]{2,3}\.)?linkedin\.com/in/([A-Za-z0-9_%-]+)", re.I)
GITHUB_RE = re.compile(
    r"(?:https?://)?(?:www\.)?github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))", re.I
)
PHONE_CANDIDATE_RE = re.compile(r"(?<![\w/])(\+?\(?\d[\d\s().\-]{7,18}\d)(?![\w/])")

MONTHS = {
    name: index
    for index, names in enumerate(
        (
            ("jan", "january"),
            ("feb", "february"),
            ("mar", "march"),
            ("apr", "april"),
            ("may",),
            ("jun", "june"),
            ("jul", "july"),
            ("aug", "august"),
            ("sep", "sept", "september"),
            ("oct", "october"),
            ("nov", "november"),
            ("dec", "december"),
        ),
        start=1,
    )
    for name in names
}
_MONTH_ALT = "|".join(sorted(MONTHS, key=len, reverse=True))
_PRESENT = r"present|current|till\s+date|to\s+date|now|ongoing|today"


def _date_pattern(prefix: str) -> str:
    return (
        rf"(?:(?P<{prefix}m>{_MONTH_ALT})\.?,?\s*'?(?P<{prefix}y>\d{{4}}|\d{{2}})(?!\d)"
        rf"|(?P<{prefix}nm>\d{{1,2}})[/\-.](?P<{prefix}ny>\d{{4}})"
        rf"|(?P<{prefix}yy>(?:19|20)\d{{2}}))"
    )


DATE_RANGE_RE = re.compile(
    rf"(?<![\w/]){_date_pattern('s')}\s*(?:-|–|—|to|till|until|through)\s*"
    rf"(?:(?P<present>{_PRESENT})|{_date_pattern('e')})(?![\w/])",
    re.IGNORECASE,
)
YEARS_STATEMENT_RE = re.compile(
    r"(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)(?:\s+of)?(?:\s+\w+){0,3}?\s+(?:experience|exp)\b",
    re.IGNORECASE,
)
YEARS_LOOSE_RE = re.compile(r"(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b", re.IGNORECASE)

# Ordered from highest to lowest. Abbreviations are case-sensitive so that the English words
# "me", "be" and "ma" are not mistaken for degrees.
QUALIFICATIONS: list[tuple[str, str, re.Pattern]] = [
    (label, level, re.compile(pattern, flags))
    for label, level, pattern, flags in [
        ("PhD", "PhD", r"\b(?:Doctor of Philosophy|Doctorate)\b", re.I),
        ("PhD", "PhD", r"\b(?:Ph\.?\s?D\.?|PHD)(?![a-z])", 0),
        (
            "MBA",
            "Master's Degree",
            r"\b(?:Master of Business Administration|M\.?B\.?A\.?|PGDM)\b",
            0,
        ),
        ("MBA", "Master's Degree", r"\bMaster of Business Administration\b", re.I),
        (
            "MTech",
            "Master's Degree",
            r"\b(?:Master of Technology|M\.\s?Tech|MTech|M\.?TECH)\b",
            re.I,
        ),
        ("ME", "Master's Degree", r"\bMaster of Engineering\b", re.I),
        ("ME", "Master's Degree", r"(?<![\w.])M\.E\.?(?![\w.])", 0),
        ("MCA", "Master's Degree", r"\b(?:Master of Computer Applications?|M\.?C\.?A\.?)\b", 0),
        ("MCA", "Master's Degree", r"\bMaster of Computer Applications?\b", re.I),
        ("MSc", "Master's Degree", r"\b(?:Master of Science|M\.?\s?Sc\.?|MSc)\b", re.I),
        ("MS", "Master's Degree", r"(?<![\w.])M\.?S\.?(?= in |\s*\(|,| -)", 0),
        ("MCom", "Master's Degree", r"\b(?:Master of Commerce|M\.?\s?Com)\b", re.I),
        ("MA", "Master's Degree", r"\bMaster of Arts\b", re.I),
        ("MA", "Master's Degree", r"(?<![\w.])M\.A\.?(?![\w.])", 0),
        ("Master's", "Master's Degree", r"\b(?:Master'?s|Masters|Post[\s-]?Graduat\w*|PG)\b", 0),
        ("Master's", "Master's Degree", r"\b(?:master'?s degree|postgraduate)\b", re.I),
        (
            "BTech",
            "Bachelor's Degree",
            r"\b(?:Bachelor of Technology|B\.\s?Tech|BTech|B\.?TECH)\b",
            re.I,
        ),
        ("BE", "Bachelor's Degree", r"\bBachelor of Engineering\b", re.I),
        (
            "BE",
            "Bachelor's Degree",
            r"(?<![\w.])B\.?E\.?(?=[\s,(]|$)(?![\s]+(?:a|an|the|able)\b)",
            0,
        ),
        ("BCA", "Bachelor's Degree", r"\b(?:Bachelor of Computer Applications?|B\.?C\.?A\.?)\b", 0),
        ("BCA", "Bachelor's Degree", r"\bBachelor of Computer Applications?\b", re.I),
        ("BSc", "Bachelor's Degree", r"\b(?:Bachelor of Science|B\.?\s?Sc\.?|BSc)\b", re.I),
        ("BS", "Bachelor's Degree", r"(?<![\w.])B\.?S\.?(?= in |\s*\(|,| -)", 0),
        ("BCom", "Bachelor's Degree", r"\b(?:Bachelor of Commerce|B\.?\s?Com)\b", re.I),
        (
            "BBA",
            "Bachelor's Degree",
            r"\b(?:Bachelor of Business Administration|B\.?B\.?A\.?)\b",
            0,
        ),
        ("BA", "Bachelor's Degree", r"\bBachelor of Arts\b", re.I),
        ("BA", "Bachelor's Degree", r"(?<![\w.])B\.A\.?(?![\w.])", 0),
        # Bare "BA" usually means "Business Analyst"; only "BA in <field>" is a degree.
        ("BA", "Bachelor's Degree", r"(?<![\w.])BA(?= in [A-Z])", 0),
        (
            "Bachelor's",
            "Bachelor's Degree",
            r"\b(?:bachelor'?s|bachelors|undergraduate|graduate degree)\b",
            re.I,
        ),
        ("Diploma", "Diploma", r"\b(?:Diploma|Associate(?:'s)? Degree|Polytechnic)\b", re.I),
        (
            "12th",
            "12th",
            r"\b(?:12th|XII|HSC|Higher Secondary|Senior Secondary|Intermediate|High School Diploma)\b",
            re.I,
        ),
        ("10th", "10th", r"\b(?:10th|SSLC|SSC|Matriculation|Secondary School)\b", re.I),
    ]
]

CITIES = [
    # India: major cities and states
    "Bengaluru",
    "Bangalore",
    "Chennai",
    "Hyderabad",
    "Mumbai",
    "Pune",
    "Delhi",
    "New Delhi",
    "Noida",
    "Gurgaon",
    "Gurugram",
    "Kolkata",
    "Ahmedabad",
    "Coimbatore",
    "Madurai",
    "Trichy",
    "Tiruchirappalli",
    "Salem",
    "Kochi",
    "Cochin",
    "Thiruvananthapuram",
    "Trivandrum",
    "Mysore",
    "Mysuru",
    "Mangalore",
    "Visakhapatnam",
    "Vijayawada",
    "Guntur",
    "Nellore",
    "Tirupati",
    "Warangal",
    "Jaipur",
    "Lucknow",
    "Kanpur",
    "Indore",
    "Bhopal",
    "Nagpur",
    "Nashik",
    "Surat",
    "Vadodara",
    "Chandigarh",
    "Mohali",
    "Bhubaneswar",
    "Patna",
    "Ranchi",
    "Guwahati",
    "Dehradun",
    "Goa",
    "Puducherry",
    "Pondicherry",
    "Vellore",
    "Erode",
    "Tirunelveli",
    "Andhra Pradesh",
    "Arunachal Pradesh",
    "Assam",
    "Bihar",
    "Chhattisgarh",
    "Gujarat",
    "Haryana",
    "Himachal Pradesh",
    "Jharkhand",
    "Karnataka",
    "Kerala",
    "Madhya Pradesh",
    "Maharashtra",
    "Manipur",
    "Meghalaya",
    "Mizoram",
    "Nagaland",
    "Odisha",
    "Punjab",
    "Rajasthan",
    "Sikkim",
    "Tamil Nadu",
    "Tamilnadu",
    "Telangana",
    "Tripura",
    "Uttar Pradesh",
    "Uttarakhand",
    "West Bengal",
    # United States
    "New York",
    "Los Angeles",
    "Chicago",
    "Houston",
    "Phoenix",
    "Philadelphia",
    "San Antonio",
    "San Diego",
    "Dallas",
    "San Jose",
    "Austin",
    "Jacksonville",
    "Fort Worth",
    "Columbus",
    "Charlotte",
    "San Francisco",
    "Indianapolis",
    "Seattle",
    "Denver",
    "Washington",
    "Boston",
    "Detroit",
    "Nashville",
    "Portland",
    "Memphis",
    "Atlanta",
    "Miami",
    "Tampa",
    "Orlando",
    "Minneapolis",
    "St. Louis",
    "Pittsburgh",
    "Cincinnati",
    "Cleveland",
    "Kansas City",
    "Raleigh",
    "Richmond",
    "Baltimore",
    "Salt Lake City",
    "Las Vegas",
    "Sacramento",
    "Plano",
    "Irving",
    "Jersey City",
    "Newark",
    "Princeton",
    "Hartford",
    "Bellevue",
    "Redmond",
    "Sunnyvale",
    "Santa Clara",
    "Mountain View",
    "Palo Alto",
    "Edison",
    "Herndon",
    "Reston",
    "Alpharetta",
    "Columbus",
    "Milwaukee",
    "Louisville",
    "Omaha",
    # Elsewhere
    "London",
    "Manchester",
    "Toronto",
    "Vancouver",
    "Montreal",
    "Singapore",
    "Dubai",
    "Abu Dhabi",
    "Sydney",
    "Melbourne",
    "Kuala Lumpur",
    "Tokyo",
    "Berlin",
    "Amsterdam",
    "Dublin",
    "Paris",
    "San Jose, Costa Rica",
    "Mexico City",
]
US_STATE_CODES = (
    "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ "
    "NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC"
).split()
CITY_STATE_RE = re.compile(
    r"\b([A-Z][a-zA-Z.]+(?:[ ][A-Z][a-zA-Z.]+){0,2}),[ ]*("
    + "|".join(US_STATE_CODES)
    + r")\b(?![ ]?[A-Za-z])"
)
LOCATION_LABEL_RE = re.compile(
    r"^\s*(?:location|address|current location|city|based in|residence)\s*[:\-]\s*(.{2,80})$",
    re.IGNORECASE | re.MULTILINE,
)

VISA_TERMS = [
    ("US Citizen", r"\b(?:US|U\.S\.|USA) Citizen\b", re.I),
    ("Green Card", r"\bGreen Card\b|\bGC Holder\b", re.I),
    ("H-1B", r"\bH-?1B\b", re.I),
    ("H-4 EAD", r"\bH-?4\s*EAD\b", re.I),
    ("L-1", r"\bL-?1[AB]?\s*Visa\b|\bL1[AB]\b", re.I),
    ("O-1", r"\bO-?1\s*Visa\b", re.I),
    ("TN Visa", r"\bTN Visa\b", re.I),
    ("EAD", r"\bEAD\b", 0),
    ("OPT", r"\b(?:STEM\s)?OPT\b", 0),
    ("CPT", r"\bCPT\b", 0),
    ("Work Permit", r"\bWork Permit\b", re.I),
    ("Employment Pass", r"\bEmployment Pass\b", re.I),
    ("Permanent Resident", r"\bPermanent Resid\w+\b", re.I),
    ("Tier 2 Visa", r"\bTier\s?2\b", re.I),
]

NON_NAME_WORDS = {
    "resume",
    "cv",
    "curriculum",
    "vitae",
    "profile",
    "summary",
    "objective",
    "experience",
    "education",
    "skills",
    "contact",
    "address",
    "phone",
    "email",
    "mobile",
    "linkedin",
    "github",
    "portfolio",
    "career",
    "developer",
    "engineer",
    "analyst",
    "manager",
    "director",
    "specialist",
    "consultant",
    "architect",
    "designer",
    "administrator",
    "technician",
    "lead",
    "officer",
    "intern",
    "computer",
    "science",
    "technology",
    "bachelor",
    "master",
    "arts",
    "application",
    "university",
    "institute",
    "software",
    "system",
    "systems",
    "solution",
    "senior",
    "junior",
    "associate",
    "project",
    "business",
    "scrum",
    "data",
    "java",
    "python",
    "professional",
    "technical",
    "full",
    "stack",
    "page",
    "personal",
    "details",
    "india",
    "street",
    "road",
    "nagar",
    "college",
    "school",
    "company",
    "limited",
    "ltd",
    "pvt",
    "inc",
    "llc",
    "corporation",
    "services",
    "team",
    "member",
    "client",
    "sr",
    "jr",
    "qa",
    "test",
    "owner",
    "product",
    "program",
    "programmer",
    "coordinator",
    "executive",
    "assistant",
    "accountant",
    "teacher",
    "trainer",
    "hr",
    "sap",
    "oracle",
    "salesforce",
    "cloud",
    "devops",
    "certified",
    "pmp",
    "csm",
    "summary",
    "qualification",
    "highlights",
    "objective",
    "years",
}


@lru_cache(maxsize=1)
def _spacy_nlp():
    """Load spaCy's small English model if it is installed; otherwise return ``None``."""
    try:
        import spacy

        return spacy.load("en_core_web_sm", disable=["lemmatizer", "parser"])
    except (ImportError, OSError) as error:  # pragma: no cover - depends on local install
        logger.info("spaCy NER unavailable (%s); using heuristic name detection.", error)
        return None


def nlp_status() -> dict:
    return {"spacy_ner": _spacy_nlp() is not None}


def _human_name(text: str):
    try:
        from nameparser import HumanName
    except ImportError:  # pragma: no cover - nameparser is a required dependency
        return None
    return HumanName(text)


def _title_case(name: str) -> str:
    if name.isupper() or name.islower():
        return " ".join(
            part.capitalize() if len(part) > 2 else part.title() for part in name.split()
        )
    return name


_TECH_NAME_WORDS = {
    "framework",
    "architecture",
    "model",
    "requirements",
    "specification",
    "recovery",
    "environment",
    "services",
    "service",
    "web",
    "from",
    "with",
    "and",
    "the",
    "for",
    "of",
    "tools",
    "tool",
    "server",
    "database",
    "testing",
    "analysis",
    "management",
    "solutions",
    "development",
    "application",
    "applications",
    "enterprise",
    "network",
    "security",
    "objective",
    "summary",
    "employer",
    "details",
    "contact",
    "info",
    "information",
}


def is_valid_name(candidate: str, allow_single: bool = False) -> bool:
    candidate = " ".join(candidate.strip().split())
    words = [w for w in candidate.replace(".", ". ").split() if w]
    minimum = 1 if allow_single else 2
    if not minimum <= len(words) <= 4 or len(candidate) > 60:
        return False
    if not re.fullmatch(r"[A-Za-z][A-Za-z\s.'\-]+", candidate):
        return False
    lowered = {w.strip(".").lower() for w in words}
    if lowered & (NON_NAME_WORDS | _TECH_NAME_WORDS):
        return False
    if not any(len(w.strip(".")) >= 3 for w in words):
        return False
    from .skills import find_skills

    if find_skills(candidate, include_list_only=False):
        return False
    if len(words) == 1:
        return len(words[0]) >= 3
    parsed = _human_name(candidate)
    if parsed is not None and not (parsed.first and parsed.last):
        return False
    return True


def extract_name(text: str, header: str = "") -> str:
    lines = [line.strip() for line in (header or text).splitlines() if line.strip()][:8]
    nlp = _spacy_nlp()
    fallback = ""
    for index, line in enumerate(lines):
        # "Jane Doe | Data Analyst", "JANE DOE - Resume", "TEJASWI S<tab>Employer Details"
        for part in re.split(r"\s*(?:\||•|·|,|\s-\s|\s–\s|\t|\s{3,})\s*", line):
            part = re.sub(r"^(?:name\s*[:\-]\s*)", "", part.strip(), flags=re.I)
            part = re.sub(r"\s*\((?:resume|cv)\)\s*$", "", part, flags=re.I)
            if not part or EMAIL_RE.search(part) or re.search(r"\d", part):
                continue
            if is_valid_name(part):
                if nlp is None or any(e.label_ == "PERSON" for e in nlp(part).ents):
                    return _title_case(part)
                fallback = fallback or part
            elif index == 0 and not fallback and is_valid_name(part, allow_single=True):
                # A single capitalised word alone on the first line ("Harika") is a name.
                fallback = part
            break  # only the first segment of a line can hold the name
    if fallback:
        return _title_case(fallback)
    email = extract_email(text)
    if email:
        local = re.sub(r"[._\d]+", " ", email.split("@")[0]).strip()
        if is_valid_name(local):
            return _title_case(local)
    return ""


def extract_email(text: str) -> str:
    match = EMAIL_RE.search(text or "")
    return match.group(0).strip(".").lower() if match else ""


def extract_phone(text: str) -> str:
    for match in PHONE_CANDIDATE_RE.finditer(text or ""):
        candidate = match.group(1).strip()
        digits = re.sub(r"\D", "", candidate)
        if not 10 <= len(digits) <= 13:
            continue
        # Reject year ranges ("2019 - 2023 2024") and long digit IDs written without separators
        # that are not phone-like.
        if re.fullmatch(r"(?:19|20)\d{2}\D+(?:19|20)\d{2}.*", candidate):
            continue
        if re.search(r"\d{4}\s*[-–]\s*\d{4}$", candidate) and len(digits) == 8:
            continue
        cleaned = re.sub(r"\s+", " ", candidate)
        return cleaned[:20]
    return ""


def _normalize_url(url: str) -> str:
    url = url.strip().rstrip(".,;)")
    if url.lower().startswith("mailto:"):
        return ""
    if not re.match(r"https?://", url, re.I):
        url = "https://" + url
    return url


def extract_links(text: str, hyperlinks=()) -> dict[str, str]:
    linkedin = github = portfolio = ""
    candidates = [*hyperlinks, *URL_RE.findall(text or "")]
    for match in LINKEDIN_RE.finditer(text or ""):
        candidates.append(match.group(0))
    for match in GITHUB_RE.finditer(text or ""):
        candidates.append(match.group(0))
    for raw in candidates:
        url = _normalize_url(raw)
        if not url:
            continue
        lowered = url.lower()
        if not linkedin and (m := LINKEDIN_RE.search(url)):
            linkedin = f"https://www.linkedin.com/in/{m.group(1)}"
        elif not github and "github.com/" in lowered and (m := GITHUB_RE.search(url)):
            github = f"https://github.com/{m.group(1)}"
        elif (
            not portfolio
            and "linkedin.com" not in lowered
            and "github.com" not in lowered
            and "@" not in lowered
        ):
            portfolio = url[:200]
    return {"linkedin": linkedin[:200], "github": github[:200], "portfolio": portfolio}


@lru_cache(maxsize=1)
def _city_pattern():
    names = sorted(set(CITIES), key=len, reverse=True)
    return re.compile(r"\b(" + "|".join(re.escape(name) for name in names) + r")\b", re.I)


def _canonical_city(found: str) -> str:
    for city in CITIES:
        if city.lower() == found.lower():
            return city
    return found


def _plausible_city(value: str) -> bool:
    from .skills import find_skills

    return not find_skills(value, include_list_only=True) and value.lower() not in NON_NAME_WORDS


def extract_location(text: str, header: str = "") -> str:
    text = text or ""
    if match := LOCATION_LABEL_RE.search(text):
        value = re.split(r"\s{2,}|\||•", match.group(1))[0].strip(" ,.")
        if value and not EMAIL_RE.search(value):
            return value[:150]
    top = header or "\n".join(text.splitlines()[:15])
    # "City, ST" is only trusted near the top: deeper in the resume it is usually a past
    # employer's office, and "MySQL, MS Visio" would otherwise look like Mississippi.
    for match in CITY_STATE_RE.finditer(top):
        if _plausible_city(match.group(1)):
            return f"{match.group(1)}, {match.group(2)}"[:150]
    for region in (top, text):
        if match := _city_pattern().search(region):
            return _canonical_city(match.group(1))
    return ""


def extract_qualification(text: str, education_section: str = "") -> tuple[str, str]:
    """Return ``(short_label, builder_level)`` for the highest qualification found."""
    for region in (education_section, text):
        if not region:
            continue
        for label, level, pattern in QUALIFICATIONS:
            if pattern.search(region):
                return label, level
    return "", ""


def extract_visa_status(text: str) -> str:
    found = [label for label, pattern, flags in VISA_TERMS if re.search(pattern, text or "", flags)]
    return ", ".join(dict.fromkeys(found))


def _to_year(value: str) -> int:
    year = int(value)
    if year < 100:
        year += 2000 if year <= (date.today().year % 100) + 1 else 1900
    return year


def _range_bounds(match: re.Match, today: date) -> tuple[int, int] | None:
    def point(prefix: str):
        month_name = match.group(f"{prefix}m")
        if month_name:
            return _to_year(match.group(f"{prefix}y")), MONTHS[month_name.lower().rstrip(".")]
        if match.group(f"{prefix}nm"):
            month = int(match.group(f"{prefix}nm"))
            if not 1 <= month <= 12:
                return None
            return int(match.group(f"{prefix}ny")), month
        if match.group(f"{prefix}yy"):
            return int(match.group(f"{prefix}yy")), 1 if prefix == "s" else 12
        return None

    start = point("s")
    end = (today.year, today.month) if match.group("present") else point("e")
    if not start or not end:
        return None
    start_index = start[0] * 12 + start[1] - 1
    end_index = end[0] * 12 + end[1] - 1
    if not 1950 <= start[0] <= today.year or end_index < start_index:
        return None
    end_index = min(end_index, today.year * 12 + today.month - 1)
    return start_index, end_index


def experience_months_from_ranges(text: str, today: date | None = None) -> int:
    """Total months covered by date ranges, merging overlaps so concurrent roles count once."""
    today = today or date.today()
    intervals = sorted(
        bounds
        for match in DATE_RANGE_RE.finditer(text or "")
        if (bounds := _range_bounds(match, today))
    )
    total = 0
    current_start = current_end = None
    for start, end in intervals:
        if current_end is None or start > current_end + 1:
            if current_end is not None:
                total += current_end - current_start + 1
            current_start, current_end = start, end
        else:
            current_end = max(current_end, end)
    if current_end is not None:
        total += current_end - current_start + 1
    return total


def stated_years(text: str) -> float:
    """Largest "N+ years of experience" statement in the text (0 when absent)."""
    values = [float(v) for v in YEARS_STATEMENT_RE.findall(text or "")]
    values = [v for v in values if 0 < v <= 50]
    return max(values) if values else 0.0


def required_years(job_description: str) -> float:
    """Years of experience a job description asks for (the largest "N+ years" mention)."""
    values = [float(v) for v in YEARS_LOOSE_RE.findall(job_description or "")]
    values = [v for v in values if 0 < v <= 40]
    return max(values) if values else 0.0


def experience_label(months: int) -> str:
    if months <= 0:
        return ""
    years, remainder = divmod(months, 12)
    parts = []
    if years:
        parts.append(f"{years} year{'s' if years != 1 else ''}")
    if remainder:
        parts.append(f"{remainder} month{'s' if remainder != 1 else ''}")
    return " ".join(parts)


_PROJECT_PREFIX = re.compile(r"^\s*(?:project(?:\s*(?:name|title))?|title)\s*[:\-#]\s*", re.I)
_BULLET = re.compile(r"^\s*(?:[\-•●▪*‣>]|\d+[.)])\s*")
_PROJECT_STOP = re.compile(
    r"\b(?:responsib|description|environment|technolog|role|team size|duration|client|tools)\b",
    re.I,
)


def extract_project_titles(projects_section: str, limit: int = 8) -> list[str]:
    titles = []
    for raw in (projects_section or "").splitlines():
        line = raw.strip()
        if not line:
            continue
        if _PROJECT_PREFIX.match(line):
            title = _PROJECT_PREFIX.sub("", line).split("|")[0].strip(" :-")
        else:
            stripped = _BULLET.sub("", line)
            words = stripped.split()
            if not (2 <= len(words) <= 9) or stripped.endswith("."):
                continue
            if _PROJECT_STOP.search(stripped.split(":")[0]):
                continue
            if not (stripped[0].isupper() and sum(w[0].isupper() for w in words) >= len(words) / 2):
                continue
            title = re.split(r"\s+[|–—]\s+|\s+-\s+|:\s", stripped)[0].strip()
        if 3 <= len(title) <= 100 and title.lower() not in {t.lower() for t in titles}:
            titles.append(title)
        if len(titles) >= limit:
            break
    return titles


def extract_job_title(job_description: str) -> str:
    text = job_description or ""
    match = re.search(
        r"^\s*(?:job\s*title|position|role|title|designation)\s*[:\-]\s*(.{3,120})$",
        text,
        re.I | re.M,
    )
    if match:
        return match.group(1).strip(" .")
    for line in text.splitlines():
        line = line.strip(" :-\t")
        if not line:
            continue
        words = line.split()
        if len(words) <= 8 and not line.endswith(".") and not re.search(r"\d{3,}", line):
            return line[:120]
        break
    return ""


def extract_job_location(job_description: str) -> str:
    text = job_description or ""
    match = re.search(
        r"\b(?:location|based in|work(?:ing)? (?:from|in|at)|job location)\s*[:\-]?\s*"
        r"([A-Z][A-Za-z .]+?)(?:[,.;\n(]|$)",
        text,
    )
    if match:
        value = match.group(1).strip()
        if value.lower() in {"remote", "remotely", "home"}:
            return "Remote"
        if len(value.split()) <= 4:
            return value
    if re.search(r"\b(?:fully remote|remote[- ]first|work from home|100% remote)\b", text, re.I):
        return "Remote"
    if city := _city_pattern().search(text):
        return _canonical_city(city.group(1))
    return ""
