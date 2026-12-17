// `factory dispatch`: one headless worker on its fixed model, its answer validated against the station's schema.

import fs from "node:fs";
import path from "node:path";
import { designFor, designPathOf } from "./designModel";
import { appendEvent, checkSlug, checkStep, fail, featureScope, goalScope, lastFeatureAttempt, parseArgs, scopeOfSlug, refuse, runDir, say, sh, takeLock, treeHash, warn, writeFileDeep, type Scope, type Tokens, packetFreshness } from "./lib";
import { briefGuards } from "./guards";
import { validate, type Schema } from "./schema";
import { STATIONS, type Station } from "./stations";
import { SETTINGS_FILE, factoryConfig, settingsFileAtHead } from "./config";

const LEVELS = ["L1", "L2", "L3", "L4"];
/** Why a spec is revised (docs/factory/telemetry.md): a review, the lint, a blocked Step, a thermos finding or an owner ruling. */
const REVISE_REASON = /^(?:review|lint|ruling|blocked(?::[0-9]+)?|thermos-fix(?::[A-Za-z0-9._-]+)?)$/;

/** The `tools:` line of an agent file's front matter (null when it has none, which means every tool). */
function agentTools(file: string): string[] | null {
  const fm = /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(file, "utf8"));
  const m = fm ? /^tools:\s*(.*)$/m.exec(fm[1]) : null;
  return m ? m[1].split(",").map((t) => t.trim()) : null;
}

/** The `model:` line of an agent file's front matter, or null when the file has none. */
function agentModel(file: string): string | null {
  const text = fs.readFileSync(file, "utf8");
  const fm = /^---\n([\s\S]*?)\n---/.exec(text);
  const m = fm ? /^model:\s*(\S+)\s*$/m.exec(fm[1]) : null;
  return m ? m[1] : null;
}

type Answer = { ok: true; report: Record<string, unknown>; session: string | null; model: string | null; tokens: Tokens | null; durationMs: number }
  | { ok: false; reason: string; session: string | null; model: string | null; raw?: unknown };

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
}

/** Reads the `claude --output-format json` answer. Anything but a clean, schema-valid structured answer is a fault. */
function readAnswer(run: ReturnType<typeof sh>, schema: Schema, wallMs: number): Answer {
  const timedOut = (run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(String(run.stdout ?? "")) as Record<string, unknown>;
  } catch {
    json = null;
  }
  const session = json && typeof json.session_id === "string" ? json.session_id : null;
  const usage = (json?.usage ?? {}) as Record<string, unknown>;
  const used = json?.modelUsage && typeof json.modelUsage === "object" ? Object.keys(json.modelUsage as object) : [];
  const model = used[0] ?? null;
  const bad = (reason: string, raw?: unknown): Answer => ({ ok: false, reason, session, model, ...(raw === undefined ? {} : { raw }) });
  if (timedOut) return bad("timeout");
  if (run.error) return bad(`spawn-error-${(run.error as NodeJS.ErrnoException).code ?? "unknown"}`);
  if (run.status !== 0) return bad(`exit-${run.status}`);
  if (json === null) return bad("unreadable-output");
  if (json.is_error === true) return bad(`is-error-${typeof json.subtype === "string" ? json.subtype : "unknown"}`);
  const out = json.structured_output;
  if (out === null || typeof out !== "object" || Array.isArray(out)) return bad("no-structured-output");
  const errors = validate(out, schema);
  if (errors.length > 0) return bad(`invalid-answer ${errors.slice(0, 3).join("; ")}`, out);
  return {
    ok: true,
    report: out as Record<string, unknown>,
    session,
    model,
    tokens: { in: num(usage.input_tokens), out: num(usage.output_tokens), cacheRead: num(usage.cache_read_input_tokens), cacheWrite: num(usage.cache_creation_input_tokens) },
    durationMs: num(json.duration_ms) || wallMs,
  };
}

