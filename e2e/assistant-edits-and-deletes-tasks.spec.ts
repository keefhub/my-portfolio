import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page, type Route } from "@playwright/test";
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
function readDbFile(): Record<string, unknown> {
  if (!fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function setClock(iso: string): void {
  const content = readDbFile();
  content.taskTimeNow = iso;
  content.taskFinishNow = iso;
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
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

const TASKS = "/api/admin/tasks/";
const TAGS = "/api/admin/tasks/tags/";
const CHECKLIST = "/api/admin/tasks/checklist/";
const COLUMNS = "/api/admin/tasks/columns/";
const SPRINTS = "/api/admin/tasks/sprints/";
const LINKS = "/api/admin/tasks/links/";
const NOTES_API = "/api/admin/study-notes/";

const ownerPost = async (request: APIRequestContext, instruction: string): Promise<Reply> =>
  send(request, await cookieOf(OWNER), "POST", ROUTE, { instruction });
const ownerGet = async (request: APIRequestContext, url: string): Promise<Reply> => send(request, await cookieOf(OWNER), "GET", url);
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);

type Column = { id: string; name: string };
async function columnsOf(request: APIRequestContext): Promise<Column[]> {
  const r = await ownerGet(request, COLUMNS);
  expect(r.status).toBe(200);
  return (r.json as { columns: Column[] }).columns;
}
type TaskSeed = { title: string; description?: string; priority?: string; dueDate?: string | null; points?: number; sprintId?: string };
async function addTask(request: APIRequestContext, seed: TaskSeed): Promise<string> {
  const columnId = (await columnsOf(request))[0].id;
  const body: Record<string, unknown> = {
    columnId,
    title: seed.title,
    description: seed.description ?? "",
    priority: seed.priority ?? "medium",
    dueDate: seed.dueDate ?? null,
  };
  if (seed.points !== undefined) body.points = seed.points;
  if (seed.sprintId !== undefined) body.sprintId = seed.sprintId;
  const r = await ownerSend(request, "POST", TASKS, body);
  expect(r.status).toBe(200);
  return (r.json as { task: { id: string } }).task.id;
}
async function addTag(request: APIRequestContext, name: string): Promise<string> {
  const r = await ownerSend(request, "POST", TAGS, { name, colour: 1 });
  expect(r.status).toBe(200);
  return (r.json as { tag: { id: string } }).tag.id;
}
async function addSprint(request: APIRequestContext, name: string): Promise<string> {
  const r = await ownerSend(request, "POST", SPRINTS, { name, startDate: "2026-12-07", endDate: "2026-12-20" });
  expect(r.status).toBe(200);
  return (r.json as { sprint: { id: string } }).sprint.id;
}
async function addNote(request: APIRequestContext, title: string): Promise<string> {
  const r = await ownerSend(request, "POST", NOTES_API, { note: { title, course: "COMP101", text: "Body of " + title } });
  expect(r.status).toBe(200);
  return (r.json as { id: string }).id;
}
async function addItem(request: APIRequestContext, taskId: string, text: string): Promise<void> {
  const r = await ownerSend(request, "POST", CHECKLIST, { taskId, text });
  expect(r.status).toBe(200);
}

const SIT = "Finish the SIT checks";
const INSTR1 = "move Finish the SIT checks to 2026-12-18 and add the tag release";
const EDIT1 = { kind: "edit", name: SIT, set: { due: { date: "2026-12-18" } }, addTags: ["release"] };

async function boardB1(request: APIRequestContext): Promise<{ taskId: string; todoId: string }> {
  const columns = await columnsOf(request);
  const tagId = await addTag(request, "infra");
  const taskId = await addTask(request, { title: SIT, description: "", priority: "medium", dueDate: "2026-12-14" });
  const r = await ownerSend(request, "PATCH", TAGS + "?taskId=" + taskId, { tagIds: [tagId] });
  expect(r.status).toBe(200);
  return { taskId, todoId: columns[0].id };
}
async function snapshot(request: APIRequestContext): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const url of [TASKS, TAGS, CHECKLIST, SPRINTS, LINKS]) {
    const r = await ownerGet(request, url);
    expect(r.status).toBe(200);
    out.push(r.json);
  }
  return out;
}
async function tasksOf(request: APIRequestContext): Promise<{ id: string; title: string }[]> {
  return ((await ownerGet(request, TASKS)).json as { tasks: { id: string; title: string }[] }).tasks;
}

type Json = ReturnType<typeof JSON.parse>;
const MSG_UNCLEAR = "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.";

test.beforeEach(() => {
  reset();
});

test("E2E-01: [guard] the route refuses a signed-out or non-owner edit instruction before anything is sent", async ({ request }) => {
  await boardB1(request);
  setReply(EDIT1);
  const a = await send(request, null, "POST", ROUTE, { instruction: INSTR1 });
  expect(a.status).toBe(401);
  expect(a.json).toEqual({ error: "not-signed-in" });
  const b = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: INSTR1 });
  expect(b.status).toBe(403);
  expect(b.json).toEqual({ error: "not-allowed" });
  expect(fs.existsSync(RECEIVED())).toBe(false);
});

