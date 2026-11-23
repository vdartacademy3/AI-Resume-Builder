"""Live job listings, saved live jobs, the candidate directory and the admin integrations page."""

from unittest.mock import MagicMock, patch

import requests
from django.core.cache import cache
from django.test import override_settings

from recruiting.models import CandidateResume
from recruiting.services import jobs

from .models import Application, CandidateProfile, SavedExternalJob
from .services.platform import set_setting
from .tests import JOB, PortalTestCase, client_for, make_user

PAST = "2020-01-01T00:00:00Z"
FUTURE = "2099-01-01T00:00:00Z"


def boards(broken=(), extra_himalayas=()):
    """Fake replies from every job API, chosen by a word in the URL."""
    bodies = {
        "himalayas": {
            "jobs": [
                {
                    "guid": "h1",
                    "title": "Python Developer",
                    "companyName": "Example Ltd",
                    "locationRestrictions": ["India"],
                    "description": "<p>Django REST APIs.</p>",
                    "applicationLink": "https://himalayas.example/1",
                    "minSalary": 1200000,
                    "maxSalary": 1800000,
                    "employmentType": "Full Time",
                    "pubDate": "2026-11-10T00:00:00Z",
                    "expiryDate": FUTURE,
                },
                {
                    "guid": "h2",
                    "title": "Expired Analyst",
                    "companyName": "Old Co",
                    "locationRestrictions": ["India"],
                    "applicationLink": "https://himalayas.example/2",
                    "pubDate": "2026-11-01T00:00:00Z",
                    "expiryDate": PAST,
                },
                *extra_himalayas,
            ]
        },
        "remotive": {
            "jobs": [
                {
                    "id": 7,
                    "title": "Data Analyst",
                    "company_name": "Acme",
                    "url": "https://r.example/7",
                    "description": "<p>SQL and Python reports</p>",
                    "job_type": "contract",
                    "publication_date": "2026-11-14T00:00:00",
                },
                # Listed on two boards: shown once.
                {
                    "id": 8,
                    "title": "Python Developer",
                    "company_name": "Example Ltd",
                    "url": "https://r.example/8",
                    "publication_date": "2026-11-09T00:00:00",
                },
            ]
        },
        "jobicy": {
            "jobs": [
                {
                    "id": 3,
                    "jobTitle": "Analytics Engineer",
                    "companyName": "Gamma",
                    "jobGeo": "APAC",
                    "url": "https://j.example/3",
                    "jobType": ["full-time"],
                    "pubDate": "2026-11-12 10:00:00",
                }
            ]
        },
        "arbeitnow": {
            "data": [
                {
                    "slug": "bi-dev",
                    "title": "BI Analyst",
                    "company_name": "Beta",
                    "location": "Berlin",
                    "remote": False,
                    "url": "https://a.example/1",
                    "description": "Reports",
                    "tags": [],
                    "job_types": ["full"],
                    "created_at": 1763000000,
                }
            ]
        },
        "adzuna": {
            "results": [
                {
                    "id": 99,
                    "title": "Business Analyst",
                    "company": {"display_name": "Delta"},
                    "location": {"display_name": "Chennai, Tamil Nadu"},
                    "redirect_url": "https://adzuna.example/99",
                    "description": "Requirements and SQL",
                    "category": {"label": "IT Jobs"},
                    "contract_time": "full_time",
                    "created": "2026-11-15T00:00:00Z",
                }
            ]
        },
    }

    def fake_get(url, params=None, headers=None, timeout=None):
        name = next(key for key in bodies if key in url)
        if name in broken:
            return MagicMock(status_code=503)
        return MagicMock(status_code=200, json=lambda: bodies[name])

    return fake_get


