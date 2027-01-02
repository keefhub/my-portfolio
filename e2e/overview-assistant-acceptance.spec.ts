import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { TASK_KINDS } from "../src/lib/admin/assistant";
import { ASSISTANT_FAMILIES } from "../src/lib/admin/assistantFamilies";
import { LIST_SECTIONS } from "../src/lib/admin/assistantListSections";

// Intent acceptance for the Overview assistant. Ids: §5.n = hard constraint n, §6.n = definition-of-done line n
// of docs/requirements/overview-assistant-intent.md. The answer service is the stand-in the slice specs use.
test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const PANEL = "/bright-warm-greenhouse/";
const ROUTE = "/api/admin/assistant/";
const TASKS = "/api/admin/tasks/";
const TAGS = "/api/admin/tasks/tags/";
const COLUMNS = "/api/admin/tasks/columns/";
const CERTS = "/api/admin/certifications/";
const POSTS = "/api/admin/blog-posts/";
const NOTES = "/api/admin/study-notes/";
const PUBLISH = "/api/admin/publish/";
const STATUS = "/api/admin/publish/status/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER: Claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const OTHER: Claims = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };
const EMOJI = /\p{Extended_Pictographic}/u;

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function readDbFile(): Record<string, unknown> {
  if (!fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.writeFileSync(DB_FILE, JSON.stringify({ taskTimeNow: "2026-12-11T02:00:00.000Z", taskFinishNow: "2026-12-11T02:00:00.000Z" }));
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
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
    .map((line) => JSON.parse(line) as { body: Record<string, unknown> });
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
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);
const ownerPost = (request: APIRequestContext, instruction: string): Promise<Reply> => ownerSend(request, "POST", ROUTE, { instruction });

// ---- fixtures: the scripted instructions and the stand-in replies they get ----
const TASK_REPLY = {
  kind: "task",
  title: "Finish the SIT checks",
  description: null,
  priority: "high",
  points: 3,
  due: { date: "2026-12-18" },
  tags: ["infra"],
  checklist: [],
  more: false,
};
const TASK_INSTR = "add a task to finish the SIT checks due 2026-12-18, high priority, 3 points, tag infra";
const CP = { name: "AWS Cloud Practitioner", icon: "/certs/aws-cp.png", url: "https://example.com/old" };
const SA = { name: "AWS Solutions Architect", icon: "/certs/aws.png", url: "https://example.com/aws-sa" };
const CERT_ADD_INSTR = "Add my AWS Solutions Architect cert, link https://example.com/aws-sa, badge /certs/aws.png";
const CERT_ADD = { kind: "cert-add", name: SA.name, link: SA.url, badge: SA.icon, leftOut: [] };
const CERT_EDIT_INSTR = "Change the link on my AWS Cloud Practitioner cert to https://example.com/new";
const CERT_EDIT = { kind: "cert-edit", target: CP.name, set: { link: "https://example.com/new" } };
const CERT_DEL_INSTR = "Delete my AWS Cloud Practitioner cert";
const CERT_DEL = { kind: "cert-delete", target: CP.name };
const POST_INSTR = "write a post titled SIT checks notes about what I verified before release, tag infra";
const POST_ADD = {
  kind: "post-add",
  title: "SIT checks notes",
  address: null,
  excerpt: "What I verified before release",
  tags: ["infra"],
  date: null,
  body: "What I verified before release.",
  leftOut: [],
};
const NOTE_INSTR = "add a note called Subnetting basics under course Networking: a /24 has 256 addresses, 254 of them usable";
const NOTE_ADD = { kind: "note-add", title: "Subnetting basics", course: "Networking", text: "A /24 has 256 addresses, 254 of them usable", leftOut: [] };
const TASK_DEL_INSTR = "delete the Renew the domain task";
const TASK_DEL = { kind: "delete", name: "Renew the domain" };

async function seedTask(request: APIRequestContext, title: string): Promise<string> {
  const cols = (await ownerSend(request, "GET", COLUMNS)).json as { columns: { id: string }[] };
  const r = await ownerSend(request, "POST", TASKS, {
    columnId: cols.columns[0].id,
    title,
    description: "",
    priority: "high",
    dueDate: "2026-12-20",
  });
  expect(r.status).toBe(200);
  return (r.json as { task: { id: string } }).task.id;
}
async function seedTag(request: APIRequestContext, name: string): Promise<void> {
  await ownerSend(request, "GET", COLUMNS);
  expect((await ownerSend(request, "POST", TAGS, { name, colour: 1 })).status).toBe(200);
}
async function seedCert(request: APIRequestContext, content: typeof CP, position: number): Promise<string> {
  const r = await ownerSend(request, "POST", CERTS, { position, content });
  expect(r.status).toBe(200);
  return String((r.json as { id: unknown }).id);
}
const tasksOf = async (request: APIRequestContext): Promise<{ id: string; title: string; priority: string; points: number | null; dueDate: string | null }[]> =>
  ((await ownerSend(request, "GET", TASKS)).json as { tasks: never[] }).tasks;
const certsOf = async (request: APIRequestContext): Promise<unknown> => (await ownerSend(request, "GET", CERTS)).json;
const postsOf = async (request: APIRequestContext): Promise<unknown> => (await ownerSend(request, "GET", POSTS)).json;
const notesOf = async (request: APIRequestContext): Promise<unknown> => (await ownerSend(request, "GET", NOTES)).json;
async function everything(request: APIRequestContext): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const url of [TASKS, TAGS, CERTS, POSTS, NOTES, STATUS]) out.push((await ownerSend(request, "GET", url)).json);
  return out;
}