test("E2E-02: an edit instruction gives a checked edit proposal with before and after and writes nothing", async ({ request }) => {
  const { taskId, todoId } = await boardB1(request);
  setReply(EDIT1);
  const r = await ownerPost(request, INSTR1);
  expect(r.status).toBe(200);
  expect(r.headers["cache-control"] ?? "").toContain("no-store");
  const json = r.json as Json;
  expect(json.kind).toBe("edit");
  const before = {
    title: SIT,
    description: "",
    priority: "medium",
    dueDate: "2026-12-14",
    points: null,
    columnId: todoId,
    finishedOn: null,
    tags: ["infra"],
    checklist: [],
    sprint: null,
    repeats: "none",
    links: [],
  };
  expect(json.edit.taskId).toBe(taskId);
  expect(json.edit.before).toEqual(before);
  expect(json.edit.after).toEqual({ ...before, dueDate: "2026-12-18", tags: ["infra", "release"] });
  expect(json.edit.newTags).toEqual(["release"]);
  expect(json.edit.addLinks).toEqual([]);
  const tasks = (await ownerGet(request, TASKS)).json as { tasks: { dueDate: string }[] };
  expect(tasks.tasks[0].dueDate).toBe("2026-12-14");
  const tags = (await ownerGet(request, TAGS)).json as { tags: { name: string }[]; links: unknown[] };
  expect(tags.tags.map((t) => t.name)).toEqual(["infra"]);
  expect(tags.links).toHaveLength(1);
});

test("E2E-03: [guard] only the instruction, the tag names and today are sent to the model for an edit", async ({ request }) => {
  await boardB1(request);
  await addTag(request, "other-tag");
  const sprintId = await addSprint(request, "Sprint 3");
  await addTask(request, { title: "Existing secret task", description: "private description", sprintId });
  setReply(EDIT1);
  const r = await ownerPost(request, INSTR1);
  expect(r.status).toBe(200);
  const lines = received();
  expect(lines).toHaveLength(1);
  const body = lines[0].body as Json;
  expect(body.model).toBe("claude-sonnet-5-5");
  expect(body.stream).toBeUndefined();
  expect(body.messages[0].content).toBe("Today (Singapore): Friday 2026-12-11\nBoard tags: infra, other-tag\n\nInstruction: " + INSTR1);
  const text = JSON.stringify(body);
  for (const secret of ["Existing secret task", "private description", "Sprint 3", "To do", "In progress", setting("ANTHROPIC_API_KEY")]) {
    expect(text).not.toContain(secret);
  }
});

test("E2E-04: a name matching two tasks or none gives a plain message and changes nothing", async ({ request }) => {
  await addTask(request, { title: "Write SIT report" });
  await addTask(request, { title: "Review SIT report" });
  const before = await tasksOf(request);
  setReply({ kind: "edit", name: "SIT report", set: { priority: "high" } });
  const a = await ownerPost(request, "set the SIT report to high priority");
  expect(a.status).toBe(200);
  expect(a.json).toEqual({
    kind: "message",
    reason: "ambiguous",
    text: 'Which task do you mean: "Write SIT report" or "Review SIT report"? Nothing was changed.',
  });
  expect(await tasksOf(request)).toEqual(before);
  reset();
  await columnsOf(request);
  setReply({ kind: "edit", name: "invoices", set: { points: 5 } });
  const b = await ownerPost(request, "change the invoices task to 5 points");
  expect(b.status).toBe(200);
  expect(b.json).toEqual({ kind: "message", reason: "not-found", text: 'No task matching "invoices" was found. Nothing was changed.' });
  expect(await tasksOf(request)).toEqual([]);
});

test("E2E-05: the task is found by its title in code and never picked among several", async ({ request }) => {
  const releaseId = await addTask(request, { title: "Plan the release", priority: "medium" });
  const partyId = await addTask(request, { title: "Plan the release party" });
  await addTask(request, { title: "Review plan" });
  const run = async (name: string, instruction: string): Promise<Json> => {
    setReply({ kind: "edit", name, set: { priority: "low" } });
    const r = await ownerPost(request, instruction);
    expect(r.status).toBe(200);
    return r.json as Json;
  };
  const one = await run("Plan the release", "set Plan the release to low priority");
  expect(one.kind).toBe("edit");
  expect(one.edit.taskId).toBe(releaseId);
  expect(one.edit.after.priority).toBe("low");
  const two = await run("plan  the RELEASE party", "set plan  the RELEASE party to low priority");
  expect(two.edit.taskId).toBe(partyId);
  const three = await run("release", "set release to low priority");
  expect(three.reason).toBe("ambiguous");
  expect(three.text).toBe('Which task do you mean: "Plan the release" or "Plan the release party"? Nothing was changed.');
  await addTask(request, { title: "Plan the release" });
  const dup = await run("Plan the release", "set Plan the release to low priority");
  expect(dup.reason).toBe("ambiguous");
  expect(dup.text).toBe('Which task do you mean: "Plan the release" or "Plan the release"? Nothing was changed.');
  reset();
  for (let i = 1; i <= 7; i += 1) await addTask(request, { title: "Report " + i });
  const many = await run("Report", "set Report to low priority");
  expect(many.text).toBe('Which task do you mean: "Report 1", "Report 2", "Report 3", "Report 4", "Report 5" and 2 more? Nothing was changed.');
});

test("E2E-06: a due date is resolved from the Singapore clock in code", async ({ request }) => {
  await addTask(request, { title: "Book the venue", dueDate: null });
  const due = async (value: unknown): Promise<unknown> => {
    setReply({ kind: "edit", name: "Book the venue", set: { due: value } });
    const r = await ownerPost(request, "move Book the venue");
    expect(r.status).toBe(200);
    return (r.json as Json).edit?.after?.dueDate;
  };
  expect(await due({ weekday: "friday" })).toBe("2026-12-18");
  expect(await due({ relative: "tomorrow" })).toBe("2026-12-12");
  expect(await due({ relative: "today" })).toBe("2026-12-11");
  setClock("2026-12-11T17:30:00.000Z");
  expect(await due({ weekday: "saturday" })).toBe("2026-12-19");
  expect(await due({ relative: "today" })).toBe("2026-12-12");
  setClock(DEFAULT_CLOCK);
  await addTask(request, { title: "Pay rent", dueDate: "2026-12-14" });
  setReply({ kind: "edit", name: "Pay rent", set: { due: null } });
  const r = await ownerPost(request, "remove the due date of Pay rent");
  const json = r.json as Json;
  expect(json.edit.before.dueDate).toBe("2026-12-14");
  expect(json.edit.after.dueDate).toBeNull();
});

