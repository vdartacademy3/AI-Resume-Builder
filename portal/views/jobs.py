"""Recruitment posts: recruiters publish and manage them, candidates browse and apply."""

from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import IsCandidate, IsRecruiter
from recruiting.models import CandidateResume

from ..models import Application, CandidateProfile, JobPost, JobReport, SavedJob
from ..serializers import ApplySerializer, JobPostSerializer, ReportSerializer
from ..services.lifecycle import close_expired_jobs
from ..services.matching import score_candidate
from ..services.platform import get_setting, log_activity, notify
from .common import org_of, Page, can_manage, error, is_candidate, managed_jobs, not_found, number

ORDERING = {
    "newest": "-created_at",
    "oldest": "created_at",
    "salary": "-salary_max",
    "title": "title",
}


def _filter_jobs(queryset, params):
    search = (params.get("search") or "").strip()
    if search:
        queryset = queryset.filter(
            Q(title__icontains=search)
            | Q(company__icontains=search)
            | Q(description__icontains=search)
            | Q(skills__icontains=search)
        )
    for field in ("company", "location"):
        if params.get(field):
            queryset = queryset.filter(**{f"{field}__icontains": params[field].strip()})
    if params.get("skill"):
        queryset = queryset.filter(skills__icontains=params["skill"].strip())
    for field in ("employment_type", "work_mode", "status"):
        if params.get(field):
            queryset = queryset.filter(**{field: params[field]})
    min_salary = number(params.get("min_salary"), int)
    if min_salary:
        queryset = queryset.filter(Q(salary_max__gte=min_salary) | Q(salary_min__gte=min_salary))
    max_experience = number(params.get("max_experience"))
    if max_experience is not None and params.get("max_experience") != "":
        queryset = queryset.filter(experience_min__lte=max_experience)
    return queryset.order_by(ORDERING.get(params.get("ordering", ""), "-created_at"))


def _public_jobs():
    close_expired_jobs()
    return JobPost.objects.filter(status=JobPost.Status.OPEN, hidden_by_admin=False)


class WriteThrottleMixin:
    """Rate-limit POST, PATCH and DELETE with the ``portal_write`` scope; reads stay free."""

    throttle_scope = "portal_write"

    def get_throttles(self):
        if self.request.method in {"GET", "HEAD", "OPTIONS"}:
            return []
        return [ScopedRateThrottle()]


def _saved_ids(user):
    if not user.is_authenticated:
        return set()
    return set(SavedJob.objects.filter(user=user).values_list("job_id", flat=True))


def _applied_map(user):
    if not user.is_authenticated:
        return {}
    return {
        job_id: (app_id, app_status)
        for job_id, app_id, app_status in Application.objects.filter(candidate=user).values_list(
            "job_id", "id", "status"
        )
    }


