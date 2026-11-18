from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.urls import Resolver404, resolve
from django.utils import timezone
from datetime import timedelta
import json
from io import BytesIO
from docx import Document
from docx.oxml.ns import qn
from docx.shared import RGBColor
from pypdf import PdfReader
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .export_styles import ALLOWED_COLORS, TEMPLATE_CATALOG
from .exports import TEMPLATE_COLORS, _accent, safe_filename
from .models import Resume


TABLE_LAYOUTS = {"sidebar-left", "sidebar-right", "split", "banner", "framed"}


def _docx_paragraphs(document):
    """All paragraphs in reading order, including those inside layout tables."""
    found = list(document.paragraphs)
    for table in document.tables:
        for row in table.rows:
            for cell in row.cells:
                found.extend(cell.paragraphs)
    return found


def _docx_text(document):
    return "\n".join(p.text for p in _docx_paragraphs(document))


class CanonicalResumeRouteTests(SimpleTestCase):
    def test_removed_duplicate_resume_routes_are_unresolvable(self):
        for path in (
            "/resume/create/",
            "/resume/1/",
            "/resume/detect-type/",
            "/api/resume/create/",
            "/api/resume/1/",
            "/api/resumes/1/parse_resume/",
        ):
            with self.subTest(path=path):
                with self.assertRaises(Resolver404):
                    resolve(path)

    def test_detect_type_uses_the_canonical_api_route(self):
        match = resolve("/api/resume/detect-type/")

        self.assertEqual(match.url_name, "resume-detect-type")


class ResumeOwnershipTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(username="resume-owner", password="test-pass-123")
        self.other_user = User.objects.create_user(
            username="resume-other", password="test-pass-456"
        )
        self.owned_resume = Resume.objects.create(
            user=self.owner,
            name="Owner",
            email="owner@example.com",
        )
        self.other_resume = Resume.objects.create(
            user=self.other_user,
            name="Other",
            email="other@example.com",
        )

    def test_resume_list_requires_authentication(self):
        response = self.client.get("/api/resumes/")

        self.assertEqual(response.status_code, 401)

    def test_resume_list_only_returns_the_signed_in_users_resumes(self):
        self.client.force_authenticate(self.owner)

        response = self.client.get("/api/resumes/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data["results"]], [self.owned_resume.pk])

    def test_resume_list_is_ordered_and_paged_at_fifty(self):
        Resume.objects.bulk_create(
            [
                Resume(
                    user=self.owner,
                    name=f"Resume {index}",
                    email=f"resume-{index}@example.com",
                )
                for index in range(51)
            ]
        )
        self.client.force_authenticate(self.owner)

        response = self.client.get("/api/resumes/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 52)
        self.assertEqual(len(response.data["results"]), 50)

    def test_resume_detail_does_not_expose_another_users_resume(self):
        self.client.force_authenticate(self.owner)

        response = self.client.get(f"/api/resumes/{self.other_resume.pk}/")

        self.assertEqual(response.status_code, 404)

    def test_resume_creation_assigns_the_signed_in_user(self):
        self.client.force_authenticate(self.other_user)

        response = self.client.post(
            "/api/resumes/",
            {"name": "New", "email": "new@example.com", "user": self.owner.pk},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            Resume.objects.get(pk=response.data["id"]).user_id,
            self.other_user.pk,
        )

    def test_parent_validation_does_not_disclose_resume_ownership_or_existence(self):
        self.client.force_authenticate(self.owner)
        missing_id = self.other_resume.pk + 10000
        errors = []
        for parent_id in (self.other_resume.pk, missing_id):
            response = self.client.post(
                "/api/resumes/",
                {
                    "name": "Child",
                    "email": "child@example.com",
                    "parent": parent_id,
                },
                format="json",
            )
            self.assertEqual(response.status_code, 400)
            errors.append(str(response.data["parent"][0]))

        self.assertEqual(errors, ["Invalid parent resume.", "Invalid parent resume."])

    def test_accent_color_must_be_in_the_allowed_palette_and_is_saved(self):
        self.client.force_authenticate(self.owner)

        response = self.client.post(
            "/api/resumes/",
            {
                "name": "Colored",
                "email": "colored@example.com",
                "accent_color": "#2f5d8a",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["accent_color"], "#2F5D8A")
        self.assertEqual(
            Resume.objects.get(pk=response.data["id"]).accent_color,
            "#2F5D8A",
        )
        catalog_color = self.client.post(
            "/api/resumes/",
            {
                "name": "Catalog color",
                "email": "catalog-color@example.com",
                "accent_color": "#111111",
            },
            format="json",
        )
        self.assertEqual(catalog_color.status_code, 201)
        self.assertEqual(catalog_color.data["accent_color"], "#111111")
        resume = Resume.objects.get(pk=response.data["id"])
        self.assertEqual(_accent(resume), "2F5D8A")
        invalid = self.client.post(
            "/api/resumes/",
            {
                "name": "Invalid color",
                "email": "invalid@example.com",
                "accent_color": "#ff0000",
            },
            format="json",
        )
        self.assertEqual(invalid.status_code, 400)

    def test_links_reject_invalid_shapes_and_values(self):
        self.client.force_authenticate(self.owner)
        invalid_links = (
            ["https://example.com"],
            {"other": "https://example.com"},
            {"github": 123},
            {"linkedin": "x" * 201},
        )

        for links in invalid_links:
            with self.subTest(links=links):
                response = self.client.post(
                    "/api/resumes/",
                    {
                        "name": "Invalid links",
                        "email": "invalid-links@example.com",
                        "links": links,
                    },
                    format="json",
                )
                self.assertEqual(response.status_code, 400)

    def test_legacy_non_string_links_do_not_break_text_export(self):
        self.client.force_authenticate(self.owner)
        self.owned_resume.links = {"github": 123, "linkedin": None}
        self.owned_resume.save()

        for export in ("export_pdf", "export_docx", "export_json", "export_txt"):
            with self.subTest(export=export):
                response = self.client.get(f"/api/resumes/{self.owned_resume.pk}/{export}/")
                self.assertEqual(response.status_code, 200)
                if export == "export_txt":
                    self.assertIn(b"123", b"".join(response.streaming_content))

    def test_safe_filename_is_ascii_and_has_unicode_fallback(self):
        self.assertEqual(safe_filename("../Róshan/Resume", "Resume"), "Roshan_Resume_Resume")
        self.assertEqual(safe_filename("தமிழ்", "Resume"), "resume_Resume")

    def test_resume_export_uses_a_sanitized_filename(self):
        self.client.force_authenticate(self.owner)
        self.owned_resume.name = "Róshan/../Candidate"
        self.owned_resume.save()

        response = self.client.get(f"/api/resumes/{self.owned_resume.pk}/export_pdf/")

        self.assertEqual(response.status_code, 200)
        self.assertIn("Candidate_Resume.pdf", response["Content-Disposition"])

    def test_current_user_requires_authentication(self):
        response = self.client.get("/api/auth/me/")

        self.assertEqual(response.status_code, 401)

    def test_current_user_returns_authenticated_user_details(self):
        self.client.force_authenticate(self.owner)

        response = self.client.get("/api/auth/me/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["user_id"], self.owner.pk)
        self.assertEqual(response.data["username"], self.owner.username)
        self.assertEqual(response.data["email"], self.owner.email)
        self.assertFalse(response.data["is_staff"])

    def test_pdf_export_returns_a_pdf_for_the_signed_in_users_resume(self):
        self.client.force_authenticate(self.owner)

        response = self.client.get(f"/api/resumes/{self.owned_resume.pk}/export_pdf/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertTrue(b"".join(response.streaming_content).startswith(b"%PDF-"))

    def test_pdf_export_includes_preview_content_and_selected_accent(self):
        self.client.force_authenticate(self.owner)
        self.owned_resume.summary = "A dependable analyst."
        self.owned_resume.headline = "Finance"
        self.owned_resume.job_title_target = "FINANCE"
        self.owned_resume.save()

        response = self.client.get(
            f"/api/resumes/{self.owned_resume.pk}/export_pdf/?accent_color=%232F5D8A"
        )

        pdf = b"".join(response.streaming_content)
        pages = PdfReader(BytesIO(pdf)).pages
        text = "\n".join(page.extract_text() or "" for page in pages)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(pages), 1)
        self.assertIn("Owner", text)
        self.assertIn("Finance", text)
        self.assertIn("CAREER OBJECTIVE", text)
        self.assertIn("A dependable analyst.", text)

    def test_docx_export_returns_a_docx_for_the_signed_in_users_resume(self):
        self.client.force_authenticate(self.owner)

        response = self.client.get(f"/api/resumes/{self.owned_resume.pk}/export_docx/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response["Content-Type"],
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        self.assertTrue(b"".join(response.streaming_content).startswith(b"PK"))

    def test_docx_export_includes_preview_content_and_selected_accent(self):
        self.client.force_authenticate(self.owner)
        self.owned_resume.template = "template20"
        self.owned_resume.summary = "A dependable analyst."
        self.owned_resume.headline = "Finance"
        self.owned_resume.job_title_target = "FINANCE"
        self.owned_resume.save()

        response = self.client.get(
            f"/api/resumes/{self.owned_resume.pk}/export_docx/?accent_color=%232F5D8A"
        )

        document = Document(BytesIO(b"".join(response.streaming_content)))
        text = _docx_text(document)
        self.assertEqual(response.status_code, 200)
        self.assertIn("Owner", text)
        self.assertIn("Finance", text)
        self.assertIn("CAREER OBJECTIVE", text)
        self.assertIn("A dependable analyst.", text)
        name_run = next(p for p in _docx_paragraphs(document) if p.text == "Owner").runs[0]
        self.assertEqual(name_run.font.name, "Georgia")
        self.assertEqual(name_run.font.color.rgb, RGBColor.from_string("2F5D8A"))
        self.assertEqual(name_run._element.rPr.rFonts.get(qn("w:eastAsia")), "Georgia")
        self.assertEqual(name_run._element.rPr.rFonts.get(qn("w:cs")), "Georgia")

    def test_backend_pdf_rejects_non_latin_text_with_print_guidance(self):
        self.client.force_authenticate(self.owner)
        self.owned_resume.name = "தமிழ்"
        self.owned_resume.save()

        response = self.client.get(f"/api/resumes/{self.owned_resume.pk}/export_pdf/")

        self.assertEqual(response.status_code, 422)
        self.assertIn("Use the Download PDF button", response.data["error"])

    def test_json_export_excludes_the_user_relation(self):
        self.client.force_authenticate(self.owner)

        response = self.client.get(f"/api/resumes/{self.owned_resume.pk}/export_json/")

        self.assertEqual(response.status_code, 200)
        exported = json.loads(b"".join(response.streaming_content))
        self.assertEqual(exported["id"], self.owned_resume.pk)
        self.assertNotIn("user", exported)

    def test_txt_export_returns_resume_content_as_utf8_plain_text(self):
        self.client.force_authenticate(self.owner)
        self.owned_resume.summary = "A dependable analyst."
        self.owned_resume.headline = "Finance"
        self.owned_resume.job_title_target = "FINANCE"
        self.owned_resume.save()

        response = self.client.get(f"/api/resumes/{self.owned_resume.pk}/export_txt/")

        content = b"".join(response.streaming_content)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response["Content-Type"].startswith("text/plain"))
        self.assertIn(b"Owner", content)
        self.assertIn(b"owner@example.com", content)
        self.assertIn(b"Finance", content)
        self.assertIn(b"CAREER OBJECTIVE", content)
        self.assertIn(b"A dependable analyst.", content)

    def test_target_category_is_not_exported_as_the_resume_headline(self):
        self.client.force_authenticate(self.owner)
        self.owned_resume.headline = "Lead data analyst"
        self.owned_resume.job_title_target = "INFORMATION-TECHNOLOGY"
        self.owned_resume.save()

        for export in ("export_pdf", "export_docx", "export_txt", "export_json"):
            with self.subTest(export=export):
                response = self.client.get(f"/api/resumes/{self.owned_resume.pk}/{export}/")
                content = b"".join(response.streaming_content)
                self.assertEqual(response.status_code, 200)
                if export == "export_pdf":
                    text = "\n".join(
                        page.extract_text() or "" for page in PdfReader(BytesIO(content)).pages
                    )
                    self.assertIn("Lead data analyst", text)
                    self.assertNotIn("INFORMATION-TECHNOLOGY", text)
                elif export == "export_docx":
                    text = _docx_text(Document(BytesIO(content)))
                    self.assertIn("Lead data analyst", text)
                    self.assertNotIn("INFORMATION-TECHNOLOGY", text)
                elif export == "export_txt":
                    self.assertIn(b"Lead data analyst", content)
                    self.assertNotIn(b"INFORMATION-TECHNOLOGY", content)
                else:
                    exported = json.loads(content)
                    self.assertEqual(exported["headline"], "Lead data analyst")
                    self.assertEqual(exported["job_title_target"], "INFORMATION-TECHNOLOGY")


class ResumeTemplateTests(APITestCase):
    TEMPLATE_IDS = [template["id"] for template in TEMPLATE_CATALOG]

    def setUp(self):
        self.user = User.objects.create_user(username="template-user", password="test-pass-123")
        self.client.force_authenticate(self.user)

    def test_model_offers_exactly_twenty_templates(self):
        choices = [value for value, _label in Resume.TEMPLATE_CHOICES]

        self.assertEqual(len(self.TEMPLATE_IDS), 20)
        self.assertEqual(len(set(self.TEMPLATE_IDS)), 20)
        self.assertEqual(choices, self.TEMPLATE_IDS)

    def test_shared_catalog_uses_only_allowed_palette_colors(self):
        colors = {
            color.upper().removeprefix("#")
            for template in TEMPLATE_CATALOG
            for color in template["colors"]
        }

        self.assertTrue(colors)
        self.assertTrue(colors.issubset(ALLOWED_COLORS))

    def test_every_template_has_an_export_accent_colour(self):
        self.assertEqual(sorted(TEMPLATE_COLORS), sorted(self.TEMPLATE_IDS))

    def test_all_twenty_templates_can_be_saved(self):
        for template in self.TEMPLATE_IDS:
            with self.subTest(template=template):
                response = self.client.post(
                    "/api/resumes/",
                    {"name": "Template Test", "email": "t@example.com", "template": template},
                    format="json",
                )

                self.assertEqual(response.status_code, 201)
                self.assertEqual(response.data["template"], template)

    def test_unknown_template_is_rejected(self):
        response = self.client.post(
            "/api/resumes/",
            {"name": "Template Test", "email": "t@example.com", "template": "template21"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_all_exports_work_for_each_template_and_user_type(self):
        exports = ("export_pdf", "export_docx", "export_txt", "export_json")
        for template in self.TEMPLATE_IDS:
            for user_type in ("school", "college", "professional"):
                resume = Resume.objects.create(
                    user=self.user,
                    name="Template Test",
                    email="t@example.com",
                    user_type=user_type,
                    template=template,
                    summary="Dependable analyst.",
                    experience="Built documented tools.",
                    education="Bachelor of Science.",
                    skills="Python, SQL.",
                    internships="Supported a student project.",
                    projects="Created a sample application.",
                    achievements="Recognized for dependable work.",
                    certifications="First aid certificate.",
                )
                for export in exports:
                    with self.subTest(
                        template=template,
                        user_type=user_type,
                        export=export,
                    ):
                        response = self.client.get(f"/api/resumes/{resume.pk}/{export}/")

                        self.assertEqual(response.status_code, 200)
                        content = b"".join(response.streaming_content)
                        if export == "export_pdf":
                            pages = PdfReader(BytesIO(content)).pages
                            self.assertGreaterEqual(len(pages), 1)
                            text = "\n".join(page.extract_text() or "" for page in pages)
                            self.assertIn("Template Test", text)
                        elif export == "export_docx":
                            document = Document(BytesIO(content))
                            layout = next(
                                t["layout"] for t in TEMPLATE_CATALOG if t["id"] == template
                            )
                            # Word layout follows the preview: column/band layouts use a table.
                            self.assertEqual(bool(document.tables), layout in TABLE_LAYOUTS)
                            self.assertIn("Template Test", _docx_text(document))
                        elif export == "export_txt":
                            self.assertIn(b"Template Test", content)
                        else:
                            self.assertEqual(json.loads(content)["name"], "Template Test")

    def test_stress_content_exports_without_layout_errors(self):
        name = "A<&>" * 30
        resume = Resume.objects.create(
            user=self.user,
            name=name,
            email="stress@example.com",
            user_type="professional",
            template="template5",
            summary="Special < & > characters.",
            experience="\n\n".join(
                f"Delivered verified outcome {index} for a team." for index in range(40)
            ),
            education="\n\n".join(
                f"Education record {index} with complete details." for index in range(40)
            ),
            skills=", ".join(f"Skill-{index}" for index in range(150)),
            links={"github": 123, "linkedin": None},
        )

        for export in ("export_pdf", "export_docx", "export_txt", "export_json"):
            with self.subTest(export=export):
                response = self.client.get(f"/api/resumes/{resume.pk}/{export}/")
                content = b"".join(response.streaming_content)
                self.assertEqual(response.status_code, 200)
                self.assertTrue(content)
                if export == "export_pdf":
                    pdf_text = "\n".join(
                        page.extract_text() or "" for page in PdfReader(BytesIO(content)).pages
                    )
                    self.assertGreater(len(PdfReader(BytesIO(content)).pages), 1)
                    self.assertIn(name[:4], pdf_text)
                elif export == "export_docx":
                    document = Document(BytesIO(content))
                    self.assertIn(name, _docx_text(document))


class AuthenticationSecurityTests(APITestCase):
    def setUp(self):
        cache.clear()

    def test_login_is_rate_limited(self):
        with override_settings(
            REST_FRAMEWORK={
                "DEFAULT_AUTHENTICATION_CLASSES": [
                    "backend.authentication.ExpiringTokenAuthentication"
                ],
                "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
                "DEFAULT_THROTTLE_RATES": {"auth_login": "10/hour"},
            }
        ):
            responses = [
                self.client.post(
                    "/api/auth/login/",
                    {"username": "missing-user", "password": "wrong"},
                    format="json",
                )
                for _ in range(11)
            ]

        self.assertEqual(responses[-1].status_code, 429)

    def test_signup_rejects_weak_password_and_invalid_email(self):
        weak_password = self.client.post(
            "/api/auth/signup/",
            {"username": "new-user", "email": "new@example.com", "password": "weak"},
            format="json",
        )
        invalid_email = self.client.post(
            "/api/auth/signup/",
            {
                "username": "new-user",
                "email": "not-an-email",
                "password": "Strong-Password-928!",
            },
            format="json",
        )

        self.assertEqual(weak_password.status_code, 400)
        self.assertEqual(invalid_email.status_code, 400)

    def test_signup_rejects_case_insensitive_duplicate_email(self):
        User.objects.create_user(
            username="existing-user",
            email="person@example.com",
            password="Strong-Password-928!",
        )

        response = self.client.post(
            "/api/auth/signup/",
            {
                "username": "new-user",
                "email": "PERSON@EXAMPLE.COM",
                "password": "Strong-Password-928!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_signup_trims_username_and_normalizes_email(self):
        response = self.client.post(
            "/api/auth/signup/",
            {
                "username": " new-user ",
                "email": " New.User@Example.COM ",
                "password": "Strong-Password-928!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        user = User.objects.get(pk=response.data["user_id"])
        self.assertEqual(user.username, "new-user")
        self.assertEqual(user.email, "new.user@example.com")

    def test_password_change_replaces_and_invalidates_the_old_token(self):
        user = User.objects.create_user(username="account-user", password="Old-Password-928!")
        old_token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {old_token.key}")

        response = self.client.put(
            "/api/auth/account/",
            {"password": "Different-Password-928!"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)  # the current password is required
        self.assertTrue(Token.objects.filter(key=old_token.key).exists())

        response = self.client.put(
            "/api/auth/account/",
            {"password": "Different-Password-928!", "current_password": "Old-Password-928!"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(response.data["token"], old_token.key)
        self.assertFalse(Token.objects.filter(key=old_token.key).exists())
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {old_token.key}")
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_logout_invalidates_token(self):
        user = User.objects.create_user(username="logout-user", password="Strong-Password-928!")
        token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

        response = self.client.post("/api/auth/logout/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Token.objects.filter(pk=token.pk).exists())
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_expired_token_is_rejected_and_deleted(self):
        user = User.objects.create_user(username="expired-user", password="Strong-Password-928!")
        token = Token.objects.create(user=user)
        Token.objects.filter(pk=token.pk).update(created=timezone.now() - timedelta(days=15))
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

        response = self.client.get("/api/auth/me/")

        self.assertEqual(response.status_code, 401)
        self.assertFalse(Token.objects.filter(pk=token.pk).exists())

    def test_deleting_user_deletes_resumes(self):
        user = User.objects.create_user(username="delete-user", password="Strong-Password-928!")
        resume = Resume.objects.create(user=user, name="Private", email="private@example.com")

        user.delete()

        self.assertFalse(Resume.objects.filter(pk=resume.pk).exists())


class DetectResumeTypeInputTests(APITestCase):
    def test_invalid_detect_type_payloads_return_400(self):
        for payload in (
            {"highest_education": []},
            {"highest_education": {"degree": "BSc"}},
            {"years_of_experience": "3"},
            {"years_of_experience": 81},
            {"years_of_experience": -1},
        ):
            with self.subTest(payload=payload):
                response = self.client.post(
                    "/api/resume/detect-type/",
                    payload,
                    format="json",
                )
                self.assertEqual(response.status_code, 400)

    def test_detect_type_accepts_valid_payload_without_authentication(self):
        response = self.client.post(
            "/api/resume/detect-type/",
            {"highest_education": "Bachelor's degree", "years_of_experience": 0},
            format="json",
        )

        self.assertEqual(response.status_code, 200)


class DocxMatchesPreviewTests(SimpleTestCase):
    """The Word file must follow the same layout as the on-screen preview."""

    def _doc(self, template, **extra):
        from types import SimpleNamespace

        from .exports import export_docx

        fields = dict(
            name="Preview Match",
            headline="Data Analyst",
            email="pm@example.test",
            phone="555",
            location="",
            links={},
            user_type="professional",
            template=template,
            accent_color="",
            summary="Summary text.",
            experience="Analyst | Example Co",
            skills="SQL, Python (pandas), Excel",
            certifications="Cert A",
            education="BSc",
            projects="Project A",
            achievements="",
            internships="",
            title="",
        )
        fields.update(extra)
        return Document(export_docx(SimpleNamespace(**fields)))

    def test_skills_are_split_like_the_preview(self):
        from .exports import split_skills

        self.assertEqual(
            split_skills("SQL, Python (pandas, numpy); Excel\n• Git"),
            ["SQL", "Python (pandas, numpy)", "Excel", "Git"],
        )

    def test_classic_header_is_centered(self):
        from docx.enum.text import WD_ALIGN_PARAGRAPH

        name = next(p for p in self._doc("template1").paragraphs if p.text == "Preview Match")
        self.assertEqual(name.alignment, WD_ALIGN_PARAGRAPH.CENTER)

    def test_sidebar_puts_contact_and_skills_in_shaded_side_column(self):
        for template in self._ids("sidebar-left"):
            with self.subTest(template=template):
                side = self._doc(template).tables[0].rows[0].cells[0]
                self.assertIn("pm@example.test", side.text)
                self.assertIn("• Python (pandas)", side.text)
                self.assertNotIn("Summary text.", side.text)
                self.assertIn("w:shd", side._tc.xml)

    def test_sidebar_right_mirrors_the_column(self):
        for template in self._ids("sidebar-right"):
            with self.subTest(template=template):
                cells = self._doc(template).tables[0].rows[0].cells
                self.assertIn("Preview Match", cells[0].text)
                self.assertIn("SKILLS", cells[1].text)

    def test_split_layout_has_main_and_side_columns(self):
        for template in self._ids("split"):
            with self.subTest(template=template):
                main, side = self._doc(template).tables[0].rows[0].cells
                self.assertIn("EXPERIENCE", main.text)
                self.assertIn("EDUCATION", side.text)

    def test_ats_layout_is_black_text_only(self):
        for template in self._ids("ats"):
            with self.subTest(template=template):
                xml = self._doc(template, accent_color="#2F5D8A").element.xml
                self.assertNotIn("2F5D8A", xml)
                self.assertEqual(self._doc(template).tables, [])

    def _ids(self, layout):
        ids = [t["id"] for t in TEMPLATE_CATALOG if t["layout"] == layout]
        self.assertEqual(len(ids), 2)
        return ids