test("E2E-07: description, sprint and checklist changes show before and after; null clears", async ({ request }) => {
  await addTask(request, { title: "Plan the release", description: "" });
  await addSprint(request, "Sprint 3");
  setReply({ kind: "edit", name: "Plan the release", set: { description: "a dry run first", sprint: "sprint 3" }, addChecklist: ["Tag the build"] });
  const a = (await ownerPost(request, "on Plan the release, describe it as a dry run first, add a checklist item Tag the build and put it in Sprint 3")).json as Json;
  expect(a.kind).toBe("edit");
  expect(a.edit.before.description).toBe("");
  expect(a.edit.after.description).toBe("a dry run first");
  expect(a.edit.before.checklist).toEqual([]);
  expect(a.edit.after.checklist).toEqual(["Tag the build"]);
  expect(a.edit.before.sprint).toBeNull();
  expect(a.edit.after.sprint).toBe("Sprint 3");
  const strip = (s: Json): Json => ({ ...s, description: 0, checklist: 0, sprint: 0 });
  expect(strip(a.edit.after)).toEqual(strip(a.edit.before));
  reset();
  const sprintId = await addSprint(request, "Sprint 3");
  const taskId = await addTask(request, { title: "Plan the release", description: "old text", sprintId });
  await addItem(request, taskId, "Old item");
  setReply({ kind: "edit", name: "Plan the release", set: { description: null, sprint: null } });
  const b = (await ownerPost(request, "empty the description of Plan the release and take it out of its sprint")).json as Json;
  expect(b.edit.before.description).toBe("old text");
  expect(b.edit.after.description).toBe("");
  expect(b.edit.before.sprint).toBe("Sprint 3");
  expect(b.edit.after.sprint).toBeNull();
  expect(b.edit.before.checklist).toEqual(["Old item"]);
  expect(b.edit.after.checklist).toEqual(b.edit.before.checklist);
});

test("E2E-08: title, priority, points, repeats and a link are applied and the link is matched in code", async ({ request }) => {
  await addTask(request, { title: "Binary trees review", priority: "medium" });
  const noteId = await addNote(request, "Binary trees");
  setReply({
    kind: "edit",
    name: "Binary trees review",
    set: { title: "Binary trees revision", priority: "URGENT", points: 8, repeats: "weekly" },
    addLinks: [{ kind: "note", title: "Binary trees" }],
  });
  const r = await ownerPost(request, "rename Binary trees review to Binary trees revision, urgent, 8 points, repeat weekly, link the note Binary trees");
  expect(r.status).toBe(200);
  const edit = (r.json as Json).edit;
  expect(edit.before.title).toBe("Binary trees review");
  expect(edit.before.points).toBeNull();
  expect(edit.before.repeats).toBe("none");
  expect(edit.before.links).toEqual([]);
  expect(edit.after.title).toBe("Binary trees revision");
  expect(edit.after.priority).toBe("urgent");
  expect(edit.after.points).toBe(8);
  expect(edit.after.repeats).toBe("weekly");
  expect(edit.after.links).toEqual([{ kind: "note", targetId: noteId, title: "Binary trees" }]);
  expect(edit.addLinks).toEqual(edit.after.links);
});

test("E2E-09: every task rule is checked before a proposal is shown", async ({ request }) => {
  await addTask(request, { title: SIT });
  const before = await snapshot(request);
  const ask = async (extra: Json): Promise<Json> => {
    setReply({ kind: "edit", name: SIT, ...extra });
    const r = await ownerPost(request, "change " + SIT);
    expect(r.status).toBe(200);
    return r.json as Json;
  };
  const cases: [Json, string][] = [
    [{ set: { title: "a".repeat(201) } }, "A task title can have at most 200 characters."],
    [{ set: { title: "" } }, "A task needs a title."],
    [{ set: { points: 5000 } }, "Points must be a whole number from 0 to 999"],
    [{ set: { points: 2.5 } }, "Points must be a whole number from 0 to 999"],
    [{ set: { due: { date: "2026-02-30" } } }, "Choose a real date for the due date."],
    [{ set: { priority: "critical" } }, "Priority must be low, medium, high or urgent."],
    [{ addTags: ["b".repeat(31)] }, "A tag name can be at most 30 characters"],
    [{ addChecklist: ["c".repeat(201)] }, "An item can be at most 200 characters long."],
    [{ addChecklist: Array.from({ length: 101 }, () => "item") }, "A task can hold at most 100 checklist items."],
  ];
  for (const [extra, text] of cases) {
    const json = await ask(extra);
    expect(json.kind).toBe("message");
    expect(json.reason).toBe("rule");
    expect(json.edit).toBeUndefined();
    expect(json.text).toContain(text);
  }
  expect(await snapshot(request)).toEqual(before);
  const fine: Json[] = [{ set: { title: "a".repeat(200) } }, { set: { points: 999 } }, { addChecklist: Array.from({ length: 100 }, () => "item") }];
  for (const extra of fine) {
    expect((await ask(extra)).kind).toBe("edit");
  }
});

