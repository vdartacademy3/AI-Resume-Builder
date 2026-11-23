"""Applications and interviews, seen from the candidate, recruiter or administrator side."""

from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from recruiting.views.common import resume_file_response

from ..models import WITHDRAWABLE, Application, CandidateProfile, Interview
from ..serializers import (
    ApplicationCandidateUpdateSerializer,
    ApplicationRecruiterUpdateSerializer,
    ApplicationSerializer,
    InterviewSerializer,
)
from ..services.lifecycle import clashing_interview, interview_ics
from ..services.mailbox import recruiters_of
from ..services.platform import log_activity, notify
from .common import Page, can_manage, error, is_candidate, is_recruiter, not_found, org_id_of

STATUS_MESSAGES = {
    Application.Status.UNDER_REVIEW: "Your application is being reviewed.",
    Application.Status.SHORTLISTED: "Good news: you have been shortlisted.",
    Application.Status.EMAIL_SENT: "The recruiter has sent you an email.",
    Application.Status.INTERVIEW_SCHEDULED: "You have been invited to interview.",
    Application.Status.INTERVIEWED: "Your interview is complete. The recruiter will be in touch.",
    Application.Status.ASSESSMENT_PENDING: "An assessment is waiting for you.",
    Application.Status.SELECTED: "Good news: you have been selected.",
    Application.Status.OFFER_SENT: "You have received an offer.",
    Application.Status.OFFER_ACCEPTED: "Your offer acceptance has been recorded.",
    Application.Status.HIRED: "Congratulations, you have been hired.",
    Application.Status.REJECTED: "The recruiter has decided not to move forward this time.",
    Application.Status.ON_HOLD: "Your application is on hold for now.",
}


def visible_applications(user):
    queryset = Application.objects.select_related(
        "job", "job__organization", "candidate", "candidate__candidate_profile", "resume"
    ).prefetch_related("interviews", "emails")
    if user.is_staff:
        return queryset
    if is_recruiter(user):
        # Every recruiter of the organisation sees its applications.
        return queryset.filter(job__organization_id=org_id_of(user) or -1)
    return queryset.filter(candidate=user)


def _filter(queryset, params):
    if params.get("job"):
        queryset = queryset.filter(job_id=params["job"])
    if params.get("status"):
        statuses = [value for value in params["status"].split(",") if value]
        queryset = queryset.filter(status__in=statuses)
    if params.get("eligible") in {"1", "true"}:
        queryset = queryset.filter(eligible=True)
    search = (params.get("search") or "").strip()
    if search:
        queryset = queryset.filter(
            Q(candidate__username__icontains=search)
            | Q(candidate__email__icontains=search)
            | Q(candidate__candidate_profile__full_name__icontains=search)
            | Q(job__title__icontains=search)
            | Q(job__company__icontains=search)
        )
    ordering = {"score": "-match_score", "oldest": "created_at"}.get(
        params.get("ordering", ""), "-created_at"
    )
    return queryset.order_by(ordering)


def _record(application, new_status, actor_label, user=None, note=""):
    """Append a dated entry to the status history and set the new status."""
    entry = {"status": new_status, "at": timezone.now().isoformat(), "by": actor_label}
    if user is not None:
        entry["by_name"] = user.get_username()
    if note:
        entry["note"] = note[:300]
    application.history = [*(application.history or []), entry]
    application.status = new_status
    if new_status == Application.Status.HIRED:
        _mark_hired(application)


def _mark_hired(application) -> None:
    """Set the candidate's job status to Hired so other recruiters can skip them."""
    profile, _ = CandidateProfile.objects.get_or_create(user=application.candidate)
    if profile.job_status == CandidateProfile.JobStatus.HIRED:
        return
    profile.job_status = CandidateProfile.JobStatus.HIRED
    profile.job_status_updated_at = timezone.now()
    profile.save(update_fields=["job_status", "job_status_updated_at", "updated_at"])
    notify(
        application.candidate,
        "Your job status is now Hired",
        f"You were hired for {application.job.title}, so recruiters now see you as hired. "
        "Change it in My Profile if you are still looking.",
        "/profile",
    )


