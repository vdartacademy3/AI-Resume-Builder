"""Admin view of every external integration: status, masked keys, settings, toggles and tests.

Secrets are never returned: a key is reported as set or missing, with at most its last four
characters. Toggles are stored in the ``disabled_integrations`` platform setting and are honoured
by the job search and the external candidate search.
"""

from __future__ import annotations

import time

import requests
from django.conf import settings
from django.core.cache import cache

TOGGLEABLE = (
    "github",
    "gitlab",
    "stackoverflow",
    "orcid",
    "himalayas",
    "remotive",
    "jobicy",
    "arbeitnow",
    "adzuna",
)

# Set-up help shown on each external candidate-sourcing card.
EXTERNAL_SOURCING = {
    "github": {
        "instructions": "Works without a token at about 60 requests an hour. Create a "
        "fine-grained token at github.com/settings/personal-access-tokens with public "
        "read-only access and no extra permissions, put it in .env as GITHUB_TOKEN and "
        "restart Django (5,000 requests an hour).",
    },
    "gitlab": {
        "instructions": "Create a free personal access token at "
        "gitlab.com/-/user_settings/personal_access_tokens with only the read_api scope, put "
        "it in .env as GITLAB_TOKEN and restart Django. Without a token GitLab does not allow "
        "user search.",
    },
    "stackoverflow": {
        "instructions": "No key needed. Search by a skill (for example python) to find the "
        "people who answer best in it. For a higher daily quota, register an app at "
        "stackapps.com and put the key in .env as STACKOVERFLOW_KEY.",
    },
    "orcid": {
        "instructions": "No key needed. Covers every field (civil, mechanical and other "
        "engineers, scientists, academics). Search by role, field or skill plus a location. "
        "Set EXTERNAL_ORCID_ENABLED=False in .env to turn it off.",
    },
}
OK_TTL = 24 * 3600


def mask(value: str) -> str:
    value = value or ""
    if not value:
        return ""
    return "•" * 8 + (value[-4:] if len(value) > 8 else "")


def _key(name: str, required: bool) -> dict:
    value = str(getattr(settings, name, "") or "")
    return {"name": name, "required": required, "set": bool(value), "masked": mask(value)}


def record_ok(key: str) -> None:
    cache.set(f"integration-ok:{key}", time.time(), OK_TTL)


def _last_ok(key: str):
    return cache.get(f"integration-ok:{key}")


STATUS_LABELS = {
    "connected": "Connected",
    "configured": "Configured",
    "not_configured": "Not configured",
    "optional": "Optional · not set up",
    "disabled": "Turned off",
}


def _status(key, *, ready: bool, optional: bool, disabled: set) -> str:
    if key in disabled:
        return "disabled"
    if not ready:
        return "optional" if optional else "not_configured"
    return "connected" if _last_ok(key) else "configured"


def _card(**fields) -> dict:
    card = {
        "key": "",
        "name": "",
        "group": "",
        "description": "",
        "status": "configured",
        "toggleable": False,
        "enabled": True,
        "testable": False,
        "required_keys": [],
        "optional_keys": [],
        "settings": [],
        "instructions": "",
        "docs": "",
        "details": "",
    }
    card.update(fields)
    card["status_label"] = STATUS_LABELS[card["status"]]
    return card


