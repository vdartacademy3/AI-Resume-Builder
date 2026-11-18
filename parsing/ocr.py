"""Optional OCR for scanned (image-only) PDFs.

Pages are rendered with PyMuPDF and read with RapidOCR (ONNX models bundled in the package, no
separate Tesseract install). If either library is missing, or ``RESUME_OCR_ENABLED=False``,
callers get ``OCRUnavailable`` and fall back to the plain "scanned PDF" message.
"""

from __future__ import annotations

import logging
import os
import threading

logger = logging.getLogger(__name__)

OCR_DPI = 200
MAX_OCR_PAGES = 4

_engine = None
_lock = threading.Lock()


class OCRUnavailable(Exception):
    pass


def is_enabled() -> bool:
    return os.getenv("RESUME_OCR_ENABLED", "True").strip().lower() not in {"0", "false", "no", ""}


def _get_engine():
    global _engine
    if _engine is None:
        try:
            from rapidocr import RapidOCR
        except ImportError as error:
            raise OCRUnavailable("OCR libraries are not installed.") from error
        _engine = RapidOCR()
    return _engine


def _lines_in_reading_order(result) -> list[str]:
    boxes = getattr(result, "boxes", None)
    texts = getattr(result, "txts", None)
    if texts is None:
        return []
    if boxes is None:
        return [str(text) for text in texts]
    items = []
    for box, text in zip(boxes, texts):
        top = min(point[1] for point in box)
        left = min(point[0] for point in box)
        height = max(point[1] for point in box) - top
        items.append((top, left, max(height, 1), str(text)))
    items.sort()
    lines: list[list[tuple[float, str]]] = []
    last_top = None
    last_height = 1.0
    for top, left, height, text in items:
        if last_top is not None and abs(top - last_top) < last_height * 0.6:
            lines[-1].append((left, text))
        else:
            lines.append([(left, text)])
            last_top, last_height = top, height
    return [" ".join(text for _, text in sorted(line)) for line in lines]


def ocr_pdf(content: bytes, max_pages: int = MAX_OCR_PAGES) -> str:
    """Return the text read from the first pages of a scanned PDF."""
    if not is_enabled():
        raise OCRUnavailable("OCR is disabled.")
    try:
        import pymupdf
    except ImportError as error:
        raise OCRUnavailable("OCR libraries are not installed.") from error

    with _lock:
        engine = _get_engine()
        try:
            document = pymupdf.open(stream=content, filetype="pdf")
        except Exception as error:  # noqa: BLE001 - any render failure means "cannot OCR"
            raise OCRUnavailable("The PDF could not be rendered for OCR.") from error
        pages = []
        try:
            for index in range(min(len(document), max_pages)):
                png = document[index].get_pixmap(dpi=OCR_DPI).tobytes("png")
                pages.append("\n".join(_lines_in_reading_order(engine(png))))
        except Exception as error:  # noqa: BLE001
            logger.warning("OCR failed: %s", type(error).__name__)
            raise OCRUnavailable("OCR could not read this PDF.") from error
        finally:
            document.close()
    return "\n".join(pages)