def record_status(application, new_status, user, note="") -> None:
    """A recruiter moves an application to a new stage: history, notification and activity log."""
    _record(application, new_status, "recruiter", user, note)
    application.save(update_fields=["status", "history", "updated_at"])
    notify(
        application.candidate,
        f"{application.job.title}: {application.get_status_display()}",
        STATUS_MESSAGES.get(new_status, "Your application status changed."),
        "/my-tracking",
        email=True,
    )
    log_activity(
        user,
        f"application.{new_status}",
        f"Set {application.candidate.username} to {application.get_status_display()} "
        f"for '{application.job.title}'",
        application,
    )


class ApplicationListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        queryset = _filter(visible_applications(request.user), request.query_params)
        paginator = Page()
        page = paginator.paginate_queryset(queryset, request, view=self)
        response = paginator.get_paginated_response(
            ApplicationSerializer(page, many=True, context={"request": request}).data
        )
        if request.query_params.get("with_counts") in {"1", "true"}:
            # How many applications are at each stage (same filters, any status).
            params = request.query_params.copy()
            params.pop("status", None)
            counted = _filter(visible_applications(request.user), params).order_by()
            response.data["stage_counts"] = dict(
                counted.values_list("status")
                .annotate(total=Count("id"))
                .values_list("status", "total")
            )
        return response


class ApplicationDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        application = visible_applications(request.user).filter(pk=pk).first()
        if application is None:
            return not_found("That application")
        data = ApplicationSerializer(application, context={"request": request}).data
        if application.cover_letter is None:
            data["cover_letter"] = ""
        return Response(data)

    def patch(self, request, pk):
        application = visible_applications(request.user).filter(pk=pk).first()
        if application is None:
            return not_found("That application")
        user = request.user
        manager = can_manage(user, application.job)
        if not manager:
            serializer = ApplicationCandidateUpdateSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            if application.status not in WITHDRAWABLE:
                return error("This application can no longer be withdrawn.")
            _record(application, Application.Status.WITHDRAWN, "candidate", user)
            application.save(update_fields=["status", "history", "updated_at"])
            application.interviews.filter(status=Interview.Status.SCHEDULED).update(
                status=Interview.Status.CANCELLED
            )
            for recruiter in recruiters_of(application.job):
                notify(
                    recruiter,
                    "Application withdrawn",
                    f"{user.username} withdrew from '{application.job.title}'.",
                    f"/candidate-tracking?application={application.pk}",
                )
            log_activity(
                user,
                "application.withdraw",
                f"Withdrew from '{application.job.title}'",
                application,
            )
        else:
            serializer = ApplicationRecruiterUpdateSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            data = serializer.validated_data
            fields = ["updated_at"]
            if "recruiter_notes" in data:
                application.recruiter_notes = data["recruiter_notes"]
                fields.append("recruiter_notes")
            new_status = data.get("status")
            if new_status and new_status != application.status:
                if application.status == Application.Status.WITHDRAWN:
                    return error("The candidate withdrew this application.")
                _record(application, new_status, "recruiter", user, data.get("note", ""))
                fields += ["status", "history"]
            application.save(update_fields=fields)
            if new_status and "status" in fields:
                notify(
                    application.candidate,
                    f"{application.job.title}: {application.get_status_display()}",
                    STATUS_MESSAGES.get(new_status, "Your application status changed."),
                    "/my-tracking",
                    email=True,
                )
                log_activity(
                    user,
                    f"application.{new_status}",
                    f"Set {application.candidate.username} to {application.get_status_display()} for '{application.job.title}'",
                    application,
                )
        application = visible_applications(user).get(pk=application.pk)
        return Response(ApplicationSerializer(application, context={"request": request}).data)


class ApplicationResumeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        application = visible_applications(request.user).filter(pk=pk).first()
        if application is None or application.resume is None:
            return not_found("That resume")
        return resume_file_response(application.resume)


