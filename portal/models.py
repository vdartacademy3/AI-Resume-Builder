"""Job board, applications, interviews, notifications and platform administration."""

from django.conf import settings
from django.db import models

USER = settings.AUTH_USER_MODEL


class CandidateProfile(models.Model):
    """What a candidate tells recruiters about themselves, separate from any one resume."""

    class Availability(models.TextChoices):
        IMMEDIATELY = "immediately", "Available now"
        TWO_WEEKS = "two_weeks", "Within 2 weeks"
        ONE_MONTH = "one_month", "Within a month"
        THREE_MONTHS = "three_months", "Within 3 months"
        NOT_LOOKING = "not_looking", "Not looking right now"

    user = models.OneToOneField(USER, on_delete=models.CASCADE, related_name="candidate_profile")
    full_name = models.CharField(max_length=150, blank=True)
    headline = models.CharField(max_length=150, blank=True)
    preferred_role = models.CharField(max_length=150, blank=True)
    availability = models.CharField(max_length=20, choices=Availability.choices, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    location = models.CharField(max_length=150, blank=True)
    about = models.TextField(blank=True)
    skills = models.JSONField(default=list, blank=True)
    education = models.JSONField(default=list, blank=True)
    experience = models.JSONField(default=list, blank=True)
    links = models.JSONField(default=dict, blank=True)
    years_experience = models.FloatField(default=0)
    contact_visible = models.BooleanField(
        default=True,
        help_text="Let recruiters see the email address and phone number.",
    )
    updated_at = models.DateTimeField(auto_now=True)

    COMPLETION_FIELDS = (
        "full_name",
        "headline",
        "phone",
        "location",
        "about",
        "skills",
        "education",
        "experience",
    )

    def completion(self, has_resume: bool = False) -> int:
        filled = sum(1 for name in self.COMPLETION_FIELDS if getattr(self, name))
        filled += 1 if self.user.email else 0
        filled += 1 if has_resume else 0
        return round(filled / (len(self.COMPLETION_FIELDS) + 2) * 100)

    def __str__(self):
        return self.full_name or self.user.get_username()


class JobPost(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        OPEN = "open", "Open"
        CLOSED = "closed", "Closed"

    class EmploymentType(models.TextChoices):
        FULL_TIME = "full_time", "Full time"
        PART_TIME = "part_time", "Part time"
        CONTRACT = "contract", "Contract"
        INTERNSHIP = "internship", "Internship"

    class WorkMode(models.TextChoices):
        ONSITE = "onsite", "On site"
        REMOTE = "remote", "Remote"
        HYBRID = "hybrid", "Hybrid"

    recruiter = models.ForeignKey(USER, on_delete=models.CASCADE, related_name="job_posts")
    title = models.CharField(max_length=150)
    company = models.CharField(max_length=150)
    description = models.TextField()
    location = models.CharField(max_length=150, blank=True)
    employment_type = models.CharField(
        max_length=20, choices=EmploymentType.choices, default=EmploymentType.FULL_TIME
    )
    work_mode = models.CharField(max_length=20, choices=WorkMode.choices, default=WorkMode.ONSITE)
    salary_min = models.PositiveIntegerField(null=True, blank=True)
    salary_max = models.PositiveIntegerField(null=True, blank=True)
    salary_currency = models.CharField(max_length=3, default="INR")
    experience_min = models.FloatField(default=0)
    experience_max = models.FloatField(null=True, blank=True)
    qualifications = models.TextField(blank=True)
    skills = models.JSONField(default=list, blank=True)
    eligibility = models.TextField(blank=True, help_text="Who may apply, in plain words.")
    openings = models.PositiveIntegerField(default=1)
    closes_on = models.DateField(null=True, blank=True)
    status = models.CharField(
        max_length=10, choices=Status.choices, default=Status.OPEN, db_index=True
    )
    hidden_by_admin = models.BooleanField(
        default=False, help_text="Hidden from candidates after a review of reports."
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.title} at {self.company}"

    @property
    def is_public(self) -> bool:
        return self.status == self.Status.OPEN and not self.hidden_by_admin


class Application(models.Model):
    class Status(models.TextChoices):
        APPLIED = "applied", "Applied"
        UNDER_REVIEW = "under_review", "Under review"
        SHORTLISTED = "shortlisted", "Shortlisted"
        INTERVIEW = "interview", "Interview"
        OFFERED = "offered", "Offered"
        HIRED = "hired", "Hired"
        REJECTED = "rejected", "Rejected"
        WITHDRAWN = "withdrawn", "Withdrawn"

    job = models.ForeignKey(JobPost, on_delete=models.CASCADE, related_name="applications")
    candidate = models.ForeignKey(USER, on_delete=models.CASCADE, related_name="applications")
    resume = models.ForeignKey(
        "recruiting.CandidateResume",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="applications",
    )
    cover_letter = models.TextField(blank=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.APPLIED, db_index=True
    )
    history = models.JSONField(default=list, blank=True)
    match_score = models.FloatField(null=True, blank=True)
    match = models.JSONField(default=dict, blank=True)
    eligible = models.BooleanField(default=False, db_index=True)
    recruiter_notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["job", "candidate"], name="one_application_per_job")
        ]

    def __str__(self):
        return f"{self.candidate} -> {self.job}"


