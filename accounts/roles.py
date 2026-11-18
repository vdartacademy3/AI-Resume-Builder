"""Role helpers shared by views, permissions and serializers."""

from django.conf import settings
from rest_framework.authtoken.models import Token

from .models import Profile

ADMIN = "admin"
CANDIDATE = Profile.Role.CANDIDATE
RECRUITER = Profile.Role.RECRUITER


def get_profile(user) -> Profile:
    profile, _ = Profile.objects.get_or_create(user=user)
    return profile


def get_role(user) -> str:
    """Return ``"admin"`` for staff, otherwise the stored profile role."""
    if not user or not user.is_authenticated:
        return ""
    if user.is_staff:
        return ADMIN
    return get_profile(user).role


def is_recruiter(user) -> bool:
    """Approved recruiters and administrators."""
    role = get_role(user)
    if role == ADMIN:
        return True
    return role == RECRUITER and get_profile(user).approved


def is_pending_recruiter(user) -> bool:
    return get_role(user) == RECRUITER and not get_profile(user).approved


def is_candidate(user) -> bool:
    return get_role(user) == CANDIDATE


def recruiter_signup_allowed(email: str) -> bool:
    """Any email may register as a recruiter unless RECRUITER_EMAIL_DOMAINS limits it."""
    domains = settings.RECRUITER_EMAIL_DOMAINS
    if not domains:
        return True
    domain = email.rsplit("@", 1)[-1].lower()
    return domain in domains


def user_payload(user, token: Token | None = None) -> dict:
    data = {
        "user_id": user.id,
        "username": user.username,
        "email": user.email,
        "is_staff": user.is_staff,
        "role": get_role(user),
        "approved": user.is_staff or get_profile(user).approved,
    }
    if token is not None:
        data["token"] = token.key
    return data