@override_settings(JOB_SEARCH_COUNTRY="India", ADZUNA_APP_ID="", ADZUNA_APP_KEY="")
class LiveJobsTests(PortalTestCase):
    def setUp(self):
        super().setUp()
        cache.clear()

    def live(self, client=None, **params):
        with patch("recruiting.services.jobs.requests.get", side_effect=boards()) as get:
            response = (client or self.cand).get("/api/portal/live-jobs/", params)
        self.calls = get.call_args_list
        return response

    def test_listing_merges_sources_drops_duplicates_and_expired_jobs(self):
        response = self.live()
        self.assertEqual(response.status_code, 200)
        titles = [job["title"] for job in response.data["results"]]
        self.assertEqual(sorted(titles), ["Analytics Engineer", "Data Analyst", "Python Developer"])
        self.assertNotIn("Expired Analyst", titles)
        self.assertEqual(response.data["country"], "India")
        sources = {row["key"]: row for row in response.data["sources"]}
        self.assertTrue(sources["himalayas"]["ok"])
        self.assertTrue(sources["arbeitnow"]["skipped"])  # Germany only
        self.assertIn("Germany", sources["arbeitnow"]["note"])
        self.assertTrue(sources["adzuna"]["skipped"])  # optional, no keys
        job = next(j for j in response.data["results"] if j["title"] == "Python Developer")
        for field in ("company", "location", "employment_label", "source", "url", "description"):
            self.assertIn(field, job)
        self.assertEqual(job["source"], "Himalayas")
        self.assertFalse(job["saved"])
        self.assertEqual(response.data["default_country"], "India")

    def test_newest_sort_relevance_and_pagination(self):
        newest = self.live(sort="newest").data["results"]
        dates = [job["created"] for job in newest]
        self.assertEqual(dates, sorted(dates, reverse=True))
        relevant = self.live(q="python").data["results"]
        self.assertEqual(relevant[0]["title"], "Python Developer")
        first = self.live(page_size=2, page=1).data
        second = self.live(page_size=2, page=2).data
        self.assertEqual(first["count"], 3)
        self.assertEqual(len(first["results"]), 2)
        self.assertEqual(len(second["results"]), 1)
        self.assertEqual(self.live(sort="random").status_code, 400)

    def test_filters(self):
        contract = self.live(employment_type="contract").data["results"]
        self.assertEqual([job["title"] for job in contract], ["Data Analyst"])
        remote = self.live(work_mode="remote").data
        self.assertEqual(remote["count"], 3)
        self.assertEqual(self.live(location="Nowhere-ville").data["count"], 0)
        facets = self.live().data["facets"]
        self.assertIn("contract", facets["employment_types"])

    def test_country_choice_and_validation(self):
        self.live(country="")
        self.assertTrue(any("arbeitnow" in call.args[0] for call in self.calls))
        response = self.live(country="")
        self.assertIn("BI Analyst", [job["title"] for job in response.data["results"]])
        self.assertEqual(self.live(country="Atlantis").status_code, 400)
        anywhere = self.live(country="any")
        self.assertEqual(anywhere.data["country"], "")

    def test_admin_country_setting_wins_over_env(self):
        set_setting("job_search_country", "Germany")
        response = self.live()
        self.assertEqual(response.data["country"], "Germany")
        himalayas = next(c for c in self.calls if "himalayas" in c.args[0])
        self.assertEqual(himalayas.kwargs["params"]["country"], "Germany")

    def test_results_are_cached_until_refresh(self):
        self.live()
        first_calls = len(self.calls)
        self.assertGreater(first_calls, 0)
        cached = self.live()
        self.assertEqual(len(self.calls), 0)
        self.assertTrue(
            all(row["cached"] for row in cached.data["sources"] if row["ok"] and not row["skipped"])
        )
        self.live(refresh="1")
        self.assertEqual(len(self.calls), first_calls)

    def test_turned_off_provider_is_skipped(self):
        set_setting("disabled_integrations", ["himalayas"])
        response = self.live()
        self.assertFalse(any("himalayas" in call.args[0] for call in self.calls))
        himalayas = next(row for row in response.data["sources"] if row["key"] == "himalayas")
        self.assertIn("Turned off", himalayas["note"])
        # The duplicate on Remotive now shows instead.
        python = next(j for j in response.data["results"] if j["title"] == "Python Developer")
        self.assertEqual(python["source"], "Remotive")

    def test_one_source_down_and_all_sources_down(self):
        with patch(
            "recruiting.services.jobs.requests.get", side_effect=boards(broken=("himalayas",))
        ):
            response = self.cand.get("/api/portal/live-jobs/")
        self.assertEqual(response.status_code, 200)
        himalayas = next(row for row in response.data["sources"] if row["key"] == "himalayas")
        self.assertFalse(himalayas["ok"])
        self.assertIn("503", himalayas["error"])
        cache.clear()
        with patch("recruiting.services.jobs.requests.get", side_effect=requests.ConnectionError()):
            response = self.cand.get("/api/portal/live-jobs/")
        self.assertEqual(response.status_code, 502)

    @override_settings(ADZUNA_APP_ID="id-1234", ADZUNA_APP_KEY="key-secret-5678")
    def test_adzuna_is_used_when_configured(self):
        response = self.live()
        titles = [job["title"] for job in response.data["results"]]
        self.assertIn("Business Analyst", titles)
        adzuna = next(c for c in self.calls if "adzuna" in c.args[0])
        self.assertIn("/jobs/in/", adzuna.args[0])
        job = next(j for j in response.data["results"] if j["source"] == "Adzuna")
        self.assertEqual(job["work_mode"], "onsite")

    def test_login_required(self):
        from rest_framework.test import APIClient

        self.assertEqual(APIClient().get("/api/portal/live-jobs/").status_code, 401)


