import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { commonAssistantViolations } from "./support/assistantLayering";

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
const MARKED = ["description", "priority", "points", "dueDate", "tags", "checklist"];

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

test.beforeEach(() => {
  reset();
});

test("E2E-01: every value the owner did not state is filled and marked Suggested", async ({ request }) => {
  await boardB1(request);
  setReply(R1);
  const r = await ownerPost(request, { instruction: I1 });
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "proposal",
    proposal: {
      title: "Renew the domain",
      description: DESC,
      priority: "medium",
      points: 2,
      dueDate: "2026-12-18",
      tags: [{ name: "admin", isNew: false }],
      checklist: STEPS,
      suggested: MARKED,
    },
    more: false,
  });
  expect((await ownerGet(request, TASKS)).json).toEqual({ tasks: [] });
  expect(await tagNames(request)).toEqual(["admin", "infra"]);
});

test("E2E-03: a value the owner typed is not marked", async ({ request }) => {
  await boardB1(request);
  const r = await ask(request, "add a task to renew the domain, high priority, 3 points", { ...R1, priority: "high", points: 3 });
  const p = proposalOf(r);
  expect(p.priority).toBe("high");
  expect(p.points).toBe(3);
  expect(p.suggested).toEqual(["description", "dueDate", "tags", "checklist"]);
});

test("E2E-04: typed means the owner's own words contain the value as a whole", async ({ request }) => {
  await boardB1(request);
  const a = await ask(request, "add a task to renew the domain, 30 points", { ...R1, points: 3 });
  expect(proposalOf(a).suggested).toEqual(MARKED);
  const b = await ask(request, "add a task to renew the domain and highlight it", { ...R1, priority: "high" });
  expect(proposalOf(b).suggested).toEqual(MARKED);
  const c = await ask(request, "add a task to renew the domain, 3 points", { ...R1, points: 3 });
  expect(proposalOf(c).suggested).toEqual(["description", "priority", "dueDate", "tags", "checklist"]);
  const d = await ask(request, "add a task to renew the domain, Urgent priority", { ...R1, priority: "URGENT" });
  expect(proposalOf(d).priority).toBe("urgent");
  expect(proposalOf(d).suggested).toEqual(["description", "points", "dueDate", "tags", "checklist"]);
  const typed = "add a task to renew the domain, description: Renew the domain registration before it expires";
  const e = await ask(request, typed, { ...R1, description: "Renew the domain registration before it expires" });
  expect(proposalOf(e).suggested).toEqual(["priority", "points", "dueDate", "tags", "checklist"]);
  const f = await ask(request, typed, { ...R1, description: "Renew the domain registration before it expires today" });
  expect(proposalOf(f).suggested).toEqual(MARKED);
});

test("E2E-05: a due day the owner named is not marked, a model's own is", async ({ request }) => {
  await boardB1(request);
  const rest = ["description", "priority", "points", "tags", "checklist"];
  const rows: { instruction: string; due: unknown; date: string; suggested: string[] }[] = [
    { instruction: "add a task to renew the domain by Friday", due: { weekday: "friday" }, date: "2026-12-18", suggested: rest },
    { instruction: "add a task to renew the domain by 2026-12-18", due: { date: "2026-12-18" }, date: "2026-12-18", suggested: rest },
    { instruction: "add a task to renew the domain by 2026-12-18", due: { date: "2026-12-19" }, date: "2026-12-19", suggested: MARKED },
    { instruction: "add a task to renew the domain tomorrow", due: { relative: "tomorrow" }, date: "2026-12-12", suggested: rest },
    { instruction: I1, due: { relative: "tomorrow" }, date: "2026-12-12", suggested: MARKED },
  ];
  for (const row of rows) {
    const p = proposalOf(await ask(request, row.instruction, { ...R1, due: row.due }));
    expect(p.dueDate, JSON.stringify(row)).toBe(row.date);
    expect(p.suggested, JSON.stringify(row)).toEqual(row.suggested);
  }
});

test("E2E-07: a suggested tag that is not on the board is dropped and never created", async ({ request }) => {
  setReply({ ...R1, tags: ["admin"] });
  const r = await ownerPost(request, { instruction: I1 });
  expect(r.status).toBe(200);
  const p = proposalOf(r);
  expect(p.tags).toEqual([]);
  expect(p.suggested).toEqual(["description", "priority", "points", "dueDate", "checklist"]);
  expect(await tagNames(request)).toEqual([]);
});

