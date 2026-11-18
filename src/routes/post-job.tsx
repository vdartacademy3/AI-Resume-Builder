import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import {
  EMPLOYMENT_TYPES,
  portalApi,
  WORK_MODES,
  type JobInput,
  type JobPost,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import axios from "axios";

export const Route = createFileRoute("/post-job")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search.id === "string" || typeof search.id === "number" ? { id: String(search.id) } : {},
  component: () => (
    <RoleGate require="recruiter">
      <PostJob />
    </RoleGate>
  ),
});

interface FormState {
  title: string;
  company: string;
  description: string;
  location: string;
  employment_type: string;
  work_mode: string;
  salary_min: string;
  salary_max: string;
  salary_currency: string;
  experience_min: string;
  experience_max: string;
  qualifications: string;
  skills: string;
  eligibility: string;
  openings: string;
  closes_on: string;
}

const EMPTY: FormState = {
  title: "",
  company: "",
  description: "",
  location: "",
  employment_type: "full_time",
  work_mode: "onsite",
  salary_min: "",
  salary_max: "",
  salary_currency: "INR",
  experience_min: "0",
  experience_max: "",
  qualifications: "",
  skills: "",
  eligibility: "",
  openings: "1",
  closes_on: "",
};

function fromJob(job: JobPost): FormState {
  const text = (value: number | null) =>
    value === null || value === undefined ? "" : String(value);
  return {
    title: job.title,
    company: job.company,
    description: job.description,
    location: job.location,
    employment_type: job.employment_type,
    work_mode: job.work_mode,
    salary_min: text(job.salary_min),
    salary_max: text(job.salary_max),
    salary_currency: job.salary_currency,
    experience_min: String(job.experience_min ?? 0),
    experience_max: text(job.experience_max),
    qualifications: job.qualifications,
    skills: job.skills.join(", "),
    eligibility: job.eligibility,
    openings: String(job.openings),
    closes_on: job.closes_on ?? "",
  };
}

function toInput(form: FormState): JobInput {
  const number = (value: string) => (value.trim() === "" ? null : Number(value));
  return {
    title: form.title.trim(),
    company: form.company.trim(),
    description: form.description.trim(),
    location: form.location.trim(),
    employment_type: form.employment_type as JobInput["employment_type"],
    work_mode: form.work_mode as JobInput["work_mode"],
    salary_min: number(form.salary_min),
    salary_max: number(form.salary_max),
    salary_currency: form.salary_currency.trim().toUpperCase() || "INR",
    experience_min: Number(form.experience_min) || 0,
    experience_max: number(form.experience_max),
    qualifications: form.qualifications.trim(),
    skills: form.skills
      .split(",")
      .map((skill) => skill.trim())
      .filter(Boolean),
    eligibility: form.eligibility.trim(),
    openings: Math.max(1, Number(form.openings) || 1),
    closes_on: form.closes_on || null,
  };
}

function fieldErrors(error: unknown): Record<string, string> {
  if (
    !axios.isAxiosError(error) ||
    !error.response?.data ||
    typeof error.response.data !== "object"
  )
    return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(error.response.data as Record<string, unknown>)) {
    if (Array.isArray(value)) result[key] = value.map(String).join(" ");
  }
  return result;
}