type Recorded = { method: string; path: string; host: string; body: string | null };
async function ownerPage(browser: Browser, viewport?: { width: number; height: number }) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname + u.search, host: u.host, body: r.postData() });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, base, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path.split("?")[0]);
async function publishBaseline(request: APIRequestContext, visible: string): Promise<void> {
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => (await visitorText(request)).includes(visible), { timeout: 90000 }).toBe(true);
}
const menu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const visitorText = async (request: APIRequestContext, url = "/"): Promise<string> =>
  (await (await request.get(url)).text())
    .replace(/<lastBuildDate>[^<]*<\/lastBuildDate>/g, "")
    .replace(/<lastmod>[^<]*<\/lastmod>/g, "");

test.beforeEach(() => reset());

// ------------------------------------------------------------------ §6 definition of done

test("E2E-ACC-01: a typed task instruction shows the proposed task and, after Approve, the Tasks board holds exactly those values (§6.1)", async ({ browser, request }) => {
  await seedTag(request, "infra");
  setReply(TASK_REPLY);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, TASK_INSTR);
  const card = grp(page, "Proposed task");
  await expect(card).toBeVisible();
  for (const t of ["Finish the SIT checks", "18 Dec 2026", "High", "3", "infra"]) await expect(card).toContainText(t);
  expect(await tasksOf(request)).toEqual([]);
  await btn(card, "Approve").click();
  await expect(card).toContainText("Added");
  const made = (await tasksOf(request)).filter((t) => t.title === "Finish the SIT checks");
  expect(made).toHaveLength(1);
  expect([made[0].priority, made[0].points, made[0].dueDate]).toEqual(["high", 3, "2026-12-18"]);
  const links = ((await ownerSend(request, "GET", TAGS)).json as { tags: { id: string; name: string }[]; links: { taskId: string; tagId: string }[] });
  const infra = links.tags.find((t) => t.name === "infra")!;
  expect(links.links).toContainEqual({ taskId: made[0].id, tagId: infra.id });
  await menu(page).getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(page.getByText("Finish the SIT checks").first()).toBeVisible();
  await close();
});

test("E2E-ACC-02: an added certification is in the panel's Certifications list and not on the public site until Publish (§6.2)", async ({ browser, request }) => {
  test.setTimeout(180000);
  await seedCert(request, CP, 0);
  await publishBaseline(request, "AWS Cloud Practitioner");
  setReply(CERT_ADD);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, CERT_ADD_INSTR);
  const card = grp(page, "Proposed certification");
  await expect(card).toBeVisible();
  await expect(card).toContainText("AWS Solutions Architect");
  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  await menu(page).getByRole("button", { name: "Certifications", exact: true }).click();
  await expect(page.getByText("AWS Solutions Architect").first()).toBeVisible();
  expect(await visitorText(request)).not.toContain("AWS Solutions Architect");
  // the contrast: the same page does show it once the owner presses Publish
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => (await visitorText(request)).includes("AWS Solutions Architect"), { timeout: 90000 }).toBe(true);
  await close();
});

const PROJ_OLD = "A Raspberry Pi that logs soil moisture.";
const PROJ_NEW = "A Raspberry Pi that logs soil moisture and also sends a text alert when soil is dry.";
const PROJ_ENTRY = { title: "Greenhouse Monitor", shortDesc: PROJ_OLD, description: ["Runs on a Pi."], tech: ["Python", "SQLite"], github: "", demo: "" };
const PROJ_EDIT_INSTR = "reword the Greenhouse Monitor description to say it also sends a text alert when soil is dry";
const PROJ_EDIT = { kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set: { description: PROJ_NEW }, leftOut: [] };
const PROJECTS = "/api/admin/projects/";
const HISTORY = "/api/admin/history/";

