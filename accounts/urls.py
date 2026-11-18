from django.urls import path

from .views import (
    AdminUserDetailView,
    AdminUserListView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
)

urlpatterns = [
    path("password-reset/", PasswordResetRequestView.as_view(), name="password-reset"),
    path(
        "password-reset/confirm/",
        PasswordResetConfirmView.as_view(),
        name="password-reset-confirm",
    ),
    path("users/", AdminUserListView.as_view(), name="admin-users"),
    path("users/<int:pk>/", AdminUserDetailView.as_view(), name="admin-user-detail"),
]
