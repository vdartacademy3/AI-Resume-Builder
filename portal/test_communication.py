"""Recruitment stages, integrated email, reply analysis and the mailbox import."""

from datetime import timedelta
from email.message import EmailMessage
from unittest.mock import patch

from django.core import mail
from django.test import override_settings
from django.utils import timezone

from recruiting.models import CandidateResume

from .models import Application, CandidateEmail, Notification
from .services import imap_replies
from .services.email_analysis import analyse
from .tests import JOB, PortalTestCase, client_for

LOCMEM = {
    "EMAIL_DELIVERY": "smtp",
    "EMAIL_BACKEND": "django.core.mail.backends.locmem.EmailBackend",
    "CANDIDATE_REPLY_TO": "talent@example.com",
    "LLM_PROVIDER": "",
    "LLM_MODEL": "",
}


class StageTests(PortalTestCase):
    def setUp(self):
        super().setUp()
        self.job = self.post_job()
        self.upload_resume()
        self.cand.post(f"/api/portal/jobs/{self.job['id']}/apply/", {}, format="json")
        self.application = Application.objects.get()

    def patch(self, client, **data):
        return client.patch(f"/api/portal/applications/{self.application.pk}/", data, format="json")

    def test_every_stage_is_recorded_with_who_and_when(self):
        for stage in ("under_review", "shortlisted", "assessment_pending", "on_hold", "selected"):
            self.assertEqual(self.patch(self.rec, status=stage).status_code, 200)
        response = self.patch(self.rec, status="offer_sent", note="CTC 18 LPA")
        history = response.data["history"]
        self.assertEqual([h["status"] for h in history][-2:], ["selected", "offer_sent"])
        self.assertEqual(history[-1]["by_name"], "rec")
        self.assertEqual(history[-1]["note"], "CTC 18 LPA")
        self.assertIn("at", history[-1])
        # The candidate cannot change the stage (only withdraw).
        self.assertEqual(self.patch(self.cand, status="hired").status_code, 400)

    def test_interviews_move_the_stage(self):
        when = (timezone.now() + timedelta(days=2)).isoformat()
        self.rec.post(
            "/api/portal/interviews/",
            {"application": self.application.pk, "scheduled_at": when},
            format="json",
        )
        self.application.refresh_from_db()
        self.assertEqual(self.application.status, "interview_scheduled")
        self.assertIn("Video call", self.application.history[-1]["note"])
        interview = self.application.interviews.get()
        self.rec.patch(
            f"/api/portal/interviews/{interview.pk}/", {"status": "completed"}, format="json"
        )
        self.application.refresh_from_db()
        self.assertEqual(self.application.status, "interviewed")

    def test_withdrawal_rules(self):
        self.patch(self.rec, status="assessment_pending")
        self.assertEqual(self.patch(self.cand, status="withdrawn").status_code, 200)
        self.application.refresh_from_db()
        self.assertEqual(self.application.status, "withdrawn")


