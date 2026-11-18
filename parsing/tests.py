from datetime import date

from django.test import SimpleTestCase

from . import fields
from .scoring import build_job_profile, score_resume, text_similarity
from .sections import split_sections
from .service import parse_document, parse_text, to_builder_fields
from .skills import find_skills, normalize_skill_list
from .testing import ACCOUNTANT, PYTHON_DEVELOPER, docx_bytes, pdf_bytes
from .text import DocumentError, extract_document


class TextExtractionTests(SimpleTestCase):
    def test_docx_reads_header_content_controls_and_hyperlinks(self):
        content = docx_bytes(
            PYTHON_DEVELOPER,
            link="https://www.linkedin.com/in/asha-raman",
            header_line="Header contact line",
            textbox_line="Content control text",
        )
        document = extract_document("resume.docx", content)
        self.assertIn("Header contact line", document.text)
        self.assertIn("Content control text", document.text)
        self.assertIn("Built Django REST APIs", document.text)
        self.assertIn("https://www.linkedin.com/in/asha-raman", document.links)

    def test_pdf_text_and_link_annotations(self):
        content = pdf_bytes(PYTHON_DEVELOPER, link="https://github.com/asharaman")
        document = extract_document("resume.pdf", content)
        self.assertIn("Asha Raman", document.text)
        self.assertEqual(document.kind, "pdf")
        self.assertIn("https://github.com/asharaman", document.links)

    def test_blank_scanned_pdf_is_rejected_with_a_clear_message(self):
        with self.assertRaisesRegex(DocumentError, "scanned image"):
            extract_document("scan.pdf", pdf_bytes([], blank=True))

    def test_scanned_pdf_is_read_with_ocr(self):
        try:
            import pymupdf
            import rapidocr  # noqa: F401
            from PIL import Image, ImageDraw, ImageFont
        except ImportError:
            self.skipTest("OCR libraries are not installed")
        from io import BytesIO

        image = Image.new("RGB", (1240, 700), "white")
        draw = ImageDraw.Draw(image)
        font = ImageFont.load_default(size=44)
        for index, line in enumerate(
            ["Priya Sharma", "priya@example.com", "Skills", "SQL, JIRA, Agile, Tableau"]
        ):
            draw.text((60, 60 + index * 110), line, fill="black", font=font)
        png = BytesIO()
        image.save(png, "PNG")
        pdf = pymupdf.open()
        page = pdf.new_page(width=620, height=350)
        page.insert_image(page.rect, stream=png.getvalue())

        document = extract_document("scan.pdf", pdf.tobytes())

        self.assertTrue(document.ocr)
        self.assertIn("Priya Sharma", document.text)
        self.assertIn("priya@example.com", document.text)

    def test_rejects_wrong_signature_empty_and_unsupported_files(self):
        with self.assertRaisesRegex(DocumentError, "valid PDF"):
            extract_document("resume.pdf", b"PK\x03\x04 not a pdf")
        with self.assertRaisesRegex(DocumentError, "valid DOCX"):
            extract_document("resume.docx", b"%PDF-1.4")
        with self.assertRaisesRegex(DocumentError, "empty"):
            extract_document("resume.pdf", b"")
        with self.assertRaisesRegex(DocumentError, "Unsupported file type"):
            extract_document("resume.exe", b"MZ")
        with self.assertRaisesRegex(DocumentError, "could not be read"):
            extract_document("resume.docx", b"PK\x03\x04 corrupt archive")

    def test_txt_is_supported(self):
        document = extract_document("resume.txt", "\n".join(ACCOUNTANT).encode("utf-8"))
        self.assertIn("Ravi Kumar", document.text)


class SectionTests(SimpleTestCase):
    def test_headings_inline_content_and_entry_labels(self):
        sections = split_sections(
            "Jane Doe\nSUMMARY:\nAnalyst.\nWork Experience\nRole A\nProject: Billing app\n"
            "Technologies: Java, Spring\nSkills: Python, SQL\nEDUCATION\nB.Sc"
        )
        self.assertEqual(sections["header"], "Jane Doe")
        self.assertEqual(sections["summary"], "Analyst.")
        # "Project:" and "Technologies:" inside an entry must not start new sections.
        self.assertIn("Project: Billing app", sections["experience"])
        self.assertIn("Technologies: Java, Spring", sections["experience"])
        self.assertEqual(sections["skills"], "Python, SQL")
        self.assertEqual(sections["education"], "B.Sc")


