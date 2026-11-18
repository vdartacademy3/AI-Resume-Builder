/** Save a Blob as a file in the browser. */
export function saveBlob(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

/** Open a Blob (for example an authenticated PDF) in a new browser tab. */
export function openBlob(blob: Blob) {
  const url = window.URL.createObjectURL(blob);
  // A blob: URL is same-origin, so "noopener" is unnecessary (and would make open() return null).
  const opened = window.open(url, "_blank");
  window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
  return opened !== null;
}

/** Read the filename from a Content-Disposition header, with a fallback. */
export function filenameFromDisposition(header: string | undefined, fallback: string) {
  const match = header?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return match ? decodeURIComponent(match[1]) : fallback;
}
