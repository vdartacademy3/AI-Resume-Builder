"""Live job search for job seekers: one unified listing from several job APIs.

Providers (``PROVIDERS``):

* Himalayas (no key): remote jobs, filtered by country through the API.
* Remotive (no key): remote jobs; the API has no country filter, so a job is kept only when its
  location rule mentions the country, its region (for India: APAC, Asia) or "worldwide".
* Jobicy (no key): remote jobs; same location-rule handling as Remotive.
* Arbeitnow (no key): jobs in Germany; only offered when the country is Germany (or empty).
* Adzuna (optional ``ADZUNA_APP_ID`` / ``ADZUNA_APP_KEY``, free developer keys): on-site and
  remote jobs per country, for the countries Adzuna covers.

Results are normalised, de-duplicated (by link, then by title and company), stripped of expired
listings, filtered, sorted and paginated. Each provider's reply is cached for ``CACHE_SECONDS``.
Nothing is invented: a provider that fails or cannot honour the country simply contributes
nothing, and its status explains why.
"""

from __future__ import annotations

import hashlib
import html
import logging
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime

import requests
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

HEADERS = {"User-Agent": "AIResumeHub job search", "Accept": "application/json"}
TIMEOUT = 15
CACHE_SECONDS = 10 * 60
PAGE_SIZE = 20

WORLDWIDE = ("worldwide", "anywhere", "global", "remote, anywhere", "all countries")

# Country -> words that make a remote job open to people in that country.
COUNTRY_REGIONS: dict[str, tuple[str, ...]] = {
    "India": ("india", "apac", "asia", "asia-pacific", "south asia"),
    "United States": ("usa", "united states", "us only", "north america", "americas"),
    "United Kingdom": ("uk", "united kingdom", "great britain", "europe", "emea"),
    "Canada": ("canada", "north america", "americas"),
    "Germany": ("germany", "deutschland", "europe", "emea", "eu"),
    "France": ("france", "europe", "emea", "eu"),
    "Netherlands": ("netherlands", "europe", "emea", "eu"),
    "Spain": ("spain", "europe", "emea", "eu"),
    "Poland": ("poland", "europe", "emea", "eu"),
    "Australia": ("australia", "apac", "asia-pacific", "oceania"),
    "Singapore": ("singapore", "apac", "asia", "asia-pacific"),
    "United Arab Emirates": ("uae", "united arab emirates", "emea", "middle east"),
    "Brazil": ("brazil", "latam", "americas"),
    "Mexico": ("mexico", "latam", "americas", "north america"),
}
# Adzuna's country codes (only these countries are covered by Adzuna).
ADZUNA_CODES = {
    "India": "in",
    "United States": "us",
    "United Kingdom": "gb",
    "Canada": "ca",
    "Germany": "de",
    "France": "fr",
    "Netherlands": "nl",
    "Spain": "es",
    "Poland": "pl",
    "Australia": "au",
    "Singapore": "sg",
    "Brazil": "br",
    "Mexico": "mx",
}
COUNTRIES = sorted(COUNTRY_REGIONS)

EMPLOYMENT_LABELS = {
    "full_time": "Full time",
    "part_time": "Part time",
    "contract": "Contract",
    "internship": "Internship",
    "other": "Other",
}
LEVEL_LABELS = {
    "entry": "Entry level",
    "mid": "Mid level",
    "senior": "Senior",
    "lead": "Lead or manager",
    "any": "Any level",
}
MODE_LABELS = {"remote": "Remote", "hybrid": "Hybrid", "onsite": "On site"}


class JobSearchUnavailable(Exception):
    pass


class JobSearchError(Exception):
    pass


# ----------------------------------------------------------------------------------- helpers


def _plain(text: str, limit: int = 2000) -> str:
    text = re.sub(r"<[^>]+>", " ", html.unescape(text or ""))
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()[:limit]


def _first(value):
    if isinstance(value, list):
        return value[0] if value else ""
    return value or ""


