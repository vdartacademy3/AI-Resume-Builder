export type JobLink = { name: string; url: string };

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * Ready-made searches on the big job boards, so local roles are one click away even when the
 * built-in live search only has remote listings. `query` is a job title or skills.
 */
export function jobBoardLinks(query: string, location: string): JobLink[] {
  const what = query.trim();
  const where = location.trim();
  if (!what) return [];
  const q = encodeURIComponent(what);
  const l = encodeURIComponent(where);
  const naukriSlug = [slug(what), "jobs", where ? `in-${slug(where)}` : ""]
    .filter(Boolean)
    .join("-");
  return [
    { name: "Naukri", url: `https://www.naukri.com/${naukriSlug}` },
    {
      name: "LinkedIn",
      url: `https://www.linkedin.com/jobs/search/?keywords=${q}${where ? `&location=${l}` : ""}`,
    },
    { name: "Indeed", url: `https://in.indeed.com/jobs?q=${q}${where ? `&l=${l}` : ""}` },
    {
      name: "Google Jobs",
      url: `https://www.google.com/search?q=${encodeURIComponent(`${what} jobs${where ? ` in ${where}` : ""}`)}&ibp=htl;jobs`,
    },
  ];
}
