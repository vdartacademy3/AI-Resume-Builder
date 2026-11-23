"""Integrated email between an organisation's recruiters and a candidate.

* Recruiters of the organisation that owns the job (and administrators) read the conversation,
  send messages, log replies received in their own mailbox and approve or dismiss suggested
  stage changes.
* The candidate reads the messages sent to them and replies in their portal. They never see the
  analysis or suggestions.
"""

from django.db.models import Q
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.orgs import org_id_of, org_of
from recruiting.services.scope import pool_for

from ..models import Application, CandidateEmail
from ..serializers import CandidateEmailSerializer, ReplySerializer, SendEmailSerializer
from ..services import mailbox
from .applications import record_status, visible_applications
from .common import can_manage, error, is_recruiter, not_found


class WriteThrottle:
    throttle_scope = "portal_write"

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.request.method == "POST" else []


def _thread(queryset, *, candidate_view: bool):
    return CandidateEmailSerializer(
        queryset.select_related("sent_by", "application__job", "organization"),
        many=True,
        context={"candidate_view": candidate_view},
    ).data


def _payload(application, user):
    manager = can_manage(user, application.job)
    emails = application.emails.all()
    if not manager:
        emails.filter(direction=CandidateEmail.Direction.OUTBOUND, read_by_candidate=False).update(
            read_by_candidate=True
        )
    return {
        "application": application.pk,
        "recipient": mailbox.recipient_of(application=application),
        "delivery": mailbox.delivery_mode(),
        "emails": _thread(emails, candidate_view=not manager),
    }


class ApplicationEmailsView(WriteThrottle, APIView):
    """GET the conversation. POST: a recruiter sends a message, or the candidate replies."""

    permission_classes = [permissions.IsAuthenticated]

    def _application(self, request, pk):
        return visible_applications(request.user).filter(pk=pk).first()

    def get(self, request, pk):
        application = self._application(request, pk)
        if application is None:
            return not_found("That application")
        return Response(_payload(application, request.user))

    def post(self, request, pk):
        application = self._application(request, pk)
        if application is None:
            return not_found("That application")
        user = request.user
        if can_manage(user, application.job):
            serializer = SendEmailSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            data = serializer.validated_data
            if application.status == Application.Status.WITHDRAWN:
                return error("The candidate withdrew this application.")
            email = mailbox.send(
                sender=user,
                kind=data["kind"],
                subject=data["subject"].strip(),
                body=data["body"].strip(),
                application=application,
            )
            new_status = data.get("set_status") or ""
            if new_status and new_status != application.status:
                record_status(application, new_status, user, note=f"Email: {email.subject}")
            payload = _payload(application, user)
            payload["sent"] = CandidateEmailSerializer(email).data
            code = (
                status.HTTP_201_CREATED
                if email.delivery != CandidateEmail.Delivery.FAILED
                else status.HTTP_502_BAD_GATEWAY
            )
            return Response(payload, status=code)
        if application.candidate_id != user.pk:
            return error("You cannot write in this conversation.", status.HTTP_403_FORBIDDEN)
        if not application.emails.filter(direction=CandidateEmail.Direction.OUTBOUND).exists():
            return error("You can reply once the recruiter has written to you.")
        serializer = ReplySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        mailbox.receive(
            body=serializer.validated_data["body"].strip(),
            subject=serializer.validated_data.get("subject", ""),
            application=application,
            channel=CandidateEmail.Channel.IN_APP,
        )
        return Response(_payload(application, user), status=status.HTTP_201_CREATED)