/** A brief is a file inside the repository that is not an environment file. */
function checkBrief(brief: string): void {
  if (!fs.existsSync(brief)) refuse("brief-missing");
  const root = fs.realpathSync(process.cwd());
  const real = fs.realpathSync(path.resolve(brief));
  if (!fs.statSync(real).isFile()) refuse("brief-not-a-file");
  const rel = path.relative(root, real);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) refuse("brief-outside-repo");
  const named = [...path.resolve(brief).split(path.sep), ...rel.split(path.sep)];
  if (named.some((seg) => seg.startsWith(".env"))) refuse("brief-is-an-env-file");
  // Never the repository's own git data, the agent settings, or the run logs (a packet a worker could not trust),
  // except the briefs `factory step` writes itself under .run-logs/<slug>/briefs/ and the station reports under .run-logs/<slug>/reports/ (a fix is briefed with the report it answers).
  const relPosix = rel.split(path.sep).join("/");
  if (relPosix === ".git" || relPosix.startsWith(".git/") || /^\.claude\/settings[^/]*$/.test(relPosix) || (relPosix.startsWith(".run-logs/") && !/^\.run-logs\/[a-z0-9-]+\/(briefs|reports)\/[^/]+$/.test(relPosix))) refuse("brief-is-protected");
}

/** The first lines of a worker's prompt: which station, which feature or goal, and the paths it works from (paths and ids only). */
function promptHead(station: Station, stationName: string, scope: Scope, step: number | null, design: string | null): (string | null)[] {
  const { slug } = scope;
  if (scope.kind === "goal") {
    return [
      `Factory station: ${stationName}.`,
      `Goal: ${slug}.`,
      `Intent: docs/requirements/${slug}-intent.md`,
      `Decomposition: docs/requirements/${slug}.md`,
      `Design: ${design}`,
      "Map: docs/factory/extension-points.md",
      "Step: none (goal level).",
      station.promptLine === undefined ? null : station.promptLine.replaceAll("{goal}", slug),
    ];
  }
  return [
    `Factory station: ${stationName}.`,
    `Feature slug: ${slug}.`,
    `Feature directory: docs/features/${slug}/`,
    design === null ? null : `Design: ${design}`,
    step === null ? "Step: none (feature level)." : `Step: ${step}.`,
    station.promptLine === undefined ? null : station.promptLine.replaceAll("{goal}", slug),
  ];
}

