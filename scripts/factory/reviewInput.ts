// The input brief of a review: what the reviewer must read in full, written by the conveyor itself because the headless
// reviewer could not run git. The brief is an index (`feature-review-input.md`, `risk-review-<N>-input.md`) that lists the
// digest or packet and gate paths, the changed files and one `PART: <path>` line per part file; the diff and the untracked
// files' contents are in the part files (`...-input-<k>.md`), each at most PART_CAP bytes (the reviewer's Read tool refuses
// more than 256 KB). The feature review covers only the paths touched by commits whose subject names `(<slug>)`.

import fs from "node:fs";
import path from "node:path";
import { bookkeeping, git, gitLiteral, IGNORED, readJson, runDir, writeFileDeep } from "./lib";
import { gatePath, type GateFile } from "./gates";
import { guardSection, readAllGuards, readGuards } from "./guards";
import { stepManifest } from "./tree";
import { config } from "./config";

const FILE_CAP = 200_000;
export const PART_CAP = 60_000;
const BODY_CAP = 56_000; // room left for the part header and the fences

const fence = (text: string): string => "```\n" + text.replace(/\s+$/, "") + "\n```\n";

/** The commit before the slice's first commit: the parent of the oldest `docs(<slug>): add the spec` or `feat(<slug>)` commit, else origin/<base branch>. */
export function sliceBase(slug: string): string {
  const log = git(["log", "--format=%H%x09%s", "--reverse", "HEAD"]).out.split("\n");
  for (const l of log) {
    const [sha, subject] = [l.slice(0, l.indexOf("\t")), l.slice(l.indexOf("\t") + 1)];
    if (sha === "" || !(subject.startsWith(`docs(${slug}): add the spec`) || subject.startsWith(`feat(${slug})`))) continue;
    const parent = git(["rev-parse", `${sha}^`]);
    if (parent.status === 0) return parent.out.trim();
  }
  const base = config().baseBranch;
  for (const ref of [`origin/${base}`, base]) if (git(["rev-parse", "--verify", "--quiet", ref]).status === 0) return ref;
  return `origin/${base}`;
}

type Item = { title: string; body: string };

/** Splits one item's text at line boundaries into pieces of at most `cap` bytes. */
function pieces(text: string, cap: number): string[] {
  const out: string[] = [];
  let cur = "";
  const push = (): void => {
    if (cur !== "") out.push(cur);
    cur = "";
  };
  for (const line of text.split("\n")) {
    let rest = line + "\n";
    while (Buffer.byteLength(rest) > cap) {
      let cut = cap;
      while (cut > 0 && (Buffer.from(rest).subarray(0, cut)[cut - 1]! & 0xc0) === 0x80) cut--; // keep a character whole
      const head = Buffer.from(rest).subarray(0, cut).toString("utf8");
      push();
      out.push(head);
      rest = rest.slice(head.length);
    }
    if (Buffer.byteLength(cur) + Buffer.byteLength(rest) > cap) push();
    cur += rest;
  }
  push();
  return out;
}

