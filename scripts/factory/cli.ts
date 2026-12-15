// The conveyor CLI. `npm run factory -- <command> ...`. Each command prints human lines and ends with one machine
// line `FACTORY: <command> <OK|REFUSED|FAIL> <reason>`; exit 0 on OK, 1 on FAIL, 2 on REFUSED, 3 on BLOCKED.
// Station table: stations.ts; report and event shapes: schemas/; details: docs/factory/conveyor.md.

import { cmdBrief } from "./brief";
import { cmdComplete } from "./complete";
import { cmdDecisions } from "./decisions";
import { cmdDesign } from "./design";
import { cmdDesignAdds, cmdDesignLint } from "./designLint";
import { cmdDispatch } from "./dispatch";
import { cmdCheckTests, cmdClose, cmdCommit, cmdGate, cmdRed } from "./gates";
import { Finish, refuse, repoRoot, say } from "./lib";
import { cmdLog } from "./log";
import { cmdPlanLint } from "./planLint";
import { cmdRevise } from "./revise";
import { cmdReviewRun } from "./reviewRun";
import { cmdStep } from "./step";
import { cmdStop } from "./stop";
import { cmdThermosFix } from "./thermosFix";
import { cmdCheckTree, cmdDiscard } from "./tree";

const HELP = `usage: npm run factory -- <command>
  dispatch <station> <slug> [step] [--attempt N] [--level L1..L4] [--brief <file>] [--timeout-min M]
  red <slug> <step>
  check-tests <slug> <step>
  gate <slug> <step>
  commit <slug> <step> [--attempt N] [--no-push] [--completion-fix]
  close <slug> [--no-push]
  step <slug> <N> [--pr] [--no-push] [--fix <brief>]
  stop <slug> <token> [--detail <file>] [--pr]
  revise <slug> --brief <report> [--pr] [--no-push]
  complete <slug> --verify [--pr] [--no-push]
  complete <slug> --finish [--no-push]
  check-tree <slug>
  discard <slug> <N|current>
  log <slug>
  brief <slug>
  design <goal> [--pr] [--no-push]
  design <goal> --check-complete [--pr] [--no-push]
  design-lint <goal>
  design-adds <slice>
  plan-lint <slug>
  decisions <slug> [<slug>…] [--markdown | --check]
  review-run <goal> [--pr] [--no-push]
  thermos-fix <goal> <finding-id> --kind bug|structure --brief <file> --files <path>[,<path>...] [--pr] [--no-push]`;

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const tag = command ?? "none";
  try {
    if (command === undefined || command === "--help" || command === "help") {
      say(HELP);
      return refuse("no-command");
    }
    process.chdir(repoRoot());
    const run = { dispatch: cmdDispatch, red: cmdRed, "check-tests": cmdCheckTests, gate: cmdGate, commit: cmdCommit, close: cmdClose, step: cmdStep, stop: cmdStop, revise: cmdRevise, complete: cmdComplete, "check-tree": cmdCheckTree, discard: cmdDiscard, log: cmdLog, brief: cmdBrief, design: cmdDesign, "design-lint": cmdDesignLint, "design-adds": cmdDesignAdds, "plan-lint": cmdPlanLint, decisions: cmdDecisions, "review-run": cmdReviewRun, "thermos-fix": cmdThermosFix }[command];
    if (run === undefined) {
      say(HELP);
      return refuse("unknown-command");
    }
    const reason = run(rest);
    say(`FACTORY: ${command} OK ${reason}`);
    return 0;
  } catch (e) {
    if (e instanceof Finish) {
      say(`FACTORY: ${tag} ${e.verdict} ${e.reason}`);
      return e.verdict === "REFUSED" ? 2 : e.verdict === "BLOCKED" ? 3 : 1;
    }
    say(`FACTORY: ${tag} FAIL unexpected-error ${(e as Error).message.split("\n")[0]}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
