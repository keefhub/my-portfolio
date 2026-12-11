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
