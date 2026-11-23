"""Administrator console: users, approvals, job moderation, integrations, logs and settings."""

import csv
import io
import logging

from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.authtoken.models import Token
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Profile
from accounts.orgs import set_role
from accounts.roles import get_profile
from recruiting.services import jobs as job_search

from ..models import ActivityLog, Application, ExternalSearchLog, JobPost, JobReport
from ..serializers import (
    ActivityLogSerializer,
    AdminUserSerializer,
    ExternalSearchLogSerializer,
    JobReportSerializer,
)
from ..services import integrations, stats
from ..services.platform import (
    SETTING_HELP,
    all_settings,
    get_setting,
    log_activity,
    notify,
    set_setting,
)
from .common import IsAdmin, Page, error, not_found, number

logger = logging.getLogger(__name__)
User = get_user_model()
ADMIN = [permissions.IsAuthenticated, IsAdmin]


def _users():
    return User.objects.select_related(
        "profile", "profile__organization", "candidate_profile"
    ).annotate(
        job_count=Count("job_posts", distinct=True),
        application_count=Count("applications", distinct=True),
        resume_count=Count("candidate_resumes", distinct=True),
    )


class AdminUserListView(APIView):
    """Candidates or recruiters (``role``), filtered by ``status`` and ``search``."""

    permission_classes = ADMIN

    def get(self, request):
        queryset = _filtered_users(request.query_params)
        paginator = Page()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(AdminUserSerializer(page, many=True).data)


def _filtered_users(params):
    """Users filtered by ``role``, ``status`` and ``search`` (shared by the list and the export)."""
    queryset = _users()
    role = params.get("role", "")
    if role == "admin":
        queryset = queryset.filter(is_staff=True)
    elif role in {Profile.Role.CANDIDATE, Profile.Role.RECRUITER}:
        queryset = queryset.filter(is_staff=False, profile__role=role)
    state = params.get("status", "")
    if state == "active":
        queryset = queryset.filter(is_active=True)
    elif state == "inactive":
        queryset = queryset.filter(is_active=False)
    elif state == "pending":
        queryset = queryset.filter(profile__approved=False)
    search = (params.get("search") or "").strip()
    if search:
        queryset = queryset.filter(
            Q(username__icontains=search)
            | Q(email__icontains=search)
            | Q(candidate_profile__full_name__icontains=search)
            | Q(profile__organization__name__icontains=search)
            | Q(profile__organization__domain__icontains=search)
        )
    return queryset.order_by("-date_joined")


class AdminUserDetailView(APIView):
    """PATCH ``is_active``, ``approved`` or ``role``; DELETE removes the account."""

    permission_classes = ADMIN

    def _guard(self, request, user):
        if user.pk == request.user.pk:
            return error("You cannot change or delete your own administrator account here.")
        if user.is_superuser and not request.user.is_superuser:
            return error(
                "Only a superuser can change another superuser.", status.HTTP_403_FORBIDDEN
            )
        return None

    def patch(self, request, pk):
        user = User.objects.filter(pk=pk).first()
        if user is None:
            return not_found("That user")
        blocked = self._guard(request, user)
        if blocked:
            return blocked
        data = request.data
        profile = get_profile(user)
        changes = []
        if "is_active" in data:
            if not isinstance(data["is_active"], bool):
                return error("is_active must be true or false.")
            user.is_active = data["is_active"]
            user.save(update_fields=["is_active"])
            if not user.is_active:
                Token.objects.filter(user=user).delete()  # sign them out everywhere
            changes.append("activated" if user.is_active else "deactivated")
        if "approved" in data:
            if not isinstance(data["approved"], bool):
                return error("approved must be true or false.")
            profile.approved = data["approved"]
            profile.save(update_fields=["approved", "updated_at"])
            changes.append("approved" if profile.approved else "approval withdrawn")
            notify(
                user,
                "Recruiter access approved"
                if profile.approved
                else "Recruiter access not approved",
                "You can now post jobs and search candidates."
                if profile.approved
                else "An administrator has not approved recruiter access for this account.",
                "/dashboard",
                email=True,
            )
        if "role" in data:
            if data["role"] not in Profile.Role.values:
                return error("Role must be candidate or recruiter.")
            if user.is_staff:
                return error(
                    "Administrators keep full access; change staff status in Django admin."
                )
            problem = set_role(user, profile, data["role"])
            if problem:
                return error(problem)
            changes.append(f"role set to {profile.role}")
        if not changes:
            return error("Nothing to change.")
        log_activity(
            request.user, "admin.user_update", f"{user.username}: {', '.join(changes)}", user
        )
        return Response(AdminUserSerializer(_users().get(pk=user.pk)).data)

    def delete(self, request, pk):
        user = User.objects.filter(pk=pk).first()
        if user is None:
            return not_found("That user")
        blocked = self._guard(request, user)
        if blocked:
            return blocked
        if (
            user.is_superuser
            and not User.objects.filter(is_superuser=True).exclude(pk=user.pk).exists()
        ):
            return error("You cannot delete the last superuser.")
        name = user.username
        user.delete()
        log_activity(request.user, "admin.user_delete", f"Deleted the account {name}")
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminReportListView(APIView):
    permission_classes = ADMIN

    def get(self, request):
        queryset = JobReport.objects.select_related("job", "reporter")
        if request.query_params.get("status"):
            queryset = queryset.filter(status=request.query_params["status"])
        paginator = Page()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(JobReportSerializer(page, many=True).data)


