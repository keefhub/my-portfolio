// Whether a Playwright run needs `next start`. Used by playwright.config.ts; kept apart so a test can call it.

/** Specs that read and write files and run child processes only: with these alone no server is needed. */
export const NODE_ONLY_SPECS = ["factory-conveyor.spec.ts", "factory-step.spec.ts", "factory-stop.spec.ts", "factory-decisions.spec.ts", "factory-retries.spec.ts", "factory-review-run.spec.ts", "factory-completion.spec.ts", "factory-thermos-fix.spec.ts", "factory-thin-spec.spec.ts", "factory-autonomy.spec.ts", "factory-stations.spec.ts"];

/** A goal's design spec (`e2e/<goal>-design.spec.ts`, and the design stage's own `e2e/factory-design.spec.ts`) reads files only. */
const DESIGN_SPEC = /^(?:e2e\/)?[a-z0-9]+(?:-[a-z0-9]+)*-design\.spec\.ts$/;

const isNodeOnly = (arg: string): boolean => {
  const a = arg.replace(/^\.\//, "");
  return NODE_ONLY_SPECS.some((n) => a === n || a === `e2e/${n}`) || DESIGN_SPEC.test(a);
};

/** `argv` is process.argv. The server is skipped only when the run names at least one file and every positional
 *  argument after `test` is exactly an allow-listed node-only spec (its basename or its `e2e/` path). Anything else,
 *  a filter, another spec or a stray word, keeps the server. */
export function needsServer(argv: string[]): boolean {
  const rest = argv.slice(2);
  const at = rest.indexOf("test");
  const positional = (at === -1 ? rest : rest.slice(at + 1)).filter((a) => !a.startsWith("-"));
  return positional.length === 0 || !positional.every(isNodeOnly);
}
