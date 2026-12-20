// `factory stop`: records why a run ended, and with `--pr` opens (or updates) the draft pull request that carries it.

import fs from "node:fs";
import path from "node:path";
import { appendEvent, capture, checkSlug, fail, git, parseArgs, pushHead, refuse, requireWorkBranch, runDir, runId, say, scopeOf, scopeOfSlug, sh, takeLock, writeBrief, writeFileDeep, type Scope } from "./lib";
import { cmdBrief } from "./brief";
import { isKnownStop, stopTokenFor } from "./stops";

const REASON = /^[a-z0-9][a-z0-9-]*$/;

/** Writes .run-logs/<slug>/stop.md and the `stop` event. Returns the text written. The reason is a token of stops.ts. */
export function writeStop(s: string | Scope, reason: string, detailFile?: string): string {
  const scope = scopeOf(s);
  const slug = scope.slug;
  if (!REASON.test(reason)) return refuse("bad-reason");
  if (!isKnownStop(reason)) return refuse("unknown-stop-token");
  if (detailFile !== undefined && !fs.existsSync(detailFile)) return refuse("detail-missing");
  const body = [
    `# Stop: ${slug}`,
    "",
    `- Reason: ${reason}`,
    `- Time: ${new Date().toISOString()}`,
    `- Run: ${runId(slug)}`,
    ...(detailFile === undefined ? [] : ["", "## Detail", "", fs.readFileSync(detailFile, "utf8").trimEnd()]),
    "",
  ].join("\n");
  const file = path.join(runDir(slug), "stop.md");
  writeFileDeep(file, body);
  appendEvent({ type: "stop", slug: scope, outcome: reason, detail: detailFile === undefined ? null : path.basename(detailFile) });
  say(`wrote ${file}`);
  return body;
}

/** `owner/repo` from the origin's configured address (https, ssh, scp-like or a plain path: the last two segments). */
export function ownerRepo(): { owner: string; repo: string } {
  const url = git(["config", "--get", "remote.origin.url"]).out.trim();
  if (url === "") return refuse("no-origin");
  const parts = url.replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).filter(Boolean);
  const [owner, repo] = parts.slice(-2);
  if (parts.length < 2 || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return refuse("origin-unparseable");
  return { owner, repo };
}

export function gh(args: string[]): { ok: boolean; out: string; err: string } {
  const r = sh(process.env.FACTORY_GH_BIN || "gh", args, { input: "" });
  return { ok: r.status === 0 && !r.error, out: r.stdout ?? "", err: ((r.stderr ?? "") + (r.error ? String(r.error.message) : "")).trim() };
}

const MAX_BODY = 60_000;

export type StopMeta = { step?: number | null; attempt?: number | null; detailFile?: string };

// A pull request body is read by people and kept: only what names the failure. No gate or test output, no environment value.
const FAIL_LINE = /^\s*(?:FAIL\b|NOT PROVEN\b|PASSES before the code\b|REFUSED\b|MECH: FAIL|[\u2718\u00d7\u2717] |\d+\) )/;
const ENV_LIKE = /\b[A-Z][A-Z0-9_]{2,}=\S|stand-in:|:\/\/|\/tmp\/|\/home\/|\/root\//;
// A secret's shape: a long token-like run (a key, a JWT segment, a hash), `KEY: "value"` or a quoted JSON pair under a secret-sounding name, a bearer value.
const SECRET_LIKE = /[A-Za-z0-9_-]{24,}|["']?[\w-]*(?:key|token|secret|passw|credential|auth)[\w-]*["']?\s*[:=]\s*["'][^"']+["']|\bbearer\s+\S{8,}/i;

/** The failing lines of a detail text: at most 10, each cut at 200 characters, none that looks like an environment value, a secret or a path outside the repo. */
export function failLines(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (!FAIL_LINE.test(line) || ENV_LIKE.test(line) || SECRET_LIKE.test(line) || out.includes(line.slice(0, 200))) continue;
    out.push(line.slice(0, 200));
    if (out.length === 10) break;
  }
  return out;
}

/** One line of a worker's own reason (a BLOCKED or FAIL report's summary) for an event's detail: the first line, cut at
 *  160 characters, or null when it looks like an environment value, a secret or a path outside the repo. */
export function eventWhy(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const line = text.trim().split("\n")[0].trimEnd().slice(0, 160);
  if (line === "" || ENV_LIKE.test(line) || SECRET_LIKE.test(line)) return null;
  return line;
}

function prFacts(slug: string, reason: string, meta: StopMeta): string[] {
  const facts = [`- Token: \`${reason}\``, `- Run: ${runId(slug)}`];
  if (meta.step != null) facts.push(`- Step: ${meta.step}`);
  if (meta.attempt != null) facts.push(`- Attempt: ${meta.attempt}`);
  if (meta.detailFile !== undefined) {
    facts.push(`- Detail: \`${meta.detailFile}\` (in the run's working directory; it is not committed)`);
    let text = "";
    try {
      text = fs.readFileSync(meta.detailFile, "utf8");
    } catch {
      /* the path is still worth naming */
    }
    const lines = failLines(text);
    if (lines.length > 0) facts.push("", "Failing lines:", "", "```", ...lines, "```");
  }
  return facts;
}

