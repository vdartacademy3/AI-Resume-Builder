"""Text and hyperlink extraction for PDF, DOCX and plain-text resumes.

Every resume file in the application goes through :func:`extract_document`. It enforces
size and structure limits (page count, ZIP expansion), checks that the file content matches
its extension, and reports scanned or password-protected PDFs with a clear message instead of
returning an empty result.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from io import BytesIO
from zipfile import BadZipFile, ZipFile

from docx import Document
from docx.opc.exceptions import PackageNotFoundError
from docx.oxml.ns import qn
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from .ocr import OCRUnavailable, ocr_pdf

MAX_PDF_PAGES = 50
MAX_DOCX_ENTRIES = 1000
MAX_DOCX_EXPANDED_SIZE = 20 * 1024 * 1024
MAX_EXTRACTED_TEXT_LENGTH = 50000
MIN_PDF_TEXT_LENGTH = 30

SUPPORTED_EXTENSIONS = (".pdf", ".docx", ".txt")


class DocumentError(ValueError):
    """Raised when a file cannot be turned into resume text. The message is user-facing."""


@dataclass
class ExtractedDocument:
    text: str
    links: list[str] = field(default_factory=list)
    kind: str = ""
    page_count: int = 0
    ocr: bool = False


def file_extension(filename: str) -> str:
    return os.path.splitext(filename or "")[1].lower()


def _clean(text: str) -> str:
    lines = (line.strip() for line in (text or "").replace("\x00", "").splitlines())
    return "\n".join(line for line in lines if line)[:MAX_EXTRACTED_TEXT_LENGTH]


def _unique(items):
    seen = set()
    result = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def _pdf_links(reader: PdfReader) -> list[str]:
    links = []
    for page in reader.pages:
        try:
            annotations = page.get("/Annots") or []
            for annotation in annotations:
                obj = annotation.get_object()
                if obj.get("/Subtype") != "/Link":
                    continue
                action = obj.get("/A")
                if action is None:
                    continue
                uri = action.get_object().get("/URI")
                if uri:
                    links.append(str(uri).strip())
        except (PyPdfError, AttributeError, KeyError, TypeError, ValueError):
            # A malformed annotation must not prevent reading the resume text.
            continue
    return _unique(links)


def _extract_pdf(content: bytes) -> ExtractedDocument:
    if not content.lstrip()[:5].startswith(b"%PDF"):
        raise DocumentError("This file does not look like a valid PDF.")
    reader = PdfReader(BytesIO(content))
    if reader.is_encrypted:
        try:
            unlocked = reader.decrypt("")
        except (PyPdfError, NotImplementedError) as error:
            raise DocumentError("Password-protected PDFs are not supported.") from error
        if not unlocked:
            raise DocumentError("Password-protected PDFs are not supported.")
    page_count = len(reader.pages)
    if page_count > MAX_PDF_PAGES:
        raise DocumentError(f"Resume PDFs must contain {MAX_PDF_PAGES} pages or fewer.")
    text = _clean("\n".join(page.extract_text() or "" for page in reader.pages))
    used_ocr = False
    if len(text) < MIN_PDF_TEXT_LENGTH:
        try:
            text = _clean(ocr_pdf(content))
            used_ocr = True
        except OCRUnavailable:
            text = ""
        if len(text) < MIN_PDF_TEXT_LENGTH:
            raise DocumentError(
                "No selectable text was found in this PDF and it could not be read as an "
                "image. It looks like a scanned image; upload a clearer scan, a text-based "
                "PDF or a DOCX file."
            )
    return ExtractedDocument(
        text=text,
        links=_pdf_links(reader),
        kind="pdf",
        page_count=page_count,
        ocr=used_ocr,
    )


def _check_docx_archive(content: bytes) -> None:
    with ZipFile(BytesIO(content)) as archive:
        entries = archive.infolist()
        if len(entries) > MAX_DOCX_ENTRIES:
            raise DocumentError("The DOCX file contains too much expanded content.")
        expanded_size = 0
        for entry in entries:
            if entry.is_dir():
                continue
            remaining = MAX_DOCX_EXPANDED_SIZE - expanded_size
            with archive.open(entry) as stream:
                expanded_size += len(stream.read(remaining + 1))
            if expanded_size > MAX_DOCX_EXPANDED_SIZE:
                raise DocumentError("The DOCX file contains too much expanded content.")


def _extract_docx(content: bytes) -> ExtractedDocument:
    if not content.startswith(b"PK"):
        raise DocumentError("This file does not look like a valid DOCX document.")
    _check_docx_archive(content)
    document = Document(BytesIO(content))
    parts: list[str] = []
    # Contact details are often placed in the page header, so read it first.
    for section in document.sections:
        for container in (section.header, section.first_page_header):
            try:
                parts.extend(paragraph.text for paragraph in container.paragraphs)
            except (KeyError, ValueError):
                continue
    # Walk every paragraph in document order instead of using document.paragraphs/tables:
    # designed templates keep content in content controls (<w:sdt>), tables and text boxes,
    # which python-docx's high-level API does not expose.
    for paragraph in document.element.body.iter(_W_P):
        if any(ancestor.tag == _MC_FALLBACK for ancestor in paragraph.iterancestors()):
            continue  # the same text box is stored again as a legacy VML fallback
        parts.append(_own_paragraph_text(paragraph))
    for section in document.sections:
        try:
            parts.extend(paragraph.text for paragraph in section.footer.paragraphs)
        except (KeyError, ValueError):
            continue
    links = [
        rel.target_ref
        for rel in document.part.rels.values()
        if "hyperlink" in rel.reltype and rel.is_external
    ]
    text = _clean("\n".join(_unique_lines(parts)))
    return ExtractedDocument(text=text, links=_unique(links), kind="docx")


_W_P = qn("w:p")
_W_T = qn("w:t")
_W_TAB = qn("w:tab")
_W_BR = qn("w:br")
_MC_FALLBACK = "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback"


def _own_paragraph_text(paragraph) -> str:
    """Text of a paragraph, excluding paragraphs nested inside it (text boxes)."""
    pieces = []
    for node in paragraph.iter(_W_T, _W_TAB, _W_BR):
        parent = node.getparent()
        while parent is not None and parent.tag != _W_P:
            parent = parent.getparent()
        if parent is not paragraph:
            continue
        if node.tag == _W_T:
            pieces.append(node.text or "")
        else:
            pieces.append("\t" if node.tag == _W_TAB else "\n")
    return "".join(pieces)


def _unique_lines(parts):
    """Drop repeated header lines (the same header is stored once per section)."""
    seen = set()
    for part in parts:
        key = part.strip()
        if key and key in seen and len(key) < 120:
            continue
        seen.add(key)
        yield part


def _extract_txt(content: bytes) -> ExtractedDocument:
    for encoding in ("utf-8-sig", "utf-16"):
        try:
            decoded = content.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        decoded = content.decode("latin-1")
    if "\x00" in decoded[:1000]:
        raise DocumentError("This file does not look like a plain-text document.")
    return ExtractedDocument(text=_clean(decoded), kind="txt")


def extract_document(filename: str, content: bytes, allowed=SUPPORTED_EXTENSIONS):
    """Return the text and hyperlinks of a resume file.

    Raises :class:`DocumentError` with a user-facing message for unsupported, empty,
    corrupt, scanned or oversized documents.
    """
    extension = file_extension(filename)
    if extension not in allowed:
        readable = ", ".join(ext.lstrip(".").upper() for ext in allowed)
        raise DocumentError(f"Unsupported file type. Upload a {readable} file.")
    if not content:
        raise DocumentError("The file is empty.")
    try:
        if extension == ".pdf":
            document = _extract_pdf(content)
        elif extension == ".docx":
            document = _extract_docx(content)
        else:
            document = _extract_txt(content)
    except DocumentError:
        raise
    except (PyPdfError, PackageNotFoundError, BadZipFile, KeyError, ValueError) as error:
        raise DocumentError("The uploaded document could not be read.") from error
    if not document.text.strip():
        raise DocumentError("No text could be extracted from this file.")
    return document


def extract_resume_text(upload, allowed=(".pdf", ".docx")) -> str:
    """Read an uploaded Django file and return only its text (Builder importer helper)."""
    return extract_document(upload.name, upload.read(), allowed=allowed).text
