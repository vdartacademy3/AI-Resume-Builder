from rest_framework.permissions import BasePermission

from .roles import is_candidate, is_recruiter


class IsRecruiter(BasePermission):
    """Approved recruiters and administrators (staff)."""

    message = (
        "Recruiter access is required for this feature. If you registered as a recruiter, "
        "an administrator still needs to approve your account."
    )

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and is_recruiter(request.user))


class IsCandidate(BasePermission):
    message = "This feature is available to candidate accounts."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and is_candidate(request.user))