test("E2E-08: a new tag counts only when the owner typed it", async ({ request }) => {
  await boardB1(request);
  const a = proposalOf(await ask(request, "add a task to renew the domain, tag Release", { ...R1, tags: ["Release"] }));
  expect(a.tags).toEqual([{ name: "Release", isNew: true }]);
  expect(a.suggested).toEqual(["description", "priority", "points", "dueDate", "checklist"]);
  const b = proposalOf(await ask(request, I1, { ...R1, tags: ["Release"] }));
  expect(b.tags).toEqual([]);
  const c = proposalOf(await ask(request, I1, { ...R1, tags: ["ADMIN"] }));
  expect(c.tags).toEqual([{ name: "admin", isNew: false }]);
  expect(c.suggested).toEqual(MARKED);
  expect(await tagNames(request)).toEqual(["admin", "infra"]);
});

test("E2E-09: the request carries the recent task summary and nothing else of a task", async ({ request }) => {
  await boardB1(request);
  const sprint = await ownerSend(request, "POST", SPRINTS, { name: "Sprint 3", startDate: "2026-12-07", endDate: "2026-12-20" });
  expect(sprint.status).toBe(200);
  const columnId = await firstColumn(request);
  const ids: string[] = [];
  for (let n = 1; n <= 35; n++) {
    const nn = String(n).padStart(2, "0");
    const body: Record<string, unknown> = { columnId, title: "Task " + nn, description: "secret description " + nn, priority: "medium", dueDate: null };
    if (n === 35) {
      body.priority = "high";
      body.points = 5;
    }
    const made = await ownerSend(request, "POST", TASKS, body);
    expect(made.status).toBe(200);
    ids.push((made.json as { task: { id: string } }).task.id);
  }
  const last = ids[34];
  const tags = ((await ownerGet(request, TAGS)).json as { tags: { id: string; name: string }[] }).tags;
  const tagIds = ["admin", "infra"].map((n) => tags.find((t) => t.name === n)!.id);
  expect((await ownerSend(request, "PATCH", TAGS + "?taskId=" + last, { tagIds })).status).toBe(200);
  expect((await ownerSend(request, "POST", CHECKLIST, { taskId: last, text: "secret checklist" })).status).toBe(200);
  expect((await ownerSend(request, "POST", NOTES, { taskId: last, text: "secret note" })).status).toBe(200);
  expect((await ownerSend(request, "POST", TIME, { taskId: last, minutes: 15, date: "2026-12-10" })).status).toBe(200);
  const study = await ownerSend(request, "POST", STUDY, { note: { title: "secret linked note", course: "COMP101", text: "Body" } });
  expect(study.status).toBe(200);
  const noteId = (study.json as { id: string }).id;
  expect((await ownerSend(request, "POST", LINKS, { taskId: last, kind: "note", targetId: noteId })).status).toBe(200);

  setReply(R1);
  const r = await ownerPost(request, { instruction: I1 });
  expect(r.status).toBe(200);
  const lines: string[] = [];
  for (let n = 35; n >= 6; n--) {
    const nn = String(n).padStart(2, "0");
    lines.push("- Task " + nn + (n === 35 ? " | high | 5 | admin, infra" : " | medium | none | none"));
  }
  expect(firstText()).toBe(
    "Today (Singapore): Friday 2026-12-11\nBoard tags: admin, infra\nColumns: To do, In progress, Done\nSprints: Sprint 3\nRecent tasks:\n" +
      lines.join("\n") +
      "\n\nInstruction: " +
      I1,
  );
  const all = JSON.stringify(received()[0].body);
  for (const forbidden of ["Task 05", "Task 01", "secret description", "secret checklist", "secret note", "secret linked note"]) {
    expect(all).not.toContain(forbidden);
  }
});

test("E2E-10: an empty board sends none for every list", async ({ request }) => {
  setReply(R1);
  const r = await ownerPost(request, { instruction: I1 });
  expect(r.status).toBe(200);
  expect(firstText()).toBe(
    "Today (Singapore): Friday 2026-12-11\nBoard tags: none\nColumns: To do, In progress, Done\nSprints: none\nRecent tasks: none\n\nInstruction: " + I1,
  );
});

