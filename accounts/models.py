from django.conf import settings
from django.db import models


class Organization(models.Model):
    """A company workspace. Recruiters belong to the organisation of their work email domain."""

    name = models.CharField(max_length=150)
    domain = models.CharField(
        max_length=150,
        blank=True,
        help_text="Work email domain, for example vdart.com. Blank for a personal workspace.",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["domain"],
                condition=~models.Q(domain=""),
                name="one_organization_per_domain",
            )
        ]

    def __str__(self):
        return self.name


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
    organization = models.ForeignKey(
        Organization,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="members",
        help_text="Recruiters only: the company workspace they belong to.",
    )
    approved = models.BooleanField(
        default=True,
        help_text="Recruiters waiting for administrator approval have this switched off.",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.user.username} ({self.role})"