@override_settings(**LOCMEM)
class EmailTests(PortalTestCase):
    def setUp(self):
        super().setUp()
        self.job = self.post_job()
        self.upload_resume()
        self.cand.post(f"/api/portal/jobs/{self.job['id']}/apply/", {}, format="json")
        self.application = Application.objects.get()
        self.application.status = "shortlisted"
        self.application.save()
        self.url = f"/api/portal/applications/{self.application.pk}/emails/"

    def send(self, client=None, **extra):
        payload = {
            "kind": "interview_invitation",
            "subject": "Interview invitation",
            "body": "Hello, can you interview this week?",
            **extra,
        }
        return (client or self.rec).post(self.url, payload, format="json")

    def test_templates_are_filled_in(self):
        data = self.rec.get(
            "/api/portal/email-templates/", {"application": self.application.pk}
        ).data
        kinds = [t["kind"] for t in data["templates"]]
        self.assertEqual(
            kinds,
            [
                "interview_invitation",
                "interview_scheduling",
                "follow_up",
                "offer_letter",
                "rejection",
                "general",
            ],
        )
        invitation = data["templates"][0]
        self.assertIn(JOB["title"], invitation["subject"])
        self.assertIn("Hello cand", invitation["body"])
        self.assertIn("Example", invitation["body"])  # the organisation
        self.assertEqual(invitation["suggested_status"], "email_sent")
        offer = next(t for t in data["templates"] if t["kind"] == "offer_letter")
        self.assertEqual(offer["suggested_status"], "offer_sent")
        self.assertEqual(
            self.cand.get("/api/portal/email-templates/", {"application": 1}).status_code, 403
        )

    def test_recruiter_sends_and_the_conversation_is_stored(self):
        response = self.send(set_status="email_sent")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(mail.outbox), 1)
        sent = mail.outbox[0]
        self.assertEqual(sent.to, ["cand@example.com"])
        self.assertEqual(sent.reply_to, ["talent@example.com"])
        self.assertIn(f"Reference: AIRH-A{self.application.pk}", sent.body)
        self.application.refresh_from_db()
        self.assertEqual(self.application.status, "email_sent")
        self.assertEqual(self.application.history[-1]["note"], "Email: Interview invitation")
        self.assertTrue(
            Notification.objects.filter(
                user=self.candidate, title__startswith="New message"
            ).exists()
        )
        email = CandidateEmail.objects.get()
        self.assertEqual(email.delivery, "sent")
        self.assertEqual(email.organization.domain, "example.com")

        # The candidate sees the message (without internal fields); it is now read.
        thread = self.cand.get(self.url).data["emails"]
        self.assertEqual(thread[0]["subject"], "Interview invitation")
        self.assertNotIn("analysis", thread[0])
        email.refresh_from_db()
        self.assertTrue(email.read_by_candidate)
        listed = self.cand.get("/api/portal/applications/").data["results"][0]
        self.assertEqual(listed["conversation"]["messages"], 1)

    def test_other_organizations_cannot_read_or_write(self):
        self.send()
        other = client_for(self.other_recruiter)
        self.assertEqual(other.get(self.url).status_code, 404)
        self.assertEqual(self.send(other).status_code, 404)

    @override_settings(EMAIL_DELIVERY="")
    def test_without_smtp_the_message_is_delivered_in_the_portal(self):
        response = self.send()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["sent"]["delivery"], "in_app_only")
        self.assertIn("not configured", response.data["sent"]["error"])
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(len(self.cand.get(self.url).data["emails"]), 1)

    def test_candidate_reply_is_analysed_and_needs_approval(self):
        self.assertEqual(
            self.cand.post(self.url, {"body": "Hello?"}, format="json").status_code, 400
        )  # nothing to reply to yet
        self.send(set_status="email_sent")
        reply = self.cand.post(
            self.url,
            {"body": "Thank you! I confirm the interview on Monday at 10am. See you then."},
            format="json",
        )
        self.assertEqual(reply.status_code, 201)
        self.assertNotIn("analysis", reply.data["emails"][-1])
        inbound = CandidateEmail.objects.get(direction="inbound")
        self.assertEqual(inbound.channel, "in_app")
        self.assertTrue(inbound.analysis["interview_confirmed"])
        self.assertEqual(inbound.analysis["source"], "rules")
        self.assertEqual(inbound.suggested_status, "interview_scheduled")
        self.assertEqual(inbound.suggestion, "pending")
        self.application.refresh_from_db()
        self.assertEqual(self.application.status, "email_sent")  # never changed automatically
        self.assertTrue(
            Notification.objects.filter(
                user=self.recruiter, title__startswith="Reply from"
            ).exists()
        )
        inbox = self.rec.get("/api/portal/inbox/").data["results"]
        self.assertEqual([e["id"] for e in inbox], [inbound.pk])

        url = f"/api/portal/emails/{inbound.pk}/suggestion/"
        other = client_for(self.other_recruiter)
        self.assertEqual(other.post(url, {"accept": True}, format="json").status_code, 404)
        self.assertEqual(self.cand.post(url, {"accept": True}, format="json").status_code, 404)
        applied = self.rec.post(url, {"accept": True}, format="json")
        self.assertEqual(applied.status_code, 200)
        self.application.refresh_from_db()
        self.assertEqual(self.application.status, "interview_scheduled")
        self.assertIn("Suggested from the candidate's reply", self.application.history[-1]["note"])
        self.assertEqual(self.rec.post(url, {"accept": True}, format="json").status_code, 400)

    def test_recruiter_logs_a_reply_and_dismisses_the_suggestion(self):
        self.send(kind="offer_letter", subject="Offer", body="We offer you the role.")
        response = self.rec.post(
            f"{self.url}log/",
            {"body": "After careful thought I have to decline the offer."},
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        inbound = CandidateEmail.objects.get(direction="inbound")
        self.assertEqual(inbound.channel, "logged")
        self.assertEqual(inbound.sent_by, self.recruiter)
        self.assertTrue(inbound.analysis["offer_declined"])
        self.assertEqual(inbound.suggested_status, "rejected")
        self.rec.post(
            f"/api/portal/emails/{inbound.pk}/suggestion/", {"accept": False}, format="json"
        )
        inbound.refresh_from_db()
        self.assertEqual(inbound.suggestion, "dismissed")
        self.application.refresh_from_db()
        self.assertEqual(self.application.status, "shortlisted")
        self.assertEqual(
            self.cand.post(f"{self.url}log/", {"body": "x"}, format="json").status_code, 403
        )

    def test_talent_pool_candidates_can_be_emailed(self):
        from accounts.orgs import org_of

        resume = CandidateResume.objects.create(
            name="Ravi", email="ravi@example.org", organization=org_of(self.recruiter)
        )
        no_email = CandidateResume.objects.create(
            name="Nobody", organization=org_of(self.recruiter)
        )
        url = f"/api/portal/pool/{resume.pk}/emails/"
        body = {"kind": "general", "subject": "Hello Ravi", "body": "Are you open to a new role?"}
        response = self.rec.post(url, body, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["emails"][0]["delivery"], "sent")
        self.assertIn(f"AIRH-R{resume.pk}", mail.outbox[-1].body)
        self.assertEqual(
            self.rec.post(
                f"/api/portal/pool/{no_email.pk}/emails/", body, format="json"
            ).status_code,
            502,
        )
        logged = self.rec.post(
            url, {"log_reply": True, "body": "Yes, very interested!"}, format="json"
        )
        self.assertTrue(logged.data["emails"][-1]["analysis"]["interested"])
        other = client_for(self.other_recruiter)
        self.assertEqual(other.get(url).status_code, 404)

    def test_mailbox_replies_are_imported_once(self):
        self.send()

        def raw(sender="cand@example.com", body=None, message_id="<m1@mail>"):
            message = EmailMessage()
            message["From"] = sender
            message["Subject"] = "Re: Interview invitation"
            message["Message-ID"] = message_id
            message.set_content(
                body
                or "I'm not available on Monday, could we reschedule?\n\n"
                f"> Reference: AIRH-A{self.application.pk}. Reply to this email to answer."
            )
            return message.as_bytes()

        self.assertEqual(imap_replies.import_message(raw()), "imported")
        self.assertEqual(imap_replies.import_message(raw()), "duplicate")
        self.assertEqual(
            imap_replies.import_message(raw(sender="stranger@evil.test", message_id="<m2>")),
            "sender_mismatch",
        )
        self.assertEqual(
            imap_replies.import_message(raw(body="No reference here", message_id="<m3>")),
            "skipped",
        )
        inbound = CandidateEmail.objects.get(direction="inbound")
        self.assertEqual(inbound.channel, "imap")
        self.assertTrue(inbound.analysis["reschedule_requested"])
        self.assertTrue(inbound.analysis["needs_action"])

    def test_management_command_needs_a_mailbox(self):
        from django.core.management import CommandError, call_command

        with override_settings(IMAP_HOST=""), self.assertRaisesMessage(CommandError, "IMAP_HOST"):
            call_command("fetch_candidate_replies")


class AnalysisTests(PortalTestCase):
    @override_settings(LLM_PROVIDER="", LLM_MODEL="")
    def test_rules(self):
        cases = {
            "I am happy to accept the offer.": ("offer_sent", "offer_accepted"),
            "Thanks, but I have accepted another offer and am no longer interested.": (
                "shortlisted",
                "rejected",
            ),
            "Could we move the interview to another date?": ("interview_scheduled", ""),
            "I accept the terms of the NDA, when is the call?": ("shortlisted", ""),
        }
        for text, (status, expected) in cases.items():
            self.assertEqual(analyse(text, status)["suggested_status"], expected, text)
        quoted = analyse("Thanks!\n\nOn Monday Asha wrote:\n> I accept the offer", "offer_sent")
        self.assertFalse(quoted["offer_accepted"])

    @override_settings(LLM_PROVIDER="openai", LLM_MODEL="test-model")
    def test_ai_result_is_used_and_validated(self):
        good = {
            "interested": True,
            "not_interested": False,
            "interview_confirmed": True,
            "reschedule_requested": False,
            "offer_accepted": False,
            "offer_declined": False,
            "needs_action": False,
            "suggested_status": "interview_scheduled",
            "summary": "Confirms Monday.",
            "reasons": ["Confirmed the slot."],
        }
        with patch("ai.services.llm.generate_json", return_value=good):
            result = analyse("See you Monday", "email_sent")
        self.assertEqual(result["source"], "ai")
        self.assertEqual(result["summary"], "Confirms Monday.")
        self.assertEqual(result["suggested_status"], "interview_scheduled")
        # A status the platform does not allow (or a malformed answer) is not trusted.
        with patch(
            "ai.services.llm.generate_json", return_value={**good, "suggested_status": "hired"}
        ):
            self.assertEqual(analyse("See you", "email_sent")["suggested_status"], "")
        with patch("ai.services.llm.generate_json", return_value={"interested": "yes"}):
            self.assertEqual(analyse("I confirm the interview", "email_sent")["source"], "rules")
