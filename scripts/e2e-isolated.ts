// Runs every Playwright spec in e2e/ as its own isolated run, a few at a time.
//
// usage:
//   npm run -s test:e2e:isolated -- [--no-build] [e2e/<slug>.spec.ts ...]
//   E2E_CONCURRENCY=3 (default) is the number of specs running at once.
//   E2E_BASE_PORT=3100 (default): the slots use E2E_BASE_PORT+1, +2, ...
//
// Each spec gets its own port (E2E_PORT 3101, 3102, ...), its own copy of the build output (`.next-run-<port>`, made
// just before the spec starts and deleted after, served through NEXT_DIST_DIR) and so, because playwright.config.ts
// generates fresh stand-in paths per run, its own stand-in database, storage, search and answer. Full logs go to
// .run-logs/e2e-isolated/<spec>.log. Exit status: 1 when any test failed or any spec run crashed.

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

type Spec = { title: string; file?: string; line?: number; tests?: { status?: string; results?: { status?: string; error?: { message?: string } }[] }[] };
type Suite = { file?: string; specs?: Spec[]; suites?: Suite[] };
type Report = { suites?: Suite[] };
type Outcome = { file: string; passed: number; failed: number; flaky: number; skipped: number; seconds: number; failures: string[]; crashed: boolean };

const root = process.cwd();
const logDir = path.join(root, ".run-logs", "e2e-isolated");
const args = process.argv.slice(2);
const noBuild = args.includes("--no-build");
const requested = args.filter((a) => !a.startsWith("--")).map((a) => a.replace(/^\.\//, ""));
const concurrency = Math.max(1, Number(process.env.E2E_CONCURRENCY ?? 3) || 3);
const basePort = Number(process.env.E2E_BASE_PORT ?? 3100) || 3100; // E2E_BASE_PORT moves the slot ports (3101, 3102, ...) when another server holds one

function walk(suites: Suite[] | undefined, fn: (s: Spec, file: string) => void, file = ""): void {
  for (const suite of suites ?? []) {
    const f = suite.file ?? file;
    for (const spec of suite.specs ?? []) fn(spec, spec.file ?? f);
    walk(suite.suites, fn, f);
  }
}

function summarise(file: string, reportFile: string, seconds: number, exitCode: number | null): Outcome {
  const o: Outcome = { file, passed: 0, failed: 0, flaky: 0, skipped: 0, seconds, failures: [], crashed: false };
  let report: Report | null = null;
  try {
    report = JSON.parse(fs.readFileSync(reportFile, "utf8")) as Report;
  } catch {
    report = null;
  }
  if (!report) {
    o.crashed = exitCode !== 0;
    return o;
  }
  walk(report.suites, (spec, f) => {
    for (const t of spec.tests ?? []) {
      const last = t.results?.[t.results.length - 1];
      if (t.status === "skipped") o.skipped++;
      else if (t.status === "flaky") o.flaky++;
      else if (t.status === "expected") o.passed++;
      else {
        o.failed++;
        const first = (last?.error?.message ?? "").replace(/\u001b\[[0-9;]*m/g, "").split("\n").find((l) => l.trim() !== "") ?? "";
        o.failures.push(`${f}:${spec.line ?? 0} ${spec.title}${first ? `  -- ${first.trim().slice(0, 200)}` : ""}`);
      }
    }
  });
  if (exitCode !== 0 && o.failed === 0) o.crashed = true; // exited non-zero with no failing test: the run itself broke
  return o;
}

function runSpec(file: string, port: number): Promise<Outcome> {
  const name = path.basename(file).replace(/\.spec\.ts$/, "");
  const dist = `.next-run-${port}`;
  const reportFile = path.join(logDir, `${name}.json`);
  const started = Date.now();
  fs.rmSync(path.join(root, dist), { recursive: true, force: true });
  fs.cpSync(path.join(root, ".next"), path.join(root, dist), { recursive: true });
  const log = fs.openSync(path.join(logDir, `${name}.log`), "w");
  return new Promise((resolve) => {
    const child = spawn("npx", ["playwright", "test", file], {
      cwd: root,
      stdio: ["ignore", log, log],
      env: { ...process.env, E2E_PORT: String(port), E2E_DIST_DIR: dist, VERIFY_PLAYWRIGHT_JSON: reportFile },
    });
    child.on("close", (code) => {
      fs.closeSync(log);
      fs.rmSync(path.join(root, dist), { recursive: true, force: true });
      resolve(summarise(file, reportFile, (Date.now() - started) / 1000, code));
    });
  });
}

async function main(): Promise<void> {
  const began = Date.now();
  fs.mkdirSync(logDir, { recursive: true });
  if (!noBuild) {
    console.log("building once ...");
    const build = spawnSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" });
    if (build.status !== 0) {
      process.exitCode = 1;
      return;
    }
  }
  if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) {
    console.error("No build in .next; run `npm run build` or drop --no-build.");
    process.exitCode = 1;
    return;
  }
  const files = (requested.length > 0 ? requested : fs.readdirSync(path.join(root, "e2e")).filter((f) => f.endsWith(".spec.ts")).sort().map((f) => `e2e/${f}`));
  console.log(`${files.length} spec(s), ${concurrency} at a time`);

  const outcomes: Outcome[] = [];
  const queue = [...files];
  const slots = Array.from({ length: concurrency }, (_, i) => basePort + 1 + i);
  await Promise.all(
    slots.map(async (port) => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        const o = await runSpec(file, port);
        outcomes.push(o);
        const tag = o.crashed ? "CRASHED" : o.failed > 0 ? "FAIL" : "ok";
        console.log(`${tag.padEnd(7)} ${o.file}  passed ${o.passed}  failed ${o.failed}  flaky ${o.flaky}  skipped ${o.skipped}  ${o.seconds.toFixed(0)}s`);
      }
    }),
  );

  const sum = (k: "passed" | "failed" | "flaky" | "skipped"): number => outcomes.reduce((n, o) => n + o[k], 0);
  const crashed = outcomes.filter((o) => o.crashed);
  console.log(`\nTotals: ${sum("passed")} passed, ${sum("failed")} failed, ${sum("flaky")} flaky, ${sum("skipped")} skipped; ${crashed.length} spec run(s) crashed`);
  console.log(`Wall time: ${((Date.now() - began) / 60000).toFixed(1)} min`);
  const failing = outcomes.flatMap((o) => o.failures).sort();
  if (failing.length > 0) {
    console.log(`\nFailing tests (${failing.length}):`);
    for (const f of failing) console.log(`  ${f}`);
  }
  for (const o of crashed) console.log(`\nCrashed (no report or no failing test but non-zero exit): ${o.file} -> .run-logs/e2e-isolated/${path.basename(o.file).replace(/\.spec\.ts$/, "")}.log`);
  if (sum("failed") > 0 || crashed.length > 0) process.exitCode = 1;
}

void main();
