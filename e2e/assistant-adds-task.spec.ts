import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page, type Route } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The rows share one stand-in database file and one stand-in answer directory, so every test starts with reset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const PANEL = "/bright-warm-greenhouse/";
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
const FULL: Record<string, unknown> = { ...REPLY, priority: "high", points: 3, due: { date: "2026-12-18" }, tags: ["infra"] };
const INSTR_FULL = "add a task to finish the SIT checks due 2026-12-18, high priority, 3 points, tag infra";
const SIMPLE = "add a task to finish the SIT checks";

const TASKS = "/api/admin/tasks/";
const TAGS = "/api/admin/tasks/tags/";
const CHECKLIST = "/api/admin/tasks/checklist/";
const COLUMNS = "/api/admin/tasks/columns/";

async function ownerPost(request: APIRequestContext, body: unknown, raw?: string): Promise<Reply> {
  return send(request, await cookieOf(OWNER), "POST", ROUTE, body, raw);
}
async function ownerGet(request: APIRequestContext, url: string): Promise<Reply> {
  return send(request, await cookieOf(OWNER), "GET", url);
}
async function addTag(request: APIRequestContext, name: string): Promise<void> {
  const owner = await cookieOf(OWNER);
  const columns = await send(request, owner, "GET", COLUMNS);
  expect(columns.status).toBe(200);
  const made = await send(request, owner, "POST", TAGS, { name, colour: 1 });
  expect(made.status).toBe(200);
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

test.beforeEach(() => {
  reset();
});

test("E2E-01: the route refuses a signed-out or non-owner request before anything is read or sent", async ({ request }) => {
  setReply(FULL);
  const json = { instruction: "add a task to finish the SIT checks" };
  const a = await send(request, null, "POST", ROUTE, json);
  expect(a.status).toBe(401);
  expect(a.json).toEqual({ error: "not-signed-in" });
  const b = await send(request, null, "POST", ROUTE, undefined, "not json");
  expect(b.status).toBe(401);
  expect(b.json).toEqual({ error: "not-signed-in" });
  const c = await send(request, await cookieOf(OTHER), "POST", ROUTE, json);
  expect(c.status).toBe(403);
  expect(c.json).toEqual({ error: "not-allowed" });
  expect(fs.existsSync(RECEIVED())).toBe(false);
});

test("E2E-02: an instruction gives a checked proposal and writes nothing", async ({ request }) => {
  await addTag(request, "infra");
  setReply(FULL);
  const r = await ownerPost(request, { instruction: INSTR_FULL });
  expect(r.status).toBe(200);
  expect(r.headers["cache-control"] ?? "").toContain("no-store");
  expect(r.json).toEqual({
    kind: "proposal",
    proposal: {
      title: "Finish the SIT checks",
      description: "",
      priority: "high",
      points: 3,
      dueDate: "2026-12-18",
      tags: [{ name: "infra", isNew: false }],
      checklist: [],
    },
    more: false,
  });
  const tasks = await ownerGet(request, TASKS);
  expect(tasks.json).toEqual({ tasks: [] });
});

test("E2E-03: only the instruction, the tag names and today are sent to the model", async ({ request }) => {
  await addTag(request, "infra");
  await addTag(request, "other-tag");
  const owner = await cookieOf(OWNER);
  const columns = (await send(request, owner, "GET", COLUMNS)).json as { columns: { id: string }[] };
  const made = await send(request, owner, "POST", TASKS, {
    columnId: columns.columns[0].id,
    title: "Existing secret task",
    description: "private description",
    priority: "medium",
    dueDate: null,
  });
  expect(made.status).toBe(200);
  setReply(FULL);
  const r = await ownerPost(request, { instruction: INSTR_FULL });
  expect(r.status).toBe(200);
  const lines = received();
  expect(lines).toHaveLength(1);
  const body = lines[0].body;
  expect(body.model).toBe("claude-sonnet-5-5");
  expect(body.stream).toBeUndefined();
  const messages = body.messages as { content: unknown }[];
  const content = messages[0].content;
  const text = typeof content === "string" ? content : (content as { text: string }[]).map((p) => p.text).join("");
  expect(text).toBe("Today (Singapore): Friday 2026-12-11\nBoard tags: infra, other-tag\n\nInstruction: " + INSTR_FULL);
  const all = JSON.stringify(body);
  for (const forbidden of ["Existing secret task", "private description", "In progress", setting("ANTHROPIC_API_KEY")]) {
    expect(all).not.toContain(forbidden);
  }
});

test("E2E-04: weekdays and relative days are resolved from today's Singapore day", async ({ request }) => {
  const rows: { due: unknown; clock: string | null; expected: string }[] = [
    { due: { weekday: "friday" }, clock: null, expected: "2026-12-18" },
    { due: { weekday: "monday" }, clock: null, expected: "2026-12-14" },
    { due: { weekday: "saturday" }, clock: null, expected: "2026-12-12" },
    { due: { relative: "tomorrow" }, clock: null, expected: "2026-12-12" },
    { due: { relative: "today" }, clock: null, expected: "2026-12-11" },
    { due: { weekday: "saturday" }, clock: "2026-12-11T17:30:00.000Z", expected: "2026-12-19" },
    { due: { relative: "today" }, clock: "2026-12-11T17:30:00.000Z", expected: "2026-12-12" },
    { due: { weekday: "friday" }, clock: "2026-12-11T17:30:00.000Z", expected: "2026-12-18" },
  ];
  for (const row of rows) {
    setClock(row.clock ?? DEFAULT_CLOCK);
    setReply({ ...REPLY, title: "Book the venue", due: row.due });
    const r = await ownerPost(request, { instruction: "add a task to book the venue" });
    expect(r.status, JSON.stringify(row)).toBe(200);
    const p = proposalOf(r);
    expect(p.dueDate, JSON.stringify(row)).toBe(row.expected);
    expect(p.priority).toBeNull();
    expect(p.points).toBeNull();
    expect(p.tags).toEqual([]);
  }
});

test("E2E-05: anything that is not one task is a plain message and changes nothing", async ({ request }) => {
  const owner = await cookieOf(OWNER);
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  const before = await boardState(request);
  const cannot = {
    kind: "message",
    reason: "cannot",
    text: "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, and add, change or delete a subscription.",
  };
  const unclear = {
    kind: "message",
    reason: "unclear",
    text: "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.",
  };
  for (const instruction of [
    "publish the site",
    "replace the profile photo",
    "delete my last Ask chat",
    "reset the usage counts",
    "turn off the task reminders",
    "change the sign-in settings",
  ]) {
    setReply({ kind: "cannot" });
    const r = await ownerPost(request, { instruction });
    expect(r.status, instruction).toBe(200);
    expect(r.json).toEqual(cannot);
  }
  for (const text of ['{"kind":"publish"}', "Sure, done!", "[]", '{"kind":"task"}', '{"kind":"task","title":5}']) {
    setReply(text);
    const r = await ownerPost(request, { instruction: "publish the site" });
    expect(r.status, text).toBe(200);
    expect(r.json).toEqual(unclear);
    expect(r.json).not.toHaveProperty("proposal");
  }
  expect((await send(request, owner, "GET", "/api/admin/publish/status/")).json).toEqual(status.json);
  expect(await boardState(request)).toEqual(before);
});

test("E2E-06: an unreachable or not-set-up service is a 503 and changes nothing", async ({ request }) => {
  setReply(FULL);
  const down = path.join(ANSWER_DIR, "down");
  const unset = path.join(ANSWER_DIR, "unset");
  fs.writeFileSync(down, "1");
  const a = await ownerPost(request, { instruction: SIMPLE });
  fs.rmSync(down, { force: true });
  fs.writeFileSync(unset, "1");
  const b = await ownerPost(request, { instruction: SIMPLE });
  fs.rmSync(unset, { force: true });
  for (const r of [a, b]) {
    expect(r.status).toBe(503);
    expect(r.json).toEqual({ error: "unavailable" });
  }
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
});

test("E2E-07: a proposal that breaks a task rule is a rule message", async ({ request }) => {
  const rep = (over: Record<string, unknown>): Record<string, unknown> => ({ ...REPLY, ...over });
  const rows: { over: Record<string, unknown>; text: string }[] = [
    { over: { points: 5000 }, text: "Points must be a whole number from 0 to 999" },
    { over: { points: 2.5 }, text: "Points must be a whole number from 0 to 999" },
    { over: { due: { date: "2026-02-30" } }, text: "Choose a real date for the due date." },
    { over: { title: "" }, text: "A task needs a title." },
    { over: { title: "a".repeat(201) }, text: "A task title can have at most 200 characters." },
    { over: { priority: "critical" }, text: "Priority must be low, medium, high or urgent." },
    { over: { tags: ["b".repeat(31)] }, text: "A tag name can be at most 30 characters" },
    { over: { checklist: ["c".repeat(201)] }, text: "An item can be at most 200 characters long." },
    { over: { checklist: Array.from({ length: 101 }, () => "item") }, text: "A task can hold at most 100 checklist items." },
  ];
  const before = await boardState(request);
  for (const row of rows) {
    setReply(rep(row.over));
    const r = await ownerPost(request, { instruction: SIMPLE });
    expect(r.status, row.text).toBe(200);
    expect(r.json, row.text).toEqual({ kind: "message", reason: "rule", text: row.text });
    expect(r.json).not.toHaveProperty("proposal");
  }
  expect(await boardState(request)).toEqual(before);
  setReply(rep({ title: "a".repeat(200), points: 999, checklist: Array.from({ length: 100 }, () => "item") }));
  const ok = await ownerPost(request, { instruction: SIMPLE });
  expect(ok.status).toBe(200);
  expect((ok.json as { kind: string }).kind).toBe("proposal");
});

test("E2E-08: an emoji the instruction does not contain is refused", async ({ request }) => {
  setReply({ ...REPLY, title: "Finish the SIT checks ✅" });
  const a = await ownerPost(request, { instruction: SIMPLE });
  expect(a.status).toBe(200);
  expect(a.json).toEqual({
    kind: "message",
    reason: "unclear",
    text: "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.",
  });
  const b = await ownerPost(request, { instruction: SIMPLE + " ✅" });
  expect(b.status).toBe(200);
  expect((b.json as { kind: string }).kind).toBe("proposal");
  expect(proposalOf(b).title).toBe("Finish the SIT checks ✅");
  setReply({ ...REPLY, description: "Check the logs 🚀" });
  const c = await ownerPost(request, { instruction: SIMPLE });
  expect(c.status).toBe(200);
  expect((c.json as { reason: string }).reason).toBe("unclear");
});

test("E2E-09: several tasks asked for gives the first and more true", async ({ request }) => {
  setReply({ ...REPLY, more: true });
  const r = await ownerPost(request, { instruction: "add a task to finish the SIT checks and another to book the venue" });
  expect(r.status).toBe(200);
  const json = r.json as { kind: string; more: boolean };
  expect(json.kind).toBe("proposal");
  expect(json.more).toBe(true);
  expect(proposalOf(r).title).toBe("Finish the SIT checks");
});

test("E2E-10: a bad request body is 400 invalid before anything is sent", async ({ request }) => {
  setReply(REPLY);
  const bodies: { data?: unknown; raw?: string }[] = [
    { data: { instruction: "" } },
    { data: { instruction: "   " } },
    { data: {} },
    { data: { instruction: 5 } },
    { data: { instruction: "a", extra: 1 } },
    { data: { instruction: "x".repeat(2001) } },
    { raw: "nope" },
  ];
  for (const b of bodies) {
    const r = await ownerPost(request, b.data, b.raw);
    expect(r.status, JSON.stringify(b)).toBe(400);
    expect(r.json).toEqual({ error: "invalid" });
  }
  expect(fs.existsSync(RECEIVED())).toBe(false);
  const long = await ownerPost(request, { instruction: "x".repeat(2000) });
  expect(long.status).toBe(200);
  const padded = await ownerPost(request, { instruction: "  add a task  " });
  expect(padded.status).toBe(200);
  const last = received().at(-1)!.body.messages as { content: unknown }[];
  const content = last[0].content;
  const text = typeof content === "string" ? content : (content as { text: string }[]).map((p) => p.text).join("");
  expect(text.endsWith("Instruction: add a task")).toBe(true);
});

test("E2E-11: a tag matching a board tag reuses its name and a new one is marked new", async ({ request }) => {
  await addTag(request, "infra");
  const tagsOf = async (tags: string[]): Promise<unknown> => {
    setReply({ ...REPLY, tags });
    const r = await ownerPost(request, { instruction: SIMPLE });
    expect(r.status).toBe(200);
    return proposalOf(r).tags;
  };
  expect(await tagsOf(["Release"])).toEqual([{ name: "Release", isNew: true }]);
  expect(await tagsOf(["INFRA"])).toEqual([{ name: "infra", isNew: false }]);
  expect(await tagsOf(["infra", "Infra", "  INFRA "])).toEqual([{ name: "infra", isNew: false }]);
  const list = (await ownerGet(request, TAGS)).json as { tags: { name: string }[] };
  expect(list.tags.map((t) => t.name)).toEqual(["infra"]);
});

test("E2E-12: a description and checklist are carried into the proposal and not saved", async ({ request }) => {
  setReply({
    ...REPLY,
    title: "Move the blog",
    description: "Check feeds after the move",
    checklist: ["Export posts", "Update links"],
  });
  const r = await ownerPost(request, {
    instruction: "add a task to move the blog, description: check feeds after the move, checklist: export posts, update links",
  });
  expect(r.status).toBe(200);
  const p = proposalOf(r);
  expect(p.description).toBe("Check feeds after the move");
  expect(p.checklist).toEqual(["Export posts", "Update links"]);
  expect((await ownerGet(request, CHECKLIST)).json).toEqual({ items: [] });
});

test("E2E-13: the route is POST only, owner-first and writes nothing; the model name is in one place", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const route = read("src/app/api/admin/assistant/route.ts");
  expect(route).toContain("export async function POST");
  for (const m of ["GET", "PUT", "PATCH", "DELETE"]) expect(route).not.toContain("export async function " + m);
  expect(route).toContain('export const dynamic = "force-dynamic"');
  const refusalAt = route.indexOf("refusal()");
  expect(refusalAt).toBeGreaterThanOrEqual(0);
  expect(refusalAt).toBeLessThan(route.indexOf("readBody("));
  const store = read("src/lib/server/assistantStore.ts");
  for (const text of [route, store]) {
    for (const bad of [".add(", ".change(", ".remove(", "setForTask", "revalidate", "publish", "fetch(", "console."]) {
      expect(text).not.toContain(bad);
    }
  }
  const answer = read("src/lib/server/answer.ts");
  expect(answer).toContain('export const ANSWER_MODEL = "claude-haiku-5-5"');
  expect(answer.split("claude-sonnet-5-5")).toHaveLength(2);
  expect(answer).toContain('export const ASSISTANT_MODEL = "claude-sonnet-5-5"');
});

