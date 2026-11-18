import { describe, expect, it } from "vitest";

import type { LiveJob } from "./portalApi";
import { formatLiveSalary, placeLabel } from "./liveJobs";

const job = (fields: Partial<LiveJob>): LiveJob => ({
  id: "x",
  url: "https://example.com/job",
  title: "Developer",
  company: "Acme",
  company_logo: "",
  location: "",
  work_mode: "remote",
  work_mode_label: "Remote",
  employment_label: "",
  category: "",
  experience_label: "",
  salary_min: null,
  salary_max: null,
  salary_currency: "",
  salary_text: "",
  excerpt: "",
  source: "Himalayas",
  created: "",
  expires: "",
  saved: false,
  ...fields,
});

describe("formatLiveSalary", () => {
  it("prefers the board's own text, then a range, then a single figure", () => {
    expect(formatLiveSalary(job({ salary_text: "$90k – $120k" }))).toBe("$90k – $120k");
    expect(
      formatLiveSalary(job({ salary_min: 1200000, salary_max: 1800000, salary_currency: "INR" })),
    ).toBe("INR 12,00,000 – 18,00,000");
    expect(formatLiveSalary(job({ salary_max: 50000, salary_currency: "USD" }))).toBe("USD 50,000");
    expect(formatLiveSalary(job({}))).toBe("");
  });
});

describe("placeLabel", () => {
  it("separates remote roles from location-specific ones", () => {
    expect(placeLabel(job({ location: "India" }))).toBe("Remote · open to India");
    expect(placeLabel(job({}))).toBe("Remote · worldwide");
    expect(placeLabel(job({ location: "Remote · India, APAC" }))).toBe(
      "Remote · open to India, APAC",
    );
    expect(placeLabel(job({ location: "Remote · Worldwide" }))).toBe("Remote · worldwide");
    expect(
      placeLabel(job({ work_mode: "onsite", work_mode_label: "On site", location: "Berlin" })),
    ).toBe("On site · Berlin");
    expect(placeLabel(job({ work_mode: "hybrid", work_mode_label: "Hybrid" }))).toBe(
      "Hybrid · Location not given",
    );
  });
});
