import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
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
  for (const forbidden of ["private description", "secret checklist item", "secret note"]) {
    expect(all).not.toContain(forbidden);
  }
  expect(textOf(messages[2].content)).toContain("Recent tasks:\n- Existing secret task | medium | none | none");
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

const PANEL = "/bright-warm-greenhouse/";
const TASKS = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
const UNAVAILABLE = "The assistant is not available right now. Nothing was changed.";
const LOW = { ...REPLY, priority: "low" };
const LOWINSTR = "add a task to finish the SIT checks, low priority";
const HIGHINSTR = "make it high priority";

type Recorded = { method: string; path: string };
async function ownerPage(
  browser: Browser,
  viewport?: { width: number; height: number },
): Promise<{ page: Page; requests: Recorded[]; close: () => Promise<void> }> {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    requests.push({ method: r.method(), path: new URL(r.url()).pathname });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const groups = (page: Page, name = "Proposed task"): Locator => page.getByRole("group", { name });
const approveAll = (page: Page): Locator => page.getByRole("button", { name: "Approve", exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] => requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path);
type TaskRow = { id: string; title: string; priority: string; description: string };
async function tasksJson(request: APIRequestContext): Promise<unknown> {
  return (await send(request, await cookieOf(OWNER), "GET", TASKS)).json;
}
async function tasksOf(request: APIRequestContext): Promise<TaskRow[]> {
  return ((await tasksJson(request)) as { tasks: TaskRow[] }).tasks;
}
async function createTask(request: APIRequestContext, title: string, extra: Record<string, unknown> = {}): Promise<string> {
  const owner = await cookieOf(OWNER);
  const cols = (await send(request, owner, "GET", COLUMNS)).json as { columns: { id: string }[] };
  const made = await send(request, owner, "POST", TASKS, {
    columnId: cols.columns[0].id,
    title,
    description: "",
    priority: "low",
    dueDate: null,
    ...extra,
  });
  expect(made.status).toBe(200);
  return (made.json as { task: { id: string } }).task.id;
}

test("E2E-09: a follow-up replaces the open card and only the new card can be approved", async ({ browser, request }) => {
  setReply(LOW);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, LOWINSTR);
  await expect(groups(page)).toHaveCount(1);
  await expect(groups(page).first()).toContainText("Low");
  setReply(HIGH);
  await sendInstruction(page, HIGHINSTR);
  await expect(groups(page)).toHaveCount(2);
  const first = groups(page).nth(0);
  const second = groups(page).nth(1);
  await expect(first).toContainText("Replaced");
  await expect(first).toContainText("Low");
  await expect(first.getByRole("button")).toHaveCount(0);
  await expect(second).toContainText("High");
  await expect(second.getByRole("button", { name: "Approve" })).toBeEnabled();
  await expect(second.getByRole("button", { name: "Reject" })).toBeEnabled();
  await expect(approveAll(page)).toHaveCount(1);
  await expect(logOf(page)).toContainText(HIGHINSTR);
  expect(await tasksJson(request)).toEqual({ tasks: [] });
  const m = messagesOf(1);
  expect(m).toHaveLength(3);
  expect(m[0].role).toBe("user");
  expect(textOf(m[0].content)).toBe("Instruction: " + LOWINSTR);
  expect(m[1].role).toBe("assistant");
  expect(textOf(m[1].content)).toBe(JSON.stringify(LOW));
  expect(m[2].role).toBe("user");
  expect(textOf(m[2].content).endsWith("Instruction: " + HIGHINSTR)).toBe(true);
  const mark = requests.length;
  await second.getByRole("button", { name: "Approve" }).click();
  await expect(second).toContainText("Added");
  const rows = await tasksOf(request);
  expect(rows).toHaveLength(1);
  expect(rows[0].title).toBe("Finish the SIT checks");
  expect(rows[0].priority).toBe("high");
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/tasks/"]);
  await close();
});

