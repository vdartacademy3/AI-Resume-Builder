"""Organisation workspaces: every recruiter works inside the organisation of their work email.

Recruiters sign up and sign in with their company address (``someone@vdart.com``). The domain
decides the organisation, so every recruiter with an ``@vdart.com`` address shares the Vdart
workspace: its job posts, applications, talent pool, screenings, emails and tracking. Data of one
organisation is never visible to recruiters of another. Administrators (staff) see everything.
"""

from __future__ import annotations

from django.conf import settings
from django.db import IntegrityError, transaction

from .models import Organization, Profile

# Free and personal mailbox providers: not a company, so not allowed for recruiter accounts.
FREE_EMAIL_DOMAINS = frozenset(
    {
        "gmail.com",
        "googlemail.com",
        "yahoo.com",
        "yahoo.co.in",
        "yahoo.co.uk",
        "ymail.com",
        "rocketmail.com",
        "outlook.com",
        "hotmail.com",
        "hotmail.co.uk",
        "live.com",
        "live.in",
        "msn.com",
        "aol.com",
        "icloud.com",
        "me.com",
        "mac.com",
        "protonmail.com",
        "proton.me",
        "pm.me",
        "gmx.com",
        "gmx.de",
        "mail.com",
        "zoho.com",
        "zohomail.com",
        "yandex.com",
        "yandex.ru",
        "rediffmail.com",
        "tutanota.com",
        "fastmail.com",
        "hey.com",
        "qq.com",
        "163.com",
        "126.com",
        "mailinator.com",
        "guerrillamail.com",
        "10minutemail.com",
        "tempmail.com",
    }
)


def email_domain(email: str) -> str:
    return (email or "").rsplit("@", 1)[-1].strip().lower() if "@" in (email or "") else ""


def is_company_email(email: str) -> bool:
    """A work address: not a free mailbox, and inside RECRUITER_EMAIL_DOMAINS when that is set."""
    domain = email_domain(email)
    if not domain or "." not in domain:
        return False
    allowed = getattr(settings, "RECRUITER_EMAIL_DOMAINS", set())
    if allowed:
        return domain in allowed
    return domain not in FREE_EMAIL_DOMAINS


COMPANY_EMAIL_ERROR = (
    "Recruiters must use their official company email address (for example name@vdart.com). "
    "Personal addresses such as Gmail, Yahoo or Outlook are not accepted. Candidates can use "
    "any email address."
)


def _name_for(domain: str) -> str:
    label = domain.split(".")[0]
    return label.replace("-", " ").title() if label else domain


def organization_for_email(email: str) -> Organization:
    """The organisation of a company email domain, created on first use."""
    domain = email_domain(email)
    organization = Organization.objects.filter(domain=domain).first()
    if organization:
        return organization
    try:
        with transaction.atomic():
            return Organization.objects.create(name=_name_for(domain), domain=domain)
    except IntegrityError:  # created by a parallel sign-up
        return Organization.objects.get(domain=domain)


def approved_colleagues(organization: Organization | None, user=None):
    """Active, approved recruiters already in the organisation (excluding ``user``)."""
    if organization is None:
        return Profile.objects.none()
    profiles = Profile.objects.filter(
        organization=organization,
        role=Profile.Role.RECRUITER,
        approved=True,
        user__is_active=True,
    ).select_related("user")
    if user is not None:
        profiles = profiles.exclude(user=user)
    return profiles


def needs_colleague_approval(organization: Organization | None, user=None) -> bool:
    """Joining a company workspace that already has members needs one of them to approve.

    Nobody can prove they own an address without an email check, so a stranger who types an
    ``@vdart.com`` address must not see Vdart's data until a Vdart recruiter (or an
    administrator) approves them. The first recruiter of a domain creates the workspace.
    """
    return bool(organization and organization.domain and approved_colleagues(organization, user))


def personal_organization(user) -> Organization:
    return Organization.objects.create(name=f"{user.get_username()}'s workspace", domain="")


def attach_organization(user, profile: Profile | None = None) -> Organization:
    """Give a recruiter the organisation of their email (or a personal one for free mail)."""
    profile = profile or Profile.objects.get_or_create(user=user)[0]
    if profile.organization_id:
        return profile.organization
    if is_company_email(user.email):
        organization = organization_for_email(user.email)
    else:
        organization = personal_organization(user)
    profile.organization = organization
    profile.save(update_fields=["organization", "updated_at"])
    return organization


def org_of(user) -> Organization | None:
    """The recruiter's organisation. None for administrators (they see every organisation)."""
    if not user or not user.is_authenticated or user.is_staff:
        return None
    profile = Profile.objects.select_related("organization").filter(user=user).first()
    if profile is None or profile.role != Profile.Role.RECRUITER:
        return None
    if profile.organization_id is None:
        return attach_organization(user, profile)
    return profile.organization


def org_id_of(user) -> int | None:
    organization = org_of(user)
    return organization.pk if organization else None


def organization_payload(organization: Organization | None) -> dict | None:
    if organization is None:
        return None
    return {"id": organization.pk, "name": organization.name, "domain": organization.domain}


def set_role(user, profile: Profile, role: str) -> str | None:
    """Change a user's role, keeping organisations consistent. Returns an error message or None."""
    if role == Profile.Role.RECRUITER and not user.is_staff:
        if not is_company_email(user.email):
            return COMPANY_EMAIL_ERROR
        profile.role = role
        profile.organization = organization_for_email(user.email)
    else:
        profile.role = role
        profile.organization = None
    profile.save(update_fields=["role", "organization", "updated_at"])
    return None


def check_recruiter_email(profile: Profile, new_email: str) -> tuple[str | None, bool]:
    """Can this recruiter change to ``new_email``? Returns (error, moves to a company workspace).

    Nothing is saved here: call :func:`join_email_organization` after the account is saved.
    """
    if profile.role != Profile.Role.RECRUITER or profile.user.is_staff:
        return None, False
    if not is_company_email(new_email):
        return COMPANY_EMAIL_ERROR, False
    organization = profile.organization
    if organization and organization.domain and email_domain(new_email) != organization.domain:
        return (
            f"Use an address at {organization.domain}. Moving to another company needs a new "
            "recruiter account.",
            False,
        )
    return None, organization is None or not organization.domain


def join_email_organization(profile: Profile) -> bool:
    """Move a recruiter from a personal workspace into their email domain's organisation.

    Returns True when colleagues must approve them first (they lose access until then).
    """
    organization = organization_for_email(profile.user.email)
    profile.organization = organization
    pending = needs_colleague_approval(organization, profile.user)
    if pending:
        profile.approved = False
    profile.save(update_fields=["organization", "approved", "updated_at"])
    return pending