test("E2E-11: [guard] a refused request reads and sends nothing", async ({ request }) => {
  setReply(R1);
  await boardB1(request);
  const made = await ownerSend(request, "POST", TASKS, { columnId: await firstColumn(request), title: "Seeded", description: "", priority: "medium", dueDate: null });
  expect(made.status).toBe(200);
  const before = fs.readFileSync(DB_FILE, "utf8");
  const a = await send(request, null, "POST", ROUTE, { instruction: I1 });
  expect(a.status).toBe(401);
  expect(a.json).toEqual({ error: "not-signed-in" });
  const b = await send(request, null, "POST", ROUTE, undefined, "not json");
  expect(b.status).toBe(401);
  expect(b.json).toEqual({ error: "not-signed-in" });
  const c = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: I1 });
  expect(c.status).toBe(403);
  expect(c.json).toEqual({ error: "not-allowed" });
  expect(fs.existsSync(RECEIVED())).toBe(false);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);
});

test("E2E-12: [guard] an unavailable or unreadable answer saves nothing", async ({ request }) => {
  await boardB1(request);
  const before = await boardState(request);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const a = await ownerPost(request, { instruction: I1 });
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "");
  const b = await ownerPost(request, { instruction: I1 });
  expect(b.status).toBe(503);
  expect(b.json).toEqual({ error: "unavailable" });
  fs.rmSync(path.join(ANSWER_DIR, "unset"), { force: true });
  setReply("this is not json");
  const c = await ownerPost(request, { instruction: I1 });
  expect(c.status).toBe(200);
  expect(c.json).toEqual({
    kind: "message",
    reason: "unclear",
    text: "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.",
  });
  expect(await boardState(request)).toEqual(before);
});

test("E2E-14: [guard] a suggested value the form cannot hold is a plain rule message", async ({ request }) => {
  await boardB1(request);
  const before = await boardState(request);
  const a = await ask(request, I1, { ...R1, points: 5000 });
  expect(a.json).toEqual({ kind: "message", reason: "rule", text: "Points must be a whole number from 0 to 999" });
  const b = await ask(request, I1, { ...R1, checklist: ["c".repeat(201)] });
  expect(b.json).toEqual({ kind: "message", reason: "rule", text: "An item can be at most 200 characters long." });
  expect(a.text).not.toContain('"proposal"');
  expect(b.text).not.toContain('"proposal"');
  expect(await boardState(request)).toEqual(before);
});

test("E2E-15: the request asks the model for suggestions", async ({ request }) => {
  await boardB1(request);
  setReply(R1);
  const r = await ownerPost(request, { instruction: I1 });
  expect(r.status).toBe(200);
  expect(received()).toHaveLength(1);
  const body = received()[0].body;
  expect(body.max_tokens).toBe(1536);
  const system = typeof body.system === "string" ? body.system : JSON.stringify(body.system);
  expect(system).toContain("fill in every other field the instruction does not state with a sensible suggestion");
  expect(system).toContain("never work out a date yourself");
  expect(system).not.toContain("leave every field the instruction does not state as null or empty");
  expect(firstText()).toBe(
    "Today (Singapore): Friday 2026-12-11\nBoard tags: admin, infra\nColumns: To do, In progress, Done\nSprints: none\nRecent tasks: none\n\nInstruction: " + I1,
  );
});

test("E2E-16: [guard] a change or a delete carries no suggested mark", async ({ request }) => {
  await boardB1(request);
  const made = await ownerSend(request, "POST", TASKS, {
    columnId: await firstColumn(request),
    title: "Finish the SIT checks",
    description: "",
    priority: "medium",
    dueDate: null,
  });
  expect(made.status).toBe(200);
  const a = await ask(request, "move Finish the SIT checks to 2026-12-18", {
    kind: "edit",
    name: "Finish the SIT checks",
    set: { due: { date: "2026-12-18" } },
    addTags: [],
    removeTags: [],
    addChecklist: [],
    addLinks: [],
  });
  const edit = a.json as { kind: string; edit: { after: Record<string, unknown> } };
  expect(edit.kind).toBe("edit");
  expect(edit.edit.after.dueDate).toBe("2026-12-18");
  expect(edit.edit.after.priority).toBe("medium");
  expect(a.text).not.toContain("suggested");
  const b = await ask(request, "delete Finish the SIT checks", { kind: "delete", name: "Finish the SIT checks" });
  expect((b.json as { kind: string }).kind).toBe("delete");
  expect(b.text).not.toContain("suggested");
  const tasks = (await ownerGet(request, TASKS)).json as { tasks: { title: string; priority: string; dueDate: string | null }[] };
  expect(tasks.tasks.map((t) => [t.title, t.priority, t.dueDate])).toEqual([["Finish the SIT checks", "medium", null]]);
});

