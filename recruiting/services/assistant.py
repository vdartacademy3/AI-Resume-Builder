"""AI chat assistant.

When a language model is configured (the same ``LLM_*`` settings the AI Studio uses, including a
local Ollama server through its OpenAI-compatible endpoint), every message is answered by the
model as a normal multi-turn chat, so it copes with typos and any kind of
question. Relevant entries from the curated FAQ (``recruiting/data/faq.json``) and the user's
application status are given to the model as background facts so company-specific answers stay
accurate.

Without a model (or when it is unreachable) the assistant falls back to deterministic answers:
small talk, application status from the database and the best-matching FAQ entry. Matching is
fuzzy, so misspelled questions still work.
"""

from __future__ import annotations

import difflib
import json
import re
from collections.abc import Iterator
from functools import lru_cache
from pathlib import Path

from django.conf import settings
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from accounts.roles import is_recruiter

from ..models import CandidateResume

FAQ_PATH = Path(__file__).resolve().parent.parent / "data" / "faq.json"
MATCH_THRESHOLD = 0.12
HISTORY_LIMIT = 10
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
STATUS_WORDS = {
    "status",
    "track",
    "tracking",
    "shortlist",
    "shortlisted",
    "selected",
    "rejected",
    "application",
}

STATUS_MESSAGES = {
    CandidateResume.Status.NEW: "We have received your resume and it is waiting to be reviewed.",
    CandidateResume.Status.SCREENED: "Your resume is under review by our recruiters.",
    CandidateResume.Status.SHORTLISTED: (
        "Congratulations! You have been shortlisted. A member of our team will contact you soon "
        "about the next steps."
    ),
    CandidateResume.Status.REJECTED: (
        "Thank you for your interest. We have moved forward with other candidates for now, but "
        "your resume stays in our talent pool for future openings."
    ),
}


def status_message(status: str) -> str:
    return STATUS_MESSAGES.get(status, "")


def llm_enabled() -> bool:
    return bool(settings.LLM_PROVIDER and settings.LLM_MODEL)


# --------------------------------------------------------------------------- text helpers


def _normalise(text: str) -> str:
    text = re.sub(r"[^\w\s@.]", " ", text.lower())
    return re.sub(r"\s+", " ", text).strip()


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z]+", text.lower())


# --------------------------------------------------------------------------- FAQ retrieval


@lru_cache(maxsize=1)
def load_faq() -> list[dict]:
    data = json.loads(FAQ_PATH.read_text(encoding="utf-8"))
    return data["topics"]


def _documents() -> list[str]:
    return [" ".join([t["title"], " ".join(t["keywords"]) * 2, t["answer"]]) for t in load_faq()]


@lru_cache(maxsize=1)
def _index():
    vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), sublinear_tf=True)
    matrix = vectorizer.fit_transform(_documents())
    return vectorizer, matrix


@lru_cache(maxsize=1)
def _vocabulary() -> frozenset[str]:
    return frozenset(w for doc in _documents() for w in _words(doc) if len(w) >= 3) | STATUS_WORDS


@lru_cache(maxsize=512)
def _correct_word(word: str) -> str:
    vocabulary = _vocabulary()
    if len(word) < 4 or word in vocabulary:
        return word
    # Typos rarely change the first letter, and requiring it avoids "learn" -> "clear".
    candidates = [w for w in vocabulary if w[0] == word[0]]
    match = difflib.get_close_matches(word, candidates, n=1, cutoff=0.85)
    return match[0] if match else word


def correct_spelling(text: str) -> str:
    """Fix misspelled words that are close to the FAQ's vocabulary ("benifits" -> "benefits")."""
    return re.sub(r"[A-Za-z]+", lambda m: _correct_word(m.group(0).lower()), text)


def retrieve(question: str, limit: int = 3) -> list[tuple[dict, float]]:
    topics = load_faq()
    corrected = correct_spelling(question).lower()
    vectorizer, matrix = _index()
    scores = cosine_similarity(vectorizer.transform([corrected]), matrix)[0]
    ranked = []
    for topic, score in zip(topics, scores):
        score = float(score)
        # Exact keyword phrases are a strong signal, as in the original keyword FAQ.
        if any(keyword in corrected for keyword in topic["keywords"]):
            score += 0.5
        ranked.append((topic, score))
    ranked.sort(key=lambda pair: pair[1], reverse=True)
    return [pair for pair in ranked[:limit] if pair[1] >= MATCH_THRESHOLD]


def greeting(user) -> dict:
    name = user.first_name or user.username
    if llm_enabled():
        text = (
            f"Hello {name}! I'm your AI assistant. Ask me anything: resumes, interviews, careers, "
            "coding, general knowledge, or our recruitment process and your application status."
        )
    else:
        text = (
            f"Hello {name}! Ask me about the recruitment process, company culture, job benefits, "
            "next steps, or your application status."
        )
    return {
        "greeting": text,
        "topics": [{"id": t["id"], "title": t["title"]} for t in load_faq()],
        "ai_enabled": llm_enabled(),
    }