class JobListView(WriteThrottleMixin, APIView):
    """GET: public jobs (or ``scope=mine`` / ``scope=all`` for recruiters and admins). POST: create."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        scope = request.query_params.get("scope", "")
        close_expired_jobs()
        if scope in {"mine", "all"}:
            if scope == "all" and not request.user.is_staff:
                return error("Only administrators can list every job.", status.HTTP_403_FORBIDDEN)
            queryset = managed_jobs(request.user)
            if scope == "mine" and request.user.is_staff:
                queryset = queryset.filter(recruiter=request.user)
            queryset = queryset.annotate(
                application_count=Count("applications", distinct=True),
                open_report_count=Count(
                    "reports", filter=Q(reports__status=JobReport.Status.OPEN), distinct=True
                ),
            )
            if request.query_params.get("hidden") == "1":
                queryset = queryset.filter(hidden_by_admin=True)
            if request.query_params.get("reported") == "1":
                queryset = queryset.filter(open_report_count__gt=0)
        else:
            queryset = _public_jobs()
            if request.query_params.get("saved") in {"1", "true"}:
                queryset = queryset.filter(saved_by__user=request.user)
        queryset = _filter_jobs(queryset.select_related("recruiter"), request.query_params)
        paginator = Page()
        page = paginator.paginate_queryset(queryset, request, view=self)
        context = {
            "request": request,
            "applied": _applied_map(request.user),
            "saved": _saved_ids(request.user),
        }
        return paginator.get_paginated_response(
            JobPostSerializer(page, many=True, context=context).data
        )

    def post(self, request):
        if not IsRecruiter().has_permission(request, self):
            return error(IsRecruiter.message, status.HTTP_403_FORBIDDEN)
        serializer = JobPostSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        job = serializer.save(recruiter=request.user, organization=org_of(request.user))
        log_activity(
            request.user, "job.create", f"Posted '{job.title}' ({job.get_status_display()})", job
        )
        return Response(JobPostSerializer(job, context={"request": request}).data, status=201)


class JobDetailView(WriteThrottleMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _get(self, request, pk):
        job = JobPost.objects.select_related("recruiter").filter(pk=pk).first()
        if job is None:
            return None
        if can_manage(request.user, job) or job.is_public:
            return job
        # Candidates keep access to jobs they applied for, even after they close.
        if Application.objects.filter(job=job, candidate=request.user).exists():
            return job
        return None

    def get(self, request, pk):
        job = self._get(request, pk)
        if job is None:
            return not_found("That job")
        data = JobPostSerializer(
            job,
            context={
                "request": request,
                "applied": _applied_map(request.user),
                "saved": _saved_ids(request.user),
            },
        ).data
        data["can_manage"] = can_manage(request.user, job)
        if data["can_manage"]:
            counts = dict(
                job.applications.values_list("status").annotate(total=Count("id")).order_by()
            )
            data["application_stats"] = counts
            data["application_count"] = sum(counts.values())
        if is_candidate(request.user):
            profile = CandidateProfile.objects.filter(user=request.user).first()
            resume = CandidateResume.objects.filter(owner=request.user).first()
            match = score_candidate(job, resume=resume, profile=profile)
            data["my_match"] = {
                "score": match["score"],
                "eligible": match["eligible"],
                "reasons": match["reasons"],
                "matched_skills": match["matched_skills"],
                "missing_skills": match["missing_skills"],
            }
        return Response(data)

    def patch(self, request, pk):
        job = JobPost.objects.filter(pk=pk).first()
        if job is None or not can_manage(request.user, job):
            return not_found("That job")
        data = request.data.copy() if hasattr(request.data, "copy") else dict(request.data)
        hidden = data.pop("hidden_by_admin", None)
        if hidden is not None and not request.user.is_staff:
            return error("Only administrators can hide a job.", status.HTTP_403_FORBIDDEN)
        serializer = JobPostSerializer(job, data=data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        before = job.status
        job = serializer.save()
        if hidden is not None:
            job.hidden_by_admin = bool(hidden)
            job.save(update_fields=["hidden_by_admin", "updated_at"])
            log_activity(
                request.user,
                "job.hide" if job.hidden_by_admin else "job.unhide",
                f"{'Hid' if job.hidden_by_admin else 'Restored'} '{job.title}'",
                job,
            )
            if job.recruiter_id != request.user.pk:
                notify(
                    job.recruiter,
                    "Job hidden by an administrator" if job.hidden_by_admin else "Job restored",
                    f"'{job.title}' is {'no longer' if job.hidden_by_admin else 'again'} visible to candidates.",
                    "/manage-jobs",
                )
        if before != job.status:
            log_activity(
                request.user,
                f"job.{job.status}",
                f"'{job.title}' is now {job.get_status_display().lower()}",
                job,
            )
        else:
            log_activity(request.user, "job.update", f"Edited '{job.title}'", job)
        return Response(JobPostSerializer(job, context={"request": request}).data)

    def delete(self, request, pk):
        job = JobPost.objects.filter(pk=pk).first()
        if job is None or not can_manage(request.user, job):
            return not_found("That job")
        candidates = list(
            job.applications.exclude(status=Application.Status.WITHDRAWN).select_related(
                "candidate"
            )
        )
        title = job.title
        job.delete()
        for application in candidates:
            notify(
                application.candidate,
                "A job you applied for was removed",
                f"'{title}' is no longer available.",
                "/my-applications",
            )
        log_activity(request.user, "job.delete", f"Deleted '{title}'")
        return Response(status=status.HTTP_204_NO_CONTENT)


class ApplyView(WriteThrottleMixin, APIView):
    permission_classes = [permissions.IsAuthenticated, IsCandidate]

    def post(self, request, pk):
        job = _public_jobs().filter(pk=pk).first()
        if job is None:
            return error("This job is not open for applications.", status.HTTP_404_NOT_FOUND)
        serializer = ApplySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resume = None
        resume_id = serializer.validated_data.get("resume_id")
        if resume_id:
            resume = CandidateResume.objects.filter(pk=resume_id, owner=request.user).first()
            if resume is None:
                return error("Choose one of your own resumes.")
        else:
            resume = CandidateResume.objects.filter(owner=request.user).first()
        profile = CandidateProfile.objects.filter(user=request.user).first()
        if resume is None and not (profile and (profile.skills or profile.experience)):
            return error(
                "Upload a resume or add your skills and experience to your profile before applying."
            )
        match = score_candidate(job, resume=resume, profile=profile)
        now = timezone.now().isoformat()
        try:
            with transaction.atomic():
                application = Application.objects.create(
                    job=job,
                    candidate=request.user,
                    resume=resume,
                    cover_letter=serializer.validated_data.get("cover_letter", "").strip(),
                    match_score=match["score"],
                    match={
                        "components": match["components"],
                        "matched_skills": match["matched_skills"],
                        "missing_skills": match["missing_skills"],
                        "reasons": match["reasons"],
                    },
                    eligible=match["eligible"],
                    history=[{"status": Application.Status.APPLIED, "at": now, "by": "candidate"}],
                )
        except IntegrityError:
            return error("You have already applied for this job.", status.HTTP_409_CONFLICT)
        notify(
            job.recruiter,
            "New application",
            f"{request.user.username} applied for '{job.title}' (match {match['score']:.0f}).",
            f"/applications?job={job.pk}",
            email=True,
        )
        log_activity(request.user, "application.create", f"Applied for '{job.title}'", application)
        from ..serializers import ApplicationSerializer

        return Response(
            ApplicationSerializer(application, context={"request": request}).data, status=201
        )


class ReportJobView(WriteThrottleMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        if not get_setting("job_reports_enabled"):
            return error(
                "Reporting jobs is turned off on this platform.", status.HTTP_403_FORBIDDEN
            )
        job = JobPost.objects.filter(pk=pk).first()
        if job is None:
            return not_found("That job")
        serializer = ReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if JobReport.objects.filter(
            job=job, reporter=request.user, status=JobReport.Status.OPEN
        ).exists():
            return error("You have already reported this job. An administrator will review it.")
        report = JobReport.objects.create(
            job=job, reporter=request.user, reason=serializer.validated_data["reason"].strip()
        )
        log_activity(request.user, "job.report", f"Reported '{job.title}'", report)
        from django.contrib.auth import get_user_model

        for admin in get_user_model().objects.filter(is_staff=True, is_active=True):
            notify(admin, "Job reported", f"'{job.title}' was reported.", "/admin-jobs?tab=reports")
        return Response({"detail": "Thank you. An administrator will review this job."}, status=201)


class SaveJobView(WriteThrottleMixin, APIView):
    """Candidates bookmark jobs: POST saves, DELETE removes."""

    permission_classes = [permissions.IsAuthenticated, IsCandidate]

    def post(self, request, pk):
        job = _public_jobs().filter(pk=pk).first()
        if job is None:
            return not_found("That job")
        SavedJob.objects.get_or_create(user=request.user, job=job)
        return Response({"saved": True}, status=201)

    def delete(self, request, pk):
        SavedJob.objects.filter(user=request.user, job_id=pk).delete()
        return Response({"saved": False})