test("E2E-10: after Reject the next message starts alone and nothing is replaced", async ({ browser, request }) => {
  setReply(LOW);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, LOWINSTR);
  await expect(groups(page)).toHaveCount(1);
  await groups(page).first().getByRole("button", { name: "Reject" }).click();
  await expect(groups(page).first()).toContainText("Rejected");
  setReply(HIGH);
  await sendInstruction(page, HIGHINSTR);
  await expect(groups(page)).toHaveCount(2);
  const m = messagesOf(1);
  expect(m).toHaveLength(1);
  expect(textOf(m[0].content).endsWith("Instruction: " + HIGHINSTR)).toBe(true);
  const first = groups(page).nth(0);
  const second = groups(page).nth(1);
  await expect(first).toContainText("Rejected");
  await expect(first).toContainText("Low");
  await expect(first).not.toContainText("Replaced");
  await expect(first).not.toContainText("High");
  await expect(second).toContainText("High");
  await expect(second.getByRole("button", { name: "Approve" })).toBeEnabled();
  await expect(second.getByRole("button", { name: "Reject" })).toBeEnabled();
  expect(await tasksJson(request)).toEqual({ tasks: [] });
  await close();
});

test("E2E-11: after Approve the next message starts alone and the saved card stays", async ({ browser, request }) => {
  setReply(LOW);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, LOWINSTR);
  await expect(groups(page)).toHaveCount(1);
  await groups(page).first().getByRole("button", { name: "Approve" }).click();
  await expect(groups(page).first()).toContainText("Added");
  setReply(HIGH);
  await sendInstruction(page, HIGHINSTR);
  await expect(groups(page)).toHaveCount(2);
  expect(messagesOf(1)).toHaveLength(1);
  const first = groups(page).nth(0);
  await expect(first).toContainText("Added");
  await expect(first).toContainText("Low");
  await expect(first).not.toContainText("Replaced");
  await expect(groups(page).nth(1)).toContainText("High");
  await expect(groups(page).nth(1).getByRole("button", { name: "Approve" })).toBeEnabled();
  const rows = await tasksOf(request);
  expect(rows).toHaveLength(1);
  expect(rows[0].title).toBe("Finish the SIT checks");
  expect(rows[0].priority).toBe("low");
  await close();
});

test("E2E-12: Reject saves nothing, and a reload forgets the chat and stores nothing", async ({ browser, request }) => {
  await createTask(request, "Other task");
  setReply(LOW);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, LOWINSTR);
  await expect(groups(page)).toHaveCount(1);
  setReply(HIGH);
  await sendInstruction(page, HIGHINSTR);
  await expect(groups(page)).toHaveCount(2);
  await groups(page).nth(1).getByRole("button", { name: "Reject" }).click();
  await expect(groups(page).nth(1)).toContainText("Rejected");
  let rows = await tasksOf(request);
  expect(rows.map((r) => r.title)).toEqual(["Other task"]);
  expect(rows[0].priority).toBe("low");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(logOf(page)).not.toContainText(HIGHINSTR);
  await expect(groups(page)).toHaveCount(0);
  rows = await tasksOf(request);
  expect(rows.map((r) => r.title)).toEqual(["Other task"]);
  const stores = await page.evaluate(() => {
    const out: string[] = [];
    for (const s of [window.localStorage, window.sessionStorage]) {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i)!;
        out.push(k + "=" + s.getItem(k));
      }
    }
    return out;
  });
  for (const entry of stores) {
    expect(entry.toLowerCase()).not.toContain("assistant");
    expect(entry).not.toContain("Finish the SIT checks");
  }
  await close();
});

test("E2E-13: a failed follow-up leaves the card open and the earlier turn is kept", async ({ browser, request }) => {
  setReply(LOW);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, LOWINSTR);
  await expect(groups(page)).toHaveCount(1);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  await sendInstruction(page, HIGHINSTR);
  await expect(logOf(page)).toContainText(UNAVAILABLE);
  await expect(logOf(page)).toContainText(HIGHINSTR);
  await expect(groups(page)).toHaveCount(1);
  await expect(groups(page).first()).toContainText("Low");
  await expect(groups(page).first().getByRole("button", { name: "Approve" })).toBeEnabled();
  await expect(groups(page).first().getByRole("button", { name: "Reject" })).toBeEnabled();
  expect(await tasksJson(request)).toEqual({ tasks: [] });
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  setReply(HIGH);
  const before = received().length;
  await sendInstruction(page, HIGHINSTR);
  await expect(groups(page)).toHaveCount(2);
  expect(messagesOf(before)).toHaveLength(3);
  await expect(groups(page).nth(0)).toContainText("Replaced");
  await expect(groups(page).nth(1)).toContainText("High");
  await close();
});

