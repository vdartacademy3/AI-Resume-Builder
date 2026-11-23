/**
 * End-to-end test of the three portals against a running app.
 *
 * WARNING: it writes to the database (new users, a job, an application). Back up db.sqlite3 and
 * media/ first and restore them afterwards, or run it against a throwaway database.
 *
 *   1. .venv\Scripts\python.exe manage.py create_e2e_users
 *   2. Start the app (start-dev.bat, or Django on :8000 and Vite on :8080)
 *   3. node scripts/e2e-portals.mjs <screenshot-folder> <path-to-a-resume.docx|pdf|txt>
 *
 * It prints PASS/FAIL per check and "ALL PASSED" at the end. The external-search step makes one
 * real GitHub API call.
 */
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const OUT = process.argv[2] || join(tmpdir(), "airesumehub-e2e");
mkdirSync(OUT, { recursive: true });
if (!process.argv[3]) {
  console.error("Usage: node scripts/e2e-portals.mjs <screenshot-folder> <resume-file>");
  process.exit(2);
}
const APP = "http://127.0.0.1:8080";
const API = "http://127.0.0.1:8000/api";
const PW = "Str0ng-Passw0rd!";
const RESUME = process.argv[3];
const results = [];
const check = (name, ok, extra = "") => {
  results.push(ok);
  console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : ""));
};

const browser = await chromium.launch();

async function login(username) {
  const r = await fetch(API + "/auth/login/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: PW }),
  });
  return r.json();
}

async function session(username) {
  const ctx = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    acceptDownloads: true,
  });
  const errors = [];
  if (username) {
    const a = await login(username);
    await ctx.addInitScript((a) => {
      localStorage.setItem("token", a.token);
      localStorage.setItem("username", a.username);
      localStorage.setItem("email", a.email);
      localStorage.setItem("role", a.role);
      localStorage.setItem("theme", "light");
    }, a);
  }
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text()))
      errors.push(m.text().slice(0, 160));
  });
  return { ctx, page, errors };
}

