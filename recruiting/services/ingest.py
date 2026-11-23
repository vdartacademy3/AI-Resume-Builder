"""Turn uploaded files into ``CandidateResume`` records using the shared parser."""

from __future__ import annotations

import csv
import hashlib
import io
import logging
import mimetypes
import os
import sys
from dataclasses import dataclass
from zipfile import BadZipFile, ZipFile

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from parsing import DocumentError, parse_text
from parsing.text import extract_document, file_extension

from ..models import CandidateResume

logger = logging.getLogger(__name__)

RESUME_EXTENSIONS = (".pdf", ".docx", ".txt")
BULK_EXTENSIONS = RESUME_EXTENSIONS + (".zip", ".csv")
MAX_ZIP_ENTRIES = 200
MAX_ZIP_EXPANDED_BYTES = 60 * 1024 * 1024
CSV_MAX_ROWS = 1000
CSV_TEXT_COLUMNS = ("resume_text", "resume_str", "resume", "text", "content", "cv")

csv.field_size_limit(min(sys.maxsize, 10 * 1024 * 1024))


@dataclass
class UploadItem:
    filename: str
    content: bytes | None = None
    text: str | None = None
    error: str = ""


@dataclass
class IngestOutcome:
    filename: str
    status: str  # created | updated | duplicate | error
    resume_id: int | None = None
    name: str = ""
    error: str = ""

    def as_dict(self):
        return {
            "filename": self.filename,
            "status": self.status,
            "resume_id": self.resume_id,
            "name": self.name,
            "error": self.error,
        }


def max_upload_bytes() -> int:
    return settings.RESUME_MAX_UPLOAD_MB * 1024 * 1024


def _too_large(size: int) -> str:
    return f"Files must be {settings.RESUME_MAX_UPLOAD_MB} MB or smaller."


def _expand_zip(filename: str, content: bytes) -> list[UploadItem]:
    try:
        archive = ZipFile(io.BytesIO(content))
    except BadZipFile:
        return [UploadItem(filename, error="The ZIP archive could not be opened.")]
    items: list[UploadItem] = []
    with archive:
        entries = [
            entry
            for entry in archive.infolist()
            if not entry.is_dir()
            and not os.path.basename(entry.filename).startswith((".", "~$"))
            and "__MACOSX" not in entry.filename
        ]
        if len(entries) > MAX_ZIP_ENTRIES:
            return [
                UploadItem(
                    filename, error=f"ZIP archives may contain at most {MAX_ZIP_ENTRIES} files."
                )
            ]
        expanded = 0
        for entry in entries:
            name = os.path.basename(entry.filename)
            label = f"{filename} / {name}"
            if file_extension(name) not in RESUME_EXTENSIONS:
                items.append(
                    UploadItem(label, error="Unsupported file type inside the ZIP archive.")
                )
                continue
            if entry.file_size > max_upload_bytes():
                items.append(UploadItem(label, error=_too_large(entry.file_size)))
                continue
            with archive.open(entry) as stream:
                data = stream.read(max_upload_bytes() + 1)
            expanded += len(data)
            if len(data) > max_upload_bytes():
                items.append(UploadItem(label, error=_too_large(len(data))))
                continue
            if expanded > MAX_ZIP_EXPANDED_BYTES:
                items.append(UploadItem(label, error="The ZIP archive expands to too much data."))
                break
            items.append(UploadItem(name, content=data))
    return items


def _expand_csv(filename: str, content: bytes) -> list[UploadItem]:
    try:
        decoded = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        decoded = content.decode("latin-1")
    reader = csv.DictReader(io.StringIO(decoded))
    headers = {(header or "").strip().lower(): header for header in reader.fieldnames or []}
    column = next((headers[c] for c in CSV_TEXT_COLUMNS if c in headers), None)
    if column is None:
        return [
            UploadItem(
                filename,
                error="The CSV needs a column with the resume text, named one of: "
                + ", ".join(CSV_TEXT_COLUMNS)
                + ".",
            )
        ]
    items = []
    for index, row in enumerate(reader, start=1):
        if index > CSV_MAX_ROWS:
            items.append(
                UploadItem(filename, error=f"Only the first {CSV_MAX_ROWS} rows were imported.")
            )
            break
        text = (row.get(column) or "").strip()
        label = f"{filename} / row {index}"
        if len(text) < 30:
            items.append(UploadItem(label, error="The row has no resume text."))
            continue
        items.append(UploadItem(label, text=text))
    if not items:
        items.append(UploadItem(filename, error="The CSV file has no rows."))
    return items


def expand_upload(filename: str, content: bytes) -> list[UploadItem]:
    """Split one uploaded file into resume items (ZIP and CSV can hold many)."""
    extension = file_extension(filename)
    if extension not in BULK_EXTENSIONS:
        return [
            UploadItem(filename, error="Unsupported file type. Upload PDF, DOCX, TXT, ZIP or CSV.")
        ]
    if not content:
        return [UploadItem(filename, error="The file is empty.")]
    if extension == ".zip":
        if len(content) > MAX_ZIP_EXPANDED_BYTES:
            return [UploadItem(filename, error="ZIP archives must be 60 MB or smaller.")]
        return _expand_zip(filename, content)
    if len(content) > (max_upload_bytes() if extension != ".csv" else 25 * 1024 * 1024):
        return [UploadItem(filename, error=_too_large(len(content)))]
    if extension == ".csv":
        return _expand_csv(filename, content)
    return [UploadItem(filename, content=content)]


