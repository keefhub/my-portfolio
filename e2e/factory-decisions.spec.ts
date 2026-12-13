import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { IMPLEMENT, ROOT, SPEC, TESTS_RED, calls, events, factory, git, makeRepo, plan, stations, subjects, write, type Fixture } from "./support/factory-fixtures";

// Decisions keep what was asked (docs/factory/decisions.md): `factory decisions <slug>… [--markdown]`, the check:spec rule
// NARROWS and the two stops `narrows-done` and `narrows-malformed` of `step`. Node only: no browser, no Next server.
// Throwaway repositories and stub workers of e2e/support/factory-fixtures.ts.

const STORY_PLAIN = `# Story

## Narrative

As the owner I want to tidy up text.

## Assumptions

- [auto] Keep it small.
- [human: intent §2] The owner ruled this.
- [auto: the name] A named choice.
`;

/** Writes (and commits) a slice's story.md and, when given, spec.md. */
function slice(f: Fixture, slug: string, story: string, spec: string | null = SPEC): void {
  write(f.dir, `docs/features/${slug}/story.md`, story);
  const paths = [`docs/features/${slug}/story.md`];
  if (spec !== null) {
    write(f.dir, `docs/features/${slug}/spec.md`, spec);
    paths.push(`docs/features/${slug}/spec.md`);
  }
  git(f.dir, "add", ...paths);
  git(f.dir, "commit", "-q", "-m", `slice ${slug}`);
}

/** The 1-based line of the first line of `text` that holds `marker`. */
const lineOf = (text: string, marker: string): number => text.split("\n").findIndex((l) => l.includes(marker)) + 1;

/** Everything the conveyor wrote under .run-logs/<slug>/, joined. */
function runLogs(f: Fixture, slug: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(fs.readFileSync(p, "utf8"));
    }
  };
  walk(path.join(f.dir, ".run-logs", slug));
  return out.join("\n");
}

