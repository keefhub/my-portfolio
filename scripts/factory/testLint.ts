// Reads in a Playwright test that do not wait: the cause of the timing races the after-action review of
// monthly-card-spending found (E2E-19 counted the card rows right after a reload, E2E-24 read text before the clock
// loaded). `red` runs it on the test author's added lines, so a test that would pass or fail by timing is rewritten
// before it is locked, by the worker that wrote it, and never reaches a later Step's gate.
//
// Two rules, both on Locator methods that answer at once instead of retrying until the page settles:
//   assert-once      `expect(await x.count()).toBe(n)`, `expect((await x.all()).length)`, `expect(await x.isVisible())`:
//                    the value is read once; the web-first matcher (`toHaveCount`, `toHaveText`, `toBeVisible`) waits.
//   read-after-load  after `page.goto(`, `page.reload(`, `goBack(` or `goForward(`, a one-shot read (or an awaited helper
//                    of this file that makes one) before any wait: the page may not have drawn the data yet. A click is
//                    not a wait for the data: it waits for its own target only.

import { git } from "./lib";

/** Locator methods that answer immediately: they never wait for the page to reach a state. */
const ONE_SHOT = "(?:count|all|allTextContents|allInnerTexts|isVisible|isHidden|isChecked|isEnabled|isDisabled|isEditable)";
const ONE_SHOT_CALL = new RegExp(`\\.${ONE_SHOT}\\(\\)`);
const ASSERT_ONCE = [
  new RegExp(`expect\\(\\s*await\\b[^;]*\\.${ONE_SHOT}\\(\\)\\s*\\)`),
  new RegExp(`expect\\(\\s*\\(\\s*await\\b[^;]*\\.${ONE_SHOT}\\(\\)\\s*\\)\\s*\\.length`),
];
const NAVIGATION = /\b(?:goto|reload|goBack|goForward)\(/;
/** A line that waits for the page: a web-first assertion, a poll, or an explicit wait. */
const WAIT = /\bawait\s+expect(?:\.poll)?\(|\.waitFor\(|\bwaitFor(?:URL|Response|Request|LoadState|Selector|Function|Event)\(|\.toPass\(/;
/** A line that starts a new top-level statement or test: the end of a helper's body and of a navigation's window. */
const TOP_LEVEL = /^(?:test(?:\.\w+)?\(|(?:export\s+)?(?:const|let|function|async\s+function|type|import)\b|\}\);?\s*$)/;

export type UnwaitedRead = { line: number; rule: "assert-once" | "read-after-load"; text: string };

/** The names of the file's top-level helpers that make a one-shot read and do not wait first. */
function oneShotHelpers(lines: string[]): Set<string> {
  const names = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:export\s+)?(?:const\s+(\w+)\s*=\s*async\b|async\s+function\s+(\w+)\s*\()/.exec(lines[i]);
    if (m === null) continue;
    let reads = false;
    let waits = false;
    for (let j = i; j < lines.length && (j === i || !TOP_LEVEL.test(lines[j])); j++) {
      if (WAIT.test(lines[j])) waits = true;
      else if (!waits && ONE_SHOT_CALL.test(lines[j])) reads = true;
    }
    if (reads) names.add((m[1] ?? m[2]) as string);
  }
  return names;
}

/** Every read of the source that does not wait, by 1-based line. Comments are not read. */
export function unwaitedReads(source: string): UnwaitedRead[] {
  const lines = source.split("\n").map((l) => l.replace(/\/\/.*$/, ""));
  const helpers = oneShotHelpers(lines);
  const helperCall = helpers.size === 0 ? null : new RegExp(`\\bawait\\s+(?:${[...helpers].join("|")})\\(`);
  const out: UnwaitedRead[] = [];
  let afterLoad = false;
  lines.forEach((l, i) => {
    const text = l.trim();
    if (TOP_LEVEL.test(l)) afterLoad = false;
    if (ASSERT_ONCE.some((re) => re.test(l))) {
      out.push({ line: i + 1, rule: "assert-once", text });
    } else if (afterLoad && !WAIT.test(l) && /\bawait\b/.test(l) && (ONE_SHOT_CALL.test(l) || (helperCall !== null && helperCall.test(l)))) {
      out.push({ line: i + 1, rule: "read-after-load", text });
    }
    if (WAIT.test(l)) afterLoad = false;
    if (NAVIGATION.test(l)) afterLoad = true;
  });
  return out;
}

/** The 1-based line numbers a file adds against HEAD: every line of a file HEAD does not hold. */
export function addedLines(file: string, lineCount: number): Set<number> {
  if (git(["cat-file", "-e", `HEAD:${file}`]).status !== 0) return new Set(Array.from({ length: lineCount }, (_, i) => i + 1));
  const out = new Set<number>();
  for (const m of git(["diff", "-U0", "HEAD", "--", file]).out.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    for (let n = start; n < start + count; n++) out.add(n);
  }
  return out;
}

export const RULE_HINT: Record<UnwaitedRead["rule"], string> = {
  "assert-once": "assert with the matcher that waits: `await expect(locator).toHaveCount(n)`, `.toHaveText([...])`, `.toBeVisible()`, `.toBeChecked()`",
  "read-after-load": "wait for the data first (`await expect(rows).toHaveCount(n)`, `await expect(locator).toHaveText(...)`), then read",
};
