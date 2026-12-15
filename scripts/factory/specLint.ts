// The spec lint (`scripts/check-spec.sh`) on a spec a worker just rewrote: `revise` and `thermos-fix` run it before they
// commit, so a plan slip (a file a Change describes but Files leave out, an importer of a changed module left out, a Verify
// that runs a missing file, a malformed decision tag) goes back to the writer that made it, instead of blocking a Step later.
//
// Only the failures the rewrite added are judged: a spec in the middle of its build fails rules that describe history (an
// earlier Step's `add` path exists now), and the lint runs with CHECK_SPEC_FORCE_PATHS=1 so the plan rules run at all.

import path from "node:path";
import { say, sh } from "./lib";

/** The FAIL lines of the spec lint on the slug's spec as it is on disk. */
export function specLintFails(slug: string): string[] {
  const r = sh("bash", [path.join(__dirname, "..", "check-spec.sh"), slug], { env: { ...process.env, CHECK_SPEC_FORCE_PATHS: "1" } });
  return String(r.stdout ?? "").split("\n").filter((l) => l.startsWith("FAIL "));
}

/** The failures of `after` that `before` does not have. */
export const newFails = (before: string[], after: string[]): string[] => after.filter((l) => !before.includes(l));

/** The brief that sends a rewrite back to its writer with the failures it added. */
export function lintBrief(spec: string, fails: string[]): string {
  return [
    `# Fix what the spec lint found in your rewrite`,
    ``,
    `Your rewrite of ${spec} is not committed yet. \`npm run check:spec\` fails on these lines, which your rewrite added:`,
    ``,
    ...fails.map((l) => `- ${l}`),
    ``,
    `Fix each one in the spec and change nothing else:`,
    `- MENTIONS: add the file to the Step's Files, or reword the bullet so it does not describe a change to that file.`,
    `- CALLERS: add the importer to the Step's Files when the change breaks it, or name it in the Step when it keeps working (for instance "callers unchanged: \`A.tsx\`").`,
    `- VERIFY-PATHS: run an e2e file that exists or that this or an earlier Step adds.`,
    `- NARROWS: write the tag as \`[auto: narrows intent §<n>]\` or \`[auto: narrows story]\` exactly, or drop it when the line narrows nothing.`,
    `- Any other rule: follow its message.`,
    ``,
    `Run \`npm run check:spec -- <slug>\` to see the lines again before you report DONE.`,
    ``,
  ].join("\n");
}

/** The stop a rewrite that still fails the lint ends in: a malformed decision tag keeps its own token. */
export const lintStopToken = (fails: string[]): "narrows-malformed" | "spec-lint-failed" => (fails.some((l) => l.startsWith("FAIL NARROWS ")) ? "narrows-malformed" : "spec-lint-failed");

/** Prints the failures a rewrite added, under a heading. */
export function sayFails(heading: string, fails: string[]): void {
  say(heading);
  for (const l of fails) say(`  ${l}`);
}