class InterviewListView(APIView):
    """GET: interviews visible to the user. POST: schedule one for an application."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "portal_write"

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.request.method == "POST" else []

    def get(self, request):
        applications = visible_applications(request.user)
        queryset = Interview.objects.filter(application__in=applications).select_related(
            "application__job",
            "application__candidate",
            "application__candidate__candidate_profile",
        )
        when = request.query_params.get("when", "")
        now = timezone.now()
        if when == "upcoming":
            queryset = queryset.filter(scheduled_at__gte=now, status=Interview.Status.SCHEDULED)
        elif when == "past":
            queryset = queryset.filter(
                Q(scheduled_at__lt=now) | ~Q(status=Interview.Status.SCHEDULED)
            ).order_by("-scheduled_at")
        if request.query_params.get("status"):
            queryset = queryset.filter(status=request.query_params["status"])
        paginator = Page()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(InterviewSerializer(page, many=True).data)

    def post(self, request):
        application_id = request.data.get("application")
        application = (
            visible_applications(request.user).filter(pk=application_id).first()
            if str(application_id or "").isdigit()
            else None
        )
        if application is None:
            return not_found("That application")
        if not can_manage(request.user, application.job):
            return error(
                "Only recruiters of the organisation that posted this job can schedule interviews.",
                status.HTTP_403_FORBIDDEN,
            )
        if application.status in {Application.Status.WITHDRAWN, Application.Status.REJECTED}:
            return error(
                "You cannot schedule an interview for a withdrawn or rejected application."
            )
        serializer = InterviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        scheduled_at = serializer.validated_data["scheduled_at"]
        if scheduled_at < timezone.now():
            return error("Choose a date and time in the future.")
        clash = clashing_interview(
            request.user,  # the recruiter running the interview
            scheduled_at,
            serializer.validated_data.get("duration_minutes", 30),
        )
        if clash is not None:
            when = timezone.localtime(clash.scheduled_at).strftime("%d %b, %H:%M")
            return error(
                f"This overlaps another interview at {when} "
                f"({clash.application.candidate.username}, {clash.application.job.title}).",
                status.HTTP_409_CONFLICT,
            )
        interview = serializer.save(application=application, created_by=request.user)
        if application.status != Application.Status.INTERVIEW_SCHEDULED:
            when_text = timezone.localtime(scheduled_at).strftime("%d %b %Y, %H:%M")
            _record(
                application,
                Application.Status.INTERVIEW_SCHEDULED,
                "recruiter",
                request.user,
                f"{interview.get_mode_display()} on {when_text}",
            )
            application.save(update_fields=["status", "history", "updated_at"])
        when = timezone.localtime(scheduled_at).strftime("%d %b %Y, %H:%M")
        notify(
            application.candidate,
            f"Interview scheduled: {application.job.title}",
            f"{interview.get_mode_display()} on {when}. {interview.location}".strip(),
            "/my-tracking",
            email=True,
        )
        log_activity(
            request.user,
            "interview.schedule",
            f"Scheduled an interview with {application.candidate.username} for '{application.job.title}'",
            interview,
        )
        return Response(InterviewSerializer(interview).data, status=status.HTTP_201_CREATED)


class InterviewDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        interview = (
            Interview.objects.select_related("application__job", "application__candidate")
            .filter(pk=pk, application__in=visible_applications(request.user))
            .first()
        )
        if interview is None:
            return not_found("That interview")
        if not can_manage(request.user, interview.application.job):
            return error(
                "Only recruiters of the organisation that posted this job can change interviews.",
                status.HTTP_403_FORBIDDEN,
            )
        data = request.data
        if "scheduled_at" in data:
            parsed = parse_datetime(str(data["scheduled_at"]))
            if parsed is None:
                return error("Enter a valid date and time.")
        serializer = InterviewSerializer(interview, data=data, partial=True)
        serializer.is_valid(raise_exception=True)
        new_time = serializer.validated_data.get("scheduled_at")
        if new_time is not None and new_time != interview.scheduled_at:
            if interview.status != Interview.Status.SCHEDULED:
                return error("Only a scheduled interview can be moved.")
            if new_time < timezone.now():
                return error("Choose a date and time in the future.")
            clash = clashing_interview(
                interview.created_by or interview.application.job.recruiter,
                new_time,
                serializer.validated_data.get("duration_minutes", interview.duration_minutes),
                exclude_id=interview.pk,
            )
            if clash is not None:
                return error(
                    "This overlaps another interview at "
                    f"{timezone.localtime(clash.scheduled_at).strftime('%d %b, %H:%M')}.",
                    status.HTTP_409_CONFLICT,
                )
        before = (interview.scheduled_at, interview.status)
        interview = serializer.save()
        application = interview.application
        if (
            interview.status == Interview.Status.COMPLETED
            and before[1] != Interview.Status.COMPLETED
            and application.status == Application.Status.INTERVIEW_SCHEDULED
        ):
            # Completing the interview moves the candidate on; the recruiter made this change.
            _record(application, Application.Status.INTERVIEWED, "recruiter", request.user)
            application.save(update_fields=["status", "history", "updated_at"])
        if (interview.scheduled_at, interview.status) != before:
            when = timezone.localtime(interview.scheduled_at).strftime("%d %b %Y, %H:%M")
            message = {
                Interview.Status.CANCELLED: "Your interview was cancelled.",
                Interview.Status.COMPLETED: "Your interview is marked as completed.",
            }.get(interview.status, f"Your interview is now on {when}.")
            notify(
                interview.application.candidate,
                f"Interview update: {interview.application.job.title}",
                message,
                "/my-tracking",
                email=True,
            )
            log_activity(request.user, f"interview.{interview.status}", message, interview)
        return Response(InterviewSerializer(interview).data)


class ApplicationBulkView(APIView):
    """Recruiters change the status of several applications at once."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "portal_write"

    def post(self, request):
        if not is_recruiter(request.user):
            return error("Recruiter access is required.", status.HTTP_403_FORBIDDEN)
        ids = request.data.get("ids")
        new_status = request.data.get("status")
        if not isinstance(ids, list) or not ids or len(ids) > 200:
            return error("Choose between 1 and 200 applications.")
        if not all(isinstance(value, int) for value in ids):
            return error("Application ids must be numbers.")
        allowed = {c for c in Application.Status.values if c != Application.Status.WITHDRAWN}
        if new_status not in allowed:
            return error("Choose a valid status.")
        applications = list(
            visible_applications(request.user)
            .filter(pk__in=ids)
            .exclude(status=Application.Status.WITHDRAWN)
        )
        changed = 0
        with transaction.atomic():
            for application in applications:
                if application.status == new_status:
                    continue
                _record(application, new_status, "recruiter", request.user)
                application.save(update_fields=["status", "history", "updated_at"])
                notify(
                    application.candidate,
                    f"{application.job.title}: {application.get_status_display()}",
                    STATUS_MESSAGES.get(new_status, "Your application status changed."),
                    "/my-tracking",
                    email=True,
                )
                changed += 1
        if changed:
            log_activity(
                request.user,
                f"application.bulk_{new_status}",
                f"Set {changed} applications to {Application.Status(new_status).label}",
            )
        return Response({"updated": changed, "skipped": len(ids) - changed})