// ---- Phase B: the chat in the Overview ----

const EMOJI = /\p{Extended_Pictographic}/u;
const MORE = "Only the first task is proposed. Ask for the others after you approve it.";
const CANNOT = "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, and add, change or delete a subscription.";
const UNAVAILABLE = "The assistant is not available right now. Nothing was changed.";
const UNCLEAR = "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.";
const ADDED = "Task added to the Tasks board.";
const NOT_SAVED = "The task was not saved. Try again.";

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
const groupOf = (page: Page): Locator => page.getByRole("group", { name: "Proposed task" });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] => requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path);
type TaskRow = {
  id: string;
  title: string;
  columnId: string;
  priority: string;
  points: number | null;
  dueDate: string | null;
  description: string;
  finishedOn: string | null;
};
async function tasksOf(request: APIRequestContext): Promise<TaskRow[]> {
  return ((await ownerGet(request, TASKS)).json as { tasks: TaskRow[] }).tasks;
}
async function columnsOf(request: APIRequestContext): Promise<{ id: string; name: string }[]> {
  return ((await ownerGet(request, COLUMNS)).json as { columns: { id: string; name: string }[] }).columns;
}
async function addOther(request: APIRequestContext): Promise<void> {
  const cols = await columnsOf(request);
  const r = await send(request, await cookieOf(OWNER), "POST", TASKS, {
    columnId: cols[1].id,
    title: "Other task",
    description: "",
    priority: "low",
    dueDate: null,
  });
  expect(r.status).toBe(200);
}
type TagsJson = { tags: { id: string; name: string; colour: number }[]; links: { taskId: string; tagId: string }[] };
const tagsGet = async (request: APIRequestContext): Promise<TagsJson> => (await ownerGet(request, TAGS)).json as TagsJson;

