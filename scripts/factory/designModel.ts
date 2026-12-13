// The design model: what a design file is and where the files of a goal's design live. One reader of the file, used by the
// lint, the gate, dispatch, `check:spec` (through `design-adds`), the review brief and `design --check-complete`.
// The format is fixed by docs/factory/design-stage.md § The design file.

import fs from "node:fs";
import path from "node:path";
import { readJson, refuse, sh, walkPlaywright, type PwSuite } from "./lib";

export const designPathOf = (goal: string): string => `docs/requirements/${goal}-design.md`;
export const designSpecPath = (goal: string): string => `e2e/${goal}-design.spec.ts`;
export type DesignRef = { file: string; goal: string };

/** The `##` sections of a design, in their fixed order (the header above them is the file's first part). */
export const SECTIONS = ["Modules", "Shared helpers", "Extension points", "Boundaries", "Slices"];

/** The lines under a `## <heading>` of a markdown text, up to the next `## ` heading (empty when the heading is absent).
 *  Headings are read with surrounding blanks and a trailing carriage return ignored; the lines come back without the `\r`. */
export function sectionLines(text: string, heading: string): string[] {
  const out: string[] = [];
  let on = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (/^## /.test(line)) {
      on = line.slice(3).trim() === heading;
      continue;
    }
    if (on) out.push(line);
  }
  return out;
}

/** The `### <slug>` headings under `## Slices`, in order. */
export const sliceHeadings = (text: string): string[] =>
  sectionLines(text, "Slices")
    .map((l) => /^### (.+?)\s*$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => m[1]);

/** Every `docs/requirements/*-design.md` that names `slice` under `## Slices`. */
export function designsNaming(slice: string): DesignRef[] {
  const dir = path.join("docs", "requirements");
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith("-design.md")).sort() : [];
  const out: DesignRef[] = [];
  for (const f of names) {
    try {
      if (sliceHeadings(fs.readFileSync(path.join(dir, f), "utf8")).includes(slice)) out.push({ file: `docs/requirements/${f}`, goal: f.replace(/-design\.md$/, "") });
    } catch {
      /* an unreadable design names nothing */
    }
  }
  return out;
}

/** The design that names `slice`, or null; REFUSED `design-ambiguous` when two do. */
export function designFor(slice: string): DesignRef | null {
  const found = designsNaming(slice);
  if (found.length > 1) return refuse(`design-ambiguous ${found.map((d) => d.file).join(", ")}`);
  return found[0] ?? null;
}

/** The value of the header's `Status:` line (null when there is none). */
export const designStatus = (text: string): string | null => /^Status:[ \t]*(.*?)[ \t\r]*$/m.exec(text)?.[1] ?? null;
/** The text with its `Status:` line set; null when the text has no such line (never a silent no-op). */
export const withDesignStatus = (text: string, status: "draft" | "reviewed"): string | null => (designStatus(text) === null ? null : text.replace(/^Status:.*$/m, `Status: ${status}`));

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
export function headerOf(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    if (/^## /.test(line)) break;
    out.push(line);
  }
  return out;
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


const PW_TEST_MARKER = /\.(skip|fixme|fail|only)\s*\(/g;

/** Why a design spec cannot count as the design's boundary tests (empty when each rule has exactly one test and none is silenced). */
export function specProblems(goal: string, design: string): string[] {
  const file = designSpecPath(goal);
  if (!fs.existsSync(file)) return [`FAIL ${file} does not exist`];
  const text = fs.readFileSync(file, "utf8");
  const found = [...text.matchAll(/["'`]DESIGN-B(\d+):/g)].map((m) => Number(m[1]));
  const want = boundaryNumbers(design);
  const out: string[] = [];
  for (const n of want) {
    const count = found.filter((f) => f === n).length;
    if (count !== 1) out.push(`FAIL ${file}: Boundaries rule B${n} has ${count} DESIGN-B${n}: tests (want exactly 1)`);
  }
  for (const n of new Set(found)) if (!want.includes(n)) out.push(`FAIL ${file}: DESIGN-B${n}: matches no rule of the Boundaries`);
  for (const m of text.matchAll(PW_TEST_MARKER)) out.push(`FAIL ${file}: \`.${m[1]}(\` makes a test vacuous; every boundary test must run`);
  return out;
}

/**
 * The one health check of a goal's design spec, wherever it runs (the design stage, the gate, `--check-complete`): no
 * silencing marker and one `DESIGN-B<n>` test per rule, then the spec runs through `verify` and its JSON report must be
 * there (the design stage requires it) and must show every rule's test passed. `lines` is what to show (the digest, or the FAIL lines).
 */
export function checkDesignSpec(goal: string, design: string, log: string, o: { requireReport: boolean }): { ok: boolean; lines: string[] } {
  const problems = specProblems(goal, design);
  if (problems.length > 0) return { ok: false, lines: problems };
  const spec = designSpecPath(goal);
  // Where `verify` writes the Playwright JSON report: next to the log (the stub verifies of the tests read the same variable).
  const json = path.resolve(`${log.replace(/\.[^./\\]+$/, "")}.playwright.json`);
  fs.rmSync(json, { force: true });
  const r = sh("npm", ["run", "-s", "verify", "--", "--log", log, `npx playwright test ${spec}`], { timeout: 30 * 60_000, killSignal: "SIGKILL", env: { ...process.env, VERIFY_PLAYWRIGHT_JSON: json } });
  const digest = ((r.stdout ?? "") + (r.stderr ?? "")).split("\n").filter((l, i, a) => l !== "" || i < a.length - 1);
  if (r.status !== 0 || r.error) return { ok: false, lines: digest };
  const report = readJson<{ suites?: PwSuite[] }>(json);
  if (report === null) {
    // The design stage insists on the report; the gate and `--check-complete` count the tests when the run wrote one (the static checks and the exit status above always apply).
    return o.requireReport ? { ok: false, lines: [...digest, "FAIL the run wrote no JSON report, so the passed DESIGN-B<n> tests cannot be counted"] } : { ok: true, lines: digest };
  }
  const passed = new Set<number>();
  walkPlaywright(report.suites, (s) => {
    const m = /^DESIGN-B(\d+):/.exec(s.title);
    if (m && (s.tests ?? []).length > 0 && (s.tests ?? []).every((t) => t.status === "expected")) passed.add(Number(m[1]));
  });
  const missing = boundaryNumbers(design).filter((b) => !passed.has(b));
  if (missing.length > 0) return { ok: false, lines: [...digest, ...missing.map((b) => `FAIL DESIGN-B${b} did not pass when the spec ran (skipped, or not in the JSON report)`)] };
  return { ok: true, lines: digest };
}
