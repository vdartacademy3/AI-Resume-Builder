"""External candidate sourcing through authorised third-party APIs.

Nothing here invents candidates: every result comes from the provider's live API, and a provider
that is not configured reports that clearly instead of returning anything.

Providers
---------
* GitHub (``GITHUB_TOKEN`` optional): the public user search API returns real developer profiles.
  Profiles marked "hireable" are open to job offers. Without a token GitHub allows very few
  requests per hour, so set a fine-grained token with no extra permissions.
  https://docs.github.com/en/rest/search/search#search-users

More providers can be added as classes with the same ``search()`` interface and registered in
``PROVIDERS``. API keys are read from backend environment variables only and are never sent to
the browser.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

TIMEOUT = 20
PAGE_SIZE = 10

# GitHub's language qualifier only understands programming languages.
GITHUB_LANGUAGES = {
    "python", "java", "javascript", "typescript", "go", "rust", "c", "c++", "c#", "ruby",
    "php", "kotlin", "swift", "scala", "r", "dart", "perl", "haskell", "elixir", "lua",
    "matlab", "shell", "powershell", "objective-c", "julia", "clojure", "groovy", "html",
    "css", "sql", "solidity", "vue", "svelte",
}  # fmt: skip


class ProviderError(Exception):
    """A provider failure with a message that is safe to show to the recruiter."""

    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


@dataclass
class SearchParams:
    title: str = ""
    skills: tuple[str, ...] = ()
    location: str = ""
    min_years: float = 0
    education: str = ""
    keywords: str = ""
    # Provider options; providers that do not support them ignore them.
    sort: str = ""  # "" = best match, "followers" = most followed first
    open_to_work_only: bool = False

    def is_empty(self) -> bool:
        return not (self.title or self.skills or self.location or self.education or self.keywords)

    def as_dict(self) -> dict:
        return {
            "title": self.title,
            "skills": list(self.skills),
            "location": self.location,
            "min_years": self.min_years,
            "education": self.education,
            "keywords": self.keywords,
            "sort": self.sort,
            "open_to_work_only": self.open_to_work_only,
        }


def _candidate(**fields) -> dict:
    base = {
        "id": "",
        "provider": "",
        "provider_name": "",
        "name": "",
        "headline": "",
        "company": "",
        "location": "",
        "skills": [],
        "years_experience": None,
        "education": [],
        "summary": "",
        "profile_url": "",
        "links": {},
        "email": "",
        "open_to_work": None,
        "resume_available": False,
        "avatar_url": "",
    }
    base.update(fields)
    return base


class GitHubUsers:
    key = "github"
    name = "GitHub"
    url = "https://api.github.com"
    docs = "https://docs.github.com/en/rest/search/search#search-users"
    env = "GITHUB_TOKEN"
    requires_key = False
    description = (
        "Real public developer profiles with skills taken from their own repositories. "
        "Profiles marked hireable are open to job offers. Best for technical roles."
    )

    def is_configured(self) -> bool:
        # The public API works without a token, just with a much lower rate limit.
        return bool(getattr(settings, "GITHUB_SEARCH_ENABLED", True))

    def _headers(self) -> dict:
        headers = {
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "AIResumeHub-recruiting",
        }
        token = getattr(settings, "GITHUB_TOKEN", "")
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return headers

    def _get(self, path: str, params: dict | None = None) -> dict:
        try:
            response = requests.get(
                f"{self.url}{path}", params=params, headers=self._headers(), timeout=TIMEOUT
            )
        except requests.RequestException as error:
            logger.warning("GitHub request failed: %s", type(error).__name__)
            raise ProviderError("GitHub could not be reached. Try again later.") from error
        remaining = response.headers.get("x-ratelimit-remaining")
        if response.status_code in (403, 429) and (remaining == "0" or response.status_code == 429):
            hint = "" if getattr(settings, "GITHUB_TOKEN", "") else " Set GITHUB_TOKEN to raise it."
            raise ProviderError(f"GitHub rate limit reached. Try again later.{hint}", 429)
        if response.status_code == 401:
            raise ProviderError("GitHub rejected the token. Check GITHUB_TOKEN.", 502)
        if response.status_code == 422:
            raise ProviderError("GitHub could not run that search. Simplify the filters.", 400)
        if response.status_code != 200:
            raise ProviderError(f"GitHub returned an error ({response.status_code}).")
        try:
            return response.json()
        except ValueError as error:
            raise ProviderError("GitHub returned an unreadable response.") from error

    def build_query(self, params: SearchParams) -> str:
        parts: list[str] = []
        words = " ".join(part for part in (params.title, params.keywords) if part).strip()
        if words:
            parts.append(words)
        if params.location:
            parts.append(f'location:"{params.location}"')
        languages = [s for s in params.skills if s.lower() in GITHUB_LANGUAGES]
        for language in languages[:3]:
            parts.append(f'language:"{language}"')
        other_skills = [s for s in params.skills if s.lower() not in GITHUB_LANGUAGES]
        if other_skills:
            parts.append(" ".join(other_skills[:3]))
        if params.min_years:
            # GitHub has no experience field; account age is the closest public signal.
            from datetime import date

            year = date.today().year - int(params.min_years)
            parts.append(f"created:<{year}-12-31")
        parts.append("type:user")
        return " ".join(parts)

    def _profile(self, login: str) -> tuple[dict, list[dict]]:
        """The user's public profile and their most recently updated own repositories."""
        user = self._get(f"/users/{login}")
        try:
            repos = self._get(
                f"/users/{login}/repos",
                {"type": "owner", "sort": "updated", "per_page": 30},
            )
        except ProviderError as error:
            if error.status == 429:
                raise
            repos = []  # skills are a bonus; the profile alone is still useful
        return user, repos if isinstance(repos, list) else []

    @staticmethod
    def _skills(repos: list[dict]) -> list[str]:
        """Skills a person actually uses: languages and topics of their own (non-fork) repos."""
        from collections import Counter

        counts: Counter = Counter()
        for repo in repos:
            if repo.get("fork"):
                continue
            if repo.get("language"):
                counts[repo["language"]] += 2
            for topic in repo.get("topics") or []:
                counts[topic.replace("-", " ")] += 1
        return [skill for skill, _ in counts.most_common(12)]

    def search(self, params: SearchParams, page_token: str = "") -> dict:
        from concurrent.futures import ThreadPoolExecutor

        page = int(page_token) if page_token.isdigit() else 1
        per_page = 20 if getattr(settings, "GITHUB_TOKEN", "") else PAGE_SIZE
        query = {"q": self.build_query(params), "per_page": per_page, "page": page}
        if params.sort == "followers":
            query.update({"sort": "followers", "order": "desc"})
        found = self._get("/search/users", query)
        logins = [item.get("login") or "" for item in found.get("items") or [] if item.get("login")]

        # Profiles and repositories are fetched in parallel to keep the search quick.
        profiles: dict[str, tuple[dict, list[dict]]] = {}
        rate_limited = False
        with ThreadPoolExecutor(max_workers=8) as pool:
            futures = {login: pool.submit(self._profile, login) for login in logins}
            for login, future in futures.items():
                try:
                    profiles[login] = future.result()
                except ProviderError as error:
                    if error.status == 429:
                        rate_limited = True
                        continue
                    raise
        if rate_limited and not profiles:
            raise ProviderError("GitHub rate limit reached. Try again in a minute.", 429)

        results = []
        for login in logins:
            if login not in profiles:
                continue
            user, repos = profiles[login]
            if params.open_to_work_only and not user.get("hireable"):
                continue
            blog = user.get("blog") or ""
            links = {"github": user.get("html_url") or f"https://github.com/{login}"}
            if blog:
                links["website"] = blog if "://" in blog else f"https://{blog}"
            if user.get("twitter_username"):
                links["twitter"] = f"https://twitter.com/{user['twitter_username']}"
            since = (user.get("created_at") or "")[:4]
            summary = (
                f"{user.get('public_repos', 0)} public repositories · "
                f"{user.get('followers', 0)} followers"
                + (f" · on GitHub since {since}" if since else "")
            )
            results.append(
                _candidate(
                    id=f"github:{user.get('id', login)}",
                    provider=self.key,
                    provider_name=self.name,
                    name=user.get("name") or login,
                    headline=(user.get("bio") or "")[:200],
                    company=(user.get("company") or "").lstrip("@"),
                    location=user.get("location") or "",
                    skills=self._skills(repos),
                    summary=summary,
                    profile_url=links["github"],
                    links=links,
                    email=user.get("email") or "",
                    open_to_work=user.get("hireable"),
                    avatar_url=user.get("avatar_url") or "",
                )
            )
        total = int(found.get("total_count") or 0)
        has_more = page * per_page < min(total, 1000)
        return {
            "results": results,
            "next_page": str(page + 1) if has_more else "",
            "total": total,
            "partial": rate_limited,
        }