// Every sidebar page renders for its role with no JS errors and no load error.
async function crawl(page, errors, label) {
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle" });
  const links = await page
    .locator('aside nav[aria-label="Portal"] a')
    .evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")))]);
  const bad = [];
  for (const href of links) {
    const before = errors.length;
    await page.goto(APP + href, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    const alert = await page.locator('[role="alert"]').count();
    const h1 = await page.locator("h1").count();
    if (errors.length > before || alert > 0 || h1 === 0)
      bad.push(`${href}${alert ? " (error shown)" : ""}${h1 ? "" : " (no heading)"}`);
  }
  check(`${label}: all ${links.length} sidebar pages render`, bad.length === 0, bad.join(", "));
  return links;
}

// ---------- Candidate signs up, fills profile, uploads resume ----------
const cand = await session(null);
const candName = "cand" + Date.now().toString().slice(-6);
{
  const { page } = cand;
  await page.goto(APP + "/", { waitUntil: "networkidle" });
  const recruiterEntry = page.getByRole("article", { name: "For recruiters" });
  const candidateEntry = page.getByRole("article", { name: "For candidates" });
  check(
    "landing page has recruiter and candidate entry points",
    (await recruiterEntry.count()) === 1 &&
      (await candidateEntry.count()) === 1 &&
      (await recruiterEntry.getByRole("link", { name: /Log in/ }).count()) === 1,
  );
  check(
    "landing page uses 'candidates', never 'job seeker'",
    !/job seeker/i.test(await page.locator("body").innerText()),
  );
  await recruiterEntry.getByRole("link", { name: /Register as a recruiter/ }).click();
  await page.waitForURL(/\/signup\?role=recruiter/, { timeout: 10000 });
  const workEmail = await page
    .getByLabel("Work email")
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  check("recruiter registration asks for a work email", workEmail);
  await page.getByLabel("Username").fill("gmailrecruiter");
  await page.getByLabel("Work email").fill("someone@gmail.com");
  await page.getByLabel("Password", { exact: true }).fill(PW);
  await page.getByLabel("Confirm password").fill(PW);
  await page.getByRole("button", { name: "Create account" }).click();
  check(
    "personal email is refused for recruiters",
    (await page.getByText(/official company email/).count()) > 0,
  );
  await page.goto(APP + "/signup", { waitUntil: "networkidle" });
  await page.getByLabel("Username").fill(candName);
  await page.getByLabel("Email").fill(candName + "@example.com");
  await page.getByLabel("Password", { exact: true }).fill(PW);
  await page.getByLabel("Confirm password").fill(PW);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 15000 }).catch(() => {});
  check("signup lands on the candidate dashboard", page.url().endsWith("/dashboard"), page.url());
  await page.getByText("Jobs applied for").waitFor({ timeout: 15000 });
  check(
    "candidate sidebar has Browse Jobs and Resume Builder, not recruiter items",
    (await page.locator("aside").getByRole("link", { name: "Browse Jobs" }).count()) === 1 &&
      (await page.locator("aside").getByRole("link", { name: "Resume Builder" }).count()) === 1 &&
      (await page.locator("aside").getByRole("link", { name: "Post a Job" }).count()) === 0,
  );
  check(
    "dashboard has no Resume Builder editor in it",
    (await page.getByText("Build, preview and export").count()) === 0,
  );
  await page.screenshot({ path: OUT + "/p-cand-dash.png" });

  await page.goto(APP + "/my-resumes", { waitUntil: "networkidle" });
  await page.locator("input[type=file]").setInputFiles(RESUME);
  await page.getByRole("button", { name: "Upload and parse" }).click();
  await page.getByText("Uploaded just now").first().waitFor({ timeout: 30000 });
  check("resume uploaded and parsed in My Resumes", true);

  await page.goto(APP + "/profile", { waitUntil: "networkidle" });
  await page.getByLabel("Headline").fill("Business analyst, banking");
  await page.getByLabel("Preferred role").fill("Senior Business Analyst");
  await page.getByRole("radio", { name: /Open to work/ }).click();
  await page.getByLabel("Certifications").fill("CBAP, PMP");
  await page.getByLabel("Preferred locations").fill("Chennai, Remote");
  await page.getByRole("combobox", { name: "Preferred way of working" }).click();
  await page.getByRole("option", { name: "Hybrid" }).click();
  await page.getByRole("combobox", { name: "Availability" }).click();
  await page.getByRole("option", { name: "Within 2 weeks" }).click();
  await page
    .getByLabel("About you")
    .fill("Nine years leading requirements work for banking platforms.");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByText("Profile saved").waitFor({ timeout: 10000 });
  const completion = await page.getByText(/Profile \d+% complete/).innerText();
  check("profile saves and shows completion", /Profile \d+% complete/.test(completion), completion);
}

// ---------- Recruiter posts a job through the form ----------
const rec = await session("e2e_rec");
const jobTitle = "Senior Business Analyst " + Date.now().toString().slice(-4);
{
  const { page } = rec;
  await page.goto(APP + "/post-job", { waitUntil: "networkidle" });
  await page.getByLabel("Job title").fill(jobTitle);
  await page.getByLabel("Company").fill("Acme Bank");
  await page.getByLabel("Location").fill("Chennai");
  await page
    .getByLabel("Job description")
    .fill(
      "We need a business analyst with SDLC, requirements gathering, BRD writing, JIRA, SQL and Agile stakeholder management experience in banking.",
    );
  await page.getByLabel("Salary from (per year)").fill("1200000");
  await page.getByLabel("Salary to (per year)").fill("1800000");
  await page.getByLabel("Minimum experience (years)").fill("5");
  await page.getByLabel("Required skills").fill("SQL, JIRA, BRD, Agile");
  await page.getByLabel("Eligibility criteria").fill("Must be able to work from Chennai.");
  await page.getByRole("button", { name: "Publish job" }).click();
  await page.waitForURL(/\/manage-jobs/, { timeout: 15000 });
  const listed = await page
    .getByRole("heading", { name: jobTitle })
    .waitFor({ timeout: 15000 })
    .then(
      () => true,
      () => false,
    );
  check("recruiter publishes a job and lands on Manage Jobs", listed);
  await page.screenshot({ path: OUT + "/p-rec-jobs.png" });
}

