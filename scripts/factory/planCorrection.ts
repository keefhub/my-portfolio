// What separates a plan correction from a rule revision. A spec's rules (the business rules, the scenarios' test
// rows, the acceptance criteria and the decisions) live before Section 8; Section 8 (the Steps: Files, Change, Reuse,
// Verify, Stop-if) and the Version history are the plan. A revision that changes only the plan answers a slip in it
// (a file missing from a Step, a wrong test command) and costs no rule revision; anything else is a rule revision.

import { git } from "./lib";

/** The spec's rules: everything before `## 8.` and after the Version history, without the header's Version row. */
export function ruleText(spec: string): string {
  const lines = spec.split("\n");
  const out: string[] = [];
  let inPlan = false;
  for (const line of lines) {
    if (/^## 8\./.test(line) || /^## Version history/.test(line)) { inPlan = true; continue; }
    if (inPlan && /^## \d+\./.test(line)) inPlan = false; // a numbered section after the plan is rules again
    if (inPlan) continue;
    if (/^\|\s*Version\s*\|/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

/** Plan corrections made so far: the commits `revise` makes when the writer changed only the plan. */
export function correctionCount(slug: string): number {
  return git(["log", "--format=%H", "-E", `--grep=^docs\\(${slug}\\): correct the plan after a blocked task`]).out.split("\n").filter(Boolean).length;
}

export const MAX_CORRECTIONS = 3;