export function cmdDispatch(args: string[]): string {
  const p = parseArgs(args, ["attempt", "level", "brief", "timeout-min", "reason"]);
  const [stationName, slugArg, stepArg] = p.positional;
  if (p.positional.length > 3) refuse("too-many-arguments");
  const station = STATIONS[stationName ?? ""];
  if (!station) return refuse(`unknown-station-${stationName ?? "none"}`);
  const slug = checkSlug(slugArg);
  const scope = station.scope === "goal" ? goalScope(slug) : featureScope(slug);
  // A goal's slug names an intent file and no feature: a feature station given it would write under a directory that is not one.
  if (scope.kind === "feature" && scopeOfSlug(slug).kind === "goal") refuse("goal-slug-for-feature-station");
  if (scope.kind === "goal" && stepArg !== undefined) refuse(`${stationName}-takes-no-step`);
  const step = stepArg === undefined ? null : checkStep(stepArg);
  if (station.needsStep && step === null) refuse(`${stationName}-needs-a-step`);
  // A spec-revise without --attempt takes the next free number: an earlier revise report is never overwritten.
  const attempt = p.flags.attempt === undefined ? (stationName === "spec-revise" ? lastFeatureAttempt(slug, "spec-revise") + 1 : 1) : Number(p.flags.attempt);
  if (!Number.isInteger(attempt) || attempt < 1) refuse("bad-attempt");
  const level = p.flags.level;
  if (level !== undefined && !LEVELS.includes(level)) refuse("bad-level");
  const reason = p.flags.reason;
  if (stationName === "spec-revise" && reason === undefined) refuse("missing-reason");
  if (stationName !== "spec-revise" && reason !== undefined) refuse("reason-only-for-spec-revise");
  if (reason !== undefined && !REVISE_REASON.test(reason)) refuse("bad-reason");
  const brief = p.flags.brief;
  if (brief !== undefined) checkBrief(brief);
  // A spec writer is told which design names its slice; two designs naming it is a refusal before anything runs.
  const design = scope.kind === "goal" ? designPathOf(slug) : station.readsDesign === true ? (designFor(slug)?.file ?? null) : null;
  const timeoutMin = p.flags["timeout-min"] === undefined ? 30 : Number(p.flags["timeout-min"]);
  if (!(timeoutMin > 0)) refuse("bad-timeout");

  // The tier table is the law: the agent file must exist and name the same model.
  const agentFile = path.join(".claude", "agents", `${station.agent}.md`);
  if (!fs.existsSync(agentFile)) refuse(`agent-file-missing ${agentFile}`);
  const fileModel = agentModel(agentFile);
  if (fileModel !== station.tier) refuse(`model-mismatch ${station.agent} says ${fileModel ?? "none"}, table says ${station.tier}`);

  // An agent with a `tools:` list gets only those tools, and the structured answer is itself a tool: without it
  // the worker answers in prose and every call would be a fault.
  const tools = agentTools(agentFile);
  if (tools !== null && !tools.includes("StructuredOutput")) refuse(`agent-tools-lack-StructuredOutput ${station.agent}`);

  takeLock();
  fs.mkdirSync(path.join(runDir(slug), "briefs"), { recursive: true });

  const packet = step === null ? null : path.join(runDir(slug), `step-${step}.md`);
  const packetState = packet === null ? "fresh" : packetFreshness(slug, packet);
  if (packet !== null && packetState !== "fresh") {
    say(`packet ${packet} is ${packetState}: running step:packet`);
    const r = sh("npm", ["run", "-s", "step:packet", "--", slug, String(step)]);
    if (r.status !== 0 || !fs.existsSync(packet)) fail("packet-failed");
  }

  const guards = station.inputBrief && brief !== undefined ? briefGuards(brief) : [];

  // Paths and ids only, never file contents.
  const head = promptHead(station, stationName, scope, step, design);
  const prompt = [
    ...head,
    `Attempt: ${attempt}.`,
    level === undefined ? null : `Level: ${level}.`,
    packet === null ? null : `Packet: ${packet}`,
    brief === undefined ? null : `Brief: ${brief}`,
    stationName === "tests" ? "A production build already exists; do not run `" + factoryConfig().commands.build + "`. If a test cannot run for a reason outside the tests (no server, no build), report it as a note, not BLOCKED; the conveyor's red check runs them. A new test must fail before the code; only an absence/invariant check that earlier steps already made true may pass, and its title must then contain `[guard]`; in a fix Step (heading with `thermos fix (` or `completion fix`) a test of behaviour an earlier Step already built may also pass, and its title then contains `[regression]` (never use it in another Step). A test of behaviour that passes before the code is a wrong test: rewrite it so it fails, never retitle it `[guard]`." : null,
    station.inputBrief && brief !== undefined && guards.length > 0
      ? "Judge each test listed under Guard tests to judge: `absence` only if it checks that something forbidden is absent or unchanged (a file, import, call, write, string), `vacuous` if it asserts behaviour that should have needed the change, or would pass with the feature missing. A test titled `[regression]` (in a fix Step, for behaviour an earlier Step built) gets `real` if it would fail were the fixed behaviour to break, else `vacuous`. Give each a verdict in `guards`."
      : null,
    station.inputBrief && brief !== undefined
      ? scope.kind === "goal"
        ? "The brief file names the files to review; read every one in full. List in `read` every file you read, the brief included."
        : "The diff is in the brief file and the part files it lists; read every one in full. Do not try to run git. List in `read` every file you read, the brief and each part included."
      : null,
    "Read those files yourself. Return your result as the structured output.",
  ]
    .filter((l): l is string => l !== null)
    .join("\n");

  const schemaFile = path.join(__dirname, "schemas", `${station.report}.json`);
  const baseSchema = JSON.parse(fs.readFileSync(schemaFile, "utf8")) as Schema;
  // A review given the conveyor's input brief must say what it read: `read` is required in the schema passed to the worker
  // (a manual dispatch without a brief, and every other station, keeps the shared schema where it is optional).
  const schema: Schema = station.inputBrief && brief !== undefined ? { ...baseSchema, required: [...new Set([...(baseSchema.required ?? []), "read"])] } : baseSchema;
  const argv = [
    "-p",
    prompt,
    "--agent",
    station.agent,
    "--model",
    station.tier,
    "--json-schema",
    JSON.stringify(schema),
    "--output-format",
    "json",
    "--max-turns",
    String(station.maxTurns),
    "--permission-mode",
    station.permission,
    "--allowedTools",
    station.tools.map((t) => t.replaceAll("{goal}", slug)).join(","),
  ];
  // The settings file is the owner's once it is committed: no worker may edit or write it.
  if (settingsFileAtHead()) argv.push("--disallowedTools", `Edit(${SETTINGS_FILE}),Write(${SETTINGS_FILE})`);
  const bin = process.env.FACTORY_CLAUDE_BIN || "claude";
  const label = step === null ? scope.kind : String(step);
  // A risk review is only worth something for the tree it read; `commit` compares this hash to the current one.
  const reviewedTree = stationName === "risk-review" ? treeHash(slug) : null;

  let last: Extract<Answer, { ok: false }> | null = null;
  let leftOut: string[] = []; // the files the first try's `read` missed: the second try's prompt names them
  for (let tryNo = 1; tryNo <= 2; tryNo++) {
    if (tryNo === 2 && leftOut.length > 0) argv[1] = `${prompt}\nYour previous answer's \`read\` was missing these files; read them and list them in \`read\`, in addition to what you already read: ${leftOut.join(", ")}`;
    say(`dispatch ${stationName} ${slug} ${label} attempt ${attempt} (try ${tryNo}/2, ${station.tier}, up to ${timeoutMin} min)`);
    const started = Date.now();
    const run = sh(bin, argv, { timeout: Math.round(timeoutMin * 60_000), input: "" });
    let answer = readAnswer(run, schema, Date.now() - started);
    if (answer.ok && station.inputBrief && brief !== undefined) {
      // A review that did not read the input brief and every part it lists never saw the whole diff: it counts as a fault, not as a pass.
      const miss = missingReads(answer.report.read, brief, station.briefKeys);
      if (miss.paths.length > 0) {
        leftOut = miss.paths;
        const what = [miss.brief ? "the input brief" : null, miss.parts > 0 ? `${miss.parts} of ${miss.total} part files` : null].filter((x): x is string => x !== null);
        answer = { ok: false, reason: `review-incomplete the answer's \`read\` does not list ${what.join(" and ")}`, session: answer.session, model: answer.model, raw: answer.report };
      }
    }
    if (answer.ok && guards.length > 0) {
      // Every guard test the index lists needs a verdict; a `vacuous` one fails the review whatever its status says.
      const given = new Map<string, { verdict: string; why: string }>();
      const list = answer.report.guards;
      if (Array.isArray(list)) for (const g of list) if (g && typeof g === "object") given.set(String((g as Record<string, unknown>).title ?? "").trim(), { verdict: String((g as Record<string, unknown>).verdict), why: String((g as Record<string, unknown>).why ?? "") });
      const titles = [...new Set(guards.map((g) => g.title))];
      const missing = titles.filter((t) => !given.has(t));
      if (missing.length > 0) {
        answer = { ok: false, reason: `review-incomplete the answer's \`guards\` lacks a verdict for ${missing.length} of ${titles.length} guard tests`, session: answer.session, model: answer.model, raw: answer.report };
      } else {
        const vacuous = guards.filter((g, i) => given.get(g.title)?.verdict === "vacuous" && guards.findIndex((x) => x.title === g.title) === i);
        if (vacuous.length > 0) {
          const findings = Array.isArray(answer.report.findings) ? (answer.report.findings as unknown[]) : [];
          answer = {
            ...answer,
            report: {
              ...answer.report,
              status: "FAIL",
              findings: [
                ...findings,
                ...vacuous.map((g) => ({ file: g.file, line: 0, severity: "blocking", summary: `vacuous-test "${g.title}": ${given.get(g.title)?.why ?? ""}` })),
              ],
            },
          };
        }
      }
    }
    if (answer.ok) {
      const file = path.join(runDir(slug), "reports", `${stationName}-${label}-a${attempt}.json`);
      const stored = reviewedTree === null ? answer.report : { ...answer.report, treeHash: reviewedTree };
      writeFileDeep(file, JSON.stringify(stored, null, 2) + "\n");
      const status = String(answer.report.status);
      appendEvent({
        type: "dispatch",
        slug: scope,
        step,
        station: stationName,
        attempt,
        outcome: status.toLowerCase(),
        model: answer.model,
        tokens: answer.tokens,
        durationMs: answer.durationMs,
        session: answer.session,
        detail: [level === undefined ? null : `level=${level}`, reason === undefined ? null : `reason=${reason}`].filter((d) => d !== null).join(" ") || null,
      });
      say(`status: ${status}`);
      say(`REPORT: ${file}`);
      return `${stationName} ${slug} ${label} a${attempt} status=${status}`;
    }
    last = answer;
    warn(`station fault (${answer.reason.split(" ")[0]}) on try ${tryNo}`);
    // A structured answer that was rejected is kept, so a stop can be inspected.
    let saved = "";
    if (answer.raw !== undefined) {
      const faultFile = path.join(runDir(slug), "reports", `${stationName}-${label}-a${attempt}.fault-${tryNo}.json`);
      writeFileDeep(faultFile, JSON.stringify(answer.raw, null, 2) + "\n");
      saved = ` [saved ${faultFile}]`;
      say(`FAULT ANSWER: ${faultFile}`);
    }
    appendEvent({ type: "fault", slug: scope, step, station: stationName, attempt, outcome: answer.reason.split(" ")[0], model: answer.model, session: answer.session, detail: answer.reason.slice(0, Math.max(0, 200 - saved.length)) + saved });
  }
  say(`last fault: ${last?.reason ?? "unknown"}`);
  return fail(last?.reason.startsWith("review-incomplete") ? "review-incomplete" : "station-fault");
}