def _predict_category(text: str):
    try:
        from ai.ml.predict import CONFIDENCE_THRESHOLD, ModelUnavailableError, predict_categories
    except ImportError:  # pragma: no cover
        return "", None
    try:
        predictions = predict_categories(text)
    except ModelUnavailableError:
        return "", None
    except Exception:  # the classifier is optional; never block an upload on it
        logger.exception("Resume category prediction failed")
        return "", None
    if predictions and predictions[0]["confidence"] >= CONFIDENCE_THRESHOLD:
        return predictions[0]["category"], round(predictions[0]["confidence"], 3)
    return "", None


def apply_parsed(resume: CandidateResume, parsed) -> None:
    resume.text = parsed.text
    resume.name = parsed.name[:150]
    resume.email = parsed.email[:254]
    resume.phone = parsed.phone[:30]
    resume.location = parsed.location[:150]
    resume.qualification = parsed.qualification
    resume.highest_education = parsed.highest_education
    resume.linkedin = parsed.links.get("linkedin", "")[:200]
    resume.github = parsed.links.get("github", "")[:200]
    resume.portfolio = parsed.links.get("portfolio", "")[:200]
    resume.skills = parsed.skills
    resume.summary = parsed.summary
    resume.experience = parsed.experience
    resume.education = parsed.education
    resume.projects = parsed.projects
    resume.project_titles = parsed.project_titles
    resume.internships = parsed.internships
    resume.certifications = parsed.certifications
    resume.achievements = parsed.achievements
    resume.experience_months = parsed.experience_months
    resume.visa_status = parsed.visa_status[:150]
    resume.is_studying = parsed.is_studying
    resume.parse_warnings = parsed.warnings
    resume.predicted_category, resume.predicted_confidence = _predict_category(parsed.text)


def ingest_item(
    item: UploadItem,
    *,
    uploaded_by=None,
    owner=None,
    source="Upload",
    replace_existing: bool = True,
) -> IngestOutcome:
    """Parse and store one resume.

    For a candidate (``owner``) the upload replaces their existing resume unless
    ``replace_existing`` is False, which keeps several resumes side by side.
    """
    if item.error:
        return IngestOutcome(item.filename, "error", error=item.error)
    raw = item.content if item.content is not None else (item.text or "").encode("utf-8")
    checksum = hashlib.sha256(raw).hexdigest()

    # A recruiter's upload goes to their organisation's pool; duplicates are checked there only.
    organization = None
    if owner is None and uploaded_by is not None:
        from accounts.orgs import org_of

        organization = org_of(uploaded_by)
    scope = (
        CandidateResume.objects.filter(owner=owner)
        if owner
        else CandidateResume.objects.filter(owner__isnull=True, organization=organization)
    )
    duplicate = scope.filter(checksum=checksum).first()
    if duplicate:
        return IngestOutcome(item.filename, "duplicate", duplicate.pk, duplicate.name)

    try:
        if item.content is not None:
            document = extract_document(item.filename, item.content, allowed=RESUME_EXTENSIONS)
            parsed = parse_text(document.text, document.links)
        else:
            parsed = parse_text(item.text or "")
    except DocumentError as error:
        return IngestOutcome(item.filename, "error", error=str(error))

    with transaction.atomic():
        if owner is not None:
            resume = (
                CandidateResume.objects.filter(owner=owner).first() if replace_existing else None
            )
        elif parsed.email:
            resume = scope.filter(email__iexact=parsed.email).first()
        else:
            resume = None
        status = "updated" if resume else "created"
        if resume is None:
            resume = CandidateResume(owner=owner)
        resume.uploaded_by = uploaded_by
        if owner is None:
            resume.organization = organization
        resume.source = (source or "Upload")[:60]
        resume.checksum = checksum
        resume.original_filename = os.path.basename(item.filename)[:255]
        apply_parsed(resume, parsed)
        if status == "updated":
            resume.status = CandidateResume.Status.NEW
            resume.status_updated_at = timezone.now()
        if item.content is not None:
            resume.content_type = (
                mimetypes.guess_type(item.filename)[0] or "application/octet-stream"
            )[:120]
            resume.file_size = len(item.content)
            resume.file.save(resume.original_filename, ContentFile(item.content), save=False)
        else:
            resume.file = ""  # the pre_save signal removes any previous file
            resume.content_type = "text/plain"
            resume.file_size = len(raw)
        resume.save()
    return IngestOutcome(item.filename, status, resume.pk, resume.name)


def ingest_uploads(files, *, uploaded_by=None, source="Upload") -> list[IngestOutcome]:
    """Ingest Django ``UploadedFile`` objects (recruiter bulk upload)."""
    outcomes = []
    for upload in files:
        if upload.size > MAX_ZIP_EXPANDED_BYTES:
            outcomes.append(IngestOutcome(upload.name, "error", error=_too_large(upload.size)))
            continue
        for item in expand_upload(upload.name, upload.read()):
            outcomes.append(ingest_item(item, uploaded_by=uploaded_by, source=source))
    return outcomes


def summarize(outcomes: list[IngestOutcome]) -> dict:
    counts = {key: 0 for key in ("created", "updated", "duplicate", "error")}
    for outcome in outcomes:
        counts[outcome.status] += 1
    return {"counts": counts, "items": [outcome.as_dict() for outcome in outcomes]}