// ---------- Candidate finds it and applies ----------
{
  const { page } = cand;
  await page.goto(APP + "/browse-jobs", { waitUntil: "networkidle" });
  check("published job is visible to the candidate", (await page.getByText(jobTitle).count()) > 0);
  await page
    .getByRole("article")
    .filter({ hasText: jobTitle })
    .getByRole("button", { name: /View and apply/ })
    .click();
  await page.getByText("Your match").waitFor({ timeout: 15000 });
  await page.screenshot({ path: OUT + "/p-job-detail.png" });
  await page.getByRole("button", { name: "Apply now" }).click();
  await page.getByRole("button", { name: "Submit application" }).click();
  await page
    .getByText(/Applied for/)
    .first()
    .waitFor({ timeout: 15000 });
  check(
    "candidate applies with their resume",
    await page
      .getByText("You applied")
      .first()
      .waitFor({ timeout: 10000 })
      .then(
        () => true,
        () => false,
      ),
  );
}

// ---------- Recruiter reviews, shortlists, schedules interview ----------
{
  const { page } = rec;
  await page.goto(APP + "/applications", { waitUntil: "networkidle" });
  const row = page.locator("tbody tr").filter({ hasText: jobTitle });
  check("recruiter receives the application", (await row.count()) === 1);
  await row.getByRole("button", { name: "Review" }).click();
  await page.getByRole("heading", { name: "Decision" }).waitFor({ timeout: 15000 });
  await page.screenshot({ path: OUT + "/p-review.png" });
  await page.locator("#app-status").click();
  await page.getByRole("option", { name: "Shortlisted" }).click();
  await page.getByLabel(/Private notes/).fill("Strong BRD experience.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText(/Status set to Shortlisted/).waitFor({ timeout: 10000 });
  check("recruiter shortlists (candidate notified)", true);
  await page.getByRole("button", { name: "Schedule interview" }).click();
  await page.getByLabel(/Meeting link/).fill("https://meet.example.com/ba-interview");
  await page.getByRole("button", { name: "Schedule and notify" }).click();
  await page
    .getByText("Interview scheduled. The candidate was notified.")
    .waitFor({ timeout: 10000 });
  check("recruiter schedules an interview", true);
  await page.keyboard.press("Escape");
  await page.goto(APP + "/interviews", { waitUntil: "networkidle" });
  check("interview listed on Interviews page", (await page.getByText(jobTitle).count()) > 0);
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle" });
  const appsStat = await page.getByRole("link", { name: /Applications received/ }).innerText();
  check(
    "recruiter dashboard counts real data",
    /\b1\b/.test(appsStat),
    appsStat.replace(/\n/g, " "),
  );
  await page.screenshot({ path: OUT + "/p-rec-dash.png" });
}

// ---------- Candidate Tracking: recruiter emails the candidate ----------
{
  const { page } = rec;
  await page.goto(APP + "/candidate-tracking", { waitUntil: "networkidle" });
  const row = page.locator("main article").filter({ hasText: jobTitle });
  await row
    .first()
    .waitFor({ timeout: 20000 })
    .catch(() => {});
  check(
    "candidate tracking lists the candidate at Interview scheduled",
    (await row.count()) === 1 && (await row.getByText("Interview scheduled").count()) > 0,
  );
  check(
    "progress tracker shown",
    (await row.getByRole("progressbar", { name: /Interview scheduled/ }).count()) === 1,
  );
  await row.getByRole("button", { name: /^Open / }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: /Emails/ }).click();
  await dialog.getByRole("button", { name: "Send email" }).first().click();
  const form = dialog.getByRole("form", { name: "Write an email" });
  await form.locator("#email-kind").waitFor({ timeout: 10000 });
  await form.locator("#email-kind").selectOption("interview_scheduling");
  const subject = await form.getByLabel("Subject").inputValue();
  check("email template is filled in", subject.includes(jobTitle), subject);
  await form.getByRole("button", { name: "Send email" }).click();
  await dialog
    .getByRole("article", { name: /Message to the candidate/ })
    .first()
    .waitFor({ timeout: 15000 });
  check("recruiter sends an email from the platform", true);
  await page.screenshot({ path: OUT + "/p-tracking-email.png" });
  await page.keyboard.press("Escape");
}

