import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The rows share one stand-in database file and one stand-in answer directory, so every test starts with reset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER: Claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const OTHER: Claims = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}

function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function readDbFile(): Record<string, unknown> {
  if (!fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function setClock(iso: string): void {
  const content = readDbFile();
  content.taskTimeNow = iso;
  content.taskFinishNow = iso;
  writeDbFile(content);
}
const DEFAULT_CLOCK = "2026-12-11T02:00:00.000Z";

function clearAnswerDir(): void {
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  setClock(DEFAULT_CLOCK);
  clearAnswerDir();
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}
const RECEIVED = (): string => path.join(ANSWER_DIR, "received.jsonl");
function received(): { body: Record<string, unknown> }[] {
  if (!fs.existsSync(RECEIVED())) return [];
  return fs
    .readFileSync(RECEIVED(), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { body: Record<string, unknown> })
    .filter((entry) => entry.body?.model === "claude-sonnet-5-5");
}

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown, raw?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (raw !== undefined) {
    body = raw;
    headers["content-type"] = "application/json";
  } else if (data !== undefined) {
    body = JSON.stringify(data);
    headers["content-type"] = "application/json";
  }
  const res = await request.fetch(url, { method, headers, data: body, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json, headers: res.headers() };
}

const TASKS = "/api/admin/tasks/";
const TAGS = "/api/admin/tasks/tags/";
const CHECKLIST = "/api/admin/tasks/checklist/";
const COLUMNS = "/api/admin/tasks/columns/";
const SPRINTS = "/api/admin/tasks/sprints/";
const TIME = "/api/admin/tasks/time/";
const NOTES = "/api/admin/tasks/notes/";
const LINKS = "/api/admin/tasks/links/";
const STUDY = "/api/admin/study-notes/";

const I1 = "add a task to renew the domain";
const DESC = "Renew the domain registration before it expires and check that the DNS records still point to the site.";
const STEPS = ["Log in to the registrar", "Renew the domain for one year", "Check the DNS records"];
const R1: Record<string, unknown> = {
  kind: "task",
  title: "Renew the domain",
  description: DESC,
  priority: "medium",
  points: 2,
  due: { weekday: "friday" },
  tags: ["admin", "domains"],
  checklist: STEPS,
  more: false,
};


async function ownerPost(request: APIRequestContext, body: unknown, raw?: string): Promise<Reply> {
  return send(request, await cookieOf(OWNER), "POST", ROUTE, body, raw);
}
async function ownerGet(request: APIRequestContext, url: string): Promise<Reply> {
  return send(request, await cookieOf(OWNER), "GET", url);
}
async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  return send(request, await cookieOf(OWNER), method, url, data);
}
async function boardB1(request: APIRequestContext): Promise<void> {
  expect((await ownerGet(request, COLUMNS)).status).toBe(200);
  expect((await ownerSend(request, "POST", TAGS, { name: "admin", colour: 1 })).status).toBe(200);
  expect((await ownerSend(request, "POST", TAGS, { name: "infra", colour: 1 })).status).toBe(200);
}
async function firstColumn(request: APIRequestContext): Promise<string> {
  return ((await ownerGet(request, COLUMNS)).json as { columns: { id: string }[] }).columns[0].id;
}
async function boardState(request: APIRequestContext): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const url of [TASKS, TAGS, CHECKLIST]) {
    const r = await ownerGet(request, url);
    expect(r.status).toBe(200);
    out.push(r.json);
  }
  return out;
}
const proposalOf = (reply: Reply): Record<string, unknown> => (reply.json as { proposal: Record<string, unknown> }).proposal;
const tagNames = async (request: APIRequestContext): Promise<string[]> =>
  ((await ownerGet(request, TAGS)).json as { tags: { name: string }[] }).tags.map((t) => t.name);
const firstText = (): string => {
  const lines = received();
  expect(lines).toHaveLength(1);
  const content = (lines[0].body.messages as { content: unknown }[])[0].content;
  return typeof content === "string" ? content : (content as { text: string }[]).map((p) => p.text).join("");
};
async function ask(request: APIRequestContext, instruction: string, reply: unknown): Promise<Reply> {
  setReply(reply);
  const r = await ownerPost(request, { instruction });
  expect(r.status, instruction).toBe(200);
  return r;
}

const sugg = (r: Reply): string[] => proposalOf(r).suggested as string[];

test.beforeEach(() => {
  reset();
});

test("E2E-01: a number that only appears in another phrase does not count as typed points", async ({ request }) => {
  await boardB1(request);
  const r = await ask(request, "add a task to renew the domain in 3 days", { ...R1, points: 3 });
  expect(proposalOf(r).points).toBe(3);
  expect(sugg(r)).toContain("points");
});

test("E2E-02: a priority word that only appears inside another word does not count as typed", async ({ request }) => {
  await boardB1(request);
  const r = await ask(request, "add a task to buy a low-cost monitor", { ...R1, priority: "low" });
  expect(proposalOf(r).priority).toBe("low");
  expect(sugg(r)).toContain("priority");
});

test("E2E-03: points given next to their cue are not marked", async ({ request }) => {
  await boardB1(request);
  const r = await ask(request, "add a task to renew the domain in 3 days, 3 points", { ...R1, points: 3 });
  expect(sugg(r)).not.toContain("points");
  const r2 = await ask(request, "add a task to renew the domain, points 3", { ...R1, points: 3 });
  expect(sugg(r2)).not.toContain("points");
});

test("E2E-04: priority given next to its cue is not marked", async ({ request }) => {
  await boardB1(request);
  for (const text of ["add a task to buy a monitor, low priority", "add a task to buy a monitor, priority low"]) {
    const r = await ask(request, text, { ...R1, priority: "low" });
    expect(sugg(r), text).not.toContain("priority");
  }
});
