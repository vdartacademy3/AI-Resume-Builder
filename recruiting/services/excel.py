"""Excel exports for screening results and the talent pool."""

from __future__ import annotations

import io

import xlsxwriter

RESULT_COLUMNS = [
    ("Rank", 7),
    ("Score (%)", 10),
    ("Shortlisted", 11),
    ("Name", 24),
    ("Email", 30),
    ("Phone", 18),
    ("Location", 18),
    ("Qualification", 14),
    ("Experience (years)", 12),
    ("Skills", 50),
    ("Matched skills", 40),
    ("Missing skills", 40),
    ("Projects", 40),
    ("LinkedIn", 34),
    ("GitHub", 30),
    ("Visa status", 16),
    ("Status", 14),
    ("Job title", 26),
    ("Job location", 16),
    ("Job type", 12),
    ("Source", 14),
    ("Client manager", 16),
    ("Client lead", 16),
]

POOL_COLUMNS = [
    ("Name", 24),
    ("Email", 30),
    ("Phone", 18),
    ("Location", 18),
    ("Qualification", 14),
    ("Experience (years)", 12),
    ("Skills", 50),
    ("Predicted category", 20),
    ("LinkedIn", 34),
    ("GitHub", 30),
    ("Visa status", 16),
    ("Status", 14),
    ("Source", 14),
    ("File", 30),
    ("Added", 20),
]


def _workbook(sheet_name, columns, rows) -> bytes:
    output = io.BytesIO()
    # strings_to_formulas=False prevents formula injection from resume content.
    workbook = xlsxwriter.Workbook(
        output,
        {"in_memory": True, "strings_to_formulas": False, "strings_to_urls": False},
    )
    sheet = workbook.add_worksheet(sheet_name)
    header = workbook.add_format({"bold": True, "bg_color": "#1F3A8A", "font_color": "#FFFFFF"})
    wrap = workbook.add_format({"text_wrap": False, "valign": "top"})
    for col, (title, width) in enumerate(columns):
        sheet.write(0, col, title, header)
        sheet.set_column(col, col, width, wrap)
    for row_index, row in enumerate(rows, start=1):
        for col, value in enumerate(row):
            sheet.write(row_index, col, value)
    sheet.freeze_panes(1, 0)
    if rows:
        sheet.autofilter(0, 0, len(rows), len(columns) - 1)
    workbook.close()
    return output.getvalue()


def _join(values):
    return ", ".join(values or [])


def screening_workbook(run, results) -> bytes:
    rows = []
    for result in results:
        resume = result.resume
        rows.append(
            [
                result.rank,
                result.score,
                "Yes" if result.shortlisted else "No",
                resume.name,
                resume.email,
                resume.phone,
                resume.location,
                resume.qualification,
                resume.experience_years,
                _join(resume.skills),
                _join(result.matched_skills),
                _join(result.missing_skills),
                _join(resume.project_titles),
                resume.linkedin,
                resume.github,
                resume.visa_status,
                resume.get_status_display(),
                run.job_title,
                run.job_location,
                run.job_type,
                run.source,
                run.client_manager,
                run.client_lead,
            ]
        )
    return _workbook("Screening", RESULT_COLUMNS, rows)


def pool_workbook(resumes) -> bytes:
    rows = [
        [
            r.name,
            r.email,
            r.phone,
            r.location,
            r.qualification,
            r.experience_years,
            _join(r.skills),
            r.predicted_category,
            r.linkedin,
            r.github,
            r.visa_status,
            r.get_status_display(),
            r.source,
            r.original_filename,
            r.created_at.strftime("%Y-%m-%d %H:%M"),
        ]
        for r in resumes
    ]
    return _workbook("Candidates", POOL_COLUMNS, rows)
