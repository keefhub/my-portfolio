// Node only: every worker on the conveyor (docs/factory/overhaul.md, Phase 3). Every station's agent file exists with the
// model the table names and the structured-answer tool; the discover and accept workers are stations that write only
// their own files; no skill dispatches a general-purpose subagent; the interactive discovery skill runs only when the
// owner invokes it.
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { STATIONS, stationTools } from "../scripts/factory/stations";
import { ROOT, calls, factory, git, makeRepo, plan, write } from "./support/factory-fixtures";

const front = (file: string): Record<string, string> => {
  const m = /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(file, "utf8"));
  return Object.fromEntries((m?.[1] ?? "").split("\n").map((l) => /^([a-z-]+):\s*(.*)$/.exec(l)).filter((x): x is RegExpExecArray => x !== null).map((x) => [x[1], x[2]]));
};

test("E2E-172: every station's agent file exists, names the station's model and, when it lists tools, StructuredOutput", () => {
  for (const [name, s] of Object.entries(STATIONS)) {
    const file = path.join(ROOT, ".claude", "agents", `${s.agent}.md`);
    expect(fs.existsSync(file), `${name}: ${file}`).toBe(true);
    const fm = front(file);
    expect(fm.model, `${name}: model`).toBe(s.tier);
    if (fm.tools !== undefined) expect(fm.tools, `${name}: tools`).toContain("StructuredOutput");
  }
});

test("E2E-173: the discover and accept workers are stations, each allowed to write only its own files", () => {
  const want: Record<string, { agent: string; scope?: "goal"; report: string; writes: string[] }> = {
    decompose: { agent: "pipeline-decomposer", scope: "goal", report: "spec-report", writes: ["docs/requirements/{goal}.md"] },
    "story-write": { agent: "pipeline-story-author", report: "spec-report", writes: ["docs/features/{goal}/story.md", "docs/features/OVERVIEW.md", "CLAUDE.md", "docs/requirements/*.md"] },
    "story-review": { agent: "pipeline-story-reviewer", scope: "goal", report: "review-report", writes: [] },
    "accept-write": { agent: "pipeline-acceptance-author", scope: "goal", report: "spec-report", writes: ["e2e/{goal}-acceptance.spec.ts", "docs/requirements/{goal}-acceptance.md"] },
    "accept-review": { agent: "pipeline-acceptance-reviewer", scope: "goal", report: "review-report", writes: [] },
  };
  for (const [name, w] of Object.entries(want)) {
    const s = STATIONS[name];
    expect(s, name).toBeDefined();
    expect(s.agent, name).toBe(w.agent);
    expect(s.tier, name).toBe("sonnet");
    expect(s.scope, name).toBe(w.scope);
    expect(s.report, name).toBe(w.report);
    const tools = stationTools(name, "{goal}");
    const writes = tools.filter((t) => /^(Edit|Write)\b/.test(t)).map((t) => /^(?:Edit|Write)\((.*)\)$/.exec(t)?.[1] ?? "ANY");
    expect([...new Set(writes)].sort(), `${name} writes`).toEqual([...w.writes].sort());
    expect(tools.some((t) => t === "Bash" || t === "Edit" || t === "Write"), `${name}: no unscoped Bash, Edit or Write`).toBe(false);
  }
  for (const name of ["thermos-bugs", "thermos-quality"]) expect(STATIONS[name].scope, name).toBe("goal");
});

test("E2E-174: a story author is dispatched for a slice that has no folder yet, with the brief, and its event is logged", () => {
  const f = makeRepo();
  write(f.dir, ".claude/agents/pipeline-story-author.md", "---\nname: pipeline-story-author\ndescription: stub\nmodel: sonnet\n---\n\nbody\n");
  write(f.dir, ".run-logs/new-slice/briefs/story.md", "Intent: docs/requirements/g-intent.md\nDecomposition: docs/requirements/g.md\n");
  git(f.dir, "add", ".claude");
  git(f.dir, "commit", "-q", "-m", "agent");
  const r = factory(f, ["dispatch", "story-write", "new-slice", "--brief", ".run-logs/new-slice/briefs/story.md"], plan({ station: "story-write" }));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toBe("FACTORY: dispatch OK story-write new-slice feature a1 status=DONE");
  const prompt = calls(f)[0][calls(f)[0].indexOf("-p") + 1];
  expect(prompt).toContain("Factory station: story-write.");
  expect(prompt).toContain("Brief: .run-logs/new-slice/briefs/story.md");
  const ev = fs.readFileSync(path.join(f.dir, "docs/features/new-slice/events.jsonl"), "utf8");
  expect(ev).toContain('"station":"story-write"');
});

test("E2E-175: no skill dispatches a general-purpose subagent, and spec-traceability is gone", () => {
  const skills = path.join(ROOT, ".claude", "skills");
  const offenders: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".md") && /general-purpose/.test(fs.readFileSync(p, "utf8"))) offenders.push(path.relative(ROOT, p));
    }
  };
  walk(skills);
  expect(offenders).toEqual([]);
  expect(fs.existsSync(path.join(ROOT, ".claude", "agents", "spec-traceability.md"))).toBe(false);
});

test("E2E-176: /help-discover-this runs only when the owner invokes it, and the skill table says so", () => {
  expect(front(path.join(ROOT, ".claude", "skills", "help-discover-this", "SKILL.md"))["disable-model-invocation"]).toBe("true");
  const claude = fs.readFileSync(path.join(ROOT, "CLAUDE.md"), "utf8");
  expect(claude).toMatch(/\| `help-discover-this` .*only when the owner invokes it/);
});
