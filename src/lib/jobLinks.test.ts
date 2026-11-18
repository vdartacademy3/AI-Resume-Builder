import { describe, expect, it } from "vitest";

import { jobBoardLinks } from "./jobLinks";

describe("jobBoardLinks", () => {
  it("builds searches with the location on every board", () => {
    const links = jobBoardLinks("Business Analyst", "Chennai");
    expect(links.map((link) => link.name)).toEqual(["Naukri", "LinkedIn", "Indeed", "Google Jobs"]);
    expect(links[0].url).toBe("https://www.naukri.com/business-analyst-jobs-in-chennai");
    expect(links[1].url).toContain("keywords=Business%20Analyst&location=Chennai");
    expect(links[2].url).toContain("q=Business%20Analyst&l=Chennai");
  });

  it("omits the location when it is blank and returns nothing without a query", () => {
    expect(jobBoardLinks("Data Engineer", "")[0].url).toBe(
      "https://www.naukri.com/data-engineer-jobs",
    );
    expect(jobBoardLinks("  ", "Pune")).toEqual([]);
  });
});
