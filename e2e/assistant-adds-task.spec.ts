import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The rows share one stand-in database file and one stand-in answer directory, so every test starts with reset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const PANEL = "/bright-warm-greenhouse/";
void PANEL;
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
    text: "The assistant cannot do that yet. It can add a task to the Tasks board.",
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