def _employment(value) -> str:
    text = " ".join(value) if isinstance(value, list) else str(value or "")
    text = text.lower()
    if "intern" in text:
        return "internship"
    if "part" in text:
        return "part_time"
    if any(word in text for word in ("contract", "freelance", "temporary", "temp")):
        return "contract"
    if "full" in text or "permanent" in text:
        return "full_time"
    return "other" if text.strip() else ""


def _level(value, title: str = "") -> str:
    text = (" ".join(value) if isinstance(value, list) else str(value or "")).lower()
    text = f"{text} {title.lower()}"
    if any(word in text for word in ("intern", "junior", "entry", "graduate", "trainee")):
        return "entry"
    if any(
        word in text
        for word in ("director", "head of", "principal", "lead", "manager", "executive", "vp ")
    ):
        return "lead"
    if any(word in text for word in ("senior", "sr.", "sr ", "staff")):
        return "senior"
    if "mid" in text:
        return "mid"
    return "any"


def _mode(remote: bool, title: str, description: str) -> str:
    text = f"{title} {description[:600]}".lower()
    if "hybrid" in text:
        return "hybrid"
    if remote or "remote" in title.lower():
        return "remote"
    return "onsite"


def _iso(value) -> str:
    if value in (None, ""):
        return ""
    try:
        if isinstance(value, (int, float)):
            return datetime.fromtimestamp(float(value), tz=UTC).isoformat()
        text = str(value).strip()
        if text.isdigit():
            return datetime.fromtimestamp(float(text), tz=UTC).isoformat()
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.isoformat()
    except (ValueError, OverflowError, OSError):
        return ""