# --------------------------------------------------------------------------- application status


def _own_application(user):
    return CandidateResume.objects.filter(owner=user).first() or (
        CandidateResume.objects.filter(email__iexact=user.email).first() if user.email else None
    )


def _status_facts(user, question: str) -> str:
    """Status information as plain sentences, used both as a reply and as model context."""
    if is_recruiter(user):
        from .scope import pool_for

        pool = pool_for(user)  # only this organisation's view of the talent pool
        email_match = EMAIL_RE.search(question)
        if email_match:
            resume = pool.filter(email__iexact=email_match.group(0)).first()
            if not resume:
                return f"No application was found for {email_match.group(0)}."
            label = CandidateResume.Status(resume.org_status).label
            return f"{resume.name or resume.email}: {label}."
        counts = {
            status: pool.filter(org_status=status).count()
            for status in CandidateResume.Status.values
        }
        return (
            "Talent pool status: "
            f"{counts['new']} new, {counts['screened']} under review, "
            f"{counts['shortlisted']} shortlisted, {counts['rejected']} not selected. "
            "Include a candidate's email address to check one application."
        )
    from portal.models import Application

    applications = list(
        Application.objects.filter(candidate=user).select_related("job").order_by("-updated_at")[:5]
    )
    if applications:
        lines = "; ".join(
            f"{app.job.title} at {app.job.company}: {app.get_status_display()}"
            for app in applications
        )
        return (
            f"Your applications: {lines}. Open Candidate Tracking for the full timeline, "
            "emails and interview details."
        )
    resume = _own_application(user)
    if not resume:
        return (
            "We could not find an application for your account yet. Upload your resume on the "
            "Job Match page to apply."
        )
    return (
        "Your resume is on AI Resume Hub, so recruiters can find it. You have not applied to a "
        "job yet: browse jobs and apply to start tracking your progress."
    )


def _is_status_question(question: str) -> bool:
    words = set(_words(correct_spelling(question)))
    return bool(words & STATUS_WORDS) or "hear back" in question.lower()


# --------------------------------------------------------------------------- small talk

SMALL_TALK = [
    (
        [
            "hi",
            "hii",
            "hello",
            "hey",
            "hiya",
            "yo",
            "greetings",
            "good morning",
            "good afternoon",
            "good evening",
            "hi there",
            "hello there",
            "hey there",
        ],
        "Hello {name}! How can I help you today? You can ask me anything, from the "
        "recruitment process and benefits to resume tips or your application status.",
    ),
    (
        ["thanks", "thank you", "thank you so much", "thanks a lot", "thx", "ty", "cheers"],
        "You're welcome, {name}! Is there anything else I can help you with?",
    ),
    (
        ["ok", "okay", "cool", "great", "awesome", "nice", "got it"],
        "Great! Let me know if there's anything else you'd like to know.",
    ),
    (
        ["bye", "goodbye", "see you", "see ya", "good night"],
        "Goodbye, {name}! Good luck, and come back any time you have a question.",
    ),
    (
        ["who are you", "what are you", "what can you do", "help", "help me", "how are you"],
        "I'm the AI Resume Hub assistant. I can explain the recruitment process, company culture, "
        "job benefits and next steps, check your application status, and help with general "
        "questions such as resume writing, interview preparation and career advice.",
    ),
]


def _small_talk_reply(user, question: str) -> str | None:
    """Reply to a message that is only small talk, tolerating typos ("helo", "thnks")."""
    normalised = re.sub(r"[^a-z\s]", " ", question.lower())
    normalised = re.sub(r"(.)\1{2,}", r"\1\1", re.sub(r"\s+", " ", normalised).strip())
    if not normalised or len(normalised.split()) > 4:
        return None
    name = user.first_name or user.username
    best_reply, best_score = None, 0.0
    for phrases, reply in SMALL_TALK:
        for phrase in phrases:
            score = difflib.SequenceMatcher(None, normalised, phrase).ratio()
            if score > best_score:
                best_reply, best_score = reply, score
    # Very short phrases need an exact match ("yo" vs "so"); longer ones allow a typo or two.
    cutoff = 1.0 if len(normalised) <= 3 else 0.8
    return best_reply.format(name=name) if best_reply and best_score >= cutoff else None


# --------------------------------------------------------------------------- language model

