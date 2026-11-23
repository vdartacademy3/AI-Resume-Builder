from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from accounts.orgs import org_id_of, org_of
from accounts.roles import is_candidate, is_recruiter

from ..models import JobPost


class Page(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class IsAdmin(BasePermission):
    message = "Administrator access is required."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_staff)


def error(message: str, code=status.HTTP_400_BAD_REQUEST, **extra) -> Response:
    return Response({"error": message, **extra}, status=code)


def not_found(what="That item") -> Response:
    return error(f"{what} was not found.", status.HTTP_404_NOT_FOUND)


def managed_jobs(user):
    """Jobs this user may manage: all for administrators, their organisation's for recruiters."""
    if user.is_staff:
        return JobPost.objects.all()
    if is_recruiter(user):
        org_id = org_id_of(user)
        return JobPost.objects.filter(organization_id=org_id) if org_id else JobPost.objects.none()
    return JobPost.objects.none()


def can_manage(user, job) -> bool:
    """Administrators, and approved recruiters of the organisation that owns the job."""
    if user.is_staff:
        return True
    return bool(
        is_recruiter(user) and job.organization_id and job.organization_id == org_id_of(user)
    )


def number(value, cast=float):
    try:
        return cast(value)
    except (TypeError, ValueError):
        return None


__all__ = [
    "IsAdmin",
    "Page",
    "can_manage",
    "error",
    "is_candidate",
    "is_recruiter",
    "managed_jobs",
    "not_found",
    "number",
    "org_id_of",
    "org_of",
]