def integration_cards() -> list[dict]:
    from ai.services.llm import _is_local_compatible_endpoint
    from parsing import ocr
    from recruiting.services import jobs

    from ..models import ExternalSearchLog
    from .platform import get_setting

    disabled = set(get_setting("disabled_integrations") or [])
    cards: list[dict] = []

    # External candidate sourcing --------------------------------------------------------
    from .external import PROVIDERS as EXTERNAL_PROVIDERS

    for provider in EXTERNAL_PROVIDERS.values():
        ready = provider.is_configured()
        logs = ExternalSearchLog.objects.filter(provider=provider.key)
        meta = EXTERNAL_SOURCING.get(provider.key, {})
        keys = [_key(provider.env, provider.requires_key)] if provider.env else []
        cards.append(
            _card(
                key=provider.key,
                name=provider.name,
                group="External candidate sourcing",
                description=provider.description,
                status=_status(provider.key, ready=ready, optional=False, disabled=disabled),
                toggleable=True,
                enabled=provider.key not in disabled,
                testable=ready,
                required_keys=keys if provider.requires_key else [],
                optional_keys=keys if not provider.requires_key else [],
                instructions=meta.get("instructions", ""),
                docs=provider.docs,
                details=f"{logs.count()} searches, {logs.filter(success=False).count()} failed",
            )
        )

    # Live job search ---------------------------------------------------------------------
    country = jobs.default_country()
    country_source = "dashboard" if get_setting("job_search_country") else ".env"
    for provider in jobs.PROVIDERS.values():
        ready = provider.is_configured() if provider.requires_key else True
        cards.append(
            _card(
                key=provider.key,
                name=provider.name,
                group="Live job search",
                description=f"{provider.description} {provider.country_support}",
                status=_status(
                    provider.key, ready=ready, optional=provider.requires_key, disabled=disabled
                ),
                toggleable=True,
                enabled=provider.key not in disabled,
                testable=ready,
                optional_keys=[_key(name, False) for name in provider.key_settings],
                instructions=(
                    "Free developer keys from developer.adzuna.com. Put ADZUNA_APP_ID and "
                    "ADZUNA_APP_KEY in .env and restart Django."
                    if provider.requires_key
                    else "No API key needed. Turn it off here if you do not want its listings."
                ),
                docs=provider.website,
            )
        )
    job_settings = {
        "name": "Default job-search country",
        "value": country,
        "editable": True,
        "description": f"Used by every provider that supports it (currently from {country_source}). "
        "Overrides JOB_SEARCH_COUNTRY in .env.",
    }

    # Email ---------------------------------------------------------------------------------
    smtp_ready = bool(settings.EMAIL_HOST) or settings.EMAIL_BACKEND.endswith(
        "console.EmailBackend"
    )
    cards.append(
        _card(
            key="smtp",
            name="Email (SMTP)",
            group="Communication",
            description="Candidate emails, notification emails and password reset.",
            status=_status("smtp", ready=smtp_ready, optional=True, disabled=set()),
            testable=smtp_ready,
            required_keys=[
                _key("EMAIL_HOST", True),
                _key("EMAIL_HOST_USER", True),
                _key("EMAIL_HOST_PASSWORD", True),
            ],
            optional_keys=[_key("DEFAULT_FROM_EMAIL", False), _key("EMAIL_FROM_NAME", False)],
            settings=[
                {
                    "name": "EMAIL_PORT",
                    "value": str(settings.EMAIL_PORT),
                    "editable": False,
                    "description": "Set in .env.",
                },
                {
                    "name": "EMAIL_USE_TLS",
                    "value": str(settings.EMAIL_USE_TLS),
                    "editable": False,
                    "description": "Set in .env.",
                },
            ],
            instructions="For Gmail: turn on 2-step verification, create an app password at "
            "myaccount.google.com/apppasswords, then set EMAIL_HOST=smtp.gmail.com, "
            "EMAIL_PORT=587, EMAIL_USE_TLS=True, EMAIL_HOST_USER and EMAIL_HOST_PASSWORD in .env.",
        )
    )

    # AI --------------------------------------------------------------------------------------
    local = _is_local_compatible_endpoint()
    llm_ready = bool(settings.LLM_PROVIDER and settings.LLM_MODEL) and bool(
        settings.LLM_API_KEY or local
    )
    cards.append(
        _card(
            key="llm",
            name="AI writing model",
            group="Artificial intelligence",
            description="Summaries, bullet rewrites, cover letters, import refinement and the "
            "assistant. A local Ollama model needs no key.",
            status=_status("llm", ready=llm_ready, optional=True, disabled=set()),
            required_keys=[_key("LLM_PROVIDER", True), _key("LLM_MODEL", True)],
            optional_keys=[_key("LLM_BASE_URL", False), _key("LLM_API_KEY", False)],
            settings=[
                {
                    "name": "Model",
                    "value": f"{settings.LLM_PROVIDER or 'not set'} · {settings.LLM_MODEL or 'no model'}",
                    "editable": False,
                    "description": "Set in .env.",
                }
            ],
            instructions="For Ollama: LLM_PROVIDER=openai-compatible, "
            "LLM_BASE_URL=http://127.0.0.1:11434/v1 and LLM_MODEL=<installed model>.",
        )
    )

    # Resume processing -----------------------------------------------------------------------
    try:
        import rapidocr  # noqa: F401

        ocr_ready = ocr.is_enabled()
    except ImportError:
        ocr_ready = False
    cards.append(
        _card(
            key="ocr",
            name="OCR for scanned resumes",
            group="Resume processing",
            description="Reads image-only PDFs (first four pages) with RapidOCR. Runs on the server.",
            status=_status("ocr", ready=ocr_ready, optional=True, disabled=set()),
            settings=[
                {
                    "name": "RESUME_OCR_ENABLED",
                    "value": str(ocr_ready),
                    "editable": False,
                    "description": "Set in .env.",
                }
            ],
            instructions="Installed with requirements.txt. Set RESUME_OCR_ENABLED=False to reject "
            "scanned PDFs instead.",
        )
    )
    drive_ready = bool(settings.GOOGLE_DRIVE_IMPORT_ENABLED)
    cards.append(
        _card(
            key="drive",
            name="Google Drive import",
            group="Resume processing",
            description="Imports resumes from public Google Drive file and folder links.",
            status=_status("drive", ready=drive_ready, optional=True, disabled=set()),
            settings=[
                {
                    "name": "GOOGLE_DRIVE_IMPORT_ENABLED",
                    "value": str(drive_ready),
                    "editable": False,
                    "description": "Set in .env.",
                }
            ],
            instructions="No key needed. Share the folder as 'Anyone with the link'.",
        )
    )
    return cards, job_settings