test("E2E-10: a sprint or link that cannot be matched in code is a plain message", async ({ request }) => {
  await addTask(request, { title: SIT });
  await addSprint(request, "Sprint 3");
  await addNote(request, "Same title");
  await addNote(request, "Same title");
  const before = await snapshot(request);
  const ask = async (extra: Json, instruction: string): Promise<Json> => {
    setReply({ kind: "edit", name: SIT, ...extra });
    const r = await ownerPost(request, instruction);
    expect(r.status).toBe(200);
    return r.json as Json;
  };
  const a = await ask({ set: { sprint: "Sprint 9" } }, "put Finish the SIT checks in Sprint 9");
  expect([a.reason, a.text]).toEqual(["rule", 'No sprint named "Sprint 9" was found. Nothing was changed.']);
  const b = await ask({ addLinks: [{ kind: "note", title: "Missing note" }] }, "link Finish the SIT checks to the note Missing note");
  expect([b.reason, b.text]).toEqual(["rule", 'No note titled "Missing note" was found. Nothing was changed.']);
  const c = await ask({ addLinks: [{ kind: "note", title: "Same title" }] }, "link Finish the SIT checks to the note Same title");
  expect([c.reason, c.text]).toEqual(["rule", 'More than one note is titled "Same title". Nothing was changed.']);
  expect(await snapshot(request)).toEqual(before);
  const d = await ask({ set: { sprint: "sprint 3" } }, "put Finish the SIT checks in sprint 3");
  expect(d.kind).toBe("edit");
  expect(d.edit.after.sprint).toBe("Sprint 3");
});

test("E2E-11: unchanged, unknown-key and malformed edit replies are plain messages", async ({ request }) => {
  await boardB1(request);
  const before = await snapshot(request);
  const ask = async (reply: Json): Promise<Json> => {
    setReply(reply);
    const r = await ownerPost(request, INSTR1);
    expect(r.status).toBe(200);
    return r.json as Json;
  };
  const nothing: Json[] = [
    { kind: "edit", name: SIT },
    { kind: "edit", name: SIT, set: { priority: "medium" } },
    { kind: "edit", name: SIT, addTags: ["INFRA"] },
  ];
  for (const reply of nothing) {
    const json = await ask(reply);
    expect(json.reason).toBe("nothing");
    expect(json.text).toBe("That would not change the task. Nothing was changed.");
    expect(json.edit).toBeUndefined();
    expect(json.deletion).toBeUndefined();
  }
  const unclear: Json[] = [
    { kind: "edit", name: SIT, set: { column: "Done" } },
    { kind: "edit", name: SIT, set: { finishedOn: "2026-12-11" } },
    { kind: "edit", name: "Quarterly taxes", set: { priority: "low" } },
    { kind: "edit", set: { priority: "low" } },
    { kind: "delete" },
    { kind: "edit", name: SIT, set: { priority: null } },
    { kind: "edit", name: SIT, set: { title: null } },
    { kind: "edit", name: SIT, addTags: "x" },
    { kind: "edit", name: SIT, set: { title: SIT + " ✅" } },
  ];
  for (const reply of unclear) {
    const json = await ask(reply);
    expect(json.reason).toBe("unclear");
    expect(json.text).toBe(MSG_UNCLEAR);
    expect(json.edit).toBeUndefined();
    expect(json.deletion).toBeUndefined();
  }
  expect(await snapshot(request)).toEqual(before);
});

test("E2E-12: a delete instruction names the task and deletes nothing", async ({ request }) => {
  const columns = await columnsOf(request);
  const taskId = await addTask(request, { title: "Renew the domain", priority: "high", dueDate: "2026-12-20", description: "" });
  setReply({ kind: "delete", name: "Renew the domain" });
  const r = await ownerPost(request, "delete the Renew the domain task");
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "delete",
    deletion: {
      taskId,
      before: {
        title: "Renew the domain",
        description: "",
        priority: "high",
        dueDate: "2026-12-20",
        points: null,
        columnId: columns[0].id,
        finishedOn: null,
      },
      columnName: "To do",
    },
  });
  expect(await tasksOf(request)).toHaveLength(1);
});

test("E2E-13: [guard] an unavailable answer service gives 503 and changes nothing", async ({ request }) => {
  await boardB1(request);
  const before = await snapshot(request);
  setReply(EDIT1);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  const a = await ownerPost(request, INSTR1);
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "1");
  const b = await ownerPost(request, INSTR1);
  expect(b.status).toBe(503);
  expect(b.json).toEqual({ error: "unavailable" });
  expect(await snapshot(request)).toEqual(before);
});

test("E2E-14: the route, the store and the board read never write, publish or fetch", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const route = read("src/app/api/admin/assistant/route.ts");
  expect(route).toContain("export async function POST");
  for (const verb of ["GET", "PUT", "PATCH", "DELETE"]) expect(route).not.toContain("export async function " + verb);
  expect(route.indexOf("refusal()")).toBeGreaterThanOrEqual(0);
  expect(route.indexOf("refusal()")).toBeLessThan(route.indexOf("readBody("));
  expect(fs.existsSync(path.join(process.cwd(), "src/lib/server/assistantBoard.ts")), "assistantBoard.ts exists").toBe(true);
  const board = read("src/lib/server/assistantBoard.ts");
  const store = read("src/lib/server/assistantStore.ts");
  const files: [string, string][] = [
    ["route", route],
    ["store", store],
    ["board", board],
  ];
  for (const [name, text] of files) {
    for (const banned of [".add(", ".change(", ".remove(", "setForTask", "revalidate", "publish", "fetch(", "console."]) {
      expect(text.includes(banned), name + " must not contain " + banned).toBe(false);
    }
  }
  expect(board.startsWith('import "server-only";')).toBe(true);
  const answer = read("src/lib/server/answer.ts");
  expect(answer).toContain('export const ANSWER_MODEL = "claude-haiku-5-5"');
  expect(answer.split("claude-sonnet-5-5")).toHaveLength(2);
  expect(answer).toContain('\\"kind\\":\\"delete\\"');
});