test("E2E-ACC-03: a description change shows old and new, saves the new text and keeps a saved version of the old (§6.3)", async ({ browser, request }) => {
  const made = await ownerSend(request, "POST", PROJECTS, { position: 0, content: PROJ_ENTRY });
  expect(made.status).toBe(200);
  const id = String((made.json as { id: unknown }).id);
  setReply(PROJ_EDIT);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, PROJ_EDIT_INSTR);
  const card = grp(page, "Proposed project change");
  await expect(card).toBeVisible();
  const field = card.getByRole("group", { name: "Short description", exact: true });
  await expect(field).toContainText("Before: " + PROJ_OLD);
  await expect(field).toContainText("After: " + PROJ_NEW);
  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  const stored = async (): Promise<string> =>
    ((await ownerSend(request, "GET", PROJECTS)).json as { entries: { id: string; content: { shortDesc: string } }[] }).entries.find((e) => e.id === id)!.content.shortDesc;
  expect(await stored()).toBe(PROJ_NEW);
  // the old text is in the saved versions: read them through the history route, restore the previous one and read the entry back
  const hist = (await ownerSend(request, "GET", HISTORY + "?section=projects&id=" + id)).json as { versions: { id: string; current: boolean }[] };
  expect(hist.versions).toHaveLength(2);
  expect(hist.versions[0].current).toBe(true);
  const restore = await ownerSend(request, "POST", HISTORY, { section: "projects", id, versionId: hist.versions[1].id });
  expect(restore.status).toBe(200);
  expect(await stored()).toBe(PROJ_OLD);
  await close();
});

test("E2E-ACC-03b: a certification link change shows old and new, saves the new link and keeps the old in the saved versions (§6.3, extra)", async ({ browser, request }) => {
  const id = await seedCert(request, CP, 0);
  setReply(CERT_EDIT);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, CERT_EDIT_INSTR);
  const card = grp(page, "Proposed certification change");
  await expect(card).toBeVisible();
  await expect(card.getByRole("group", { name: "Link", exact: true })).toContainText("Before: https://example.com/old");
  await expect(card.getByRole("group", { name: "Link", exact: true })).toContainText("After: https://example.com/new");
  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  const list = (await certsOf(request)) as { entries: { id: string; content: typeof CP }[] };
  expect(list.entries[0].content.url).toBe("https://example.com/new");
  const hist = (await ownerSend(request, "GET", HISTORY + "?section=certifications&id=" + id)).json as { versions: { id: string }[] };
  expect(hist.versions).toHaveLength(2);
  const restore = await ownerSend(request, "POST", HISTORY, { section: "certifications", id, versionId: hist.versions[1].id });
  expect(restore.status).toBe(200);
  const back = (await certsOf(request)) as { entries: { content: typeof CP }[] };
  expect(back.entries[0].content.url).toBe("https://example.com/old");
  await close();
});

test("E2E-ACC-04: Reject leaves every entry unchanged for a task, a certification, a post and a note (§6.4)", async ({ browser, request }) => {
  await seedCert(request, CP, 0);
  await seedTag(request, "infra");
  const before = await everything(request);
  const { page, requests, close } = await ownerPage(browser);
  const cases: [unknown, string, string][] = [
    [TASK_REPLY, TASK_INSTR, "Proposed task"],
    [CERT_EDIT, CERT_EDIT_INSTR, "Proposed certification change"],
    [POST_ADD, POST_INSTR, "Proposed post"],
    [NOTE_ADD, NOTE_INSTR, "Proposed note"],
  ];
  for (const [reply, instruction, name] of cases) {
    setReply(reply);
    await sendInstruction(page, instruction);
    const card = grp(page, name);
    await expect(card).toBeVisible();
    await btn(card, "Reject").click();
    await expect(card).toContainText("Rejected");
    await expect(btn(card, "Approve")).toBeDisabled();
  }
  expect(await everything(request)).toEqual(before);
  expect(writes(requests)).toEqual([1, 2, 3, 4].map(() => "POST " + ROUTE));
  await close();
});

