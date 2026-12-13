// `factory design-lint <goal>`: the fixed shape of a design file (rules DL-1 to DL-7 of docs/factory/design-stage.md).
// Code reads the design (the spec lint, the gate, the review brief, `design --check-complete`), so its shape is checked, not trusted.

import fs from "node:fs";
import path from "node:path";
import { boundaryRules, designFor, designPathOf, headerOf, runOrder, SECTIONS, sectionLines, sliceBlocks, sliceHeadings } from "./designModel";
import { checkSlug, fail, parseArgs, refuse, say } from "./lib";

export type Lint = { ok: boolean; broken: string[]; lines: string[] };

/** All seven rules over the design of `goal`. `broken` lists the rule ids that fail, in order; `lines` is the human output. */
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

  // DL-7: no slice has the goal's slug (a goal and a feature never share a folder name).
  if (slices.includes(goal)) bad("DL-7", `a slice has the goal's slug ${goal}`);

  broken.sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  return { ok: broken.length === 0, broken, lines };
}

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
