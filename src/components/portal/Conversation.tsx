import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  Check,
  ClipboardPaste,
  Loader2,
  Mail,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import {
  portalApi,
  statusLabel,
  type ApplicationStatus,
  type CandidateEmail,
  type Conversation,
  type EmailKind,
  type EmailTemplate,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

type Target = { application: number } | { resume: number };

const isApplication = (target: Target): target is { application: number } =>
  "application" in target;

/** One message, with the analysis and suggestion for recruiters. */
function Message({
  email,
  recruiter,
  onDecide,
}: {
  email: CandidateEmail;
  recruiter: boolean;
  onDecide?: (id: number, accept: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const inbound = email.direction === "inbound";
  const analysis = email.analysis ?? {};
  const decide = async (accept: boolean) => {
    if (!onDecide) return;
    setBusy(accept ? "yes" : "no");
    try {
      await onDecide(email.id, accept);
    } finally {
      setBusy(null);
    }
  };
  return (
    <li className={cn("flex", inbound ? "justify-start" : "justify-end")}>
      <article
        className={cn(
          "w-full max-w-[42rem] rounded-xl border p-3 text-sm sm:p-4",
          inbound ? "border-border bg-card" : "border-primary/20 bg-primary/5",
        )}
        aria-label={`${inbound ? "Reply from the candidate" : "Message to the candidate"}: ${email.subject}`}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            {inbound ? (
              <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {inbound ? "Candidate" : email.sent_by_name || email.organization_name || "Recruiter"}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{email.kind_label}</Badge>
            {email.channel !== "email" && <Badge variant="secondary">{email.channel_label}</Badge>}
            <time dateTime={email.created_at} title={new Date(email.created_at).toLocaleString()}>
              {relativeTime(email.created_at)}
            </time>
          </span>
        </header>
        <h4 className="mt-1.5 font-semibold">{email.subject}</h4>
        <p className="mt-1 whitespace-pre-line break-words text-muted-foreground">{email.body}</p>
        {recruiter && !inbound && email.delivery !== "sent" && (
          <p
            className={cn(
              "mt-2 flex items-start gap-1.5 text-xs",
              email.delivery === "failed"
                ? "text-destructive"
                : "text-amber-700 dark:text-amber-300",
            )}
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {email.error || email.delivery_label}
          </p>
        )}
        {recruiter && inbound && analysis.summary && (
          <section
            className="mt-3 rounded-lg border border-border bg-secondary/40 p-3"
            aria-label="Reply analysis"
          >
            <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              {analysis.source === "ai" ? (
                <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              ) : (
                <Bot className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              )}
              {analysis.source === "ai" ? "AI analysis" : "Keyword analysis"}
              {analysis.needs_action && <Badge variant="warning">Needs your reply</Badge>}
            </p>
            <p className="mt-1 text-xs">{analysis.summary}</p>
            {(analysis.labels ?? []).length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {(analysis.labels ?? []).map((label) => (
                  <Badge key={label} variant="secondary">
                    {label}
                  </Badge>
                ))}
              </div>
            )}
            {email.suggested_status && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <p className="text-xs">
                  Suggested stage: <strong>{email.suggested_label}</strong>
                  {email.suggestion === "applied" && " · applied"}
                  {email.suggestion === "dismissed" && " · dismissed"}
                </p>
                {email.suggestion === "pending" && onDecide && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void decide(true)} disabled={busy !== null}>
                      {busy === "yes" ? <Loader2 className="animate-spin" /> : <Check />}
                      Apply
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void decide(false)}
                      disabled={busy !== null}
                    >
                      {busy === "no" ? <Loader2 className="animate-spin" /> : <X />}
                      Dismiss
                    </Button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </article>
    </li>
  );
}

export function MessageThread({
  emails,
  recruiter,
  onDecide,
}: {
  emails: CandidateEmail[];
  recruiter: boolean;
  onDecide?: (id: number, accept: boolean) => Promise<void>;
}) {
  if (!emails.length) {
    return (
      <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
        {recruiter
          ? "No messages yet. Send the first email below."
          : "No messages yet. Messages from the recruiter appear here."}
      </p>
    );
  }
  return (
    <ul className="space-y-3" aria-label="Messages">
      {emails.map((email) => (
        <Message key={email.id} email={email} recruiter={recruiter} onDecide={onDecide} />
      ))}
    </ul>
  );
}

/** Compose an email from a filled-in template. */
export function EmailComposer({
  target,
  currentStatus,
  onSent,
}: {
  target: Target;
  currentStatus?: ApplicationStatus;
  onSent: (conversation: Conversation) => void;
}) {
  const templates = useLoad(() => portalApi.emailTemplates(target), [JSON.stringify(target)]);
  const [kind, setKind] = useState<EmailKind>("interview_invitation");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [moveTo, setMoveTo] = useState<string>("");
  const [sending, setSending] = useState(false);

  const choose = (template: EmailTemplate | undefined) => {
    if (!template) return;
    setKind(template.kind);
    setSubject(template.subject);
    setBody(template.body);
    setMoveTo(
      template.suggested_status && template.suggested_status !== currentStatus
        ? template.suggested_status
        : "",
    );
  };
  useEffect(() => {
    choose(templates.data?.templates[0]);
    // Fill the first template once the templates arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templates.data]);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    try {
      const data = { kind, subject: subject.trim(), body: body.trim() };
      const conversation = isApplication(target)
        ? await portalApi.sendApplicationEmail(target.application, {
            ...data,
            set_status: moveTo || undefined,
          })
        : await portalApi.sendPoolEmail(target.resume, data);
      const last = conversation.emails[conversation.emails.length - 1];
      if (last?.delivery === "in_app_only") {
        toast.success("Sent in AI Resume Hub. Email is not configured on this server.");
      } else {
        toast.success("Email sent");
      }
      onSent(conversation);
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not send the email."));
    } finally {
      setSending(false);
    }
  };

  if (templates.error) {
    return <ErrorNote message={templates.error} onRetry={() => void templates.reload()} />;
  }
  if (!templates.data) return <LoadingRows rows={2} />;
  return (
    <form onSubmit={send} className="space-y-3" aria-label="Write an email">
      <div className="space-y-1.5">
        <Label htmlFor="email-kind">Type of message</Label>
        <select
          id="email-kind"
          value={kind}
          onChange={(e) => choose(templates.data?.templates.find((t) => t.kind === e.target.value))}
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {templates.data.templates.map((template) => (
            <option key={template.kind} value={template.kind}>
              {template.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="email-subject">Subject</Label>
        <Input
          id="email-subject"
          value={subject}
          maxLength={200}
          required
          onChange={(e) => setSubject(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="email-body">Message</Label>
        <Textarea
          id="email-body"
          rows={9}
          value={body}
          required
          onChange={(e) => setBody(e.target.value)}
        />
      </div>
      {isApplication(target) && (
        <div className="space-y-1.5">
          <Label htmlFor="email-stage">Also move the candidate to</Label>
          <select
            id="email-stage"
            value={moveTo}
            onChange={(e) => setMoveTo(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Keep the current stage</option>
            {[
              "email_sent",
              "interview_scheduled",
              "assessment_pending",
              "offer_sent",
              "rejected",
              "on_hold",
            ].map((value) => (
              <option key={value} value={value}>
                {statusLabel(value)}
              </option>
            ))}
          </select>
        </div>
      )}
      {!templates.data.delivery && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Email (SMTP) is not configured. Registered candidates still receive the message in AI
          Resume Hub; talent-pool candidates without an account cannot be reached.
        </p>
      )}
      <Button type="submit" disabled={sending || !subject.trim() || !body.trim()}>
        {sending ? <Loader2 className="animate-spin" /> : <Send />} Send email
      </Button>
    </form>
  );
}

/** A recruiter pastes a reply the candidate sent to their own mailbox. */
function LogReplyForm({ target, onDone }: { target: Target; onDone: (c: Conversation) => void }) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const conversation = isApplication(target)
        ? await portalApi.logApplicationReply(target.application, { body: body.trim() })
        : await portalApi.sendPoolEmail(target.resume, { log_reply: true, body: body.trim() });
      setBody("");
      toast.success("Reply saved and analysed");
      onDone(conversation);
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not save the reply."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-2" aria-label="Log a reply">
      <Label htmlFor="log-reply">Paste the candidate's reply</Label>
      <Textarea
        id="log-reply"
        rows={5}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Paste the email the candidate sent to your mailbox."
      />
      <Button type="submit" variant="outline" disabled={busy || !body.trim()}>
        {busy ? <Loader2 className="animate-spin" /> : <ClipboardPaste />} Save and analyse
      </Button>
    </form>
  );
}

/** The whole conversation for recruiters: thread, suggestions, compose and log a reply. */
export function RecruiterConversation({
  target,
  currentStatus,
  onStageChanged,
}: {
  target: Target;
  currentStatus?: ApplicationStatus;
  onStageChanged?: () => void;
}) {
  const conversation = useLoad(
    () =>
      isApplication(target)
        ? portalApi.applicationEmails(target.application)
        : portalApi.poolEmails(target.resume),
    [JSON.stringify(target)],
  );
  const [mode, setMode] = useState<"none" | "compose" | "log">("none");
  const update = (next: Conversation) => {
    conversation.setData(next);
    setMode("none");
    onStageChanged?.();
  };
  const decide = async (id: number, accept: boolean) => {
    try {
      const next = await portalApi.decideSuggestion(id, accept);
      conversation.setData(next);
      toast.success(accept ? "Stage updated" : "Suggestion dismissed");
      if (accept) onStageChanged?.();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update the suggestion."));
    }
  };

  return (
    <section className="space-y-3" aria-label="Email conversation">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Mail className="h-4 w-4" aria-hidden="true" /> Emails
          {conversation.data?.recipient && (
            <span className="font-normal text-muted-foreground">
              · {conversation.data.recipient}
            </span>
          )}
        </h3>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={mode === "compose" ? "default" : "outline"}
            onClick={() => setMode(mode === "compose" ? "none" : "compose")}
          >
            <Send /> Send email
          </Button>
          <Button
            size="sm"
            variant={mode === "log" ? "default" : "ghost"}
            onClick={() => setMode(mode === "log" ? "none" : "log")}
          >
            <ClipboardPaste /> Log a reply
          </Button>
        </div>
      </div>
      {mode === "compose" && (
        <div className="rounded-xl border border-border p-4">
          <EmailComposer target={target} currentStatus={currentStatus} onSent={update} />
        </div>
      )}
      {mode === "log" && (
        <div className="rounded-xl border border-border p-4">
          <LogReplyForm target={target} onDone={update} />
        </div>
      )}
      {conversation.error ? (
        <ErrorNote message={conversation.error} onRetry={() => void conversation.reload()} />
      ) : !conversation.data ? (
        <LoadingRows rows={2} />
      ) : (
        <MessageThread emails={conversation.data.emails} recruiter onDecide={decide} />
      )}
    </section>
  );
}

/** The candidate's side: read messages and reply in the portal. */
export function CandidateConversation({ applicationId }: { applicationId: number }) {
  const conversation = useLoad(() => portalApi.applicationEmails(applicationId), [applicationId]);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const canReply = (conversation.data?.emails ?? []).some((e) => e.direction === "outbound");
  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      conversation.setData(await portalApi.replyToApplication(applicationId, reply.trim()));
      setReply("");
      toast.success("Reply sent to the recruiter");
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not send your reply."));
    } finally {
      setBusy(false);
    }
  };
  if (conversation.error) {
    return <ErrorNote message={conversation.error} onRetry={() => void conversation.reload()} />;
  }
  if (!conversation.data) return <LoadingRows rows={2} />;
  return (
    <section className="space-y-3" aria-label="Messages from the recruiter">
      <MessageThread emails={conversation.data.emails} recruiter={false} />
      {canReply && (
        <form onSubmit={send} className="space-y-2">
          <Label htmlFor={`reply-${applicationId}`}>Reply to the recruiter</Label>
          <Textarea
            id={`reply-${applicationId}`}
            rows={4}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder="For example: I confirm the interview on Monday at 10am."
          />
          <Button type="submit" disabled={busy || !reply.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Send reply
          </Button>
        </form>
      )}
    </section>
  );
}