test("E2E-ACC-05: a task deletion shows the named task, deletes only after Confirm delete and not when cancelled (§6.5)", async ({ browser, request }) => {
  const id = await seedTask(request, "Renew the domain");
  setReply(TASK_DEL);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, TASK_DEL_INSTR);
  let card = grp(page, "Proposed deletion");
  await expect(card).toContainText('Delete the task "Renew the domain"');
  await btn(card, "Cancel").click();
  await expect(card).toContainText("Cancelled");
  expect((await tasksOf(request)).map((t) => t.title)).toEqual(["Renew the domain"]);
  await sendInstruction(page, TASK_DEL_INSTR);
  await expect(grp(page, "Proposed deletion")).toHaveCount(2);
  card = grp(page, "Proposed deletion").last();
  await expect(card).toContainText('Delete the task "Renew the domain"');
  expect((await tasksOf(request)).length).toBe(1);
  await btn(card, "Confirm delete").click();
  await expect(card).toContainText("Deleted");
  expect(await tasksOf(request)).toEqual([]);
  expect(writes(requests).filter((w) => w.startsWith("DELETE"))).toEqual(["DELETE " + TASKS]);
  expect(requests.filter((r) => r.method === "DELETE").map((r) => r.path)).toEqual([TASKS + "?id=" + id]);
  await close();
});

test("E2E-ACC-06: a post made through the assistant is a draft and is not on /blog/ before or after the assistant saves it (§6.6)", async ({ browser, request }) => {
  setReply(POST_ADD);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, POST_INSTR);
  const card = grp(page, "Proposed post");
  await expect(card).toBeVisible();
  await expect(card.getByRole("group", { name: "Status", exact: true })).toContainText("Draft");
  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  const entries = (await postsOf(request)) as { entries: { content: { title: string; draft: boolean } }[] };
  expect(entries.entries).toHaveLength(1);
  expect(entries.entries[0].content).toMatchObject({ title: "SIT checks notes", draft: true });
  expect(await visitorText(request, "/blog/")).not.toContain("SIT checks notes");
  await close();
});

test("E2E-ACC-07: a study note made through the assistant appears in the Knowledge base under its course (§6.7)", async ({ browser, request }) => {
  test.setTimeout(120000);
  setReply(NOTE_ADD);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, NOTE_INSTR);
  const card = grp(page, "Proposed note");
  await expect(card).toBeVisible();
  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  await menu(page).getByRole("button", { name: "Knowledge base", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Networking" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Subnetting basics", exact: true }).first()).toBeVisible();
  const list = (await notesOf(request)) as { notes: { title: string; course: string }[] };
  expect(list.notes.map((n) => [n.title, n.course])).toEqual([["Subnetting basics", "Networking"]]);
  await close();
});

const FAMILIES: [string, unknown][] = [
  [TASK_INSTR, TASK_REPLY],
  [CERT_ADD_INSTR, CERT_ADD],
  [CERT_DEL_INSTR, CERT_DEL],
  [POST_INSTR, POST_ADD],
  [NOTE_INSTR, NOTE_ADD],
];

test("E2E-ACC-08: a signed-out or non-owner request to the assistant route is refused and nothing is sent to Anthropic (§6.8)", async ({ request }) => {
  await seedCert(request, CP, 0);
  for (const [instruction, reply] of FAMILIES) {
    setReply(reply);
    const none = await send(request, null, "POST", ROUTE, { instruction });
    expect(none.status).toBe(401);
    expect(none.json).toEqual({ error: "not-signed-in" });
    const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction });
    expect(other.status).toBe(403);
    expect(other.json).toEqual({ error: "not-allowed" });
  }
  expect(received()).toHaveLength(0);
  // contrast: the owner's identical request does reach the answer service
  setReply(TASK_REPLY);
  expect((await ownerPost(request, TASK_INSTR)).status).toBe(200);
  expect(received()).toHaveLength(1);
});

