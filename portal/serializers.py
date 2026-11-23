from django.contrib.auth import get_user_model
from rest_framework import serializers

from accounts.roles import get_role
from parsing.skills import normalize_skill_list

from .models import (
    CandidateEmail,
    ActivityLog,
    Application,
    CandidateProfile,
    ExternalSearchLog,
    Interview,
    JobPost,
    JobReport,
    Notification,
)

User = get_user_model()


def clean_skills(value):
    if isinstance(value, str):
        value = value.split(",")
    if not isinstance(value, list):
        raise serializers.ValidationError("Skills must be a list.")
    skills = normalize_skill_list([str(item)[:60] for item in value if str(item).strip()])
    if len(skills) > 40:
        raise serializers.ValidationError("Add at most 40 skills.")
    return skills


class JobPostSerializer(serializers.ModelSerializer):
    recruiter_name = serializers.CharField(source="recruiter.username", read_only=True)
    employment_type_label = serializers.CharField(
        source="get_employment_type_display", read_only=True
    )
    work_mode_label = serializers.CharField(source="get_work_mode_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    application_count = serializers.IntegerField(read_only=True, default=None)
    open_report_count = serializers.IntegerField(read_only=True, default=None)
    my_application = serializers.SerializerMethodField()
    saved = serializers.SerializerMethodField()

    class Meta:
        model = JobPost
        fields = (
            "id",
            "title",
            "company",
            "description",
            "location",
            "employment_type",
            "employment_type_label",
            "work_mode",
            "work_mode_label",
            "salary_min",
            "salary_max",
            "salary_currency",
            "experience_min",
            "experience_max",
            "qualifications",
            "skills",
            "eligibility",
            "openings",
            "closes_on",
            "status",
            "status_label",
            "hidden_by_admin",
            "recruiter",
            "recruiter_name",
            "application_count",
            "open_report_count",
            "my_application",
            "saved",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("recruiter", "hidden_by_admin", "created_at", "updated_at")

    def get_my_application(self, obj):
        applied = self.context.get("applied") or {}
        entry = applied.get(obj.pk)
        if not entry:
            return None
        return {"id": entry[0], "status": entry[1]}

    def get_saved(self, obj):
        return obj.pk in (self.context.get("saved") or set())

    def validate_title(self, value):
        value = value.strip()
        if len(value) < 3:
            raise serializers.ValidationError("Enter a job title of at least 3 characters.")
        return value

    def validate_company(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter the company name.")
        return value

    def validate_description(self, value):
        value = value.strip()
        if len(value) < 30:
            raise serializers.ValidationError("Describe the role in at least 30 characters.")
        return value

    def validate_skills(self, value):
        return clean_skills(value)

    def validate_salary_currency(self, value):
        value = (value or "INR").strip().upper()
        if len(value) != 3 or not value.isalpha():
            raise serializers.ValidationError("Use a 3-letter currency code such as INR or USD.")
        return value

    def validate(self, attrs):
        instance = self.instance
        get = lambda name: attrs.get(name, getattr(instance, name, None))  # noqa: E731
        low, high = get("salary_min"), get("salary_max")
        if low is not None and high is not None and low > high:
            raise serializers.ValidationError(
                {"salary_max": "The maximum salary must be at least the minimum."}
            )
        exp_low, exp_high = get("experience_min") or 0, get("experience_max")
        if exp_low < 0 or (exp_high is not None and exp_high < 0):
            raise serializers.ValidationError({"experience_min": "Experience cannot be negative."})
        if exp_high is not None and exp_low > exp_high:
            raise serializers.ValidationError(
                {"experience_max": "The maximum experience must be at least the minimum."}
            )
        if get("openings") is not None and get("openings") < 1:
            raise serializers.ValidationError({"openings": "There must be at least one opening."})
        return attrs


class InterviewSerializer(serializers.ModelSerializer):
    mode_label = serializers.CharField(source="get_mode_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    job_title = serializers.CharField(source="application.job.title", read_only=True)
    company = serializers.CharField(source="application.job.company", read_only=True)
    candidate_name = serializers.SerializerMethodField()
    application_id = serializers.IntegerField(source="application.id", read_only=True)

    class Meta:
        model = Interview
        fields = (
            "id",
            "application_id",
            "scheduled_at",
            "duration_minutes",
            "mode",
            "mode_label",
            "location",
            "notes",
            "status",
            "status_label",
            "job_title",
            "company",
            "candidate_name",
            "created_at",
        )
        read_only_fields = ("created_at",)

    def get_candidate_name(self, obj):
        return candidate_display_name(obj.application.candidate)

    def validate_duration_minutes(self, value):
        if not 5 <= value <= 480:
            raise serializers.ValidationError("Duration must be between 5 and 480 minutes.")
        return value


def candidate_display_name(user):
    profile = getattr(user, "candidate_profile", None)
    if profile is not None and profile.full_name:
        return profile.full_name
    return user.get_full_name() or user.username


class ApplicationSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    job = serializers.SerializerMethodField()
    candidate = serializers.SerializerMethodField()
    resume = serializers.SerializerMethodField()
    interviews = InterviewSerializer(many=True, read_only=True)
    conversation = serializers.SerializerMethodField()

    class Meta:
        model = Application
        fields = (
            "id",
            "job",
            "candidate",
            "resume",
            "cover_letter",
            "status",
            "status_label",
            "conversation",
            "history",
            "match_score",
            "match",
            "eligible",
            "recruiter_notes",
            "interviews",
            "created_at",
            "updated_at",
        )

    def get_conversation(self, obj):
        emails = list(obj.emails.all())  # prefetched by visible_applications
        inbound = [e for e in emails if e.direction == CandidateEmail.Direction.INBOUND]
        outbound = [e for e in emails if e.direction == CandidateEmail.Direction.OUTBOUND]
        data = {
            "messages": len(emails),
            "unread_for_candidate": sum(1 for e in outbound if not e.read_by_candidate),
            "pending_suggestions": sum(
                1 for e in inbound if e.suggestion == CandidateEmail.Suggestion.PENDING
            ),
            "needs_action": any((e.analysis or {}).get("needs_action") for e in inbound[-1:]),
            "last_at": emails[-1].created_at if emails else None,
        }
        request = self.context.get("request")
        if request is not None and request.user.pk == obj.candidate_id:
            # The reply analysis is for recruiters only.
            data["pending_suggestions"] = 0
            data["needs_action"] = False
        return data

    def get_job(self, obj):
        job = obj.job
        return {
            "id": job.id,
            "title": job.title,
            "company": job.company,
            "organization": job.organization.name if job.organization_id else "",
            "location": job.location,
            "status": job.status,
            "is_public": job.is_public,
        }

    def get_candidate(self, obj):
        data = self._candidate(obj)
        profile = getattr(obj.candidate, "candidate_profile", None)
        data["job_status"] = profile.job_status if profile else ""
        data["job_status_label"] = (
            profile.get_job_status_display() if profile and profile.job_status else ""
        )
        return data

    def _candidate(self, obj):
        user = obj.candidate
        profile = getattr(user, "candidate_profile", None)
        viewer = self.context.get("request").user if self.context.get("request") else None
        hide = (
            profile is not None
            and not profile.contact_visible
            and viewer is not None
            and viewer.pk != user.pk
        )
        resume = obj.resume
        return {
            "id": user.id,
            "username": user.username,
            "name": candidate_display_name(user),
            "email": "" if hide else (user.email or (resume.email if resume else "")),
            "phone": ""
            if hide
            else ((profile.phone if profile else "") or (resume.phone if resume else "")),
            "location": (profile.location if profile else "")
            or (resume.location if resume else ""),
            "headline": profile.headline if profile else "",
            "skills": (
                profile.skills if profile and profile.skills else (resume.skills if resume else [])
            )[:20],
            "years_experience": (
                profile.years_experience
                if profile and profile.years_experience
                else (resume.experience_years if resume else 0)
            ),
            "contact_hidden": hide,
        }

    def get_resume(self, obj):
        resume = obj.resume
        if resume is None:
            return None
        return {
            "id": resume.id,
            "name": resume.name,
            "original_filename": resume.original_filename,
            "has_file": bool(resume.file),
            "skills": resume.skills[:25],
            "experience_years": resume.experience_years,
            "highest_education": resume.highest_education,
        }


class ApplicationCandidateUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[Application.Status.WITHDRAWN])


class ApplicationRecruiterUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=[
            choice
            for choice in Application.Status.values
            if choice not in {Application.Status.WITHDRAWN}
        ],
        required=False,
    )
    recruiter_notes = serializers.CharField(required=False, allow_blank=True, max_length=4000)
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)


class ApplySerializer(serializers.Serializer):
    resume_id = serializers.IntegerField(required=False, allow_null=True)
    cover_letter = serializers.CharField(required=False, allow_blank=True, max_length=5000)


class ReportSerializer(serializers.Serializer):
    reason = serializers.CharField(min_length=10, max_length=500)


class CandidateProfileSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="user.email", read_only=True)
    username = serializers.CharField(source="user.username", read_only=True)

    class Meta:
        model = CandidateProfile
        fields = (
            "username",
            "email",
            "full_name",
            "headline",
            "preferred_role",
            "availability",
            "job_status",
            "job_status_updated_at",
            "preferred_work_mode",
            "preferred_employment_type",
            "preferred_locations",
            "certifications",
            "phone",
            "location",
            "about",
            "skills",
            "education",
            "experience",
            "links",
            "years_experience",
            "contact_visible",
            "updated_at",
        )
        read_only_fields = ("updated_at", "job_status_updated_at")

    def update(self, instance, validated_data):
        if "job_status" in validated_data and validated_data["job_status"] != instance.job_status:
            from django.utils import timezone

            validated_data["job_status_updated_at"] = timezone.now()
        return super().update(instance, validated_data)

    def validate_skills(self, value):
        return clean_skills(value)

    def validate_certifications(self, value):
        if isinstance(value, str):
            value = value.split(",")
        if not isinstance(value, list):
            raise serializers.ValidationError("Certifications must be a list.")
        cleaned = []
        for item in value:
            text = str(item or "").strip()[:150]
            if text and text.lower() not in {c.lower() for c in cleaned}:
                cleaned.append(text)
        if len(cleaned) > 30:
            raise serializers.ValidationError("Add at most 30 certifications.")
        return cleaned

    def validate_preferred_work_mode(self, value):
        if value and value not in JobPost.WorkMode.values:
            raise serializers.ValidationError("Choose on site, remote or hybrid.")
        return value

    def validate_preferred_employment_type(self, value):
        if value and value not in JobPost.EmploymentType.values:
            raise serializers.ValidationError("Choose a valid employment type.")
        return value

    def _clean_entries(self, value, keys, label):
        if not isinstance(value, list):
            raise serializers.ValidationError(f"{label} must be a list.")
        if len(value) > 20:
            raise serializers.ValidationError(f"Add at most 20 {label.lower()} entries.")
        cleaned = []
        for item in value:
            if not isinstance(item, dict):
                raise serializers.ValidationError(f"Each {label.lower()} entry must be an object.")
            entry = {key: str(item.get(key, "") or "").strip()[:500] for key in keys}
            if any(entry.values()):
                cleaned.append(entry)
        return cleaned

    def validate_education(self, value):
        return self._clean_entries(value, ("degree", "institution", "year", "score"), "Education")

    def validate_experience(self, value):
        return self._clean_entries(
            value, ("title", "company", "start", "end", "description"), "Experience"
        )

    def validate_links(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Links must be an object.")
        allowed = ("linkedin", "github", "portfolio")
        links = {}
        for key in allowed:
            url = str(value.get(key, "") or "").strip()[:200]
            if url and not url.startswith(("http://", "https://")):
                url = f"https://{url}"
            if url:
                links[key] = url
        return links

    def validate_years_experience(self, value):
        if not 0 <= value <= 60:
            raise serializers.ValidationError("Enter years of experience between 0 and 60.")
        return value


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ("id", "title", "message", "link", "is_read", "created_at")


class AdminUserSerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()
    approved = serializers.SerializerMethodField()
    job_count = serializers.IntegerField(read_only=True, default=0)
    application_count = serializers.IntegerField(read_only=True, default=0)
    resume_count = serializers.IntegerField(read_only=True, default=0)
    full_name = serializers.SerializerMethodField()
    organization = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "email",
            "full_name",
            "organization",
            "is_active",
            "is_staff",
            "role",
            "approved",
            "date_joined",
            "last_login",
            "job_count",
            "application_count",
            "resume_count",
        )

    def get_role(self, obj):
        return get_role(obj)

    def get_approved(self, obj):
        profile = getattr(obj, "profile", None)
        return obj.is_staff or (profile.approved if profile else True)

    def get_full_name(self, obj):
        return candidate_display_name(obj)

    def get_organization(self, obj):
        profile = getattr(obj, "profile", None)
        organization = profile.organization if profile else None
        return organization.name if organization else ""


