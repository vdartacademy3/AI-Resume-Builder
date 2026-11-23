from rest_framework import serializers

from .models import CandidateResume, ScreeningResult, ScreeningRun
from .services.assistant import status_message


class CandidateResumeListSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    experience_years = serializers.FloatField(read_only=True)
    has_file = serializers.SerializerMethodField()
    is_portal_upload = serializers.SerializerMethodField()

    class Meta:
        model = CandidateResume
        fields = (
            "id",
            "name",
            "email",
            "phone",
            "location",
            "qualification",
            "highest_education",
            "skills",
            "experience_months",
            "experience_years",
            "predicted_category",
            "predicted_confidence",
            "linkedin",
            "github",
            "portfolio",
            "visa_status",
            "source",
            "status",
            "status_label",
            "original_filename",
            "file_size",
            "has_file",
            "is_portal_upload",
            "created_at",
            "updated_at",
        )

    # Candidates can hide their contact details from recruiters in their profile settings.
    respect_privacy = True

    def to_representation(self, obj):
        data = super().to_representation(obj)
        # Each organisation sees its own pool status (see services/scope.py).
        status = getattr(obj, "org_status", None)
        if status is None and "statuses" in self.context:
            statuses = self.context["statuses"]
            status = (
                obj.status
                if statuses is None or not obj.owner_id
                else statuses.get(obj.pk, CandidateResume.Status.NEW)
            )
        if status is None and "org_id" in self.context:
            from .services.scope import status_of

            status = status_of(obj, self.context["org_id"])
        if status:
            data["status"] = status
            data["status_label"] = CandidateResume.Status(status).label
        if self.respect_privacy and obj.owner_id:
            profile = getattr(obj.owner, "candidate_profile", None)
            if profile is not None and not profile.contact_visible:
                data["email"] = ""
                data["phone"] = ""
                data["contact_hidden"] = True
            # The candidate's own job status (open to work, hired...) helps recruiters skip.
            if profile is not None and profile.job_status:
                data["job_status"] = profile.job_status
                data["job_status_label"] = profile.get_job_status_display()
        return data

    def get_has_file(self, obj):
        return bool(obj.file)

    def get_is_portal_upload(self, obj):
        return obj.owner_id is not None


class CandidateResumeDetailSerializer(CandidateResumeListSerializer):
    screenings = serializers.SerializerMethodField()

    class Meta(CandidateResumeListSerializer.Meta):
        fields = CandidateResumeListSerializer.Meta.fields + (
            "summary",
            "experience",
            "education",
            "projects",
            "project_titles",
            "internships",
            "certifications",
            "achievements",
            "is_studying",
            "parse_warnings",
            "status_updated_at",
            "text",
            "screenings",
        )

    def get_screenings(self, obj):
        results = obj.screening_results.select_related("run")
        if not self.context.get("all_orgs"):
            # Only this organisation's own screenings.
            results = results.filter(run__organization_id=self.context.get("org_id") or -1)
        return [
            {
                "run_id": result.run_id,
                "job_title": result.run.job_title,
                "score": result.score,
                "rank": result.rank,
                "shortlisted": result.shortlisted,
                "created_at": result.run.created_at,
            }
            for result in results.order_by("-run__created_at")[:10]
        ]


class CandidatePortalSerializer(CandidateResumeDetailSerializer):
    status_message = serializers.SerializerMethodField()
    respect_privacy = False  # the candidate always sees their own details

    class Meta(CandidateResumeDetailSerializer.Meta):
        fields = tuple(
            field
            for field in CandidateResumeDetailSerializer.Meta.fields
            if field not in {"screenings", "text"}
        ) + ("status_message",)

    def get_status_message(self, obj):
        return status_message(obj.status)


class ResumeStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=CandidateResume.Status.choices)


class ScreeningResultSerializer(serializers.ModelSerializer):
    resume = CandidateResumeListSerializer(read_only=True)

    class Meta:
        model = ScreeningResult
        fields = (
            "id",
            "rank",
            "score",
            "breakdown",
            "matched_skills",
            "missing_skills",
            "shortlisted",
            "resume",
        )


