// The input brief of a review: what the reviewer must read in full, written by the conveyor itself because the headless
// reviewer could not run git. `feature-review-input.md` holds the completion digest's path, the files the slice changed and
// the slice's whole diff; `risk-review-<N>-input.md` holds the Step's uncommitted diff, its untracked files and the gate's verdict.

import fs from "node:fs";
import path from "node:path";
import { bookkeeping, git, IGNORED, runDir, writeFileDeep } from "./lib";
import { gatePath } from "./gates";
import { stepManifest } from "./tree";

const FILE_CAP = 200_000;

const fence = (text: string): string => "```\n" + text.replace(/\s+$/, "") + "\n```\n";

/** The commit before the slice's first commit: the parent of the oldest `docs(<slug>): add the spec` or `feat(<slug>)` commit, else origin/develop. */
export function sliceBase(slug: string): string {
  const log = git(["log", "--format=%H%x09%s", "--reverse", "HEAD"]).out.split("\n");
  for (const l of log) {
    const [sha, subject] = [l.slice(0, l.indexOf("\t")), l.slice(l.indexOf("\t") + 1)];
    if (sha === "" || !(subject.startsWith(`docs(${slug}): add the spec`) || subject.startsWith(`feat(${slug})`))) continue;
    const parent = git(["rev-parse", `${sha}^`]);
    if (parent.status === 0) return parent.out.trim();
  }
  for (const ref of ["origin/develop", "develop"]) if (git(["rev-parse", "--verify", "--quiet", ref]).status === 0) return ref;
  return "origin/develop";
}

/** Writes `.run-logs/<slug>/briefs/feature-review-input.md` and returns its path. */
export function writeFeatureReviewInput(slug: string, digest: string): string {
  const base = sliceBase(slug);
  const skip = bookkeeping(slug).map((p) => `:(exclude)${p}`);
  const names = git(["diff", "--name-only", `${base}...HEAD`, "--", ".", ...skip]);
  const diff = git(["diff", "--no-color", "--no-ext-diff", `${base}...HEAD`, "--", ".", ...skip]);
  const file = path.join(runDir(slug), "briefs", "feature-review-input.md");
  writeFileDeep(
    file,
    [
      `# Feature review input: ${slug}`,
      "",
      "The conveyor wrote this file. The diff is below; read it in full. Do not try to run git.",
      "",
      `Base: ${base} (the commit before the slice's first commit)`,
      `Completion digest (the build and the feature's own e2e spec): ${digest}`,
      "",
      "## Files changed by the slice",
      "",
      names.status === 0 ? fence(names.out) : "(the list could not be read)\n",
      `## Diff (git diff ${base}...HEAD, without events.jsonl and log.md)`,
      "",
      diff.status === 0 ? fence(diff.out) : `(the diff could not be read: ${diff.err.trim()})\n`,
    ].join("\n"),
  );
  return file;
}

/** Writes `.run-logs/<slug>/briefs/risk-review-<step>-input.md` and returns its path. */
export function writeRiskReviewInput(slug: string, step: number): string {
  const skip = bookkeeping(slug).map((p) => `:(exclude)${p}`);
  const diff = git(["diff", "HEAD", "--no-color", "--no-ext-diff", "--", ".", ":(exclude).run-logs", ":(exclude)AGENTS.md", ...skip]);
  const manifest = new Set(stepManifest(slug, step) ?? []);
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"])
    .out.split("\0")
    .filter((p) => p !== "" && !IGNORED(p) && !bookkeeping(slug).includes(p) && p !== "next-env.d.ts")
    .sort();
  const parts: string[] = [];
  for (const p of untracked) {
    let text: string;
    try {
      const buf = fs.readFileSync(p);
      text = buf.includes(0) ? "(binary file, not shown)" : buf.length > FILE_CAP ? buf.subarray(0, FILE_CAP).toString("utf8") + "\n(cut off here: the file is longer)" : buf.toString("utf8");
    } catch {
      text = "(could not be read)";
    }
    parts.push(`### ${p}${manifest.has(p) ? "" : " (not in the Step's manifest)"}\n\n${fence(text)}`);
  }
  const gate = gatePath(slug, step);
  const file = path.join(runDir(slug), "briefs", `risk-review-${step}-input.md`);
  writeFileDeep(
    file,
    [
      `# Risk review input: ${slug} step ${step}`,
      "",
      "The conveyor wrote this file. The diff is below; read it in full. Do not try to run git.",
      "",
      `Step packet: ${path.join(runDir(slug), `step-${step}.md`)}`,
      `Gate verdict (the mechanical check's tier and escalations): ${gate}`,
      "",
      "## Uncommitted diff (git diff HEAD)",
      "",
      diff.status === 0 ? fence(diff.out) : `(the diff could not be read: ${diff.err.trim()})\n`,
      "## Untracked files (full content)",
      "",
      parts.length === 0 ? "None.\n" : parts.join("\n"),
    ].join("\n"),
  );
  return file;
}
