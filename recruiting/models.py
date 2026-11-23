import os
import uuid

from django.conf import settings
from django.db import models


def resume_upload_path(instance, filename):
    extension = os.path.splitext(filename)[1].lower()[:10]
    return f"candidate_resumes/{uuid.uuid4().hex}{extension}"


class CandidateResume(models.Model):
    """A resume in the talent pool, with the fields extracted by the shared parser."""

    class Status(models.TextChoices):
        NEW = "new", "New"
        SCREENED = "screened", "Under review"
        SHORTLISTED = "shortlisted", "Shortlisted"
        REJECTED = "rejected", "Not selected"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="candidate_resumes",
        null=True,
        blank=True,
        help_text="The candidate who uploaded this resume through the candidate portal.",
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name="uploaded_candidate_resumes",
        null=True,
        blank=True,
    )
    organization = models.ForeignKey(
        "accounts.Organization",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="pool_resumes",
        help_text="Organisation whose talent pool holds this uploaded resume. Blank for resumes candidates upload themselves (visible to every organisation).",
    )
    file = models.FileField(upload_to=resume_upload_path, blank=True)
    original_filename = models.CharField(max_length=255, blank=True)
    content_type = models.CharField(max_length=120, blank=True)
    file_size = models.PositiveIntegerField(default=0)
    checksum = models.CharField(max_length=64, db_index=True, blank=True)
    source = models.CharField(max_length=60, default="Upload")

    text = models.TextField(blank=True)
    name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(max_length=254, blank=True, db_index=True)
    phone = models.CharField(max_length=30, blank=True)
    location = models.CharField(max_length=150, blank=True)
    qualification = models.CharField(max_length=40, blank=True)
    highest_education = models.CharField(max_length=40, blank=True)
    linkedin = models.CharField(max_length=200, blank=True)
    github = models.CharField(max_length=200, blank=True)
    portfolio = models.CharField(max_length=200, blank=True)
    skills = models.JSONField(default=list, blank=True)
    summary = models.TextField(blank=True)
    experience = models.TextField(blank=True)
    education = models.TextField(blank=True)
    projects = models.TextField(blank=True)
    project_titles = models.JSONField(default=list, blank=True)
    internships = models.TextField(blank=True)
    certifications = models.TextField(blank=True)
    achievements = models.TextField(blank=True)
    experience_months = models.PositiveIntegerField(default=0)
    visa_status = models.CharField(max_length=150, blank=True)
    is_studying = models.BooleanField(default=False)
    predicted_category = models.CharField(max_length=80, blank=True)
    predicted_confidence = models.FloatField(null=True, blank=True)
    parse_warnings = models.JSONField(default=list, blank=True)

    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.NEW, db_index=True
    )
    status_updated_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.name or self.original_filename or f"Resume {self.pk}"

    @property
    def experience_years(self) -> float:
        return round(self.experience_months / 12, 1)


class ScreeningRun(models.Model):
    """One job description scored against the talent pool."""

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="screening_runs",
    )
    organization = models.ForeignKey(
        "accounts.Organization",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="screening_runs",
        help_text="Organisation that ran the screening.",
    )
    job_title = models.CharField(max_length=200, blank=True)
    job_description = models.TextField()
    job_location = models.CharField(max_length=150, blank=True)
    job_type = models.CharField(max_length=40, blank=True)
    source = models.CharField(max_length=60, blank=True)
    client_manager = models.CharField(max_length=100, blank=True)
    client_lead = models.CharField(max_length=100, blank=True)
    job_skills = models.JSONField(default=list, blank=True)
    required_years = models.FloatField(default=0)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.job_title or f"Screening {self.pk}"


class ScreeningResult(models.Model):
    run = models.ForeignKey(ScreeningRun, on_delete=models.CASCADE, related_name="results")
    resume = models.ForeignKey(
        CandidateResume, on_delete=models.CASCADE, related_name="screening_results"
    )
    score = models.FloatField()
    rank = models.PositiveIntegerField()
    breakdown = models.JSONField(default=dict, blank=True)
    matched_skills = models.JSONField(default=list, blank=True)
    missing_skills = models.JSONField(default=list, blank=True)
    shortlisted = models.BooleanField(default=False, db_index=True)

    class Meta:
        ordering = ["rank"]
        constraints = [
            models.UniqueConstraint(fields=["run", "resume"], name="unique_resume_per_run"),
        ]


class EmailLog(models.Model):
    """Audit trail of candidate notification emails."""

    class Kind(models.TextChoices):
        SHORTLISTED = "shortlisted", "Shortlisted"
        REJECTED = "rejected", "Not selected"

    sent_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    resume = models.ForeignKey(
        CandidateResume, on_delete=models.SET_NULL, null=True, blank=True, related_name="emails"
    )
    organization = models.ForeignKey(
        "accounts.Organization",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="pool_emails",
        help_text="Organisation that sent the email.",
    )
    recipient = models.EmailField(max_length=254)
    kind = models.CharField(max_length=20, choices=Kind.choices)
    subject = models.CharField(max_length=200)
    delivery = models.CharField(max_length=20)
    success = models.BooleanField(default=False)
    error = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class PoolStatus(models.Model):
    """An organisation's own status for a resume a candidate uploaded to the platform.

    Resumes candidates upload themselves are visible to every organisation, so each organisation
    keeps its own new / screened / shortlisted / not selected status for them. Resumes a recruiter
    uploads belong to one organisation and keep their status on the resume itself.
    """

    organization = models.ForeignKey(
        "accounts.Organization", on_delete=models.CASCADE, related_name="pool_statuses"
    )
    resume = models.ForeignKey(
        CandidateResume, on_delete=models.CASCADE, related_name="pool_statuses"
    )
    status = models.CharField(
        max_length=20, choices=CandidateResume.Status.choices, default=CandidateResume.Status.NEW
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "resume"], name="one_pool_status_per_organization"
            )
        ]