function checkSpec(f: Fixture, slug: string): string {
  const r = spawnSync("bash", [path.join(ROOT, "scripts", "check-spec.sh"), slug], { cwd: f.dir, encoding: "utf8", timeout: 60_000 });
  return (r.stdout ?? "") + (r.stderr ?? "");
}
const failureCount = (lint: string): number => Number(/^SPEC-LINT: \w+ \((\d+) failure/m.exec(lint)?.[1] ?? NaN);

test("E2E-01: decisions on a story and spec with no narrowing tag prints only the OK line", () => {
  const f = makeRepo();
  slice(f, "demo", STORY_PLAIN);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(0);
  expect(r.text.trim()).toBe("FACTORY: decisions OK 0 narrowing(s)");
});

test("E2E-02: each narrowing tag is one NARROWS line with file, line, source and text, in story-then-spec line order; other tags and fenced tags are not listed", () => {
  const f = makeRepo();
  const story = `# Story

## Assumptions

- Saved text is never rewritten. [auto: narrows intent §2]
- [auto] Plain decision.
- [human: intent §2] A ruling.
- [auto: the name] A named choice.
\`\`\`
- Fenced tag text [auto: narrows intent §3]
\`\`\`
- Only the title is kept. [auto: narrows intent §4.1]
`;
  const spec = SPEC.replace("Do the thing.", "Do the thing.\n\n- The model sees no body text. [auto: narrows story]\n- Another plain one. [auto]");
  slice(f, "demo", story, spec);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(0);
  const lines = r.text.split("\n").filter((l) => l.startsWith("NARROWS "));
  expect(lines).toHaveLength(3);
  const at = (text: string, marker: string): number => lineOf(text, marker);
  expect(lines[0]).toMatch(new RegExp(`^NARROWS demo story\\.md:${at(story, "never rewritten")} intent §2 — .*Saved text is never rewritten\\.`));
  expect(lines[1]).toMatch(new RegExp(`^NARROWS demo story\\.md:${at(story, "Only the title")} intent §4\\.1 — .*Only the title is kept\\.`));
  expect(lines[2]).toMatch(new RegExp(`^NARROWS demo spec\\.md:${at(spec, "sees no body")} story — .*The model sees no body text\\.`));
  for (const l of lines) expect(l).not.toContain("[auto");
  expect(r.text).not.toContain("Fenced tag text");
  expect(r.text).not.toContain("Plain decision");
  expect(r.machine).toBe("FACTORY: decisions OK 3 narrowing(s)");
});

test("E2E-03: a malformed narrows tag is a MALFORMED line and the run ends FAIL narrows-malformed", () => {
  const tags = ["[auto: narrows]", "[auto: narrows intent]", "[auto: narrows §2]", "[auto: narrows story]"];
  const f = makeRepo();
  slice(f, "demo", `# Story\n\n## Assumptions\n\n${tags.map((t) => `- A choice ${t}`).join("\n")}\n`, null);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(1);
  const bad = r.text.split("\n").filter((l) => l.startsWith("MALFORMED "));
  expect(bad).toHaveLength(4);
  tags.forEach((t, i) => expect(bad[i]).toMatch(new RegExp(`^MALFORMED demo story\\.md:${5 + i} ${t.replace(/[[\]§]/g, "\\$&")}`)));
  expect(r.text).not.toContain("NARROWS demo");
  expect(r.machine).toBe("FACTORY: decisions FAIL narrows-malformed");
});

test("E2E-04: a §6 tag is listed and ends FAIL narrows-done; with a malformed tag as well the result is narrows-malformed", () => {
  const f = makeRepo();
  const story = "# Story\n\n## Assumptions\n\n- Drop rewrite. [auto: narrows intent §6]\n- Drop tidy. [auto: narrows intent §6.2]\n";
  slice(f, "demo", story, null);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(1);
  expect(r.text).toMatch(/^NARROWS demo story\.md:5 intent §6 — .*Drop rewrite\./m);
  expect(r.text).toMatch(/^NARROWS demo story\.md:6 intent §6\.2 — .*Drop tidy\./m);
  expect(r.machine).toBe("FACTORY: decisions FAIL narrows-done");
  // the listing is printed in full before the last line
  expect(r.text.trim().split("\n").at(-1)).toBe("FACTORY: decisions FAIL narrows-done");

  const g = makeRepo();
  slice(g, "demo", story + "- Broken. [auto: narrows]\n", null);
  const m = factory(g, ["decisions", "demo"]);
  expect(m.status, m.text).toBe(1);
  expect(m.text).toMatch(/^MALFORMED demo story\.md:7 /m);
  expect(m.text).toMatch(/^NARROWS demo story\.md:5 intent §6 /m);
  expect(m.machine).toBe("FACTORY: decisions FAIL narrows-malformed");
});

test("E2E-05: a spec-less slug reads story.md alone; an unknown slug is REFUSED no-story with nothing printed before it; no slug is REFUSED no-slug", () => {
  const f = makeRepo();
  slice(f, "solo", "# Story\n\n## Assumptions\n\n- One choice. [auto: narrows intent §2]\n", null);
  const r = factory(f, ["decisions", "solo"]);
  expect(r.status, r.text).toBe(0);
  expect(r.text).toMatch(/^NARROWS solo story\.md:5 intent §2 — /m);
  expect(r.machine).toBe("FACTORY: decisions OK 1 narrowing(s)");

  const g = makeRepo();
  slice(g, "solo", "# Story\n\n## Assumptions\n\n- One choice. [auto: narrows intent §2]\n", null);
  const u = factory(g, ["decisions", "solo", "ghost"]);
  expect(u.status, u.text).not.toBe(0);
  expect(u.machine).toBe("FACTORY: decisions REFUSED no-story-ghost");
  expect(u.text).not.toContain("NARROWS");
  expect(u.text.trim()).toBe("FACTORY: decisions REFUSED no-story-ghost");

  const n = factory(makeRepo(), ["decisions"]);
  expect(n.status, n.text).not.toBe(0);
  expect(n.machine).toBe("FACTORY: decisions REFUSED no-slug");
});

test("E2E-06: --markdown prints the heading and one bullet per narrowing in slug order, None. when empty, and marks a §6 tag as stopping the run", () => {
  const f = makeRepo();
  slice(f, "alpha", "# Story\n\n## Assumptions\n\n- First. [auto: narrows intent §2]\n", null);
  slice(f, "beta", "# Story\n\n## Assumptions\n\n- Plain. [auto]\n", SPEC.replace("Do the thing.", "Do the thing.\n\n- Second. [auto: narrows story]"));
  const r = factory(f, ["decisions", "alpha", "beta", "--markdown"]);
  expect(r.status, r.text).toBe(0);
  const head = r.text.indexOf("## Decisions that narrow what you asked for");
  expect(head).toBeGreaterThanOrEqual(0);
  const a = r.text.search(/^- \*\*alpha\*\* \(`story\.md:5`, intent §2\): .*First\./m);
  const b = r.text.search(/^- \*\*beta\*\* \(`spec\.md:\d+`, story\): .*Second\./m);
  expect(a).toBeGreaterThan(head);
  expect(b).toBeGreaterThan(a);
  expect(r.machine).toBe("FACTORY: decisions OK 2 narrowing(s)");

  const g = makeRepo();
  slice(g, "alpha", STORY_PLAIN, null);
  const none = factory(g, ["decisions", "alpha", "--markdown"]);
  expect(none.status, none.text).toBe(0);
  expect(none.text).toContain("## Decisions that narrow what you asked for");
  expect(none.text).toMatch(/^None\.$/m);
  expect(none.machine).toBe("FACTORY: decisions OK 0 narrowing(s)");

  const h = makeRepo();
  slice(h, "alpha", "# Story\n\n## Assumptions\n\n- Drop it. [auto: narrows intent §6.1]\n", null);
  const stop = factory(h, ["decisions", "alpha", "--markdown"]);
  expect(stop.status, stop.text).toBe(1);
  expect(stop.text).toMatch(/^- \*\*alpha\*\* \(`story\.md:5`, intent §6\.1\)[^\n]*\*\*stops the run\*\*/m);
  expect(stop.machine).toBe("FACTORY: decisions FAIL narrows-done");
});

test("E2E-07: check:spec prints PASS NARROWS with the count, FAIL NARROWS per malformed tag, and only WARN NARROWS for a §6 tag", () => {
  const specWith = (line: string): string => SPEC.replace("Do the thing.", `Do the thing.\n\n${line}`);
  const base = makeRepo();
  slice(base, "demo", STORY_PLAIN, SPEC);
  const baseLint = checkSpec(base, "demo");
  expect(baseLint).toMatch(/^PASS NARROWS .*\b0\b/m);
  const baseFails = failureCount(baseLint);
  expect(baseFails).not.toBeNaN();

  const ok = makeRepo();
  slice(ok, "demo", STORY_PLAIN, specWith("- Narrowed. [auto: narrows intent §2]"));
  const okLint = checkSpec(ok, "demo");
  expect(okLint).toMatch(/^PASS NARROWS .*\b1\b.*narrowing/m);
  expect(failureCount(okLint)).toBe(baseFails);

  const bad = makeRepo();
  slice(bad, "demo", STORY_PLAIN, specWith("- Broken one. [auto: narrows]\n- Broken two. [auto: narrows intent]"));
  const badLint = checkSpec(bad, "demo");
  const fails = badLint.split("\n").filter((l) => l.startsWith("FAIL NARROWS "));
  expect(fails).toHaveLength(2);
  expect(fails[0]).toMatch(/spec\.md:\d+ malformed tag \[auto: narrows\]/);
  expect(failureCount(badLint)).toBe(baseFails + 2);

  const warn = makeRepo();
  slice(warn, "demo", STORY_PLAIN, specWith("- Drops done. [auto: narrows intent §6]"));
  const warnLint = checkSpec(warn, "demo");
  expect(warnLint).toMatch(/^WARN NARROWS spec\.md:\d+ narrows the definition of done: the build will stop for the owner$/m);
  expect(warnLint).not.toMatch(/^FAIL NARROWS /m);
  expect(failureCount(warnLint)).toBe(baseFails);
});

const OWNER_QUESTION = "Only the owner can drop part of the definition of done. Answer with a ruling (/spec-this demo revise) or amend the intent's §6.";

test("E2E-08: step on a slice whose spec cites §6 stops narrows-done with no worker run, nothing committed and a stop event", () => {
  const f = makeRepo();
  const spec = SPEC.replace("Do the thing.", "Do the thing.\n\n- Drops the rewrite. [auto: narrows intent §6]");
  slice(f, "demo", STORY_PLAIN, spec);
  const before = subjects(f);
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL narrows-done");
  expect(calls(f)).toEqual([]);
  expect(subjects(f)).toEqual(before);
  const logs = runLogs(f, "demo");
  expect(logs).toContain("narrows-done");
  expect(logs).toMatch(/NARROWS demo spec\.md:\d+ intent §6 — .*Drops the rewrite\./);
  expect(logs).toContain(OWNER_QUESTION);
  expect(events(f).at(-1)).toMatchObject({ type: "stop", outcome: "narrows-done" });
});

test("E2E-09: step on a slice whose story holds a malformed tag stops narrows-malformed with no worker run", () => {
  const f = makeRepo();
  slice(f, "demo", "# Story\n\n## Assumptions\n\n- Broken. [auto: narrows intent]\n", SPEC);
  const before = subjects(f);
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL narrows-malformed");
  expect(calls(f)).toEqual([]);
  expect(subjects(f)).toEqual(before);
  expect(runLogs(f, "demo")).toMatch(/MALFORMED demo story\.md:5 \[auto: narrows intent\]/);
  expect(events(f).at(-1)).toMatchObject({ type: "stop", outcome: "narrows-malformed" });
});

test("E2E-10: step on an already committed Step still stops narrows-done when a §6 tag is present", () => {
  const f = makeRepo();
  slice(f, "demo", STORY_PLAIN, SPEC);
  const first = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(first.status, first.text).toBe(0);
  const spec = SPEC.replace("Do the thing.", "Do the thing.\n\n- Drops done. [auto: narrows intent §6]");
  write(f.dir, "docs/features/demo/spec.md", spec);
  git(f.dir, "add", "docs/features/demo/spec.md");
  git(f.dir, "commit", "-q", "-m", "spec edit");
  const again = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(again.status, again.text).toBe(1);
  expect(again.machine).toBe("FACTORY: step FAIL narrows-done");
  expect(stations(f)).toEqual(["tests", "implement"]);
});

test("E2E-11: [guard] step on a slice with only well-formed non-§6 narrowing tags runs as before", () => {
  const f = makeRepo();
  const spec = SPEC.replace("Do the thing.", "Do the thing.\n\n- Narrowed. [auto: narrows story]\n- Also. [auto: narrows intent §2.1]");
  slice(f, "demo", "# Story\n\n## Assumptions\n\n- Narrowed. [auto: narrows intent §3]\n", spec);
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: step OK committed /);
  expect(stations(f)).toEqual(["tests", "implement"]);
});

