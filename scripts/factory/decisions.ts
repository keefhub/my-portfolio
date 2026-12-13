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

const OPEN = "[auto: narrows";
const INTENT_TAG = /^\[auto: narrows intent (§\d+(?:\.\d+)*)\]$/;
const STORY_TAG = "[auto: narrows story]";

/** Every narrowing tag of one file's text, in line order; a fenced code block is not read. */
function parseText(slug: string, file: "story.md" | "spec.md", text: string): Narrowing[] {
  const out: Narrowing[] = [];
  let fenced = false;
  text.split("\n").forEach((raw, i) => {
    if (/^\s*(```|~~~)/.test(raw)) {
      fenced = !fenced;
      return;
    }
    if (fenced || !raw.includes(OPEN)) return;
    const tags: string[] = [];
    let rest = "";
    let from = 0;
    for (;;) {
      const at = raw.indexOf(OPEN, from);
      if (at === -1) break;
      rest += raw.slice(from, at);
      const close = raw.indexOf("]", at);
      const end = close === -1 ? raw.length : close + 1;
      tags.push(raw.slice(at, end));
      from = end;
    }
    rest += raw.slice(from);
    const body = rest.replace(/\s+/g, " ").trim();
    for (const tag of tags) {
      const intent = INTENT_TAG.exec(tag);
      const story = tag === STORY_TAG && file === "spec.md";
      if (intent === null && !story) out.push({ slug, file, line: i + 1, source: "", tag, text: body, malformed: true, forbidden: false });
      else {
        const source = intent === null ? "story" : `intent ${intent[1]}`;
        out.push({ slug, file, line: i + 1, source, tag, text: body, malformed: false, forbidden: intent !== null && /^§6(\.\d+)*$/.test(intent[1]) });
      }
    }
  });
  return out;
}

/** The decisions of the slugs' story.md (`storyOptional`: a slug with no story is read from its spec alone, as `step` does) (and spec.md when present), in slug, file, line order. REFUSED `no-story-<slug>` before anything else. */
export function readDecisions(slugs: string[], o: { storyOptional?: boolean } = {}): Decisions {
  const dir = (s: string): string => `docs/features/${s}`;
  if (o.storyOptional !== true) for (const s of slugs) if (!fs.existsSync(`${dir(s)}/story.md`)) refuse(`no-story-${s}`);
  const items: Narrowing[] = [];
  for (const s of slugs) {
    if (fs.existsSync(`${dir(s)}/story.md`)) items.push(...parseText(s, "story.md", fs.readFileSync(`${dir(s)}/story.md`, "utf8")));
    if (fs.existsSync(`${dir(s)}/spec.md`)) items.push(...parseText(s, "spec.md", fs.readFileSync(`${dir(s)}/spec.md`, "utf8")));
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
  const p = parseArgs(args, [], ["markdown"]);
  if (p.positional.length === 0) return refuse("no-slug");
  const slugs = p.positional.map((s) => checkSlug(s));
  const d = readDecisions(slugs);
  if (p.bools.has("markdown")) {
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
