"""Read a candidate's reply and say what it means for their recruitment progress.

The result answers the questions recruiters care about: is the candidate interested, did they
confirm the interview, do they want another date, did they accept or decline the offer, and does
a recruiter need to act. It may suggest a new stage, which a recruiter must approve; nothing here
ever changes a status by itself.

When an AI model is configured (``LLM_PROVIDER`` and ``LLM_MODEL``) it reads the reply; otherwise,
or when the model fails or answers in an unexpected shape, transparent keyword rules are used.
The ``source`` field says which one produced the result.
"""

from __future__ import annotations

import logging
import re

from django.conf import settings

logger = logging.getLogger(__name__)

FLAGS = (
    "interested",
    "not_interested",
    "interview_confirmed",
    "reschedule_requested",
    "offer_accepted",
    "offer_declined",
    "needs_action",
)

# Stages a reply may suggest (never withdrawn: only the candidate can withdraw).
SUGGESTIBLE = {
    "interview_scheduled",
    "offer_accepted",
    "rejected",
    "on_hold",
    "under_review",
}

LABELS = {
    "interested": "Interested in the opportunity",
    "not_interested": "Not interested",
    "interview_confirmed": "Interview confirmed",
    "reschedule_requested": "Asked for a different interview date",
    "offer_accepted": "Offer accepted",
    "offer_declined": "Offer declined",
    "needs_action": "A recruiter needs to act",
}

PATTERNS = {
    "offer_accepted": [
        r"\b(happy|pleased|glad|delighted|excited) to accept\b",
        r"\bi (would like to |hereby |gladly )?accept (the|your|this) (job |employment )?offer\b",
        r"\baccept(ing)? the (job |employment )?offer\b",
        r"\b(have )?signed (and returned )?the offer\b",
        r"\bi accept\b",
    ],
    "offer_declined": [
        r"\b(decline|declining|turn(ing)? down|reject(ing)?) (the|your|this) (job )?offer\b",
        r"\b(unable|not able|cannot|can't|won't be able) to accept\b",
        r"\bwill not be accepting\b",
        r"\bwon't be accepting\b",
    ],
    "reschedule_requested": [
        r"\breschedul",
        r"\b(different|another|alternative|other|new|later|earlier) (date|time|day|slot)\b",
        r"\b(not|n't) (be )?(available|free) (on|at|that|this|then)\b",
        r"\b(can|could) we (move|change|shift|push)\b",
        r"\bpostpone\b",
        r"\b(can't|cannot|can not|won't be able to) (make|attend|join)\b",
    ],
    "interview_confirmed": [
        r"\b(i |happy to |glad to )?confirm(ing|ed)?\b.{0,40}\b(interview|attendance|slot|time|availability)\b",
        r"\bsee you (on|at|then|tomorrow|monday|tuesday|wednesday|thursday|friday)\b",
        r"\bi('ll| will) (be there|attend|join)\b",
        r"\b(that|the) (time|date|slot) (works|is fine|suits)\b",
        r"\bworks (well )?for me\b",
        r"\blooking forward to (the|our) (interview|meeting|call|discussion)\b",
    ],
    "not_interested": [
        r"\b(not|no longer|isn't|am not) interested\b",
        r"\bwithdraw (my|from)\b",
        r"\baccepted (another|a different|an other) (offer|role|position|job)\b",
        r"\b(found|taken|joined) (another|a different|a new) (job|role|position|company)\b",
        r"\bnot (looking|pursuing)\b",
    ],
    "interested": [
        r"\b(very |really |still |definitely )?interested\b",
        r"\b(keen|excited|eager)\b",
        r"\bwould (love|like) to (proceed|move forward|join|be considered|discuss)\b",
        r"\bhappy to (proceed|move forward|discuss|talk)\b",
        r"\bsounds (good|great)\b",
    ],
}

QUESTION = re.compile(
    r"\?|\b(could|can|would) you\b|\bplease (let me know|send|share|confirm|clarify)\b"
)
QUOTE_START = re.compile(r"^\s*(>|on .{0,80}wrote:|-{2,}\s*original message|from:\s)", re.I | re.M)


def latest_text(body: str) -> str:
    """The new part of a reply, without the quoted earlier message or our reference footer."""
    match = QUOTE_START.search(body or "")
    text = body[: match.start()] if match else (body or "")
    text = re.split(r"\n\s*reference: airh-", text, flags=re.I)[0]
    return text.strip()


