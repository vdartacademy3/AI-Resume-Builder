import io
import zipfile

from django.core import mail
from django.test import override_settings

from ..models import CandidateResume, EmailLog, ScreeningRun
from .base import JOB_DESCRIPTION, RecruitingTestCase


class ScreeningTests(RecruitingTestCase):
    def setUp(self):
        super().setUp()
        self.upload(self.python_docx(), self.accountant_pdf())
        self.asha = CandidateResume.objects.get(email="asha.raman@example.com")
        self.ravi = CandidateResume.objects.get(email="ravi.kumar@example.com")

    def create_run(self, **extra):
        return self.client.post(
            "/api/recruiting/screenings/",
            {
                "job_description": JOB_DESCRIPTION,
                "job_type": "Full-time",
                "source": "CEIPAL",
                **extra,
            },
            format="json",
        )

    def test_run_ranks_resumes_and_explains_scores(self):
        response = self.create_run()
        self.assertEqual(response.status_code, 201)
        run = response.data["run"]
        self.assertEqual(run["job_title"], "Python Developer")
        self.assertEqual(run["job_location"], "Chennai")
        self.assertEqual(run["result_count"], 2)
        first, second = response.data["results"]
        self.assertEqual(first["resume"]["id"], self.asha.pk)
        self.assertGreater(first["score"], second["score"])
        self.assertIn("Django", first["matched_skills"])
        self.assertIn("skills", first["breakdown"])
        self.asha.refresh_from_db()
        self.assertEqual(self.asha.status, "screened")

    def test_validation_and_empty_pool(self):
        self.assertEqual(self.create_run(job_description="too short").status_code, 400)
        CandidateResume.objects.all().delete()
        response = self.create_run()
        self.assertEqual(response.status_code, 400)
        self.assertIn("talent pool is empty", response.data["error"])

    def test_shortlist_by_range_and_selection(self):
        run_id = self.create_run().data["run"]["id"]
        by_range = self.client.post(
            f"/api/recruiting/screenings/{run_id}/shortlist/",
            {"min_score": 0, "max_score": 100, "top_n": 1},
            format="json",
        )
        self.assertEqual(by_range.data["changed"], 1)
        self.assertEqual(by_range.data["run"]["shortlisted_count"], 1)
        self.asha.refresh_from_db()
        self.assertEqual(self.asha.status, "shortlisted")

        results = {r["resume"]["id"]: r["id"] for r in by_range.data["results"]}
        toggled = self.client.post(
            f"/api/recruiting/screenings/{run_id}/shortlist/",
            {"result_ids": [results[self.asha.pk]], "shortlisted": False},
            format="json",
        )
        self.assertEqual(toggled.data["run"]["shortlisted_count"], 0)
        self.asha.refresh_from_db()
        self.assertEqual(self.asha.status, "screened")

        invalid = self.client.post(
            f"/api/recruiting/screenings/{run_id}/shortlist/",
            {"min_score": 80, "max_score": 10, "top_n": 5},
            format="json",
        )
        self.assertEqual(invalid.status_code, 400)

    def test_excel_exports(self):
        run_id = self.create_run().data["run"]["id"]
        empty = self.client.get(
            f"/api/recruiting/screenings/{run_id}/export/", {"scope": "shortlisted"}
        )
        self.assertEqual(empty.status_code, 400)
        self.client.post(
            f"/api/recruiting/screenings/{run_id}/shortlist/", {"top_n": 1}, format="json"
        )
        export = self.client.get(
            f"/api/recruiting/screenings/{run_id}/export/", {"scope": "shortlisted"}
        )
        self.assertEqual(export.status_code, 200)
        self.assertIn("shortlisted_candidates_", export["Content-Disposition"])
        with zipfile.ZipFile(io.BytesIO(export.content)) as workbook:
            strings = workbook.read("xl/sharedStrings.xml")
        self.assertIn(b"Asha Raman", strings)
        self.assertNotIn(b"Ravi Kumar", strings)

    def test_formula_injection_is_written_as_text(self):
        self.asha.name = '=HYPERLINK("http://evil")'
        self.asha.save()
        run_id = self.create_run().data["run"]["id"]
        export = self.client.get(f"/api/recruiting/screenings/{run_id}/export/")
        with zipfile.ZipFile(io.BytesIO(export.content)) as workbook:
            sheet = workbook.read("xl/worksheets/sheet1.xml")
        self.assertNotIn(b"<f>", sheet)

    def test_runs_list_detail_and_delete(self):
        run_id = self.create_run().data["run"]["id"]
        self.assertEqual(len(self.client.get("/api/recruiting/screenings/").data["results"]), 1)
        self.assertEqual(
            len(self.client.get(f"/api/recruiting/screenings/{run_id}/").data["results"]), 2
        )
        self.assertEqual(
            self.client.delete(f"/api/recruiting/screenings/{run_id}/").status_code, 204
        )
        self.assertFalse(ScreeningRun.objects.exists())


