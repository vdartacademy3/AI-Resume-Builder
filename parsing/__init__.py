"""Shared resume parsing library.

This package is the single parsing implementation used by every feature that reads resumes:
the Resume Builder importer (``ai.views.ParseResumeView``), the recruiter talent pool and
screening tools (``recruiting``), and the candidate portal. It has no Django models.
"""

from .service import ParsedResume, parse_document, parse_text, to_builder_fields
from .text import DocumentError, ExtractedDocument, extract_document

__all__ = [
    "DocumentError",
    "ExtractedDocument",
    "ParsedResume",
    "extract_document",
    "parse_document",
    "parse_text",
    "to_builder_fields",
]
