// What separates a plan correction from a rule revision. A spec's rules (the business rules, the scenarios' test
// rows, the acceptance criteria and the decisions) live before Section 8; Section 8 (the Steps: Files, Change, Reuse,
// Verify, Stop-if) and the Version history are the plan. A revision that changes only the plan answers a slip in it
// (a file missing from a Step, a wrong test command) and costs no rule revision; anything else is a rule revision.

import { git } from "./lib";
import { config } from "./config";

/** The spec's rules: everything before `## 8.` and after the Version history, without the header's Version row. The
 *  `Step` or `Steps` column of a table (the verification mapping, the AC matrix) says which Step delivers a row: that is
 *  the plan, so moving a test row to another Step is a plan correction and its cells are left out of the rules. */
export function ruleText(spec: string): string {
  const lines = spec.split("\n");
  const out: string[] = [];
  let inPlan = false;
  let stepColumns: number[] | null = null; // the current table's Step columns; null outside a table
  const cells = (line: string): string[] => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  for (const line of lines) {
    if (/^## 8\./.test(line) || /^## Version history/.test(line)) { inPlan = true; continue; }
    if (inPlan && /^## \d+\./.test(line)) inPlan = false; // a numbered section after the plan is rules again
    if (inPlan) continue;
    if (/^\|\s*Version\s*\|/.test(line)) continue;
    if (/^>\s*Version\s/.test(line)) continue; // a thin spec's header line, "> Version 2 · <date>"
    if (!/^\s*\|/.test(line)) {
      stepColumns = null;
      out.push(line);
      continue;
    }
    if (stepColumns === null) {
      // Only a traceability table (one that also has an E2E or AC column) maps rows to Steps.
      const head = cells(line);
      const traces = head.some((c) => /^(e2e( id)?|ac)$/i.test(c));
      stepColumns = traces ? head.flatMap((c, i) => (/^steps?$/i.test(c) ? [i] : [])) : [];
      out.push(line);
      continue;
    }
    if (stepColumns.length === 0) {
      out.push(line);
      continue;
    }
    const row = cells(line);
    for (const i of stepColumns) if (i < row.length) row[i] = "";
    out.push("| " + row.join(" | ") + " |");
  }
  return out.join("\n").trim();
}

/** Plan corrections made so far: the commits `revise` makes when the writer changed only the plan. */
export function correctionCount(slug: string): number {
  return git(["log", "--format=%H", "-E", `--grep=^docs\\(${slug}\\): correct the plan after a blocked task`]).out.split("\n").filter(Boolean).length;
}

export const MAX_CORRECTIONS = 3;

/** Paths a spec's Steps list under Files (`- add|change|delete \`path\``), in any Step. */
export function listedPaths(spec: string): Set<string> {
  const out = new Set<string>();
  for (const m of spec.matchAll(/^\s+- (?:add|change|delete|remove)\s+`([^`]+)`/gm)) out.add(m[1]);
  return out;
}

/** Existing screens (files under the configured screen prefix, default src/app/, that the branch already holds) a revision newly brings into a Step. Changing
 *  one is a change to what the owner sees, never a plan slip, so such a revision is a rule revision. */
export function newScreens(before: string, after: string, exists: (p: string) => boolean): string[] {
  const was = listedPaths(before);
  return [...listedPaths(after)].filter((p) => !was.has(p) && p.startsWith(config().screenPrefix) && exists(p));
}
