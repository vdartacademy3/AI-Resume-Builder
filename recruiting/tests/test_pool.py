import io
import os
import zipfile
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings

from parsing.testing import ACCOUNTANT, PYTHON_DEVELOPER, docx_bytes, pdf_bytes
from resumes.models import Resume

from ..models import CandidateResume
from ..services.drive import DriveImportError, parse_drive_url
from .base import RecruitingTestCase


class PermissionTests(RecruitingTestCase):
    def test_anonymous_and_candidates_cannot_use_recruiter_endpoints(self):
        self.assertEqual(self.client.get("/api/recruiting/resumes/").status_code, 401)
        self.client.force_authenticate(self.candidate)
        for url in (
            "/api/recruiting/resumes/",
            "/api/recruiting/screenings/",
            "/api/recruiting/analytics/",
            "/api/recruiting/emails/templates/",
        ):
            response = self.client.get(url)
            self.assertEqual(response.status_code, 403, url)
            self.assertIn("Recruiter access", response.data["detail"])

    def test_staff_have_recruiter_access(self):
        self.candidate.is_staff = True
        self.candidate.save()
        self.client.force_authenticate(self.candidate)
        self.assertEqual(self.client.get("/api/recruiting/resumes/").status_code, 200)


class UploadTests(RecruitingTestCase):
    def test_upload_parses_and_stores_files(self):
        response = self.upload(self.python_docx(), self.accountant_pdf())
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["counts"]["created"], 2)
        asha = CandidateResume.objects.get(email="asha.raman@example.com")
        self.assertEqual(asha.name, "Asha Raman")
        self.assertEqual(asha.source, "LinkedIn")
        self.assertEqual(asha.uploaded_by, self.recruiter)
        self.assertIn("Django", asha.skills)
        self.assertTrue(os.path.exists(asha.file.path))

    def test_duplicates_updates_and_invalid_files(self):
        # Build the file once: a .docx stores its creation time, so two builds can differ.
        original = docx_bytes(PYTHON_DEVELOPER)
        self.upload(SimpleUploadedFile("python.docx", original))
        duplicate = self.upload(SimpleUploadedFile("copy.docx", original))
        self.assertEqual(duplicate.data["counts"]["duplicate"], 1)

        edited = docx_bytes(PYTHON_DEVELOPER + ["Kubernetes administrator"])
        updated = self.upload(SimpleUploadedFile("asha-v2.docx", edited))
        self.assertEqual(updated.data["counts"]["updated"], 1)
        self.assertEqual(CandidateResume.objects.count(), 1)
        self.assertEqual(len(os.listdir(os.path.join(self.media, "candidate_resumes"))), 1)

        bad = self.upload(
            SimpleUploadedFile("notes.exe", b"MZ"),
            SimpleUploadedFile("empty.pdf", b""),
            SimpleUploadedFile("scan.pdf", pdf_bytes([], blank=True)),
            SimpleUploadedFile("fake.pdf", b"not really a pdf"),
        )
        self.assertEqual(bad.status_code, 400)
        errors = [item["error"] for item in bad.data["items"]]
        self.assertIn("Unsupported file type", errors[0])
        self.assertIn("empty", errors[1])
        self.assertIn("scanned image", errors[2])
        self.assertIn("valid PDF", errors[3])

    @override_settings(RESUME_MAX_UPLOAD_MB=0)
    def test_oversized_files_are_rejected(self):
        response = self.upload(self.python_docx())
        self.assertEqual(response.status_code, 400)
        self.assertIn("MB or smaller", response.data["items"][0]["error"])

    def test_zip_and_csv_bulk_upload(self):
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w") as bundle:
            bundle.writestr("a/python.docx", docx_bytes(PYTHON_DEVELOPER))
            bundle.writestr("b/accountant.pdf", pdf_bytes(ACCOUNTANT))
            bundle.writestr("readme.md", "not a resume")
        csv_content = (
            'ID,Resume_str,Category\n1,"'
            + " ".join(ACCOUNTANT).replace("Ravi", "Meera").replace("ravi.kumar", "meera")
            + '",FINANCE\n2,,EMPTY\n'
        )
        response = self.upload(
            SimpleUploadedFile("batch.zip", archive.getvalue()),
            SimpleUploadedFile("dataset.csv", csv_content.encode()),
        )
        self.assertEqual(response.status_code, 201)
        counts = response.data["counts"]
        self.assertEqual(counts["created"], 3)
        self.assertEqual(counts["error"], 2)  # readme.md + empty CSV row
        self.assertTrue(CandidateResume.objects.filter(email="meera@example.com", file="").exists())

    def test_upload_requires_files_and_limits_count(self):
        self.client.force_authenticate(self.recruiter)
        self.assertEqual(
            self.client.post("/api/recruiting/resumes/upload/", {}, format="multipart").status_code,
            400,
        )
        with override_settings(RESUME_MAX_FILES_PER_UPLOAD=1):
            response = self.upload(self.python_docx(), self.accountant_pdf())
        self.assertEqual(response.status_code, 400)