test("E2E-14: a rule message is not a turn and leaves the open card", async ({ browser, request }) => {
  setReply({ ...REPLY, points: 3 });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "add a task to finish the SIT checks, 3 points");
  await expect(groups(page)).toHaveCount(1);
  setReply({ ...REPLY, points: 5000 });
  await sendInstruction(page, "make it 5000 points");
  await expect(logOf(page)).toContainText("Points must be a whole number from 0 to 999");
  await expect(groups(page)).toHaveCount(1);
  await expect(groups(page).first()).toContainText("3");
  await expect(groups(page).first().getByRole("button", { name: "Approve" })).toBeEnabled();
  await expect(groups(page).first().getByRole("button", { name: "Reject" })).toBeEnabled();
  expect(await tasksJson(request)).toEqual({ tasks: [] });
  setReply({ ...REPLY, points: 5 });
  const before = received().length;
  await sendInstruction(page, "make it 5 points");
  await expect(groups(page)).toHaveCount(2);
  expect(messagesOf(before)).toHaveLength(3);
  await expect(groups(page).nth(0)).toContainText("Replaced");
  await expect(groups(page).nth(1)).toContainText("5");
  await close();
});

test("E2E-15: a name typed in the first message is kept and no stored value is sent", async ({ browser, request }) => {
  const taskId = await createTask(request, "Existing secret task", { description: "private description", priority: "medium" });
  const owner = await cookieOf(OWNER);
  expect((await send(request, owner, "POST", "/api/admin/tasks/checklist/", { taskId, text: "secret checklist item" })).status).toBe(200);
  expect((await send(request, owner, "POST", "/api/admin/tasks/notes/", { taskId, text: "secret note" })).status).toBe(200);
  const EDIT = {
    kind: "edit",
    name: "Existing secret task",
    set: { priority: "low" },
    addTags: [],
    removeTags: [],
    addChecklist: [],
    addLinks: [],
  };
  setReply(EDIT);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "change the priority of the task Existing secret task to low");
  await expect(groups(page, "Proposed change")).toHaveCount(1);
  setReply({ ...EDIT, set: { priority: "urgent" } });
  await sendInstruction(page, "make it urgent");
  await expect(groups(page, "Proposed change")).toHaveCount(2);
  await expect(groups(page, "Proposed change").nth(0)).toContainText("Replaced");
  await expect(groups(page, "Proposed change").nth(1).getByRole("button", { name: "Approve" })).toBeEnabled();
  const m = messagesOf(1);
  expect(m).toHaveLength(3);
  expect(m[1].role).toBe("assistant");
  expect(textOf(m[1].content)).toBe(JSON.stringify(EDIT));
  const body = JSON.stringify(received()[1].body);
  for (const forbidden of ["private description", "secret checklist item", "secret note"]) {
    expect(body).not.toContain(forbidden);
  }
  const rows = await tasksOf(request);
  expect(rows).toHaveLength(1);
  expect(rows[0].priority).toBe("medium");
  expect(rows[0].description).toBe("private description");
  await close();
});

test("E2E-16: only the 10 most recent turns are sent", async ({ browser }) => {
  setReply(REPLY);
  const { page, close } = await ownerPage(browser);
  for (let k = 1; k <= 12; k++) {
    await sendInstruction(page, SIMPLE + ", message " + k);
    await expect(groups(page)).toHaveCount(k);
  }
  await expect(groups(page).filter({ hasText: "Replaced" })).toHaveCount(11);
  const m = messagesOf(11);
  expect(m).toHaveLength(21);
  expect(textOf(m[0].content)).toBe("Instruction: " + SIMPLE + ", message 2");
  expect(textOf(m[18].content)).toBe("Instruction: " + SIMPLE + ", message 11");
  expect(textOf(m[20].content).endsWith("Instruction: " + SIMPLE + ", message 12")).toBe(true);
  await close();
});

