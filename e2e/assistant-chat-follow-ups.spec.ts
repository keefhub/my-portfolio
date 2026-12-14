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
async function ownerPost(request: APIRequestContext, body: unknown, raw?: string): Promise<Reply> {
  return send(request, await cookieOf(OWNER), "POST", ROUTE, body, raw);
}

const REPLY: Record<string, unknown> = {
  kind: "task",
  title: "Finish the SIT checks",
  description: null,
  priority: null,
  points: null,
  due: null,
  tags: [],
  checklist: [],
  more: false,
};
const LOWTEXT = JSON.stringify({ ...REPLY, priority: "low" });
const HIGH = { ...REPLY, priority: "high" };
const SIMPLE = "add a task to finish the SIT checks";
const TURN_HEADER = "x-assistant-turn";

type Msg = { role: string; content: unknown };
const textOf = (content: unknown): string =>
  typeof content === "string" ? content : (content as { text: string }[]).map((p) => p.text).join("");
function messagesOf(index = 0): Msg[] {
  return received()[index].body.messages as Msg[];
}
const decode = (header: string): string => Buffer.from(header, "base64url").toString("utf8");
const kindOf = (r: Reply): unknown => (r.json as { kind?: unknown } | null)?.kind;

test.beforeEach(() => {
  reset();
});

test("E2E-01: a signed-out or non-owner request is refused before anything is read or sent", async ({ request }) => {
  setReply(REPLY);
  const withTurns = { instruction: "make it high priority", turns: [{ instruction: SIMPLE, reply: LOWTEXT }] };
  const eleven = {
    instruction: "go on",
    turns: Array.from({ length: 11 }, (_, k) => ({ instruction: "step " + (k + 1), reply: LOWTEXT })),
  };
  const other = await cookieOf(OTHER);
  const a = await send(request, null, "POST", ROUTE, withTurns);
  const b = await send(request, other, "POST", ROUTE, withTurns);
  const c1 = await send(request, null, "POST", ROUTE, eleven);
  const c2 = await send(request, null, "POST", ROUTE, undefined, "nope");
  const d1 = await send(request, other, "POST", ROUTE, eleven);
  const d2 = await send(request, other, "POST", ROUTE, undefined, "nope");
  for (const r of [a, c1, c2]) {
    expect(r.status).toBe(401);
    expect(r.json).toEqual({ error: "not-signed-in" });
  }
  for (const r of [b, d1, d2]) {
    expect(r.status).toBe(403);
    expect(r.json).toEqual({ error: "not-allowed" });
  }
  expect(fs.existsSync(RECEIVED())).toBe(false);
});

test("E2E-02: the earlier turns are accepted and sent to the model in order", async ({ request }) => {
  setReply(REPLY);
  const a = await ownerPost(request, { instruction: SIMPLE });
  const b = await ownerPost(request, { instruction: SIMPLE, turns: [] });
  const c = await ownerPost(request, {
    instruction: "make it high priority",
    turns: [{ instruction: "  " + SIMPLE + "  ", reply: LOWTEXT }],
  });
  const ten = Array.from({ length: 10 }, (_, k) => ({ instruction: "step " + (k + 1), reply: LOWTEXT }));
  const d = await ownerPost(request, { instruction: "go on", turns: ten });
  const e1 = await ownerPost(request, { instruction: "go on", turns: [{ instruction: "x", reply: "a".repeat(9000) }] });
  const e2 = await ownerPost(request, { instruction: "go on", turns: [{ instruction: "x", reply: "€".repeat(3000) }] });
  const f = await ownerPost(request, { instruction: "go on", turns: [{ instruction: "y".repeat(2000), reply: LOWTEXT }] });
  for (const r of [a, b, c, d, e1, e2, f]) {
    expect(r.status).toBe(200);
    expect(kindOf(r)).toBe("proposal");
  }
  expect(received()).toHaveLength(7);
  expect(messagesOf(0)).toHaveLength(1);
  expect(messagesOf(1)).toHaveLength(1);
  const mc = messagesOf(2);
  expect(mc).toHaveLength(3);
  expect(mc[0].role).toBe("user");
  expect(textOf(mc[0].content)).toBe("Instruction: " + SIMPLE);
  expect(mc[1].role).toBe("assistant");
  expect(textOf(mc[1].content)).toBe(LOWTEXT);
  expect(mc[2].role).toBe("user");
  expect(textOf(mc[2].content).startsWith("Today (Singapore): Friday 2026-12-11")).toBe(true);
  expect(textOf(mc[2].content).endsWith("Instruction: make it high priority")).toBe(true);
  const md = messagesOf(3);
  expect(md).toHaveLength(21);
  expect(textOf(md[0].content)).toBe("Instruction: step 1");
  expect(textOf(md[18].content)).toBe("Instruction: step 10");
  expect(md[19].role).toBe("assistant");
  expect(textOf(md[19].content)).toBe(LOWTEXT);
  expect(textOf(md[20].content).endsWith("Instruction: go on")).toBe(true);
});