class ScreeningRunSerializer(serializers.ModelSerializer):
    created_by = serializers.CharField(source="created_by.username", read_only=True, default="")
    result_count = serializers.IntegerField(read_only=True, default=0)
    shortlisted_count = serializers.IntegerField(read_only=True, default=0)
    top_score = serializers.FloatField(read_only=True, default=None)

    class Meta:
        model = ScreeningRun
        fields = (
            "id",
            "job_title",
            "job_description",
            "job_location",
            "job_type",
            "source",
            "client_manager",
            "client_lead",
            "job_skills",
            "required_years",
            "created_by",
            "created_at",
            "result_count",
            "shortlisted_count",
            "top_score",
        )
        read_only_fields = ("job_skills", "required_years", "created_by", "created_at")


class ScreeningRunCreateSerializer(serializers.Serializer):
    job_title = serializers.CharField(max_length=200, required=False, allow_blank=True)
    job_description = serializers.CharField(min_length=30, max_length=20000)
    job_location = serializers.CharField(max_length=150, required=False, allow_blank=True)
    job_type = serializers.CharField(max_length=40, required=False, allow_blank=True)
    source = serializers.CharField(max_length=60, required=False, allow_blank=True)
    client_manager = serializers.CharField(max_length=100, required=False, allow_blank=True)
    client_lead = serializers.CharField(max_length=100, required=False, allow_blank=True)
    resume_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), required=False, max_length=2000
    )
    include_rejected = serializers.BooleanField(required=False, default=False)


class ShortlistSerializer(serializers.Serializer):
    min_score = serializers.FloatField(required=False, min_value=0, max_value=100)
    max_score = serializers.FloatField(required=False, min_value=0, max_value=100)
    top_n = serializers.IntegerField(required=False, min_value=1, max_value=2000)
    result_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), required=False, max_length=2000
    )
    shortlisted = serializers.BooleanField(required=False, default=True)

    def validate(self, attrs):
        if "result_ids" in attrs:
            return attrs
        if "top_n" not in attrs:
            raise serializers.ValidationError(
                "Provide result_ids, or top_n with an optional score range."
            )
        attrs.setdefault("min_score", 0)
        attrs.setdefault("max_score", 100)
        if attrs["min_score"] > attrs["max_score"]:
            raise serializers.ValidationError(
                {"min_score": "Minimum score must not exceed the maximum."}
            )
        return attrs


class EmailRequestSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["shortlisted", "rejected"])
    resume_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), min_length=1, max_length=100
    )
    subject = serializers.CharField(max_length=200, required=False, allow_blank=True)
    body = serializers.CharField(max_length=5000, required=False, allow_blank=True)


class JobSearchSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=120, required=False, allow_blank=True)
    skills = serializers.CharField(max_length=300, required=False, allow_blank=True)
    location = serializers.CharField(max_length=120, required=False, allow_blank=True)

    def validate(self, attrs):
        if not (attrs.get("title", "").strip() or attrs.get("skills", "").strip()):
            raise serializers.ValidationError("Enter a job title or at least one skill.")
        return attrs


class MatchSerializer(serializers.Serializer):
    job_description = serializers.CharField(min_length=30, max_length=20000)
    job_title = serializers.CharField(max_length=200, required=False, allow_blank=True)


class AssistantSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=1000, trim_whitespace=True)
    history = serializers.ListField(child=serializers.DictField(), required=False, max_length=20)


class DriveImportSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=500)
    source = serializers.CharField(max_length=60, required=False, allow_blank=True)


def scope_context(user) -> dict:
    """Serializer context for a recruiter: their organisation, or every one for administrators."""
    from accounts.orgs import org_id_of

    if user.is_staff:
        return {"org_id": None, "all_orgs": True}
    return {"org_id": org_id_of(user), "all_orgs": False}
