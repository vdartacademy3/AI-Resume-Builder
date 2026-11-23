"""Role helpers shared by views, permissions and serializers."""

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
    """Approved recruiters with a company email, and administrators.

    Checked on every request, so a recruiter whose address is a personal mailbox (for example
    an account from before organisations existed) loses access even with an old sign-in token.
    """
    role = get_role(user)
    if role == ADMIN:
        return True
    if role != RECRUITER or not get_profile(user).approved:
        return False
    from .orgs import is_company_email

    return is_company_email(user.email)


def is_pending_recruiter(user) -> bool:
    return get_role(user) == RECRUITER and not get_profile(user).approved


def is_candidate(user) -> bool:
    return get_role(user) == CANDIDATE


def recruiter_signup_allowed(email: str) -> bool:
    """Recruiters need a company address (never a free mailbox such as Gmail)."""
    from .orgs import is_company_email

    return is_company_email(email)


def _organization(user):
    from .orgs import org_of, organization_payload

    return organization_payload(org_of(user))


def user_payload(user, token: Token | None = None) -> dict:
    data = {
        "user_id": user.id,
        "username": user.username,
        "email": user.email,
        "is_staff": user.is_staff,
        "role": get_role(user),
        "approved": user.is_staff or get_profile(user).approved,
        "organization": _organization(user),
    }
    if token is not None:
        data["token"] = token.key
    return data