class LogReplyView(WriteThrottle, APIView):
    """A recruiter records a reply the candidate sent to their own mailbox."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        application = visible_applications(request.user).filter(pk=pk).first()
        if application is None:
            return not_found("That application")
        if not can_manage(request.user, application.job):
            return error("Only the organisation's recruiters can log replies.", 403)
        serializer = ReplySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        mailbox.receive(
            body=serializer.validated_data["body"].strip(),
            subject=serializer.validated_data.get("subject", ""),
            application=application,
            channel=CandidateEmail.Channel.LOGGED,
            logged_by=request.user,
        )
        return Response(_payload(application, request.user), status=status.HTTP_201_CREATED)


class PoolEmailsView(WriteThrottle, APIView):
    """Conversation with a talent-pool candidate who has no application (for example shortlisted
    from a screening). Only the recruiter's organisation sees its own messages."""

    permission_classes = [permissions.IsAuthenticated]

    def _resume(self, request, pk):
        if not is_recruiter(request.user):
            return None
        return pool_for(request.user).filter(pk=pk).first()

    def _emails(self, request, resume):
        emails = CandidateEmail.objects.filter(resume=resume, application__isnull=True)
        if not request.user.is_staff:
            emails = emails.filter(organization_id=org_id_of(request.user) or -1)
        return emails

    def get(self, request, pk):
        resume = self._resume(request, pk)
        if resume is None:
            return not_found("That candidate")
        return Response(
            {
                "resume": resume.pk,
                "recipient": resume.email,
                "delivery": mailbox.delivery_mode(),
                "emails": _thread(self._emails(request, resume), candidate_view=False),
            }
        )

    def post(self, request, pk):
        resume = self._resume(request, pk)
        if resume is None:
            return not_found("That candidate")
        if request.data.get("log_reply"):
            serializer = ReplySerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            mailbox.receive(
                body=serializer.validated_data["body"].strip(),
                subject=serializer.validated_data.get("subject", ""),
                resume=resume,
                channel=CandidateEmail.Channel.LOGGED,
                logged_by=request.user,
                organization=org_of(request.user),
            )
        else:
            serializer = SendEmailSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            data = serializer.validated_data
            email = mailbox.send(
                sender=request.user,
                kind=data["kind"],
                subject=data["subject"].strip(),
                body=data["body"].strip(),
                resume=resume,
            )
            if email.delivery == CandidateEmail.Delivery.FAILED:
                return error(email.error or "The email could not be sent.", 502)
        return self.get(request, pk)


class EmailTemplatesView(APIView):
    """Ready-to-edit messages for an application (``?application=``) or a pool candidate
    (``?resume=``), filled in with the candidate, job, interview and organisation."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        params = request.query_params
        if not is_recruiter(request.user):
            return error("Recruiter access is required.", status.HTTP_403_FORBIDDEN)
        if str(params.get("application", "")).isdigit():
            application = (
                visible_applications(request.user).filter(pk=params["application"]).first()
            )
            if application is None:
                return not_found("That application")
            templates = mailbox.render_templates(application=application, recruiter=request.user)
            for template in templates:
                stage = mailbox.SUGGESTED_STAGE.get(template["kind"], "")
                if (
                    stage == Application.Status.EMAIL_SENT
                    and application.status not in mailbox.EARLY
                ):
                    stage = ""
                template["suggested_status"] = stage
            return Response({"templates": templates, "delivery": mailbox.delivery_mode()})
        if str(params.get("resume", "")).isdigit():
            resume = pool_for(request.user).filter(pk=params["resume"]).first()
            if resume is None:
                return not_found("That candidate")
            templates = mailbox.render_templates(resume=resume, recruiter=request.user)
            return Response({"templates": templates, "delivery": mailbox.delivery_mode()})
        return error("Choose an application or a candidate.")


class EmailSuggestionView(APIView):
    """POST ``{"accept": true|false}``: approve or dismiss the stage a reply suggested."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        email = (
            CandidateEmail.objects.select_related("application__job")
            .filter(pk=pk, application__in=visible_applications(request.user))
            .first()
        )
        if email is None or not can_manage(request.user, email.application.job):
            return not_found("That message")
        accept = request.data.get("accept")
        if not isinstance(accept, bool):
            return error("Send accept as true or false.")
        problem = mailbox.apply_suggestion(email, request.user, accept)
        if problem:
            return error(problem)
        application = visible_applications(request.user).get(pk=email.application_id)
        return Response(_payload(application, request.user))


class InboxView(APIView):
    """Recent replies that need attention, for the recruiter's organisation (or the admin)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not is_recruiter(request.user):
            return error("Recruiter access is required.", status.HTTP_403_FORBIDDEN)
        emails = CandidateEmail.objects.filter(
            direction=CandidateEmail.Direction.INBOUND,
            application__in=visible_applications(request.user),
        ).filter(Q(suggestion=CandidateEmail.Suggestion.PENDING) | Q(analysis__needs_action=True))
        emails = emails.select_related("sent_by", "application__job", "organization")
        return Response(
            {
                "results": CandidateEmailSerializer(
                    emails.order_by("-created_at")[:30], many=True
                ).data
            }
        )
