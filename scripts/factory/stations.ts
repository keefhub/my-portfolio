// The one table of stations: station -> agent file, model tier, turn cap, permission mode, allowed tools, report kind.
// `factory dispatch` refuses to run when the agent file's `model:` front matter differs from `tier` here, so the
// Opus/Sonnet/Haiku rule is enforced by code, not remembered.

import { factoryConfig, testFile } from "./config";

export type Tier = "opus" | "sonnet" | "haiku";
export type ReportKind = "spec-report" | "test-report" | "implement-report" | "review-report" | "search-report" | "run-review-report";

export type Station = {
  agent: string; // .claude/agents/<agent>.md
  tier: Tier;
  maxTurns: number;
  permission: "acceptEdits" | "dontAsk";
  tools: string[]; // --allowedTools entries
  report: ReportKind;
  needsStep: boolean;
  scope?: "goal"; // a goal-level station: its slug is the goal's (the intent file's), and its events go to docs/requirements/<goal>-events.jsonl; absent = a feature's
  readsDesign?: boolean; // the prompt names the design that names the slice, when there is one
  promptLine?: string; // a line of this station's own for the prompt (`{goal}` is the goal's slug)
  inputBrief?: boolean; // a review that must be given the conveyor's input brief and list it in `read`
  briefKeys?: string[]; // the brief lines that name a file the review must read (`<Key>: <path>`), besides `PART:` lines
};

const READ = ["Read", "Grep", "Glob"];
const GIT_READ = ["Bash(git log *)", "Bash(git show *)", "Bash(git diff *)", "Bash(git status *)", "Bash(git grep *)", "Bash(ls *)", "Bash(wc *)", "Bash(find *)"];
const READ_ONLY = [...READ, ...GIT_READ];
const SPEC_WRITE = [...READ, "Edit(docs/features/**)", "Write(docs/features/**)", "Bash(npm run check:spec*)", ...GIT_READ];

// `{goal}` in a tool entry is the goal's slug, filled in at dispatch: a goal-level worker may write its own files and no others.
const DESIGN_WRITE = [...READ, "Edit(docs/requirements/{goal}-design.md)", "Write(docs/requirements/{goal}-design.md)", "Edit(docs/factory/extension-points.md)", "Write(docs/factory/extension-points.md)", "Bash(npm run factory -- design-lint*)", ...GIT_READ];

// The discover and accept workers (`/agentic-discover`, `/agentic-accept`): each writes only its own files.
const DECOMPOSE_WRITE = [...READ, "Edit(docs/requirements/{goal}.md)", "Write(docs/requirements/{goal}.md)", ...GIT_READ];
// A story author's slug is its slice's: the story, the two indexes (append only) and the decomposition's row of its slice.
const STORY_WRITE = [...READ, "Edit(docs/features/{goal}/story.md)", "Write(docs/features/{goal}/story.md)", "Edit(docs/features/OVERVIEW.md)", "Edit(CLAUDE.md)", "Edit(docs/requirements/*.md)", ...GIT_READ];
const ACCEPT_WRITE = [...READ, "Edit({acceptanceSpec})", "Write({acceptanceSpec})", "Edit(docs/requirements/{goal}-acceptance.md)", "Write(docs/requirements/{goal}-acceptance.md)", "Bash({singleTest}*)", "Bash(npm run -s verify*)", ...GIT_READ];