class SavedLiveJobsTests(PortalTestCase):
    def test_save_list_and_remove(self):
        job = {
            "id": "himalayas-h1",
            "url": "https://himalayas.example/1",
            "title": "Python Developer",
            "company": "Example Ltd",
            "source": "Himalayas",
            "secret_field": "not stored",
        }
        self.assertEqual(
            self.cand.post("/api/portal/live-jobs/saved/", job, format="json").status_code, 201
        )
        # Saving again updates the same bookmark.
        self.cand.post("/api/portal/live-jobs/saved/", job, format="json")
        self.assertEqual(SavedExternalJob.objects.filter(user=self.candidate).count(), 1)
        saved = self.cand.get("/api/portal/live-jobs/saved/").data["results"]
        self.assertEqual(saved[0]["title"], "Python Developer")
        self.assertTrue(saved[0]["saved"])
        self.assertNotIn("secret_field", saved[0])
        bad = {**job, "url": "javascript:alert(1)"}
        self.assertEqual(
            self.cand.post("/api/portal/live-jobs/saved/", bad, format="json").status_code, 400
        )
        self.assertEqual(
            self.cand.delete("/api/portal/live-jobs/saved/?id=himalayas-h1").status_code, 204
        )
        self.assertEqual(
            self.cand.delete("/api/portal/live-jobs/saved/?id=himalayas-h1").status_code, 404
        )

    def test_snapshot_is_cleaned_and_limit_allows_resaving(self):
        long_id = "x" * 300
        job = {
            "id": long_id,
            "url": "https://example.com/job",
            "title": "T" * 500,
            "salary_min": "lots",
            "salary_max": "90000",
            "company_logo": "javascript:alert(1)",
        }
        self.cand.post("/api/portal/live-jobs/saved/", job, format="json")
        saved = self.cand.get("/api/portal/live-jobs/saved/").data["results"][0]
        self.assertEqual(saved["id"], long_id[:120])  # the id that unsaving uses
        self.assertEqual(len(saved["title"]), 200)
        self.assertIsNone(saved["salary_min"])
        self.assertEqual(saved["salary_max"], 90000)
        self.assertEqual(saved["company_logo"], "")
        self.assertEqual(
            self.cand.delete(f"/api/portal/live-jobs/saved/?id={saved['id']}").status_code, 204
        )
        SavedExternalJob.objects.bulk_create(
            SavedExternalJob(user=self.candidate, external_id=f"j{i}", data={}) for i in range(200)
        )
        again = {"id": "j5", "url": "https://example.com/5"}
        self.assertEqual(
            self.cand.post("/api/portal/live-jobs/saved/", again, format="json").status_code, 201
        )
        new = {"id": "new", "url": "https://example.com/new"}
        self.assertEqual(
            self.cand.post("/api/portal/live-jobs/saved/", new, format="json").status_code, 400
        )

    def test_only_candidates_save_jobs(self):
        self.assertEqual(self.rec.get("/api/portal/live-jobs/saved/").status_code, 403)


