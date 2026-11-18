import { describe, expect, it } from "vitest";

import { filenameFromDisposition } from "./download";

describe("filenameFromDisposition", () => {
  it("reads quoted and unquoted filenames", () => {
    expect(filenameFromDisposition('attachment; filename="shortlisted_20261112.xlsx"', "x")).toBe(
      "shortlisted_20261112.xlsx",
    );
    expect(filenameFromDisposition("attachment; filename=resume.pdf", "x")).toBe("resume.pdf");
  });

  it("decodes RFC 5987 names and falls back when the header is absent", () => {
    expect(filenameFromDisposition("attachment; filename*=UTF-8''J%C3%BCrgen.docx", "x")).toBe(
      "Jürgen.docx",
    );
    expect(filenameFromDisposition(undefined, "download")).toBe("download");
  });
});