test("E2E-14: nothing is saved until Approve, then one task is saved through the existing routes", async ({ browser, request }) => {
  await addTag(request, "infra");
  await addOther(request);
  setReply(FULL);
  const { page, requests, close } = await ownerPage(browser);
  const before = requests.length;
  await sendInstruction(page, INSTR_FULL);
  const group = groupOf(page);
  await expect(group).toBeVisible();
  for (const t of ["Finish the SIT checks", "Due date", "18 Dec 2026", "Priority", "High", "Points", "3", "Tags", "infra"]) {
    await expect(group).toContainText(t);
  }
  await expect(logOf(page)).toContainText(INSTR_FULL);
  expect((await tasksOf(request)).map((t) => t.title)).toEqual(["Other task"]);
  expect(writes(requests.slice(before))).toEqual(["POST " + ROUTE]);
  const afterSend = requests.length;
  await group.getByRole("button", { name: "Approve" }).click();
  await expect(logOf(page)).toContainText(ADDED);
  await expect(group).toContainText("Added");
  const tasks = await tasksOf(request);
  const cols = await columnsOf(request);
  const made = tasks.find((t) => t.title === "Finish the SIT checks");
  expect(made).toBeTruthy();
  expect(made!.columnId).toBe(cols.find((c) => c.name === "To do")!.id);
  expect(made!.priority).toBe("high");
  expect(made!.points).toBe(3);
  expect(made!.dueDate).toBe("2026-12-18");
  expect(made!.description).toBe("");
  expect(made!.finishedOn).toBeNull();
  const other = tasks.find((t) => t.title === "Other task")!;
  expect(other.priority).toBe("low");
  expect(other.columnId).toBe(cols[1].id);
  const tags = await tagsGet(request);
  const infra = tags.tags.find((t) => t.name === "infra")!;
  expect(tags.links).toContainEqual({ taskId: made!.id, tagId: infra.id });
  const after = writes(requests.slice(afterSend));
  expect(after).toEqual(["POST " + TASKS, "PATCH " + TAGS]);
  expect(after.some((x) => x.includes("/api/admin/publish/"))).toBe(false);
  await close();
});