class CandidateDirectoryTests(PortalTestCase):
    def setUp(self):
        super().setUp()
        CandidateProfile.objects.create(
            user=self.candidate,
            full_name="Asha Raman",
            headline="Business analyst",
            preferred_role="Senior Business Analyst",
            availability="two_weeks",
            location="Chennai",
            skills=["SQL", "JIRA"],
            education=[{"degree": "B.E.", "institution": "Anna University"}],
            years_experience=9,
            phone="+91 98765 43210",
        )
        self.private = make_user("private")
        CandidateProfile.objects.create(
            user=self.private,
            full_name="Private Person",
            skills=["Python"],
            location="Pune",
            phone="+91 1",
            contact_visible=False,
        )
        self.resume_only = make_user("resumeonly")
        CandidateResume.objects.create(
            owner=self.resume_only,
            name="Ravi Kumar",
            location="Bengaluru",
            skills=["Java", "Spring"],
            experience_months=30,
            highest_education="B.Tech",
        )
        make_user("nobody")  # no profile and no resume: not listed

    def test_list_shows_registered_candidates_with_privacy(self):
        response = self.rec.get("/api/portal/candidates/")
        self.assertEqual(response.status_code, 200)
        rows = {row["name"]: row for row in response.data["results"]}
        self.assertEqual(set(rows), {"Asha Raman", "Private Person", "Ravi Kumar"})
        asha = rows["Asha Raman"]
        self.assertEqual(asha["preferred_role"], "Senior Business Analyst")
        self.assertEqual(asha["availability_label"], "Within 2 weeks")
        self.assertEqual(asha["education"], "B.E. · Anna University")
        self.assertEqual(asha["email"], "cand@example.com")
        hidden = rows["Private Person"]
        self.assertTrue(hidden["contact_hidden"])
        self.assertEqual(hidden["email"], "")
        self.assertEqual(hidden["phone"], "")
        ravi = rows["Ravi Kumar"]
        self.assertEqual(ravi["years_experience"], 2.5)
        self.assertEqual(ravi["skills"], ["Java", "Spring"])
        self.assertIsNotNone(ravi["resume_id"])

    def test_filters(self):
        def names(**params):
            data = self.rec.get("/api/portal/candidates/", params).data
            return sorted(row["name"] for row in data["results"])

        self.assertEqual(names(search="analyst"), ["Asha Raman"])
        self.assertEqual(names(skill="java"), ["Ravi Kumar"])
        self.assertEqual(names(location="pune"), ["Private Person"])
        self.assertEqual(names(availability="two_weeks"), ["Asha Raman"])
        self.assertEqual(names(min_experience=5), ["Asha Raman"])

    def test_detail_shows_only_own_applications(self):
        job = self.post_job()
        other = self.post_job(self.other_recruiter_client(), title="Other role")
        Application.objects.create(job_id=job["id"], candidate=self.candidate)
        Application.objects.create(job_id=other["id"], candidate=self.candidate)
        detail = self.rec.get(f"/api/portal/candidates/{self.candidate.id}/").data
        self.assertEqual([app["job"] for app in detail["applications"]], [JOB["title"]])
        self.assertEqual(detail["education_list"][0]["degree"], "B.E.")
        admin_view = self.adm.get(f"/api/portal/candidates/{self.candidate.id}/").data
        self.assertEqual(len(admin_view["applications"]), 2)
        self.assertEqual(
            self.rec.get(f"/api/portal/candidates/{self.recruiter.id}/").status_code, 404
        )

    def other_recruiter_client(self):
        return client_for(self.other_recruiter)

    def test_candidates_cannot_browse_candidates(self):
        self.assertEqual(self.cand.get("/api/portal/candidates/").status_code, 403)
        pending = client_for(make_user("pending", "recruiter", approved=False))
        self.assertEqual(pending.get("/api/portal/candidates/").status_code, 403)


