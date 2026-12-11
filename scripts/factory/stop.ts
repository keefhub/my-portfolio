// `factory stop`: records why a run ended, and with `--pr` opens (or updates) the draft pull request that carries it.

import fs from "node:fs";
import path from "node:path";
import { appendEvent, capture, checkSlug, fail, git, parseArgs, refuse, runDir, runId, say, sh, takeLock, writeFileDeep } from "./lib";
import { cmdBrief } from "./brief";

const REASON = /^[a-z0-9][a-z0-9-]*$/;
const PROTECTED = ["develop", "main", "master"];

/** Writes .run-logs/<slug>/stop.md and the `stop` event. Returns the text written. */
export function writeStop(slug: string, reason: string, detailFile?: string): string {
  if (!REASON.test(reason)) return refuse("bad-reason");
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
  appendEvent({ type: "stop", slug, outcome: reason, detail: detailFile === undefined ? null : path.basename(detailFile) });
  say(`wrote ${file}`);
  return body;
}

/** `owner/repo` from the origin's configured address (https, ssh, scp-like or a plain path: the last two segments). */
function ownerRepo(): { owner: string; repo: string } {
  const url = git(["config", "--get", "remote.origin.url"]).out.trim();
  if (url === "") return refuse("no-origin");
  const parts = url.replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).filter(Boolean);
  const [owner, repo] = parts.slice(-2);
  if (parts.length < 2 || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return refuse("origin-unparseable");
  return { owner, repo };
}

function gh(args: string[]): { ok: boolean; out: string; err: string } {
  const r = sh(process.env.FACTORY_GH_BIN || "gh", args, { input: "" });
  return { ok: r.status === 0 && !r.error, out: r.stdout ?? "", err: ((r.stderr ?? "") + (r.error ? String(r.error.message) : "")).trim() };
}

const MAX_BODY = 60_000;

/** Pushes the branch and opens a draft pull request into develop, or appends the stop to the open one. */
function openDraftPr(slug: string, reason: string, stopText: string, branch: string): string {
  const { owner, repo } = ownerRepo();
  const push = git(["push", "-u", "origin", "HEAD"]);
  if (push.status !== 0) {
    say(push.err.trim());
    fail("push-failed");
  }
  const briefLines = capture(() => cmdBrief([slug]));
  const section = [
    `## Factory stop: ${reason}`,
    "",
    stopText.trimEnd(),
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
  const clip = (t: string): string => (t.length > MAX_BODY ? t.slice(0, MAX_BODY) + "\n\n(cut)" : t);
  if (existing !== undefined) {
    const body = clip(`${(existing.body ?? "").trimEnd()}\n\n---\n\n${section}`);
    const patched = gh(["api", "--method", "PATCH", `repos/${owner}/${repo}/pulls/${existing.number}`, "-f", `body=${body}`]);
    if (!patched.ok) {
      say(patched.err.split("\n")[0]);
      fail("gh-failed");
    }
    return `${reason}; updated draft pull request #${existing.number}`;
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
    `body=${clip(section)}`,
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
  return `${reason}; opened draft pull request${url === "" ? "" : ` ${url}`}`;
}

export function cmdStop(args: string[]): string {
  const p = parseArgs(args, ["detail"], ["pr"]);
  const slug = checkSlug(p.positional[0]);
  const reason = p.positional[1];
  if (reason === undefined || !REASON.test(reason)) return refuse("bad-reason");
  let branch = "";
  if (p.bools.has("pr")) {
    // Checked before anything is written: a stop on a protected branch or a detached HEAD opens no pull request.
    const head = git(["symbolic-ref", "--short", "-q", "HEAD"]);
    branch = head.out.trim();
    if (head.status !== 0 || branch === "") return refuse("detached-head");
    if (PROTECTED.includes(branch)) return refuse(`protected-branch-${branch}`);
    takeLock();
  }
  const text = writeStop(slug, reason, p.flags.detail);
  if (!p.bools.has("pr")) return reason;
  return openDraftPr(slug, reason, text, branch);
}