// ---------- Candidate tracks progress ----------
{
  const { page } = cand;
  await page.goto(APP + "/my-applications", { waitUntil: "networkidle" });
  check(
    "candidate sees Interview status",
    (await page.getByText("Interview scheduled", { exact: true }).count()) > 0,
  );
  check(
    "candidate sees interview details",
    (await page.getByText("meet.example.com/ba-interview").count()) > 0,
  );
  check("status history shown", (await page.getByText("Shortlisted").count()) > 0);
  const badge = await page.getByRole("link", { name: /Notifications, \d+ unread/ }).count();
  check("notification badge shows unread updates", badge > 0);
  await page.goto(APP + "/my-tracking", { waitUntil: "networkidle" });
  const card = page.getByRole("article", { name: jobTitle });
  check(
    "candidate tracking page shows the same stage",
    (await card.getByRole("progressbar", { name: /Interview scheduled/ }).count()) === 1,
  );
  check("candidate sees the new message", (await card.getByText(/1 new message/).count()) === 1);
  check(
    "candidate sees the recruiter's email",
    (await card.getByText(/Your interview for/).count()) > 0,
  );
  check(
    "candidate does not see the analysis",
    (await card.getByText(/Keyword analysis|AI analysis/).count()) === 0,
  );
  await card
    .getByLabel("Reply to the recruiter")
    .fill("Thank you. I'm not available on Monday, could we reschedule to another date?");
  await card.getByRole("button", { name: "Send reply" }).click();
  await page.getByText("Reply sent to the recruiter").waitFor({ timeout: 10000 });
  check("candidate replies in the platform", true);
  await page.screenshot({ path: OUT + "/p-my-tracking.png" });
  await page.goto(APP + "/notifications", { waitUntil: "networkidle" });
  check(
    "notifications list the updates",
    (await page.getByText(/Interview scheduled/).count()) > 0,
  );
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle" });
  const shortlisted = await page
    .getByRole("link", { name: /Shortlisted/ })
    .first()
    .innerText();
  check(
    "candidate dashboard stats update",
    /\b1\b/.test(shortlisted),
    shortlisted.replace(/\n/g, " "),
  );
  await page.screenshot({ path: OUT + "/p-cand-apps.png" });
}

// ---------- Recruiter acts on the reply; the candidate sees the change ----------
{
  const { page } = rec;
  await page.goto(APP + "/candidate-tracking", { waitUntil: "networkidle" });
  const row = page.locator("main article").filter({ hasText: jobTitle });
  check(
    "reply needing action is flagged",
    (await row.getByText(/Reply needs action|Suggested update/).count()) > 0,
  );
  await row.getByRole("button", { name: /^Open / }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: /Emails/ }).click();
  await dialog
    .getByText("Asked for a different interview date")
    .first()
    .waitFor({ timeout: 10000 });
  check("reply is analysed (different date requested)", true);
  await dialog.locator("#track-stage").selectOption("offer_sent");
  await dialog.getByLabel("Note (optional)").fill("Offer approved by hiring manager");
  await dialog.getByRole("button", { name: "Update stage" }).click();
  await page.getByText(/Moved to Offer sent/).waitFor({ timeout: 10000 });
  await dialog.getByRole("tab", { name: "History" }).click();
  check(
    "stage history records who, when and the note",
    (await dialog.getByText("Offer approved by hiring manager").count()) === 1 &&
      (await dialog.getByText(/by e2e_rec/).count()) > 0,
  );
  await page.keyboard.press("Escape");

  await page.goto(APP + "/organization", { waitUntil: "networkidle" });
  check(
    "organisation workspace lists its recruiters",
    (await page.getByText("e2e_rec", { exact: true }).count()) === 1 &&
      (await page.getByText(/@example\.com address/).count()) === 1,
  );
}
{
  const { page } = cand;
  await page.goto(APP + "/my-tracking", { waitUntil: "networkidle" });
  check(
    "candidate sees the recruiter's update",
    (await page
      .getByRole("article", { name: jobTitle })
      .getByRole("progressbar", { name: /Offer sent/ })
      .count()) === 1,
  );
  check(
    "candidate cannot change the stage",
    (await page.getByRole("button", { name: "Update stage" }).count()) === 0,
  );
}