@override_settings(
    GITHUB_TOKEN="ghp-secret-token-9876",
    GITHUB_SEARCH_ENABLED=True,
    ADZUNA_APP_ID="",
    ADZUNA_APP_KEY="adzuna-secret-4321",
    JOB_SEARCH_COUNTRY="India",
)
class AdminIntegrationsTests(PortalTestCase):
    def setUp(self):
        super().setUp()
        cache.clear()

    def test_cards_mask_secrets(self):
        data = self.adm.get("/api/portal/admin/integrations/").data
        cards = {card["key"]: card for card in data["cards"]}
        self.assertTrue(
            {"github", "himalayas", "remotive", "jobicy", "arbeitnow", "adzuna", "smtp"}
            <= set(cards)
        )
        self.assertNotIn("ghp-secret-token", str(data))
        self.assertNotIn("adzuna-secret", str(data))
        token = cards["github"]["optional_keys"][0]
        self.assertEqual(token["masked"], "••••••••9876")
        self.assertEqual(cards["github"]["status"], "configured")
        # Keyless boards list no key fields.
        self.assertEqual(
            cards["remotive"]["required_keys"] + cards["remotive"]["optional_keys"], []
        )
        # Adzuna needs both keys: half set is still optional / not set up.
        self.assertEqual(cards["adzuna"]["status"], "optional")
        self.assertEqual(data["job_settings"]["value"], "India")
        self.assertIn("India", data["countries"])

    def test_toggles_and_country(self):
        response = self.adm.patch(
            "/api/portal/admin/integrations/",
            {"enabled": {"remotive": False, "github": False}, "job_search_country": "Germany"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        cards = {card["key"]: card for card in response.data["cards"]}
        self.assertEqual(cards["remotive"]["status"], "disabled")
        self.assertFalse(cards["github"]["enabled"])
        self.assertEqual(response.data["job_settings"]["value"], "Germany")
        self.assertEqual(jobs.default_country(), "Germany")
        # GitHub search is refused while it is off.
        search = self.rec.post(
            "/api/portal/external/search/", {"provider": "github", "title": "dev"}, format="json"
        )
        self.assertEqual(search.status_code, 403)
        providers = self.rec.get("/api/portal/external/providers/").data["providers"]
        self.assertFalse(providers[0]["enabled"])
        self.adm.patch(
            "/api/portal/admin/integrations/", {"enabled": {"github": True}}, format="json"
        )
        cards = {c["key"]: c for c in self.adm.get("/api/portal/admin/integrations/").data["cards"]}
        self.assertTrue(cards["github"]["enabled"])
        self.assertFalse(cards["remotive"]["enabled"])

    def test_validation(self):
        def patch_status(body):
            return self.adm.patch(
                "/api/portal/admin/integrations/", body, format="json"
            ).status_code

        self.assertEqual(patch_status({"job_search_country": "Atlantis"}), 400)
        self.assertEqual(patch_status({"enabled": {"smtp": False}}), 400)
        self.assertEqual(patch_status({"enabled": {"github": "no"}}), 400)
        self.assertEqual(patch_status({"enabled": ["github"]}), 400)
        self.assertEqual(patch_status({}), 400)
        self.assertEqual(patch_status({"job_search_country": ""}), 200)  # back to .env

    def test_connection_tests(self):
        rate = MagicMock(
            status_code=200,
            json=lambda: {"resources": {"core": {"remaining": 4990, "limit": 5000}}},
        )
        with patch("portal.services.integrations.requests.get", return_value=rate):
            response = self.adm.post("/api/portal/admin/integrations/github/test/")
        self.assertTrue(response.data["ok"])
        self.assertIn("4990 of 5000", response.data["message"])
        cards = {c["key"]: c for c in response.data["payload"]["cards"]}
        self.assertEqual(cards["github"]["status"], "connected")
        with patch("recruiting.services.jobs.requests.get", side_effect=boards()):
            response = self.adm.post("/api/portal/admin/integrations/himalayas/test/")
        self.assertTrue(response.data["ok"])
        with patch("recruiting.services.jobs.requests.get", side_effect=boards(broken=("jobicy",))):
            response = self.adm.post("/api/portal/admin/integrations/jobicy/test/")
        self.assertFalse(response.data["ok"])
        response = self.adm.post("/api/portal/admin/integrations/drive/test/")
        self.assertFalse(response.data["ok"])

    def test_admin_only(self):
        self.assertEqual(self.rec.get("/api/portal/admin/integrations/").status_code, 403)
        self.assertEqual(
            self.rec.patch(
                "/api/portal/admin/integrations/", {"job_search_country": ""}, format="json"
            ).status_code,
            403,
        )
        self.assertEqual(
            self.cand.post("/api/portal/admin/integrations/github/test/").status_code, 403
        )


class NonTechnicalSearchTests(PortalTestCase):
    """Candidate search and evaluation work for non-technical roles, not just developers."""

    def setUp(self):
        super().setUp()
        self.hr = make_user("hrperson")
        CandidateProfile.objects.create(
            user=self.hr,
            full_name="Meena HR",
            headline="HR executive",
            skills=["Recruitment", "Payroll", "Onboarding", "HRMS", "Employee Relations"],
            certifications=["SHRM-CP"],
            years_experience=4,
            preferred_work_mode="hybrid",
            education=[{"degree": "MBA HR", "institution": "Madras University"}],
        )
        self.dev = make_user("devperson")
        CandidateProfile.objects.create(
            user=self.dev,
            full_name="Arjun Dev",
            headline="Python developer",
            skills=["Python", "Django", "AWS", "Docker"],
            certifications=["AWS Certified Developer"],
            years_experience=3,
            preferred_work_mode="remote",
        )
        self.job = self.post_job(
            title="HR Executive",
            description="HR executive for recruitment, payroll processing, employee onboarding "
            "and HRMS administration.",
            skills=["Recruitment", "Payroll", "Onboarding", "HRMS"],
            experience_min=2,
        )

    def names(self, **params):
        data = self.rec.get("/api/portal/candidates/", params).data
        return [row["name"] for row in data["results"]]

    def test_role_type_certifications_and_preferences(self):
        self.assertEqual(self.names(role_type="non_technical"), ["Meena HR"])
        self.assertEqual(self.names(role_type="technical"), ["Arjun Dev"])
        self.assertEqual(self.names(certification="shrm"), ["Meena HR"])
        self.assertEqual(self.names(education="MBA"), ["Meena HR"])
        self.assertEqual(self.names(work_mode="remote"), ["Arjun Dev"])
        row = self.rec.get("/api/portal/candidates/", {"search": "Meena"}).data["results"][0]
        self.assertEqual(row["certifications"], ["SHRM-CP"])
        self.assertEqual(row["preferences"]["work_mode"], "hybrid")

    def test_candidates_are_ranked_against_a_non_technical_job(self):
        data = self.rec.get("/api/portal/candidates/", {"job": self.job["id"]}).data
        first, second = data["results"][0], data["results"][1]
        self.assertEqual(first["name"], "Meena HR")
        self.assertGreater(first["match"]["score"], second["match"]["score"])
        self.assertIn("Payroll", first["match"]["matched_skills"])
        self.assertEqual(data["job"]["title"], "HR Executive")
        # Only the organisation's own jobs can be used.
        other = client_for(self.other_recruiter)
        self.assertEqual(
            other.get("/api/portal/candidates/", {"job": self.job["id"]}).status_code, 404
        )

    @override_settings(LLM_PROVIDER="", LLM_MODEL="")
    def test_assessment_without_ai_uses_the_score(self):
        url = f"/api/portal/candidates/{self.hr.pk}/assess/"
        response = self.rec.post(url, {"job": self.job["id"]}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["source"], "rules")
        self.assertIn("Has Payroll", response.data["strengths"])
        self.assertIn(response.data["recommendation"], {"strong fit", "possible fit", "not a fit"})
        other = client_for(self.other_recruiter)
        self.assertEqual(other.post(url, {"job": self.job["id"]}, format="json").status_code, 400)

    @override_settings(LLM_PROVIDER="openai", LLM_MODEL="test-model")
    def test_assessment_with_ai(self):
        answer = {
            "summary": "Solid HR generalist with payroll depth.",
            "strengths": ["Payroll", "Onboarding"],
            "gaps": ["No statutory compliance"],
            "recommendation": "strong fit",
            "interview_questions": ["Walk us through a payroll cycle."],
        }
        with patch("ai.services.llm.generate_json", return_value=answer) as model:
            response = self.rec.post(
                f"/api/portal/candidates/{self.hr.pk}/assess/",
                {"job": self.job["id"]},
                format="json",
            )
        self.assertEqual(response.data["source"], "ai")
        self.assertEqual(response.data["recommendation"], "strong fit")
        self.assertEqual(response.data["interview_questions"], ["Walk us through a payroll cycle."])
        self.assertIn("match", response.data)  # the explainable score is always included
        sent = model.call_args.args[1]
        self.assertEqual(sent["job"]["title"], "HR Executive")


class JobStatusTests(PortalTestCase):
    """Candidates say whether they are open to work; recruiters can skip people who are hired."""

    def setUp(self):
        super().setUp()
        self.people = {}
        for name, status, skills in (
            ("open", "open_to_work", ["Payroll", "Recruitment"]),
            ("offers", "open_to_offers", ["Payroll"]),
            ("busy", "not_looking", ["Payroll", "Recruitment", "Onboarding"]),
            ("taken", "hired", ["Payroll", "Recruitment", "Onboarding", "HRMS"]),
            ("silent", "", ["Payroll"]),
        ):
            user = make_user(name)
            CandidateProfile.objects.create(
                user=user, full_name=name.title(), skills=skills, job_status=status
            )
            self.people[name] = user

    def names(self, **params):
        data = self.rec.get("/api/portal/candidates/", params).data
        return sorted(row["name"] for row in data["results"])

    def test_candidate_sets_their_job_status(self):
        client = client_for(self.people["open"])
        response = client.put("/api/portal/me/profile/", {"job_status": "hired"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["job_status"], "hired")
        self.assertIsNotNone(response.data["job_status_updated_at"])
        bad = client.put("/api/portal/me/profile/", {"job_status": "retired"}, format="json")
        self.assertEqual(bad.status_code, 400)

    def test_recruiters_see_and_filter_job_status(self):
        rows = {r["name"]: r for r in self.rec.get("/api/portal/candidates/").data["results"]}
        self.assertEqual(rows["Taken"]["job_status_label"], "Hired")
        self.assertEqual(rows["Silent"]["job_status_label"], "Not stated")
        self.assertEqual(self.names(job_status="available"), ["Offers", "Open", "Silent"])
        self.assertEqual(self.names(job_status="hired"), ["Taken"])
        self.assertEqual(self.names(job_status="open_to_work"), ["Open"])

    def test_hired_and_not_looking_rank_last_against_a_job(self):
        job = self.post_job(
            title="HR Executive",
            description="Payroll, recruitment, onboarding and HRMS.",
            skills=["Payroll", "Recruitment", "Onboarding", "HRMS"],
        )
        order = [
            row["name"]
            for row in self.rec.get("/api/portal/candidates/", {"job": job["id"]}).data["results"]
        ]
        # "Taken" matches best but is hired, so the available people come first.
        self.assertEqual(set(order[-2:]), {"Taken", "Busy"})
        self.assertEqual(order[0], "Open")

    def test_hiring_marks_the_candidate_as_hired(self):
        job = self.post_job()
        self.upload_resume(client_for(self.people["open"]))
        client_for(self.people["open"]).post(
            f"/api/portal/jobs/{job['id']}/apply/", {}, format="json"
        )
        application = Application.objects.get()
        self.rec.patch(
            f"/api/portal/applications/{application.pk}/", {"status": "hired"}, format="json"
        )
        profile = CandidateProfile.objects.get(user=self.people["open"])
        self.assertEqual(profile.job_status, "hired")
        self.assertIsNotNone(profile.job_status_updated_at)
        listed = self.rec.get("/api/portal/applications/").data["results"][0]
        self.assertEqual(listed["candidate"]["job_status_label"], "Hired")
        self.assertTrue(
            self.people["open"].notifications.filter(title="Your job status is now Hired").exists()
        )
