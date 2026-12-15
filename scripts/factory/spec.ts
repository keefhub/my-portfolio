// Reads Section 8 of a feature's spec.md: the Steps, their Files manifest and their Verify commands. It follows the
// same block rules as scripts/check-task.sh and scripts/step-packet.sh. That is a second parser of the same text, so
// e2e/factory-conveyor.spec.ts (E2E-30) runs both over every real spec and fails on any difference in Files and Risk only;
// `commands` and `named` are not cross-checked against check-task.sh.

import crypto from "node:crypto";
import fs from "node:fs";

export type StepInfo = {
  number: number;
  title: string;
  files: { verb: string; path: string }[];
  risk: "high" | "low" | null; // the first word of the Risk line
  commands: string[]; // the Step's single-test commands, without a leading `npm run build && `
  named: string[]; // e2e/ paths the Step names outside Verify, Record and Stop-if
  tests: string[]; // e2e/ paths of its Tests field and of its Verify commands: the test files the Step owns
  change: string[]; // the lines of its Change field, as written (the plan lint reads which files they describe)
  text: string; // the whole Step block, heading included
};

/** A Step added after a stop or a review to fix something already built is headed with one of these (`thermos fix (<id>)`
 *  by `thermosFix.ts`, `completion fix` by a spec revision after a completion failure). Only such a Step may carry
 *  `[regression]` tests, which pass before the new code because the behaviour they cover is already built. */
export const THERMOS_FIX_HEADING = "thermos fix (";
export const FIX_STEP_HEADINGS: readonly string[] = [THERMOS_FIX_HEADING, "completion fix"];
export const isFixStepTitle = (heading: string): boolean => FIX_STEP_HEADINGS.some((h) => heading.includes(h));

export const specPath = (slug: string): string => `docs/features/${slug}/spec.md`;

/** sha256 of the feature's spec.md (null when there is none): a recorded red check holds only for the spec it ran under. */
export function specHash(slug: string): string | null {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(specPath(slug))).digest("hex");
  } catch {
    return null;
  }
}

function section8(slug: string): string[] | null {
  let text: string;
  try {
    text = fs.readFileSync(specPath(slug), "utf8");
  } catch {
    return null;
  }
  const out: string[] = [];
  let on = false;
  for (const line of text.split("\n")) {
    if (/^## 8[. ]/.test(line)) {
      on = true;
      continue;
    }
    if (on && /^## /.test(line) && !/^## Phase/.test(line)) break;
    if (on) out.push(line);
  }
  return on ? out : null;
}

const STEP_HEAD = /^### Step (\d+)/;

export function listSteps(slug: string): number[] | null {
  const lines = section8(slug);
  if (lines === null) return null;
  return lines.map((l) => STEP_HEAD.exec(l)).filter((m): m is RegExpExecArray => m !== null).map((m) => Number(m[1]));
}

export function readStep(slug: string, number: number): StepInfo | null {
  const lines = section8(slug);
  if (lines === null) return null;
  let inside = false;
  let field = "head";
  let title = "";
  let found = false;
  const fields: Record<string, string[]> = {};
  for (const line of lines) {
    const head = STEP_HEAD.exec(line);
    if (head) {
      inside = Number(head[1]) === number;
      if (inside) {
        found = true;
        field = "head";
        title = line.replace(/^### Step \d+\s*[-—–:.]*\s*/, "").trim();
      }
      continue;
    }
    if (/^## Phase/.test(line)) inside = false;
    if (!inside) continue;
    const f = /^- \*\*([^*:]+):\*\*/.exec(line);
    if (f) field = f[1].toLowerCase().replace(/ /g, "-");
    (fields[field] ??= []).push(line);
  }
  if (!found) return null;

  const files: StepInfo["files"] = [];
  for (const line of fields.files ?? []) {
    const m = /^\s+-\s+(add|change|delete|remove)\s+`?([^` ]+)`?/.exec(line);
    if (m) files.push({ verb: m[1], path: m[2] });
  }
  const commands: string[] = [];
  for (const m of (fields.verify ?? []).join("\n").matchAll(/`([^`]+)`/g)) {
    if (/^(npx playwright|npm run build && npx playwright)/.test(m[1])) {
      const cmd = m[1].replace(/^npm run build && /, "");
      if (!commands.includes(cmd)) commands.push(cmd);
    }
  }
  const named = new Set<string>();
  for (const [name, body] of Object.entries(fields)) {
    if (name === "verify" || name === "stop-if" || name.startsWith("record")) continue;
    for (const m of body.join("\n").matchAll(/(?:^|[^A-Za-z0-9_./-])(e2e\/[A-Za-z0-9_./-]+\.ts)/g)) named.add(m[1]);
  }
  const E2E_PATH = /(?:^|[^A-Za-z0-9_./-])(e2e\/[A-Za-z0-9_./-]+\.ts)/g;
  const tests = new Set<string>();
  for (const text of [(fields.tests ?? []).join("\n"), commands.join("\n")]) for (const m of text.matchAll(E2E_PATH)) tests.add(m[1]);
  const risk = /^- \*\*Risk:\*\*\s*(high|low)/i.exec((fields.risk ?? [])[0] ?? "");
  const text = Object.values(fields).flat().join("\n");
  return { number, title, risk: risk ? (risk[1].toLowerCase() as "high" | "low") : null, files, commands, named: [...named], tests: [...tests], change: fields.change ?? [], text: `### Step ${number} — ${title}\n${text}` };
}

/** Whether `p` is declared by the manifest: exact, under a directory entry (`dir/`) or matching a `*` pattern. */
export function inManifest(p: string, manifest: string[]): boolean {
  for (const m of manifest) {
    if (p === m) return true;
    if (m.endsWith("/") && p.startsWith(m)) return true;
    if (m.includes("*") && new RegExp("^" + m.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$").test(p)) return true;
  }
  return false;
}