class GitLabUsers:
    """Public GitLab developer profiles, with skills from their public projects' languages.

    GitLab requires a token to search users (``GITLAB_TOKEN``, a free read-only personal access
    token), so without one this provider reports "not configured".
    """

    key = "gitlab"
    name = "GitLab"
    url = "https://gitlab.com/api/v4"
    docs = "https://docs.gitlab.com/ee/api/users.html"
    env = "GITLAB_TOKEN"
    requires_key = True
    description = (
        "Public GitLab developer profiles, with skills taken from the languages of their own "
        "projects. Needs a free read-only token. Best for technical roles."
    )

    def is_configured(self) -> bool:
        return bool(getattr(settings, "GITLAB_TOKEN", ""))

    def _headers(self) -> dict:
        return {
            "User-Agent": "AIResumeHub-recruiting",
            "PRIVATE-TOKEN": getattr(settings, "GITLAB_TOKEN", ""),
        }

    def _get(self, path: str, params: dict | None = None):
        try:
            response = requests.get(
                f"{self.url}{path}", params=params, headers=self._headers(), timeout=TIMEOUT
            )
        except requests.RequestException as error:
            logger.warning("GitLab request failed: %s", type(error).__name__)
            raise ProviderError("GitLab could not be reached. Try again later.") from error
        if response.status_code in (401, 403):
            raise ProviderError("GitLab rejected the token. Check GITLAB_TOKEN.", 502)
        if response.status_code == 429:
            raise ProviderError("GitLab rate limit reached. Try again later.", 429)
        if response.status_code != 200:
            raise ProviderError(f"GitLab returned an error ({response.status_code}).")
        try:
            return response.json()
        except ValueError as error:
            raise ProviderError("GitLab returned an unreadable response.") from error

    def _skills(self, user_id: int, project_names: list[str]) -> list[str]:
        """Languages across a user's public projects (a couple of calls, best-effort)."""
        from collections import Counter

        counts: Counter = Counter()
        try:
            projects = self._get(
                f"/users/{user_id}/projects", {"per_page": 8, "visibility": "public"}
            )
        except ProviderError:
            projects = []
        for project in (projects if isinstance(projects, list) else [])[:4]:
            for topic in project.get("topics") or project.get("tag_list") or []:
                counts[str(topic).replace("-", " ")] += 1
            try:
                languages = self._get(f"/projects/{project['id']}/languages")
            except ProviderError:
                continue
            for language, share in (languages or {}).items():
                counts[language] += 2 if share and share > 10 else 1
        return [skill for skill, _ in counts.most_common(12)]

    def _enrich(self, summary_user: dict) -> dict | None:
        try:
            full = self._get(f"/users/{summary_user['id']}")
        except ProviderError as error:
            if error.status == 429:
                raise
            full = summary_user
        return full

    def search(self, params: SearchParams, page_token: str = "") -> dict:
        from concurrent.futures import ThreadPoolExecutor

        page = int(page_token) if page_token.isdigit() else 1
        words = " ".join(
            part for part in (params.title, params.keywords, " ".join(params.skills[:2])) if part
        ).strip()
        if not words:
            words = params.location or "developer"
        found = self._get(
            "/users",
            {
                "search": words,
                "per_page": PAGE_SIZE,
                "page": page,
                "active": "true",
                "without_project_bots": "true",
            },
        )
        users = found if isinstance(found, list) else []

        rate_limited = False
        enriched: dict[int, dict] = {}
        with ThreadPoolExecutor(max_workers=6) as pool:
            futures = {u["id"]: pool.submit(self._enrich, u) for u in users if u.get("id")}
            for uid, future in futures.items():
                try:
                    enriched[uid] = future.result()
                except ProviderError as error:
                    if error.status == 429:
                        rate_limited = True
                        continue
                    raise
        if rate_limited and not enriched:
            raise ProviderError("GitLab rate limit reached. Try again in a minute.", 429)

        results = []
        for user in users:
            full = enriched.get(user.get("id"))
            if full is None:
                continue
            location = full.get("location") or ""
            if params.location and params.location.lower() not in location.lower():
                continue
            links = {"gitlab": full.get("web_url") or ""}
            if full.get("website_url"):
                site = full["website_url"]
                links["website"] = site if "://" in site else f"https://{site}"
            if full.get("linkedin"):
                links["linkedin"] = f"https://www.linkedin.com/in/{full['linkedin']}"
            if full.get("twitter"):
                links["twitter"] = f"https://twitter.com/{full['twitter']}"
            results.append(
                _candidate(
                    id=f"gitlab:{full.get('id')}",
                    provider=self.key,
                    provider_name=self.name,
                    name=full.get("name") or full.get("username") or "",
                    headline=(full.get("job_title") or full.get("bio") or "")[:200],
                    company=(full.get("organization") or "").strip(),
                    location=location,
                    skills=self._skills(full.get("id"), []),
                    summary=(full.get("bio") or "")[:300],
                    profile_url=full.get("web_url") or "",
                    links=links,
                    email=full.get("public_email") or "",
                    avatar_url=full.get("avatar_url") or "",
                )
            )
        has_more = len(users) >= PAGE_SIZE
        return {
            "results": results,
            "next_page": str(page + 1) if has_more else "",
            "total": None,  # GitLab user search does not report a total count
            "partial": rate_limited,
        }