/** Pushes the branch and opens a draft pull request into develop, or appends the stop to the open one.
 *  Returns what happened, as "opened draft pull request <url>" or "updated draft pull request #N". Only commits are
 *  pushed: work a failed step left uncommitted stays in the working tree. */
export function openDraftPr(slug: string, reason: string, meta: StopMeta, branch: string): string {
  const { owner, repo } = ownerRepo();
  if (!pushHead()) fail("push-failed");
  const briefLines = capture(() => cmdBrief([slug]));
  const section = [
    `## Factory stop: ${reason}`,
    "",
    ...prFacts(slug, reason, meta),
    "",
    "## Brief",
    "",
    "```",
    briefLines.finish !== null && briefLines.finish.verdict !== "OK" ? `(brief unavailable: ${briefLines.finish.reason})` : briefLines.lines.join("\n"),
    "```",
  ].join("\n");

  const head = `${owner}:${branch}`;
  const found = gh(["api", `repos/${owner}/${repo}/pulls?head=${encodeURIComponent(head)}&state=open`]);
  if (!found.ok) {
    say(found.err.split("\n")[0]);
    fail("gh-failed");
  }
  let open: { number?: number; body?: string | null }[] = [];
  try {
    const parsed: unknown = JSON.parse(found.out || "[]");
    if (Array.isArray(parsed)) open = parsed as typeof open;
  } catch {
    fail("gh-answer-unreadable");
  }
  const existing = open.find((x) => typeof x.number === "number");
  const clip = (t: string, max: number): string => (t.length > max ? t.slice(0, max) + "\n\n(cut)" : t);
  if (existing !== undefined) {
    // The newest section is kept whole (up to half the limit); it is the old body that gives way.
    const newest = `\n\n---\n\n${clip(section, MAX_BODY / 2)}`;
    const body = clip((existing.body ?? "").trimEnd(), Math.max(0, MAX_BODY - newest.length - 10)) + newest;
    const patched = gh(["api", "--method", "PATCH", `repos/${owner}/${repo}/pulls/${existing.number}`, "-f", `body=${body}`]);
    if (!patched.ok) {
      say(patched.err.split("\n")[0]);
      fail("gh-failed");
    }
    return `updated draft pull request #${existing.number}`;
  }
  const created = gh([
    "api",
    "--method",
    "POST",
    `repos/${owner}/${repo}/pulls`,
    "-f",
    `title=Factory stopped: ${slug} (${reason})`,
    "-f",
    `head=${branch}`,
    "-f",
    "base=develop",
    "-f",
    `body=${clip(section, MAX_BODY)}`,
    "-F",
    "draft=true",
  ]);
  if (!created.ok) {
    say(created.err.split("\n")[0]);
    fail("gh-failed");
  }
  let url = "";
  try {
    url = String((JSON.parse(created.out) as { html_url?: string }).html_url ?? "");
  } catch {
    /* the pull request exists; the address is only for the human line */
  }
  say(`draft pull request: ${url || "(address not returned)"}`);
  return `opened draft pull request${url === "" ? "" : ` ${url}`}`;
}

/** The stop of a failed command: writes it and, when `branch` is given, opens or updates the draft pull request. A pull
 *  request fault never hides the stop's own reason; the note it returns goes after the reason on the machine line. */
export function recordStop(s: string | Scope, reason: string, detailFile: string, branch: string | null, meta: StopMeta = {}): string {
  const slug = scopeOf(s).slug;
  writeStop(s, reason, detailFile);
  if (branch === null) return "";
  const c = capture(() => openDraftPr(slug, reason, { ...meta, detailFile }, branch));
  return c.finish === null ? ` (${c.result})` : ` (draft pull request not opened: ${c.finish.reason})`;
}

/** Ends a run that failed after work was done: the real stop token (an unknown one becomes `step-failed`, the reason
 *  kept in the detail), the detail file, `stop.md`, the event and, with `branch`, the draft pull request. Always throws FAIL. */
export function failWithStop(s: string | Scope, reason: string, lines: string[], o: { detailName: string; branch: string | null; step?: number | null; attempt?: number | null }): never {
  const slug = scopeOf(s).slug;
  const token = stopTokenFor(reason);
  const detail = writeBrief(slug, o.detailName, `Stopped: ${token}`, token === reason.split(" ")[0] ? lines : [`reason: ${reason}`, ...lines]);
  const note = recordStop(s, token, detail, o.branch, { step: o.step, attempt: o.attempt });
  return fail(`${token}${note}`);
}

export function cmdStop(args: string[]): string {
  const p = parseArgs(args, ["detail"], ["pr"]);
  const slug = checkSlug(p.positional[0]);
  const scope = scopeOfSlug(slug); // decided once: a goal's events go to its own file
  const reason = p.positional[1];
  if (reason === undefined || !REASON.test(reason)) return refuse("bad-reason");
  if (!isKnownStop(reason)) return refuse("unknown-stop-token");
  let branch = "";
  if (p.bools.has("pr")) {
    // Checked before anything is written: a stop on a protected branch or a detached HEAD opens no pull request.
    branch = requireWorkBranch();
    takeLock();
  }
  writeStop(scope, reason, p.flags.detail);
  if (!p.bools.has("pr")) return reason;
  return `${reason}; ${openDraftPr(slug, reason, { detailFile: p.flags.detail }, branch)}`;
}
