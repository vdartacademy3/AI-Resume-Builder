"""External candidate search through authorised providers (never simulated)."""

from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import IsRecruiter

from ..models import ExternalSearchLog
from ..serializers import ExternalSearchSerializer
from ..services import external
from ..services.integrations import record_ok
from ..services.platform import get_setting, log_activity
from .common import error

RECRUITER = [permissions.IsAuthenticated, IsRecruiter]


class ExternalProvidersView(APIView):
    permission_classes = RECRUITER

    def get(self, request):
        # Every source is listed; one without its key is shown as "Not configured".
        disabled = set(get_setting("disabled_integrations") or [])
        providers = [
            {**row, "enabled": row["key"] not in disabled} for row in external.provider_status()
        ]
        return Response(
            {"enabled": bool(get_setting("external_search_enabled")), "providers": providers}
        )


class ExternalSearchView(APIView):
    permission_classes = RECRUITER
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "external_search"

    def post(self, request):
        if not get_setting("external_search_enabled"):
            return error(
                "External candidate search is turned off by an administrator.",
                status.HTTP_403_FORBIDDEN,
            )
        serializer = ExternalSearchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        provider = external.PROVIDERS.get(data["provider"])
        if provider is None:
            return error("Choose one of the available providers.")
        if provider.key in set(get_setting("disabled_integrations") or []):
            return error(
                f"{provider.name} has been turned off by an administrator.",
                status.HTTP_403_FORBIDDEN,
                provider=provider.key,
            )
        if not provider.is_configured():
            return error(
                f"{provider.name} is not configured. An administrator must set {provider.env} "
                "in the server environment.",
                status.HTTP_503_SERVICE_UNAVAILABLE,
                provider=provider.key,
            )
        params = external.SearchParams(
            title=data.get("title", "").strip(),
            skills=tuple(s.strip() for s in data.get("skills", []) if s.strip()),
            location=data.get("location", "").strip(),
            min_years=data.get("min_years") or 0,
            education=data.get("education", "").strip(),
            keywords=data.get("keywords", "").strip(),
            sort=data.get("sort", ""),
            open_to_work_only=data.get("open_to_work_only", False),
        )
        if params.is_empty():
            return error("Enter a job title, skills, location, education or keywords.")
        page_token = data.get("page_token", "")
        try:
            found = provider.search(params, page_token)
        except external.ProviderError as problem:
            ExternalSearchLog.objects.create(
                user=request.user,
                provider=provider.key,
                query=params.as_dict(),
                success=False,
                error=str(problem)[:300],
            )
            return error(str(problem), problem.status, provider=provider.key)
        record_ok(provider.key)
        ExternalSearchLog.objects.create(
            user=request.user,
            provider=provider.key,
            query=params.as_dict(),
            result_count=len(found["results"]),
        )
        if not page_token:
            log_activity(
                request.user,
                "external.search",
                f"Searched {provider.name} ({len(found['results'])} results)",
            )
        return Response({"provider": provider.key, "provider_name": provider.name, **found})