test("E2E-15: only the fields the instruction implied are shown, with a weekday resolved", async ({ browser }) => {
  setReply({ ...REPLY, title: "Book the venue", due: { weekday: "friday" } });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "add a task to book the venue by Friday");
  const group = groupOf(page);
  await expect(group).toContainText("Book the venue");
  await expect(group).toContainText("18 Dec 2026");
  const text = await group.innerText();
  for (const t of ["Priority", "Points", "Tags", "Description", "Checklist"]) expect(text).not.toContain(t);
  expect(await logOf(page).innerText()).not.toMatch(EMOJI);
  await close();
});

test("E2E-16: Reject saves nothing and settles the card", async ({ browser, request }) => {
  await addTag(request, "infra");
  await addOther(request);
  setReply(FULL);
  const { page, close } = await ownerPage(browser);
  const before = await tasksOf(request);
  await sendInstruction(page, INSTR_FULL);
  const group = groupOf(page);
  await expect(group).toBeVisible();
  await group.getByRole("button", { name: "Reject" }).click();
  await expect(group).toContainText("Rejected");
  await expect(group.getByRole("button", { name: "Approve" })).toBeDisabled();
  await expect(group.getByRole("button", { name: "Reject" })).toBeDisabled();
  expect(await tasksOf(request)).toEqual(before);
  expect(before.map((t) => t.title)).toEqual(["Other task"]);
  expect((await tagsGet(request)).links).toEqual([]);
  await close();
});