test("E2E-ACC-09: with the answer service unavailable the chat shows a plain message and nothing changes (§6.9)", async ({ browser, request }) => {
  await seedCert(request, CP, 0);
  const before = await everything(request);
  const { page, requests, close } = await ownerPage(browser);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  await sendInstruction(page, TASK_INSTR);
  await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
  fs.rmSync(path.join(ANSWER_DIR, "down"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "1");
  await sendInstruction(page, CERT_ADD_INSTR);
  await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
  for (const name of ["Proposed task", "Proposed certification"]) await expect(grp(page, name)).toHaveCount(0);
  expect(await everything(request)).toEqual(before);
  expect(writes(requests)).toEqual(["POST " + ROUTE, "POST " + ROUTE]);
  await close();
});

test("E2E-ACC-10: the proposals for the scripted instructions hold no emoji and nothing beyond what was typed (§6.10)", async ({ browser, request }) => {
  await seedCert(request, CP, 0);
  const { page, close } = await ownerPage(browser);
  const cards: [string, unknown, string][] = [
    [TASK_INSTR, TASK_REPLY, "Proposed task"],
    [CERT_ADD_INSTR, CERT_ADD, "Proposed certification"],
    [POST_INSTR, POST_ADD, "Proposed post"],
    [NOTE_INSTR, NOTE_ADD, "Proposed note"],
  ];
  for (const [instruction, reply, name] of cards) {
    setReply(reply);
    await sendInstruction(page, instruction);
    const card = grp(page, name);
    await expect(card).toBeVisible();
    expect(await card.innerText(), name).not.toMatch(EMOJI);
  }
  expect(await logOf(page).innerText()).not.toMatch(EMOJI);
  // the only fields shown for the task are the ones the instruction gave
  const taskText = await grp(page, "Proposed task").innerText();
  for (const t of ["Description", "Checklist"]) expect(taskText).not.toContain(t);
  // contrast: a reply that adds an emoji the owner never typed is refused with no card
  reset();
  setReply({ ...TASK_REPLY, title: "Finish the SIT checks \u2705" });
  const r = await ownerPost(request, TASK_INSTR);
  expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ kind: "message", reason: "unclear" });
  expect(r.json).not.toHaveProperty("proposal");
  await close();
});

// ------------------------------------------------------------------ §5 hard constraints

test("E2E-ACC-11: the route and every family refuse a non-owner and read nothing, and the route takes no other method (§5.1)", async ({ request }) => {
  await seedCert(request, CP, 0);
  const before = await everything(request);
  for (const [instruction, reply] of FAMILIES) {
    setReply(reply);
    for (const claims of [null, OTHER]) {
      const r = await send(request, claims === null ? null : await cookieOf(claims), "POST", ROUTE, { instruction });
      expect([401, 403]).toContain(r.status);
      expect(r.json).not.toHaveProperty("proposal");
      expect(r.json).not.toHaveProperty("kind");
    }
  }
  // a malformed body from a stranger is still refused before it is read
  const bad = await send(request, null, "POST", ROUTE, "not json");
  expect(bad.status).toBe(401);
  for (const method of ["GET", "PUT", "DELETE"]) {
    const r = await send(request, null, method, ROUTE);
    expect([401, 403, 404, 405]).toContain(r.status);
  }
  expect(received()).toHaveLength(0);
  expect(await everything(request)).toEqual(before);
  // the panel itself shows a signed-out visitor no chat
  const res = await request.get(PANEL, { maxRedirects: 0 });
  expect(await res.text()).not.toContain("Assistant chat");
});

test("E2E-ACC-12: no entry is created or changed by sending an instruction, only by pressing Approve (§5.2)", async ({ browser, request }) => {
  await seedCert(request, CP, 0);
  await seedTag(request, "infra");
  const before = await everything(request);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  const cards: [string, unknown, string][] = [
    [TASK_INSTR, TASK_REPLY, "Proposed task"],
    [CERT_ADD_INSTR, CERT_ADD, "Proposed certification"],
    [CERT_EDIT_INSTR, CERT_EDIT, "Proposed certification change"],
    [POST_INSTR, POST_ADD, "Proposed post"],
    [NOTE_INSTR, NOTE_ADD, "Proposed note"],
  ];
  for (const [instruction, reply, name] of cards) {
    setReply(reply);
    await sendInstruction(page, instruction);
    await expect(grp(page, name)).toBeVisible();
  }
  await page.waitForTimeout(1000);
  expect(await everything(request)).toEqual(before);
  expect(writes(requests.slice(mark))).toEqual(cards.map(() => "POST " + ROUTE));
  // contrast: pressing Approve on one exact card changes exactly that entry
  await btn(grp(page, "Proposed note"), "Approve").click();
  await expect(grp(page, "Proposed note")).toContainText("Saved");
  expect(JSON.stringify(await notesOf(request))).toContain("Subnetting basics");
  expect(await tasksOf(request)).toEqual([]);
  expect(JSON.stringify(await certsOf(request))).not.toContain("AWS Solutions Architect");
  expect(JSON.stringify(await postsOf(request))).not.toContain("SIT checks notes");
  await close();
});

