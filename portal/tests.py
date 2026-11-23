from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.roles import get_profile
from recruiting.models import CandidateResume

from .models import ActivityLog, Application, ExternalSearchLog, JobPost, Notification
from .services import external
from .services.platform import set_setting

User = get_user_model()
PASSWORD = "Str0ng-Passw0rd!"

RESUME_TEXT = b"""Asha Raman
asha.raman@example.com | +91 98765 43210 | Chennai

Summary
Business analyst with 9 years of experience in SDLC, requirements gathering and BRD writing.

Skills
SQL, JIRA, Agile, BRD, Python, Stakeholder Management

Experience
Senior Business Analyst, Acme Corp, 2016 - Present
Led requirement workshops and wrote BRDs for a banking platform using JIRA and SQL.

Education
B.E. Computer Science, Anna University, 2015
"""

JOB = {
    "title": "Senior Business Analyst",
    "company": "Acme Corp",
    "description": "We need a business analyst with SDLC, requirements gathering, BRD writing, "
    "JIRA, SQL and Agile stakeholder management experience.",
    "location": "Chennai",
    "skills": ["SQL", "JIRA", "BRD", "Agile"],
    "experience_min": 5,
    "salary_min": 1200000,
    "salary_max": 1800000,
}


def make_user(username, role="candidate", staff=False, approved=True, email=None):
    email = email or f"{username}@example.com"
    user = User.objects.create_user(username, email, PASSWORD, is_staff=staff)
    profile = get_profile(user)
    profile.role = role
    profile.approved = approved
    profile.save()
    return user


def client_for(user):
    client = APIClient(HTTP_HOST="127.0.0.1")
    client.force_authenticate(user)
    return client


class PortalTestCase(TestCase):
    def setUp(self):
        # Deterministic regardless of the deployment .env (e.g. RECRUITER_EMAIL_DOMAINS).
        overrides = override_settings(RECRUITER_EMAIL_DOMAINS=set())
        overrides.enable()
        self.addCleanup(overrides.disable)
        self.candidate = make_user("cand")
        self.recruiter = make_user("rec", "recruiter")
        # A recruiter of another company: must never see this company's data.
        self.other_recruiter = make_user("rec2", "recruiter", email="rec2@othercorp.com")
        self.admin = make_user("boss", staff=True)
        self.cand = client_for(self.candidate)
        self.rec = client_for(self.recruiter)
        self.adm = client_for(self.admin)

    def post_job(self, client=None, **overrides):
        response = (client or self.rec).post(
            "/api/portal/jobs/", {**JOB, **overrides}, format="json"
        )
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def upload_resume(self, client=None, name="asha.txt", content=RESUME_TEXT):
        response = (client or self.cand).post(
            "/api/portal/me/resumes/",
            {"file": SimpleUploadedFile(name, content, content_type="text/plain")},
            format="multipart",
        )
        return response


