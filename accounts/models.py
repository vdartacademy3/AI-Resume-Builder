from django.conf import settings
from django.db import models


class Profile(models.Model):
    """Application role for a user.

    Replaces the separate candidate and recruiter login collections of the original parser.
    Staff users (``is_staff``) are treated as administrators and have recruiter access too.
    """

    class Role(models.TextChoices):
        CANDIDATE = "candidate", "Candidate"
        RECRUITER = "recruiter", "Recruiter"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.CANDIDATE)
    approved = models.BooleanField(
        default=True,
        help_text="Recruiters waiting for administrator approval have this switched off.",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.user.username} ({self.role})"