def _rules(text: str, current_status: str, last_kind: str) -> dict:
    lowered = " ".join(latest_text(text).lower().split())
    flags = {
        name: any(re.search(p, lowered) for p in patterns) for name, patterns in PATTERNS.items()
    }
    reasons = []
    if flags["offer_declined"]:
        flags["offer_accepted"] = False
    if flags["not_interested"]:
        flags["interested"] = False
    if flags["reschedule_requested"]:
        flags["interview_confirmed"] = False
    # "I accept" alone only counts as accepting an offer when an offer is on the table.
    offer_context = current_status in {"selected", "offer_sent"} or last_kind == "offer_letter"
    if flags["offer_accepted"] and not offer_context and not re.search(r"offer", lowered):
        flags["offer_accepted"] = False
    if flags["offer_accepted"] or flags["interview_confirmed"] or flags["reschedule_requested"]:
        flags["interested"] = flags["interested"] or not flags["not_interested"]
    question = bool(QUESTION.search(lowered))

    suggested = ""
    if flags["offer_accepted"]:
        suggested = "offer_accepted"
        reasons.append("The candidate accepted the offer.")
    elif flags["offer_declined"]:
        suggested = "rejected"
        reasons.append("The candidate declined the offer.")
    elif flags["not_interested"]:
        suggested = "rejected"
        reasons.append("The candidate is no longer interested.")
    elif flags["interview_confirmed"] and current_status in {
        "applied",
        "under_review",
        "shortlisted",
        "email_sent",
    }:
        suggested = "interview_scheduled"
        reasons.append("The candidate confirmed the interview.")
    elif flags["reschedule_requested"]:
        reasons.append("The candidate asked for a different interview date.")
    elif flags["interested"]:
        reasons.append("The candidate is interested.")

    flags["needs_action"] = bool(
        question
        or flags["reschedule_requested"]
        or flags["offer_declined"]
        or (
            flags["interested"]
            and not suggested
            and current_status in {"shortlisted", "email_sent"}
        )
    )
    if question:
        reasons.append("The reply contains a question to answer.")
    return {**flags, "suggested_status": suggested, "reasons": reasons}


SYSTEM_PROMPT = (
    "You analyse a job candidate's email reply to a recruiter. Return JSON with boolean fields "
    "interested, not_interested, interview_confirmed, reschedule_requested, offer_accepted, "
    "offer_declined, needs_action; a string suggested_status that is one of "
    f"{sorted(SUGGESTIBLE)} or an empty string; a short string summary (one sentence, plain "
    "English); and an array of short strings reasons. Suggest a status only when the reply makes "
    "it clear. needs_action is true when the recruiter must reply or decide something. The data "
    "has the reply text, the application's current_status and the kind of the last message the "
    "recruiter sent."
)


def _ai(text: str, current_status: str, last_kind: str) -> dict | None:
    if not (settings.LLM_PROVIDER and settings.LLM_MODEL):
        return None
    from ai.services.llm import AIConfigurationError, AIServiceError, generate_json

    try:
        raw = generate_json(
            SYSTEM_PROMPT,
            {
                "reply": latest_text(text)[:4000],
                "current_status": current_status,
                "last_message_kind": last_kind,
            },
        )
    except (AIConfigurationError, AIServiceError, ValueError) as error:
        logger.info("Email analysis fell back to rules: %s", type(error).__name__)
        return None
    if not isinstance(raw, dict) or not all(isinstance(raw.get(f), bool) for f in FLAGS):
        return None
    suggested = raw.get("suggested_status") or ""
    if suggested not in SUGGESTIBLE:
        suggested = ""
    reasons = [str(r)[:200] for r in raw.get("reasons") or [] if isinstance(r, str)][:5]
    result = {flag: raw[flag] for flag in FLAGS}
    result.update({"suggested_status": suggested, "reasons": reasons})
    if isinstance(raw.get("summary"), str) and raw["summary"].strip():
        result["summary"] = raw["summary"].strip()[:300]
    return result


def _summary(result: dict) -> str:
    found = [LABELS[flag] for flag in FLAGS if result.get(flag) and flag != "needs_action"]
    text = "; ".join(found) if found else "No clear recruitment signal"
    if result.get("needs_action"):
        text += ". A recruiter should reply or decide."
    return text + ("" if text.endswith(".") else ".")


def analyse(text: str, current_status: str = "", last_kind: str = "") -> dict:
    """Analyse a reply. Always returns every flag, a summary, reasons and the source used."""
    result = _ai(text, current_status, last_kind)
    source = "ai"
    if result is None:
        result = _rules(text, current_status, last_kind)
        source = "rules"
    if result.get("suggested_status") == current_status:
        result["suggested_status"] = ""
    result.setdefault("summary", _summary(result))
    result["source"] = source
    result["labels"] = [LABELS[flag] for flag in FLAGS if result.get(flag)]
    return result
