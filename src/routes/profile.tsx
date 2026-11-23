import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import { useLoad } from "@/components/portal/hooks";
import { FilterSelect } from "@/components/recruiting/widgets";
import {
  AVAILABILITY,
  EMPLOYMENT_TYPES,
  JOB_STATUS,
  portalApi,
  WORK_MODES,
  type CandidateProfile,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/profile")({
  component: () => (
    <RoleGate require="candidate">
      <ProfilePage />
    </RoleGate>
  ),
});

type Education = CandidateProfile["education"][number];
type Experience = CandidateProfile["experience"][number];
const NEW_EDUCATION: Education = { degree: "", institution: "", year: "", score: "" };
const NEW_EXPERIENCE: Experience = { title: "", company: "", start: "", end: "", description: "" };

function Field({
  id,
  label,
  children,
  hint,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const FIELD_FOR: Record<string, string> = {
  "job status": "p-job-status",
  "full name": "p-name",
  headline: "p-headline",
  "phone number": "p-phone",
  location: "p-location",
  "about you": "p-about",
  skills: "p-skills",
  education: "education-section",
  "work experience": "experience-section",
};

function focusField(item: string) {
  const element = document.getElementById(FIELD_FOR[item] ?? "");
  if (!element) return;
  element.scrollIntoView({ behavior: "smooth", block: "center" });
  const control = element.matches("input, textarea") ? element : element.querySelector("button");
  (control as HTMLElement | null)?.focus({ preventScroll: true });
}

function ProfilePage() {
  const { data, error, loading, reload, setData } = useLoad(() => portalApi.profile(), []);
  const [form, setForm] = useState<CandidateProfile | null>(null);
  const [skills, setSkills] = useState("");
  const [certifications, setCertifications] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) {
      setForm(data);
      setSkills(data.skills.join(", "));
      setCertifications((data.certifications ?? []).join(", "));
    }
  }, [data]);

  if (error) return <ErrorNote message={error} onRetry={() => void reload()} />;
  if (loading || !form || !data) {
    return (
      <PageShell
        eyebrow="Candidate Portal"
        title="My profile"
        description="Loading your profile..."
      >
        <LoadingRows rows={5} />
      </PageShell>
    );
  }

  const set = <K extends keyof CandidateProfile>(key: K, value: CandidateProfile[K]) =>
    setForm({ ...form, [key]: value });

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const saved = await portalApi.saveProfile({
        full_name: form.full_name,
        headline: form.headline,
        preferred_role: form.preferred_role,
        availability: form.availability,
        job_status: form.job_status ?? "",
        preferred_work_mode: form.preferred_work_mode ?? "",
        preferred_employment_type: form.preferred_employment_type ?? "",
        preferred_locations: form.preferred_locations ?? "",
        certifications: certifications
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        phone: form.phone,
        location: form.location,
        about: form.about,
        skills: skills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        education: form.education,
        experience: form.experience,
        links: form.links,
        years_experience: Number(form.years_experience) || 0,
        contact_visible: form.contact_visible,
      });
      setData(saved);
      toast.success("Profile saved");
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not save your profile."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell
      eyebrow="Candidate Portal"
      title="My profile"
      description="Recruiters see this alongside your resume when you apply and in candidate search."
    >
      <section className="toon p-5" aria-label="Profile completion">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-semibold">Profile {data.completion}% complete</p>
        </div>
        {data.missing.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Still missing">
            {data.missing.map((item) => (
              <li key={item}>
                {item === "a resume" ? (
                  <Link
                    to="/my-resumes"
                    className="inline-flex rounded-full border border-dashed border-primary/50 px-3 py-1 text-xs font-medium text-primary hover:bg-primary/5"
                  >
                    + Upload a resume
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => focusField(item)}
                    className="inline-flex rounded-full border border-dashed border-primary/50 px-3 py-1 text-xs font-medium text-primary hover:bg-primary/5"
                  >
                    + Add {item}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Progress value={data.completion} className="mt-3" aria-label="Profile completion" />
      </section>

      <form onSubmit={save} className="space-y-6">
        <section className="toon space-y-3 p-5" aria-labelledby="job-status-heading">
          <div>
            <h2 id="job-status-heading" className="font-display text-lg font-bold">
              Job status
            </h2>
            <p className="text-sm text-muted-foreground">
              Tell recruiters whether you are looking. Recruiters can hide people who are hired or
              not looking, so keep it up to date.
              {form.job_status_updated_at &&
                ` Last changed ${new Date(form.job_status_updated_at).toLocaleDateString()}.`}
            </p>
          </div>
          <div
            id="p-job-status"
            role="radiogroup"
            aria-labelledby="job-status-heading"
            className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
          >
            {JOB_STATUS.map((option) => {
              const selected = form.job_status === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => set("job_status", option.value)}
                  className={cn(
                    "rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-primary bg-primary/10"
                      : "border-border hover:border-primary/50",
                  )}
                >
                  <span className="block text-sm font-semibold">{option.label}</span>
                  <span className="block text-xs text-muted-foreground">{option.hint}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="toon space-y-4 p-5">
          <h2 className="font-display text-lg font-bold">Personal and contact information</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="p-name" label="Full name">
              <Input
                id="p-name"
                value={form.full_name}
                maxLength={150}
                onChange={(e) => set("full_name", e.target.value)}
              />
            </Field>
            <Field
              id="p-headline"
              label="Headline"
              hint="For example: Business analyst, 8 years in banking"
            >
              <Input
                id="p-headline"
                value={form.headline}
                maxLength={150}
                onChange={(e) => set("headline", e.target.value)}
              />
            </Field>
            <Field
              id="p-role"
              label="Preferred role"
              hint="The job you want next. Recruiters can search for it."
            >
              <Input
                id="p-role"
                value={form.preferred_role ?? ""}
                maxLength={150}
                placeholder="e.g. Senior Business Analyst"
                onChange={(e) => set("preferred_role", e.target.value)}
              />
            </Field>
            <FilterSelect
              formLabel
              id="p-availability"
              label="Availability"
              value={form.availability ?? ""}
              allLabel="Not specified"
              options={AVAILABILITY}
              onChange={(value) => set("availability", value as CandidateProfile["availability"])}
            />
            <FilterSelect
              formLabel
              id="p-work-mode"
              label="Preferred way of working"
              value={form.preferred_work_mode ?? ""}
              allLabel="Any"
              options={WORK_MODES}
              onChange={(value) =>
                set("preferred_work_mode", value as CandidateProfile["preferred_work_mode"])
              }
            />
            <FilterSelect
              formLabel
              id="p-employment-type"
              label="Preferred employment type"
              value={form.preferred_employment_type ?? ""}
              allLabel="Any"
              options={EMPLOYMENT_TYPES}
              onChange={(value) =>
                set(
                  "preferred_employment_type",
                  value as CandidateProfile["preferred_employment_type"],
                )
              }
            />
            <Field
              id="p-pref-locations"
              label="Preferred locations"
              hint="Cities or regions you would work in, separated by commas."
            >
              <Input
                id="p-pref-locations"
                value={form.preferred_locations ?? ""}
                maxLength={200}
                placeholder="e.g. Chennai, Bengaluru, Remote"
                onChange={(e) => set("preferred_locations", e.target.value)}
              />
            </Field>
            <Field
              id="p-certifications"
              label="Certifications"
              hint="Separate with commas, for example SHRM-CP, Google Ads, AWS Cloud Practitioner."
            >
              <Input
                id="p-certifications"
                value={certifications}
                onChange={(e) => setCertifications(e.target.value)}
              />
            </Field>
            <Field id="p-email" label="Email" hint="Change it in Settings.">
              <Input id="p-email" value={form.email} disabled />
            </Field>
            <Field id="p-phone" label="Phone">
              <Input
                id="p-phone"
                value={form.phone}
                maxLength={30}
                onChange={(e) => set("phone", e.target.value)}
              />
            </Field>
            <Field id="p-location" label="Location">
              <Input
                id="p-location"
                value={form.location}
                maxLength={150}
                onChange={(e) => set("location", e.target.value)}
              />
            </Field>
            <Field id="p-years" label="Total experience (years)">
              <Input
                id="p-years"
                type="number"
                min={0}
                max={60}
                step="0.5"
                value={form.years_experience}
                onChange={(e) => set("years_experience", Number(e.target.value))}
              />
            </Field>
          </div>
          <Field id="p-about" label="About you">
            <Textarea
              id="p-about"
              rows={4}
              value={form.about}
              onChange={(e) => set("about", e.target.value)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            {(["linkedin", "github", "portfolio"] as const).map((key) => (
              <Field
                key={key}
                id={`p-${key}`}
                label={key === "linkedin" ? "LinkedIn" : key === "github" ? "GitHub" : "Portfolio"}
              >
                <Input
                  id={`p-${key}`}
                  value={form.links[key] ?? ""}
                  placeholder="https://"
                  onChange={(e) => set("links", { ...form.links, [key]: e.target.value })}
                />
              </Field>
            ))}
          </div>
          <div className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
            <Checkbox
              id="p-contact-visible"
              checked={form.contact_visible}
              onChange={(e) => set("contact_visible", e.target.checked)}
              aria-describedby="privacy-hint"
            />
            <span>
              <label htmlFor="p-contact-visible" className="font-medium">
                Let recruiters see my email and phone number
              </label>
              <span id="privacy-hint" className="block text-muted-foreground">
                When off, recruiters see your profile and resume but not your contact details.
              </span>
            </span>
          </div>
        </section>

        <section className="toon space-y-4 p-5">
          <h2 className="font-display text-lg font-bold">Technical and professional skills</h2>
          <Field id="p-skills" label="Skills" hint="Separate skills with commas.">
            <Textarea
              id="p-skills"
              rows={2}
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
            />
          </Field>
        </section>

        <EntryList
          sectionId="education-section"
          title="Educational qualifications"
          items={form.education}
          empty={NEW_EDUCATION}
          onChange={(items) => set("education", items)}
          fields={[
            ["degree", "Degree or course"],
            ["institution", "Institution"],
            ["year", "Year"],
            ["score", "Grade or score"],
          ]}
        />
        <EntryList
          sectionId="experience-section"
          title="Work experience"
          items={form.experience}
          empty={NEW_EXPERIENCE}
          onChange={(items) => set("experience", items)}
          fields={[
            ["title", "Job title"],
            ["company", "Company"],
            ["start", "From"],
            ["end", "To (or Present)"],
          ]}
          longField={["description", "What you did"]}
        />

        <div className="sticky bottom-4 flex justify-end">
          <Button type="submit" size="lg" disabled={saving} className="shadow-lg">
            {saving ? <Loader2 className="animate-spin" /> : <Save />}
            Save profile
          </Button>
        </div>
      </form>
    </PageShell>
  );
}

function EntryList<T extends Record<string, string>>({
  sectionId,
  title,
  items,
  empty,
  fields,
  longField,
  onChange,
}: {
  sectionId: string;
  title: string;
  items: T[];
  empty: T;
  fields: Array<[keyof T & string, string]>;
  longField?: [keyof T & string, string];
  onChange: (items: T[]) => void;
}) {
  const update = (index: number, key: keyof T & string, value: string) =>
    onChange(items.map((item, i) => (i === index ? { ...item, [key]: value } : item)));
  return (
    <section id={sectionId} className="toon space-y-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">{title}</h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...items, { ...empty }])}
          disabled={items.length >= 20}
        >
          <Plus /> Add
        </Button>
      </div>
      {items.length === 0 && <p className="text-sm text-muted-foreground">Nothing added yet.</p>}
      {items.map((item, index) => (
        <fieldset key={index} className="space-y-3 rounded-lg border border-border p-4">
          <legend className="sr-only">
            {title} {index + 1}
          </legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {fields.map(([key, label]) => (
              <div key={key} className="space-y-1">
                <Label
                  htmlFor={`${title}-${index}-${key}`}
                  className="text-xs text-muted-foreground"
                >
                  {label}
                </Label>
                <Input
                  id={`${title}-${index}-${key}`}
                  value={item[key] ?? ""}
                  maxLength={500}
                  onChange={(e) => update(index, key, e.target.value)}
                />
              </div>
            ))}
          </div>
          {longField && (
            <div className="space-y-1">
              <Label
                htmlFor={`${title}-${index}-${longField[0]}`}
                className="text-xs text-muted-foreground"
              >
                {longField[1]}
              </Label>
              <Textarea
                id={`${title}-${index}-${longField[0]}`}
                rows={2}
                maxLength={500}
                value={item[longField[0]] ?? ""}
                onChange={(e) => update(index, longField[0], e.target.value)}
              />
            </div>
          )}
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            >
              <Trash2 /> Remove
            </Button>
          </div>
        </fieldset>
      ))}
    </section>
  );
}