test("E2E-17: a card of another kind replaces the open card", async ({ browser, request }) => {
  setReply(LOW);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, LOWINSTR);
  await expect(groups(page)).toHaveCount(1);
  setReply({ kind: "cert-add", name: "AWS Solutions Architect", link: "https://example.com/aws-sa", badge: "/certs/aws.png", leftOut: [] });
  await sendInstruction(page, "add a certification AWS Solutions Architect, link https://example.com/aws-sa, badge /certs/aws.png");
  const cert = groups(page, "Proposed certification");
  await expect(cert).toHaveCount(1);
  await expect(groups(page)).toContainText("Replaced");
  await expect(groups(page).first().getByRole("button")).toHaveCount(0);
  await expect(cert.getByRole("button", { name: "Approve" })).toBeEnabled();
  await expect(cert.getByRole("button", { name: "Reject" })).toBeEnabled();
  await expect(approveAll(page)).toHaveCount(1);
  expect(await tasksJson(request)).toEqual({ tasks: [] });
  await close();
});

test("E2E-18: while a follow-up is being answered the open card and Send are off", async ({ browser }) => {
  setReply(LOW);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, LOWINSTR);
  await expect(groups(page)).toHaveCount(1);
  fs.writeFileSync(path.join(ANSWER_DIR, "delay-ms"), "1500");
  setReply(HIGH);
  await sendInstruction(page, HIGHINSTR);
  await expect(page.getByText("Preparing a proposal").first()).toBeVisible();
  const first = groups(page).first();
  await expect(first.getByRole("button", { name: "Approve" })).toBeDisabled();
  await expect(first.getByRole("button", { name: "Reject" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await expect(groups(page)).toHaveCount(2);
  await expect(groups(page).nth(1)).toContainText("High");
  await expect(groups(page).nth(1).getByRole("button", { name: "Approve" })).toBeEnabled();
  await expect(groups(page).nth(0)).toContainText("Replaced");
  await close();
});

test("E2E-19: a plain message never confirms or approves the open deletion", async ({ browser, request }) => {
  await createTask(request, "Existing secret task");
  setReply({ kind: "delete", name: "Existing secret task" });
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, "delete the task Existing secret task");
  const del = groups(page, "Proposed deletion");
  await expect(del).toHaveCount(1);
  setReply({ kind: "cannot" });
  await sendInstruction(page, "yes, go ahead and delete it");
  await expect(logOf(page)).toContainText("The assistant cannot do that yet.");
  await expect(del).toHaveCount(1);
  await expect(del.getByRole("button", { name: "Confirm delete" })).toBeEnabled();
  await expect(del).not.toContainText("Replaced");
  await expect(groups(page, "Confirm delete")).toHaveCount(0);
  const rows = await tasksOf(request);
  expect(rows.map((r) => r.title)).toEqual(["Existing secret task"]);
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/", "POST /api/admin/assistant/"]);
  await close();
});

test("E2E-20: a replaced card does not widen the page at 375 px", async ({ browser }) => {
  setReply({ ...LOW, description: "x".repeat(200) });
  const { page, close } = await ownerPage(browser, { width: 375, height: 800 });
  await sendInstruction(page, LOWINSTR);
  await expect(groups(page)).toHaveCount(1);
  setReply({ ...HIGH, description: "x".repeat(200) });
  await sendInstruction(page, HIGHINSTR);
  await expect(groups(page)).toHaveCount(2);
  await expect(groups(page).nth(0)).toContainText("Replaced");
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.inner);
  for (let i = 0; i < 2; i++) {
    const box = (await groups(page).nth(i).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  }
  await close();
});

test("E2E-21: the standing documents describe the follow-up turns", () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  expect(claude).toContain("the 10 most recent earlier turns of the open chat");
  expect(claude).toContain("the model's own earlier reply texts");
  expect(claude).toContain('"turns"');
  expect(claude).toContain("claude-sonnet-5-5");
  expect(claude).toContain("The Overview assistant");
  const reference = read("Reference.md");
  expect(reference).toContain("assistantThread");
  expect(reference).toContain("x-assistant-turn");
  expect(reference).toContain("AssistantChat");
  const lines = read("docs/features/OVERVIEW.md").split("\n");
  const item14 = lines.find((l) => l.startsWith("14.")) ?? "";
  const item19 = lines.find((l) => l.startsWith("19.")) ?? "";
  expect(item14).toContain("earlier turns of the open chat");
  expect(item19).toContain("earlier turns of the open chat");
  expect(item14).toContain("claude-sonnet-5-5");
  expect(item14).toContain("the Overview assistant");
});
