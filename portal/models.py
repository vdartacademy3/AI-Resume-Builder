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

    class JobStatus(models.TextChoices):
        """Where the candidate is in their job search, so recruiters know whom to contact."""

        OPEN_TO_WORK = "open_to_work", "Open to work"
        OPEN_TO_OFFERS = "open_to_offers", "Open to offers"
        NOT_LOOKING = "not_looking", "Not looking"
        HIRED = "hired", "Hired"

    user = models.OneToOneField(USER, on_delete=models.CASCADE, related_name="candidate_profile")
    full_name = models.CharField(max_length=150, blank=True)
    headline = models.CharField(max_length=150, blank=True)
    preferred_role = models.CharField(max_length=150, blank=True)
    availability = models.CharField(max_length=20, choices=Availability.choices, blank=True)
    job_status = models.CharField(
        max_length=20,
        choices=JobStatus.choices,
        blank=True,
        db_index=True,
        help_text="Set by the candidate; also set to Hired when a recruiter hires them.",
    )
    job_status_updated_at = models.DateTimeField(null=True, blank=True)
    preferred_work_mode = models.CharField(
        max_length=20, blank=True, help_text="onsite, remote or hybrid; blank for any."
    )
    preferred_employment_type = models.CharField(
        max_length=20, blank=True, help_text="full_time, part_time, contract or internship."
    )
    preferred_locations = models.CharField(max_length=200, blank=True)
    certifications = models.JSONField(default=list, blank=True)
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
    organization = models.ForeignKey(
        "accounts.Organization",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="job_posts",
        help_text="The recruiting organisation; every recruiter in it can manage the post.",
    )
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
        """The recruitment journey, in order. Rejected, on hold and withdrawn can happen anytime."""

        APPLIED = "applied", "Applied"
        UNDER_REVIEW = "under_review", "Under review"
        SHORTLISTED = "shortlisted", "Shortlisted"
        EMAIL_SENT = "email_sent", "Email sent"
        INTERVIEW_SCHEDULED = "interview_scheduled", "Interview scheduled"
        INTERVIEWED = "interviewed", "Interviewed"
        ASSESSMENT_PENDING = "assessment_pending", "Assessment pending"
        SELECTED = "selected", "Selected"
        OFFER_SENT = "offer_sent", "Offer sent"
        OFFER_ACCEPTED = "offer_accepted", "Offer accepted"
        HIRED = "hired", "Hired"
        REJECTED = "rejected", "Rejected"
        ON_HOLD = "on_hold", "On hold"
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


S = Application.Status

UNAVAILABLE_JOB_STATUSES = {
    CandidateProfile.JobStatus.HIRED,
    CandidateProfile.JobStatus.NOT_LOOKING,
}

# The forward path shown as a progress tracker (rejected, on hold and withdrawn branch off it).
JOURNEY = [
    S.APPLIED,
    S.UNDER_REVIEW,
    S.SHORTLISTED,
    S.EMAIL_SENT,
    S.INTERVIEW_SCHEDULED,
    S.INTERVIEWED,
    S.ASSESSMENT_PENDING,
    S.SELECTED,
    S.OFFER_SENT,
    S.OFFER_ACCEPTED,
    S.HIRED,
]

# Candidates may withdraw until a decision has been made.
WITHDRAWABLE = {
    S.APPLIED,
    S.UNDER_REVIEW,
    S.SHORTLISTED,
    S.EMAIL_SENT,
    S.INTERVIEW_SCHEDULED,
    S.INTERVIEWED,
    S.ASSESSMENT_PENDING,
    S.ON_HOLD,
}

# Shortlisted or further along (used by dashboards).
PAST_SHORTLIST = [
    S.SHORTLISTED,
    S.EMAIL_SENT,
    S.INTERVIEW_SCHEDULED,
    S.INTERVIEWED,
    S.ASSESSMENT_PENDING,
    S.SELECTED,
    S.OFFER_SENT,
    S.OFFER_ACCEPTED,
    S.HIRED,
]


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


class CandidateEmail(models.Model):
    """One message in the conversation between an organisation and a candidate.

    Outbound messages are composed by recruiters on the platform. Inbound messages are candidate
    replies: written in the candidate portal, pasted in by a recruiter from their mailbox, or
    fetched from a mailbox over IMAP. Replies are analysed (``analysis``) and may carry a
    suggested stage change that only a recruiter can apply.
    """

    class Direction(models.TextChoices):
        OUTBOUND = "outbound", "Sent to the candidate"
        INBOUND = "inbound", "Received from the candidate"

    class Kind(models.TextChoices):
        INTERVIEW_INVITATION = "interview_invitation", "Interview invitation"
        INTERVIEW_SCHEDULING = "interview_scheduling", "Interview scheduling"
        FOLLOW_UP = "follow_up", "Follow-up"
        OFFER_LETTER = "offer_letter", "Offer letter"
        REJECTION = "rejection", "Rejection"
        GENERAL = "general", "General message"
        REPLY = "reply", "Candidate reply"

    class Channel(models.TextChoices):
        EMAIL = "email", "Email"
        IN_APP = "in_app", "AI Resume Hub"
        LOGGED = "logged", "Logged by a recruiter"
        IMAP = "imap", "Mailbox"

    class Delivery(models.TextChoices):
        SENT = "sent", "Sent"
        IN_APP_ONLY = "in_app_only", "Delivered in the app (email not configured)"
        FAILED = "failed", "Failed"
        RECEIVED = "received", "Received"

    class Suggestion(models.TextChoices):
        NONE = "", "No suggestion"
        PENDING = "pending", "Waiting for a recruiter"
        APPLIED = "applied", "Applied"
        DISMISSED = "dismissed", "Dismissed"

    organization = models.ForeignKey(
        "accounts.Organization",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="candidate_emails",
    )
    application = models.ForeignKey(
        Application, on_delete=models.CASCADE, null=True, blank=True, related_name="emails"
    )
    resume = models.ForeignKey(
        "recruiting.CandidateResume",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="conversation",
    )
    candidate = models.ForeignKey(
        USER, on_delete=models.SET_NULL, null=True, blank=True, related_name="received_emails"
    )
    direction = models.CharField(max_length=10, choices=Direction.choices)
    kind = models.CharField(max_length=30, choices=Kind.choices, default=Kind.GENERAL)
    channel = models.CharField(max_length=10, choices=Channel.choices, default=Channel.EMAIL)
    subject = models.CharField(max_length=200)
    body = models.TextField()
    from_email = models.CharField(max_length=254, blank=True)
    to_email = models.CharField(max_length=254, blank=True)
    sent_by = models.ForeignKey(
        USER, on_delete=models.SET_NULL, null=True, blank=True, related_name="sent_candidate_emails"
    )
    delivery = models.CharField(max_length=20, choices=Delivery.choices, default=Delivery.SENT)
    error = models.CharField(max_length=300, blank=True)
    analysis = models.JSONField(default=dict, blank=True)
    suggested_status = models.CharField(max_length=20, blank=True)
    suggestion = models.CharField(
        max_length=10, choices=Suggestion.choices, default=Suggestion.NONE, blank=True
    )
    external_id = models.CharField(
        max_length=255, blank=True, db_index=True, help_text="Message-ID of a fetched email."
    )
    read_by_candidate = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.get_direction_display()}: {self.subject}"
