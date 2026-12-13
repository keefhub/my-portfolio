// Whether a Playwright run needs `next start`. Used by playwright.config.ts; kept apart so a test can call it.

/** Specs that read and write files and run child processes only: with these alone no server is needed. */
export const NODE_ONLY_SPECS = ["factory-conveyor.spec.ts", "factory-step.spec.ts", "factory-stop.spec.ts"];

const isNodeOnly = (arg: string): boolean => {
  const a = arg.replace(/^\.\//, "");
  return NODE_ONLY_SPECS.some((n) => a === n || a === `e2e/${n}`);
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