class JobReportSerializer(serializers.ModelSerializer):
    job_title = serializers.CharField(source="job.title", read_only=True)
    company = serializers.CharField(source="job.company", read_only=True)
    job_hidden = serializers.BooleanField(source="job.hidden_by_admin", read_only=True)
    reporter_name = serializers.CharField(source="reporter.username", read_only=True, default="")

    class Meta:
        model = JobReport
        fields = (
            "id",
            "job",
            "job_title",
            "company",
            "job_hidden",
            "reporter_name",
            "reason",
            "status",
            "created_at",
        )


class ActivityLogSerializer(serializers.ModelSerializer):
    actor_name = serializers.CharField(source="actor.username", read_only=True, default="")

    class Meta:
        model = ActivityLog
        fields = (
            "id",
            "actor_name",
            "action",
            "description",
            "target_type",
            "target_id",
            "created_at",
        )


class ExternalSearchLogSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source="user.username", read_only=True, default="")

    class Meta:
        model = ExternalSearchLog
        fields = (
            "id",
            "user_name",
            "provider",
            "query",
            "result_count",
            "success",
            "error",
            "created_at",
        )


class ExternalSearchSerializer(serializers.Serializer):
    # Blank = search every enabled source at once and merge the results.
    provider = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    title = serializers.CharField(required=False, allow_blank=True, max_length=150)
    skills = serializers.ListField(
        child=serializers.CharField(max_length=60), required=False, max_length=15
    )
    location = serializers.CharField(required=False, allow_blank=True, max_length=150)
    min_years = serializers.FloatField(required=False, min_value=0, max_value=50, default=0)
    education = serializers.CharField(required=False, allow_blank=True, max_length=150)
    keywords = serializers.CharField(required=False, allow_blank=True, max_length=200)
    page_token = serializers.CharField(required=False, allow_blank=True, max_length=2000)
    sort = serializers.ChoiceField(choices=["", "followers"], required=False, default="")
    open_to_work_only = serializers.BooleanField(required=False, default=False)


