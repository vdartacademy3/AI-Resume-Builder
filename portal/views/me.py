"""Dashboard, candidate profile, candidate resumes and notifications."""

from django.db.models import Count
from rest_framework import permissions, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from django.contrib.auth import get_user_model

from accounts.models import Profile
from accounts.orgs import org_of, organization_payload
from accounts.permissions import IsCandidate
from accounts.roles import is_pending_recruiter
from recruiting.models import CandidateResume
from recruiting.serializers import CandidatePortalSerializer
from recruiting.services.ingest import (
    RESUME_EXTENSIONS,
    UploadItem,
    ingest_item,
    max_upload_bytes,
)
from recruiting.views.common import create_builder_resume, resume_file_response

from ..models import Application, CandidateProfile, JobPost, Notification
from ..serializers import CandidateProfileSerializer, NotificationSerializer
from ..services import stats
from ..services.platform import get_setting, log_activity, notify
from .common import Page, error, is_recruiter, not_found

User = get_user_model()

CANDIDATE = [permissions.IsAuthenticated, IsCandidate]


class DashboardView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        if user.is_staff:
            data = stats.admin_dashboard()
        elif is_recruiter(user):
            data = stats.recruiter_dashboard(user)
        elif is_pending_recruiter(user):
            data = {"role": "recruiter", "pending_approval": True, "stats": {}}
        else:
            data = stats.candidate_dashboard(user)
        data["announcement"] = get_setting("announcement")
        data["unread_notifications"] = Notification.objects.filter(user=user, is_read=False).count()
        return Response(data)


def _profile(user):
    profile, created = CandidateProfile.objects.get_or_create(user=user)
    if created:
        # Start from what the latest resume already says, so the profile is not empty.
        resume = CandidateResume.objects.filter(owner=user).first()
        if resume is not None:
            profile.full_name = resume.name
            profile.phone = resume.phone
            profile.location = resume.location
            profile.skills = resume.skills[:40]
            profile.years_experience = resume.experience_years
            profile.links = {
                key: value
                for key, value in (
                    ("linkedin", resume.linkedin),
                    ("github", resume.github),
                    ("portfolio", resume.portfolio),
                )
                if value
            }
            profile.save()
    return profile


class ProfileView(APIView):
    permission_classes = CANDIDATE

    def _payload(self, profile):
        has_resume = CandidateResume.objects.filter(owner=profile.user).exists()
        data = CandidateProfileSerializer(profile).data
        data["completion"] = profile.completion(has_resume=has_resume)
        data["missing"] = [
            label
            for field, label in (
                ("job_status", "job status"),
                ("full_name", "full name"),
                ("headline", "headline"),
                ("phone", "phone number"),
                ("location", "location"),
                ("about", "about you"),
                ("skills", "skills"),
                ("education", "education"),
                ("experience", "work experience"),
            )
            if not getattr(profile, field)
        ] + ([] if has_resume else ["a resume"])
        return data

    def get(self, request):
        return Response(self._payload(_profile(request.user)))

    def put(self, request):
        profile = _profile(request.user)
        serializer = CandidateProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        log_activity(request.user, "profile.update", "Updated their profile", profile)
        return Response(self._payload(profile))


