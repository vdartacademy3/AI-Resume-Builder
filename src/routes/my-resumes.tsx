import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Eye, FilePenLine, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState, FileDropzone, SkillChips } from "@/components/recruiting/widgets";
import { ConfirmDialog, ErrorNote, LoadingRows } from "@/components/portal/ui";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import { openBlob } from "@/lib/download";
import { openUploadedInBuilder, portalApi, type MyResume } from "@/lib/portalApi";
import { getApiErrorMessage, listResumes } from "@/lib/resumeApi";

export const Route = createFileRoute("/my-resumes")({
  component: () => (
    <RoleGate require="candidate">
      <MyResumes />
    </RoleGate>
  ),
});

function MyResumes() {
  const uploads = useLoad(() => portalApi.myResumes(), []);
  const built = useLoad(() => listResumes(), []);
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<MyResume | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const upload = async () => {
    setUploading(true);
    let ok = 0;
    for (const file of files) {
      try {
        await portalApi.uploadResume(file);
        ok += 1;
      } catch (problem) {
        toast.error(`${file.name}: ${getApiErrorMessage(problem, "upload failed")}`);
      }
    }
    if (ok) toast.success(`${ok} ${ok === 1 ? "resume" : "resumes"} uploaded and parsed`);
    setFiles([]);
    setUploading(false);
    void uploads.reload();
  };

  const view = async (id: number) => {
    setBusyId(id);
    try {
      const blob = await portalApi.resumeFile(id);
      if (!openBlob(blob)) toast.error("Allow pop-ups to view the file.");
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not open the file."));
    } finally {
      setBusyId(null);
    }
  };

  const toBuilder = async (id: number) => {
    setBusyId(id);
    try {
      const { resume_id } = await openUploadedInBuilder(id);
      window.location.assign(`/resume-builder?resume=${resume_id}`);
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not open it in the Builder."));
      setBusyId(null);
    }
  };

  return (
    <PageShell
      eyebrow="Candidate Portal"
      title="My resumes"
      description="Keep several resumes, for example one per type of role, and choose which one to send when you apply."
      actions={
        <Button asChild variant="outline">
          <Link to="/resume-builder" search={{ resume: undefined }}>
            <FilePenLine /> Open Resume Builder
          </Link>
        </Button>
      }
    >
      <section className="toon space-y-4 p-5">
        <h2 className="font-display text-lg font-bold">Upload a resume</h2>
        <FileDropzone
          accept=".pdf,.docx,.txt"
          multiple
          disabled={uploading}
          onFiles={setFiles}
          hint="PDF, DOCX or TXT. Scanned PDFs are read with OCR. Up to 10 resumes."
        />
        {files.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Selected: {files.map((file) => file.name).join(", ")}
          </p>
        )}
        <Button onClick={() => void upload()} disabled={!files.length || uploading}>
          {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
          Upload and parse
        </Button>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Uploaded resumes</h2>
        {uploads.error && (
          <ErrorNote message={uploads.error} onRetry={() => void uploads.reload()} />
        )}
        {uploads.loading && !uploads.data ? (
          <LoadingRows rows={2} />
        ) : uploads.data && uploads.data.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="No uploaded resumes"
            message="Upload a resume to apply for jobs and appear in recruiter searches."
          />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {uploads.data?.map((resume, index) => (
              <li key={resume.id} className="toon flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {resume.original_filename || resume.name || "Resume"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Uploaded {relativeTime(resume.created_at)}
                      {index === 0 ? " · latest, used by default" : ""} · used in{" "}
                      {resume.application_count}{" "}
                      {resume.application_count === 1 ? "application" : "applications"}
                    </p>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Name found</dt>
                    <dd className="font-medium">{resume.name || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Experience</dt>
                    <dd className="font-medium">{resume.experience_years} years</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Education</dt>
                    <dd className="font-medium">{resume.highest_education || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Email</dt>
                    <dd className="truncate font-medium">{resume.email || "—"}</dd>
                  </div>
                </dl>
                <div className="mt-3">
                  <SkillChips skills={resume.skills} limit={10} />
                </div>
                <div className="mt-auto flex flex-wrap gap-2 pt-4">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === resume.id}
                    onClick={() => void view(resume.id)}
                  >
                    <Eye /> View file
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === resume.id}
                    onClick={() => void toBuilder(resume.id)}
                  >
                    <FilePenLine /> Edit in Builder
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleting(resume)}>
                    <Trash2 /> Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Built in the Resume Builder</h2>
        {built.error && <ErrorNote message={built.error} onRetry={() => void built.reload()} />}
        {built.loading && !built.data ? (
          <LoadingRows rows={1} />
        ) : built.data && built.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None yet. Resumes you save in the Resume Builder appear here.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {built.data?.map((resume) => (
              <li key={resume.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="truncate font-medium">{resume.title || resume.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Updated {relativeTime(resume.updated_at ?? resume.created_at)}
                  </p>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link to="/resume-builder" search={{ resume: resume.id }}>
                    <FilePenLine /> Open
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          To apply with a Builder resume, export it as PDF from the Builder and upload it above.
        </p>
      </section>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this resume?"
        description="The file and its extracted details are removed. Applications you already sent keep their record, but recruiters can no longer open this file."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await portalApi.deleteResume(deleting.id);
            toast.success("Resume deleted");
            void uploads.reload();
          } catch (problem) {
            toast.error(getApiErrorMessage(problem, "Could not delete."));
          }
        }}
      />
    </PageShell>
  );
}