test("E2E-17: a request that is not a task is a plain message and nothing is published", async ({ browser, request }) => {
  setReply({ kind: "cannot" });
  const status = await ownerGet(request, "/api/admin/publish/status/");
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, "publish the site");
  await expect(logOf(page)).toContainText("publish the site");
  await expect(logOf(page)).toContainText(CANNOT);
  await expect(groupOf(page)).toHaveCount(0);
  expect(writes(requests).filter((w) => w.includes("/api/admin/publish/"))).toEqual([]);
  expect((await ownerGet(request, "/api/admin/publish/status/")).json).toEqual(status.json);
  await close();
});

test("E2E-18: instructions about other areas are a plain message and write nothing there", async ({ browser }) => {
  for (const instruction of [
    "replace the profile photo",
    "delete my last Ask chat",
    "reset the usage counts",
    "turn off the task reminders",
    "change the sign-in settings",
  ]) {
    setReply({ kind: "cannot" });
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, instruction);
    await expect(logOf(page)).toContainText(CANNOT);
    await expect(groupOf(page)).toHaveCount(0);
    expect(writes(requests), instruction).toEqual(["POST " + ROUTE]);
    await close();
  }
});

test("E2E-19: an unreachable or not-set-up service shows the unavailable message", async ({ browser, request }) => {
  const { page, close } = await ownerPage(browser);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  await sendInstruction(page, SIMPLE);
  await expect(logOf(page)).toContainText(SIMPLE);
  await expect(logOf(page)).toContainText(UNAVAILABLE);
  await expect(groupOf(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Instruction" })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "1");
  await sendInstruction(page, SIMPLE);
  await expect(logOf(page)).toContainText(SIMPLE);
  await expect(logOf(page)).toContainText(UNAVAILABLE);
  await expect(groupOf(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Instruction" })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  await close();
});

test("E2E-20: a proposal that breaks a task rule shows the rule message", async ({ browser, request }) => {
  setReply({ ...REPLY, points: 5000 });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "add a task to finish the SIT checks, 5000 points");
  await expect(logOf(page)).toContainText("Points must be a whole number from 0 to 999");
  await expect(groupOf(page)).toHaveCount(0);
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  await close();
});

test("E2E-21: a failed save leaves the card to try again", async ({ browser, request }) => {
  await addTag(request, "infra");
  setReply(FULL);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR_FULL);
  const group = groupOf(page);
  await expect(group).toBeVisible();
  const failing = async (route: Route): Promise<void> => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else {
      await route.continue();
    }
  };
  await page.route("**/api/admin/tasks/", failing);
  await group.getByRole("button", { name: "Approve" }).click();
  await expect(logOf(page)).toContainText(NOT_SAVED);
  await expect(group).toBeVisible();
  await expect(group.getByRole("button", { name: "Approve" })).toBeEnabled();
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  await page.unroute("**/api/admin/tasks/", failing);
  await group.getByRole("button", { name: "Approve" }).click();
  await expect(logOf(page)).toContainText(ADDED);
  expect((await tasksOf(request)).map((t) => t.title)).toEqual(["Finish the SIT checks"]);
  await close();
});

test("E2E-22: the description and checklist are shown and saved", async ({ browser, request }) => {
  setReply({ ...REPLY, title: "Move the blog", description: "Check feeds after the move", checklist: ["Export posts", "Update links"] });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(
    page,
    "add a task to move the blog, description: check feeds after the move, checklist: export posts, update links",
  );
  const group = groupOf(page);
  for (const t of ["Description", "Check feeds after the move", "Checklist"]) await expect(group).toContainText(t);
  for (const name of ["Export posts", "Update links"]) {
    const box = group.getByRole("checkbox", { name });
    await expect(box).toBeDisabled();
    await expect(box).not.toBeChecked();
  }
  await group.getByRole("button", { name: "Approve" }).click();
  await expect(logOf(page)).toContainText(ADDED);
  const made = (await tasksOf(request)).find((t) => t.title === "Move the blog")!;
  expect(made.description).toBe("Check feeds after the move");
  const all = ((await ownerGet(request, CHECKLIST)).json as { items: { taskId: string; text: string; done: boolean }[] }).items;
  const items = all.filter((i) => i.taskId === made.id);
  expect(items.map((i) => i.text)).toEqual(["Export posts", "Update links"]);
  expect(items.every((i) => i.done === false)).toBe(true);
  await close();
});

test("E2E-23: a new tag is created on Approve and an existing one is reused ignoring capitals", async ({ browser, request }) => {
  await addTag(request, "infra");
  const { page, close } = await ownerPage(browser);
  setReply({ ...REPLY, tags: ["Release"] });
  await sendInstruction(page, "add a task to finish the SIT checks, tag Release");
  const group = groupOf(page);
  await expect(group).toContainText("Release (new)");
  expect((await tagsGet(request)).tags.map((t) => t.name)).not.toContain("Release");
  await group.getByRole("button", { name: "Approve" }).click();
  await expect(group).toContainText("Added");
  let t = await tagsGet(request);
  const release = t.tags.find((x) => x.name === "Release")!;
  expect(release.colour).toBe(1);
  expect(t.tags.map((x) => x.name).sort()).toEqual(["Release", "infra"]);
  const first = (await tasksOf(request))[0];
  expect(t.links).toContainEqual({ taskId: first.id, tagId: release.id });
  setReply({ ...REPLY, tags: ["INFRA"] });
  await sendInstruction(page, "add a task to finish the SIT checks, tag INFRA");
  const second = groupOf(page).last();
  await expect(second).toContainText("infra");
  await expect(second).not.toContainText("(new)");
  await second.getByRole("button", { name: "Approve" }).click();
  await expect(second).toContainText("Added");
  t = await tagsGet(request);
  expect(t.tags.map((x) => x.name).sort()).toEqual(["Release", "infra"]);
  const infra = t.tags.find((x) => x.name === "infra")!;
  const secondTask = (await tasksOf(request)).find((x) => x.id !== first.id)!;
  expect(t.links).toContainEqual({ taskId: secondTask.id, tagId: infra.id });
  await close();
});

test("E2E-24: a double press on Approve saves one task", async ({ browser, request }) => {
  await addTag(request, "infra");
  setReply(FULL);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR_FULL);
  const group = groupOf(page);
  await expect(group).toBeVisible();
  await page.route("**/api/admin/tasks/", async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await group.getByRole("button", { name: "Approve" }).dblclick();
  await expect(group).toContainText("Added");
  expect((await tasksOf(request)).map((x) => x.title)).toEqual(["Finish the SIT checks"]);
  expect(requests.filter((r) => r.method === "POST" && r.path === TASKS)).toHaveLength(1);
  expect((await logOf(page).innerText()).split(ADDED).length - 1).toBe(1);
  await close();
});

test("E2E-25: a failed tag link removes the new task again", async ({ browser, request }) => {
  await addTag(request, "infra");
  setReply(FULL);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR_FULL);
  const group = groupOf(page);
  await expect(group).toBeVisible();
  await page.route("**/api/admin/tasks/tags/**", async (route) => {
    if (route.request().method() === "PATCH") {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else {
      await route.continue();
    }
  });
  await group.getByRole("button", { name: "Approve" }).click();
  await expect(logOf(page)).toContainText(NOT_SAVED);
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  await expect(group).toBeVisible();
  await expect(group.getByRole("button", { name: "Approve" })).toBeEnabled();
  await close();
});

test("E2E-26: Send is disabled for an empty or blank instruction and the box has a limit", async ({ browser }) => {
  const { page, close } = await ownerPage(browser);
  const box = page.getByRole("textbox", { name: "Instruction" });
  const button = page.getByRole("button", { name: "Send", exact: true });
  await expect(button).toBeDisabled();
  await box.fill("   ");
  await expect(button).toBeDisabled();
  await box.fill("");
  await box.fill("a");
  await expect(button).toBeEnabled();
  await expect(box).toHaveAttribute("maxlength", "2000");
  await close();
});

test("E2E-27: an unparsable or emoji reply is the unclear message", async ({ browser, request }) => {
  const { page, close } = await ownerPage(browser);
  setReply("Sure, done!");
  await sendInstruction(page, SIMPLE);
  await expect(logOf(page)).toContainText(UNCLEAR);
  setReply({ ...REPLY, title: "Finish the SIT checks ✅" });
  await sendInstruction(page, SIMPLE);
  await expect(logOf(page).getByText(UNCLEAR)).toHaveCount(2);
  await expect(groupOf(page)).toHaveCount(0);
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  await close();
});

test("E2E-28: several tasks asked for shows one card and the more message", async ({ browser }) => {
  setReply({ ...REPLY, more: true });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "add a task to finish the SIT checks and another to book the venue");
  await expect(groupOf(page)).toHaveCount(1);
  await expect(logOf(page)).toContainText(MORE);
  await close();
});