// ---- Step 2: the cards and the saves behind their buttons ----
const PANEL = "/bright-warm-greenhouse/";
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
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname + u.search });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const changeCard = (page: Page): Locator => page.getByRole("group", { name: "Proposed change", exact: true });
const deleteCard = (page: Page): Locator => page.getByRole("group", { name: "Proposed deletion", exact: true });
const sub = (card: Locator, name: string): Locator => card.getByRole("group", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] => requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path);
const btn = (card: Locator, name: string): Locator => card.getByRole("button", { name, exact: true });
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
async function taskRows(request: APIRequestContext): Promise<TaskRow[]> {
  return ((await ownerGet(request, TASKS)).json as { tasks: TaskRow[] }).tasks;
}
type TagsJson = { tags: { id: string; name: string; colour: number }[]; links: { taskId: string; tagId: string }[] };
async function tagsGet(request: APIRequestContext): Promise<TagsJson> {
  return (await ownerGet(request, TAGS)).json as TagsJson;
}
const SAVED = "Task saved.";
const NOT_SAVED = "The task was not saved. Try again.";
const CHANGED = "The task changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.";
const GONE = "The task no longer exists. Nothing was saved.";
const CHANGED_DEL = "The task changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.";
const GONE_DEL = "The task no longer exists. Nothing was deleted.";
const DEL_INSTR = "delete the Renew the domain task";
async function boardDelete(request: APIRequestContext): Promise<string> {
  const id = await addTask(request, { title: "Renew the domain", priority: "high", dueDate: "2026-12-20", description: "" });
  setReply({ kind: "delete", name: "Renew the domain" });
  return id;
}
const FAIL_503 = { status: 503, contentType: "application/json", body: '{"error":"unavailable"}' };

test("E2E-15: an edit proposal shows Before and After for every field and sends nothing but the instruction", async ({ browser, request }) => {
  await boardB1(request);
  setReply(EDIT1);
  const { page, requests, close } = await ownerPage(browser);
  const before = requests.length;
  await sendInstruction(page, INSTR1);
  const card = changeCard(page);
  await expect(card).toBeVisible();
  await expect(card).toContainText('Change to the task "Finish the SIT checks"');
  await expect(sub(card, "Due date")).toContainText("Before: 14 Dec 2026");
  await expect(sub(card, "Due date")).toContainText("After: 18 Dec 2026");
  await expect(sub(card, "Tags")).toContainText("Before: infra");
  await expect(sub(card, "Tags")).toContainText("After: infra, release (new)");
  const unchanged: [string, string][] = [
    ["Title", SIT],
    ["Description", "empty"],
    ["Priority", "Medium"],
    ["Points", "none"],
    ["Checklist", "empty"],
    ["Sprint", "none"],
    ["Links", "none"],
    ["Repeats", "None"],
  ];
  for (const [name, value] of unchanged) await expect(sub(card, name)).toContainText("Unchanged: " + value);
  await expect(btn(card, "Approve")).toBeEnabled();
  await expect(btn(card, "Reject")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Confirm delete" })).toHaveCount(0);
  await expect(logOf(page)).toContainText(INSTR1);
  expect((await taskRows(request))[0].dueDate).toBe("2026-12-14");
  expect((await tagsGet(request)).tags.map((t) => t.name)).toEqual(["infra"]);
  expect(writes(requests.slice(before))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-16: Approve saves the change through the existing routes in order and never publishes", async ({ browser, request }) => {
  const { taskId } = await boardB1(request);
  const original = (await taskRows(request))[0];
  setReply(EDIT1);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR1);
  const card = changeCard(page);
  await expect(card).toBeVisible();
  const mark = requests.length;
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText(SAVED);
  await expect(card).toContainText("Saved");
  const task = (await taskRows(request))[0];
  expect(task.dueDate).toBe("2026-12-18");
  expect(task.title).toBe(SIT);
  expect(task.description).toBe("");
  expect(task.priority).toBe("medium");
  expect(task.columnId).toBe(original.columnId);
  expect(task.finishedOn).toBeNull();
  const tags = await tagsGet(request);
  expect(tags.tags.map((t) => t.name).sort()).toEqual(["infra", "release"]);
  expect(tags.tags.find((t) => t.name === "release")!.colour).toBe(1);
  for (const t of tags.tags) expect(tags.links).toContainEqual({ taskId, tagId: t.id });
  const after = writes(requests.slice(mark));
  expect(after).toEqual(["PUT " + TASKS + "?id=" + taskId, "POST " + TAGS, "PATCH " + TAGS + "?taskId=" + taskId]);
  expect(after.some((x) => x.includes("/api/admin/publish/"))).toBe(false);
  await close();
});

test("E2E-17: Reject settles the card and sends nothing", async ({ browser, request }) => {
  await boardB1(request);
  const tasksBefore = await taskRows(request);
  setReply(EDIT1);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, INSTR1);
  const card = changeCard(page);
  await expect(card).toBeVisible();
  await btn(card, "Reject").click();
  await expect(card).toContainText("Rejected");
  await expect(btn(card, "Approve")).toBeDisabled();
  await expect(btn(card, "Reject")).toBeDisabled();
  await expect(logOf(page)).toContainText("Nothing was changed.");
  expect(await taskRows(request)).toEqual(tasksBefore);
  const tags = await tagsGet(request);
  expect(tags.tags.map((t) => t.name)).toEqual(["infra"]);
  expect(tags.links).toHaveLength(1);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-18: description, checklist and sprint changes show Before and After and are saved", async ({ browser, request }) => {
  const taskId = await addTask(request, { title: "Plan the release", description: "" });
  await addSprint(request, "Sprint 3");
  setReply({ kind: "edit", name: "Plan the release", set: { description: "a dry run first", sprint: "sprint 3" }, addChecklist: ["Tag the build"] });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "on Plan the release, describe it as a dry run first, add a checklist item Tag the build and put it in Sprint 3");
  const card = changeCard(page);
  await expect(card).toBeVisible();
  await expect(sub(card, "Description")).toContainText("Before: empty");
  await expect(sub(card, "Description")).toContainText("After: a dry run first");
  await expect(sub(card, "Checklist")).toContainText("Before: empty");
  await expect(sub(card, "Checklist")).toContainText("After: Tag the build");
  await expect(sub(card, "Sprint")).toContainText("Before: none");
  await expect(sub(card, "Sprint")).toContainText("After: Sprint 3");
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText(SAVED);
  expect((await taskRows(request))[0].description).toBe("a dry run first");
  const items = ((await ownerGet(request, CHECKLIST)).json as { items: { taskId: string; text: string; done: boolean }[] }).items;
  expect(items).toHaveLength(1);
  expect(items[0].taskId).toBe(taskId);
  expect(items[0].text).toBe("Tag the build");
  expect(items[0].done).toBe(false);
  const sp = (await ownerGet(request, SPRINTS)).json as { sprints: { id: string; name: string }[]; links: { taskId: string; sprintId: string }[] };
  const sprint = sp.sprints.find((x) => x.name === "Sprint 3")!;
  expect(sp.links).toContainEqual({ taskId, sprintId: sprint.id });
  await close();
});

