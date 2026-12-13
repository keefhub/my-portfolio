// `factory design-lint <goal>`: the fixed shape of a design file (rules DL-1 to DL-6 of docs/factory/design-stage.md).
// Code reads the design (the spec lint, the gate, the review brief, `design --check-complete`), so its shape is checked, not trusted.

import fs from "node:fs";
import path from "node:path";
import { checkSlug, designFor, designPathOf, fail, parseArgs, refuse, say, sectionLines, sliceHeadings } from "./lib";

/** The `##` sections of a design, in their fixed order (the header above them is the file's first part). */
export const SECTIONS = ["Modules", "Shared helpers", "Extension points", "Boundaries", "Slices"];

export type SliceBlock = { slug: string; adds: string[]; changes: string[]; addsRaw: string[]; changesRaw: string[] };
export type RunOrderRow = { slug: string; blocked: boolean };

/** The slices of a decomposition's `## Run order` table, in order, each with whether its Status is BLOCKED. */
export function runOrder(decomposition: string): RunOrderRow[] {
  const rows: RunOrderRow[] = [];
  for (const line of sectionLines(decomposition, "Run order")) {
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length < 4) continue;
    const slug = cells[1].replace(/`/g, "").trim();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) continue; // the header and the divider row
    rows.push({ slug, blocked: /^BLOCKED/i.test(cells[cells.length - 1].replace(/[`*]/g, "")) });
  }
  return rows;
}

