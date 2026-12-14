import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const CERTS = "/api/admin/certifications/";
const PROJECTS = "/api/admin/projects/";
const TASKS = "/api/admin/tasks/";
const SUBS = "/api/admin/subscriptions/";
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
const DEFAULT_CLOCK = "2026-12-11T02:00:00.000Z";
function setClock(iso: string): void {
  const content = readDbFile();
  content.taskTimeNow = iso;
  content.taskFinishNow = iso;
  writeDbFile(content);
}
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
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (data !== undefined) {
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
async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  return send(request, await cookieOf(OWNER), method, url, data);
}
async function ownerPost(request: APIRequestContext, body: unknown): Promise<Reply> {
  return ownerSend(request, "POST", ROUTE, body);
}
const decode = (header: string): string => Buffer.from(header, "base64url").toString("utf8");
const TURN_HEADER = "x-assistant-turn";

type Cert = { name: string; icon: string; url: string };
async function seed(request: APIRequestContext, url: string, content: unknown, position: number): Promise<string> {
  const r = await ownerSend(request, "POST", url, { position, content });
  expect(r.status).toBe(200);
  return String((r.json as { id: unknown }).id);
}
const seedCert = (request: APIRequestContext, content: Cert, position: number): Promise<string> => seed(request, CERTS, content, position);
const CP: Cert = { name: "AWS Cloud Practitioner", icon: "/certs/aws-cp.png", url: "https://example.com/old" };
const SA: Cert = { name: "AWS Solutions Architect", icon: "/certs/aws.png", url: "https://example.com/aws-sa" };

const project = (title: string): unknown => ({
  title,
  shortDesc: "A Raspberry Pi that logs soil moisture.",
  description: ["Runs on a Pi."],
  tech: ["Python", "SQLite"],
  github: "",
  demo: "",
});

const STORY1 = "change the AWS certification to expire in 2028";
const R1 = { kind: "cert-edit", target: "AWS", set: {}, leftOut: ["expire in 2028"] };
const QTEXT = 'Which certification do you mean: "AWS Cloud Practitioner" or "AWS Solutions Architect"? Nothing was changed.';
const R2 = { kind: "cert-edit", target: "AWS", set: { url: "https://example.com/new" }, leftOut: [] };
const TURN2 = { instruction: STORY1, reply: JSON.stringify(R1) };
const UNCLEAR = "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.";

test.beforeEach(() => reset());

test("E2E-01: [guard] an ambiguous certification target is asked as a which-one question and nothing changes", async ({ request }) => {
  await seedCert(request, CP, 0);
  await seedCert(request, SA, 1);
  setReply(R1);
  const before = (await ownerSend(request, "GET", CERTS)).json;
  const r = await ownerPost(request, { instruction: STORY1 });
  const after = (await ownerSend(request, "GET", CERTS)).json;
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "ambiguous", text: QTEXT });
  expect(decode(r.headers[TURN_HEADER] ?? "")).toBe(JSON.stringify(R1));
  expect(after).toEqual(before);
  expect(JSON.stringify(after)).toContain("AWS Cloud Practitioner");
  expect(JSON.stringify(after)).toContain("AWS Solutions Architect");
});

test("E2E-02: [guard] an ambiguous project delete names both projects and deletes nothing", async ({ request }) => {
  await seed(request, PROJECTS, project("Portfolio site"), 0);
  await seed(request, PROJECTS, project("Portfolio site redesign"), 1);
  setReply({ kind: "list-delete", section: "projects", target: "portfolio" });
  const r = await ownerPost(request, { instruction: "delete the portfolio project" });
  expect(r.status).toBe(200);
  const body = r.json as { kind: string; reason: string; text: string };
  expect(body.kind).toBe("message");
  expect(body.reason).toBe("ambiguous");
  expect(body.text.startsWith("Which project do you mean: ")).toBe(true);
  expect(body.text).toContain('"Portfolio site"');
  expect(body.text).toContain('"Portfolio site redesign"');
  const list = JSON.stringify((await ownerSend(request, "GET", PROJECTS)).json);
  expect(list).toContain("Portfolio site redesign");
  expect(list.match(/"title":"Portfolio site"/g)?.length ?? 0).toBe(1);
});

test("E2E-03: [guard] an exact title match among similar titles proposes that entry's delete", async ({ request }) => {
  const exact = await seed(request, PROJECTS, project("Portfolio site"), 0);
  await seed(request, PROJECTS, project("Portfolio site redesign"), 1);
  setReply({ kind: "list-delete", section: "projects", target: "PORTFOLIO SITE" });
  const r = await ownerPost(request, { instruction: "delete Portfolio site" });
  expect(r.status).toBe(200);
  const body = r.json as { kind: string; deletion?: { entryId: unknown } };
  expect(body.kind).toBe("list-delete");
  expect(String(body.deletion?.entryId)).toBe(exact);
});

test("E2E-07: a which-section question is a message with reason ask and changes nothing", async ({ request }) => {
  const text = "Do you mean a task or a subscription?";
  const stand = { kind: "ask", text };
  setReply(stand);
  const r = await ownerPost(request, { instruction: "add Netflix" });
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "ask", text });
  expect(decode(r.headers[TURN_HEADER] ?? "")).toBe(JSON.stringify(stand));
  expect(JSON.stringify((await ownerSend(request, "GET", TASKS)).json)).not.toContain("Netflix");
  expect(JSON.stringify((await ownerSend(request, "GET", SUBS)).json)).not.toContain("Netflix");
  const reqs = received();
  expect(reqs.length).toBeGreaterThan(0);
  expect(JSON.stringify(reqs[0].body)).toContain("one short question of at most 200 characters");
});

test("E2E-08: an ask text that breaks a rule is the unclear message, a valid one is shown", async ({ request }) => {
  const bad = [
    "Task or subscription? 🙂",
    'Do you mean "Hulu" as a task or a subscription?',
    "Do you mean a task or a subscription",
    "A".repeat(200) + "?",
    "Task?\nor subscription?",
  ];
  for (const text of bad) {
    setReply({ kind: "ask", text });
    const r = await ownerPost(request, { instruction: "add Netflix" });
    expect(r.status, text).toBe(200);
    expect(r.json, text).toEqual({ kind: "message", reason: "unclear", text: UNCLEAR });
  }
  const good = 'Is "Netflix" a task or a subscription?';
  setReply({ kind: "ask", text: good });
  const r = await ownerPost(request, { instruction: "add Netflix" });
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "ask", text: good });
});

test("E2E-20: [guard] a signed-out or non-owner reply to a question is refused before anything is read or sent", async ({ request }) => {
  setReply(R2);
  const body = { instruction: "the second one", turns: [TURN2] };
  const none = await send(request, null, "POST", ROUTE, body);
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, body);
  expect(other.status).toBe(403);
  expect(received().length).toBe(0);
});