test("E2E-19: a deletion card names the task and Confirm delete deletes it with one request", async ({ browser, request }) => {
  const taskId = await boardDelete(request);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, DEL_INSTR);
  const card = deleteCard(page);
  await expect(card).toBeVisible();
  await expect(card).toContainText('Delete the task "Renew the domain"');
  for (const t of ["Due date", "20 Dec 2026", "Priority", "High", "Column", "To do"]) await expect(card).toContainText(t);
  await expect(btn(card, "Confirm delete")).toBeVisible();
  await expect(btn(card, "Cancel")).toBeVisible();
  await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(0);
  expect(await taskRows(request)).toHaveLength(1);
  await btn(card, "Confirm delete").click();
  await expect(logOf(page)).toContainText("Task deleted.");
  await expect(card).toContainText("Deleted");
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE, "DELETE " + TASKS + "?id=" + taskId]);
  await close();
});

test("E2E-20: Cancel on a deletion card deletes nothing", async ({ browser, request }) => {
  await boardDelete(request);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, DEL_INSTR);
  const card = deleteCard(page);
  await expect(card).toBeVisible();
  const earlier = await taskRows(request);
  await btn(card, "Cancel").click();
  await expect(logOf(page)).toContainText("Nothing was deleted.");
  await expect(card).toContainText("Cancelled");
  await expect(btn(card, "Confirm delete")).toBeDisabled();
  await expect(btn(card, "Cancel")).toBeDisabled();
  expect(await taskRows(request)).toEqual(earlier);
  expect(requests.some((r) => r.method === "DELETE")).toBe(false);
  await close();
});

test("E2E-21: Approve refuses an edit when the task changed since the proposal", async ({ browser, request }) => {
  const { taskId } = await boardB1(request);
  setReply(EDIT1);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR1);
  const card = changeCard(page);
  await expect(card).toBeVisible();
  const r = await ownerSend(request, "PUT", TASKS + "?id=" + taskId, { title: SIT, description: "", priority: "high", dueDate: "2026-12-14" });
  expect(r.status).toBe(200);
  const mark = requests.length;
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText(CHANGED);
  await expect(card).toContainText("Out of date");
  await expect(btn(card, "Approve")).toBeDisabled();
  await expect(btn(card, "Reject")).toBeDisabled();
  const task = (await taskRows(request))[0];
  expect(task.priority).toBe("high");
  expect(task.dueDate).toBe("2026-12-14");
  expect((await tagsGet(request)).tags.map((t) => t.name)).not.toContain("release");
  expect(writes(requests.slice(mark))).toEqual([]);
  await close();
});

test("E2E-22: Approve refuses an edit when the task is gone", async ({ browser, request }) => {
  const { taskId } = await boardB1(request);
  setReply(EDIT1);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR1);
  const card = changeCard(page);
  await expect(card).toBeVisible();
  expect((await ownerSend(request, "DELETE", TASKS + "?id=" + taskId)).status).toBe(200);
  const mark = requests.length;
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText(GONE);
  await expect(card).toContainText("Out of date");
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  expect(writes(requests.slice(mark))).toEqual([]);
  await close();
});

test("E2E-23: Confirm delete refuses when the task changed or is gone", async ({ browser, request }) => {
  const taskId = await boardDelete(request);
  let ctx = await ownerPage(browser);
  await sendInstruction(ctx.page, DEL_INSTR);
  let card = deleteCard(ctx.page);
  await expect(card).toBeVisible();
  const put = await ownerSend(request, "PUT", TASKS + "?id=" + taskId, { title: "Renew the domain", description: "", priority: "low", dueDate: "2026-12-20" });
  expect(put.status).toBe(200);
  let mark = ctx.requests.length;
  await btn(card, "Confirm delete").click();
  await expect(logOf(ctx.page)).toContainText(CHANGED_DEL);
  await expect(card).toContainText("Out of date");
  expect((await taskRows(request))[0].priority).toBe("low");
  expect(ctx.requests.slice(mark).some((r) => r.method === "DELETE")).toBe(false);
  await ctx.close();

  reset();
  const id2 = await boardDelete(request);
  ctx = await ownerPage(browser);
  await sendInstruction(ctx.page, DEL_INSTR);
  card = deleteCard(ctx.page);
  await expect(card).toBeVisible();
  expect((await ownerSend(request, "DELETE", TASKS + "?id=" + id2)).status).toBe(200);
  mark = ctx.requests.length;
  await btn(card, "Confirm delete").click();
  await expect(logOf(ctx.page)).toContainText(GONE_DEL);
  expect(ctx.requests.slice(mark).some((r) => r.method === "DELETE")).toBe(false);
  await ctx.close();
});