def test_integration(key: str) -> tuple[bool, str]:
    """A small live request against the integration. Returns (ok, human message)."""
    from recruiting.services import jobs

    if key == "github":
        headers = {"Accept": "application/vnd.github+json", "User-Agent": "AIResumeHub"}
        if getattr(settings, "GITHUB_TOKEN", ""):
            headers["Authorization"] = f"Bearer {settings.GITHUB_TOKEN}"
        try:
            response = requests.get(
                "https://api.github.com/rate_limit", headers=headers, timeout=15
            )
        except requests.RequestException:
            return False, "GitHub could not be reached."
        if response.status_code == 401:
            return False, "GitHub rejected the token."
        if response.status_code != 200:
            return False, f"GitHub returned an error ({response.status_code})."
        core = response.json().get("resources", {}).get("core", {})
        record_ok(key)
        return (
            True,
            f"Connected: {core.get('remaining', '?')} of {core.get('limit', '?')} requests left this hour.",
        )
    from .external import PROVIDERS as EXTERNAL_PROVIDERS
    from .external import ProviderError, SearchParams

    if key in EXTERNAL_PROVIDERS:
        provider = EXTERNAL_PROVIDERS[key]
        if provider.requires_key and not provider.is_configured():
            return False, f"Not configured: add {provider.env} to .env first."
        try:
            found = provider.search(SearchParams(title="developer", skills=("python",)))
        except ProviderError as error:
            return False, f"{provider.name}: {error}."
        except requests.RequestException:
            return False, f"{provider.name} could not be reached."
        record_ok(key)
        return True, f"Connected: {len(found['results'])} profiles for a sample search."
    if key in jobs.PROVIDERS:
        provider = jobs.PROVIDERS[key]
        if provider.requires_key and not provider.is_configured():
            return False, "Not configured: add its keys to .env first."
        try:
            fetched = provider.fetch("developer", jobs.default_country())
        except jobs.JobSearchError as error:
            return False, f"{provider.name}: {error}."
        except requests.RequestException:
            return False, f"{provider.name} could not be reached."
        record_ok(key)
        extra = f" {fetched.note}" if fetched.note else ""
        return True, f"Connected: {len(fetched.jobs)} listings for a sample search.{extra}"
    if key == "smtp":
        from accounts.emailing import EmailNotConfigured, open_connection

        try:
            connection = open_connection()
            connection.open()
            connection.close()
        except EmailNotConfigured as error:
            return False, str(error)
        except Exception as error:  # noqa: BLE001 - any SMTP failure is reported
            return False, f"The mail server refused the connection ({type(error).__name__})."
        record_ok(key)
        return True, "Connected to the mail server."
    return False, "This integration has no connection test."