def _number(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return round(number) if number > 0 else None


def _key_url(url: str) -> str:
    url = (url or "").strip().lower()
    url = re.sub(r"[?#].*$", "", url)
    return url.rstrip("/")


def _open_to_country(rule: str, country: str) -> bool:
    """True when a remote job's location rule admits people from ``country``."""
    if not country:
        return True
    rule = (rule or "").lower()
    if not rule.strip() or any(word in rule for word in WORLDWIDE):
        return True
    words = COUNTRY_REGIONS.get(country, (country.lower(),))
    return any(re.search(rf"(?<![a-z]){re.escape(word)}(?![a-z])", rule) for word in words)


def _get_json(url: str, params: dict | None = None):
    response = requests.get(url, params=params, headers=HEADERS, timeout=TIMEOUT)
    if response.status_code in (401, 403):
        raise JobSearchError("the provider refused the request (check its API keys)")
    if response.status_code == 429:
        raise JobSearchError("rate limit reached, try again shortly")
    if response.status_code != 200:
        raise JobSearchError(f"the provider returned an error ({response.status_code})")
    try:
        return response.json()
    except ValueError as error:
        raise JobSearchError("the provider returned an unreadable response") from error


def _job(**fields) -> dict:
    job = {
        "id": "",
        "url": "",
        "title": "Untitled role",
        "company": "",
        "company_logo": "",
        "location": "",
        "remote": False,
        "work_mode": "onsite",
        "employment_type": "",
        "category": "",
        "experience_level": "any",
        "salary_min": None,
        "salary_max": None,
        "salary_currency": "",
        "salary_text": "",
        "description": "",
        "source": "",
        "created": "",
        "expires": "",
    }
    job.update({key: value for key, value in fields.items() if value not in (None, "")})
    job["description"] = _plain(job["description"])
    job["excerpt"] = job["description"][:280]
    job["employment_label"] = EMPLOYMENT_LABELS.get(job["employment_type"], "")
    job["experience_label"] = LEVEL_LABELS.get(job["experience_level"], "")
    job["work_mode_label"] = MODE_LABELS.get(job["work_mode"], "")
    if not job["id"]:
        job["id"] = f"{job['source'].lower()}-{hashlib.sha1(job['url'].encode()).hexdigest()[:12]}"
    return job


# ------------------------------------------------------------------------------- providers


@dataclass
class Fetched:
    jobs: list
    note: str = ""
    # False when the provider does not cover the country, so nothing was requested.
    applicable: bool = True


class Provider:
    key = ""
    name = ""
    website = ""
    description = ""
    requires_key = False
    key_settings: tuple[str, ...] = ()
    country_support = ""  # shown to administrators

    def is_configured(self) -> bool:
        return all(getattr(settings, name, "") for name in self.key_settings)

    def fetch(self, query: str, country: str) -> Fetched:  # pragma: no cover - interface
        raise NotImplementedError


class Himalayas(Provider):
    key = "himalayas"
    name = "Himalayas"
    website = "https://himalayas.app/jobs/api"
    description = "Remote jobs with salary, seniority and expiry dates."
    country_support = "Filters by country through the API."

    def fetch(self, query, country):
        params = {"q": query or "", "limit": 20}
        if country:
            params["country"] = country
        data = _get_json("https://himalayas.app/jobs/api/search", params)
        jobs = []
        for item in data.get("jobs") or []:
            places = item.get("locationRestrictions") or []
            jobs.append(
                _job(
                    id=f"himalayas-{hashlib.sha1((item.get('guid') or '').encode()).hexdigest()[:12]}",
                    url=item.get("applicationLink") or item.get("guid"),
                    title=item.get("title"),
                    company=item.get("companyName"),
                    company_logo=item.get("companyLogo"),
                    location="Remote · " + ", ".join(places[:3])
                    if places
                    else "Remote · Worldwide",
                    remote=True,
                    work_mode="remote",
                    employment_type=_employment(item.get("employmentType")),
                    category=_first(item.get("parentCategories"))
                    or _first(item.get("categories")).replace("-", " "),
                    experience_level=_level(item.get("seniority"), item.get("title") or ""),
                    salary_min=_number(item.get("minSalary")),
                    salary_max=_number(item.get("maxSalary")),
                    salary_currency=item.get("currency") or "",
                    description=item.get("description") or item.get("excerpt"),
                    source=self.name,
                    created=_iso(item.get("pubDate")),
                    expires=_iso(item.get("expiryDate")),
                )
            )
        return Fetched(jobs)


class Remotive(Provider):
    key = "remotive"
    name = "Remotive"
    website = "https://remotive.com/api/remote-jobs"
    description = "Remote jobs worldwide, mainly technology and business roles."
    country_support = "No country filter: jobs are kept when their location rule includes the country, its region or worldwide."

    def fetch(self, query, country):
        data = _get_json(
            "https://remotive.com/api/remote-jobs", {"search": query or "", "limit": 50}
        )
        jobs, dropped = [], 0
        for item in data.get("jobs") or []:
            rule = item.get("candidate_required_location") or ""
            if not _open_to_country(rule, country):
                dropped += 1
                continue
            title = item.get("title") or ""
            jobs.append(
                _job(
                    id=f"remotive-{item.get('id', '')}",
                    url=item.get("url"),
                    title=title,
                    company=item.get("company_name"),
                    company_logo=item.get("company_logo") or item.get("company_logo_url"),
                    location=f"Remote · {rule or 'Worldwide'}",
                    remote=True,
                    work_mode="remote",
                    employment_type=_employment(item.get("job_type")),
                    category=item.get("category"),
                    experience_level=_level("", title),
                    salary_text=item.get("salary") or "",
                    description=item.get("description"),
                    source=self.name,
                    created=_iso(item.get("publication_date")),
                )
            )
        note = (
            f"{dropped} listings not open to {country} were left out."
            if dropped and country
            else ""
        )
        return Fetched(jobs, note)


class Jobicy(Provider):
    key = "jobicy"
    name = "Jobicy"
    website = "https://jobicy.com/jobs-rss-feed"
    description = "Remote jobs worldwide across many industries."
    country_support = "No country filter: jobs are kept when their location rule includes the country, its region or anywhere."

    def fetch(self, query, country):
        params = {"count": 50}
        if query:
            params["tag"] = query
        data = _get_json("https://jobicy.com/api/v2/remote-jobs", params)
        jobs, dropped = [], 0
        for item in data.get("jobs") or []:
            rule = item.get("jobGeo") or ""
            if not _open_to_country(rule, country):
                dropped += 1
                continue
            title = html.unescape(item.get("jobTitle") or "")
            jobs.append(
                _job(
                    id=f"jobicy-{item.get('id', '')}",
                    url=item.get("url"),
                    title=title,
                    company=item.get("companyName"),
                    company_logo=item.get("companyLogo"),
                    location=f"Remote · {rule or 'Anywhere'}",
                    remote=True,
                    work_mode="remote",
                    employment_type=_employment(item.get("jobType")),
                    category=html.unescape(_first(item.get("jobIndustry"))),
                    experience_level=_level(item.get("jobLevel"), title),
                    salary_min=_number(item.get("annualSalaryMin") or item.get("salaryMin")),
                    salary_max=_number(item.get("annualSalaryMax") or item.get("salaryMax")),
                    salary_currency=item.get("salaryCurrency") or "",
                    description=item.get("jobDescription") or item.get("jobExcerpt"),
                    source=self.name,
                    created=_iso(item.get("pubDate")),
                )
            )
        note = (
            f"{dropped} listings not open to {country} were left out."
            if dropped and country
            else ""
        )
        return Fetched(jobs, note)


class Arbeitnow(Provider):
    key = "arbeitnow"
    name = "Arbeitnow"
    website = "https://www.arbeitnow.com/api/job-board-api"
    description = "Jobs in Germany (on site and remote)."
    country_support = (
        "Lists jobs in Germany only, so it is used when the country is Germany or not set."
    )

    def fetch(self, query, country):
        if country and country != "Germany":
            return Fetched(
                [], f"Arbeitnow only lists jobs in Germany, not {country}.", applicable=False
            )
        data = _get_json("https://www.arbeitnow.com/api/job-board-api")
        words = [word for word in re.split(r"\W+", (query or "").lower()) if len(word) > 2]
        jobs = []
        for item in data.get("data") or []:
            title = item.get("title") or ""
            haystack = f"{title} {' '.join(item.get('tags') or [])}".lower()
            if words and not any(word in haystack for word in words):
                continue
            description = item.get("description") or ""
            remote = bool(item.get("remote"))
            jobs.append(
                _job(
                    id=f"arbeitnow-{item.get('slug', '')}",
                    url=item.get("url"),
                    title=title,
                    company=item.get("company_name"),
                    location=f"{item.get('location') or 'Germany'}, Germany",
                    remote=remote,
                    work_mode=_mode(remote, title, _plain(description, 600)),
                    employment_type=_employment(item.get("job_types")),
                    category=_first(item.get("tags")),
                    experience_level=_level("", title),
                    description=description,
                    source=self.name,
                    created=_iso(item.get("created_at")),
                )
            )
        return Fetched(jobs)


class Adzuna(Provider):
    key = "adzuna"
    name = "Adzuna"
    website = "https://developer.adzuna.com/"
    description = "On-site and remote jobs from many job boards in the selected country."
    requires_key = True
    key_settings = ("ADZUNA_APP_ID", "ADZUNA_APP_KEY")
    country_support = (
        "Filters by country for the countries Adzuna covers (India, US, UK and others)."
    )

    def fetch(self, query, country):
        if not self.is_configured():
            return Fetched(
                [], "Not configured: add free keys from developer.adzuna.com.", applicable=False
            )
        code = ADZUNA_CODES.get(country or "India")
        if not code:
            return Fetched([], f"Adzuna does not cover {country}.", applicable=False)
        data = _get_json(
            f"https://api.adzuna.com/v1/api/jobs/{code}/search/1",
            {
                "app_id": settings.ADZUNA_APP_ID,
                "app_key": settings.ADZUNA_APP_KEY,
                "what": query or "",
                "results_per_page": 30,
                "content-type": "application/json",
            },
        )
        jobs = []
        for item in data.get("results") or []:
            title = _plain(item.get("title") or "", 200)
            description = item.get("description") or ""
            jobs.append(
                _job(
                    id=f"adzuna-{item.get('id', '')}",
                    url=item.get("redirect_url"),
                    title=title,
                    company=(item.get("company") or {}).get("display_name"),
                    location=(item.get("location") or {}).get("display_name") or country,
                    remote=False,
                    work_mode=_mode(False, title, description),
                    employment_type=_employment(
                        f"{item.get('contract_time') or ''} {item.get('contract_type') or ''}"
                    ),
                    category=(item.get("category") or {}).get("label"),
                    experience_level=_level("", title),
                    salary_min=_number(item.get("salary_min")),
                    salary_max=_number(item.get("salary_max")),
                    description=description,
                    source=self.name,
                    created=_iso(item.get("created")),
                )
            )
        return Fetched(jobs)


PROVIDERS: dict[str, Provider] = {
    provider.key: provider
    for provider in (Himalayas(), Remotive(), Jobicy(), Arbeitnow(), Adzuna())
}


# ----------------------------------------------------------------------------- aggregation


def default_country() -> str:
    """The admin's choice in the dashboard wins over JOB_SEARCH_COUNTRY in .env."""
    try:
        from portal.services.platform import get_setting

        chosen = get_setting("job_search_country")
    except Exception:  # noqa: BLE001 - settings table not ready (e.g. during migrations)
        chosen = ""
    return (chosen or getattr(settings, "JOB_SEARCH_COUNTRY", "") or "").strip()


def disabled_providers() -> set[str]:
    try:
        from portal.services.platform import get_setting

        return set(get_setting("disabled_integrations") or [])
    except Exception:  # noqa: BLE001
        return set()


def _fetch_cached(provider: Provider, query: str, country: str, refresh: bool) -> dict:
    cache_key = (
        "jobs:" + hashlib.sha1(f"{provider.key}|{query.lower()}|{country}".encode()).hexdigest()
    )
    if not refresh:
        cached = cache.get(cache_key)
        if cached is not None:
            return {**cached, "cached": True}
    try:
        fetched = provider.fetch(query, country)
        result = {
            "ok": True,
            "jobs": fetched.jobs,
            "note": fetched.note,
            "error": "",
            "applicable": fetched.applicable,
        }
    except JobSearchError as error:
        result = {"ok": False, "jobs": [], "note": "", "error": str(error), "applicable": True}
    except requests.RequestException as error:
        logger.warning("%s request failed: %s", provider.name, type(error).__name__)
        result = {
            "ok": False,
            "jobs": [],
            "note": "",
            "error": "could not be reached",
            "applicable": True,
        }
    if result["ok"] and result["applicable"]:
        cache.set(cache_key, result, CACHE_SECONDS)
        try:
            from portal.services.integrations import record_ok

            record_ok(provider.key)
        except Exception:  # noqa: BLE001 - status tracking must never break a search
            pass
    return {**result, "cached": False}


def _relevance(job: dict, words: list[str]) -> float:
    if not words:
        return 0
    title, category, body = (
        job["title"].lower(),
        job["category"].lower(),
        job["description"].lower(),
    )
    return sum(3 * (w in title) + 2 * (w in category) + (w in body) for w in words)


def search(
    query: str = "",
    *,
    country: str | None = None,
    location: str = "",
    category: str = "",
    level: str = "",
    work_mode: str = "",
    employment_type: str = "",
    sort: str = "relevance",
    page: int = 1,
    page_size: int = PAGE_SIZE,
    refresh: bool = False,
) -> dict:
    """Search every enabled provider and return one filtered, sorted, paginated listing."""
    query = (query or "").strip()[:100]
    country = default_country() if country is None else country.strip()
    disabled = disabled_providers()
    active = [
        p
        for p in PROVIDERS.values()
        if p.key not in disabled and (p.is_configured() or not p.requires_key)
    ]

    with ThreadPoolExecutor(max_workers=max(1, len(active))) as pool:
        outcomes = list(pool.map(lambda p: (p, _fetch_cached(p, query, country, refresh)), active))

    sources = []
    merged: list[dict] = []
    seen_urls: set[str] = set()
    seen_pairs: set[tuple[str, str]] = set()
    now = datetime.now(tz=UTC).isoformat()
    for provider, outcome in outcomes:
        added = 0
        for job in outcome["jobs"]:
            if job["expires"] and job["expires"] < now:
                continue  # expired listing
            url_key = _key_url(job["url"])
            pair = (job["title"].lower().strip(), job["company"].lower().strip())
            if (url_key and url_key in seen_urls) or pair in seen_pairs:
                continue
            seen_urls.add(url_key)
            seen_pairs.add(pair)
            merged.append(job)
            added += 1
        sources.append(
            {
                "key": provider.key,
                "name": provider.name,
                "ok": outcome["ok"],
                "count": added,
                "note": outcome["note"],
                "error": outcome["error"],
                "cached": outcome["cached"],
                "skipped": not outcome.get("applicable", True),
            }
        )
    for provider in PROVIDERS.values():
        if provider not in active:
            reason = (
                "Turned off by an administrator."
                if provider.key in disabled
                else "Optional, not configured."
            )
            sources.append(
                {
                    "key": provider.key,
                    "name": provider.name,
                    "ok": False,
                    "count": 0,
                    "note": reason,
                    "error": "",
                    "cached": False,
                    "skipped": True,
                }
            )

    applicable = [outcome for _, outcome in outcomes if outcome.get("applicable", True)]
    if applicable and not any(outcome["ok"] for outcome in applicable):
        raise JobSearchError("The job search services could not be reached. Try again later.")

    facets = {
        "categories": [
            name
            for name, _ in Counter(j["category"] for j in merged if j["category"]).most_common(30)
        ],
        "levels": sorted({j["experience_level"] for j in merged}),
        "work_modes": sorted({j["work_mode"] for j in merged}),
        "employment_types": sorted({j["employment_type"] for j in merged if j["employment_type"]}),
    }

    results = merged
    if location:
        needle = location.strip().lower()
        results = [j for j in results if needle in j["location"].lower()]
    if category:
        results = [j for j in results if j["category"].lower() == category.lower()]
    if level:
        results = [j for j in results if j["experience_level"] == level]
    if work_mode:
        results = [j for j in results if j["work_mode"] == work_mode]
    if employment_type:
        results = [j for j in results if j["employment_type"] == employment_type]

    words = [w for w in re.split(r"\W+", query.lower()) if len(w) > 1]
    if sort == "newest" or not words:
        results = sorted(results, key=lambda j: j["created"] or "", reverse=True)
    else:
        results = sorted(
            results, key=lambda j: (_relevance(j, words), j["created"] or ""), reverse=True
        )

    page_size = max(1, min(page_size, 50))
    page = max(1, page)
    start = (page - 1) * page_size
    return {
        "results": results[start : start + page_size],
        "count": len(results),
        "page": page,
        "page_size": page_size,
        "country": country,
        "sources": sources,
        "facets": facets,
    }


def is_configured() -> bool:
    return True


def source_name() -> str:
    return ", ".join(p.name for p in PROVIDERS.values())


def search_jobs(what: str, where: str = "", limit: int = 20) -> list[dict]:
    """Compatibility wrapper used by the candidate Job Match API."""
    results = search(what, page_size=limit)["results"]
    if where.strip():
        place = where.strip().lower()
        results.sort(key=lambda job: place not in job["location"].lower())
    return results