SYSTEM_PROMPT = """You are the AI assistant inside AI Resume Hub, a resume builder and \
recruitment platform. You are a helpful, friendly, knowledgeable general-purpose assistant.

- Answer any question: general knowledge, careers, resumes, interviews, coding, maths, \
writing, advice and everyday topics.
- Users often make spelling and grammar mistakes or write informally. Work out what they \
meant and answer that, without pointing out the mistakes.
- Use the conversation history to understand follow-up questions.
- Be accurate. If you are unsure, say so rather than inventing facts.
- Format answers with Markdown when it helps: short paragraphs, bullet or numbered lists, \
**bold** for key points, and fenced code blocks for code. Keep simple answers short.
- Reply in the same language the user writes in.
- For questions about this company's hiring process, culture, benefits or next steps, rely on \
the company FAQ below and do not invent policies, salaries or dates that it does not state.
- You cannot see the user's application. If they ask about it, tell them to ask \
"What is my application status?" here, which checks their record.
- Politely decline requests for harmful, illegal or hateful content."""


def _clean_history(history: list[dict]) -> list[dict]:
    cleaned = []
    for item in history[-HISTORY_LIMIT:]:
        if not isinstance(item, dict):
            continue
        role, content = item.get("role"), item.get("content")
        if role in {"user", "assistant"} and isinstance(content, str) and content.strip():
            cleaned.append({"role": role, "content": content[:2000]})
    return cleaned


def build_messages(user, question: str, history: list[dict]) -> tuple[list[dict], list[dict]]:
    """Chat messages for the model, plus the FAQ topics given to it as context."""
    # Retrieval also looks at the previous user message so follow-ups ("and the benefits?")
    # keep their topic.
    previous = next((m["content"] for m in reversed(history) if m.get("role") == "user"), "")
    context = [topic for topic, _ in retrieve(f"{question} {previous}".strip())]
    system = SYSTEM_PROMPT
    if context:
        faq = "\n\n".join(f"### {t['title']}\n{t['answer']}" for t in context)
        system += f"\n\n## Company FAQ (relevant entries)\n{faq}"
    name = user.first_name or user.username
    system += f"\n\nThe user's name is {name}. Their role is {'recruiter' if is_recruiter(user) else 'candidate'}."
    messages = [{"role": "system", "content": system}, *_clean_history(history)]
    messages.append({"role": "user", "content": question})
    return messages, context


# --------------------------------------------------------------------------- answering


def _deterministic_answer(user, question: str) -> dict:
    small_talk = _small_talk_reply(user, question)
    if small_talk:
        return {"reply": small_talk, "source": "chat", "topics": []}
    if _is_status_question(question):
        return {"reply": _status_facts(user, question), "source": "status", "topics": []}
    matches = retrieve(question)
    if matches:
        best = matches[0][0]
        return {"reply": best["answer"], "source": "faq", "topics": [best["title"]]}
    topics = ", ".join(t["title"].lower() for t in load_faq()[:4])
    if llm_enabled():
        hint = (
            "The AI model is not responding right now, so I can only answer from the FAQ. "
            "Please make sure the language model server is running and try again."
        )
    else:
        hint = (
            "General questions need a language model, and none is configured "
            "(set LLM_PROVIDER and LLM_MODEL in .env)."
        )
    return {
        "reply": f"I couldn't answer that from the FAQ. {hint} I can still help with the {topics}, "
        "or your application status.",
        "source": "fallback",
        "topics": [],
    }


def stream_answer(user, question: str, history: list[dict] | None = None) -> Iterator[dict]:
    """Yield reply events: one ``meta`` event, then ``delta`` text events, then ``done``.

    An ``error`` event may precede ``done`` if the model fails after it started replying.
    """
    from ai.services.llm import AIConfigurationError, AIServiceError, stream_chat

    question = question.strip()
    history = history or []
    # Application status is an exact database fact; small local models paraphrase it badly, so
    # it is always answered directly.
    if _is_status_question(question) or (is_recruiter(user) and EMAIL_RE.search(question)):
        yield {"type": "meta", "source": "status", "topics": []}
        yield {"type": "delta", "text": _status_facts(user, question)}
        yield {"type": "done"}
        return
    if llm_enabled():
        messages, context = build_messages(user, question, history)
        source = "ai" if context else "general"
        topics = [t["title"] for t in context]
        started = False
        try:
            for text in stream_chat(messages):
                if not started:
                    yield {"type": "meta", "source": source, "topics": topics}
                    started = True
                yield {"type": "delta", "text": text}
        except (AIConfigurationError, AIServiceError) as error:
            if started:
                yield {"type": "error", "error": str(error)}
                yield {"type": "done"}
                return
        else:
            if started:
                yield {"type": "done"}
                return
    result = _deterministic_answer(user, question)
    yield {"type": "meta", "source": result["source"], "topics": result["topics"]}
    yield {"type": "delta", "text": result["reply"]}
    yield {"type": "done"}


def answer(user, question: str, history: list[dict] | None = None) -> dict:
    """Non-streaming answer: the whole reply at once."""
    result = {"reply": "", "source": "fallback", "topics": []}
    parts = []
    for event in stream_answer(user, question, history):
        if event["type"] == "meta":
            result["source"], result["topics"] = event["source"], event["topics"]
        elif event["type"] == "delta":
            parts.append(event["text"])
    result["reply"] = "".join(parts).strip()
    return result
