// One place that cleans the environment a spawned command inherits. The sandbox sets `NODE_OPTIONS=--use-openssl-ca ...`,
// which makes `next build` fail, so every command the conveyor spawns (a test run, a build, a worker and the worker's own
// Bash) gets NODE_OPTIONS without `--use-openssl-ca`; the other flags stay, and an empty value is dropped.

export function cleanNodeOptions(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const kept = value.split(/\s+/).filter((flag) => flag !== "" && flag !== "--use-openssl-ca");
  return kept.length > 0 ? kept.join(" ") : undefined;
}

/** A copy of `env` (default: this process's) with `--use-openssl-ca` removed from NODE_OPTIONS. */
export function cleanEnv(env: Record<string, string | undefined> = process.env): NodeJS.ProcessEnv {
  const out = { ...env } as NodeJS.ProcessEnv;
  const cleaned = cleanNodeOptions(out.NODE_OPTIONS);
  if (cleaned === undefined) delete out.NODE_OPTIONS;
  else out.NODE_OPTIONS = cleaned;
  return out;
}
