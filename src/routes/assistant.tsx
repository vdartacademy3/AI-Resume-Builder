import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  Eraser,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  Square,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Markdown } from "@/components/assistant/Markdown";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { recruitingApi, type AssistantGreeting, type AssistantReply } from "@/lib/recruitingApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/assistant")({
  component: () => (
    <RoleGate require="authenticated">
      <AssistantPage />
    </RoleGate>
  ),
});

interface Message {
  role: "user" | "assistant";
  content: string;
  source?: AssistantReply["source"];
  /** True while the reply is still streaming in. */
  pending?: boolean;
  error?: boolean;
}

const SOURCE_LABEL: Record<AssistantReply["source"], string> = {
  faq: "From the FAQ",
  ai: "AI answer using the company FAQ",
  status: "From your application record",
  chat: "Assistant",
  general: "AI answer",
  fallback: "AI unavailable",
};

const HISTORY_MESSAGES = 10;

function storageKey(username: string | null) {
  return `assistant-chat:${username ?? "anonymous"}`;
}

function loadConversation(username: string | null): Message[] {
  try {
    const raw = window.sessionStorage.getItem(storageKey(username));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    // Drop a reply that was cut off by a page reload.
    return (parsed as Message[]).filter((m) => !m.pending);
  } catch {
    return [];
  }
}

function AssistantPage() {
  const { username, isRecruiter } = useAuth();
  const [greeting, setGreeting] = useState<AssistantGreeting | null>(null);
  const [messages, setMessages] = useState<Message[]>(() => loadConversation(username));
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    recruitingApi
      .assistantGreeting()
      .then(setGreeting)
      .catch((err) => toast.error(getApiErrorMessage(err, "The assistant is unavailable.")));
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(storageKey(username), JSON.stringify(messages.slice(-40)));
    } catch {
      /* the conversation still works without storage */
    }
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, username]);

  // Grow the input with its content, up to a limit.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const updateLast = (change: (message: Message) => Message) =>
    setMessages((current) =>
      current.length ? [...current.slice(0, -1), change(current[current.length - 1])] : current,
    );

  const ask = async (question: string, previous: Message[] = messages) => {
    const text = question.trim();
    if (!text || sending) return;
    const history = previous
      .filter((m) => !m.error && m.content)
      .slice(-HISTORY_MESSAGES)
      .map(({ role, content }) => ({ role, content }));
    setMessages([
      ...previous,
      { role: "user", content: text },
      { role: "assistant", content: "", pending: true },
    ]);
    setInput("");
    setSending(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await recruitingApi.streamAssistant(
        text,
        history,
        (event) => {
          if (event.type === "meta") {
            updateLast((m) => ({ ...m, source: event.source }));
          } else if (event.type === "delta") {
            updateLast((m) => ({ ...m, content: m.content + event.text }));
          } else if (event.type === "error") {
            updateLast((m) => ({
              ...m,
              content: `${m.content}\n\n_The reply was interrupted: ${event.error}_`,
            }));
          }
        },
        controller.signal,
      );
      updateLast((m) => ({ ...m, pending: false }));
    } catch (err) {
      if (controller.signal.aborted) {
        updateLast((m) => ({ ...m, pending: false, content: m.content || "_Stopped._" }));
      } else {
        const message = err instanceof Error ? err.message : "The assistant could not answer.";
        updateLast((m) => ({ ...m, pending: false, error: true, content: message }));
        toast.error(message);
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const regenerate = () => {
    const lastUser = [...messages].reverse().findIndex((m) => m.role === "user");
    if (lastUser === -1 || sending) return;
    const index = messages.length - 1 - lastUser;
    void ask(messages[index].content, messages.slice(0, index));
  };

  const suggestions = [
    "What is my application status?",
    "How do I write a strong resume summary?",
    "Give me tips for a technical interview",
    ...(greeting?.topics.slice(0, 2).map((t) => `Tell me about ${t.title.toLowerCase()}`) ?? []),
  ];
  if (isRecruiter) suggestions[0] = "What is the status of the talent pool?";

  const lastAssistant = messages.length - 1;

  return (
    <PageShell
      eyebrow="Help"
      title="AI assistant"
      description="Ask anything: resumes, interviews, careers, general knowledge, or our recruitment process and your application status. Typos are fine."
      actions={
        <Button
          variant="outline"
          onClick={() => {
            abortRef.current?.abort();
            setMessages([]);
          }}
          disabled={!messages.length}
        >
          <Eraser />
          New chat
        </Button>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="toon flex h-[min(75vh,720px)] flex-col" aria-label="Conversation">
          <div ref={listRef} className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
            {greeting ? (
              <Bubble message={{ role: "assistant", content: greeting.greeting }} />
            ) : (
              <Skeleton className="h-16 w-3/4" />
            )}
            {messages.map((message, index) => (
              <Bubble
                key={index}
                message={message}
                onRegenerate={
                  index === lastAssistant && message.role === "assistant" && !sending
                    ? regenerate
                    : undefined
                }
              />
            ))}
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void ask(input);
            }}
            className="border-t border-border p-3 sm:p-4"
          >
            <div className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 focus-within:border-primary/50">
              <label htmlFor="assistant-input" className="sr-only">
                Message the assistant
              </label>
              <textarea
                ref={inputRef}
                id="assistant-input"
                rows={1}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void ask(input);
                  }
                }}
                placeholder="Message the assistant..."
                maxLength={1000}
                autoComplete="off"
                className="max-h-[180px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
              />
              {sending ? (
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="Stop generating"
                >
                  <Square className="h-4 w-4 fill-current" />
                </Button>
              ) : (
                <Button type="submit" size="icon" disabled={!input.trim()} aria-label="Send">
                  <SendHorizontal />
                </Button>
              )}
            </div>
            <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">
              Enter to send, Shift+Enter for a new line. AI answers can be wrong, so check important
              facts.
            </p>
          </form>
        </section>

        <aside className="space-y-4">
          <div className="toon p-4 sm:p-5">
            <h2 className="font-display text-base font-bold">Try asking</h2>
            <div className="mt-3 flex flex-col gap-2">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  disabled={sending}
                  onClick={() => void ask(suggestion)}
                  className="rounded-lg border border-border px-3 py-2 text-left text-sm transition-colors hover:border-primary/40 hover:bg-secondary/50 disabled:opacity-50"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
          <div className="toon p-4 text-sm text-muted-foreground sm:p-5">
            <p className="flex items-center gap-2 font-semibold text-foreground">
              <Sparkles className="h-4 w-4 text-primary" />
              How answers work
            </p>
            <p className="mt-2">
              {greeting?.ai_enabled
                ? "An AI model answers every question and remembers the conversation, so you can ask follow-ups. For questions about our hiring process it uses the company FAQ, and for status questions your application record."
                : "No language model is configured, so answers come only from the company FAQ and your application record."}
            </p>
          </div>
        </aside>
      </div>
    </PageShell>
  );
}

