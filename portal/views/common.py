from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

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
    """Jobs this user may manage: all for administrators, own posts for recruiters."""
    if user.is_staff:
        return JobPost.objects.all()
    if is_recruiter(user):
        return JobPost.objects.filter(recruiter=user)
    return JobPost.objects.none()


def can_manage(user, job) -> bool:
    return user.is_staff or (is_recruiter(user) and job.recruiter_id == user.pk)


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
]
