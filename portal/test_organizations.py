"""Organisation workspaces: colleagues share data, other companies never see it."""

from django.core.files.uploadedfile import SimpleUploadedFile

from accounts.orgs import org_of
from recruiting.models import CandidateResume, PoolStatus

from .models import Application
from .tests import JOB, PortalTestCase, RESUME_TEXT, client_for, make_user


class OrganizationTests(PortalTestCase):
    def setUp(self):
        super().setUp()
        # rec@example.com and colleague@example.com work for the same company.
        self.colleague = make_user("colleague", "recruiter", email="colleague@example.com")
        self.col = client_for(self.colleague)
        self.other = client_for(self.other_recruiter)  # rec2@othercorp.com

    def test_recruiters_of_one_domain_share_a_workspace(self):
        self.assertEqual(org_of(self.recruiter), org_of(self.colleague))
        self.assertNotEqual(org_of(self.recruiter), org_of(self.other_recruiter))
        self.assertEqual(org_of(self.recruiter).domain, "example.com")
        self.assertIsNone(org_of(self.candidate))
        self.assertIsNone(org_of(self.admin))

    def test_jobs_and_applications_are_shared_inside_the_organization(self):
        job = self.post_job()
        self.upload_resume()
        self.cand.post(f"/api/portal/jobs/{job['id']}/apply/", {}, format="json")
        application = Application.objects.get()

        # The colleague manages the post and the application.
        mine = self.col.get("/api/portal/jobs/", {"scope": "mine"}).data
        self.assertEqual([row["id"] for row in mine["results"]], [job["id"]])
        self.assertEqual(
            self.col.patch(
                f"/api/portal/jobs/{job['id']}/", {"title": "Lead BA"}, format="json"
            ).status_code,
            200,
        )
        moved = self.col.patch(
            f"/api/portal/applications/{application.pk}/",
            {"status": "shortlisted"},
            format="json",
        )
        self.assertEqual(moved.status_code, 200)
        self.assertEqual(self.col.get("/api/portal/applications/").data["count"], 1)
        dashboard = self.col.get("/api/portal/dashboard/").data
        self.assertEqual(dashboard["stats"]["applications"], 1)
        self.assertEqual(dashboard["organization"], "Example")

        # Another company sees nothing and changes nothing.
        self.assertEqual(self.other.get("/api/portal/jobs/", {"scope": "mine"}).data["count"], 0)
        self.assertEqual(self.other.get("/api/portal/applications/").data["count"], 0)
        self.assertEqual(
            self.other.get(f"/api/portal/applications/{application.pk}/").status_code, 404
        )
        self.assertEqual(
            self.other.patch(
                f"/api/portal/jobs/{job['id']}/", {"title": "Hijacked"}, format="json"
            ).status_code,
            404,
        )
        self.assertEqual(
            self.other.post(
                "/api/portal/interviews/",
                {"application": application.pk, "scheduled_at": "2099-01-01T10:00:00Z"},
                format="json",
            ).status_code,
            404,
        )
        self.assertEqual(self.other.get("/api/portal/dashboard/").data["stats"]["applications"], 0)

    def test_talent_pool_uploads_are_private_to_the_organization(self):
        upload = SimpleUploadedFile("asha.txt", RESUME_TEXT, content_type="text/plain")
        response = self.rec.post(
            "/api/recruiting/resumes/upload/", {"files": [upload]}, format="multipart"
        )
        self.assertEqual(response.status_code, 201)
        resume = CandidateResume.objects.get(owner__isnull=True)
        self.assertEqual(resume.organization, org_of(self.recruiter))

        self.assertEqual(self.col.get("/api/recruiting/resumes/").data["count"], 1)
        self.assertEqual(self.other.get("/api/recruiting/resumes/").data["count"], 0)
        self.assertEqual(self.other.get(f"/api/recruiting/resumes/{resume.pk}/").status_code, 404)
        self.assertEqual(
            self.other.get(f"/api/recruiting/resumes/{resume.pk}/file/").status_code, 404
        )

        # The other company can upload the same file into its own pool.
        again = SimpleUploadedFile("asha.txt", RESUME_TEXT, content_type="text/plain")
        response = self.other.post(
            "/api/recruiting/resumes/upload/", {"files": [again]}, format="multipart"
        )
        self.assertEqual(response.data["counts"]["created"], 1)
        self.assertEqual(CandidateResume.objects.filter(owner__isnull=True).count(), 2)

    def test_screenings_and_pool_status_are_per_organization(self):
        self.upload_resume()  # a registered candidate's own resume: visible to every company
        own = CandidateResume.objects.get(owner=self.candidate)
        for client in (self.rec, self.other):
            self.assertEqual(client.get("/api/recruiting/resumes/").data["count"], 1)

        run = self.rec.post(
            "/api/recruiting/screenings/",
            {"job_title": "BA", "job_description": "Business analyst with SQL and JIRA."},
            format="json",
        ).data
        result_id = run["results"][0]["id"]
        self.rec.post(
            f"/api/recruiting/screenings/{run['run']['id']}/shortlist/",
            {"result_ids": [result_id], "shortlisted": True},
            format="json",
        )
        mine = self.col.get("/api/recruiting/resumes/", {"status": "shortlisted"}).data
        self.assertEqual(mine["count"], 1)
        self.assertEqual(mine["results"][0]["status"], "shortlisted")
        theirs = self.other.get("/api/recruiting/resumes/").data["results"][0]
        self.assertEqual(theirs["status"], "new")  # their own view is untouched
        self.assertEqual(
            PoolStatus.objects.get(organization=org_of(self.recruiter), resume=own).status,
            "shortlisted",
        )
        own.refresh_from_db()
        self.assertEqual(own.status, "new")  # the shared row is never changed

        # Screenings and their scores stay inside the organisation.
        self.assertEqual(len(self.col.get("/api/recruiting/screenings/").data["results"]), 1)
        self.assertEqual(len(self.other.get("/api/recruiting/screenings/").data["results"]), 0)
        self.assertEqual(
            self.other.get(f"/api/recruiting/screenings/{run['run']['id']}/").status_code, 404
        )
        detail = self.other.get(f"/api/recruiting/resumes/{own.pk}/").data
        self.assertEqual(detail["screenings"], [])
        # Candidates' own resumes cannot be deleted by a recruiter.
        self.assertEqual(self.rec.delete(f"/api/recruiting/resumes/{own.pk}/").status_code, 403)

    def test_admin_sees_every_organization(self):
        self.post_job()
        self.post_job(client_for(self.other_recruiter), title="Their role")
        self.assertEqual(self.adm.get("/api/portal/jobs/", {"scope": "all"}).data["count"], 2)

    def test_admin_cannot_promote_a_personal_email_to_recruiter(self):
        personal = make_user("personal", email="personal@gmail.com")
        response = self.adm.patch(
            f"/api/portal/admin/users/{personal.pk}/", {"role": "recruiter"}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("company email", response.data["error"])
        company = make_user("worker", email="worker@example.com")
        response = self.adm.patch(
            f"/api/portal/admin/users/{company.pk}/", {"role": "recruiter"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(org_of(company), org_of(self.recruiter))


__all__ = ["JOB"]