test("E2E-03: a malformed conversation is 400 invalid before anything is sent", async ({ request }) => {
  setReply(REPLY);
  const t = (over: Record<string, unknown>): Record<string, unknown> => ({ instruction: "a", reply: "b", ...over });
  const one = (turn: unknown): unknown => ({ instruction: "a", turns: [turn] });
  const bodies: unknown[] = [
    { instruction: "a", turns: "x" },
    { instruction: "a", turns: {} },
    one(null),
    one({ instruction: "a" }),
    one({ reply: "b" }),
    one(t({ extra: 1 })),
    one(t({ instruction: "   " })),
    one(t({ reply: "   " })),
    one(t({ instruction: 5 })),
    one(t({ reply: 5 })),
    one(t({ instruction: "i".repeat(2001) })),
    { instruction: "a", turns: Array.from({ length: 11 }, () => t({})) },
    one(t({ reply: "a".repeat(9001) })),
    one(t({ reply: "€".repeat(3001) })),
    { instruction: "a", turns: [], extra: 1 },
    { turns: [] },
  ];
  for (const body of bodies) {
    const r = await ownerPost(request, body);
    expect(r.status, JSON.stringify(body).slice(0, 80)).toBe(400);
    expect(r.json).toEqual({ error: "invalid" });
  }
  const raw = await ownerPost(request, undefined, "nope");
  expect(raw.status).toBe(400);
  expect(raw.json).toEqual({ error: "invalid" });
  expect(fs.existsSync(RECEIVED())).toBe(false);
});

test("E2E-04: a 200 reply carries the model's own reply text in the turn header", async ({ request }) => {
  setReply(REPLY);
  const a = await ownerPost(request, { instruction: SIMPLE });
  expect(a.status).toBe(200);
  expect(kindOf(a)).toBe("proposal");
  expect((a.json as { proposal: { title: string } }).proposal.title).toBe("Finish the SIT checks");
  expect(a.headers[TURN_HEADER] ?? "").toMatch(/^[A-Za-z0-9_-]+$/);
  expect(decode(a.headers[TURN_HEADER] ?? "")).toBe(JSON.stringify(REPLY));

  setReply({ kind: "cannot" });
  const b = await ownerPost(request, { instruction: SIMPLE });
  expect(b.status).toBe(200);
  expect(b.json).toMatchObject({ kind: "message", reason: "cannot" });
  expect(decode(b.headers[TURN_HEADER] ?? "")).toBe('{"kind":"cannot"}');

  const withEmoji = JSON.stringify({ ...REPLY, title: "Finish the SIT checks é✅" });
  setReply(withEmoji);
  const c = await ownerPost(request, { instruction: SIMPLE + " é✅" });
  expect(c.status).toBe(200);
  expect(decode(c.headers[TURN_HEADER] ?? "")).toBe(withEmoji);

  const big = JSON.stringify({ ...REPLY, description: "a".repeat(8857) });
  expect(Buffer.byteLength(big, "utf8")).toBe(9000);
  setReply(big);
  const d = await ownerPost(request, { instruction: SIMPLE });
  expect(d.status).toBe(200);
  expect(Buffer.byteLength(decode(d.headers[TURN_HEADER] ?? ""), "utf8")).toBe(9000);

  const e1 = await ownerPost(request, { instruction: "" });
  expect(e1.status).toBe(400);
  expect(e1.headers[TURN_HEADER]).toBeUndefined();
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  const e2 = await ownerPost(request, { instruction: SIMPLE });
  expect(e2.status).toBe(503);
  expect(e2.headers[TURN_HEADER]).toBeUndefined();
  const e3 = await send(request, null, "POST", ROUTE, { instruction: SIMPLE });
  expect(e3.status).toBe(401);
  expect(e3.headers[TURN_HEADER]).toBeUndefined();
});