/** Packs the items into parts of at most PART_CAP bytes; an item over the cap is split across consecutive parts. */
function packParts(items: Item[]): string[][] {
  const blocks: string[] = [];
  for (const it of items) {
    if (Buffer.byteLength(it.body) <= BODY_CAP) {
      blocks.push(`### ${it.title}\n\n${fence(it.body)}`);
      continue;
    }
    const ps = pieces(it.body, BODY_CAP);
    ps.forEach((t, i) => blocks.push(`### ${it.title} (piece ${i + 1} of ${ps.length}; this item's text is split across consecutive parts, read them in order)\n\n${fence(t)}`));
  }
  const parts: string[][] = [];
  let cur: string[] = [];
  let size = 0;
  for (const b of blocks) {
    const n = Buffer.byteLength(b) + 1;
    if (cur.length > 0 && size + n > BODY_CAP + 2_000) {
      parts.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(b);
    size += n;
  }
  if (cur.length > 0) parts.push(cur);
  return parts;
}

/** Writes the part files `<stem>-<k>.md` (removing older ones) and returns their paths, in order. */
function writeParts(slug: string, stem: string, title: string, items: Item[]): string[] {
  const dir = path.join(runDir(slug), "briefs");
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (new RegExp(`^${stem}-\\d+\\.md$`).test(f)) fs.rmSync(path.join(dir, f));
  const packed = packParts(items);
  const list = packed.length === 0 ? [[] as string[]] : packed;
  return list.map((blocks, i) => {
    const file = path.join(dir, `${stem}-${i + 1}.md`);
    writeFileDeep(
      file,
      [`# ${title}, part ${i + 1} of ${list.length}`, "", "The conveyor wrote this file. Read it in full. Do not try to run git.", "", blocks.length === 0 ? "Nothing here.\n" : blocks.join("\n")].join("\n"),
    );
    return file;
  });
}

/** Splits `git diff` output into one item per file. */
function diffItems(out: string): Item[] {
  return out
    .split(/^(?=diff --git )/m)
    .filter((c) => c.trim() !== "")
    .map((c) => ({ title: `Diff of ${/^diff --git a\/(.*?) b\/.*$/m.exec(c)?.[1] ?? "(unknown file)"}`, body: c }));
}

/** The paths touched by the commits of base..HEAD whose subject names `(<slug>)`, bookkeeping left out. */
function slicePaths(slug: string, base: string): string[] {
  const log = git(["log", "--format=%H%x09%s", `${base}..HEAD`]).out.split("\n");
  const set = new Set<string>();
  for (const l of log) {
    const tab = l.indexOf("\t");
    if (tab < 0 || !l.slice(tab + 1).includes(`(${slug})`)) continue;
    for (const p of gitLiteral(["show", "--no-color", "--name-only", "--format=", "-z", l.slice(0, tab)]).out.split("\0")) if (p !== "") set.add(p);
  }
  const skip = new Set(bookkeeping(slug));
  return [...set].filter((p) => !skip.has(p)).sort();
}

/** Commits after `base` that touch the slice's paths but belong to another slice (a later slice, or a thermos fix it
 *  hosts): their changes are in the diff, so the reviewer is told whose they are, and does not blame this slice's Steps. */
function otherCommits(slug: string, base: string, paths: string[]): string[] {
  if (paths.length === 0) return [];
  return gitLiteral(["log", "--no-color", "--format=%h%x09%s", `${base}..HEAD`, "--", ...paths])
    .out.split("\n")
    .filter((l) => l.includes("\t") && !l.slice(l.indexOf("\t") + 1).includes(`(${slug})`))
    .map((l) => `- ${l.replace("\t", " ")}: ${gitLiteral(["show", "--no-color", "--name-only", "--format=", l.slice(0, l.indexOf("\t")), "--", ...paths]).out.split("\n").filter(Boolean).join(", ")}`);
}

const partLines = (parts: string[]): string[] => (parts.length === 0 ? [] : parts.map((p) => `PART: ${p}`));

/** The spec file of each distinct guard test, once each (the reviewer opens it to judge the guard). */
function guardFiles(all: { file: string }[]): { label: string; file: string }[] {
  return [...new Set(all.map((g) => g.file))].map((file) => ({ label: "a guard test's spec file", file }));
}

/** The checklist at the top of an index: every file the reviewer must read and list in `read`, numbered, with the count.
 *  A review whose `read` misses one of them is `review-incomplete` and costs a whole re-dispatch. */
function checklist(index: string, parts: string[], extra: { label: string; file: string }[]): string[] {
  const items = [`the index itself: ${index}`, ...parts.map((p, i) => `part ${i + 1} of ${parts.length}: ${p}`), ...extra.map((e) => `${e.label}: ${e.file}`)];
  return [`## Read all ${items.length} of these and list each one in \`read\``, "", ...items.map((t, i) => `${i + 1}. ${t}`), ""];
}

/** Writes the feature review's index `.run-logs/<slug>/briefs/feature-review-input.md` and its part files; returns the index path. */
export function writeFeatureReviewInput(slug: string, digest: string): string {
  const base = sliceBase(slug);
  const paths = slicePaths(slug, base);
  const names = paths.length === 0 ? { status: 0, out: "" } : gitLiteral(["diff", "--name-only", `${base}...HEAD`, "--", ...paths]);
  const diff = paths.length === 0 ? { status: 0, out: "", err: "" } : gitLiteral(["diff", "--no-color", "--no-ext-diff", `${base}...HEAD`, "--", ...paths]);
  const parts = writeParts(slug, "feature-review-input", `Feature review input: ${slug}`, diff.status === 0 ? diffItems(diff.out) : [{ title: "Diff", body: `(the diff could not be read: ${diff.err.trim()})` }]);
  const file = path.join(runDir(slug), "briefs", "feature-review-input.md");
  writeFileDeep(
    file,
    [
      `# Feature review input: ${slug} (index)`,
      "",
      ...checklist(file, parts, [{ label: "the completion digest", file: digest }, ...guardFiles(readAllGuards(slug))]),
      `The conveyor wrote this index and ${parts.length} part file${parts.length === 1 ? "" : "s"}. The diff is in the part files listed below; read this index and every part in full. Do not try to run git.`,
      "",
      `Base: ${base} (the commit before the slice's first commit)`,
      `Completion digest (the build and the feature's own e2e spec): ${digest}`,
      `Scope: only the paths touched by commits whose subject contains (${slug}); diff ${base}...HEAD on those paths, without events.jsonl and log.md.`,
      "",
      "## Parts",
      "",
      ...partLines(parts),
      "",
      "## Files changed by the slice",
      "",
      names.status === 0 ? fence(names.out) : "(the list could not be read)\n",
      ...guardSection(readAllGuards(slug)),
      ...otherSection(otherCommits(slug, base, paths)),
    ].join("\n"),
  );
  return file;
}

const otherSection = (lines: string[]): string[] =>
  lines.length === 0
    ? []
    : [
        "",
        "## Changes made by other slices",
        "",
        "These commits are not this slice's, but they changed files the slice touched after its base, so their changes show in the diff. A change they made is theirs: never report it as a regression or a deviation of this slice's Steps; compare a Step with the code as the commit before it left it.",
        "",
        ...lines,
        "",
      ];

/** Writes the risk review's index `.run-logs/<slug>/briefs/risk-review-<step>-input.md` and its part files; returns the index path. */
export function writeRiskReviewInput(slug: string, step: number): string {
  const skip = bookkeeping(slug).map((p) => `:(exclude)${p}`);
  const diff = git(["diff", "HEAD", "--no-color", "--no-ext-diff", "--", ".", ":(exclude).run-logs", ":(exclude)AGENTS.md", ...skip]);
  const manifest = new Set(stepManifest(slug, step) ?? []);
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"])
    .out.split("\0")
    .filter((p) => p !== "" && !IGNORED(p) && !bookkeeping(slug).includes(p) && p !== "next-env.d.ts")
    .sort();
  const items: Item[] = diff.status === 0 ? diffItems(diff.out) : [{ title: "Diff", body: `(the diff could not be read: ${diff.err.trim()})` }];
  for (const p of untracked) {
    let text: string;
    try {
      const buf = fs.readFileSync(p);
      text = buf.includes(0) ? "(binary file, not shown)" : buf.length > FILE_CAP ? buf.subarray(0, FILE_CAP).toString("utf8") + "\n(cut off here: the file is longer)" : buf.toString("utf8");
    } catch {
      text = "(could not be read)";
    }
    items.push({ title: `Untracked file ${p}${manifest.has(p) ? "" : " (not in the Step's manifest)"}`, body: text });
  }
  const parts = writeParts(slug, `risk-review-${step}-input`, `Risk review input: ${slug} step ${step}`, items);
  const gate = gatePath(slug, step);
  const file = path.join(runDir(slug), "briefs", `risk-review-${step}-input.md`);
  writeFileDeep(
    file,
    [
      `# Risk review input: ${slug} step ${step} (index)`,
      "",
      ...checklist(file, parts, [{ label: "the step packet", file: path.join(runDir(slug), `step-${step}.md`) }, { label: "the gate verdict", file: gate }, ...guardFiles(readGuards(slug, step))]),
      `The conveyor wrote this index and ${parts.length} part file${parts.length === 1 ? "" : "s"}. The uncommitted diff (git diff HEAD) and the untracked files' full content are in the part files listed below; read this index and every part in full. Do not try to run git.`,
      "",
      `Step packet: ${path.join(runDir(slug), `step-${step}.md`)}`,
      `Gate verdict (the mechanical check's tier and escalations): ${gate}`,
      "",
      "## Parts",
      "",
      ...partLines(parts),
      "",
      ...guardSection(readGuards(slug, step)),
      ...gateWarningSection(slug, step),
    ].join("\n"),
  );
  return file;
}

/** The gate's WARN lines, for the reviewer to judge (empty when there are none). */
function gateWarningSection(slug: string, step: number): string[] {
  const g = readJson<GateFile>(gatePath(slug, step));
  const w = g?.warnings ?? [];
  if (w.length === 0) return [];
  return ["", "## Gate warnings", "", "The mechanical check printed these warnings. Judge each: is it a real problem in this Step's work or harmless?", "", ...w.map((x) => `- ${x}`), ""];
}