class AdminReportDetailView(APIView):
    permission_classes = ADMIN

    def patch(self, request, pk):
        report = JobReport.objects.select_related("job").filter(pk=pk).first()
        if report is None:
            return not_found("That report")
        new_status = request.data.get("status")
        if new_status not in JobReport.Status.values:
            return error("Status must be open, resolved or dismissed.")
        report.status = new_status
        report.save(update_fields=["status"])
        if request.data.get("hide_job") is True and not report.job.hidden_by_admin:
            report.job.hidden_by_admin = True
            report.job.save(update_fields=["hidden_by_admin", "updated_at"])
            notify(
                report.job.recruiter,
                "Job hidden by an administrator",
                f"'{report.job.title}' was hidden after a report review.",
                "/manage-jobs",
            )
        log_activity(
            request.user,
            f"report.{new_status}",
            f"Report on '{report.job.title}' {new_status}",
            report,
        )
        return Response(JobReportSerializer(report).data)


class AdminIntegrationsView(APIView):
    """GET: every integration as a card. PATCH: turn sources on or off and set the job country."""

    permission_classes = ADMIN

    def get(self, request):
        return Response(_integrations_payload())

    def patch(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        changed = []
        try:
            if "enabled" in data:
                toggles = data["enabled"]
                if not isinstance(toggles, dict):
                    return error("Send enabled as an object of integration names and true/false.")
                disabled = set(get_setting("disabled_integrations") or [])
                for key, on in toggles.items():
                    if key not in integrations.TOGGLEABLE:
                        return error(f"{key} cannot be turned on or off.")
                    if not isinstance(on, bool):
                        return error("Use true or false to turn an integration on or off.")
                    (disabled.discard if on else disabled.add)(key)
                    changed.append(f"{key} {'on' if on else 'off'}")
                set_setting("disabled_integrations", sorted(disabled))
            if "job_search_country" in data:
                set_setting("job_search_country", data["job_search_country"])
                changed.append(f"job country {data['job_search_country'] or 'from .env'}")
        except ValueError as problem:
            return error(str(problem))
        if not changed:
            return error("Nothing to change.")
        log_activity(request.user, "admin.integrations", f"Integrations: {', '.join(changed)}")
        return Response(_integrations_payload())


class AdminIntegrationTestView(APIView):
    """POST: a small live request against one integration."""

    permission_classes = ADMIN

    def post(self, request, key):
        ok, message = integrations.test_integration(key)
        log_activity(
            request.user, "admin.integrations", f"Tested {key}: {'ok' if ok else 'failed'}"
        )
        return Response({"ok": ok, "message": message, "payload": _integrations_payload()})


def _integrations_payload() -> dict:
    cards, job_settings = integrations.integration_cards()
    logs = ExternalSearchLog.objects.select_related("user")[:25]
    return {
        "cards": cards,
        "job_settings": job_settings,
        "countries": job_search.COUNTRIES,
        "recent_external_searches": ExternalSearchLogSerializer(logs, many=True).data,
    }


class AdminActivityView(APIView):
    permission_classes = ADMIN

    def get(self, request):
        queryset = ActivityLog.objects.select_related("actor")
        params = request.query_params
        if params.get("action"):
            queryset = queryset.filter(action__startswith=params["action"])
        search = (params.get("search") or "").strip()
        if search:
            queryset = queryset.filter(
                Q(description__icontains=search) | Q(actor__username__icontains=search)
            )
        paginator = Page()
        page = paginator.paginate_queryset(queryset, request, view=self)
        response = paginator.get_paginated_response(ActivityLogSerializer(page, many=True).data)
        response.data["actions"] = sorted(
            {
                action.split(".")[0]
                for action in ActivityLog.objects.values_list("action", flat=True).distinct()[:200]
            }
        )
        return response


class AdminSettingsView(APIView):
    permission_classes = ADMIN

    def get(self, request):
        return Response({"settings": all_settings(), "help": SETTING_HELP})

    def put(self, request):
        if not isinstance(request.data, dict):
            return error("Send the settings as an object.")
        try:
            for key, value in request.data.items():
                set_setting(key, value)
        except ValueError as problem:
            return error(str(problem))
        log_activity(
            request.user, "admin.settings", f"Changed settings: {', '.join(request.data.keys())}"
        )
        return Response({"settings": all_settings(), "help": SETTING_HELP})


class AdminAnalyticsView(APIView):
    permission_classes = ADMIN

    def get(self, request):
        days = number(request.query_params.get("days"), int) or 30
        return Response(stats.platform_analytics(days))


def _csv(filename: str, header: list[str], rows) -> HttpResponse:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(header)
    for row in rows:
        # A leading =, +, - or @ would run as a formula in spreadsheet apps.
        writer.writerow(
            [f"'{v}" if isinstance(v, str) and v[:1] in {"=", "+", "-", "@"} else v for v in row]
        )
    response = HttpResponse(buffer.getvalue(), content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


class AdminUserExportView(APIView):
    permission_classes = ADMIN

    def get(self, request):
        rows = [
            [
                user.username,
                user.email,
                AdminUserSerializer().get_full_name(user),
                AdminUserSerializer().get_role(user),
                "active" if user.is_active else "deactivated",
                "yes" if AdminUserSerializer().get_approved(user) else "no",
                user.date_joined.strftime("%Y-%m-%d"),
                user.last_login.strftime("%Y-%m-%d") if user.last_login else "",
                user.job_count,
                user.application_count,
                user.resume_count,
            ]
            for user in _filtered_users(request.query_params)[:10000]
        ]
        log_activity(request.user, "admin.export_users", f"Exported {len(rows)} users")
        return _csv(
            f"users_{timezone.localtime().strftime('%Y%m%d_%H%M')}.csv",
            [
                "username",
                "email",
                "name",
                "role",
                "status",
                "approved",
                "joined",
                "last sign-in",
                "job posts",
                "applications",
                "resumes",
            ],
            rows,
        )


class AdminUserDetailInfoView(APIView):
    """Everything an administrator needs about one account."""

    permission_classes = ADMIN

    def get(self, request, pk):
        user = _users().filter(pk=pk).first()
        if user is None:
            return not_found("That user")
        jobs = JobPost.objects.filter(recruiter=user).annotate(applicants=Count("applications"))[
            :20
        ]
        applications = Application.objects.filter(candidate=user).select_related("job")[:20]
        activity = ActivityLog.objects.filter(actor=user)[:20]
        profile = getattr(user, "candidate_profile", None)
        return Response(
            {
                "user": AdminUserSerializer(user).data,
                "profile": {
                    "headline": profile.headline,
                    "location": profile.location,
                    "phone": profile.phone,
                    "skills": profile.skills[:20],
                    "completion": profile.completion(has_resume=user.resume_count > 0),
                }
                if profile
                else None,
                "jobs": [
                    {
                        "id": job.id,
                        "title": job.title,
                        "status": job.get_status_display(),
                        "applicants": job.applicants,
                        "created_at": job.created_at,
                    }
                    for job in jobs
                ],
                "applications": [
                    {
                        "id": app.id,
                        "job": app.job.title,
                        "company": app.job.company,
                        "status": app.get_status_display(),
                        "created_at": app.created_at,
                    }
                    for app in applications
                ],
                "activity": ActivityLogSerializer(activity, many=True).data,
            }
        )


class AdminActivityExportView(APIView):
    permission_classes = ADMIN

    def get(self, request):
        queryset = ActivityLog.objects.select_related("actor")
        if request.query_params.get("action"):
            queryset = queryset.filter(action__startswith=request.query_params["action"])
        search = (request.query_params.get("search") or "").strip()
        if search:
            queryset = queryset.filter(
                Q(description__icontains=search) | Q(actor__username__icontains=search)
            )
        rows = [
            [
                timezone.localtime(log.created_at).strftime("%Y-%m-%d %H:%M:%S"),
                log.actor.username if log.actor else "system",
                log.action,
                log.description,
                log.target_type,
                log.target_id,
            ]
            for log in queryset[:50000]
        ]
        return _csv(
            f"activity_{timezone.localtime().strftime('%Y%m%d_%H%M')}.csv",
            ["time", "user", "action", "description", "target type", "target id"],
            rows,
        )
