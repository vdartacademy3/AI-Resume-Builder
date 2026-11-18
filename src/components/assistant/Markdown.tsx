import { Fragment, type ReactNode } from "react";

/**
 * A small Markdown renderer for assistant replies: headings, paragraphs, bullet and numbered
 * lists, block quotes, fenced code blocks, and inline bold, italic, code and links.
 *
 * It builds React elements (never raw HTML), so model output cannot inject markup or scripts.
 * It also copes with half-written Markdown while a reply is still streaming in.
 */
export function Markdown({ text }: { text: string }) {
  return <div className="space-y-3 break-words">{renderBlocks(text)}</div>;
}

type Block =
  | { kind: "code"; lang: string; body: string }
  | { kind: "heading"; level: number; body: string }
  | { kind: "list"; ordered: boolean; start: number; items: string[] }
  | { kind: "quote"; body: string }
  | { kind: "rule" }
  | { kind: "paragraph"; body: string };

const BULLET = /^\s*[-*+•]\s+(.*)$/;
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/;

function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*```\s*([\w+-]*)/);
    if (fence) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i += 1; // closing fence (absent while streaming)
      blocks.push({ kind: "code", lang: fence[1], body: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      blocks.push({ kind: "heading", level: heading[1].length, body: heading[2] });
      i += 1;
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      blocks.push({ kind: "rule" });
      i += 1;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]))
        body.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push({ kind: "quote", body: body.join("\n") });
      continue;
    }
    const bullet = BULLET.test(line);
    const numbered = line.match(NUMBERED);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      const pattern = ordered ? NUMBERED : BULLET;
      const items: string[] = [];
      while (i < lines.length) {
        const match = lines[i].match(pattern);
        if (match) {
          items.push(ordered ? match[2] : match[1]);
        } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) {
          items[items.length - 1] += ` ${lines[i].trim()}`; // wrapped continuation line
        } else {
          break;
        }
        i += 1;
      }
      blocks.push({ kind: "list", ordered, start: numbered ? Number(numbered[1]) : 1, items });
      continue;
    }
    const body: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(```|#{1,6}\s|>)/.test(lines[i]) &&
      !BULLET.test(lines[i]) &&
      !NUMBERED.test(lines[i])
    ) {
      body.push(lines[i++]);
    }
    blocks.push({ kind: "paragraph", body: body.join("\n") });
  }
  return blocks;
}

function renderBlocks(text: string): ReactNode[] {
  return parseBlocks(text).map((block, index) => {
    switch (block.kind) {
      case "code":
        return (
          <pre
            key={index}
            className="overflow-x-auto rounded-lg bg-foreground/90 p-3 font-mono text-xs leading-5 text-background"
          >
            {block.lang && (
              <span className="mb-1 block text-[10px] uppercase tracking-wider opacity-60">
                {block.lang}
              </span>
            )}
            <code>{block.body}</code>
          </pre>
        );
      case "heading": {
        const className = block.level <= 2 ? "font-display text-base font-bold" : "font-semibold";
        return (
          <p key={index} className={className} role="heading" aria-level={block.level}>
            {renderInline(block.body)}
          </p>
        );
      }
      case "list": {
        const items = block.items.map((item, itemIndex) => (
          <li key={itemIndex}>{renderInline(item)}</li>
        ));
        return block.ordered ? (
          <ol key={index} start={block.start} className="list-decimal space-y-1 pl-5">
            {items}
          </ol>
        ) : (
          <ul key={index} className="list-disc space-y-1 pl-5">
            {items}
          </ul>
        );
      }
      case "quote":
        return (
          <blockquote key={index} className="border-l-2 border-primary/40 pl-3 italic">
            {renderInline(block.body)}
          </blockquote>
        );
      case "rule":
        return <hr key={index} className="border-border" />;
      default:
        return (
          <p key={index} className="whitespace-pre-line">
            {renderInline(block.body)}
          </p>
        );
    }
  });
}

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(\[[^\]\n]+\]\([^)\s]+\))/g;

function renderInline(text: string): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    const token = match[0];
    if (match[1]) {
      parts.push(
        <code key={key++} className="rounded bg-foreground/10 px-1 py-0.5 font-mono text-[0.85em]">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (match[2]) {
      parts.push(<strong key={key++}>{renderInline(token.slice(2, -2))}</strong>);
    } else if (match[3]) {
      parts.push(<em key={key++}>{renderInline(token.slice(1, -1))}</em>);
    } else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const href = link?.[2] ?? "";
      if (link && /^https?:\/\//i.test(href)) {
        parts.push(
          <a
            key={key++}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2"
          >
            {link[1]}
          </a>,
        );
      } else {
        parts.push(link?.[1] ?? token);
      }
    }
    last = index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.map((part, i) => <Fragment key={i}>{part}</Fragment>);
}