// ---------- Browse Candidates: internal tab (registered candidates) ----------
{
  const { page } = rec;
  await page.goto(APP + "/browse-candidates", { waitUntil: "networkidle" });
  check(
    "recruiter sidebar has Browse Candidates",
    (await page.locator("aside").getByRole("link", { name: "Browse Candidates" }).count()) === 1,
  );
  await page.getByLabel("Search candidates").fill("Senior Business Analyst");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByText("Looking for: Senior Business Analyst").first().waitFor({ timeout: 10000 });
  const card = page.locator("article").filter({ hasText: "Looking for: Senior Business Analyst" });
  check(
    "recruiter sees the candidate's job status",
    (await card.getByText("Open to work").count()) > 0,
  );
  await page.getByRole("combobox", { name: "Job status" }).click();
  await page.getByRole("option", { name: /Available \(hide hired/ }).click();
  await card
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {});
  check("Available filter keeps open-to-work candidates", (await card.count()) > 0);
  check(
    "internal tab shows the registered candidate with role and availability",
    (await card.getByText("Within 2 weeks").count()) > 0,
  );
  check(
    "internal candidate card offers the resume",
    (await card.first().getByRole("button", { name: "Resume" }).count()) === 1,
  );
  await page.getByRole("combobox", { name: "Evaluate against one of your jobs" }).click();
  await page.getByRole("option", { name: jobTitle }).click();
  const ranked = await page
    .getByText(/Fit \d+\/100/)
    .first()
    .waitFor({ timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  check(
    "candidates are ranked against a job",
    ranked && (await page.getByText(/best fit first/).count()) === 1,
  );
  await card.first().getByRole("button", { name: "View profile" }).click();
  await page.getByRole("dialog").getByText("Applied to your jobs").waitFor({ timeout: 10000 });
  check("candidate profile dialog shows applications to my jobs", true);
  await page.keyboard.press("Escape");
  await page.screenshot({ path: OUT + "/p-browse-candidates.png" });
}

// ---------- External search (live GitHub, no fabricated data) ----------
{
  const { page } = rec;
  await page.goto(APP + "/external-search", { waitUntil: "networkidle" });
  check(
    "old external search link opens the External tab",
    page.url().includes("/browse-candidates") && page.url().includes("tab=external"),
    page.url(),
  );
  check(
    "GitHub is the connected source for recruiters",
    (await page
      .getByRole("button", { name: /GitHub/ })
      .getByText("Connected")
      .count()) === 1,
  );
  check(
    "only GitHub is offered as an external source",
    (await page.getByText("People Data Labs").count()) === 0,
  );
  await page
    .getByRole("button", { name: /GitHub/ })
    .first()
    .click();
  await page.getByLabel("Job title").fill("developer");
  await page.getByLabel("Skills (comma separated)").fill("Python");
  await page.getByLabel("Location").fill("Chennai");
  await page.getByLabel("Only people open to work (marked hireable)").check();
  await page.getByRole("button", { name: /Search GitHub/ }).click();
  await page
    .waitForFunction(
      () =>
        /Showing \d+ of|No external candidates|rate limit|could not/i.test(document.body.innerText),
      null,
      { timeout: 60000 },
    )
    .catch(() => {});
  const text = await page.locator("main").innerText();
  const live = /Showing \d+ of/.test(text);
  const limited = /rate limit/i.test(text);
  check(
    "GitHub external search returns live results (or a clear rate-limit message)",
    live || limited,
    live ? (text.match(/Showing \d+ of [\d,]+/) || [""])[0] : "rate limited",
  );
  if (live) {
    check(
      "results labelled with their source",
      (await page.getByText("Source: GitHub").count()) > 0,
    );
    check(
      "open-to-work filter applied",
      (await page.getByText("Open to work", { exact: true }).count()) ===
        (await page.getByText("Source: GitHub").count()),
    );
    check(
      "skills come from repositories",
      (await page.locator("article").first().locator(".flex.flex-wrap.gap-1\\.5 span").count()) > 0,
    );
  }
  await page
    .waitForFunction(
      () => {
        const imgs = [...document.querySelectorAll("article img")];
        return (
          !imgs.length ||
          imgs.filter((i) => i.complete && i.naturalWidth > 0).length / imgs.length >= 0.8
        );
      },
      null,
      { timeout: 15000 },
    )
    .catch(() => {});
  const photos = await page
    .locator("article img")
    .evaluateAll((imgs) =>
      imgs.length
        ? imgs.filter((img) => img.complete && img.naturalWidth > 0).length / imgs.length
        : 1,
    );
  check("profile photos load", photos >= 0.8, `${Math.round(photos * 100)}% loaded`);
  await page.screenshot({ path: OUT + "/p-external.png" });
}

// ---------- Admin monitors and manages ----------
const adm = await session("e2e_admin");
{
  const { page } = adm;
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle" });
  await page.getByText("Registered candidates").waitFor({ timeout: 15000 });
  check("admin dashboard loads platform stats", true);
  await page.screenshot({ path: OUT + "/p-admin-dash.png" });
  await page.goto(APP + "/admin-candidates", { waitUntil: "networkidle" });
  check("admin sees the new candidate", (await page.getByText(candName).count()) > 0);
  await page.goto(APP + "/admin-settings", { waitUntil: "networkidle" });
  await page.getByLabel("Announcement").fill("Campus hiring drive on Friday");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByText("Platform settings saved").waitFor({ timeout: 10000 });
  // getByText ignores input values, so a match is the banner above the page, not the form field.
  const banner = await page
    .getByText("Campus hiring drive on Friday", { exact: true })
    .first()
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle" });
  const onOtherPages = await page
    .getByText("Campus hiring drive on Friday", { exact: true })
    .first()
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  await page.screenshot({ path: OUT + "/p-banner.png" });
  check("announcement banner appears on every page", banner && onOtherPages);
  await page.goto(APP + "/activity-logs", { waitUntil: "networkidle" });
  check(
    "activity log records the workflow",
    (await page.getByText(/Applied for|Posted/).count()) > 0,
  );
  await page.goto(APP + "/admin-integrations", { waitUntil: "networkidle" });
  check(
    "integrations page lists providers and external search usage",
    (await page.getByText("Recent external candidate searches").count()) > 0,
  );
  const main = page.locator("main");
  const boardCards = await Promise.all(
    ["Himalayas", "Remotive", "Jobicy", "Arbeitnow", "Adzuna"].map((name) =>
      main.getByRole("article", { name, exact: true }).count(),
    ),
  );
  check(
    "each job board is its own card",
    boardCards.every((count) => count === 1) && (await main.getByRole("article").count()) >= 9,
    boardCards.join(","),
  );
  check(
    "keyless boards show no key fields",
    (await main
      .getByRole("article", { name: "Remotive", exact: true })
      .getByText("No API key needed.", { exact: true })
      .count()) === 1 &&
      (await main
        .getByRole("article", { name: "Remotive", exact: true })
        .getByText(/Required keys|Optional keys/)
        .count()) === 0,
  );
  const tokenText = await main.getByRole("article", { name: "GitHub", exact: true }).innerText();
  check(
    "GitHub token is masked",
    /GITHUB_TOKEN[\s\S]*••••••••/.test(tokenText) && !/github_pat_/.test(tokenText),
  );
  check(
    "job-search country is editable",
    (await page.getByRole("combobox", { name: /Default job-search country/ }).count()) === 1,
  );
  const remotive = main.getByRole("article", { name: "Remotive", exact: true });
  await remotive.getByRole("switch").click();
  await remotive.getByText("Turned off").waitFor({ timeout: 10000 });
  await remotive.getByRole("switch").click();
  await remotive
    .getByText(/Configured|Connected/)
    .first()
    .waitFor({ timeout: 10000 });
  check("admin turns a job board off and on again", true);
  await main.getByRole("button", { name: "Test GitHub" }).click();
  await main
    .getByRole("article", { name: "GitHub", exact: true })
    .getByRole("status")
    .waitFor({ timeout: 20000 });
  const testText = await main
    .getByRole("article", { name: "GitHub", exact: true })
    .getByRole("status")
    .innerText();
  check("GitHub connection test runs live", /Connected|rate|reached/i.test(testText), testText);
  await page.screenshot({ path: OUT + "/p-admin-integrations.png", fullPage: true });
}

// Clear the announcement again.
await fetch(API + "/portal/admin/settings/", {
  method: "PUT",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Token " + (await login("e2e_admin")).token,
  },
  body: JSON.stringify({ announcement: "" }),
});

// ---------- New features ----------
{
  const { page } = cand;
  await page.goto(APP + "/browse-jobs", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Saved jobs", exact: true }).click();
  await page.getByText("No saved jobs").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Saved jobs", exact: true }).click();
  await page.getByRole("button", { name: new RegExp("^Save " + jobTitle) }).click();
  await page.getByText(/Saved\. Find it/).waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Saved jobs", exact: true }).click();
  await page.waitForTimeout(800);
  check(
    "candidate saves a job and sees it under Saved jobs",
    (await page.getByRole("heading", { name: jobTitle }).count()) === 1,
  );

  // Live jobs from the free job boards (real network calls).
  await page.goto(APP + "/browse-jobs?tab=live", { waitUntil: "networkidle" });
  await page
    .waitForFunction(
      () => /live jobs? for|No live jobs match|could not be reached/i.test(document.body.innerText),
      null,
      {
        timeout: 60000,
      },
    )
    .catch(() => {});
  const liveText = await page.locator("main").innerText();
  const liveCount = (liveText.match(/(\d+) live jobs? for/) || [])[1];
  check(
    "live job boards return listings",
    Number(liveCount) > 0,
    liveText.match(/\d+ live jobs? for [^\n]+/)?.[0],
  );
  check(
    "each board's status is shown",
    (await page.getByRole("list", { name: "Job board status" }).getByRole("listitem").count()) ===
      5,
  );
  if (Number(liveCount) > 0) {
    const apply = page
      .locator("main article")
      .first()
      .getByRole("link", { name: /Apply now/ });
    const href = (await apply.getAttribute("href")) || "";
    check(
      "Apply now opens the job on the board's site",
      /^https?:\/\//.test(href) && (await apply.getAttribute("target")) === "_blank",
      href.slice(0, 60),
    );
    check(
      "remote and location-specific roles are labelled",
      /Remote · |On site · |Hybrid · /.test(liveText),
    );
    await page
      .locator("main article")
      .first()
      .getByRole("button", { name: /^Save / })
      .click();
    await page.getByText(/Saved\. Find it/).waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /Saved jobs/ }).click();
    await page.waitForTimeout(500);
    check(
      "live job is bookmarked under Saved jobs",
      (await page.locator("main article").count()) === 1,
    );
    await page.getByRole("button", { name: /Saved jobs/ }).click();
    await page.getByRole("combobox", { name: "Sort by" }).click();
    await page.getByRole("option", { name: "Newest first" }).click();
    await page.waitForTimeout(1500);
    check("newest-first sort keeps listings", (await page.locator("main article").count()) > 0);
  }
  await page.screenshot({ path: OUT + "/p-live-jobs.png" });

  await page.goto(APP + "/my-applications", { waitUntil: "networkidle" });
  const [ics] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }),
    page.getByRole("button", { name: "Add to calendar" }).first().click(),
  ]);
  check(
    "candidate downloads the interview calendar invite",
    ics.suggestedFilename().endsWith(".ics"),
    ics.suggestedFilename(),
  );

  await page.goto(APP + "/profile", { waitUntil: "networkidle" });
  const chips = await page.getByRole("list", { name: "Still missing" }).getByRole("button").count();
  check("profile checklist links to missing items", chips > 0, `${chips} items`);

  await page.goto(APP + "/dashboard", { waitUntil: "networkidle" });
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search pages" }).fill("my resumes");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/my-resumes/, { timeout: 10000 }).catch(() => {});
  check("Ctrl+K command palette navigates", page.url().endsWith("/my-resumes"), page.url());

  await page.goto(APP + "/this-page-does-not-exist", { waitUntil: "networkidle" });
  check("branded 404 page", (await page.getByText("This page missed the target").count()) === 1);
}
{
  const { page } = rec;
  await page.goto(APP + "/manage-jobs", { waitUntil: "networkidle" });
  await page.locator("main").getByRole("link", { name: "Pipeline" }).first().click();
  await page.waitForURL(/\/pipeline/, { timeout: 10000 });
  // The candidate was moved to Offer sent from Candidate Tracking earlier.
  const offerColumn = page.getByRole("region", { name: /^Offer sent, 1 candidates/ });
  await offerColumn.waitFor({ timeout: 15000 }).catch(() => {});
  check("pipeline shows the candidate in the Offer sent column", (await offerColumn.count()) === 1);
  check(
    "pipeline has a column for every stage",
    (await page.getByRole("region", { name: /candidates/ }).count()) === 13,
  );
  await page.screenshot({ path: OUT + "/p-pipeline.png" });
  await page
    .getByLabel(/^Move .* to$/)
    .first()
    .selectOption("offer_accepted");
  await page.getByText(/moved to Offer accepted/).waitFor({ timeout: 10000 });
  check(
    "pipeline moves a candidate (keyboard-accessible menu)",
    (await page.getByRole("region", { name: /^Offer accepted, 1 candidates/ }).count()) === 1,
  );

  await page.goto(APP + "/applications", { waitUntil: "networkidle" });
  await page.getByRole("checkbox", { name: "Select all on this page" }).check();
  check(
    "bulk action bar appears",
    await page.getByRole("toolbar", { name: "Bulk actions" }).isVisible(),
  );
  await page.getByRole("button", { name: "Clear" }).click();
  const [xlsx] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }),
    page.getByRole("button", { name: "Export to Excel" }).click(),
  ]);
  check(
    "applicants export to Excel",
    xlsx.suggestedFilename().endsWith(".xlsx"),
    xlsx.suggestedFilename(),
  );

  await page.goto(APP + "/interviews?when=", { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "All" }).click();
  await page.waitForTimeout(800);
  check(
    "interviews page offers calendar and reschedule",
    (await page.getByRole("button", { name: "Reschedule" }).count()) > 0,
  );
}
{
  const { page } = adm;
  await page.goto(APP + "/admin-candidates", { waitUntil: "networkidle" });
  await page
    .locator("tbody tr")
    .filter({ hasText: candName })
    .locator("td")
    .first()
    .getByRole("button")
    .click();
  const drawer = await page
    .getByRole("heading", { name: "Recent activity" })
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  await page.screenshot({ path: OUT + "/p-drawer.png" });
  check("admin opens a user's detail drawer", drawer);
  await page.keyboard.press("Escape");
  const [csv] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }),
    page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  check(
    "admin exports users to CSV",
    csv.suggestedFilename().endsWith(".csv"),
    csv.suggestedFilename(),
  );
  await page.goto(APP + "/activity-logs", { waitUntil: "networkidle" });
  const [logs] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }),
    page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  check(
    "admin exports the activity log",
    logs.suggestedFilename().endsWith(".csv"),
    logs.suggestedFilename(),
  );
}