class PoolManagementTests(RecruitingTestCase):
    def setUp(self):
        super().setUp()
        self.upload(self.python_docx(), self.accountant_pdf())
        self.asha = CandidateResume.objects.get(email="asha.raman@example.com")
        self.ravi = CandidateResume.objects.get(email="ravi.kumar@example.com")

    def test_list_filters_and_detail(self):
        listing = self.client.get("/api/recruiting/resumes/", {"skill": "Django"})
        self.assertEqual([r["id"] for r in listing.data["results"]], [self.asha.pk])
        self.assertNotIn("text", listing.data["results"][0])
        search = self.client.get("/api/recruiting/resumes/", {"search": "ravi"})
        self.assertEqual(search.data["count"], 1)
        detail = self.client.get(f"/api/recruiting/resumes/{self.asha.pk}/")
        self.assertIn("Built Django REST APIs", detail.data["experience"])
        self.assertEqual(self.client.get("/api/recruiting/resumes/999/").status_code, 404)

    def test_status_update_file_view_export_and_delete(self):
        patched = self.client.patch(
            f"/api/recruiting/resumes/{self.ravi.pk}/", {"status": "rejected"}, format="json"
        )
        self.assertEqual(patched.data["status_label"], "Not selected")
        self.assertEqual(
            self.client.patch(
                f"/api/recruiting/resumes/{self.ravi.pk}/", {"status": "hired"}, format="json"
            ).status_code,
            400,
        )

        original = self.client.get(f"/api/recruiting/resumes/{self.ravi.pk}/file/")
        self.assertEqual(original.status_code, 200)
        self.assertTrue(b"".join(original.streaming_content).startswith(b"%PDF"))
        original.close()

        export = self.client.get("/api/recruiting/resumes/export/", {"ids": f"{self.asha.pk}"})
        self.assertEqual(export.status_code, 200)
        self.assertIn("spreadsheetml", export["Content-Type"])
        with zipfile.ZipFile(io.BytesIO(export.content)) as workbook:
            self.assertIn(b"Asha Raman", workbook.read("xl/sharedStrings.xml"))

        path = self.ravi.file.path
        self.assertEqual(
            self.client.delete(f"/api/recruiting/resumes/{self.ravi.pk}/").status_code, 204
        )
        self.assertFalse(os.path.exists(path))

    def test_import_into_builder_creates_an_editable_resume(self):
        response = self.client.post(
            f"/api/recruiting/resumes/{self.asha.pk}/to-builder/", {}, format="json"
        )
        self.assertEqual(response.status_code, 201)
        resume = Resume.objects.get(pk=response.data["resume_id"])
        self.assertEqual(resume.user, self.recruiter)
        self.assertEqual(resume.name, "Asha Raman")
        self.assertEqual(resume.user_type, "professional")
        self.assertIn("Django", resume.skills)

    def test_import_into_builder_requires_an_email(self):
        self.asha.email = ""
        self.asha.save()
        response = self.client.post(
            f"/api/recruiting/resumes/{self.asha.pk}/to-builder/", {}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.data["error"])


class DriveImportTests(RecruitingTestCase):
    def test_url_validation(self):
        self.assertEqual(
            parse_drive_url("https://drive.google.com/drive/folders/1AbCdEfGhIjK"),
            ("folder", "1AbCdEfGhIjK"),
        )
        self.assertEqual(
            parse_drive_url("https://drive.google.com/file/d/1AbCdEfGhIjK/view"),
            ("file", "1AbCdEfGhIjK"),
        )
        self.assertEqual(
            parse_drive_url("https://drive.google.com/open?id=1AbCdEfGhIjK"),
            ("file", "1AbCdEfGhIjK"),
        )
        for bad in (
            "https://evil.example/file/d/1AbCdEfGhIjK",
            "ftp://drive.google.com/x",
            "https://drive.google.com/",
        ):
            with self.assertRaises(DriveImportError):
                parse_drive_url(bad)

    def test_folder_import_uses_the_shared_ingestion(self):
        def fake_download_folder(id, output, **kwargs):
            with open(os.path.join(output, "python.docx"), "wb") as handle:
                handle.write(docx_bytes(PYTHON_DEVELOPER))
            with open(os.path.join(output, "photo.png"), "wb") as handle:
                handle.write(b"\x89PNG")
            return []

        self.client.force_authenticate(self.recruiter)
        with patch("gdown.download_folder", side_effect=fake_download_folder):
            response = self.client.post(
                "/api/recruiting/resumes/import-drive/",
                {"url": "https://drive.google.com/drive/folders/1AbCdEfGhIjK"},
                format="json",
            )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["counts"]["created"], 1)
        self.assertEqual(response.data["counts"]["error"], 1)
        self.assertEqual(CandidateResume.objects.get().source, "Google Drive")

    def test_download_failures_are_reported(self):
        self.client.force_authenticate(self.recruiter)
        with patch("gdown.download", side_effect=RuntimeError("private file")):
            response = self.client.post(
                "/api/recruiting/resumes/import-drive/",
                {"url": "https://drive.google.com/file/d/1AbCdEfGhIjK/view"},
                format="json",
            )
        self.assertEqual(response.status_code, 400)
        self.assertIn("Anyone with the link", response.data["error"])


class ImportCommandTests(RecruitingTestCase):
    def test_imports_a_folder(self):
        folder = os.path.join(self.media, "incoming")
        os.makedirs(folder)
        with open(os.path.join(folder, "python.docx"), "wb") as handle:
            handle.write(docx_bytes(PYTHON_DEVELOPER))
        with open(os.path.join(folder, "accountant.pdf"), "wb") as handle:
            handle.write(pdf_bytes(ACCOUNTANT))
        out = io.StringIO()
        call_command("import_resumes", folder, "--source", "Campus drive", stdout=out)
        self.assertIn("Created 2", out.getvalue())
        self.assertEqual(
            set(CandidateResume.objects.values_list("source", flat=True)), {"Campus drive"}
        )