class ApplicationExportView(APIView):
    """Excel export of the applications the user can see (filters as in the list)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not is_recruiter(request.user):
            return error("Recruiter access is required.", status.HTTP_403_FORBIDDEN)
        from recruiting.services.excel import _workbook
        from recruiting.views.common import xlsx_response

        rows = []
        for app in _filter(visible_applications(request.user), request.query_params)[:5000]:
            profile = getattr(app.candidate, "candidate_profile", None)
            hidden = profile is not None and not profile.contact_visible
            rows.append(
                [
                    app.job.title,
                    app.job.company,
                    (
                        profile.full_name
                        if profile and profile.full_name
                        else app.candidate.username
                    ),
                    "" if hidden else app.candidate.email,
                    "" if hidden else (profile.phone if profile else ""),
                    app.get_status_display(),
                    round(app.match_score, 1) if app.match_score is not None else "",
                    "Yes" if app.eligible else "No",
                    ", ".join((app.match or {}).get("matched_skills", [])),
                    timezone.localtime(app.created_at).strftime("%Y-%m-%d %H:%M"),
                ]
            )
        content = _workbook(
            "Applications",
            [
                ("Job", 30),
                ("Company", 22),
                ("Candidate", 24),
                ("Email", 28),
                ("Phone", 16),
                ("Status", 14),
                ("Match score", 12),
                ("Eligible", 10),
                ("Matched skills", 40),
                ("Applied", 18),
            ],
            rows,
        )
        stamp = timezone.localtime().strftime("%Y%m%d_%H%M")
        return xlsx_response(content, f"applications_{stamp}.xlsx")


class InterviewCalendarView(APIView):
    """An .ics invite for an interview the user can see."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        interview = (
            Interview.objects.select_related("application__job")
            .filter(pk=pk, application__in=visible_applications(request.user))
            .first()
        )
        if interview is None:
            return not_found("That interview")
        response = HttpResponse(
            interview_ics(interview), content_type="text/calendar; charset=utf-8"
        )
        response["Content-Disposition"] = f'attachment; filename="interview-{interview.pk}.ics"'
        return response


__all__ = [
    "ApplicationDetailView",
    "ApplicationListView",
    "ApplicationResumeView",
    "InterviewDetailView",
    "InterviewListView",
    "is_candidate",
]
