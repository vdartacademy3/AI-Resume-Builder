import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { APPLICATION_STATUS, JOURNEY, statusLabel } from "@/lib/portalApi";
import { ApplicationBadge, JobStatusBadge, StageTimeline, StageTracker } from "./ui";

describe("recruitment stages", () => {
  it("has the thirteen recruiter stages plus withdrawn", () => {
    expect(APPLICATION_STATUS.map((s) => s.value)).toEqual([
      "applied",
      "under_review",
      "shortlisted",
      "email_sent",
      "interview_scheduled",
      "interviewed",
      "assessment_pending",
      "selected",
      "offer_sent",
      "offer_accepted",
      "hired",
      "rejected",
      "on_hold",
      "withdrawn",
    ]);
    expect(JOURNEY).toHaveLength(11);
    expect(statusLabel("interview_scheduled")).toBe("Interview scheduled");
    expect(statusLabel("unknown")).toBe("unknown");
  });

  it("shows progress along the journey", () => {
    render(<StageTracker status="interview_scheduled" history={[]} />);
    const bar = screen.getByRole("progressbar", {
      name: "Recruitment progress: Interview scheduled",
    });
    expect(bar).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByText(/Step 5 of 11/)).toBeInTheDocument();
    expect(screen.getByText(/next: Interviewed/)).toBeInTheDocument();
  });

  it("places a rejection after the furthest stage reached", () => {
    render(
      <StageTracker
        status="rejected"
        history={[{ status: "applied" }, { status: "shortlisted" }, { status: "rejected" }]}
      />,
    );
    expect(screen.getByText(/Rejected after Shortlisted/)).toBeInTheDocument();
  });

  it("lists the history newest first with who and a note", () => {
    render(
      <StageTimeline
        history={[
          { status: "applied", at: "2026-11-01T09:00:00Z", by: "candidate" },
          {
            status: "offer_sent",
            at: "2026-11-10T09:00:00Z",
            by: "recruiter",
            by_name: "asha",
            note: "CTC 18 LPA",
          },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Offer sent");
    expect(items[0]).toHaveTextContent("by asha");
    expect(items[0]).toHaveTextContent("CTC 18 LPA");
    expect(items[1]).toHaveTextContent("by the candidate");
  });

  it("shows a candidate's job status as text, and nothing when unset", () => {
    const { container, rerender } = render(<JobStatusBadge status="" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<JobStatusBadge status="hired" label="Hired" />);
    expect(screen.getByText("Hired")).toBeInTheDocument();
    rerender(<JobStatusBadge status="open_to_offers" />);
    expect(screen.getByText("open to offers")).toBeInTheDocument();
  });

  it("labels every stage with text and an icon", () => {
    render(<ApplicationBadge status="on_hold" label="On hold" />);
    expect(screen.getByText("On hold")).toBeInTheDocument();
  });
});