class WorkflowTests(PortalTestCase):
    def test_full_candidate_recruiter_admin_workflow(self):
        # Recruiter publishes; the post becomes visible to candidates.
        job = self.post_job()
        listing = self.cand.get("/api/portal/jobs/")
        self.assertEqual([row["id"] for row in listing.data["results"]], [job["id"]])

        # Candidate uploads a resume and applies.
        self.assertEqual(self.upload_resume().status_code, 201)
        resume_id = CandidateResume.objects.get(owner=self.candidate).pk
        applied = self.cand.post(
            f"/api/portal/jobs/{job['id']}/apply/",
            {"resume_id": resume_id, "cover_letter": "Keen to join."},
            format="json",
        )
        self.assertEqual(applied.status_code, 201, applied.data)
        self.assertGreater(applied.data["match_score"], 0)
        self.assertTrue(applied.data["eligible"], applied.data["match"])
        again = self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json")
        self.assertEqual(again.status_code, 409)

        # The recruiter is notified and sees the application; another recruiter does not.
        self.assertTrue(
            Notification.objects.filter(user=self.recruiter, title="New application").exists()
        )
        mine = self.rec.get("/api/portal/applications/")
        self.assertEqual(mine.data["count"], 1)
        self.assertEqual(
            client_for(self.other_recruiter).get("/api/portal/applications/").data["count"], 0
        )
        application_id = mine.data["results"][0]["id"]

        # Recruiter shortlists and schedules an interview; the candidate tracks it.
        self.assertEqual(
            self.rec.patch(
                f"/api/portal/applications/{application_id}/",
                {"status": "shortlisted"},
                format="json",
            ).status_code,
            200,
        )
        when = (timezone.now() + timedelta(days=2)).isoformat()
        interview = self.rec.post(
            "/api/portal/interviews/",
            {
                "application": application_id,
                "scheduled_at": when,
                "mode": "video",
                "location": "https://meet.example/x",
            },
            format="json",
        )
        self.assertEqual(interview.status_code, 201, interview.data)
        mine = self.cand.get("/api/portal/applications/").data["results"][0]
        self.assertEqual(mine["status"], "interview_scheduled")
        self.assertEqual(
            [h["status"] for h in mine["history"]],
            ["applied", "shortlisted", "interview_scheduled"],
        )
        self.assertEqual(len(mine["interviews"]), 1)

        dashboard = self.cand.get("/api/portal/dashboard/").data
        self.assertEqual(dashboard["stats"]["applied"], 1)
        self.assertEqual(dashboard["stats"]["shortlisted"], 1)
        self.assertEqual(dashboard["stats"]["interviews"], 1)
        self.assertEqual(dashboard["stats"]["available_jobs"], 1)

        rec_dash = self.rec.get("/api/portal/dashboard/").data
        self.assertEqual(rec_dash["stats"]["applications"], 1)
        self.assertEqual(rec_dash["stats"]["eligible"], 1)
        self.assertEqual(rec_dash["stats"]["active_posts"], 1)
        self.assertEqual(rec_dash["stats"]["interviews"], 1)

        admin_dash = self.adm.get("/api/portal/dashboard/").data
        self.assertEqual(admin_dash["role"], "admin")
        self.assertEqual(admin_dash["stats"]["applications"], 1)
        self.assertGreaterEqual(admin_dash["stats"]["recruiters"], 2)

        # Candidate withdraws; scheduled interviews are cancelled.
        withdrawn = self.cand.patch(
            f"/api/portal/applications/{application_id}/", {"status": "withdrawn"}, format="json"
        )
        self.assertEqual(withdrawn.data["status"], "withdrawn")
        self.assertEqual(withdrawn.data["interviews"][0]["status"], "cancelled")
        self.assertTrue(ActivityLog.objects.filter(action="application.withdraw").exists())

    def test_closed_or_hidden_jobs_are_not_listed_or_open_for_applications(self):
        job = self.post_job()
        self.rec.patch(f"/api/portal/jobs/{job['id']}/", {"status": "closed"}, format="json")
        self.assertEqual(self.cand.get("/api/portal/jobs/").data["count"], 0)
        self.assertEqual(
            self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json").status_code,
            404,
        )

        other = self.post_job(title="Data Analyst role")
        hidden = self.adm.patch(
            f"/api/portal/jobs/{other['id']}/", {"hidden_by_admin": True}, format="json"
        )
        self.assertTrue(hidden.data["hidden_by_admin"])
        self.assertEqual(self.cand.get("/api/portal/jobs/").data["count"], 0)

    def test_apply_needs_a_resume_or_profile(self):
        job = self.post_job()
        response = self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Upload a resume", response.data["error"])

    def test_candidate_cannot_use_someone_elses_resume(self):
        job = self.post_job()
        other = make_user("other")
        self.upload_resume(client_for(other))
        foreign = CandidateResume.objects.get(owner=other)
        response = self.cand.post(
            f"/api/portal/jobs/{job['id']}/apply/", {"resume_id": foreign.pk}, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_job_filters(self):
        self.post_job()
        self.post_job(
            title="Python Developer", location="Pune", skills=["Python"], experience_min=1
        )
        result = self.cand.get("/api/portal/jobs/", {"location": "pune"}).data
        self.assertEqual([r["title"] for r in result["results"]], ["Python Developer"])
        result = self.cand.get("/api/portal/jobs/", {"max_experience": 2}).data
        self.assertEqual(result["count"], 1)
        result = self.cand.get("/api/portal/jobs/", {"search": "acme"}).data
        self.assertEqual(result["count"], 2)


class PermissionTests(PortalTestCase):
    def test_candidates_cannot_post_or_manage_jobs(self):
        response = self.cand.post("/api/portal/jobs/", JOB, format="json")
        self.assertEqual(response.status_code, 403)
        job = self.post_job()
        self.assertEqual(
            self.cand.patch(
                f"/api/portal/jobs/{job['id']}/", {"title": "Hacked"}, format="json"
            ).status_code,
            404,
        )
        self.assertEqual(
            client_for(self.other_recruiter).delete(f"/api/portal/jobs/{job['id']}/").status_code,
            404,
        )

    def test_recruiters_cannot_apply_or_use_admin_endpoints(self):
        job = self.post_job()
        self.assertEqual(
            self.rec.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json").status_code,
            403,
        )
        for path in (
            "/api/portal/admin/users/",
            "/api/portal/admin/settings/",
            "/api/portal/admin/activity/",
        ):
            self.assertEqual(self.rec.get(path).status_code, 403, path)

    def test_candidate_cannot_change_status_except_withdraw(self):
        job = self.post_job()
        self.upload_resume()
        app = self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json").data
        response = self.cand.patch(
            f"/api/portal/applications/{app['id']}/", {"status": "hired"}, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_unauthenticated_requests_are_rejected(self):
        anonymous = APIClient(HTTP_HOST="127.0.0.1")
        for path in ("/api/portal/jobs/", "/api/portal/dashboard/", "/api/portal/applications/"):
            self.assertEqual(anonymous.get(path).status_code, 401, path)

    def test_pending_recruiter_needs_approval(self):
        set_setting("recruiter_approval_required", True)
        client = APIClient(HTTP_HOST="127.0.0.1")
        signup = client.post(
            "/api/auth/signup/",
            {
                "username": "newrec",
                "email": "newrec@example.com",
                "password": PASSWORD,
                "role": "recruiter",
            },
            format="json",
        )
        self.assertEqual(signup.status_code, 201, signup.data)
        self.assertFalse(signup.data["approved"])
        pending = User.objects.get(username="newrec")
        pending_client = client_for(pending)
        self.assertEqual(
            pending_client.post("/api/portal/jobs/", JOB, format="json").status_code, 403
        )
        self.assertTrue(pending_client.get("/api/portal/dashboard/").data["pending_approval"])
        self.assertTrue(
            Notification.objects.filter(user=self.admin, title__icontains="approval").exists()
        )

        listed = self.adm.get(
            "/api/portal/admin/users/", {"role": "recruiter", "status": "pending"}
        )
        self.assertEqual([u["username"] for u in listed.data["results"]], ["newrec"])
        self.adm.patch(f"/api/portal/admin/users/{pending.pk}/", {"approved": True}, format="json")
        self.assertEqual(
            pending_client.post("/api/portal/jobs/", JOB, format="json").status_code, 201
        )


class AdminTests(PortalTestCase):
    def test_deactivate_signs_the_user_out_and_blocks_login(self):
        Token.objects.create(user=self.candidate)
        response = self.adm.patch(
            f"/api/portal/admin/users/{self.candidate.pk}/", {"is_active": False}, format="json"
        )
        self.assertFalse(response.data["is_active"])
        self.assertFalse(Token.objects.filter(user=self.candidate).exists())
        login = APIClient(HTTP_HOST="127.0.0.1").post(
            "/api/auth/login/", {"username": "cand", "password": PASSWORD}, format="json"
        )
        self.assertEqual(login.status_code, 403)
        self.assertIn("deactivated", login.data["error"])

    def test_admin_cannot_change_or_delete_self(self):
        self.assertEqual(
            self.adm.patch(
                f"/api/portal/admin/users/{self.admin.pk}/", {"is_active": False}, format="json"
            ).status_code,
            400,
        )
        self.assertEqual(
            self.adm.delete(f"/api/portal/admin/users/{self.admin.pk}/").status_code, 400
        )

    def test_reports_flow(self):
        job = self.post_job()
        report = self.cand.post(
            f"/api/portal/jobs/{job['id']}/report/",
            {"reason": "This looks like a scam posting."},
            format="json",
        )
        self.assertEqual(report.status_code, 201)
        reports = self.adm.get("/api/portal/admin/reports/", {"status": "open"}).data["results"]
        self.assertEqual(len(reports), 1)
        self.adm.patch(
            f"/api/portal/admin/reports/{reports[0]['id']}/",
            {"status": "resolved", "hide_job": True},
            format="json",
        )
        self.assertTrue(JobPost.objects.get(pk=job["id"]).hidden_by_admin)

    def test_settings_validation_and_activity_log(self):
        bad = self.adm.put(
            "/api/portal/admin/settings/", {"eligibility_threshold": 150}, format="json"
        )
        self.assertEqual(bad.status_code, 400)
        ok = self.adm.put(
            "/api/portal/admin/settings/", {"announcement": "Hiring drive on Friday"}, format="json"
        )
        self.assertEqual(ok.data["settings"]["announcement"], "Hiring drive on Friday")
        self.assertEqual(
            self.cand.get("/api/portal/dashboard/").data["announcement"], "Hiring drive on Friday"
        )
        logs = self.adm.get("/api/portal/admin/activity/", {"action": "admin"}).data
        self.assertTrue(any(row["action"] == "admin.settings" for row in logs["results"]))

    @override_settings(GITHUB_TOKEN="ghp-secret-token")
    def test_integrations_and_analytics_endpoints(self):
        data = self.adm.get("/api/portal/admin/integrations/").data
        github = next(card for card in data["cards"] if card["key"] == "github")
        self.assertTrue(github["optional_keys"][0]["set"])
        # Key values are never returned, only whether they are set.
        self.assertNotIn("ghp-secret-token", str(data))
        providers = self.rec.get("/api/portal/external/providers/").data
        self.assertNotIn("ghp-secret-token", str(providers))
        analytics = self.adm.get("/api/portal/admin/analytics/", {"days": 14}).data
        self.assertEqual(len(analytics["days"]), 14)


class ProfileAndResumeTests(PortalTestCase):
    def test_profile_completion_and_privacy(self):
        profile = self.cand.get("/api/portal/me/profile/").data
        self.assertLess(profile["completion"], 50)
        updated = self.cand.put(
            "/api/portal/me/profile/",
            {
                "full_name": "Asha Raman",
                "headline": "Business analyst",
                "phone": "+91 98765 43210",
                "location": "Chennai",
                "about": "Nine years of BA work.",
                "skills": "SQL, JIRA",
                "education": [{"degree": "B.E.", "institution": "Anna University", "year": "2015"}],
                "experience": [{"title": "BA", "company": "Acme"}],
                "contact_visible": False,
            },
            format="json",
        ).data
        self.assertEqual(updated["skills"], ["SQL", "JIRA"])
        self.upload_resume()
        self.assertEqual(self.cand.get("/api/portal/me/profile/").data["completion"], 100)

        # Recruiters do not see hidden contact details, in applications or in the talent pool.
        job = self.post_job()
        self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json")
        candidate = self.rec.get("/api/portal/applications/").data["results"][0]["candidate"]
        self.assertEqual(candidate["email"], "")
        self.assertTrue(candidate["contact_hidden"])
        pool = self.rec.get("/api/recruiting/resumes/", {"origin": "portal"}).data["results"]
        self.assertEqual(pool[0]["email"], "")

    def test_multiple_resumes_and_duplicates(self):
        self.assertEqual(self.upload_resume().status_code, 201)
        self.assertEqual(self.upload_resume().status_code, 409)  # same file
        second = self.upload_resume(name="v2.txt", content=RESUME_TEXT + b"\nCertifications\nCBAP")
        self.assertEqual(second.status_code, 201)
        self.assertEqual(len(self.cand.get("/api/portal/me/resumes/").data["results"]), 2)
        first_id = CandidateResume.objects.filter(owner=self.candidate).last().pk
        self.assertEqual(self.cand.delete(f"/api/portal/me/resumes/{first_id}/").status_code, 204)
        self.assertEqual(
            client_for(self.other_recruiter)
            .delete(f"/api/portal/me/resumes/{second.data['id']}/")
            .status_code,
            403,
        )

    def test_internal_search_filters(self):
        self.upload_resume()
        found = self.rec.get(
            "/api/recruiting/resumes/", {"min_experience": 5, "location": "chennai"}
        ).data
        self.assertEqual(found["count"], 1)
        none = self.rec.get("/api/recruiting/resumes/", {"min_experience": 20}).data
        self.assertEqual(none["count"], 0)

    def test_notifications_read(self):
        Notification.objects.create(user=self.candidate, title="Hello")
        data = self.cand.get("/api/portal/notifications/").data
        self.assertEqual(data["unread"], 1)
        self.cand.post("/api/portal/notifications/")
        self.assertEqual(self.cand.get("/api/portal/notifications/").data["unread"], 0)


def _response(status_code=200, payload=None, headers=None):
    response = MagicMock(status_code=status_code, headers=headers or {})
    response.json.return_value = payload or {}
    return response


class ExternalSearchTests(PortalTestCase):
    @override_settings(GITHUB_SEARCH_ENABLED=False)
    def test_disabled_provider_reports_clearly(self):
        response = self.rec.post(
            "/api/portal/external/search/",
            {"provider": "github", "title": "Analyst"},
            format="json",
        )
        self.assertEqual(response.status_code, 503)
        self.assertIn("GitHub is not configured", response.data["error"])

    def test_unknown_provider_is_refused(self):
        response = self.rec.post(
            "/api/portal/external/search/",
            {"provider": "linkedin", "title": "Analyst"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    @override_settings(GITHUB_TOKEN="gh-token")
    def test_provider_errors_are_explained(self):
        cases = (
            (_response(401), 502, "rejected the token"),
            (_response(403, headers={"x-ratelimit-remaining": "0"}), 429, "rate limit"),
            (_response(422), 400, "Simplify the filters"),
        )
        for reply, expected, text in cases:
            with patch("portal.services.external.requests.get", return_value=reply):
                response = self.rec.post(
                    "/api/portal/external/search/",
                    {"provider": "github", "title": "Analyst"},
                    format="json",
                )
            self.assertEqual(response.status_code, expected)
            self.assertIn(text, response.data["error"])
        self.assertEqual(ExternalSearchLog.objects.filter(success=False).count(), 3)

    @override_settings(GITHUB_TOKEN="gh-token", GITHUB_SEARCH_ENABLED=True)
    def test_github_results(self):
        people = {
            "octo": {
                "id": 1,
                "login": "octo",
                "name": "Octo Cat",
                "bio": "Python dev",
                "hireable": True,
                "public_repos": 12,
                "followers": 3,
                "location": "Pune",
                "created_at": "2014-05-01T00:00:00Z",
            },
            "busy": {
                "id": 2,
                "login": "busy",
                "name": "Busy Bee",
                "hireable": None,
                "public_repos": 4,
                "followers": 1,
                "location": "Pune",
            },
        }
        repos = [
            {"language": "Python", "topics": ["django", "rest-api"], "fork": False},
            {"language": "Python", "topics": [], "fork": False},
            {"language": "Go", "topics": [], "fork": True},
        ]

        def fake_get(url, params=None, headers=None, timeout=None):
            if url.endswith("/search/users"):
                return _response(
                    200, {"total_count": 45, "items": [{"login": "octo"}, {"login": "busy"}]}
                )
            if url.endswith("/repos"):
                return _response(200, repos)
            return _response(200, people[url.rsplit("/", 1)[-1]])

        with patch("portal.services.external.requests.get", side_effect=fake_get) as get:
            response = self.rec.post(
                "/api/portal/external/search/",
                {
                    "provider": "github",
                    "title": "developer",
                    "skills": ["Python", "Django"],
                    "location": "Pune",
                    "sort": "followers",
                },
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        search_call = next(c for c in get.call_args_list if c.args[0].endswith("/search/users"))
        query = search_call.kwargs["params"]
        self.assertIn('location:"Pune"', query["q"])
        self.assertIn('language:"Python"', query["q"])
        self.assertEqual(query["sort"], "followers")
        self.assertEqual(query["per_page"], 20)
        self.assertEqual(search_call.kwargs["headers"]["Authorization"], "Bearer gh-token")
        octo = next(r for r in response.data["results"] if r["name"] == "Octo Cat")
        self.assertTrue(octo["open_to_work"])
        self.assertEqual(octo["skills"][:2], ["Python", "django"])  # forks are ignored
        self.assertNotIn("Go", octo["skills"])
        self.assertIn("since 2014", octo["summary"])
        self.assertEqual(response.data["next_page"], "2")

        with patch("portal.services.external.requests.get", side_effect=fake_get):
            only_open = self.rec.post(
                "/api/portal/external/search/",
                {"provider": "github", "title": "developer", "open_to_work_only": True},
                format="json",
            )
        self.assertEqual([r["name"] for r in only_open.data["results"]], ["Octo Cat"])

        listed = self.rec.get("/api/portal/external/providers/").data["providers"]
        status = {p["key"]: p["configured"] for p in listed}
        self.assertTrue(status["github"])  # works without a token
        self.assertTrue(status["stackoverflow"])  # keyless
        self.assertFalse(status["gitlab"])  # needs GITLAB_TOKEN

    def test_external_search_can_be_disabled_and_needs_filters(self):
        self.assertEqual(
            self.rec.post(
                "/api/portal/external/search/", {"provider": "github"}, format="json"
            ).status_code,
            400,
        )
        set_setting("external_search_enabled", False)
        response = self.rec.post(
            "/api/portal/external/search/", {"provider": "github", "title": "x"}, format="json"
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(
            self.cand.post(
                "/api/portal/external/search/", {"provider": "github", "title": "x"}, format="json"
            ).status_code,
            403,
        )

    def test_build_queries(self):
        params = external.SearchParams(
            title="Analyst", skills=("SQL", "Tableau"), location="Chennai", min_years=3
        )
        query = external.GitHubUsers().build_query(params)
        self.assertIn('language:"SQL"', query)
        self.assertIn('location:"Chennai"', query)
        self.assertIn("created:<", query)  # experience approximated by account age
        self.assertIn("Tableau", query)  # non-language skills become keywords


@override_settings(RECRUITER_EMAIL_DOMAINS=set())
class GitLabProviderTests(PortalTestCase):
    """GitLab developer search (needs a token; skills come from project languages)."""

    @staticmethod
    def _api(url, params=None, headers=None, timeout=None):
        if url.endswith("/v4/users"):  # user search
            return _response(200, [{"id": 1, "username": "jn", "name": "Jai Navarro"}])
        if url.endswith("/users/1"):
            return _response(
                200,
                {
                    "id": 1,
                    "username": "jn",
                    "name": "Jai Navarro",
                    "bio": "Backend engineer",
                    "location": "Chennai",
                    "organization": "Acme",
                    "job_title": "Engineer",
                    "web_url": "https://gitlab.com/jn",
                    "avatar_url": "https://img/jn",
                    "public_email": "jn@example.com",
                    "website_url": "jn.dev",
                },
            )
        if url.endswith("/users/1/projects"):
            return _response(200, [{"id": 10, "name": "svc", "topics": ["backend"]}])
        if url.endswith("/projects/10/languages"):
            return _response(200, {"Python": 80.0, "Shell": 20.0})
        return _response(404, {})

    @override_settings(GITLAB_TOKEN="glpat-test")
    def test_gitlab_returns_real_profiles_with_skills(self):
        with patch("portal.services.external.requests.get", side_effect=self._api):
            response = self.rec.post(
                "/api/portal/external/search/",
                {"provider": "gitlab", "title": "backend", "skills": ["Python"]},
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        candidate = response.data["results"][0]
        self.assertEqual(candidate["name"], "Jai Navarro")
        self.assertEqual(candidate["location"], "Chennai")
        self.assertIn("Python", candidate["skills"])
        self.assertEqual(candidate["links"]["gitlab"], "https://gitlab.com/jn")
        self.assertEqual(candidate["provider_name"], "GitLab")

    def test_gitlab_without_a_token_is_not_configured(self):
        response = self.rec.post(
            "/api/portal/external/search/", {"provider": "gitlab", "title": "dev"}, format="json"
        )
        self.assertEqual(response.status_code, 503)
        self.assertIn("GITLAB_TOKEN", response.data["error"])


@override_settings(RECRUITER_EMAIL_DOMAINS=set())
class StackOverflowProviderTests(PortalTestCase):
    """Stack Overflow search: a skill finds its top answerers; skills are their strongest tags."""

    @staticmethod
    def _api(url, params=None, headers=None, timeout=None):
        if "/top-answerers/" in url:
            return _response(
                200,
                {
                    "items": [
                        {
                            "user": {
                                "user_id": 5,
                                "display_name": "Dev One",
                                "reputation": 12345,
                                "location": "Bengaluru",
                                "link": "https://stackoverflow.com/users/5",
                                "profile_image": "https://img/5",
                            }
                        }
                    ],
                    "has_more": True,
                },
            )
        if "/top-tags" in url:
            return _response(
                200,
                {
                    "items": [
                        {"user_id": 5, "tag_name": "python"},
                        {"user_id": 5, "tag_name": "django"},
                    ]
                },
            )
        return _response(404, {})

    def test_skill_search_finds_top_answerers(self):
        with patch("portal.services.external.requests.get", side_effect=self._api):
            response = self.rec.post(
                "/api/portal/external/search/",
                {"provider": "stackoverflow", "skills": ["Python"]},
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        candidate = response.data["results"][0]
        self.assertEqual(candidate["name"], "Dev One")
        self.assertEqual(candidate["location"], "Bengaluru")
        self.assertEqual(candidate["skills"][:2], ["python", "django"])
        self.assertEqual(candidate["profile_url"], "https://stackoverflow.com/users/5")
        self.assertEqual(response.data["next_page"], "2")  # has_more

    def test_stackoverflow_is_keyless_and_listed(self):
        listed = {
            p["key"]: p for p in self.rec.get("/api/portal/external/providers/").data["providers"]
        }
        self.assertTrue(listed["stackoverflow"]["configured"])  # no key needed
        self.assertFalse(listed["stackoverflow"]["requires_key"])


@override_settings(RECRUITER_EMAIL_DOMAINS=set())
class OrcidProviderTests(PortalTestCase):
    """ORCID covers every field (civil, mechanical, science), not just software. Keyless."""

    @staticmethod
    def _api(url, params=None, headers=None, timeout=None):
        return _response(
            200,
            {
                "num-found": 24169,
                "expanded-result": [
                    {
                        "orcid-id": "0000-0002-6612-1863",
                        "given-names": "Malay Kumar",
                        "family-names": "Deb, C.Eng",
                        "credit-name": None,
                        "email": ["mk.deb@example.org"],
                        "institution-name": ["A B Consultants", "IIT Delhi"],
                    }
                ],
            },
        )

    def test_orcid_finds_non_software_professionals(self):
        with patch("portal.services.external.requests.get", side_effect=self._api) as get:
            response = self.rec.post(
                "/api/portal/external/search/",
                {"provider": "orcid", "title": "civil engineer", "location": "India"},
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        candidate = response.data["results"][0]
        self.assertEqual(candidate["name"], "Malay Kumar Deb")  # credentials stripped from surname
        self.assertEqual(candidate["email"], "mk.deb@example.org")
        self.assertEqual(candidate["education"], ["A B Consultants", "IIT Delhi"])
        self.assertEqual(candidate["profile_url"], "https://orcid.org/0000-0002-6612-1863")
        self.assertEqual(response.data["total"], 24169)
        # The query requires both the role and the location (ORCID AND syntax).
        sent = get.call_args.kwargs["params"]["q"]
        self.assertIn("(civil engineer)", sent)
        self.assertIn("(India)", sent)

    def test_orcid_is_keyless_and_listed(self):
        listed = {
            p["key"]: p for p in self.rec.get("/api/portal/external/providers/").data["providers"]
        }
        self.assertIn("orcid", listed)
        self.assertTrue(listed["orcid"]["configured"])
        self.assertFalse(listed["orcid"]["requires_key"])


@override_settings(RECRUITER_EMAIL_DOMAINS=set(), EXTERNAL_STACKOVERFLOW_ENABLED=False)
class MergedExternalSearchTests(PortalTestCase):
    """One search hits every enabled source and merges the results (like the job-board search)."""

    @staticmethod
    def _api(url, params=None, headers=None, timeout=None):
        if "/search/users" in url:
            return _response(200, {"total_count": 1, "items": [{"login": "octo"}]})
        if url.endswith("/repos"):
            return _response(200, [{"language": "Python", "topics": [], "fork": False}])
        if "api.github.com/users/" in url:
            return _response(
                200, {"id": 1, "login": "octo", "name": "Octo Cat", "location": "Pune"}
            )
        if "expanded-search" in url:
            return _response(
                200,
                {
                    "num-found": 5,
                    "expanded-result": [
                        {
                            "orcid-id": "0000-0002-6612-1863",
                            "given-names": "Mala",
                            "family-names": "Deb",
                            "institution-name": ["IIT Delhi"],
                        }
                    ],
                },
            )
        return _response(404, {})

    def test_one_search_merges_all_enabled_sources(self):
        with patch("portal.services.external.requests.get", side_effect=self._api):
            response = self.rec.post(
                "/api/portal/external/search/",
                {"title": "civil engineer", "location": "India"},  # no provider = all sources
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        providers = {c["provider"] for c in response.data["results"]}
        self.assertEqual(providers, {"github", "orcid"})  # merged from both
        sources = {s["key"]: s for s in response.data["sources"]}
        self.assertTrue(sources["github"]["ok"])
        self.assertTrue(sources["orcid"]["ok"])
        self.assertTrue(sources["stackoverflow"]["skipped"])  # turned off here
        self.assertTrue(sources["gitlab"]["skipped"])  # no token
        # One search logged a row per source that ran, for the admin stats.
        self.assertEqual(
            ExternalSearchLog.objects.filter(user=self.recruiter, success=True).count(), 2
        )

    def test_all_sources_down_reports_one_error(self):
        def down(url, params=None, headers=None, timeout=None):
            import requests as req

            raise req.ConnectionError()

        with patch("portal.services.external.requests.get", side_effect=down):
            response = self.rec.post(
                "/api/portal/external/search/", {"title": "engineer"}, format="json"
            )
        self.assertEqual(response.status_code, 502)


class ApplicationModelTests(TestCase):
    def test_one_application_per_job(self):
        self.assertTrue(
            any(c.name == "one_application_per_job" for c in Application._meta.constraints)
        )


class EnhancementTests(PortalTestCase):
    def apply(self, job):
        self.upload_resume()
        return self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json").data

    def test_saved_jobs(self):
        job = self.post_job()
        self.assertEqual(self.cand.post(f"/api/portal/jobs/{job['id']}/save/").status_code, 201)
        listing = self.cand.get("/api/portal/jobs/", {"saved": 1}).data
        self.assertEqual([r["id"] for r in listing["results"]], [job["id"]])
        self.assertTrue(listing["results"][0]["saved"])
        self.cand.delete(f"/api/portal/jobs/{job['id']}/save/")
        self.assertEqual(self.cand.get("/api/portal/jobs/", {"saved": 1}).data["count"], 0)
        self.assertEqual(self.rec.post(f"/api/portal/jobs/{job['id']}/save/").status_code, 403)

    def test_expired_posts_close_automatically(self):
        job = self.post_job()
        yesterday = timezone.localdate() - timedelta(days=1)
        JobPost.objects.filter(pk=job["id"]).update(closes_on=yesterday)
        self.assertEqual(self.cand.get("/api/portal/jobs/").data["count"], 0)
        self.assertEqual(JobPost.objects.get(pk=job["id"]).status, "closed")
        self.assertEqual(self.rec.get("/api/portal/dashboard/").data["stats"]["active_posts"], 0)

    def test_close_expired_command(self):
        from io import StringIO

        from django.core.management import call_command

        job = self.post_job()
        past = timezone.localdate() - timedelta(days=3)
        JobPost.objects.filter(pk=job["id"]).update(closes_on=past)
        out = StringIO()
        call_command("close_expired_jobs", stdout=out)
        self.assertIn("Closed 1", out.getvalue())

    def test_non_admin_hide_attempt_does_not_save_other_changes(self):
        job = self.post_job()
        response = self.rec.patch(
            f"/api/portal/jobs/{job['id']}/",
            {"title": "Changed title", "hidden_by_admin": True},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(JobPost.objects.get(pk=job["id"]).title, JOB["title"])

    def test_bulk_status_and_export(self):
        job = self.post_job()
        app = self.apply(job)
        other = make_user("cand2")
        self.upload_resume(
            client_for(other), name="b.txt", content=RESUME_TEXT.replace(b"Asha", b"Bina")
        )
        app2 = (
            client_for(other).post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json").data
        )
        result = self.rec.post(
            "/api/portal/applications/bulk/",
            {"ids": [app["id"], app2["id"]], "status": "shortlisted"},
            format="json",
        )
        self.assertEqual(result.data, {"updated": 2, "skipped": 0})
        self.assertEqual(Notification.objects.filter(title__icontains="Shortlisted").count(), 2)
        other_rec = client_for(self.other_recruiter).post(
            "/api/portal/applications/bulk/",
            {"ids": [app["id"]], "status": "rejected"},
            format="json",
        )
        self.assertEqual(other_rec.data["updated"], 0)
        denied = self.cand.post(
            "/api/portal/applications/bulk/", {"ids": [app["id"]], "status": "hired"}, format="json"
        )
        self.assertEqual(denied.status_code, 403)
        export = self.rec.get("/api/portal/applications/export/", {"job": job["id"]})
        self.assertEqual(export.status_code, 200)
        self.assertIn("spreadsheetml", export["Content-Type"])

    def test_interview_rules_and_calendar(self):
        job = self.post_job()
        app = self.apply(job)
        start = (timezone.now() + timedelta(days=3)).replace(microsecond=0)
        first = self.rec.post(
            "/api/portal/interviews/",
            {
                "application": app["id"],
                "scheduled_at": start.isoformat(),
                "duration_minutes": 60,
                "mode": "video",
            },
            format="json",
        )
        self.assertEqual(first.status_code, 201, first.data)
        other = make_user("cand3")
        self.upload_resume(
            client_for(other), name="c.txt", content=RESUME_TEXT.replace(b"Asha", b"Chitra")
        )
        app2 = (
            client_for(other).post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json").data
        )
        clash = self.rec.post(
            "/api/portal/interviews/",
            {
                "application": app2["id"],
                "scheduled_at": (start + timedelta(minutes=30)).isoformat(),
                "mode": "phone",
            },
            format="json",
        )
        self.assertEqual(clash.status_code, 409)
        interview_url = f"/api/portal/interviews/{first.data['id']}/"
        past = self.rec.patch(
            interview_url,
            {"scheduled_at": (timezone.now() - timedelta(days=1)).isoformat()},
            format="json",
        )
        self.assertEqual(past.status_code, 400)
        moved = self.rec.patch(
            interview_url, {"scheduled_at": (start + timedelta(days=1)).isoformat()}, format="json"
        )
        self.assertEqual(moved.status_code, 200, moved.data)
        ics = self.cand.get(f"{interview_url}calendar/")
        self.assertEqual(ics.status_code, 200)
        body = ics.content.decode()
        self.assertIn("BEGIN:VCALENDAR", body)
        self.assertIn("SUMMARY:Interview: Senior Business Analyst", body)
        self.assertEqual(client_for(other).get(f"{interview_url}calendar/").status_code, 404)

    @override_settings(
        EMAIL_DELIVERY="console",
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
        PORTAL_EMAIL_SYNC=True,
    )
    def test_notification_emails(self):
        from django.core import mail

        job = self.post_job()
        with self.captureOnCommitCallbacks(execute=True):
            app = self.apply(job)
        self.assertTrue(any("New application" in m.subject for m in mail.outbox))
        with self.captureOnCommitCallbacks(execute=True):
            self.rec.patch(
                f"/api/portal/applications/{app['id']}/", {"status": "shortlisted"}, format="json"
            )
        self.assertTrue(
            any(m.to == [self.candidate.email] and "Shortlisted" in m.subject for m in mail.outbox)
        )

    def test_admin_user_details_and_exports(self):
        job = self.post_job()
        self.apply(job)
        details = self.adm.get(f"/api/portal/admin/users/{self.recruiter.pk}/details/").data
        self.assertEqual(details["jobs"][0]["applicants"], 1)
        users_csv = self.adm.get("/api/portal/admin/users/export/", {"role": "candidate"})
        self.assertEqual(users_csv.status_code, 200)
        self.assertIn("cand@example.com", users_csv.content.decode())
        activity_csv = self.adm.get("/api/portal/admin/activity/export/")
        self.assertIn("job.create", activity_csv.content.decode())
        for path in (
            "/api/portal/admin/users/export/",
            "/api/portal/admin/activity/export/",
            f"/api/portal/admin/users/{self.candidate.pk}/details/",
        ):
            self.assertEqual(self.rec.get(path).status_code, 403, path)


class PermissionMatrixTests(PortalTestCase):
    """Every portal endpoint, as every kind of user."""

    def test_endpoint_access_by_role(self):
        job = self.post_job()
        self.upload_resume()
        app = self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json").data
        pending = make_user("pendingrec", "recruiter", approved=False)
        clients = {
            "anonymous": APIClient(HTTP_HOST="127.0.0.1"),
            "candidate": self.cand,
            "pending": client_for(pending),
            "recruiter": self.rec,
            "admin": self.adm,
        }
        everyone = {"candidate", "pending", "recruiter", "admin"}
        matrix = [
            ("/api/portal/dashboard/", everyone),
            ("/api/portal/jobs/", everyone),
            ("/api/portal/jobs/?scope=all", {"admin"}),
            ("/api/portal/me/profile/", {"candidate"}),
            ("/api/portal/me/resumes/", {"candidate"}),
            (f"/api/portal/applications/{app['id']}/", {"candidate", "recruiter", "admin"}),
            ("/api/portal/applications/export/", {"recruiter", "admin"}),
            ("/api/portal/external/providers/", {"recruiter", "admin"}),
            ("/api/portal/admin/users/", {"admin"}),
            ("/api/portal/admin/settings/", {"admin"}),
            ("/api/portal/admin/integrations/", {"admin"}),
            ("/api/portal/admin/activity/", {"admin"}),
            ("/api/portal/admin/analytics/", {"admin"}),
            ("/api/portal/admin/reports/", {"admin"}),
            ("/api/recruiting/resumes/", {"recruiter", "admin"}),
        ]
        for path, allowed in matrix:
            for role, client in clients.items():
                code = client.get(path).status_code
                if role in allowed:
                    self.assertLess(code, 400, f"{role} should reach {path} (got {code})")
                else:
                    self.assertIn(code, {401, 403, 404}, f"{role} must not reach {path} ({code})")