# Candidates may withdraw until a decision has been made.
WITHDRAWABLE = {
    Application.Status.APPLIED,
    Application.Status.UNDER_REVIEW,
    Application.Status.SHORTLISTED,
    Application.Status.INTERVIEW,
}


class SavedJob(models.Model):
    """A job a candidate bookmarked to come back to."""

    user = models.ForeignKey(USER, on_delete=models.CASCADE, related_name="saved_jobs")
    job = models.ForeignKey(JobPost, on_delete=models.CASCADE, related_name="saved_by")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["user", "job"], name="one_save_per_job")]


class SavedExternalJob(models.Model):
    """A job from a live job board that a candidate bookmarked (a snapshot of the listing)."""

    user = models.ForeignKey(USER, on_delete=models.CASCADE, related_name="saved_external_jobs")
    external_id = models.CharField(max_length=120)
    data = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "external_id"], name="one_save_per_external_job"
            )
        ]


class Interview(models.Model):
    class Mode(models.TextChoices):
        VIDEO = "video", "Video call"
        PHONE = "phone", "Phone"
        ONSITE = "onsite", "On site"

    class Status(models.TextChoices):
        SCHEDULED = "scheduled", "Scheduled"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    application = models.ForeignKey(
        Application, on_delete=models.CASCADE, related_name="interviews"
    )
    scheduled_at = models.DateTimeField(db_index=True)
    duration_minutes = models.PositiveIntegerField(default=30)
    mode = models.CharField(max_length=10, choices=Mode.choices, default=Mode.VIDEO)
    location = models.CharField(max_length=300, blank=True, help_text="Address or meeting link.")
    notes = models.TextField(blank=True)
    status = models.CharField(
        max_length=10, choices=Status.choices, default=Status.SCHEDULED, db_index=True
    )
    created_by = models.ForeignKey(USER, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["scheduled_at"]


class Notification(models.Model):
    user = models.ForeignKey(USER, on_delete=models.CASCADE, related_name="notifications")
    title = models.CharField(max_length=150)
    message = models.CharField(max_length=500, blank=True)
    link = models.CharField(max_length=200, blank=True)
    is_read = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


class JobReport(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        RESOLVED = "resolved", "Resolved"
        DISMISSED = "dismissed", "Dismissed"

    job = models.ForeignKey(JobPost, on_delete=models.CASCADE, related_name="reports")
    reporter = models.ForeignKey(USER, on_delete=models.SET_NULL, null=True, blank=True)
    reason = models.CharField(max_length=500)
    status = models.CharField(
        max_length=10, choices=Status.choices, default=Status.OPEN, db_index=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class ActivityLog(models.Model):
    actor = models.ForeignKey(USER, on_delete=models.SET_NULL, null=True, blank=True)
    action = models.CharField(max_length=60, db_index=True)
    description = models.CharField(max_length=300)
    target_type = models.CharField(max_length=40, blank=True)
    target_id = models.CharField(max_length=40, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


class ExternalSearchLog(models.Model):
    user = models.ForeignKey(USER, on_delete=models.SET_NULL, null=True, blank=True)
    provider = models.CharField(max_length=40, db_index=True)
    query = models.JSONField(default=dict, blank=True)
    result_count = models.PositiveIntegerField(default=0)
    success = models.BooleanField(default=True)
    error = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


class PlatformSetting(models.Model):
    """Key/value platform settings an administrator can change at runtime."""

    key = models.CharField(max_length=60, unique=True)
    value = models.JSONField(default=None, null=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.key