class CandidateEmailSerializer(serializers.ModelSerializer):
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)
    channel_label = serializers.CharField(source="get_channel_display", read_only=True)
    delivery_label = serializers.CharField(source="get_delivery_display", read_only=True)
    sent_by_name = serializers.SerializerMethodField()
    suggested_label = serializers.SerializerMethodField()
    job_title = serializers.SerializerMethodField()
    organization_name = serializers.SerializerMethodField()

    class Meta:
        model = CandidateEmail
        fields = (
            "id",
            "application",
            "resume",
            "direction",
            "kind",
            "kind_label",
            "channel",
            "channel_label",
            "subject",
            "body",
            "from_email",
            "to_email",
            "sent_by_name",
            "delivery",
            "delivery_label",
            "error",
            "analysis",
            "suggested_status",
            "suggested_label",
            "suggestion",
            "job_title",
            "organization_name",
            "created_at",
        )

    # Fields only recruiters see: the analysis, suggestions and delivery problems.
    RECRUITER_ONLY = ("analysis", "suggested_status", "suggested_label", "suggestion", "error")

    def to_representation(self, obj):
        data = super().to_representation(obj)
        if self.context.get("candidate_view"):
            for field in self.RECRUITER_ONLY:
                data.pop(field, None)
        return data

    def get_sent_by_name(self, obj):
        return obj.sent_by.get_username() if obj.sent_by else ""

    def get_suggested_label(self, obj):
        if not obj.suggested_status:
            return ""
        return dict(Application.Status.choices).get(obj.suggested_status, obj.suggested_status)

    def get_job_title(self, obj):
        return obj.application.job.title if obj.application_id else ""

    def get_organization_name(self, obj):
        return obj.organization.name if obj.organization_id else ""


class SendEmailSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(
        choices=[c for c in CandidateEmail.Kind.values if c != CandidateEmail.Kind.REPLY]
    )
    subject = serializers.CharField(max_length=200)
    body = serializers.CharField(max_length=20000)
    set_status = serializers.ChoiceField(
        choices=[c for c in Application.Status.values if c != Application.Status.WITHDRAWN],
        required=False,
        allow_blank=True,
    )


class ReplySerializer(serializers.Serializer):
    body = serializers.CharField(max_length=20000)
    subject = serializers.CharField(max_length=200, required=False, allow_blank=True)