// Hardening (docs/factory/decisions.md § Hardening, thermos round 1).

test("E2E-12: a tag inside a longer or mixed fence is not listed; a tag after the real close is", () => {
  const f = makeRepo();
  const story = [
    "# Story", "", "## Assumptions", "",
    "````", "```", "- Inside long fence. [auto: narrows intent §2]", "````", "",
    "```", "~~~", "- Inside backtick fence. [auto: narrows intent §3]", "```", "",
    "- After the close. [auto: narrows intent §4]", "",
  ].join("\n");
  slice(f, "demo", story, null);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(0);
  expect(r.text).not.toContain("Inside long fence");
  expect(r.text).not.toContain("Inside backtick fence");
  expect(r.text).toMatch(new RegExp(`^NARROWS demo story\\.md:${lineOf(story, "After the close")} intent §4 — .*After the close\\.`, "m"));
  expect(r.machine).toBe("FACTORY: decisions OK 1 narrowing(s)");
});

test("E2E-13: an unclosed fence is MALFORMED unclosed fence at its opening line and ends FAIL narrows-malformed", () => {
  const f = makeRepo();
  const story = "# Story\n\n## Assumptions\n\n- Before. [auto: narrows intent §2]\n\n```\n- Hidden. [auto: narrows intent §3]\n";
  slice(f, "demo", story, null);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(1);
  expect(r.text).toMatch(new RegExp(`^MALFORMED demo story\\.md:${lineOf(story, "```")} .*unclosed fence`, "m"));
  expect(r.machine).toBe("FACTORY: decisions FAIL narrows-malformed");
});

test("E2E-14: near-miss tags are each MALFORMED", () => {
  const tags = ["[Auto: narrows intent §2]", "[auto:narrows intent §2]", "[auto: narrow story]", "[auto:  narrows intent §2]"];
  const f = makeRepo();
  slice(f, "demo", `# Story\n\n## Assumptions\n\n${tags.map((t) => `- A choice ${t}`).join("\n")}\n`, SPEC);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(1);
  const bad = r.text.split("\n").filter((l) => l.startsWith("MALFORMED "));
  expect(bad).toHaveLength(4);
  tags.forEach((t, i) => expect(bad[i]).toContain(`story.md:${5 + i}`));
  expect(r.machine).toBe("FACTORY: decisions FAIL narrows-malformed");
});

test("E2E-15: §06 is MALFORMED; §6.10 is narrows-done", () => {
  const f = makeRepo();
  slice(f, "demo", "# Story\n\n## Assumptions\n\n- Leading zero. [auto: narrows intent §06]\n", null);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(1);
  expect(r.text).toMatch(/^MALFORMED demo story\.md:5 /m);
  expect(r.machine).toBe("FACTORY: decisions FAIL narrows-malformed");
  const g = makeRepo();
  slice(g, "demo", "# Story\n\n## Assumptions\n\n- Sub six. [auto: narrows intent §6.10]\n", null);
  const d = factory(g, ["decisions", "demo"]);
  expect(d.status, d.text).toBe(1);
  expect(d.text).toMatch(/^NARROWS demo story\.md:5 intent §6\.10 /m);
  expect(d.machine).toBe("FACTORY: decisions FAIL narrows-done");
});

test("E2E-16: a tag inside an inline code span is not listed; the same tag in plain text on the same line is", () => {
  const f = makeRepo();
  const story = "# Story\n\n## Assumptions\n\n- Write `[auto: narrows intent §2]` to tag, and really [auto: narrows intent §3] here.\n";
  slice(f, "demo", story, null);
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(0);
  const lines = r.text.split("\n").filter((l) => l.startsWith("NARROWS "));
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain("story.md:5 intent §3");
  expect(r.machine).toBe("FACTORY: decisions OK 1 narrowing(s)");
});

test("E2E-17: decisions on a slug with a spec and no story reads the spec; with neither it is REFUSED no-story", () => {
  const f = makeRepo();
  write(f.dir, "docs/features/demo/spec.md", SPEC.replace("Do the thing.", "Do the thing.\n\n- Narrowed. [auto: narrows story]"));
  git(f.dir, "add", "docs/features/demo/spec.md");
  git(f.dir, "commit", "-q", "-m", "spec only");
  const r = factory(f, ["decisions", "demo"]);
  expect(r.status, r.text).toBe(0);
  expect(r.text).toMatch(/^NARROWS demo spec\.md:\d+ story — /m);
  expect(r.machine).toBe("FACTORY: decisions OK 1 narrowing(s)");
  const n = factory(makeRepo(), ["decisions", "ghost"]);
  expect(n.machine).toBe("FACTORY: decisions REFUSED no-story-ghost");
});

test("E2E-18: decisions --check prints only the NARROWS lines and the last line, matching check:spec", () => {
  const specs = [SPEC, SPEC.replace("Do the thing.", "Do the thing.\n\n- A. [auto: narrows intent §2]"), SPEC.replace("Do the thing.", "Do the thing.\n\n- B. [auto: narrows]"), SPEC.replace("Do the thing.", "Do the thing.\n\n- C. [auto: narrows intent §6]")];
  for (const spec of specs) {
    const f = makeRepo();
    slice(f, "demo", STORY_PLAIN, spec);
    const c = factory(f, ["decisions", "demo", "--check"]);
    const body = c.text.trim().split("\n");
    const last = body.pop();
    expect(last, c.text).toMatch(/^FACTORY: decisions (OK|FAIL)/);
    expect(body.length).toBeGreaterThan(0);
    for (const l of body) expect(l, c.text).toMatch(/^(PASS|FAIL|WARN) NARROWS /);
    const lint = checkSpec(f, "demo").split("\n").filter((l) => /^(PASS|FAIL|WARN) NARROWS /.test(l));
    expect(lint).toEqual(body);
  }
});

test("E2E-19: check:spec on a slice with a spec and no story prints PASS NARROWS", () => {
  const f = makeRepo();
  slice(f, "solo", "# unused\n", SPEC);
  fs.rmSync(path.join(f.dir, "docs/features/solo/story.md"));
  write(f.dir, "docs/features/solo/spec.md", SPEC);
  const out = checkSpec(f, "solo");
  expect(out).toMatch(/^PASS NARROWS /m);
  expect(out).not.toMatch(/^FAIL NARROWS /m);
});
