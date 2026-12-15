// `factory plan-lint <slug>`: the plan slips that blocked a Step after the build began, checked while the spec is still
// being written (docs/factory/reviews/monthly-card-spending.md: three of four slices needed a plan correction). Run by
// `check:spec`, so the spec stage, `revise` and `thermos-fix` all see it. Read-only: no lock, no event.
//
//   MENTIONS      a Change bullet that starts with a file (`src/x.ts` or `x.tsx`) describes a change to that file: the Step's
//                 Files must list it.
//   CALLERS       a module a Step changes is imported by other source files: each one is in the Step's Files or named in the
//                 Step's text (for instance "callers unchanged: `A.tsx`, `B.tsx`"). A changed export breaks its importers,
//                 and a file the Step may not touch cannot be fixed by the implementer (C1 left `YearlySpending.tsx` out).
//                 More than CALLER_LIMIT importers is a warning: a module that widely used is changed additively, or the
//                 Step is too large.
//   VERIFY-PATHS  every e2e file a Verify command runs exists, or this Step or an earlier one adds it.
//
// Output: one `PASS|FAIL|WARN <RULE> <detail>` line per finding, as `check:spec` prints them.

import fs from "node:fs";
import path from "node:path";
import { checkSlug, git, parseArgs, refuse, say } from "./lib";
import { listSteps, readStep, specPath, type StepInfo } from "./spec";

/** The most importers a changed module may have before CALLERS only warns. */
export const CALLER_LIMIT = 5;

const SOURCE = /\.(?:ts|tsx|js|jsx|mjs)$/;
const isTest = (p: string): boolean => /(^|\/)(e2e|tests)\//.test(p) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
const PATHLIKE = /^[\w@.\-/[\]]+\.(?:ts|tsx|js|jsx|mjs|cjs|css|md|sql|json|sh|yml|yaml)$/;

/** The source file an import specifier names, from the importing file: `@/x` is `src/x`, `./x` is relative; anything else
 *  (a package) is null. The extension and an `index` file are tried against `exists`. */
export function resolveImport(from: string, spec: string, exists: (p: string) => boolean): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.tsx`]) if (exists(c)) return c;
  return null;
}

/** Every module the source imports: `from "x"`, `import("x")`, `require("x")` and a bare `import "x"`. */
export function importSpecifiers(source: string): string[] {
  return [...source.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)["']([^"']+)["']/gm)].map((m) => m[1]);
}

/** Importers by module, over the tracked source files under src/ (tests are not callers a Step must change). */
export function importersOf(files: string[], read: (p: string) => string): Map<string, string[]> {
  const known = new Set(files);
  const out = new Map<string, string[]>();
  for (const f of files) {
    if (!SOURCE.test(f) || isTest(f)) continue;
    for (const spec of importSpecifiers(read(f))) {
      const target = resolveImport(f, spec, (p) => known.has(p));
      if (target === null || target === f) continue;
      const list = out.get(target) ?? [];
      if (!list.includes(f)) list.push(f);
      out.set(target, list);
    }
  }
  return out;
}

/** The file a Change bullet starts with (`- \`src/x.ts\`: …`, `- \`x.tsx\` renders …`), or null when it starts with anything
 *  else (a tag like `[auto]`, a name, plain text). */
export function changeSubject(line: string): string | null {
  const m = /^\s*-\s+`([^`]+)`/.exec(line);
  if (m === null || /^- \*\*/.test(line)) return null;
  return PATHLIKE.test(m[1]) ? m[1] : null;
}

/** True when the text names the file: its full path, or its file name standing alone (not the end of a longer name or of
 *  another folder's path: `c.ts` is not named by `demo2.spec.ts` or `lib/c.ts`). */
export function namesFile(text: string, file: string): boolean {
  if (text.includes(file)) return true;
  const base = path.posix.basename(file).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w.\\-/])${base}(?![\\w])`).test(text);
}

const listed = (files: StepInfo["files"], subject: string): boolean =>
  files.some((f) => f.path === subject || (!subject.includes("/") && path.posix.basename(f.path) === subject));

export type PlanFinding = { level: "FAIL" | "WARN"; rule: "MENTIONS" | "CALLERS" | "VERIFY-PATHS"; detail: string };

/** The plan findings of a spec's Steps, given the tracked files and a reader for them. */
export function planFindings(steps: StepInfo[], tracked: string[], read: (p: string) => string): PlanFinding[] {
  const out: PlanFinding[] = [];
  const importers = importersOf(tracked.filter((f) => f.startsWith("src/")), read);
  const known = new Set(tracked);
  const added = new Set<string>();
  for (const s of steps) {
    for (const f of s.files) if (f.verb === "add") added.add(f.path);
    for (const line of s.change) {
      const subject = changeSubject(line);
      if (subject !== null && !listed(s.files, subject)) out.push({ level: "FAIL", rule: "MENTIONS", detail: `Step ${s.number}'s Change describes \`${subject}\`, which its Files do not list` });
    }
    for (const f of s.files) {
      if (f.verb !== "change" || !f.path.startsWith("src/") || !SOURCE.test(f.path) || isTest(f.path)) continue;
      const users = (importers.get(f.path) ?? []).filter((u) => !s.files.some((x) => x.path === u) && !namesFile(s.text, u));
      if (users.length === 0) continue;
      const all = importers.get(f.path) ?? [];
      if (all.length > CALLER_LIMIT) out.push({ level: "WARN", rule: "CALLERS", detail: `Step ${s.number} changes \`${f.path}\`, which ${all.length} files import: keep its exports as they are, or split the Step` });
      else out.push({ level: "FAIL", rule: "CALLERS", detail: `Step ${s.number} changes \`${f.path}\`; its importer(s) ${users.map((u) => `\`${u}\``).join(", ")} are not in the Step's Files: list each one, or name it in the Step (for instance "callers unchanged: \`${path.posix.basename(users[0])}\`") when the change leaves it working` });
    }
    for (const t of s.tests) {
      if (!known.has(t) && !added.has(t)) out.push({ level: "FAIL", rule: "VERIFY-PATHS", detail: `Step ${s.number}'s Verify runs \`${t}\`, which does not exist and no Step up to this one adds` });
    }
  }
  return out;
}

export function cmdPlanLint(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  const numbers = listSteps(slug);
  if (numbers === null) return refuse(`no-section-8-in-${specPath(slug)}`);
  const steps = numbers.map((n) => readStep(slug, n)).filter((s): s is StepInfo => s !== null);
  const tracked = git(["ls-files", "-z"]).out.split("\0").filter(Boolean);
  const findings = planFindings(steps, tracked, (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : ""));
  for (const f of findings) say(`${f.level} ${f.rule} ${f.detail}`);
  for (const rule of ["MENTIONS", "CALLERS", "VERIFY-PATHS"] as const) {
    if (!findings.some((f) => f.rule === rule && f.level === "FAIL")) say(`PASS ${rule} ${rule === "MENTIONS" ? "every file a Change describes is in its Step's Files" : rule === "CALLERS" ? "every importer of a changed module is in the Step or named by it" : "every e2e file a Verify runs exists or is added"}`);
  }
  const fails = findings.filter((f) => f.level === "FAIL").length;
  return `${fails} failure(s), ${findings.length - fails} warning(s)`;
}