const PANEL = "/bright-warm-greenhouse/";
async function ownerPage(browser: Browser, viewport?: { width: number; height: number }): Promise<{ page: Page; close: () => Promise<void> }> {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const groupOf = (page: Page): Locator => page.getByRole("group", { name: "Proposed task" });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const valueOf = (group: Locator, label: string): Locator =>
  group.locator("dt", { hasText: new RegExp("^" + label + "$") }).locator("xpath=following-sibling::dd[1]");
const tasksList = async (request: APIRequestContext): Promise<unknown> => (await ownerGet(request, TASKS)).json;

test("E2E-02: the card marks every suggested value and Approve saves the task", async ({ browser, request }) => {
  await boardB1(request);
  setReply(R1);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, I1);
  const group = groupOf(page);
  await expect(group).toBeVisible();
  await expect(group).toContainText("Renew the domain");
  for (const label of ["Description", "Priority", "Points", "Due date", "Tags", "Checklist"]) {
    await expect(valueOf(group, label)).toContainText("Suggested");
  }
  await expect(group.getByText("Suggested", { exact: true })).toHaveCount(6);
  await expect(valueOf(group, "Priority")).toContainText("Medium");
  await expect(valueOf(group, "Points")).toContainText("2");
  await expect(valueOf(group, "Due date")).toContainText("18 Dec 2026");
  await expect(valueOf(group, "Tags")).toContainText("admin");
  await expect(valueOf(group, "Tags")).not.toContainText("domains");
  for (const step of STEPS) {
    const box = group.getByRole("checkbox", { name: step });
    await expect(box).toBeDisabled();
    await expect(box).not.toBeChecked();
  }
  expect(await tasksList(request)).toEqual({ tasks: [] });
  await group.getByRole("button", { name: "Approve" }).click();
  await expect(logOf(page)).toContainText("Task added to the Tasks board.");
  type Stored = { id: string; title: string; description: string; priority: string; points: number; dueDate: string };
  const tasks = ((await ownerGet(request, TASKS)).json as { tasks: Stored[] }).tasks;
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({ title: "Renew the domain", description: DESC, priority: "medium", points: 2, dueDate: "2026-12-18" });
  const items = ((await ownerGet(request, CHECKLIST)).json as { items: { taskId: string; text: string }[] }).items.filter(
    (i) => i.taskId === tasks[0].id,
  );
  expect(items.map((i) => i.text).sort()).toEqual([...STEPS].sort());
  const tj = (await ownerGet(request, TAGS)).json as { tags: { id: string; name: string }[]; links: { taskId: string; tagId: string }[] };
  const linked = tj.links.filter((l) => l.taskId === tasks[0].id).map((l) => tj.tags.find((t) => t.id === l.tagId)?.name);
  expect(linked).toEqual(["admin"]);
  expect(tj.tags.map((t) => t.name)).toEqual(["admin", "infra"]);
  await close();
});

test("E2E-06: a follow-up replaces the card and marks only what the owner did not state", async ({ browser, request }) => {
  await boardB1(request);
  setReply(R1);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, I1);
  await expect(groupOf(page)).toHaveCount(1);
  setReply({ ...R1, priority: "urgent", checklist: [] });
  await sendInstruction(page, "make it urgent and drop the checklist");
  await expect(groupOf(page)).toHaveCount(2);
  const first = groupOf(page).first();
  const last = groupOf(page).last();
  await expect(first).toContainText("Replaced");
  await expect(valueOf(last, "Priority")).toContainText("Urgent");
  await expect(valueOf(last, "Priority")).not.toContainText("Suggested");
  await expect(last.locator("dt", { hasText: /^Checklist$/ })).toHaveCount(0);
  await expect(valueOf(last, "Description")).toContainText("Suggested");
  expect(await tasksList(request)).toEqual({ tasks: [] });
  await last.getByRole("button", { name: "Approve" }).click();
  await expect(logOf(page)).toContainText("Task added to the Tasks board.");
  const tasks = ((await ownerGet(request, TASKS)).json as { tasks: { id: string; priority: string }[] }).tasks;
  expect(tasks).toHaveLength(1);
  expect(tasks[0].priority).toBe("urgent");
  const items = ((await ownerGet(request, CHECKLIST)).json as { items: { taskId: string }[] }).items.filter((i) => i.taskId === tasks[0].id);
  expect(items).toEqual([]);
  await close();
});

test("E2E-13: [guard] an unavailable service shows the message and no card", async ({ browser, request }) => {
  await boardB1(request);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, I1);
  await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
  await expect(groupOf(page)).toHaveCount(0);
  expect(await tasksList(request)).toEqual({ tasks: [] });
  expect(await tagNames(request)).toEqual(["admin", "infra"]);
  await close();
});