# Normalise common skill names to Stack Overflow tag slugs.
SO_TAG_ALIASES = {
    "c#": "c#", "c++": "c++", ".net": ".net", "node.js": "node.js", "node": "node.js",
    "react": "reactjs", "react.js": "reactjs", "vue": "vue.js", "angular": "angular",
    "machine learning": "machine-learning", "aws": "amazon-web-services",
}  # fmt: skip


class StackOverflowUsers:
    """Real Stack Overflow members, with skills taken from the tags they are strongest in.

    Keyless (the public Stack Exchange API allows a few hundred requests a day per IP). An
    optional ``STACKOVERFLOW_KEY`` raises that quota but is not required.
    """

    key = "stackoverflow"
    name = "Stack Overflow"
    url = "https://api.stackexchange.com/2.3"
    docs = "https://api.stackexchange.com/docs"
    env = "STACKOVERFLOW_KEY"
    requires_key = False
    description = (
        "Real Stack Overflow members, with skills taken from the tags they answer best. "
        "No key needed. Search by a skill to find its top people. Best for technical roles."
    )

    def is_configured(self) -> bool:
        return bool(getattr(settings, "EXTERNAL_STACKOVERFLOW_ENABLED", True))

    def _params(self, extra: dict) -> dict:
        base = {"site": "stackoverflow"}
        key = getattr(settings, "STACKOVERFLOW_KEY", "")
        if key:
            base["key"] = key
        base.update(extra)
        return base

    def _get(self, path: str, params: dict) -> dict:
        try:
            response = requests.get(
                f"{self.url}{path}",
                params=self._params(params),
                headers={"User-Agent": "AIResumeHub-recruiting"},
                timeout=TIMEOUT,
            )
        except requests.RequestException as error:
            logger.warning("Stack Overflow request failed: %s", type(error).__name__)
            raise ProviderError("Stack Overflow could not be reached. Try again later.") from error
        if response.status_code == 400:
            raise ProviderError("Stack Overflow could not run that search. Simplify it.", 400)
        if response.status_code == 502:
            raise ProviderError("Stack Overflow daily quota reached. Try again tomorrow.", 429)
        if response.status_code != 200:
            raise ProviderError(f"Stack Overflow returned an error ({response.status_code}).")
        try:
            data = response.json()
        except ValueError as error:
            raise ProviderError("Stack Overflow returned an unreadable response.") from error
        if data.get("error_message"):
            raise ProviderError("Stack Overflow rejected the request. Try again later.", 429)
        return data

    def _tag_for(self, params: SearchParams) -> str:
        for skill in params.skills:
            slug = SO_TAG_ALIASES.get(skill.lower(), skill.lower().replace(" ", "-"))
            if slug:
                return slug
        return ""

    def search(self, params: SearchParams, page_token: str = "") -> dict:
        page = int(page_token) if page_token.isdigit() else 1
        tag = self._tag_for(params)
        if tag:
            # Everyone here genuinely answers questions in this skill.
            data = self._get(
                f"/tags/{requests.utils.quote(tag, safe='')}/top-answerers/all_time",
                {"page": page, "pagesize": PAGE_SIZE},
            )
            users = [row["user"] for row in data.get("items", []) if row.get("user")]
        else:
            name = " ".join(part for part in (params.title, params.keywords) if part).strip()
            if not name:
                raise ProviderError(
                    "Enter a skill, job title or name to search Stack Overflow.", 400
                )
            data = self._get(
                "/users",
                {
                    "inname": name,
                    "page": page,
                    "pagesize": PAGE_SIZE,
                    "sort": "reputation",
                    "order": "desc",
                },
            )
            users = data.get("items", [])

        ids = [str(u["user_id"]) for u in users if u.get("user_id")]
        top_tags: dict[int, list[str]] = {}
        if ids:
            try:
                tags_data = self._get(f"/users/{';'.join(ids)}/top-tags", {"pagesize": 100})
                for row in tags_data.get("items", []):
                    top_tags.setdefault(row.get("user_id"), []).append(row.get("tag_name", ""))
            except ProviderError:
                pass  # skills are a bonus; the profile alone is still useful

        results = []
        for user in users:
            uid = user.get("user_id")
            location = user.get("location") or ""
            if params.location and params.location.lower() not in location.lower():
                continue
            skills = [t for t in top_tags.get(uid, [])[:12] if t]
            if tag and tag not in [s.lower() for s in skills]:
                skills.insert(0, tag)
            links = {"stackoverflow": user.get("link") or ""}
            if user.get("website_url"):
                links["website"] = user["website_url"]
            results.append(
                _candidate(
                    id=f"stackoverflow:{uid}",
                    provider=self.key,
                    provider_name=self.name,
                    name=user.get("display_name") or "",
                    headline=(
                        f"{user['reputation']:,} reputation" if user.get("reputation") else ""
                    ),
                    location=location,
                    skills=skills,
                    summary=(
                        f"{user.get('reputation', 0):,} reputation on Stack Overflow"
                        + (f" · strongest in {skills[0]}" if skills else "")
                    ),
                    profile_url=user.get("link") or "",
                    links=links,
                    avatar_url=user.get("profile_image") or "",
                )
            )
        return {
            "results": results,
            "next_page": str(page + 1) if data.get("has_more") else "",
            "total": data.get("total"),
            "partial": False,
        }