/** One block per `### <slug>` under `## Slices`: the raw bullet lines of Adds and Changes, and the backticked paths among them. */
export function sliceBlocks(design: string): SliceBlock[] {
  const blocks: SliceBlock[] = [];
  let cur: SliceBlock | null = null;
  let field: "adds" | "changes" | null = null;
  for (const line of sectionLines(design, "Slices")) {
    const h = /^### (.+?)\s*$/.exec(line);
    if (h) {
      cur = { slug: h[1], adds: [], changes: [], addsRaw: [], changesRaw: [] };
      blocks.push(cur);
      field = null;
      continue;
    }
    if (cur === null) continue;
    if (/^Adds:\s*$/.test(line)) field = "adds";
    else if (/^Changes:\s*$/.test(line)) field = "changes";
    else if (/^[A-Za-z][A-Za-z ]*:/.test(line)) field = null; // `Uses:` or any other label
    else if (field !== null && /^\s*-/.test(line)) {
      const raw = line.trim();
      cur[field === "adds" ? "addsRaw" : "changesRaw"].push(raw);
      const m = /^-\s+`([^`]+)`\s*$/.exec(raw);
      if (m) cur[field].push(m[1]);
    }
  }
  return blocks;
}

/** The text before the first `## ` heading. */
function headerOf(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    if (/^## /.test(line)) break;
    out.push(line);
  }
  return out;
}

export type Lint = { ok: boolean; broken: string[]; lines: string[] };

/** All six rules over the design of `goal`. `broken` lists the rule ids that fail, in order; `lines` is the human output. */
export function lintDesign(goal: string): Lint {
  const file = designPathOf(goal);
  const lines: string[] = [];
  const broken: string[] = [];
  const bad = (rule: string, why: string): void => {
    if (!broken.includes(rule)) broken.push(rule);
    lines.push(`${rule} ${why}`);
  };
  if (!fs.existsSync(file)) {
    bad("DL-1", `${file} does not exist`);
    return { ok: false, broken, lines };
  }
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");

  // DL-1: the sections, in order, each once.
  const headings = text.split("\n").filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim());
  const known = headings.filter((h) => SECTIONS.includes(h));
  for (const name of SECTIONS) {
    const n = known.filter((h) => h === name).length;
    if (n !== 1) bad("DL-1", `section "## ${name}" appears ${n} times (want exactly once)`);
  }
  if (broken.length === 0 && known.join("|") !== SECTIONS.join("|")) bad("DL-1", `the sections are out of order: ${known.join(", ")} (want ${SECTIONS.join(", ")})`);

  // DL-2: the header.
  const header = headerOf(text);
  const field = (name: string): string | null => {
    for (const l of header) {
      const m = new RegExp(`^${name}:[ \\t]*(.*?)[ \\t]*$`).exec(l);
      if (m) return m[1].replace(/`/g, "");
    }
    return null;
  };
  const status = field("Status");
  if (status !== "draft" && status !== "reviewed") bad("DL-2", `the header needs "Status: draft" or "Status: reviewed" (got ${status === null ? "none" : `"${status}"`})`);
  const intent = field("Intent");
  const decomposition = field("Decomposition");
  if (intent === null || intent === "") bad("DL-2", 'the header needs an "Intent:" line naming the intent file');
  else if (!fs.existsSync(intent)) bad("DL-2", `Intent names ${intent}, which does not exist`);
  if (decomposition === null || decomposition === "") bad("DL-2", 'the header needs a "Decomposition:" line naming the decomposition file');
  else if (!fs.existsSync(decomposition)) bad("DL-2", `Decomposition names ${decomposition}, which does not exist`);

  // DL-3: one `###` per slice of the run order that is not BLOCKED, in the same order, no other.
  const slices = sliceHeadings(text);
  const decompFile = decomposition !== null && decomposition !== "" && fs.existsSync(decomposition) ? decomposition : `docs/requirements/${goal}.md`;
  if (fs.existsSync(decompFile)) {
    const want = runOrder(fs.readFileSync(decompFile, "utf8")).filter((r) => !r.blocked).map((r) => r.slug);
    if (slices.join("|") !== want.join("|")) bad("DL-3", `the slices are [${slices.join(", ")}] but the run order (without BLOCKED) is [${want.join(", ")}]`);
  } else bad("DL-3", `no decomposition to compare the slices with (${decompFile})`);

  // DL-4: Adds and Changes entries.
  const blocks = sliceBlocks(text);
  const added = new Map<string, string>();
  for (const b of blocks) {
    for (const raw of [...b.addsRaw, ...b.changesRaw]) if (!/^-\s+`[^`]+`\s*$/.test(raw)) bad("DL-4", `${b.slug}: "${raw}" is not one backticked path`);
    for (const p of b.adds) {
      const other = added.get(p);
      if (other !== undefined) bad("DL-4", `${p} is added by ${other} and by ${b.slug}`);
      else added.set(p, b.slug);
    }
    for (const p of b.changes) {
      const owner = added.get(p);
      const earlier = owner !== undefined && owner !== b.slug; // only an earlier slice's addition counts
      if (!earlier && !fs.existsSync(p)) bad("DL-4", `${b.slug} changes ${p}, which does not exist and no earlier slice adds`);
    }
  }

  // DL-5: Used by names slices of the design.
  const names = new Set(slices);
  const body = [...sectionLines(text, "Shared helpers"), ...sectionLines(text, "Extension points")];
  for (const l of body) {
    const m = /Used by:(.*)$/.exec(l);
    if (!m) continue;
    for (const t of m[1].matchAll(/`([^`]+)`/g)) if (!names.has(t[1])) bad("DL-5", `"Used by" names ${t[1]}, which is not a slice under ## Slices`);
  }

  // DL-6: Boundaries numbered B1, B2, ...
  const rules = boundaryRules(text);
  if (rules.length === 0) bad("DL-6", "## Boundaries has no rule");
  rules.forEach((r, i) => {
    if (r.n === null) bad("DL-6", `a Boundaries line does not start "B<n>:": ${r.line.trim().slice(0, 80)}`);
    else if (r.n !== i + 1) bad("DL-6", `Boundaries line ${i + 1} is numbered B${r.n} (want B${i + 1})`);
  });

  broken.sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  return { ok: broken.length === 0, broken, lines };
}

/** The bullet lines of `## Boundaries`, each with its `B<n>` number (null when the line has none). The one reader of the section. */
export function boundaryRules(design: string): { line: string; n: number | null }[] {
  return sectionLines(design, "Boundaries")
    .filter((l) => /^\s*-/.test(l))
    .map((line) => {
      const m = /^\s*-\s+B(\d+):/.exec(line);
      return { line, n: m ? Number(m[1]) : null };
    });
}

/** The numbers of the Boundaries rules of a design text (`B<n>:` lines). */
export const boundaryNumbers = (design: string): number[] => boundaryRules(design).flatMap((r) => (r.n === null ? [] : [r.n]));

export function cmdDesignLint(args: string[]): string {
  const p = parseArgs(args, []);
  const goal = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  const r = lintDesign(goal);
  for (const l of r.lines) say(l);
  if (!r.ok) return fail(r.broken[0]);
  return `${path.basename(designPathOf(goal))}: every rule holds`;
}

/** `factory design-adds <slice>`: the design that names the slice, then its `Adds:` paths, one per line. Nothing is printed when
 *  no design names the slice; two designs naming it is REFUSED `design-ambiguous`. The one reader `check:spec` asks. */
export function cmdDesignAdds(args: string[]): string {
  const p = parseArgs(args, []);
  const slice = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  const design = designFor(slice);
  if (design === null) return "no design names the slice";
  say(design.file);
  const block = sliceBlocks(fs.readFileSync(design.file, "utf8")).find((b) => b.slug === slice);
  for (const a of block?.adds ?? []) say(a);
  return `${design.file}: ${block?.adds.length ?? 0} path(s)`;
}