test("E2E-29: the chat is kept nowhere and is gone after a reload", async ({ browser, request }) => {
  await addTag(request, "infra");
  setReply(FULL);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR_FULL);
  await expect(groupOf(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(page.getByText(INSTR_FULL)).toHaveCount(0);
  await expect(groupOf(page)).toHaveCount(0);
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
  expect(received()).toHaveLength(1);
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  await close();
});

test("E2E-31: a long word never widens the page at 375 px", async ({ browser }) => {
  setReply({ ...REPLY, title: "Finish the SIT checks " + "a".repeat(40), description: "d".repeat(150) });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, SIMPLE);
  const group = groupOf(page);
  await expect(group).toBeVisible();
  await group.scrollIntoViewIfNeeded();
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.inner);
  for (const name of ["Approve", "Reject"]) {
    const box = (await group.getByRole("button", { name }).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  }
  await close();
});

test("E2E-32: no response or page text carries the stand-in path or the key", async ({ browser, request }) => {
  await addTag(request, "infra");
  setReply(FULL);
  const { page, close } = await ownerPage(browser);
  const bodies: string[] = [];
  page.on("response", async (res) => {
    try {
      bodies.push(await res.text());
    } catch {
      // a response without a readable body
    }
  });
  await sendInstruction(page, INSTR_FULL);
  await expect(groupOf(page)).toBeVisible();
  await groupOf(page).getByRole("button", { name: "Approve" }).click();
  await expect(logOf(page)).toContainText(ADDED);
  const html = await page.content();
  const inner = await page.evaluate(() => document.body.innerText);
  for (const secret of [ANSWER_DIR, setting("ANTHROPIC_API_KEY")]) {
    expect(secret).not.toBe("");
    for (const body of bodies) expect(body).not.toContain(secret);
    expect(inner).not.toContain(secret);
    expect(html).not.toContain(secret);
  }
  await close();
});