test("E2E-24: a failed save leaves the card pending and a retry saves", async ({ browser, request }) => {
  await boardB1(request);
  setReply(EDIT1);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR1);
  const card = changeCard(page);
  await expect(card).toBeVisible();
  const handler = async (route: Route): Promise<void> => {
    if (route.request().method() === "PUT") await route.fulfill(FAIL_503);
    else await route.fallback();
  };
  await page.route("**/api/admin/tasks/**", handler);
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText(NOT_SAVED);
  await expect(card).toBeVisible();
  await expect(btn(card, "Approve")).toBeEnabled();
  expect((await taskRows(request))[0].dueDate).toBe("2026-12-14");
  expect((await tagsGet(request)).tags.map((t) => t.name)).not.toContain("release");
  await page.unroute("**/api/admin/tasks/**", handler);
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText(SAVED);
  const task = (await taskRows(request))[0];
  expect(task.dueDate).toBe("2026-12-18");
  const tags = await tagsGet(request);
  const release = tags.tags.find((t) => t.name === "release");
  expect(release).toBeTruthy();
  expect(tags.links).toContainEqual({ taskId: task.id, tagId: release!.id });
  await close();
});

test("E2E-25: a failure after the task was saved is undone, or reported as partial when the undo fails", async ({ browser, request }) => {
  const reply = { kind: "edit", name: SIT, set: { due: { date: "2026-12-18" } }, addTags: ["release"], addChecklist: ["Tag the build"] };
  const instr = "move Finish the SIT checks to 2026-12-18, add the tag release and a checklist item Tag the build";
  const failChecklist = async (route: Route): Promise<void> => {
    if (route.request().method() === "POST") await route.fulfill(FAIL_503);
    else await route.fallback();
  };
  // first run: the undo works
  const { taskId } = await boardB1(request);
  const infra = (await tagsGet(request)).tags[0].id;
  setReply(reply);
  let ctx = await ownerPage(browser);
  await sendInstruction(ctx.page, instr);
  let card = changeCard(ctx.page);
  await expect(card).toBeVisible();
  await ctx.page.route("**/api/admin/tasks/checklist/**", failChecklist);
  await btn(card, "Approve").click();
  await expect(logOf(ctx.page)).toContainText(NOT_SAVED);
  await expect(card).toBeVisible();
  await expect(btn(card, "Approve")).toBeEnabled();
  expect((await taskRows(request))[0].dueDate).toBe("2026-12-14");
  const tags = await tagsGet(request);
  expect(tags.links.filter((l) => l.taskId === taskId).map((l) => l.tagId)).toEqual([infra]);
  expect((await ownerGet(request, CHECKLIST)).json).toEqual({ items: [] });
  expect(tags.tags.map((t) => t.name)).toContain("release");
  await ctx.close();
  // second run: the undo fails
  reset();
  await boardB1(request);
  setReply(reply);
  ctx = await ownerPage(browser);
  await sendInstruction(ctx.page, instr);
  card = changeCard(ctx.page);
  await expect(card).toBeVisible();
  await ctx.page.route("**/api/admin/tasks/checklist/**", failChecklist);
  let puts = 0;
  await ctx.page.route("**/api/admin/tasks/**", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    puts += 1;
    if (puts === 1) return route.fallback();
    return route.fulfill(FAIL_503);
  });
  await btn(card, "Approve").click();
  await expect(logOf(ctx.page)).toContainText("The task was only partly changed. Open the Tasks board to check it.");
  await expect(card).toContainText("Partly saved");
  await expect(btn(card, "Approve")).toBeDisabled();
  await expect(btn(card, "Reject")).toBeDisabled();
  await ctx.close();
});

test("E2E-26: a double press of Approve saves once", async ({ browser, request }) => {
  await boardB1(request);
  setReply(EDIT1);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR1);
  const card = changeCard(page);
  await expect(card).toBeVisible();
  await page.route("**/api/admin/tasks/**", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return route.continue();
  });
  const mark = requests.length;
  await btn(card, "Approve").dblclick();
  await expect(card).toContainText("Saved");
  expect(writes(requests.slice(mark)).filter((w) => w.startsWith("PUT " + TASKS))).toHaveLength(1);
  const text = await logOf(page).innerText();
  expect(text.split(SAVED).length - 1).toBe(1);
  expect((await taskRows(request))[0].dueDate).toBe("2026-12-18");
  await close();
});

test("E2E-27: the proposal lives only in the open page", async ({ browser, request }) => {
  await boardB1(request);
  setReply(EDIT1);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, INSTR1);
  await expect(changeCard(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(changeCard(page)).toHaveCount(0);
  await expect(page.getByText(INSTR1)).toHaveCount(0);
  const dump = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  expect(dump).not.toContain("assistant");
  expect(dump).not.toContain("Finish the SIT checks");
  expect((await taskRows(request))[0].dueDate).toBe("2026-12-14");
  await close();
});

test("E2E-28: the cards fit a 375 px screen with long text", async ({ browser, request }) => {
  const long = "a".repeat(60);
  await addTask(request, { title: long, description: "d".repeat(150), dueDate: "2026-12-14" });
  setReply({ kind: "edit", name: long, set: { title: "z".repeat(60) } });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, "rename " + long + " to something");
  const card = changeCard(page);
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  const fits = async (names: string[]): Promise<void> => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const n of names) {
      const box = await page.getByRole("button", { name: n, exact: true }).first().boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    }
  };
  await fits(["Approve", "Reject"]);
  setReply({ kind: "delete", name: long });
  await sendInstruction(page, "delete " + long);
  const del = deleteCard(page);
  await expect(del).toBeVisible();
  await del.scrollIntoViewIfNeeded();
  await fits(["Confirm delete", "Cancel"]);
  await close();
});

