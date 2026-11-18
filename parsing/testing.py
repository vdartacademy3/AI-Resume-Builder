"""Synthetic resume fixtures for automated tests.

The repository does not ship real people's resumes; tests build realistic documents here.
"""

from __future__ import annotations

from io import BytesIO

from docx import Document
from docx.opc.constants import RELATIONSHIP_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

PYTHON_DEVELOPER = [
    "Asha Raman",
    "Senior Python Developer",
    "asha.raman@example.com | +91 98765 43210 | Chennai, Tamil Nadu",
    "Summary",
    "Backend engineer with 6+ years of experience building Django and REST APIs on AWS.",
    "Experience",
    "Senior Python Developer, Acme Corp",
    "Jan 2021 - Present",
    "Built Django REST APIs with PostgreSQL, Docker and Kubernetes.",
    "Project: Billing platform rewrite",
    "Software Engineer, Beta Labs",
    "Jun 2018 - Dec 2020",
    "Developed data pipelines in Python and Pandas.",
    "Education",
    "B.Tech in Computer Science, Anna University, 2014 - 2018",
    "Skills",
    "Python, Django, REST APIs, PostgreSQL, AWS, Docker, Git, SQL",
    "Projects",
    "Resume Parser Service",
    "Built a resume parsing API with spaCy and scikit-learn.",
    "Certifications",
    "AWS Certified Developer - Associate",
]

ACCOUNTANT = [
    "Ravi Kumar",
    "Accountant",
    "ravi.kumar@example.com | 98400 12345 | Mumbai",
    "Profile",
    "Chartered accountant with 3 years of experience in auditing and taxation.",
    "Work Experience",
    "Accountant, Gamma Finance",
    "Mar 2021 - Present",
    "Prepared GST returns and monthly financial statements in Tally and Excel.",
    "Education",
    "B.Com, University of Mumbai",
    "Skills",
    "Accounting, Taxation, GST, Tally, Excel",
]


def docx_bytes(lines, link=None, header_line=None, textbox_line=None) -> bytes:
    document = Document()
    if header_line:
        document.sections[0].header.paragraphs[0].text = header_line
    for line in lines:
        document.add_paragraph(line)
    if link:
        paragraph = document.add_paragraph()
        r_id = paragraph.part.relate_to(link, RELATIONSHIP_TYPE.HYPERLINK, is_external=True)
        hyperlink = OxmlElement("w:hyperlink")
        hyperlink.set(qn("r:id"), r_id)
        run = OxmlElement("w:r")
        text = OxmlElement("w:t")
        text.text = "Profile link"
        run.append(text)
        hyperlink.append(run)
        paragraph._p.append(hyperlink)
    if textbox_line:
        # A content control (<w:sdt>) wrapping a paragraph, as used by designed templates.
        sdt = OxmlElement("w:sdt")
        content = OxmlElement("w:sdtContent")
        paragraph = OxmlElement("w:p")
        run = OxmlElement("w:r")
        text = OxmlElement("w:t")
        text.text = textbox_line
        run.append(text)
        paragraph.append(run)
        content.append(paragraph)
        sdt.append(content)
        document.element.body.insert(0, sdt)
    buffer = BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def pdf_bytes(lines, link=None, blank=False) -> bytes:
    buffer = BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    if not blank:
        y = 800
        for line in lines:
            pdf.drawString(50, y, line)
            y -= 16
            if y < 60:
                pdf.showPage()
                y = 800
        if link:
            pdf.drawString(50, y, "LinkedIn profile")
            pdf.linkURL(link, (50, y - 2, 200, y + 10), relative=0)
    else:
        pdf.rect(50, 50, 200, 200, fill=1)
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