// ---------- Every sidebar page, every role ----------
await crawl(cand.page, cand.errors, "candidate");
await crawl(rec.page, rec.errors, "recruiter");
await crawl(adm.page, adm.errors, "admin");

// Role isolation in the UI
await cand.page.goto(APP + "/admin-candidates", { waitUntil: "networkidle" });
check(
  "candidate blocked from admin pages",
  (await cand.page.getByText("Administrator access required").count()) === 1,
);
await rec.page.goto(APP + "/browse-jobs", { waitUntil: "networkidle" });
check(
  "recruiter blocked from candidate pages",
  (await rec.page.getByText("Candidate feature").count()) === 1,
);

// Mobile: sidebar becomes the top-bar menu
{
  const { page } = rec;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Open menu" }).click();
  check(
    "mobile menu shows the portal navigation",
    await page.getByRole("link", { name: "Post a Job" }).first().isVisible(),
  );
  check(
    "no horizontal scroll on mobile",
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await page.screenshot({ path: OUT + "/p-mobile.png" });
}

check("no JS errors (candidate)", cand.errors.length === 0, cand.errors.join(" | "));
check("no JS errors (recruiter)", rec.errors.length === 0, rec.errors.join(" | "));
check("no JS errors (admin)", adm.errors.length === 0, adm.errors.join(" | "));
console.log(
  results.every(Boolean) ? "ALL PASSED" : `SOME FAILED (${results.filter((r) => !r).length})`,
);
await browser.close();