/** The files a review's brief names: its `PART: <path>` lines and any `<Key>: <path>` line of the station's `briefKeys` (any other brief lists none). */
function briefParts(brief: string, keys: string[] = []): string[] {
  const key = ["PART", ...keys].join("|");
  try {
    return [...fs.readFileSync(brief, "utf8").matchAll(new RegExp(`^(?:${key}): (.+)$`, "gm"))].map((m) => m[1]!.trim());
  } catch {
    return [];
  }
}

/** What the reviewer's `read` (the list of files it read) leaves out: the brief itself and how many of its parts; paths as written or absolute. */
function missingReads(read: unknown, brief: string, keys?: string[]): { brief: boolean; parts: number; total: number; paths: string[] } {
  const norm = (r: string): string => path.posix.normalize(r.split(path.sep).join("/"));
  const root = process.cwd().split(path.sep).join("/");
  const got = new Set<string>();
  // A reviewer may copy the brief's own line (`Brief: <path>`, `Record: <path>`): the label is not part of the path.
  if (Array.isArray(read)) for (const r of read) if (typeof r === "string") got.add(norm(r.trim().replace(/^[A-Za-z]+:\s+/, "")));
  const has = (p: string): boolean => got.has(norm(p)) || got.has(`${root}/${norm(p)}`);
  const parts = briefParts(brief, keys);
  const missingParts = parts.filter((p) => !has(p));
  return { brief: !has(brief), parts: missingParts.length, total: parts.length, paths: [...(has(brief) ? [] : [brief]), ...missingParts] };
}
