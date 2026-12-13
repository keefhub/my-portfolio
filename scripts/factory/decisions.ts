// `factory decisions <slug> [<slug>…] [--markdown]` (docs/factory/decisions.md): the decisions that narrow what was asked.
// The one parser of the `[auto: narrows …]` tags; `step` (the stops narrows-done and narrows-malformed) and `check:spec`'s
// NARROWS rule read it through this command. A reader: it writes nothing, takes no lock, needs no work branch.

import fs from "node:fs";
import { checkSlug, fail, parseArgs, refuse, say } from "./lib";

export type Narrowing = {
  slug: string;
  file: "story.md" | "spec.md";
  line: number;
  /** `intent §<n>` (as written) or `story`; empty for a malformed tag. */
  source: string;
  /** The tag as written. */
  tag: string;
  /** The line's text, tag removed, trimmed. */
  text: string;
  malformed: boolean;
  /** Cites the intent's §6 (the definition of done). */
  forbidden: boolean;
};

export type Decisions = { items: Narrowing[]; narrowings: number; malformed: number; forbidden: number };

const INTENT_TAG = /^\[auto: narrows intent (§([1-9]\d*)(?:\.\d+)?)\]$/;
const STORY_TAG = "[auto: narrows story]";
/** Anything that looks like an attempt at a narrowing tag (any case, any spacing): a candidate not in an exact form is malformed. */
const CANDIDATE = /\[\s*auto\s*:\s*narrow/gi;
const FENCE = /^\s*(`{3,}|~{3,})/;

/** The line with each inline code span blanked out (same length), so a tag quoted in backticks is not read. */
function maskCode(line: string): string {
  return line.replace(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, (m) => " ".repeat(m.length));
}

/** Every narrowing tag of one file's text, in line order; fenced code and inline code are not read. */
function parseText(slug: string, file: "story.md" | "spec.md", text: string): Narrowing[] {
  const out: Narrowing[] = [];
  const bad = (line: number, tag: string, body: string): void => {
    out.push({ slug, file, line, source: "", tag, text: body, malformed: true, forbidden: false });
  };
  let fence: { ch: string; len: number; line: number } | null = null;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const m = FENCE.exec(raw);
    if (fence !== null) {
      if (m !== null && m[1][0] === fence.ch && m[1].length >= fence.len && raw.trim() === m[1][0].repeat(m[1].length)) fence = null;
      continue;
    }
    if (m !== null) {
      fence = { ch: m[1][0], len: m[1].length, line: i + 1 };
      continue;
    }
    const masked = maskCode(raw);
    const found: { start: number; end: number }[] = [];
    CANDIDATE.lastIndex = 0;
    for (let c = CANDIDATE.exec(masked); c !== null; c = CANDIDATE.exec(masked)) {
      const close = masked.indexOf("]", c.index);
      const end = close === -1 ? raw.length : close + 1;
      found.push({ start: c.index, end });
      CANDIDATE.lastIndex = end;
    }
    if (found.length === 0) continue;
    let body = "";
    let from = 0;
    for (const f of found) {
      body += raw.slice(from, f.start);
      from = f.end;
    }
    body = (body + raw.slice(from)).replace(/\s+/g, " ").trim();
    for (const f of found) {
      const tag = raw.slice(f.start, f.end);
      const intent = INTENT_TAG.exec(tag);
      if (intent !== null) out.push({ slug, file, line: i + 1, source: `intent ${intent[1]}`, tag, text: body, malformed: false, forbidden: intent[2] === "6" });
      else if (tag === STORY_TAG && file === "spec.md") out.push({ slug, file, line: i + 1, source: "story", tag, text: body, malformed: false, forbidden: false });
      else bad(i + 1, tag, body);
    }
  }
  if (fence !== null) bad((fence as { line: number }).line, "unclosed fence", "");
  return out;
}

/** The decisions of the slug's story.md and spec.md (whichever exist), in slug, file, line order. REFUSED `no-story-<slug>` when a slug has neither, before anything else. */
export function readDecisions(slugs: string[]): Decisions {
  const dir = (s: string): string => `docs/features/${s}`;
  for (const s of slugs) if (!fs.existsSync(`${dir(s)}/story.md`) && !fs.existsSync(`${dir(s)}/spec.md`)) refuse(`no-story-${s}`);
  const items: Narrowing[] = [];
  for (const s of slugs) {
    for (const file of ["story.md", "spec.md"] as const) if (fs.existsSync(`${dir(s)}/${file}`)) items.push(...parseText(s, file, fs.readFileSync(`${dir(s)}/${file}`, "utf8")));
  }
  return { items, narrowings: items.filter((n) => !n.malformed).length, malformed: items.filter((n) => n.malformed).length, forbidden: items.filter((n) => n.forbidden).length };
}

/** The stop token the decisions end in, or null when the build may go on (malformed wins over §6). */
export const verdictOf = (d: Decisions): "narrows-malformed" | "narrows-done" | null => (d.malformed > 0 ? "narrows-malformed" : d.forbidden > 0 ? "narrows-done" : null);

/** The plain listing line of one decision. */
export const lineOf = (n: Narrowing): string => (n.malformed ? `MALFORMED ${n.slug} ${n.file}:${n.line} ${n.tag}` : `NARROWS ${n.slug} ${n.file}:${n.line} ${n.source} — ${n.text}`);

function markdownLine(n: Narrowing): string {
  const where = `\`${n.file}:${n.line}\``;
  if (n.malformed) return `- **${n.slug}** (${where}, ${n.tag}) **malformed**: ${n.text}`;
  return `- **${n.slug}** (${where}, ${n.source})${n.forbidden ? " **stops the run**" : ""}: ${n.text}`;
}

export function cmdDecisions(args: string[]): string {
  const p = parseArgs(args, [], ["markdown", "check"]);
  if (p.positional.length === 0) return refuse("no-slug");
  const slugs = p.positional.map((s) => checkSlug(s));
  const d = readDecisions(slugs);
  if (p.bools.has("check")) {
    // The spec lint's own NARROWS lines (check:spec prints them as they are): the malformed and §6 rules live here only.
    for (const n of d.items) {
      if (n.malformed) say(`FAIL NARROWS ${n.file}:${n.line} malformed tag ${n.tag}`);
      else if (n.forbidden) say(`WARN NARROWS ${n.file}:${n.line} narrows the definition of done: the build will stop for the owner`);
    }
    if (d.malformed === 0) say(`PASS NARROWS ${d.narrowings} narrowing decision(s) tagged`);
  } else if (p.bools.has("markdown")) {
    say("## Decisions that narrow what you asked for");
    say("");
    if (d.items.length === 0) say("None.");
    for (const n of d.items) say(markdownLine(n));
  } else {
    for (const n of d.items) say(lineOf(n));
  }
  const verdict = verdictOf(d);
  if (verdict !== null) return fail(verdict);
  return `${d.narrowings} narrowing(s)`;
}
