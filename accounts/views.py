import logging
import smtplib

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.db.models import Count, Q
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import permissions, serializers, status
from rest_framework.authtoken.models import Token
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .emailing import EmailNotConfigured, build_message, open_connection
from .models import Profile
from .orgs import set_role
from .roles import get_profile, get_role

logger = logging.getLogger(__name__)
User = get_user_model()

RESET_MESSAGE = (
    "If an account with that email exists, a password reset link has been sent. "
    "The link is valid for a limited time."
)


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField(max_length=64)
    token = serializers.CharField(max_length=128)
    password = serializers.CharField(max_length=128, trim_whitespace=False)


class PasswordResetRequestView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            connection = open_connection()
        except EmailNotConfigured:
            return Response(
                {
                    "error": "Password reset by email is not available",
                    "detail": "Email is not configured on this server. Ask an administrator to "
                    "reset your password.",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        email = serializer.validated_data["email"]
        for user in User.objects.filter(email__iexact=email, is_active=True):
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            link = f"{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}"
            body = (
                f"Hello {user.username},\n\n"
                "We received a request to reset the password for your account. Open the link "
                f"below to choose a new password:\n\n{link}\n\n"
                "If you did not request this, you can ignore this email."
            )
            try:
                build_message("Reset your password", body, user.email, connection=connection).send()
            except (smtplib.SMTPException, OSError) as error:
                logger.warning("Password reset email failed: %s", type(error).__name__)
                return Response(
                    {"error": "The reset email could not be sent. Please try again later."},
                    status=status.HTTP_502_BAD_GATEWAY,
                )
        # The same response is returned whether or not the account exists.
        return Response({"detail": RESET_MESSAGE})


class PasswordResetConfirmView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        invalid = Response(
            {"error": "This password reset link is invalid or has expired."},
            status=status.HTTP_400_BAD_REQUEST,
        )
        try:
            user = User.objects.get(
                pk=force_str(urlsafe_base64_decode(data["uid"])), is_active=True
            )
        except (User.DoesNotExist, ValueError, TypeError, OverflowError):
            return invalid
        if not default_token_generator.check_token(user, data["token"]):
            return invalid
        try:
            validate_password(data["password"], user=user)
        except ValidationError as error:
            return Response({"error": " ".join(error.messages)}, status=status.HTTP_400_BAD_REQUEST)
        user.set_password(data["password"])
        user.save(update_fields=["password"])
        Token.objects.filter(user=user).delete()
        return Response({"detail": "Your password has been updated. You can now sign in."})


class AdminUserSerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()
    resume_count = serializers.IntegerField(read_only=True)
    candidate_resume_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "email",
            "is_staff",
            "is_active",
            "role",
            "date_joined",
            "last_login",
            "resume_count",
            "candidate_resume_count",
        )

    def get_role(self, obj):
        return get_role(obj)


class AdminUserListView(APIView):
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]

    def get(self, request):
        search = request.query_params.get("search", "").strip()
        users = User.objects.select_related("profile").annotate(
            resume_count=Count("resumes", distinct=True),
            candidate_resume_count=Count("candidate_resumes", distinct=True),
        )
        if search:
            users = users.filter(Q(username__icontains=search) | Q(email__icontains=search))
        users = users.order_by("-date_joined")[:200]
        return Response({"results": AdminUserSerializer(users, many=True).data})


class AdminUserRoleSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=Profile.Role.choices)


class AdminUserDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]

    def patch(self, request, pk):
        try:
            user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response({"error": "User not found."}, status=status.HTTP_404_NOT_FOUND)
        serializer = AdminUserRoleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        problem = set_role(user, get_profile(user), serializer.validated_data["role"])
        if problem:
            return Response({"error": problem}, status=status.HTTP_400_BAD_REQUEST)
        user = (
            User.objects.annotate(
                resume_count=Count("resumes", distinct=True),
                candidate_resume_count=Count("candidate_resumes", distinct=True),
            )
            .select_related("profile")
            .get(pk=user.pk)
        )
        return Response(AdminUserSerializer(user).data)

    def delete(self, request, pk):
        try:
            user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response({"error": "User not found."}, status=status.HTTP_404_NOT_FOUND)
        if user.pk == request.user.pk:
            return Response(
                {"error": "You cannot delete your own account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if user.is_superuser and not request.user.is_superuser:
            return Response(
                {"error": "Only a superuser can delete another superuser."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if (
            user.is_superuser
            and not User.objects.filter(is_superuser=True).exclude(pk=user.pk).exists()
        ):
            return Response(
                {"error": "You cannot delete the last superuser."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        logger.info(
            "User %s (id=%s) deleted by %s",
            user.get_username(),
            user.pk,
            request.user.get_username(),
        )
        user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