test("E2E-ACC-13: a deletion needs a second confirmation of the named item for a task and a certification (§5.3)", async ({ browser, request }) => {
  const cid = await seedCert(request, CP, 0);
  await seedTask(request, "Renew the domain");
  const { page, requests, close } = await ownerPage(browser);
  // certification: Approve only asks, Confirm delete deletes
  setReply(CERT_DEL);
  await sendInstruction(page, CERT_DEL_INSTR);
  const cert = grp(page, "Proposed certification deletion");
  await expect(cert).toContainText('Delete the certification "AWS Cloud Practitioner"');
  await btn(cert, "Approve").click();
  const confirm = cert.getByRole("group", { name: "Confirm deletion", exact: true });
  await expect(confirm).toContainText('Delete "AWS Cloud Practitioner"? This cannot be undone.');
  expect(((await certsOf(request)) as { entries: unknown[] }).entries).toHaveLength(1);
  expect(writes(requests).filter((w) => w.startsWith("DELETE"))).toEqual([]);
  await btn(confirm, "Cancel").click();
  await expect(cert).toContainText("Cancelled");
  expect(((await certsOf(request)) as { entries: unknown[] }).entries).toHaveLength(1);
  expect(writes(requests).filter((w) => w.startsWith("DELETE"))).toEqual([]);
  // task: there is no Approve at all, only Confirm delete
  setReply(TASK_DEL);
  await sendInstruction(page, TASK_DEL_INSTR);
  const task = grp(page, "Proposed deletion");
  await expect(task.getByRole("button", { name: "Approve" })).toHaveCount(0);
  expect(await tasksOf(request)).toHaveLength(1);
  // contrast: confirming the certification really deletes it, once
  setReply(CERT_DEL);
  await sendInstruction(page, CERT_DEL_INSTR);
  await expect(grp(page, "Proposed certification deletion")).toHaveCount(2);
  const again = grp(page, "Proposed certification deletion").last();
  await expect(btn(again, "Approve")).toBeEnabled();
  await btn(again, "Approve").click();
  await btn(again.getByRole("group", { name: "Confirm deletion", exact: true }), "Confirm delete").click();
  await expect(again).toContainText("Deleted");
  expect(((await certsOf(request)) as { entries: unknown[] }).entries).toHaveLength(0);
  expect(requests.filter((r) => r.method === "DELETE").map((r) => r.path)).toEqual([CERTS + "?id=" + cid]);
  await close();
});

test("E2E-ACC-14: the assistant never publishes and the public pages stay as they were until Publish is pressed (§5.4)", async ({ browser, request }) => {
  test.setTimeout(180000);
  const status = (await ownerSend(request, "GET", STATUS)).json;
  const cp = await seedCert(request, CP, 0);
  await publishBaseline(request, "AWS Cloud Practitioner");
  const publishedBefore = (await ownerSend(request, "GET", STATUS)).json as { lastPublished?: unknown };
  const publicBefore = [await visitorText(request), await visitorText(request, "/blog/"), await visitorText(request, "/rss.xml"), await visitorText(request, "/sitemap.xml")];
  const { page, requests, close } = await ownerPage(browser);
  const cards: [string, unknown, string][] = [
    [TASK_INSTR, TASK_REPLY, "Proposed task"],
    [CERT_ADD_INSTR, CERT_ADD, "Proposed certification"],
    [CERT_EDIT_INSTR, CERT_EDIT, "Proposed certification change"],
    [POST_INSTR, POST_ADD, "Proposed post"],
    [NOTE_INSTR, NOTE_ADD, "Proposed note"],
  ];
  await seedTag(request, "infra");
  for (const [instruction, reply, name] of cards) {
    setReply(reply);
    await sendInstruction(page, instruction);
    const card = grp(page, name);
    await expect(card).toBeVisible();
    await btn(card, "Approve").click();
    await expect(card).toContainText(/Saved|Added/);
  }
  // an instruction to publish is a plain refusal
  setReply({ kind: "cannot" });
  await sendInstruction(page, "publish the site now");
  await expect(logOf(page)).toContainText("The assistant cannot do that yet.");
  expect(requests.filter((r) => r.path.startsWith(PUBLISH) && r.method !== "GET")).toEqual([]);
  expect(((await ownerSend(request, "GET", STATUS)).json as { lastPublished?: unknown }).lastPublished).toEqual(publishedBefore.lastPublished);
  expect(status).toBeTruthy();
  const publicAfter = [await visitorText(request), await visitorText(request, "/blog/"), await visitorText(request, "/rss.xml"), await visitorText(request, "/sitemap.xml")];
  expect(publicAfter).toEqual(publicBefore);
  for (const text of publicAfter) for (const n of ["SIT checks notes", "AWS Solutions Architect", "https://example.com/new"]) expect(text).not.toContain(n);
  expect(cp).toBeTruthy();
  await close();
});

