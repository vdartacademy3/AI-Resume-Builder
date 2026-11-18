"""Import resumes from a public Google Drive file or folder link (uses ``gdown``)."""

from __future__ import annotations

import logging
import os
import re
import shutil
import tempfile
from urllib.parse import parse_qs, urlsplit

from .ingest import RESUME_EXTENSIONS, UploadItem, max_upload_bytes

logger = logging.getLogger(__name__)

ALLOWED_HOSTS = {"drive.google.com", "docs.google.com"}
MAX_DRIVE_FILES = 50


class DriveImportError(Exception):
    pass


def parse_drive_url(url: str) -> tuple[str, str]:
    """Return ``("folder" | "file", id)`` for a Google Drive share link."""
    parts = urlsplit((url or "").strip())
    if parts.scheme not in {"http", "https"} or parts.hostname not in ALLOWED_HOSTS:
        raise DriveImportError("Enter a Google Drive link (https://drive.google.com/...).")
    if match := re.search(r"/folders/([A-Za-z0-9_-]{10,})", parts.path):
        return "folder", match.group(1)
    if match := re.search(r"/d/([A-Za-z0-9_-]{10,})", parts.path):
        return "file", match.group(1)
    file_id = parse_qs(parts.query).get("id", [""])[0]
    if re.fullmatch(r"[A-Za-z0-9_-]{10,}", file_id):
        return "file", file_id
    raise DriveImportError("The link does not contain a Google Drive file or folder ID.")


def download_items(url: str) -> list[UploadItem]:
    kind, drive_id = parse_drive_url(url)
    try:
        import gdown
    except ImportError as error:  # pragma: no cover - gdown is in requirements.txt
        raise DriveImportError("Google Drive import needs the 'gdown' package.") from error

    workdir = tempfile.mkdtemp(prefix="drive-import-")
    try:
        try:
            if kind == "folder":
                gdown.download_folder(
                    id=drive_id, output=workdir, quiet=True, use_cookies=False, timeout=30
                )
            else:
                gdown.download(id=drive_id, output=workdir + os.sep, quiet=True, timeout=30)
        except Exception as error:  # gdown raises many exception types
            logger.warning("Google Drive download failed: %s", type(error).__name__)
            raise DriveImportError(
                "Could not download from Google Drive. Make sure the link is shared as "
                "'Anyone with the link' and the folder has 50 files or fewer."
            ) from error

        items: list[UploadItem] = []
        for root, _, files in os.walk(workdir):
            for name in sorted(files):
                path = os.path.join(root, name)
                if len(items) >= MAX_DRIVE_FILES:
                    break
                if os.path.splitext(name)[1].lower() not in RESUME_EXTENSIONS:
                    items.append(
                        UploadItem(name, error="Unsupported file type (PDF, DOCX or TXT only).")
                    )
                    continue
                if os.path.getsize(path) > max_upload_bytes():
                    items.append(
                        UploadItem(name, error="The file is larger than the upload limit.")
                    )
                    continue
                with open(path, "rb") as handle:
                    items.append(UploadItem(name, content=handle.read()))
        if not items:
            raise DriveImportError("No files were found at that Google Drive link.")
        return items
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
