from django.http import FileResponse, HttpResponse
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response

from parsing.service import ParsedResume, to_builder_fields
from resumes.exports import safe_filename
from resumes.serializers import ResumeSerializer

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class StandardPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 200


def xlsx_response(content: bytes, filename: str) -> HttpResponse:
    response = HttpResponse(content, content_type=XLSX_TYPE)
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


def resume_file_response(resume):
    """Return the original uploaded file inline, or the extracted text for CSV rows."""
    if resume.file:
        try:
            handle = resume.file.open("rb")
        except FileNotFoundError:
            return Response(
                {"error": "The original file is missing from storage."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return FileResponse(
            handle,
            as_attachment=False,
            filename=resume.original_filename or "resume",
            content_type=resume.content_type or "application/octet-stream",
        )
    response = HttpResponse(resume.text, content_type="text/plain; charset=utf-8")
    response["Content-Disposition"] = (
        f'inline; filename="{safe_filename(resume.name or "resume", "resume")}.txt"'
    )
    return response


def create_builder_resume(resume, request, fallback_name="", fallback_email=""):
    """Create a Resume Builder resume for ``request.user`` from a parsed talent-pool resume."""
    parsed = ParsedResume(
        name=resume.name or fallback_name,
        email=resume.email or fallback_email,
        phone=resume.phone,
        location=resume.location,
        links={"linkedin": resume.linkedin, "github": resume.github, "portfolio": resume.portfolio},
        skills=resume.skills,
        qualification=resume.qualification,
        highest_education=resume.highest_education,
        summary=resume.summary,
        experience=resume.experience,
        education=resume.education,
        projects=resume.projects,
        internships=resume.internships,
        certifications=resume.certifications,
        achievements=resume.achievements,
        experience_months=resume.experience_months,
        is_studying=resume.is_studying,
    )
    fields = to_builder_fields(parsed)
    if not fields["name"]:
        return None, "The resume has no detectable name. Open the builder and enter it manually."
    if not fields["email"]:
        return None, "The resume has no email address, which the Resume Builder requires."
    fields["title"] = f"Imported from {resume.original_filename or 'talent pool'}"[:150]
    serializer = ResumeSerializer(data=fields, context={"request": request})
    if not serializer.is_valid():
        errors = "; ".join(
            f"{key}: {' '.join(str(m) for m in value)}" for key, value in serializer.errors.items()
        )
        return None, f"The parsed details could not be imported: {errors}"
    return serializer.save(user=request.user), ""
