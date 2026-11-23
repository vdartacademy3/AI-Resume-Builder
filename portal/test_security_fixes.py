"""Regression tests for the organisation, email and export fixes."""

from datetime import timedelta
from email.message import EmailMessage
import zipfile
from io import BytesIO

from django.test import override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.orgs import org_of
from recruiting.models import CandidateResume, PoolStatus, ScreeningRun

from .models import Application, CandidateEmail, CandidateProfile, Interview, Notification
from .services import imap_replies, mailbox
from .tests import PASSWORD, PortalTestCase, client_for, make_user

LOCMEM = {
    "EMAIL_DELIVERY": "smtp",
    "EMAIL_BACKEND": "django.core.mail.backends.locmem.EmailBackend",
    "LLM_PROVIDER": "",
    "LLM_MODEL": "",
}


def signup(username, email):
    return APIClient().post(
        "/api/auth/signup/",
        {"username": username, "email": email, "password": PASSWORD, "role": "recruiter"},
        format="json",
    )


@override_settings(RECRUITER_EMAIL_DOMAINS=set())
class JoiningAnOrganizationTests(PortalTestCase):
    def test_first_recruiter_creates_the_workspace_and_others_wait_for_approval(self):
        first = signup("founder", "founder@newco.io")
        self.assertTrue(first.data["approved"])
        stranger = signup("stranger", "stranger@newco.io")
        self.assertFalse(stranger.data["approved"])
        founder = first.data
        self.assertTrue(
            Notification.objects.filter(
                user_id=founder["user_id"], title="stranger wants to join Newco"
            ).exists()
        )
        # Waiting: no access to the company's data.
        waiting = APIClient()
        waiting.credentials(HTTP_AUTHORIZATION=f"Token {stranger.data['token']}")
        self.assertEqual(waiting.get("/api/portal/applications/").data["count"], 0)
        self.assertEqual(waiting.get("/api/recruiting/resumes/").status_code, 403)

        boss = APIClient()
        boss.credentials(HTTP_AUTHORIZATION=f"Token {founder['token']}")
        members = boss.get("/api/portal/organization/").data["members"]
        pending = next(m for m in members if m["username"] == "stranger")
        self.assertFalse(pending["approved"])
        approved = boss.post(
            f"/api/portal/organization/members/{pending['id']}/", {"approve": True}, format="json"
        )
        self.assertEqual(approved.status_code, 200)
        self.assertEqual(waiting.get("/api/recruiting/resumes/").status_code, 200)

    def test_declined_people_become_candidates(self):
        first = signup("founder", "founder@newco.io").data
        stranger = signup("stranger", "stranger@newco.io").data
        boss = APIClient()
        boss.credentials(HTTP_AUTHORIZATION=f"Token {first['token']}")
        boss.post(
            f"/api/portal/organization/members/{stranger['user_id']}/",
            {"approve": False},
            format="json",
        )
        profile = CandidateProfile.objects.filter(user_id=stranger["user_id"]).first()
        self.assertIsNone(profile)  # no candidate profile is invented
        from accounts.models import Profile

        account = Profile.objects.get(user_id=stranger["user_id"])
        self.assertEqual(account.role, "candidate")
        self.assertIsNone(account.organization)
        # Nobody can approve themselves or people of another organisation.
        other = client_for(self.other_recruiter)
        self.assertEqual(
            other.post(
                f"/api/portal/organization/members/{first['user_id']}/",
                {"approve": False},
                format="json",
            ).status_code,
            404,
        )

    def test_failed_email_change_does_not_move_the_recruiter(self):
        org_of(self.recruiter)  # rec@example.com already works in the example.com workspace
        user = make_user("loner", "recruiter", email="loner@gmail.com")
        self.assertEqual(org_of(user).domain, "")  # personal workspace
        make_user("taken", email="taken@example.com")
        client = client_for(user)
        response = client.put(
            "/api/auth/account/",
            {"email": "loner@example.com", "username": "taken", "current_password": PASSWORD},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        user.refresh_from_db()
        self.assertEqual(user.email, "loner@gmail.com")  # nothing was saved
        self.assertEqual(user.profile.organization.domain, "")  # unchanged
        client = client_for(user)
        response = client.put(
            "/api/auth/account/",
            {"email": "loner@example.com", "current_password": PASSWORD},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        user.profile.refresh_from_db()
        self.assertEqual(user.profile.organization.domain, "example.com")
        self.assertFalse(user.profile.approved)  # example.com already has recruiters

    def test_personal_email_recruiter_loses_access_even_with_an_old_token(self):
        user = make_user("legacy", "recruiter", email="legacy@gmail.com")
        token = Token.objects.create(user=user)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        self.assertEqual(client.get("/api/recruiting/resumes/").status_code, 403)
        self.assertEqual(client.get("/api/portal/candidates/").status_code, 403)


@override_settings(**LOCMEM)
class ConversationFixTests(PortalTestCase):
    def apply_to(self, job):
        self.upload_resume()
        self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json")
        return Application.objects.get(job_id=job["id"])

    def test_reply_on_an_admin_job_only_notifies_its_poster(self):
        job = self.post_job(self.adm)
        application = self.apply_to(job)
        mailbox.send(
            sender=self.admin, kind="general", subject="Hi", body="Hello", application=application
        )
        Notification.objects.all().delete()
        mailbox.receive(body="Yes, interested!", application=application)
        notified = set(Notification.objects.values_list("user__username", flat=True))
        self.assertEqual(notified, {"boss"})

    def test_candidates_never_see_analysis_counters(self):
        job = self.post_job()
        application = self.apply_to(job)
        mailbox.send(
            sender=self.recruiter, kind="general", subject="Hi", body="Hi", application=application
        )
        mailbox.receive(body="I confirm the interview on Monday.", application=application)
        mine = self.cand.get("/api/portal/applications/").data["results"][0]["conversation"]
        self.assertEqual(mine["pending_suggestions"], 0)
        self.assertFalse(mine["needs_action"])
        theirs = self.rec.get("/api/portal/applications/").data["results"][0]["conversation"]
        self.assertEqual(theirs["pending_suggestions"], 1)

    def test_out_of_date_suggestion_is_refused(self):
        job = self.post_job()
        application = self.apply_to(job)
        application.status = "email_sent"
        application.save()
        mailbox.send(
            sender=self.recruiter, kind="general", subject="Hi", body="Hi", application=application
        )
        reply = mailbox.receive(body="I confirm the interview on Monday.", application=application)
        self.assertEqual(reply.suggested_status, "interview_scheduled")
        self.rec.patch(
            f"/api/portal/applications/{application.pk}/", {"status": "offer_sent"}, format="json"
        )
        response = self.rec.post(
            f"/api/portal/emails/{reply.pk}/suggestion/", {"accept": True}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("out of date", response.data["error"])
        application.refresh_from_db()
        self.assertEqual(application.status, "offer_sent")

    def test_pool_replies_belong_to_the_right_organization(self):
        resume = CandidateResume.objects.create(
            name="Ravi", email="ravi@example.org", owner=make_user("ravi")
        )
        other = client_for(self.other_recruiter)
        body = {"kind": "general", "subject": "Hello", "body": "Open to a role?"}
        self.rec.post(f"/api/portal/pool/{resume.pk}/emails/", body, format="json")
        other.post(f"/api/portal/pool/{resume.pk}/emails/", body, format="json")
        # Recruiter A logs a reply after B wrote last: it stays in A's conversation.
        thread = self.rec.post(
            f"/api/portal/pool/{resume.pk}/emails/",
            {"log_reply": True, "body": "Yes, interested"},
            format="json",
        ).data["emails"]
        self.assertEqual(thread[-1]["direction"], "inbound")
        self.assertEqual(
            CandidateEmail.objects.get(direction="inbound").organization, org_of(self.recruiter)
        )
        their_thread = other.get(f"/api/portal/pool/{resume.pk}/emails/").data["emails"]
        self.assertEqual([e["direction"] for e in their_thread], ["outbound"])
        # Mailbox replies carry the organisation in the reference.
        sent_by_b = CandidateEmail.objects.get(organization=org_of(self.other_recruiter))
        message = EmailMessage()
        message["From"] = "ravi@example.org"
        message["Subject"] = "Re: Hello"
        message["Message-ID"] = "<b1@mail>"
        message.set_content(f"Sure!\n> Reference: {mailbox.reference(sent_by_b)}.")
        self.assertEqual(imap_replies.import_message(message.as_bytes()), "imported")
        self.assertEqual(
            CandidateEmail.objects.filter(
                direction="inbound", organization=org_of(self.other_recruiter)
            ).count(),
            1,
        )


class ExportAndTeamFixTests(PortalTestCase):
    def test_exports_use_the_organization_status_and_hide_private_contacts(self):
        owner = make_user("hidden")
        CandidateProfile.objects.create(user=owner, contact_visible=False)
        resume = CandidateResume.objects.create(
            name="Hidden", email="hidden@x.org", phone="999", owner=owner, status="shortlisted"
        )
        PoolStatus.objects.create(
            organization=org_of(self.recruiter), resume=resume, status="rejected"
        )

        def strings(response):
            with zipfile.ZipFile(BytesIO(response.content)) as workbook:
                return workbook.read("xl/sharedStrings.xml").decode()

        theirs = strings(client_for(self.other_recruiter).get("/api/recruiting/resumes/export/"))
        self.assertIn("Hidden", theirs)
        self.assertNotIn("hidden@x.org", theirs)  # the candidate hid their contact details
        self.assertNotIn(">999<", theirs)
        self.assertIn(">New<", theirs)  # their own status, not A's or the shared one
        self.assertNotIn("Shortlisted", theirs)
        self.assertNotIn("Not selected", theirs)
        mine = strings(self.rec.get("/api/recruiting/resumes/export/"))
        self.assertIn("Not selected", mine)
        run = ScreeningRun.objects.create(
            organization=org_of(self.recruiter), job_description="x", job_title="x"
        )
        run.results.create(resume=resume, score=50, rank=1)
        export = self.rec.get(f"/api/recruiting/screenings/{run.pk}/export/")
        self.assertEqual(export.status_code, 200)
        self.assertIn("Not selected", strings(export))

    def test_withdrawal_reaches_colleagues_and_clashes_use_the_scheduler(self):
        colleague = make_user("colleague", "recruiter", email="colleague@example.com")
        job = self.post_job()
        self.upload_resume()
        self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json")
        application = Application.objects.get()
        when = timezone.now() + timedelta(days=3)
        # The poster (rec) is busy at that time; the colleague is not.
        other_job = self.post_job(title="Other")
        other_app = Application.objects.create(job_id=other_job["id"], candidate=make_user("x2"))
        Interview.objects.create(
            application=other_app, scheduled_at=when, created_by=self.recruiter
        )
        response = client_for(colleague).post(
            "/api/portal/interviews/",
            {"application": application.pk, "scheduled_at": when.isoformat()},
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.cand.patch(
            f"/api/portal/applications/{application.pk}/", {"status": "withdrawn"}, format="json"
        )
        self.assertTrue(
            Notification.objects.filter(user=colleague, title="Application withdrawn").exists()
        )