class MyResumeListView(APIView):
    """A candidate's uploaded resumes (several may be kept) and Builder resumes for applying."""

    permission_classes = CANDIDATE
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    throttle_scope = "recruiting_upload"

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.request.method == "POST" else []

    def get(self, request):
        resumes = CandidateResume.objects.filter(owner=request.user)
        used = dict(
            Application.objects.filter(candidate=request.user, resume__isnull=False)
            .values_list("resume_id")
            .annotate(total=Count("id"))
        )
        rows = []
        for resume in resumes:
            data = CandidatePortalSerializer(resume).data
            data["application_count"] = used.get(resume.pk, 0)
            rows.append(data)
        return Response({"results": rows})

    def post(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            return error("Choose a resume file to upload.")
        if upload.size > max_upload_bytes():
            return error(f"Files must be {max_upload_bytes() // (1024 * 1024)} MB or smaller.")
        if not upload.name.lower().endswith(RESUME_EXTENSIONS):
            return error("Unsupported file type. Upload a PDF, DOCX or TXT file.")
        if CandidateResume.objects.filter(owner=request.user).count() >= 10:
            return error("You can keep up to 10 resumes. Delete one before uploading another.")
        outcome = ingest_item(
            UploadItem(upload.name, content=upload.read()),
            uploaded_by=request.user,
            owner=request.user,
            source="Candidate portal",
            replace_existing=False,
        )
        if outcome.status == "error":
            return error(outcome.error)
        if outcome.status == "duplicate":
            return error("You have already uploaded this exact file.", status.HTTP_409_CONFLICT)
        resume = CandidateResume.objects.get(pk=outcome.resume_id)
        log_activity(request.user, "resume.upload", f"Uploaded {upload.name}", resume)
        return Response(CandidatePortalSerializer(resume).data, status=status.HTTP_201_CREATED)


class MyResumeDetailView(APIView):
    permission_classes = CANDIDATE

    def get(self, request, pk):
        resume = CandidateResume.objects.filter(pk=pk, owner=request.user).first()
        if resume is None:
            return not_found("That resume")
        return resume_file_response(resume)

    def post(self, request, pk):
        """Create a Resume Builder resume from this uploaded resume."""
        resume = CandidateResume.objects.filter(pk=pk, owner=request.user).first()
        if resume is None:
            return not_found("That resume")
        created, problem = create_builder_resume(
            resume, request, fallback_name=request.user.username, fallback_email=request.user.email
        )
        if problem:
            return error(problem)
        log_activity(
            request.user, "resume.to_builder", "Opened an uploaded resume in the Builder", created
        )
        return Response({"resume_id": created.pk}, status=status.HTTP_201_CREATED)

    def delete(self, request, pk):
        resume = CandidateResume.objects.filter(pk=pk, owner=request.user).first()
        if resume is None:
            return not_found("That resume")
        name = resume.original_filename or resume.name
        resume.delete()
        log_activity(request.user, "resume.delete", f"Deleted resume {name}")
        return Response(status=status.HTTP_204_NO_CONTENT)


class NotificationListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        queryset = Notification.objects.filter(user=request.user)
        if request.query_params.get("unread") in {"1", "true"}:
            queryset = queryset.filter(is_read=False)
        paginator = Page()
        page = paginator.paginate_queryset(queryset, request, view=self)
        response = paginator.get_paginated_response(NotificationSerializer(page, many=True).data)
        response.data["unread"] = Notification.objects.filter(
            user=request.user, is_read=False
        ).count()
        response.data["announcement"] = get_setting("announcement")
        return response

    def post(self, request):
        """Mark every notification as read."""
        updated = Notification.objects.filter(user=request.user, is_read=False).update(is_read=True)
        return Response({"updated": updated})


class NotificationDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        notification = Notification.objects.filter(pk=pk, user=request.user).first()
        if notification is None:
            return not_found("That notification")
        notification.is_read = bool(request.data.get("is_read", True))
        notification.save(update_fields=["is_read"])
        return Response(NotificationSerializer(notification).data)

    def delete(self, request, pk):
        deleted, _ = Notification.objects.filter(pk=pk, user=request.user).delete()
        if not deleted:
            return not_found("That notification")
        return Response(status=status.HTTP_204_NO_CONTENT)


class OrganizationView(APIView):
    """GET: the recruiter's organisation and colleagues. PATCH ``name``: rename the workspace."""

    permission_classes = [permissions.IsAuthenticated]

    def _organization(self, request):
        if not is_recruiter(request.user) or request.user.is_staff:
            return None
        return org_of(request.user)

    def get(self, request):
        organization = self._organization(request)
        if organization is None:
            return error("Organisation workspaces are for recruiters.", status.HTTP_403_FORBIDDEN)
        members = (
            User.objects.filter(profile__organization=organization, is_active=True)
            .select_related("profile")
            .annotate(job_count=Count("job_posts", distinct=True))
            .order_by("date_joined")
        )
        jobs = JobPost.objects.filter(organization=organization)
        applications = Application.objects.filter(job__organization=organization)
        return Response(
            {
                "organization": organization_payload(organization),
                "members": [
                    {
                        "id": member.id,
                        "username": member.username,
                        "email": member.email,
                        "approved": member.profile.approved,
                        "job_count": member.job_count,
                        "date_joined": member.date_joined,
                        "is_me": member.pk == request.user.pk,
                    }
                    for member in members
                ],
                "stats": {
                    "jobs": jobs.count(),
                    "open_jobs": jobs.filter(status=JobPost.Status.OPEN).count(),
                    "applications": applications.count(),
                    "pool": CandidateResume.objects.filter(organization=organization).count(),
                },
            }
        )

    def patch(self, request):
        organization = self._organization(request)
        if organization is None:
            return error("Organisation workspaces are for recruiters.", status.HTTP_403_FORBIDDEN)
        name = str(request.data.get("name") or "").strip()
        if not 2 <= len(name) <= 150:
            return error("Enter a name between 2 and 150 characters.")
        organization.name = name
        organization.save(update_fields=["name"])
        log_activity(request.user, "organization.rename", f"Renamed the workspace to {name}")
        return self.get(request)


class OrganizationMemberView(APIView):
    """POST ``{"approve": true|false}``: a recruiter approves or declines a colleague who asked to
    join the organisation. Declined people become candidate accounts."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        if not is_recruiter(request.user) or request.user.is_staff:
            return error("Organisation workspaces are for recruiters.", status.HTTP_403_FORBIDDEN)
        organization = org_of(request.user)
        member = (
            Profile.objects.select_related("user")
            .filter(user_id=pk, organization=organization, role=Profile.Role.RECRUITER)
            .exclude(user=request.user)
            .first()
        )
        if member is None:
            return not_found("That colleague")
        approve = request.data.get("approve")
        if not isinstance(approve, bool):
            return error("Send approve as true or false.")
        if approve:
            member.approved = True
            member.save(update_fields=["approved", "updated_at"])
            notify(
                member.user,
                f"You joined {organization.name}",
                f"{request.user.username} approved you. You can now use the recruiter portal.",
                "/dashboard",
                email=True,
            )
            action = "approved"
        else:
            member.role = Profile.Role.CANDIDATE
            member.organization = None
            member.approved = True
            member.save(update_fields=["role", "organization", "approved", "updated_at"])
            notify(
                member.user,
                f"Your request to join {organization.name} was declined",
                "Your account is now a candidate account. Contact your company if this is a "
                "mistake.",
                "/dashboard",
                email=True,
            )
            action = "declined"
        log_activity(
            request.user,
            f"organization.member_{action}",
            f"{action.title()} {member.user.username} for {organization.name}",
        )
        return OrganizationView().get(request)