class OrcidPeople:
    """Real people across every field (engineering, science, medicine, business and more).

    ORCID is the public registry of researchers and credentialed professionals, so it reaches
    far beyond software: civil, mechanical, electrical and chemical engineers, scientists,
    academics and others. Keyless. Best for engineering, research and academic roles.
    """

    key = "orcid"
    name = "ORCID"
    url = "https://pub.orcid.org/v3.0"
    docs = "https://info.orcid.org/documentation/features/public-api/"
    env = "ORCID_CLIENT_ID"
    requires_key = False
    description = (
        "Real people across every field — civil, mechanical and other engineers, scientists and "
        "academics, not just software. Affiliations come from their public ORCID record. No key "
        "needed."
    )

    def is_configured(self) -> bool:
        return bool(getattr(settings, "EXTERNAL_ORCID_ENABLED", True))

    def _get(self, path: str, params: dict | None = None) -> dict:
        try:
            response = requests.get(
                f"{self.url}{path}",
                params=params,
                headers={"User-Agent": "AIResumeHub-recruiting", "Accept": "application/json"},
                timeout=TIMEOUT,
            )
        except requests.RequestException as error:
            logger.warning("ORCID request failed: %s", type(error).__name__)
            raise ProviderError("ORCID could not be reached. Try again later.") from error
        if response.status_code == 429:
            raise ProviderError("ORCID rate limit reached. Try again shortly.", 429)
        if response.status_code != 200:
            raise ProviderError(f"ORCID returned an error ({response.status_code}).")
        try:
            return response.json()
        except ValueError as error:
            raise ProviderError("ORCID returned an unreadable response.") from error

    def build_query(self, params: SearchParams) -> str:
        parts = [params.title, params.keywords, *params.skills, params.education, params.location]
        terms = [p.strip() for p in parts if p and p.strip()]
        # Each term is required (AND); parentheses keep multi-word terms together.
        return " AND ".join(f"({term})" for term in terms) or "*"

    def search(self, params: SearchParams, page_token: str = "") -> dict:
        page = int(page_token) if page_token.isdigit() else 1
        start = (page - 1) * PAGE_SIZE
        data = self._get(
            "/expanded-search/",
            {"q": self.build_query(params), "rows": PAGE_SIZE, "start": start},
        )
        results = []
        for person in data.get("expanded-result") or []:
            orcid_id = person.get("orcid-id") or ""
            if not orcid_id:
                continue
            given = (person.get("given-names") or "").strip()
            # The family-names field sometimes carries appended credentials; keep the name only.
            family = (person.get("family-names") or "").split(",")[0].strip()
            name = (person.get("credit-name") or f"{given} {family}").strip()
            institutions = [i for i in (person.get("institution-name") or []) if i][:6]
            emails = [e for e in (person.get("email") or []) if e]
            results.append(
                _candidate(
                    id=f"orcid:{orcid_id}",
                    provider=self.key,
                    provider_name=self.name,
                    name=name or orcid_id,
                    headline=institutions[0] if institutions else "ORCID researcher",
                    company=institutions[0] if institutions else "",
                    education=institutions,
                    summary=(
                        "Affiliations: " + "; ".join(institutions[:3])
                        if institutions
                        else "Public ORCID record."
                    ),
                    profile_url=f"https://orcid.org/{orcid_id}",
                    links={"orcid": f"https://orcid.org/{orcid_id}"},
                    email=emails[0] if emails else "",
                )
            )
        total = int(data.get("num-found") or 0)
        return {
            "results": results,
            "next_page": str(page + 1) if start + PAGE_SIZE < total else "",
            "total": total,
            "partial": False,
        }


