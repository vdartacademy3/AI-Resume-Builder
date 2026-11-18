import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { formatBytes, scoreTone } from "./format";
import { FileDropzone, ScoreBreakdown, ScoreMeter, SkillChips, StatusBadge } from "./widgets";

describe("recruiting widgets", () => {
  it("shows candidate status as text, not color alone", () => {
    render(<StatusBadge status="shortlisted" label="Shortlisted" />);
    expect(screen.getByText("Shortlisted")).toBeInTheDocument();
  });

  it("exposes the score as an accessible meter and clamps out-of-range values", () => {
    render(<ScoreMeter score={140} />);
    const meter = screen.getByRole("meter", { name: "Match score" });
    expect(meter).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByText("100.0%")).toBeInTheDocument();
    expect(scoreTone(80)).toContain("emerald");
    expect(scoreTone(50)).toContain("amber");
    expect(scoreTone(10)).toContain("rose");
  });

  it("explains each score component with its weight", () => {
    render(
      <ScoreBreakdown
        components={{
          skills: { score: 80, weight: 0.6, label: "Skills match" },
          experience: { score: 40, weight: 0.4, label: "Experience" },
        }}
      />,
    );
    expect(screen.getByText(/Skills match/)).toBeInTheDocument();
    expect(screen.getByText(/60% weight/)).toBeInTheDocument();
    expect(screen.getAllByRole("meter")).toHaveLength(2);
  });

  it("truncates long skill lists and reports the remainder", () => {
    render(<SkillChips skills={["A", "B", "C", "D"]} limit={2} />);
    expect(screen.getByText("+2 more")).toBeInTheDocument();
    render(<SkillChips skills={[]} />);
    expect(screen.getByText("None")).toBeInTheDocument();
  });

  it("formats file sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });

  it("passes dropped files on, only the first when single-file", () => {
    const onFiles = vi.fn();
    const first = new File(["a"], "a.pdf");
    const second = new File(["b"], "b.pdf");
    render(<FileDropzone accept=".pdf" hint="PDF only" onFiles={onFiles} />);
    const zone = screen.getByRole("button");
    fireEvent.drop(zone, { dataTransfer: { files: [first, second] } });
    expect(onFiles).toHaveBeenCalledWith([first]);
  });

  it("ignores drops while disabled", () => {
    const onFiles = vi.fn();
    render(<FileDropzone accept=".pdf" multiple disabled hint="PDF only" onFiles={onFiles} />);
    fireEvent.drop(screen.getByRole("button"), {
      dataTransfer: { files: [new File(["a"], "a.pdf")] },
    });
    expect(onFiles).not.toHaveBeenCalled();
  });
});