export const STATIONS: Record<string, Station> = {
  decompose: { agent: "pipeline-decomposer", tier: "sonnet", maxTurns: 50, permission: "acceptEdits", tools: DECOMPOSE_WRITE, report: "spec-report", needsStep: false, scope: "goal" },
  "story-write": { agent: "pipeline-story-author", tier: "sonnet", maxTurns: 50, permission: "acceptEdits", tools: STORY_WRITE, report: "spec-report", needsStep: false },
  "story-review": { agent: "pipeline-story-reviewer", tier: "sonnet", maxTurns: 40, permission: "dontAsk", tools: READ_ONLY, report: "review-report", needsStep: false, scope: "goal" },
  "accept-write": { agent: "pipeline-acceptance-author", tier: "sonnet", maxTurns: 60, permission: "acceptEdits", tools: ACCEPT_WRITE, report: "spec-report", needsStep: false, scope: "goal" },
  "accept-review": { agent: "pipeline-acceptance-reviewer", tier: "sonnet", maxTurns: 40, permission: "dontAsk", tools: READ_ONLY, report: "review-report", needsStep: false, scope: "goal" },
  "spec-write": { agent: "pipeline-spec-writer", tier: "sonnet", maxTurns: 60, permission: "acceptEdits", tools: SPEC_WRITE, report: "spec-report", needsStep: false, readsDesign: true },
  "spec-revise": { agent: "pipeline-spec-writer", tier: "sonnet", maxTurns: 60, permission: "acceptEdits", tools: SPEC_WRITE, report: "spec-report", needsStep: false, readsDesign: true },
  "spec-verify": { agent: "spec-codebase-verifier", tier: "sonnet", maxTurns: 40, permission: "dontAsk", tools: READ_ONLY, report: "review-report", needsStep: false },
  "spec-cold-read": { agent: "spec-cold-reader", tier: "sonnet", maxTurns: 30, permission: "dontAsk", tools: READ, report: "review-report", needsStep: false },
  tests: {
    agent: "pipeline-test-author",
    tier: "sonnet",
    maxTurns: 40,
    permission: "acceptEdits",
    tools: [...READ, "Edit({testDir}/**)", "Write({testDir}/**)", "Bash({singleTest}*)", "Bash(npm run -s verify*)", ...GIT_READ],
    report: "test-report",
    needsStep: true,
  },
  implement: { agent: "pipeline-implementer", tier: "sonnet", maxTurns: 80, permission: "acceptEdits", tools: [...READ, "Edit", "Write", "Bash"], report: "implement-report", needsStep: true },
  fix: { agent: "pipeline-implementer", tier: "sonnet", maxTurns: 50, permission: "acceptEdits", tools: [...READ, "Edit", "Write", "Bash"], report: "implement-report", needsStep: true },
  "risk-review": { agent: "pipeline-risk-reviewer", tier: "sonnet", maxTurns: 40, permission: "dontAsk", tools: READ_ONLY, report: "review-report", needsStep: true, inputBrief: true },
  "feature-review": { agent: "pipeline-feature-reviewer", tier: "sonnet", maxTurns: 60, permission: "dontAsk", tools: READ_ONLY, report: "review-report", needsStep: false, inputBrief: true },
  "thermos-bugs": { agent: "thermo-nuclear-review-subagent", tier: "sonnet", maxTurns: 40, permission: "dontAsk", tools: READ_ONLY, report: "review-report", needsStep: false, scope: "goal" },
  "thermos-quality": { agent: "thermo-nuclear-code-quality-review-subagent", tier: "sonnet", maxTurns: 40, permission: "dontAsk", tools: READ_ONLY, report: "review-report", needsStep: false, scope: "goal" },
  // The designer answers in the spec writer's report shape (status, summary, files, decisions) on purpose: one schema, one reader.
  design: { agent: "pipeline-designer", tier: "opus", maxTurns: 80, permission: "acceptEdits", tools: DESIGN_WRITE, report: "spec-report", needsStep: false, scope: "goal" },
  "design-review": { agent: "design-reviewer", tier: "sonnet", maxTurns: 40, permission: "dontAsk", tools: READ_ONLY, report: "review-report", needsStep: false, scope: "goal", inputBrief: true, briefKeys: ["Intent", "Decomposition", "Story", "Design", "Map"] },
  "design-tests": {
    agent: "pipeline-test-author",
    tier: "sonnet",
    maxTurns: 40,
    permission: "acceptEdits",
    tools: [...READ, "Edit({designSpec})", "Write({designSpec})", "Bash({singleTest}*)", "Bash(npm run -s verify*)", ...GIT_READ],
    report: "test-report",
    needsStep: false,
    scope: "goal",
    promptLine: "Write {designSpec} only: one test per rule of the design's Boundaries, titled `DESIGN-B<n>: <the rule>`; every test must pass on the current tree.",
  },
  // The after-action review of a finished run (`factory review-run`): read-only, from the run's own records only.
  "review-run": {
    agent: "pipeline-after-action-reviewer",
    tier: "sonnet",
    maxTurns: 40,
    permission: "dontAsk",
    tools: READ_ONLY,
    report: "run-review-report",
    needsStep: false,
    scope: "goal",
    inputBrief: true,
    briefKeys: ["Record"],
    promptLine: "Write the after-action review of goal {goal}'s run from the brief and the records it names, and from nothing else: every item cites its evidence.",
  },
  search: { agent: "code-search", tier: "haiku", maxTurns: 15, permission: "dontAsk", tools: READ_ONLY, report: "search-report", needsStep: false },
};

/** The tokens a tool entry or prompt line may hold, each filled from the settings and the slug at dispatch. */
export const TOOL_TOKENS: Record<string, (slug: string) => string> = {
  "{goal}": (slug) => slug,
  "{testDir}": () => factoryConfig().testDir,
  "{singleTest}": () => factoryConfig().commands.singleTest,
  "{designSpec}": (slug) => testFile(`${slug}-design`),
  "{acceptanceSpec}": (slug) => testFile(`${slug}-acceptance`),
};

/** Fills the tokens of one text; a token left over is a mistake in the table. */
export function fillTokens(text: string, slug: string): string {
  for (const m of text.matchAll(/\{[A-Za-z]+\}/g)) if (!(m[0] in TOOL_TOKENS)) throw new Error(`unknown token ${m[0]} in ${text}`);
  let out = text;
  for (const [token, value] of Object.entries(TOOL_TOKENS)) out = out.replaceAll(token, value(slug));
  return out;
}

/** The --allowedTools entries of a station for one slug. */
export const stationTools = (station: string, slug: string): string[] => STATIONS[station].tools.map((t) => fillTokens(t, slug));
