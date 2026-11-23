from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.models import update_last_login
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.http import FileResponse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.models import Profile
from accounts.orgs import (
    COMPANY_EMAIL_ERROR,
    approved_colleagues,
    attach_organization,
    check_recruiter_email,
    join_email_organization,
)
from accounts.roles import get_profile, recruiter_signup_allowed, user_payload

from .exports import export_docx, export_json, export_pdf, export_txt, safe_filename
from .export_styles import UnsupportedPdfLanguageError
from .models import Resume
from .serializers import ResumeSerializer

User = get_user_model()


class ResumePagination(PageNumberPagination):
    page_size = 50


class ResumeViewSet(viewsets.ModelViewSet):
    queryset = Resume.objects.all()
    serializer_class = ResumeSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = ResumePagination

    def get_queryset(self):
        return Resume.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=["get"])
    def export_docx(self, request, pk=None):
        resume = self.get_object()
        filename = f"{safe_filename(resume.name, 'Resume')}.docx"
        return FileResponse(
            export_docx(resume, request.query_params.get("accent_color")),
            as_attachment=True,
            filename=filename,
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )

    @action(detail=True, methods=["get"])
    def export_pdf(self, request, pk=None):
        resume = self.get_object()
        filename = f"{safe_filename(resume.name, 'Resume')}.pdf"
        try:
            pdf = export_pdf(resume, request.query_params.get("accent_color"))
        except UnsupportedPdfLanguageError as error:
            return Response(
                {"error": str(error)},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        return FileResponse(
            pdf,
            as_attachment=True,
            filename=filename,
            content_type="application/pdf",
        )

    @action(detail=True, methods=["get"])
    def export_json(self, request, pk=None):
        resume = self.get_object()
        filename = f"{safe_filename(resume.name, 'Resume')}.json"
        return FileResponse(
            export_json(resume, request.query_params.get("accent_color")),
            as_attachment=True,
            filename=filename,
            content_type="application/json",
        )

    @action(detail=True, methods=["get"])
    def export_txt(self, request, pk=None):
        resume = self.get_object()
        filename = f"{safe_filename(resume.name, 'Resume')}.txt"
        return FileResponse(
            export_txt(resume),
            as_attachment=True,
            filename=filename,
            content_type="text/plain; charset=utf-8",
        )


@method_decorator(csrf_exempt, name="dispatch")
class LoginView(APIView):
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_login"

    def post(self, request):
        username = request.data.get("username")
        password = request.data.get("password")
        if not isinstance(username, str) or not isinstance(password, str):
            return Response(
                {"error": "Username and password required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        username = username.strip()
        if not username or not password:
            return Response(
                {"error": "Username and password required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if "@" in username:
            # Allow signing in with the email address as well as the username.
            matches = list(User.objects.filter(email__iexact=username)[:2])
            if len(matches) == 1:
                username = matches[0].get_username()
        user = authenticate(request, username=username, password=password)
        if user is None:
            inactive = User.objects.filter(username=username, is_active=False).first()
            if inactive is not None and inactive.check_password(password):
                return Response(
                    {"error": "This account has been deactivated. Contact an administrator."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            return Response(
                {"error": "Invalid credentials"},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        profile = get_profile(user)
        if (
            profile.role == Profile.Role.RECRUITER
            and not user.is_staff
            and not recruiter_signup_allowed(user.email)
        ):
            return Response(
                {
                    "error": "Recruiter accounts sign in with an official company email. This "
                    "account uses a personal address; ask an administrator to change it to your "
                    "company email."
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        update_last_login(None, user)  # token sign-ins skip Django's session login
        token, _ = Token.objects.get_or_create(user=user)
        return Response(user_payload(user, token))


@method_decorator(csrf_exempt, name="dispatch")
class SignupView(APIView):
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_signup"

    def post(self, request):
        username = request.data.get("username")
        email = request.data.get("email")
        password = request.data.get("password")
        role = request.data.get("role", Profile.Role.CANDIDATE)
        if role not in Profile.Role.values:
            return Response(
                {"error": "Role must be candidate or recruiter."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not all(isinstance(value, str) for value in (username, email, password)):
            return Response(
                {"error": "Username, email and password required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        username = username.strip()
        email = email.strip().lower()
        if not username or not email or not password:
            return Response(
                {"error": "Username, email and password required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if User.objects.filter(username__iexact=username).exists():
            return Response(
                {"error": "Username already exists"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if User.objects.filter(email__iexact=email).exists():
            return Response(
                {"error": "Email already exists"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        candidate = User(username=username, email=email)
        validation_errors = []
        try:
            validate_email(email)
        except ValidationError as error:
            validation_errors.extend(error.messages)
        try:
            validate_password(password, user=candidate)
        except ValidationError as error:
            validation_errors.extend(error.messages)
        if validation_errors:
            return Response(
                {"error": " ".join(validation_errors)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if role == Profile.Role.RECRUITER and not recruiter_signup_allowed(email):
            return Response({"error": COMPANY_EMAIL_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.create_user(
            username=username,
            email=email,
            password=password,
            is_active=True,
        )
        profile = get_profile(user)
        if profile.role != role:
            profile.role = role
            profile.save(update_fields=["role", "updated_at"])
        from portal.services.platform import get_setting, log_activity, notify

        if role == Profile.Role.RECRUITER:
            organization = attach_organization(user, profile)
            colleagues = list(approved_colleagues(organization, user))
            if colleagues and organization.domain:
                profile.approved = False
                profile.save(update_fields=["approved", "updated_at"])
                for colleague in colleagues:
                    notify(
                        colleague.user,
                        f"{user.username} wants to join {organization.name}",
                        f"{user.email} registered as a recruiter. Approve or decline them in "
                        "My Organisation.",
                        "/organization",
                    )

        if role == Profile.Role.RECRUITER and get_setting("recruiter_approval_required"):
            profile.approved = False
            profile.save(update_fields=["approved", "updated_at"])
            for admin in User.objects.filter(is_staff=True, is_active=True):
                notify(
                    admin,
                    "Recruiter waiting for approval",
                    f"{user.username} ({user.email}) registered as a recruiter for "
                    f"{profile.organization.name}.",
                    "/admin-recruiters?status=pending",
                )
        log_activity(user, "user.signup", f"{user.username} signed up as {role}", user)
        token, _ = Token.objects.get_or_create(user=user)
        return Response(user_payload(user, token), status=status.HTTP_201_CREATED)


class AccountUpdateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def put(self, request):
        user = request.user
        username = request.data.get("username", "")
        password = request.data.get("password", "")
        email = request.data.get("email", "")
        current = request.data.get("current_password", "")
        if not all(isinstance(value, str) for value in (username, password, email, current)):
            return Response(
                {"error": "Username, email and passwords must be strings."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        username = username.strip()
        email = email.strip()
        email_changed = bool(email) and email.lower() != (user.email or "").lower()
        joins_company = False
        if not username and not password and not email_changed:
            return Response(
                {"error": "Enter a new username, email or password"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Changing sign-in credentials needs the current password, so a stolen session
        # token alone cannot take over the account.
        if (password or email_changed) and not user.check_password(current):
            return Response(
                {"error": "Enter your current password to change your email or password."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if email_changed:
            try:
                validate_email(email)
            except ValidationError:
                return Response(
                    {"error": "Enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST
                )
            if User.objects.filter(email__iexact=email).exclude(pk=user.pk).exists():
                return Response(
                    {"error": "An account with this email already exists."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            problem, joins_company = check_recruiter_email(get_profile(user), email)
            if problem:
                return Response({"error": problem}, status=status.HTTP_400_BAD_REQUEST)
            user.email = email

        if username and username != user.username:
            if User.objects.filter(username__iexact=username).exclude(pk=user.pk).exists():
                return Response(
                    {"error": "Username already exists"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            user.username = username

        if password:
            try:
                validate_password(password, user=user)
            except ValidationError as error:
                return Response(
                    {"error": " ".join(error.messages)},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            user.set_password(password)

        user.save()
        if email_changed and joins_company:
            # Only now that everything else is valid and saved.
            join_email_organization(get_profile(user))
        if password:
            Token.objects.filter(user=user).delete()
            token = Token.objects.create(user=user)
        else:
            token, _ = Token.objects.get_or_create(user=user)

        return Response(user_payload(user, token))


class LogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class CurrentUserView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(user_payload(request.user))
