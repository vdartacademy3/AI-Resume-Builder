import shutil
import tempfile

from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from accounts.roles import get_profile
from parsing.testing import ACCOUNTANT, PYTHON_DEVELOPER, docx_bytes, pdf_bytes

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

JOB_DESCRIPTION = (
    "Job Title: Python Developer\nLocation: Chennai\nWe are hiring a backend engineer with 5+ "
    "years of experience in Python, Django, PostgreSQL and AWS to build REST APIs."
)


class RecruitingTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        self.media = tempfile.mkdtemp(prefix="recruiting-tests-")
        # Isolate tests from the developer's .env (LLM, email and job-search settings).
        self.media_override = override_settings(
            MEDIA_ROOT=self.media,
            LLM_PROVIDER="",
            LLM_MODEL="",
            EMAIL_DELIVERY="",
            JOB_SEARCH_COUNTRY="India",
            ADZUNA_APP_ID="",
            ADZUNA_APP_KEY="",
            RECRUITER_EMAIL_DOMAINS=set(),
        )
        self.media_override.enable()
        self.recruiter = User.objects.create_user("recruiter", "r@example.com", "pw")
        profile = get_profile(self.recruiter)
        profile.role = "recruiter"
        profile.save()
        self.candidate = User.objects.create_user("candidate", "candidate@example.com", "pw")

    def tearDown(self):
        self.media_override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def python_docx(self, name="python.docx"):
        return SimpleUploadedFile(name, docx_bytes(PYTHON_DEVELOPER), content_type=DOCX_TYPE)

    def accountant_pdf(self, name="accountant.pdf"):
        return SimpleUploadedFile(name, pdf_bytes(ACCOUNTANT), content_type="application/pdf")

    def upload(self, *files, source="LinkedIn"):
        self.client.force_authenticate(self.recruiter)
        return self.client.post(
            "/api/recruiting/resumes/upload/",
            {"files": list(files), "source": source},
            format="multipart",
        )