function Bubble({ message, onRegenerate }: { message: Message; onRegenerate?: () => void }) {
  const isUser = message.role === "user";
  const [copied, setCopied] = useState(false);
  const thinking = message.pending && !message.content;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy to the clipboard.");
    }
  };

  return (
    <div className={cn("flex gap-3", isUser && "flex-row-reverse")}>
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
          isUser ? "bg-primary text-primary-foreground" : "bg-secondary text-primary",
        )}
        aria-hidden="true"
      >
        {isUser ? <UserRound className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </span>
      <div className={cn("min-w-0 max-w-[85%] space-y-1.5", isUser && "text-right")}>
        <p className="sr-only">{isUser ? "You said" : "Assistant said"}</p>
        <div
          className={cn(
            "rounded-2xl px-4 py-2.5 text-left text-sm leading-6",
            isUser
              ? "whitespace-pre-wrap rounded-tr-sm bg-primary text-primary-foreground"
              : "rounded-tl-sm bg-secondary/70",
            message.error && "border border-destructive/40 text-destructive",
          )}
          aria-live={message.pending ? "polite" : undefined}
          aria-busy={message.pending || undefined}
        >
          {thinking ? (
            <span className="flex items-center gap-1 py-1.5" aria-label="Thinking">
              {[0, 150, 300].map((delay) => (
                <span
                  key={delay}
                  className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/60"
                  style={{ animationDelay: `${delay}ms` }}
                />
              ))}
            </span>
          ) : isUser ? (
            message.content
          ) : (
            <>
              <Markdown text={message.content} />
              {message.pending && (
                <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-primary/60 align-middle" />
              )}
            </>
          )}
        </div>
        {!isUser && !message.pending && message.content && (
          <div className="flex items-center gap-1">
            {message.source && (
              <Badge variant="outline" className="mr-1 font-normal">
                {SOURCE_LABEL[message.source]}
              </Badge>
            )}
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              onClick={() => void copy()}
              aria-label="Copy reply"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </Button>
            {onRegenerate && (
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={onRegenerate}
                aria-label="Regenerate reply"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