function PostJob() {
  const { id } = Route.useSearch();
  const navigate = useNavigate();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [loading, setLoading] = useState(Boolean(id));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<JobPost["status"]>("open");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<"open" | "draft" | null>(null);

  useEffect(() => {
    if (!id) {
      setForm(EMPTY);
      return;
    }
    setLoading(true);
    portalApi
      .job(id)
      .then((job) => {
        setForm(fromJob(job));
        setStatus(job.status);
      })
      .catch((problem) => setLoadError(getApiErrorMessage(problem, "Could not load this job.")))
      .finally(() => setLoading(false));
  }, [id]);

  const set = (key: keyof FormState) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (publish: "open" | "draft") => {
    const next: Record<string, string> = {};
    if (form.title.trim().length < 3) next.title = "Enter a job title of at least 3 characters.";
    if (!form.company.trim()) next.company = "Enter the company name.";
    if (form.description.trim().length < 30)
      next.description = "Describe the role in at least 30 characters.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(publish);
    try {
      // Drafts stay drafts until published; editing an open or closed post keeps its status.
      const nextStatus: JobPost["status"] =
        publish === "draft" ? "draft" : id && status !== "draft" ? status : "open";
      const data = { ...toInput(form), status: nextStatus };
      const job = id
        ? await portalApi.updateJob(Number(id), data)
        : await portalApi.createJob(data);
      toast.success(
        id
          ? "Job updated"
          : publish === "open"
            ? "Job published. Candidates can see it now."
            : "Draft saved",
      );
      void navigate({ to: "/manage-jobs", search: { status: undefined, job: String(job.id) } });
    } catch (problem) {
      const fields = fieldErrors(problem);
      setErrors(fields);
      toast.error(
        Object.keys(fields).length
          ? "Please fix the highlighted fields."
          : getApiErrorMessage(problem, "Could not save the job."),
      );
    } finally {
      setSaving(null);
    }
  };

  const textField = (
    key: keyof FormState,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`job-${key}`}>{label}</Label>
      <Input
        id={`job-${key}`}
        value={form[key]}
        onChange={(e) => set(key)(e.target.value)}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? `job-${key}-error` : undefined}
        {...props}
      />
      {errors[key] && (
        <p id={`job-${key}-error`} className="text-xs text-destructive">
          {errors[key]}
        </p>
      )}
    </div>
  );

  const areaField = (key: keyof FormState, label: string, rows: number, hint?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`job-${key}`}>{label}</Label>
      <Textarea
        id={`job-${key}`}
        rows={rows}
        value={form[key]}
        onChange={(e) => set(key)(e.target.value)}
        aria-invalid={errors[key] ? true : undefined}
      />
      {errors[key] ? (
        <p className="text-xs text-destructive">{errors[key]}</p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );

  const choice = (
    key: "employment_type" | "work_mode",
    label: string,
    options: Array<{ value: string; label: string }>,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`job-${key}`}>{label}</Label>
      <Select value={form[key]} onValueChange={set(key)}>
        <SelectTrigger id={`job-${key}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  if (loadError) return <ErrorNote message={loadError} />;

  return (
    <PageShell
      eyebrow="Recruiter Portal"
      title={id ? "Edit job post" : "Post a job"}
      description="Published posts appear in every candidate's Browse Jobs page straight away."
    >
      {loading ? (
        <LoadingRows rows={5} />
      ) : (
        <form
          className="space-y-6"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit("open");
          }}
        >
          <section className="toon space-y-4 p-5">
            <h2 className="font-display text-lg font-bold">The role</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {textField("title", "Job title", {
                maxLength: 150,
                placeholder: "e.g. Senior Business Analyst",
              })}
              {textField("company", "Company", { maxLength: 150 })}
              {textField("location", "Location", { maxLength: 150, placeholder: "e.g. Chennai" })}
              {textField("openings", "Number of openings", { type: "number", min: 1 })}
              {choice("employment_type", "Employment type", EMPLOYMENT_TYPES)}
              {choice("work_mode", "Work mode", WORK_MODES)}
            </div>
            {areaField(
              "description",
              "Job description",
              8,
              "Responsibilities, team and what success looks like. Skills mentioned here are also used for matching.",
            )}
          </section>

          <section className="toon space-y-4 p-5">
            <h2 className="font-display text-lg font-bold">Pay and experience</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {textField("salary_min", "Salary from (per year)", { type: "number", min: 0 })}
              {textField("salary_max", "Salary to (per year)", { type: "number", min: 0 })}
              {textField("salary_currency", "Currency", { maxLength: 3 })}
              {textField("experience_min", "Minimum experience (years)", {
                type: "number",
                min: 0,
                step: "0.5",
              })}
              {textField("experience_max", "Maximum experience (years, optional)", {
                type: "number",
                min: 0,
                step: "0.5",
              })}
              {textField("closes_on", "Applications close on (optional)", { type: "date" })}
            </div>
          </section>

          <section className="toon space-y-4 p-5">
            <h2 className="font-display text-lg font-bold">Requirements and eligibility</h2>
            {areaField(
              "skills",
              "Required skills",
              2,
              "Separate with commas. Used to score and rank applicants.",
            )}
            {areaField(
              "qualifications",
              "Qualifications",
              3,
              "Degrees, certifications or licences.",
            )}
            {areaField(
              "eligibility",
              "Eligibility criteria",
              3,
              "Who may apply, for example work authorisation or notice period. Applicants who meet the minimum experience and match score are marked eligible.",
            )}
          </section>

          <div className="flex flex-wrap justify-end gap-3">
            {(!id || status === "draft") && (
              <Button
                type="button"
                variant="outline"
                disabled={saving !== null}
                onClick={() => void submit("draft")}
              >
                {saving === "draft" ? <Loader2 className="animate-spin" /> : <Save />}
                Save as draft
              </Button>
            )}
            <Button type="submit" disabled={saving !== null}>
              {saving === "open" ? <Loader2 className="animate-spin" /> : <Send />}
              {id && status !== "draft" ? "Save changes" : "Publish job"}
            </Button>
          </div>
        </form>
      )}
    </PageShell>
  );
}
