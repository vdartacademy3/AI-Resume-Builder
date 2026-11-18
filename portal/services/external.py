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


PROVIDERS = {provider.key: provider for provider in (GitHubUsers(),)}


def provider_status() -> list[dict]:
    rows = []
    for provider in PROVIDERS.values():
        rows.append(
            {
                "key": provider.key,
                "name": provider.name,
                "description": provider.description,
                "configured": provider.is_configured(),
                "credential": provider.env,
                "credential_set": bool(getattr(settings, provider.env, "")),
                "docs": provider.docs,
            }
        )
    return rows
