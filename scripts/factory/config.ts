// The repository's own settings for the conveyor: what differs from one repository that uses the factory to another.
// They are read from `factory.config.json` at the repository root; every key is optional and its default is the value
// the factory was first built with, so a repository with no file behaves exactly as before. The factory itself is shared
// (see docs/factory/sharing.md): nothing repository-specific belongs in scripts/factory/ outside this file's defaults.
//
// The factory's fixed conventions, which a repository cannot configure: Playwright specs under `e2e/`, specs and stories
// under `docs/features/<slug>/`, goals under `docs/requirements/`, run logs under `.run-logs/`, and the `verify`,
// `check:task`, `check:spec` and `step:packet` npm scripts.

import fs from "node:fs";

export type FactoryConfig = {
  /** The branch every pull request targets, and the fallback base of a slice. */
  baseBranch: string;
  /** Branches a run never writes to. */
  protectedBranches: string[];
  /** The production build, run before the completion e2e spec and when the build output is older than the source. */
  buildCommand: string;
  /** The source directory whose newest change decides whether the build is stale; null: never build first. */
  sourceDir: string | null;
  /** The file the build writes last; its age is compared with `sourceDir`'s newest file. */
  buildStamp: string;
  /** Files under this prefix are screens the visitor sees: a revision that newly brings one into a Step is a rule revision. */
  screenPrefix: string;
  /** Standing documents a Step may amend only when its Files name them. */
  standingDocs: string[];
};

const DEFAULTS: FactoryConfig = {
  baseBranch: "develop",
  protectedBranches: ["develop", "main", "master"],
  buildCommand: "npm run build",
  sourceDir: "src",
  buildStamp: ".next/BUILD_ID",
  screenPrefix: "src/app/",
  standingDocs: ["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"],
};

export const CONFIG_FILE = "factory.config.json";

let cached: FactoryConfig | null = null;

/** The settings of the repository the conveyor runs in (the current directory is its root). */
export function config(): FactoryConfig {
  if (cached !== null) return cached;
  let raw: Partial<FactoryConfig> = {};
  if (fs.existsSync(CONFIG_FILE)) {
    const parsed: unknown = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${CONFIG_FILE} must hold one JSON object`);
    raw = parsed as Partial<FactoryConfig>;
  }
  const merged = { ...DEFAULTS, ...Object.fromEntries(Object.entries(raw).filter(([k]) => k in DEFAULTS && !k.startsWith("$"))) } as FactoryConfig;
  if (typeof merged.baseBranch !== "string" || merged.baseBranch === "") throw new Error(`${CONFIG_FILE}: baseBranch must be a branch name`);
  if (!merged.protectedBranches.includes(merged.baseBranch)) merged.protectedBranches = [...merged.protectedBranches, merged.baseBranch];
  cached = merged;
  return merged;
}
