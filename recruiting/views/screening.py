"""Job-description screening runs, shortlisting, Excel export and candidate emails."""

from django.db.models import Count, Max, Q
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.emailing import EmailNotConfigured, delivery_mode

from ..models import CandidateResume, ScreeningRun
from ..serializers import (
    EmailRequestSerializer,
    ScreeningResultSerializer,
    ScreeningRunCreateSerializer,
    ScreeningRunSerializer,
    ShortlistSerializer,
)
from ..services import analytics
from ..services.excel import screening_workbook
from ..services.notifications import default_templates, send_notifications
from ..services.screening import (
    MAX_RESUMES_PER_RUN,
    run_screening,
    set_shortlisted,
    shortlist_by_range,
)
from .common import xlsx_response
from .pool import RECRUITER


def _runs():
    return ScreeningRun.objects.select_related("created_by").annotate(
        result_count=Count("results"),
        shortlisted_count=Count("results", filter=Q(results__shortlisted=True)),
        top_score=Max("results__score"),
    )


def _run_payload(run):
    results = run.results.select_related("resume").order_by("rank")
    return {
        "run": ScreeningRunSerializer(_runs().get(pk=run.pk)).data,
        "results": ScreeningResultSerializer(results, many=True).data,
    }


class ScreeningRunListView(APIView):
    permission_classes = RECRUITER

    def get(self, request):
        runs = _runs().order_by("-created_at")[:100]
        return Response({"results": ScreeningRunSerializer(runs, many=True).data})

    def post(self, request):
        serializer = ScreeningRunCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        resumes = CandidateResume.objects.all()
        if data.get("resume_ids"):
            resumes = resumes.filter(pk__in=data["resume_ids"])
        if not data.get("include_rejected"):
            resumes = resumes.exclude(status=CandidateResume.Status.REJECTED)
        resumes = list(resumes.order_by("-created_at")[:MAX_RESUMES_PER_RUN])
        if not resumes:
            return Response(
                {"error": "The talent pool is empty. Upload resumes before running a screening."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        run = ScreeningRun(
            created_by=request.user,
            job_title=data.get("job_title", "").strip(),
            job_description=data["job_description"].strip(),
            job_location=data.get("job_location", "").strip(),
            job_type=data.get("job_type", "").strip(),
            source=data.get("source", "").strip(),
            client_manager=data.get("client_manager", "").strip(),
            client_lead=data.get("client_lead", "").strip(),
        )
        run_screening(run, resumes)
        return Response(_run_payload(run), status=status.HTTP_201_CREATED)


class ScreeningRunDetailView(APIView):
    permission_classes = RECRUITER

    def get(self, request, pk):
        run = ScreeningRun.objects.filter(pk=pk).first()
        if run is None:
            return Response({"error": "Screening not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(_run_payload(run))

    def delete(self, request, pk):
        run = ScreeningRun.objects.filter(pk=pk).first()
        if run is None:
            return Response({"error": "Screening not found."}, status=status.HTTP_404_NOT_FOUND)
        run.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ShortlistView(APIView):
    permission_classes = RECRUITER

    def post(self, request, pk):
        run = ScreeningRun.objects.filter(pk=pk).first()
        if run is None:
            return Response({"error": "Screening not found."}, status=status.HTTP_404_NOT_FOUND)
        serializer = ShortlistSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if "result_ids" in data:
            changed = set_shortlisted(run, data["result_ids"], data["shortlisted"])
        else:
            changed = shortlist_by_range(run, data["min_score"], data["max_score"], data["top_n"])
        payload = _run_payload(run)
        payload["changed"] = changed
        return Response(payload)


class ScreeningExportView(APIView):
    permission_classes = RECRUITER

    def get(self, request, pk):
        run = ScreeningRun.objects.filter(pk=pk).first()
        if run is None:
            return Response({"error": "Screening not found."}, status=status.HTTP_404_NOT_FOUND)
        results = run.results.select_related("resume").order_by("rank")
        scope = request.query_params.get("scope", "all")
        if scope == "shortlisted":
            results = results.filter(shortlisted=True)
        elif scope == "selected":
            ids = [
                int(v)
                for v in request.query_params.get("ids", "").split(",")
                if v.strip().isdigit()
            ]
            results = results.filter(pk__in=ids)
        results = list(results)
        if not results:
            message = (
                "No candidates are shortlisted yet. Update the shortlist first."
                if scope == "shortlisted"
                else "There are no results to export."
            )
            return Response({"error": message}, status=status.HTTP_400_BAD_REQUEST)
        stamp = timezone.now().strftime("%Y%m%d_%H%M")
        name = {"shortlisted": "shortlisted", "selected": "selected"}.get(scope, "screening")
        return xlsx_response(screening_workbook(run, results), f"{name}_candidates_{stamp}.xlsx")


class EmailTemplatesView(APIView):
    permission_classes = RECRUITER

    def get(self, request):
        return Response({"templates": default_templates(), "delivery": delivery_mode()})


class SendEmailsView(APIView):
    permission_classes = RECRUITER
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "recruiting_email"

    def post(self, request):
        serializer = EmailRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        template = default_templates()[data["kind"]]
        subject = data.get("subject", "").strip() or template["subject"]
        body = data.get("body", "").strip() or template["body"]
        resumes = list(CandidateResume.objects.filter(pk__in=data["resume_ids"]))
        if not resumes:
            return Response(
                {"error": "No matching candidates were found."}, status=status.HTTP_400_BAD_REQUEST
            )
        try:
            result = send_notifications(resumes, data["kind"], subject, body, request.user)
        except EmailNotConfigured as error:
            return Response(
                {"error": "Email is not configured", "detail": str(error)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except ConnectionError as error:
            return Response({"error": str(error)}, status=status.HTTP_502_BAD_GATEWAY)
        return Response(result)


class AnalyticsView(APIView):
    permission_classes = RECRUITER

    def get(self, request):
        params = request.query_params
        filters = {
            "date": params.get("date") or None,
            "qualification": params.get("qualification") or None,
            "skill": params.get("skill") or None,
            "source": params.get("source") or None,
            "score_bucket": params.get("score_bucket") or None,
            "run": params.get("run") if (params.get("run") or "").isdigit() else None,
        }
        if filters["date"]:
            from datetime import date

            try:
                filters["date"] = date.fromisoformat(filters["date"])
            except ValueError:
                return Response(
                    {"date": "Use the YYYY-MM-DD format."}, status=status.HTTP_400_BAD_REQUEST
                )
        return Response(analytics.compute(filters))


class RecruitingStatusView(APIView):
    """Which optional integrations are configured (shown in the UI)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from django.conf import settings

        from parsing.fields import nlp_status

        return Response(
            {
                "email_delivery": delivery_mode(),
                "job_search": True,
                "google_drive_import": settings.GOOGLE_DRIVE_IMPORT_ENABLED,
                "llm": bool(settings.LLM_PROVIDER and settings.LLM_MODEL),
                "max_upload_mb": settings.RESUME_MAX_UPLOAD_MB,
                "max_files_per_upload": settings.RESUME_MAX_FILES_PER_UPLOAD,
                **nlp_status(),
            }
        )