test("E2E-ACC-15: every save goes through the section's existing owner-only route and its rules still refuse bad values (§5.5)", async ({ browser, request }) => {
  await seedCert(request, CP, 0);
  await seedTag(request, "infra");
  const { page, requests, close } = await ownerPage(browser);
  const allowed = [TASKS, TAGS, CERTS, POSTS, NOTES, "/api/admin/study-notes/searching/", ROUTE];
  const cards: [string, unknown, string][] = [
    [TASK_INSTR, TASK_REPLY, "Proposed task"],
    [CERT_ADD_INSTR, CERT_ADD, "Proposed certification"],
    [POST_INSTR, POST_ADD, "Proposed post"],
    [NOTE_INSTR, NOTE_ADD, "Proposed note"],
  ];
  for (const [instruction, reply, name] of cards) {
    setReply(reply);
    await sendInstruction(page, instruction);
    const card = grp(page, name);
    await btn(card, "Approve").click();
    await expect(card).toContainText(/Saved|Added/);
  }
  const wrote = writes(requests);
  expect(wrote.length).toBeGreaterThan(4);
  for (const w of wrote) expect(allowed, w).toContain(w.split(" ")[1]);
  // the browser reached the stores only through the section routes: each save is a POST to the section's own address
  for (const target of [TASKS, CERTS, POSTS, NOTES]) expect(wrote).toContain("POST " + target);
  // the route itself saves nothing: the same instruction sent straight to it leaves every list as it was
  const before = await everything(request);
  setReply({ ...TASK_REPLY, title: "Second task" });
  expect((await ownerPost(request, TASK_INSTR)).status).toBe(200);
  expect(await everything(request)).toEqual(before);
  // the existing rules still apply: a task rule break never becomes a card, and a certification with a bad link is marked
  setReply({ ...TASK_REPLY, points: 5000 });
  const rule = await ownerPost(request, "add a task to finish the SIT checks, 5000 points");
  expect(rule.json).toMatchObject({ kind: "message", reason: "rule" });
  setReply({ ...CERT_ADD, link: "http://example.com/x" });
  const cert = await ownerPost(request, "Add my AWS Solutions Architect cert, link http://example.com/x, badge /certs/aws.png");
  expect((cert.json as { proposal: { problems: Record<string, string> } }).proposal.problems).toHaveProperty("url");
  await close();
});

test("E2E-ACC-16: only Anthropic receives the instruction, and the key is never in a browser response, page or built file (§5.6)", async ({ browser, request }) => {
  await seedTag(request, "infra");
  await seedTask(request, "Existing secret task");
  setReply(TASK_REPLY);
  const { page, requests, base, close } = await ownerPage(browser);
  const bodies: string[] = [];
  page.on("response", async (res) => {
    try {
      bodies.push(await res.text());
    } catch {
      // no readable body
    }
  });
  await sendInstruction(page, TASK_INSTR);
  const card = grp(page, "Proposed task");
  await btn(card, "Approve").click();
  await expect(card).toContainText("Added");
  const key = setting("ANTHROPIC_API_KEY");
  expect(key).not.toBe("");
  const html = await page.content();
  for (const body of [...bodies, html, await page.evaluate(() => document.body.innerText)]) {
    expect(body).not.toContain(key);
    expect(body).not.toContain(ANSWER_DIR);
  }
  // the browser talked to its own origin only; the model is called by the server alone
  const origin = new URL(base).host;
  expect(requests.filter((r) => r.host !== origin).map((r) => r.host)).toEqual([]);
  const sentBody = JSON.stringify(requests.map((r) => r.body ?? ""));
  expect(sentBody).not.toContain(key);
  // what Anthropic got: the instruction, the board's tag names and the recent tasks' titles
  const got = received();
  expect(got).toHaveLength(1);
  const all = JSON.stringify(got[0].body);
  expect(all).toContain(TASK_INSTR);
  expect(all).toContain("Existing secret task | ");
  expect(all).not.toContain(key);
  // no built browser file carries the key setting, the model name or the service address
  const root = path.join(process.cwd(), ".next", "static");
  expect(fs.existsSync(root)).toBe(true);
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of walk(root)) {
    const text = fs.readFileSync(file, "latin1");
    for (const needle of ["claude-sonnet", "ANTHROPIC_API_KEY", "api.anthropic.com", "x-api-key"]) {
      expect(text.includes(needle), file + " contains " + needle).toBe(false);
    }
  }
  await close();
});