test("E2E-33: the Assistant region sits between My tasks and the section overview", async ({ browser }) => {
  const { page, close } = await ownerPage(browser);
  const region = page.getByRole("region", { name: "Assistant" });
  await expect(region).toBeVisible();
  const mine = await page.getByRole("group", { name: "My tasks", exact: true }).elementHandle();
  const list = await page.locator('ul[aria-label="Section overview"]').elementHandle();
  expect(mine).not.toBeNull();
  expect(list).not.toBeNull();
  const order = await region.evaluate(
    (el, [a, b]) => ({
      mineFirst: !!((a as Element).compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
      listAfter: !!(el.compareDocumentPosition(b as Element) & Node.DOCUMENT_POSITION_FOLLOWING),
    }),
    [mine, list],
  );
  expect(order).toEqual({ mineFirst: true, listAfter: true });
  await close();
});

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

test("E2E-30: [guard] no built browser file carries the model name, the key setting or the service address", async () => {
  const root = path.join(process.cwd(), ".next", "static");
  expect(fs.existsSync(root), ".next/static exists").toBe(true);
  const files = filesUnder(root);
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const text = fs.readFileSync(file, "latin1");
    for (const needle of ["claude-sonnet", "ANTHROPIC_API_KEY", "api.anthropic.com", "x-api-key"]) {
      expect(text.includes(needle), file + " contains " + needle).toBe(false);
    }
  }
});