test("E2E-17: the marks fit a 375 px phone", async ({ browser, request }) => {
  await boardB1(request);
  setReply({ ...R1, description: "Renew" + "x".repeat(120) });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, I1);
  const group = groupOf(page);
  await expect(group).toBeVisible();
  await group.scrollIntoViewIfNeeded();
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.inner);
  const marks = group.getByText("Suggested", { exact: true });
  await expect(marks).toHaveCount(6);
  for (const mark of [marks.first(), marks.last()]) {
    await expect(mark).toBeVisible();
    const box = (await mark.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  }
  await close();
});

test("E2E-18: a reload drops the card and saves nothing", async ({ browser, request }) => {
  await boardB1(request);
  setReply(R1);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, I1);
  await expect(groupOf(page)).toBeVisible();
  await expect(groupOf(page).getByText("Suggested", { exact: true })).toHaveCount(6);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(groupOf(page)).toHaveCount(0);
  expect(await tasksList(request)).toEqual({ tasks: [] });
  await close();
});

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

test("E2E-19: the word Suggested is written in the card parts only, and the layering holds", async () => {
  expect(commonAssistantViolations()).toEqual({});
  const holders = walk("src/app/components")
    .filter((f) => /\.(tsx?|css)$/.test(f))
    .filter((f) => fs.readFileSync(f, "utf8").includes("Suggested"))
    .map((f) => f.split(path.sep).join("/"))
    .sort();
  expect(holders).toContain("src/app/components/admin/AssistantCardParts.tsx");
  const allowed = ["src/app/components/admin/AssistantCardParts.tsx", "src/app/components/admin/panel.module.css"];
  expect(holders.filter((f) => !allowed.includes(f))).toEqual([]);
  const suggest = fs.readFileSync("src/lib/admin/assistantSuggest.ts", "utf8");
  expect(suggest).not.toContain("server-only");
  expect(suggest).not.toContain("@/lib/server");
  expect(fs.readFileSync("src/lib/server/assistantTaskSummary.ts", "utf8")).toContain("TASK_SUMMARY_LIMIT = 30");
});

test("E2E-20: the standing documents describe the summary and the mark", async () => {
  const phrase = "the title, priority, points and tags of the 30 most recently changed tasks";
  const claude = fs.readFileSync("CLAUDE.md", "utf8");
  expect(claude).toContain(phrase);
  expect(claude).toContain('marked "Suggested"');
  const reference = fs.readFileSync("Reference.md", "utf8");
  expect(reference).toContain("assistantSuggest.ts");
  expect(reference).toContain("assistantTaskSummary.ts");
  const lines = fs.readFileSync("docs/features/OVERVIEW.md", "utf8").split("\n");
  for (const n of ["14.", "19."]) {
    const line = lines.find((l) => l.startsWith(n));
    expect(line, n).toBeDefined();
    expect(line!).toContain(phrase);
  }
});

test("E2E-21: a task title cannot add a line to the summary", async ({ request }) => {
  await boardB1(request);
  const columnId = await firstColumn(request);
  const made = await ownerSend(request, "POST", TASKS, { columnId, title: "Line one Line two", description: "", priority: "medium", dueDate: null });
  expect(made.status).toBe(200);
  // The route refuses a line break in a title, so write it straight into the stand-in file.
  const content = readDbFile();
  const rewrite = (node: unknown): number => {
    let n = 0;
    if (Array.isArray(node)) {
      for (const item of node) n += rewrite(item);
    } else if (node && typeof node === "object") {
      const o = node as Record<string, unknown>;
      if (o.title === "Line one Line two") {
        o.title = "Line one" + "\n\n  " + "Line two";
        n++;
      }
      for (const v of Object.values(o)) n += rewrite(v);
    }
    return n;
  };
  expect(rewrite(content)).toBeGreaterThan(0);
  writeDbFile(content);
  setReply(R1);
  const r = await ownerPost(request, { instruction: I1 });
  expect(r.status).toBe(200);
  const text = firstText();
  expect(text).toBe(
    "Today (Singapore): Friday 2026-12-11\nBoard tags: admin, infra\nColumns: To do, In progress, Done\nSprints: none\nRecent tasks:\n- Line one Line two | medium | none | none\n\nInstruction: " +
      I1,
  );
  expect(text.split("\n").filter((l) => l.startsWith("- "))).toHaveLength(1);
});