class EmailTests(RecruitingTestCase):
    def setUp(self):
        super().setUp()
        self.upload(self.python_docx(), self.accountant_pdf())
        self.ids = list(CandidateResume.objects.values_list("pk", flat=True))

    @override_settings(EMAIL_DELIVERY="")
    def test_unconfigured_email_is_reported(self):
        response = self.client.post(
            "/api/recruiting/emails/send/",
            {"kind": "shortlisted", "resume_ids": self.ids},
            format="json",
        )
        self.assertEqual(response.status_code, 503)
        self.assertIn("EMAIL_HOST", response.data["detail"])
        self.assertEqual(len(mail.outbox), 0)

    @override_settings(EMAIL_DELIVERY="smtp", RECRUITING_ORG_NAME="Acme Talent")
    def test_sends_personalised_emails_and_updates_status(self):
        CandidateResume.objects.filter(email="ravi.kumar@example.com").update(email="")
        response = self.client.post(
            "/api/recruiting/emails/send/",
            {"kind": "shortlisted", "resume_ids": self.ids, "body": "Hi {name}, you are through!"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["sent"]), 1)
        self.assertEqual(len(response.data["skipped"]), 1)
        self.assertEqual(mail.outbox[0].to, ["asha.raman@example.com"])
        self.assertEqual(mail.outbox[0].body, "Hi Asha Raman, you are through!")
        self.assertEqual(CandidateResume.objects.get(name="Asha Raman").status, "shortlisted")
        self.assertTrue(EmailLog.objects.get().success)

    @override_settings(EMAIL_DELIVERY="smtp", RECRUITING_ORG_NAME="Acme Talent")
    def test_rejection_template_marks_candidates_not_selected(self):
        templates = self.client.get("/api/recruiting/emails/templates/").data
        self.assertIn("Acme Talent", templates["templates"]["rejected"]["body"])
        self.client.post(
            "/api/recruiting/emails/send/",
            {"kind": "rejected", "resume_ids": self.ids},
            format="json",
        )
        self.assertEqual(
            set(CandidateResume.objects.values_list("status", flat=True)), {"rejected"}
        )
        self.assertEqual(
            sorted(message.body.split(",")[0] for message in mail.outbox),
            ["Dear Asha Raman", "Dear Ravi Kumar"],
        )


class AnalyticsTests(RecruitingTestCase):
    def test_dashboard_aggregates(self):
        self.upload(self.python_docx(), self.accountant_pdf())
        self.client.post(
            "/api/recruiting/screenings/", {"job_description": JOB_DESCRIPTION}, format="json"
        )
        data = self.client.get("/api/recruiting/analytics/").data
        self.assertEqual(data["kpis"]["total_resumes"], 2)
        self.assertEqual(data["kpis"]["screening_runs"], 1)
        self.assertIsNotNone(data["kpis"]["mean_score"])
        self.assertEqual(sum(b["count"] for b in data["scores"]), 2)
        self.assertEqual(len(data["uploads"]), 30)
        self.assertIn("Python", [s["label"] for s in data["skills"]])

        filtered = self.client.get("/api/recruiting/analytics/", {"skill": "Tally"}).data
        self.assertEqual(filtered["kpis"]["filtered_resumes"], 1)
        self.assertEqual(
            self.client.get("/api/recruiting/analytics/", {"date": "11/10/2026"}).status_code, 400
        )


class AnalyticsFilterOptionTests(RecruitingTestCase):
    def setUp(self):
        super().setUp()
        self.client.force_authenticate(self.recruiter)

    def test_filter_options_are_unique_despite_default_ordering(self):
        from accounts.orgs import org_of

        for index in range(3):
            CandidateResume.objects.create(
                name=f"Person {index}",
                qualification="BTech",
                source="LinkedIn",
                skills=["Python"],
                organization=org_of(self.recruiter),
            )
        filters = self.client.get("/api/recruiting/analytics/").data["filters"]
        self.assertEqual(filters["qualifications"], ["BTech"])
        self.assertEqual(filters["sources"], ["LinkedIn"])
        self.assertEqual(filters["skills"], ["Python"])