test("E2E-05: a model reply over 9000 bytes is unavailable with no header", async ({ request }) => {
  const over = JSON.stringify({ ...REPLY, description: "a".repeat(8858) });
  expect(Buffer.byteLength(over, "utf8")).toBe(9001);
  setReply(over);
  const a = await ownerPost(request, { instruction: SIMPLE });
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  expect(a.headers[TURN_HEADER]).toBeUndefined();

  const multi = JSON.stringify({ ...REPLY, description: "é".repeat(1000) + "a".repeat(6858) });
  expect(Buffer.byteLength(multi, "utf8")).toBe(9001);
  setReply(multi);
  const b = await ownerPost(request, { instruction: SIMPLE });
  expect(b.status).toBe(503);
  expect(b.json).toEqual({ error: "unavailable" });
  expect(b.headers[TURN_HEADER]).toBeUndefined();
});

test("E2E-06: no stored value reaches the model and nothing is stored", async ({ request }) => {
  const owner = await cookieOf(OWNER);
  const columns = (await send(request, owner, "GET", "/api/admin/tasks/columns/")).json as { columns: { id: string }[] };
  expect((await send(request, owner, "POST", "/api/admin/tasks/tags/", { name: "infra", colour: 1 })).status).toBe(200);
  const made = await send(request, owner, "POST", "/api/admin/tasks/", {
    columnId: columns.columns[0].id,
    title: "Existing secret task",
    description: "private description",
    priority: "medium",
    dueDate: null,
  });
  expect(made.status).toBe(200);
  const taskId = (made.json as { task: { id: string } }).task.id;
  expect((await send(request, owner, "POST", "/api/admin/tasks/checklist/", { taskId, text: "secret checklist item" })).status).toBe(200);
  expect((await send(request, owner, "POST", "/api/admin/tasks/notes/", { taskId, text: "secret note" })).status).toBe(200);

  setReply(HIGH);
  const r = await ownerPost(request, {
    instruction: "make it high priority",
    turns: [{ instruction: "add a task to finish the SIT checks, low priority", reply: LOWTEXT }],
  });
  expect(r.status).toBe(200);
  const lines = received();
  expect(lines).toHaveLength(1);
  const messages = messagesOf();
  expect(messages).toHaveLength(3);
  expect(textOf(messages[0].content)).toBe("Instruction: add a task to finish the SIT checks, low priority");
  expect(textOf(messages[1].content)).toBe(LOWTEXT);
  expect(textOf(messages[2].content).endsWith("Instruction: make it high priority")).toBe(true);
  const all = JSON.stringify(lines[0].body);
  for (const forbidden of ["Existing secret task", "private description", "secret checklist item", "secret note"]) {
    expect(all).not.toContain(forbidden);
  }
  const dbText = fs.readFileSync(DB_FILE, "utf8");
  expect(dbText).not.toContain("make it high priority");
  expect(dbText).not.toContain("add a task to finish the SIT checks");
  const tasks = (await send(request, owner, "GET", "/api/admin/tasks/")).json as { tasks: { title: string }[] };
  expect(tasks.tasks.map((x) => x.title)).toEqual(["Existing secret task"]);
});

test("E2E-07: the readers see the owner's earlier words as well as the new one", async ({ request }) => {
  setReply({ ...REPLY, title: "Finish the SIT checks ✅" });
  const a = await ownerPost(request, { instruction: "make it high priority" });
  expect(a.status).toBe(200);
  expect(a.json).toMatchObject({ kind: "message", reason: "unclear" });
  const b = await ownerPost(request, {
    instruction: "make it high priority",
    turns: [{ instruction: SIMPLE + " ✅", reply: LOWTEXT }],
  });
  expect(b.status).toBe(200);
  expect(kindOf(b)).toBe("proposal");
  expect((b.json as { proposal: { title: string } }).proposal.title).toBe("Finish the SIT checks ✅");
});

test("E2E-08: the new files keep to their boundaries", () => {
  const root = process.cwd();
  const read = (p: string): string => {
    const file = path.join(root, p);
    expect(fs.existsSync(file), p + " exists").toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const thread = read("src/lib/admin/assistantThread.ts");
  expect(thread).toContain("ASSISTANT_TURN_LIMIT = 10");
  expect(thread).toContain("TURN_MAX_BYTES = 9000");
  for (const bad of ["fetch(", "process.env", "console.", "localStorage", "sessionStorage", "indexedDB", "document.cookie", "server-only", "@/lib/server/"]) {
    expect(thread, bad).not.toContain(bad);
  }
  const store = read("src/lib/server/assistantStore.ts");
  const route = read("src/app/api/admin/assistant/route.ts");
  for (const text of [store, route]) {
    expect(text).not.toContain("embedding");
    expect(text).not.toContain("console.");
  }
  expect(route).not.toContain("x-assistant-turn");
});
