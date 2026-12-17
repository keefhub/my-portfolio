// The conveyor's settings: `factory.config.json` at the repository root, loaded once per command (cli.ts).
// Imports only `node:` modules, so the lint scripts and the guard can reach it through the CLI.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const SETTINGS_FILE = "factory.config.json";

export type FactoryConfig = {
  commands: { build: string; featureTest: string; singleTest: string };
  testDir: string;
  testFileTemplate: string;
  protectedBranches: string[];
  prBase: string;
  docFiles: string[];
};

/** Ends the command with exit 2 before anything runs; `key` is null for a missing or unreadable file. */
export class FactoryConfigError extends Error {
  constructor(
    public file: string,
    public key: string | null,
    public problem: string,
  ) {
    super(key === null ? `${file} ${problem}` : `${file}: ${key} ${problem}`);
  }
}

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const getPath = (o: unknown, key: string): unknown => key.split(".").reduce<unknown>((acc, k) => (acc !== null && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), o);

/** Checked in this order; the first bad one is reported. */
export const KEY_RULES: Array<{ key: string; ok: (v: unknown) => boolean; problem: string }> = [
  { key: "commands.build", ok: nonEmpty, problem: "must not be empty" },
  { key: "commands.featureTest", ok: (v) => nonEmpty(v) && v.includes("{slug}"), problem: "must contain {slug}" },
  { key: "commands.singleTest", ok: nonEmpty, problem: "must not be empty" },
  { key: "testDir", ok: (v) => nonEmpty(v) && !v.startsWith("/") && !v.includes("\\") && !v.endsWith("/") && !v.split("/").includes(".."), problem: "must be a relative folder name" },
  { key: "testFileTemplate", ok: (v) => typeof v === "string" && v.includes("{slug}") && !v.includes("/"), problem: "must contain {slug} and no /" },
];

let loaded: FactoryConfig | null = null;

/** Reads and checks the file in the current directory (the repository root). */
export function loadFactoryConfig(): FactoryConfig {
  const file = path.join(process.cwd(), SETTINGS_FILE);
  if (!fs.existsSync(file)) throw new FactoryConfigError(SETTINGS_FILE, null, "is missing");
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new FactoryConfigError(SETTINGS_FILE, null, "is not readable as settings");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new FactoryConfigError(SETTINGS_FILE, null, "is not readable as settings");
  for (const rule of KEY_RULES) {
    if (!rule.ok(getPath(parsed, rule.key))) throw new FactoryConfigError(SETTINGS_FILE, rule.key, rule.problem);
  }
  loaded = parsed as FactoryConfig;
  return loaded;
}

export function factoryConfig(): FactoryConfig {
  return loaded ?? loadFactoryConfig();
}

export const testFile = (name: string): string => `${factoryConfig().testDir}/${factoryConfig().testFileTemplate.replaceAll("{slug}", name)}`;
export const isTestPath = (p: string): boolean => p.startsWith(`${factoryConfig().testDir}/`);
/** A regular expression source matching a path inside the test folder. */
export const testPathPattern = (): string => `^${factoryConfig().testDir.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}/`;
export const featureTestCommand = (slug: string): string => factoryConfig().commands.featureTest.replaceAll("{slug}", slug);
export const completionCommand = (slug: string): string => `${factoryConfig().commands.build} && ${featureTestCommand(slug)}`;
/** True for a single test command: the single-test command, alone or after the build command. */
export function singleTestOf(cmd: string): boolean {
  const c = factoryConfig().commands;
  const bare = cmd.startsWith(`${c.build} && `) ? cmd.slice(c.build.length + 4) : cmd;
  return bare.startsWith(c.singleTest);
}
/** True when the settings file is in the last commit: from then on it is the owner's. */
export function settingsFileAtHead(): boolean {
  return spawnSync("git", ["cat-file", "-e", `HEAD:${SETTINGS_FILE}`], { stdio: "ignore" }).status === 0;
}