test("E2E-29: [guard] a rule problem shows its message and no proposal card", async ({ browser, request }) => {
  await boardB1(request);
  setReply({ kind: "edit", name: SIT, set: { points: 5000 } });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "give Finish the SIT checks 5000 points");
  await expect(logOf(page)).toContainText("Points must be a whole number from 0 to 999");
  await expect(changeCard(page)).toHaveCount(0);
  expect((await taskRows(request))[0].points).toBeNull();
  await close();
});

test("E2E-30: an ambiguous or unknown task shows a message and no card", async ({ browser, request }) => {
  const a = await addTask(request, { title: "Write SIT report" });
  const b = await addTask(request, { title: "Review SIT report" });
  const earlier = await taskRows(request);
  setReply({ kind: "edit", name: "SIT report", set: { priority: "high" } });
  let ctx = await ownerPage(browser);
  await sendInstruction(ctx.page, "set the SIT report to high priority");
  await expect(logOf(ctx.page)).toContainText('Which task do you mean: "Write SIT report" or "Review SIT report"? Nothing was changed.');
  const none = async (page: Page): Promise<void> => {
    for (const g of ["Proposed change", "Proposed deletion", "Proposed task"]) await expect(page.getByRole("group", { name: g, exact: true })).toHaveCount(0);
  };
  await none(ctx.page);
  expect(await taskRows(request)).toEqual(earlier);
  await ctx.close();
  for (const id of [a, b]) expect((await ownerSend(request, "DELETE", TASKS + "?id=" + id)).status).toBe(200);
  setReply({ kind: "edit", name: "invoices", set: { points: 5 } });
  ctx = await ownerPage(browser);
  await sendInstruction(ctx.page, "change the invoices task to 5 points");
  await expect(logOf(ctx.page)).toContainText('No task matching "invoices" was found. Nothing was changed.');
  await none(ctx.page);
  expect(await taskRows(request)).toEqual([]);
  await ctx.close();
});

test("E2E-31: the standing documents name the change and delete proposals", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  const row = claude.split("\n").find((line) => line.startsWith("| `/api/admin/assistant/`"));
  expect(row, "the assistant route row").toBeDefined();
  expect(row).toContain("change one named task");
  expect(row).toContain("delete one named task");
  const paragraph = claude.split("\n").find((line) => line.startsWith("The Overview assistant"));
  expect(paragraph, "the assistant paragraph").toBeDefined();
  expect(paragraph).toContain("to find the task by its title");
  expect(paragraph).toContain("no task, column or note");
  expect(claude).toContain("claude-sonnet-5-5");
  expect(claude).toContain("claude-haiku-5-5");
  expect(read("Reference.md").split("\n").some((line) => line.includes("AssistantChangeCards"))).toBe(true);
});

test("E2E-32: [guard] the new assistant files are imported only where they should be", async () => {
  const tracked = execFileSync("git", ["ls-files", "src"], { cwd: process.cwd(), encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "");
  const extra = [
    "src/lib/admin/assistantEdit.ts",
    "src/lib/admin/assistantEditApprove.ts",
    "src/lib/server/assistantBoard.ts",
    "src/app/components/admin/AssistantChangeCards.tsx",
  ];
  const files = Array.from(new Set([...tracked, ...extra])).filter((file) => /\.tsx?$/.test(file));
  const sources = files.map((file) => ({ file, text: fs.readFileSync(path.join(process.cwd(), file), "utf8") }));
  const where = (needle: string): string[] => sources.filter((s) => s.text.includes(needle)).map((s) => s.file).sort();

  expect(where('@/lib/admin/assistantEdit"')).toEqual(
    [
      "src/lib/admin/assistant.ts",
      "src/lib/admin/assistantClient.ts",
      "src/lib/admin/assistantEditApprove.ts",
      "src/lib/server/assistantBoard.ts",
      "src/lib/server/assistantStore.ts",
      "src/app/components/admin/AssistantChangeCards.tsx",
      "src/app/components/admin/AssistantChat.tsx",
    ].sort(),
  );
  expect(where('@/lib/server/assistantBoard"')).toEqual(["src/lib/server/assistantStore.ts"]);
  const chat = ["src/app/components/admin/AssistantChat.tsx"];
  expect(where('@/lib/admin/assistantEditApprove"')).toEqual(chat);
  expect(where('./AssistantChangeCards"')).toEqual(chat);
  expect(where('@/lib/admin/assistant"')).toEqual(
    [
      "src/lib/admin/assistantClient.ts",
      "src/lib/admin/assistantApprove.ts",
      "src/lib/server/assistantStore.ts",
      "src/app/components/admin/AssistantChat.tsx",
      "src/lib/admin/assistantEdit.ts",
    ].sort(),
  );
  for (const file of extra) {
    const text = sources.find((s) => s.file === file)?.text ?? "";
    expect(text, file).not.toMatch(/anthropic/i);
    expect(text, file).not.toContain("ANTHROPIC_API_KEY");
    expect(text, file).not.toContain("claude-sonnet-5-5");
    expect(text, file).not.toContain("console.");
  }
  const edit = sources.find((s) => s.file === "src/lib/admin/assistantEdit.ts")?.text ?? "";
  const importPaths = Array.from(edit.matchAll(/from\s+["']([^"']+)["']/g)).map((m) => m[1]);
  expect(importPaths.filter((p) => p.includes("lib/server"))).toEqual([]);
  expect(where("claude-sonnet-5-5")).toEqual(["src/lib/server/answer.ts"]);
});