PROVIDERS = {
    provider.key: provider
    for provider in (GitHubUsers(), GitLabUsers(), StackOverflowUsers(), OrcidPeople())
}


def search_all(params: SearchParams, page: int = 1, disabled=()) -> dict:
    """Search every enabled, configured provider at once and merge the results into one list.

    Returns ``results`` (interleaved so no single source dominates, de-duplicated), ``sources``
    (one status row per provider: ``ok``, ``count``, ``error``, ``skipped``/``note``) and
    ``has_more``. This mirrors the live job search, so recruiters make one query, not four.
    """
    from concurrent.futures import ThreadPoolExecutor

    disabled = set(disabled)
    active = [p for p in PROVIDERS.values() if p.key not in disabled and p.is_configured()]
    sources: list[dict] = []
    outcomes: dict[str, dict] = {}
    with ThreadPoolExecutor(max_workers=max(1, len(active))) as pool:
        futures = {p.key: pool.submit(p.search, params, str(page)) for p in active}
        for provider in active:
            try:
                outcomes[provider.key] = futures[provider.key].result()
                sources.append(
                    {
                        "key": provider.key,
                        "name": provider.name,
                        "ok": True,
                        "count": len(outcomes[provider.key]["results"]),
                        "error": "",
                        "partial": outcomes[provider.key].get("partial", False),
                    }
                )
            except ProviderError as problem:
                sources.append(
                    {
                        "key": provider.key,
                        "name": provider.name,
                        "ok": False,
                        "count": 0,
                        "error": str(problem),
                    }
                )
    for provider in PROVIDERS.values():
        if provider in active:
            continue
        reason = (
            "Turned off by an administrator."
            if provider.key in disabled
            else f"Not configured (set {provider.env})."
            if provider.env
            else "Turned off."
        )
        sources.append(
            {
                "key": provider.key,
                "name": provider.name,
                "ok": False,
                "count": 0,
                "error": "",
                "skipped": True,
                "note": reason,
            }
        )

    ran = [s for s in sources if not s.get("skipped")]
    if ran and not any(s["ok"] for s in ran):
        raise ProviderError("No external source could be reached right now. Try again shortly.")

    # Interleave results round-robin across the sources, de-duplicated by id.
    lists = [outcomes[p.key]["results"] for p in active if p.key in outcomes]
    merged, seen = [], set()
    for row in (item for group in zip(*lists) for item in group) if lists else []:
        if row["id"] not in seen:
            seen.add(row["id"])
            merged.append(row)
    # zip() stops at the shortest list; append the remainder of the longer ones.
    shortest = min((len(x) for x in lists), default=0)
    for group in lists:
        for row in group[shortest:]:
            if row["id"] not in seen:
                seen.add(row["id"])
                merged.append(row)

    has_more = any(outcomes[k].get("next_page") for k in outcomes)
    return {"results": merged, "sources": sources, "page": page, "has_more": has_more}


def provider_status() -> list[dict]:
    rows = []
    for provider in PROVIDERS.values():
        rows.append(
            {
                "key": provider.key,
                "name": provider.name,
                "description": provider.description,
                "configured": provider.is_configured(),
                "requires_key": getattr(provider, "requires_key", False),
                "credential": provider.env,
                "credential_set": bool(getattr(settings, provider.env, "")),
                "docs": provider.docs,
            }
        )
    return rows