test("E2E-ACC-17: images, Ask chats, usage counts, reminders and settings cannot be changed from the chat (§5.7)", async ({ browser, request }) => {
  const READS = ["/api/admin/images/", NOTES + "chats/", NOTES + "usage/", "/api/admin/reminders/", PUBLISH + "status/"];
  const snap = async (): Promise<unknown[]> => {
    const out: unknown[] = [];
    for (const u of READS) out.push((await ownerSend(request, "GET", u)).json);
    return out;
  };
  const before = await snap();
  const { page, requests, close } = await ownerPage(browser);
  const asks = [
    "replace the profile photo",
    "delete the picture from the image library",
    "delete my last Ask chat",
    "reset the usage counts",
    "turn off the task reminders",
    "change the sign-in settings",
  ];
  for (const instruction of asks) {
    setReply({ kind: "cannot" });
    await sendInstruction(page, instruction);
    await expect(logOf(page)).toContainText("The assistant cannot do that yet.");
  }
  // a reply that names a kind outside the allowed sections is refused too, never shown as a card
  for (const kind of ["image-delete", "chat-delete", "usage-reset", "reminder-off", "publish", "settings"]) {
    setReply({ kind, target: "anything" });
    const r = await ownerPost(request, "do something to " + kind);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ kind: "message" });
    expect(r.json).not.toHaveProperty("proposal");
  }
  for (const name of ["Proposed task", "Proposed change", "Proposed deletion", "Proposed certification"]) await expect(grp(page, name)).toHaveCount(0);
  expect(writes(requests)).toEqual(asks.map(() => "POST " + ROUTE));
  expect(await snap()).toEqual(before);
  await close();
});

test("E2E-ACC-18: an unavailable service or an unusable answer saves nothing and shows a plain message (§5.8)", async ({ request }) => {
  await seedCert(request, CP, 0);
  const before = await everything(request);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  for (const [instruction] of FAMILIES) {
    const r = await ownerPost(request, instruction);
    expect(r.status).toBe(503);
    expect(r.json).toEqual({ error: "unavailable" });
  }
  fs.rmSync(path.join(ANSWER_DIR, "down"));
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "1");
  expect((await ownerPost(request, TASK_INSTR)).status).toBe(503);
  fs.rmSync(path.join(ANSWER_DIR, "unset"));
  for (const bad of ["Sure, done!", "[]", '{"kind":"task"}', '{"kind":"cert-add","name":5}', '{"kind":"post-add"}', '{"kind":"note-add","title":1}']) {
    setReply(bad);
    for (const [instruction] of FAMILIES) {
      const r = await ownerPost(request, instruction);
      expect(r.status, bad).toBe(200);
      expect((r.json as { text: string }).text, bad).toContain("Nothing was changed");
      expect(r.json).not.toHaveProperty("proposal");
    }
  }
  expect(await everything(request)).toEqual(before);
});

test("E2E-ACC-19: no public page, feed, sitemap or public script carries the assistant (§5.9)", async ({ request }) => {
  const key = ANSWER_DIR;
  expect(key).not.toBe("");
  const needles = ["/api/admin/assistant", "Proposed task", "Assistant chat", "claude-sonnet", key];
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
      expect(srcs.length).toBeGreaterThan(0);
      for (const src of srcs) {
        const script = await request.get(src);
        expect(script.status(), src).toBe(200);
        check(src, await script.text());
      }
    }
  }
});

test("E2E-ACC-20: the model's instruction text names every reply kind and every list section the assistant reads", async () => {
  const answer = fs.readFileSync(path.join(process.cwd(), "src/lib/server/answer.ts"), "utf8");
  const start = answer.indexOf("const ASSISTANT_SYSTEM_TEXT =");
  const end = answer.indexOf('";\n', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const text = answer.slice(start, end);

  const kinds = [...new Set([...ASSISTANT_FAMILIES.flatMap((family) => Object.keys((family as unknown as { facts: object }).facts)), ...TASK_KINDS])];
  expect(kinds.length).toBeGreaterThan(10);
  for (const kind of kinds) expect(text, "kind " + kind).toContain('\\"kind\\":\\"' + kind + '\\"');
  expect(LIST_SECTIONS.length).toBeGreaterThan(0);
  for (const section of LIST_SECTIONS) expect(text, "section " + section).toContain(section);
});