test("E2E-34: [guard] no public page, feed or script carries the assistant", async ({ request }) => {
  const secret = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
  expect(secret).not.toBe("");
  const needles = ["/api/admin/assistant", "Proposed task", "claude-sonnet", secret];
  const check = (what: string, text: string): void => {
    for (const needle of needles) expect(text.includes(needle), what + " contains " + needle).toBe(false);
  };
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const res = await request.get(url);
    expect(res.status(), url).toBe(200);
    const body = await res.text();
    check(url, body);
    if (url === "/" || url === "/blog/") {
      const srcs = [...body.matchAll(/<script[^>]*\ssrc="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]);
      for (const src of srcs) {
        const script = await request.get(src);
        expect(script.status(), src).toBe(200);
        check(src, await script.text());
      }
    }
  }
});

test("E2E-35: the standing documents are amended", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  expect(claude).toContain("/api/admin/assistant/");
  expect(claude).toContain("claude-sonnet-5-5");
  expect(claude).toContain("The Overview assistant");
  expect(claude).toContain("claude-haiku-5-5");
  const lines = read("docs/features/OVERVIEW.md").split("\n");
  const item14 = lines.find((line) => line.startsWith("14."));
  const item19 = lines.find((line) => line.startsWith("19."));
  expect(item14, "item 14").toBeDefined();
  expect(item19, "item 19").toBeDefined();
  expect(item14).toContain("claude-sonnet-5-5");
  expect(item14).toContain("the Overview assistant");
  expect(item19).toContain("the Overview assistant");
  expect(read("Reference.md")).toContain("AssistantChat");
});

test("E2E-36: [guard] the assistant files are imported only where they should be", async () => {
  const tracked = execFileSync("git", ["ls-files", "src"], { cwd: process.cwd(), encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "");
  const allText = tracked.map((file) => ({ file, text: fs.readFileSync(path.join(process.cwd(), file), "utf8") }));
  const sources = allText.filter((s) => /\.tsx?$/.test(s.file));
  const where = (pred: (text: string) => boolean): string[] => sources.filter((s) => pred(s.text)).map((s) => s.file).sort();
  const has = (needle: string) => (text: string): boolean => text.includes(needle);

  expect(where((t) => /["'][^"'\n]*\/AssistantChat["']/.test(t))).toEqual(["src/app/components/admin/Overview.tsx"]);
  expect(where((t) => has("@/lib/admin/assistantClient")(t) || has("@/lib/admin/assistantApprove")(t))).toEqual([
    "src/app/components/admin/AssistantChat.tsx",
  ]);
  expect(where(has("@/lib/server/assistantStore"))).toEqual(["src/app/api/admin/assistant/route.ts"]);
  expect(where(has('@/lib/admin/assistant"'))).toEqual(
    [
      "src/lib/admin/assistantClient.ts",
      "src/lib/admin/assistantApprove.ts",
      "src/lib/server/assistantStore.ts",
      "src/app/components/admin/AssistantChat.tsx",
      "src/lib/admin/assistantEdit.ts",
    ].sort(),
  );
  expect(allText.filter((s) => s.text.includes("ANTHROPIC_API_KEY")).map((s) => s.file)).toEqual(["src/lib/server/answer.ts"]);
  expect(allText.filter((s) => s.text.includes("claude-sonnet-5-5")).map((s) => s.file)).toEqual(["src/lib/server/answer.ts"]);
});