class FieldExtractionTests(SimpleTestCase):
    def test_contact_details(self):
        parsed = parse_text("\n".join(PYTHON_DEVELOPER))
        self.assertEqual(parsed.name, "Asha Raman")
        self.assertEqual(parsed.email, "asha.raman@example.com")
        self.assertEqual(parsed.phone, "+91 98765 43210")
        self.assertEqual(parsed.location, "Chennai")
        self.assertEqual(parsed.qualification, "BTech")
        self.assertEqual(parsed.highest_education, "Bachelor's Degree")

    def test_upper_case_and_single_word_names(self):
        self.assertEqual(fields.extract_name("PANKAJ P\nSR BUSINESS SYSTEM ANALYST"), "Pankaj P")
        self.assertEqual(fields.extract_name("Harika\nSR. Java/J2ee Developer"), "Harika")
        self.assertEqual(fields.extract_name("Waterfall Model\nJVM Architecture"), "")

    def test_qualification_does_not_match_common_words(self):
        text = "Contact me if you want to be part of a team. Business Analyst (BA) role."
        self.assertEqual(fields.extract_qualification(text), ("", ""))
        self.assertEqual(fields.extract_qualification("BA in Business Administration")[0], "BA")
        self.assertEqual(fields.extract_qualification("M.Tech, IIT Madras")[0], "MTech")

    def test_location_ignores_skill_lists(self):
        self.assertEqual(fields.extract_location("Tools: MySQL, MS Visio, Excel"), "")
        self.assertEqual(fields.extract_location("John Roe\nAustin, TX 78701"), "Austin, TX")

    def test_phone_ignores_year_ranges(self):
        self.assertEqual(fields.extract_phone("Worked 2015 - 2019 2020"), "")
        self.assertEqual(fields.extract_phone("Cell: (614) 285-5486"), "(614) 285-5486")

    def test_links_prefer_hyperlinks(self):
        links = fields.extract_links(
            "Find me at github.com/octocat",
            ["https://linkedin.com/in/jane-doe", "https://jane.dev"],
        )
        self.assertEqual(links["linkedin"], "https://www.linkedin.com/in/jane-doe")
        self.assertEqual(links["github"], "https://github.com/octocat")
        self.assertEqual(links["portfolio"], "https://jane.dev")

    def test_overlapping_ranges_are_counted_once(self):
        text = "Jan 2018 - Dec 2019\nJun 2019 - Dec 2020\n2021 - 2021"
        self.assertEqual(fields.experience_months_from_ranges(text, today=date(2024, 1, 1)), 48)

    def test_stated_years_are_preferred_over_present_ranges(self):
        parsed = parse_text(
            "Jane Doe\nSummary\n8+ years of experience.\nExperience\nJan 2009 - Present"
        )
        self.assertEqual(parsed.years_of_experience, 8)

    def test_skill_boundaries(self):
        found = find_skills("Java, JavaScript, C++, C#, Node.js and REST services; rest of team")
        self.assertIn("Java", found)
        self.assertIn("JavaScript", found)
        self.assertIn("C++", found)
        self.assertIn("C#", found)
        self.assertIn("Node.js", found)
        self.assertIn("REST APIs", found)
        self.assertEqual(
            normalize_skill_list(["reactjs", "Underwater welding"]), ["React", "Underwater welding"]
        )


class ServiceTests(SimpleTestCase):
    def test_parse_document_maps_onto_builder_fields(self):
        parsed = parse_document("resume.docx", docx_bytes(PYTHON_DEVELOPER))
        builder = to_builder_fields(parsed)
        self.assertEqual(builder["name"], "Asha Raman")
        self.assertEqual(builder["user_type"], "professional")
        self.assertEqual(builder["years_of_experience"], 6)
        self.assertIn("Python", builder["skills"])
        self.assertIn("Built Django REST APIs", builder["experience"])
        self.assertIn("Anna University", builder["education"])
        self.assertIn("AWS Certified Developer", builder["certifications"])
        self.assertEqual(parsed.project_titles, ["Resume Parser Service"])


class ScoringTests(SimpleTestCase):
    def setUp(self):
        self.python = parse_text("\n".join(PYTHON_DEVELOPER))
        self.accountant = parse_text("\n".join(ACCOUNTANT))
        self.job = build_job_profile(
            "Job Title: Python Developer\nLocation: Chennai\nWe need 5+ years of experience "
            "with Python, Django, PostgreSQL and AWS to build REST APIs."
        )

    def _score(self, parsed):
        return score_resume(
            text=parsed.text,
            skills=parsed.skills,
            experience_months=parsed.experience_months,
            location=parsed.location,
            projects=parsed.projects,
            job=self.job,
        )

    def test_job_profile(self):
        self.assertEqual(self.job.title, "Python Developer")
        self.assertEqual(self.job.location, "Chennai")
        self.assertEqual(self.job.required_years, 5)
        self.assertIn("Django", self.job.skills)

    def test_relevant_resume_ranks_higher_with_explanation(self):
        good, poor = self._score(self.python), self._score(self.accountant)
        self.assertGreater(good["score"], poor["score"])
        self.assertIn("Django", good["matched_skills"])
        self.assertIn("Django", poor["missing_skills"])
        self.assertEqual(good["components"]["location"]["score"], 100.0)
        self.assertAlmostEqual(sum(c["weight"] for c in good["components"].values()), 1.0, places=2)

    def test_components_the_job_does_not_specify_are_skipped(self):
        job = build_job_profile("Looking for someone who enjoys teamwork and learning new things.")
        result = score_resume(
            text=self.python.text, skills=[], experience_months=0, location="", projects="", job=job
        )
        self.assertNotIn("experience", result["components"])
        self.assertNotIn("location", result["components"])

    def test_text_similarity_handles_stop_words_only(self):
        self.assertEqual(text_similarity("the and of", "a an the"), 0.0)
