import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SEARCH_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const NOTES = "/api/admin/study-notes/";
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
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  expect(SEARCH_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  setClock("2026-12-11T02:00:00.000Z");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  fs.mkdirSync(SEARCH_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
  for (const name of ["down", "unset", "received.jsonl"]) fs.rmSync(path.join(SEARCH_DIR, name), { force: true });
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}

type Reply = { status: number; text: string; json: unknown };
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
  return { status: res.status(), text, json };
}
const ownerPost = async (request: APIRequestContext, instruction: string): Promise<Reply> =>
  send(request, await cookieOf(OWNER), "POST", ROUTE, { instruction });
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);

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

type Note = { title: string; course: string; text: string };
const note = (title: string, course: string, text?: string): Note => ({ title, course, text: text ?? title + " text" });
async function seed(request: APIRequestContext, n: Note, parentId?: string): Promise<string> {
  const r = await ownerSend(request, "POST", NOTES, parentId === undefined ? { note: n } : { note: n, parentId });
  expect(r.status, "seed " + n.title).toBe(200);
  return (r.json as { id: string }).id;
}
async function listNotes(request: APIRequestContext): Promise<{ id: string; title: string; parentId: string | null }[]> {
  const r = await ownerSend(request, "GET", NOTES);
  return (r.json as { notes: { id: string; title: string; parentId: string | null }[] }).notes;
}
async function getNote(request: APIRequestContext, id: string): Promise<{ parentId: string | null }> {
  const r = await ownerSend(request, "GET", NOTES + "?id=" + id);
  return (r.json as { note: { parentId: string | null } }).note;
}
async function seedA(request: APIRequestContext): Promise<{ net: string; db: string }> {
  const net = await seed(request, note("Networking", "CCNA"));
  const db = await seed(request, note("Databases", "DB101"));
  return { net, db };
}
const addReply = (o: Record<string, unknown>) => ({
  kind: "note-add",
  title: "Subnet masks",
  course: null,
  text: "Subnet masks",
  mainTopic: "Networking",
  leftOut: [],
  ...o,
});
const editReply = (target: string, set: Record<string, unknown>) => ({ kind: "note-edit", target, targetCourse: null, set, append: null, leftOut: [] });
const POST1 = "Add a note on subnet masks under the Networking main topic";
const UNCLEAR = "The assistant could not prepare a note change from that. Nothing was changed. Try rewording it.";
type J = { [k: string]: J };

test.beforeEach(() => reset());

test("E2E-01: a new note under a named main topic", async ({ request }) => {
  const { net } = await seedA(request);
  setReply(addReply({}));
  const r = await ownerPost(request, POST1);
  expect(r.status).toBe(200);
  const j = r.json as J;
  expect(j.kind).toBe("note-add");
  expect(j.proposal.content).toEqual({ title: "Subnet masks", course: "CCNA", text: "Subnet masks" });
  expect(j.proposal.mainTopic).toEqual({ id: net, title: "Networking", course: "CCNA" });
  expect("placement" in j.proposal).toBe(false);
  expect(await listNotes(request)).toHaveLength(2);
});

test("E2E-02: the main topic's course wins over a typed course", async ({ request }) => {
  const { net } = await seedA(request);
  setReply(addReply({ course: "Security" }));
  const r = await ownerPost(request, POST1 + " in course Security");
  const j = r.json as J;
  expect(j.kind).toBe("note-add");
  expect(j.proposal.content.course).toBe("CCNA");
  expect(j.proposal.mainTopic).toEqual({ id: net, title: "Networking", course: "CCNA" });
});

const ASK2 = 'Which main topic do you mean: "Databases" (DB101) or "Networking" (CCNA)? Nothing was changed.';
test("E2E-03: a main topic that matches none is one question", async ({ request }) => {
  await seedA(request);
  setReply(addReply({ title: "Routing", text: "Routing", mainTopic: "Netwerking" }));
  const r = await ownerPost(request, "Add a note on routing under the Netwerking main topic");
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "ask", text: ASK2 });
  expect(await listNotes(request)).toHaveLength(2);
});

test("E2E-04: a sub topic is not offered as a main topic", async ({ request }) => {
  const { net } = await seedA(request);
  await seed(request, note("Routing", "CCNA"), net);
  setReply(addReply({ title: "Ports", text: "Ports", mainTopic: "Routing" }));
  const r = await ownerPost(request, "Add a note on ports under Routing");
  expect(r.json).toEqual({ kind: "message", reason: "ask", text: ASK2 });
});

test("E2E-05: no main topic exists", async ({ request }) => {
  setReply(addReply({ title: "Ports", text: "Ports" }));
  const r = await ownerPost(request, "Add a note on ports under Networking");
  expect(r.json).toEqual({
    kind: "message",
    reason: "ask",
    text: "You have no main topic yet, so a note cannot be placed under one. Nothing was changed.",
  });
});

async function seedTwoNetworking(request: APIRequestContext): Promise<void> {
  await seed(request, note("Networking basics", "Security"));
  await seed(request, note("Networking basics", "CCNA"));
}
const PORTS = "Add a note on ports under Networking basics";
const AMBIG = 'Which main topic do you mean: "Networking basics" (CCNA) or "Networking basics" (Security)? Nothing was changed.';
test("E2E-06: a main topic that fits two is the which-one question", async ({ request }) => {
  await seedTwoNetworking(request);
  setReply(addReply({ title: "Ports", text: "Ports", mainTopic: "Networking basics" }));
  const r = await ownerPost(request, PORTS);
  expect(r.json).toEqual({ kind: "message", reason: "ambiguous", text: AMBIG });
});

test("E2E-07: the owner's pick resolves the question without a model request", async ({ request }) => {
  await seedTwoNetworking(request);
  setReply(addReply({ title: "Ports", text: "Ports", mainTopic: "Networking basics" }));
  const first = await ownerPost(request, PORTS);
  expect((first.json as J).reason).toBe("ambiguous");
  const count = received().length;
  const r = await send(request, await cookieOf(OWNER), "POST", ROUTE, {
    instruction: "the Security one",
    turns: [{ instruction: PORTS, reply: JSON.stringify(addReply({ title: "Ports", text: "Ports", mainTopic: "Networking basics" })) }],
  });
  expect(r.status).toBe(200);
  const j = r.json as J;
  expect(j.kind).toBe("note-add");
  expect(j.proposal.mainTopic.course).toBe("Security");
  expect(j.proposal.content.course).toBe("Security");
  expect(received()).toHaveLength(count);
});

test("E2E-08: an existing note moved under a main topic", async ({ request }) => {
  const db = await seed(request, note("Databases", "DB101"));
  const net = await seed(request, note("Networking", "CCNA"));
  const idx = await seed(request, note("Indexes", "DB101", "Keys and pages"), db);
  setReply(editReply("Indexes", { mainTopic: "Networking" }));
  const r = await ownerPost(request, "Move the Indexes note under Networking");
  const j = r.json as J;
  expect(j.kind).toBe("note-edit");
  expect(j.edit.before).toMatchObject({ title: "Indexes", course: "DB101", text: "Keys and pages" });
  expect(j.edit.after).toMatchObject({ title: "Indexes", course: "CCNA", text: "Keys and pages" });
  expect(j.edit.move).toEqual({ before: { id: db, title: "Databases" }, after: { id: net, title: "Networking" } });
  expect("placement" in j.edit).toBe(false);
  expect((await getNote(request, idx)).parentId).toBe(db);
});

test("E2E-09: a main topic that holds sub topics cannot be moved under another", async ({ request }) => {
  const net = await seed(request, note("Networking", "CCNA"));
  const db = await seed(request, note("Databases", "DB101"));
  for (const t of ["Routing", "Switching", "Ports"]) await seed(request, note(t, "CCNA"), net);
  setReply(editReply("Networking", { mainTopic: "Databases" }));
  const r = await ownerPost(request, "Put the Networking note under Databases");
  const j = r.json as J;
  expect(j.kind).toBe("note-edit");
  expect(j.edit.placement).toBe("has-sub-topics");
  expect(j.edit.move.after).toEqual({ id: db, title: "Databases" });
  expect((await getNote(request, net)).parentId).toBeNull();
  expect((await listNotes(request)).filter((n) => n.parentId === net)).toHaveLength(3);
});

test("E2E-10: a main topic at the sub topic limit", async ({ request }) => {
  const { db } = await seedA(request);
  const subs: string[] = [];
  for (let i = 0; i < 50; i++) subs.push(await seed(request, note("Sub " + i, "DB101"), db));
  setReply(addReply({ title: "Views", text: "Views", mainTopic: "Databases" }));
  const r = await ownerPost(request, "Add a note on views under Databases");
  const j = r.json as J;
  expect(j.kind).toBe("note-add");
  expect(j.proposal.placement).toBe("sub-topic-limit");
  expect(j.proposal.mainTopic.title).toBe("Databases");
  const del = await ownerSend(request, "DELETE", NOTES + "?id=" + subs[0]);
  expect(del.status).toBe(200);
  const r2 = await ownerPost(request, "Add a note on views under Databases");
  const j2 = r2.json as J;
  expect(j2.kind).toBe("note-add");
  expect(j2.proposal.mainTopic.title).toBe("Databases");
  expect("placement" in j2.proposal).toBe(false);
});

test("E2E-11: a delete proposal carries the sub topic count", async ({ request }) => {
  const net = await seed(request, note("Networking", "CCNA"));
  await seed(request, note("Databases", "DB101"));
  for (const t of ["Routing", "Switching", "Ports"]) await seed(request, note(t, "CCNA"), net);
  setReply({ kind: "note-delete", target: "Networking", targetCourse: null });
  const a = (await ownerPost(request, "Delete the Networking note")).json as J;
  expect(a.kind).toBe("note-delete");
  expect(a.deletion.subTopics).toBe(3);
  expect(a.deletion.entryId).toBe(net);
  setReply({ kind: "note-delete", target: "Databases", targetCourse: null });
  const b = (await ownerPost(request, "Delete the Databases note")).json as J;
  expect(b.kind).toBe("note-delete");
  expect("subTopics" in b.deletion).toBe(false);
});

test("E2E-12: a main topic the owner did not write is unclear", async ({ request }) => {
  await seedA(request);
  setReply(addReply({ title: "Ports", text: "Ports", mainTopic: "Quantum" }));
  const r = await ownerPost(request, "Add a note on ports under Networking");
  expect(r.json).toEqual({ kind: "message", reason: "unclear", text: UNCLEAR });
});

test("E2E-13: stored titles never reach the model", async ({ request }) => {
  const { db } = await seedA(request);
  await seed(request, note("Zebra cache", "DB101"), db);
  fs.rmSync(RECEIVED(), { force: true });
  const i1 = "Add a note on routing under Networking";
  const i2 = "Add a note on routing under the Netwerking main topic";
  setReply(addReply({ title: "Routing", text: "Routing" }));
  const r1 = (await ownerPost(request, i1)).json as J;
  expect(r1.kind).toBe("note-add");
  expect(r1.proposal.mainTopic.title).toBe("Networking");
  setReply(addReply({ title: "Routing", text: "Routing", mainTopic: "Netwerking" }));
  const r2 = (await ownerPost(request, i2)).json as J;
  expect(r2.reason).toBe("ask");
  const got = received();
  expect(got).toHaveLength(2);
  for (const [k, entry] of got.entries()) {
    let sent = JSON.stringify(entry.body);
    expect(sent, "the instruction names the mainTopic key").toContain("mainTopic");
    for (const bad of ["Databases", "Zebra", "CCNA", "DB101", "parentId", "parent_id"]) expect(sent, bad).not.toContain(bad);
    for (const ins of [i1, i2]) sent = sent.split(JSON.stringify(ins).slice(1, -1)).join("");
    expect(sent, "request " + k).not.toContain("Networking");
  }
});

test("E2E-14 [guard]: replies without a main topic keep their earlier shapes", async ({ request }) => {
  const { db } = await seedA(request);
  await seed(request, note("Indexes", "DB101", "Keys"), db);
  setReply(addReply({ title: "Subnet masks", course: "Security", mainTopic: null }));
  const add = (await ownerPost(request, "Add a note on subnet masks in course Security")).json as J;
  expect(add.kind).toBe("note-add");
  expect("mainTopic" in add.proposal).toBe(false);
  expect("placement" in add.proposal).toBe(false);
  setReply(editReply("Indexes", { title: "Indexing" }));
  const edit = (await ownerPost(request, "Rename the Indexes note to Indexing")).json as J;
  expect(edit.kind).toBe("note-edit");
  expect("move" in edit.edit).toBe(false);
  expect("placement" in edit.edit).toBe(false);
  setReply({ kind: "note-delete", target: "Networking", targetCourse: null });
  const del = (await ownerPost(request, "Delete the Networking note")).json as J;
  expect(del.kind).toBe("note-delete");
  expect("subTopics" in del.deletion).toBe(false);
});

test("E2E-15 [guard]: a signed-out or other account is refused before the model", async ({ request }) => {
  await seedA(request);
  setReply(addReply({}));
  const none = await send(request, null, "POST", ROUTE, { instruction: POST1 });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: POST1 });
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(received()).toHaveLength(0);
});

// ---- Step 2: the cards, Approve, the move and the counted delete ----
type Recorded = { method: string; path: string; body: string | null };
async function ownerPage(browser: Browser, viewport?: { width: number; height: number }) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname + u.search, body: r.postData() });
  });
  await page.goto("/bright-warm-greenhouse/");
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const sub = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
async function openKnowledge(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Knowledge base", exact: true }).click();
}
const subList = (page: Page, main: string): Locator =>
  page.locator('section[aria-label="Knowledge base editor"]').getByRole("list", { name: "Sub topics of " + main, exact: true });
type Full = { id: string; title: string; course: string; parentId: string | null };
async function fullNote(request: APIRequestContext, id: string): Promise<Full> {
  const r = await ownerSend(request, "GET", NOTES + "?id=" + id);
  return (r.json as { note: Full }).note;
}
const PARENT_GONE = "The main topic no longer exists. The note was not saved.";
const MOVE1 = "Move the Indexes note under Networking";

async function addCard(browser: Browser, request: APIRequestContext) {
  const ids = await seedA(request);
  setReply(addReply({}));
  const o = await ownerPage(browser);
  await sendInstruction(o.page, POST1);
  const group = grp(o.page, "Proposed note");
  await expect(group).toBeVisible();
  return { ...o, ...ids, group };
}
async function moveCard(browser: Browser, request: APIRequestContext) {
  const db = await seed(request, note("Databases", "DB101"));
  const net = await seed(request, note("Networking", "CCNA"));
  const idx = await seed(request, note("Indexes", "DB101", "Keys and pages"), db);
  setReply(editReply("Indexes", { mainTopic: "Networking" }));
  const o = await ownerPage(browser);
  await sendInstruction(o.page, MOVE1);
  const group = grp(o.page, "Proposed note change");
  await expect(group).toBeVisible();
  return { ...o, db, net, idx, group };
}

test("E2E-16: a new note is added under the named main topic", async ({ browser, request }) => {
  test.setTimeout(120000);
  const { page, close, group, net } = await addCard(browser, request);
  await expect(sub(group, "Main topic")).toContainText("Networking");
  await expect(sub(group, "Course")).toContainText("CCNA");
  expect(await listNotes(request)).toHaveLength(2);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const added = (await listNotes(request)).find((n) => n.title === "Subnet masks");
  expect(added?.parentId).toBe(net);
  expect((await fullNote(request, added!.id)).course).toBe("CCNA");
  await openKnowledge(page);
  await expect(subList(page, "Networking").getByText("Subnet masks")).toBeVisible();
  await close();
});

test("E2E-17 [guard]: a main topic that matches none shows the question and no Approve", async ({ browser, request }) => {
  await seedA(request);
  setReply(addReply({ title: "Routing", text: "Routing", mainTopic: "Netwerking" }));
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "Add a note on routing under the Netwerking main topic");
  await expect(logOf(page)).toContainText(ASK2);
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  expect(await listNotes(request)).toHaveLength(2);
  await close();
});

test("E2E-18: an existing note is moved under a main topic", async ({ browser, request }) => {
  test.setTimeout(120000);
  const { page, close, group, db, idx } = await moveCard(browser, request);
  await expect(sub(group, "Main topic")).toContainText("Before: Databases");
  await expect(sub(group, "Main topic")).toContainText("After: Networking");
  expect((await fullNote(request, idx)).parentId).toBe(db);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  expect((await fullNote(request, idx)).course).toBe("CCNA");
  await openKnowledge(page);
  await expect(subList(page, "Networking").getByText("Indexes")).toBeVisible();
  await close();
});

test("E2E-19: a main topic that holds sub topics shows the marked line and Approve is off", async ({ browser, request }) => {
  const net = await seed(request, note("Networking", "CCNA"));
  await seed(request, note("Databases", "DB101"));
  for (const t of ["Routing", "Switching", "Ports"]) await seed(request, note(t, "CCNA"), net);
  setReply(editReply("Networking", { mainTopic: "Databases" }));
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "Put the Networking note under Databases");
  const group = grp(page, "Proposed note change");
  await expect(group).toBeVisible();
  await expect(group).toContainText("A main topic that holds sub topics cannot be placed under another main topic");
  await expect(btn(group, "Approve")).toBeDisabled();
  expect((await fullNote(request, net)).parentId).toBeNull();
  expect((await listNotes(request)).filter((n) => n.parentId === net)).toHaveLength(3);
  await close();
});

test("E2E-20: a main topic at the sub topic limit shows the marked line and Approve is off", async ({ browser, request }) => {
  test.setTimeout(120000);
  const { db } = await seedA(request);
  for (let i = 0; i < 50; i++) await seed(request, note("Sub " + i, "DB101"), db);
  setReply(addReply({ title: "Views", text: "Views", mainTopic: "Databases" }));
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "Add a note on views under Databases");
  const group = grp(page, "Proposed note");
  await expect(group).toBeVisible();
  await expect(group).toContainText("A main topic can hold at most 50 sub topics.");
  await expect(btn(group, "Approve")).toBeDisabled();
  await close();
});

test("E2E-21: a main topic deleted before Approve saves no note and the card stays pending", async ({ browser, request }) => {
  const { page, close, group, net } = await addCard(browser, request);
  expect((await ownerSend(request, "DELETE", NOTES + "?id=" + net)).status).toBe(200);
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(PARENT_GONE);
  expect((await listNotes(request)).filter((n) => n.title === "Subnet masks")).toHaveLength(0);
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(group).not.toContainText("Saved");
  await close();
});

test("E2E-22: a main topic deleted before Approve leaves the moved note unchanged", async ({ browser, request }) => {
  const { page, close, group, net, db, idx } = await moveCard(browser, request);
  expect((await ownerSend(request, "DELETE", NOTES + "?id=" + net)).status).toBe(200);
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(PARENT_GONE);
  const n = await fullNote(request, idx);
  expect(n.parentId).toBe(db);
  expect(n.course).toBe("DB101");
  await expect(btn(group, "Approve")).toBeEnabled();
  await close();
});

async function deleteTopicCard(browser: Browser, request: APIRequestContext) {
  const net = await seed(request, note("Networking", "CCNA"));
  const subs: string[] = [];
  for (const t of ["TCP", "DNS", "UDP"]) subs.push(await seed(request, note(t, "CCNA"), net));
  setReply({ kind: "note-delete", target: "Networking", targetCourse: null });
  const o = await ownerPage(browser);
  await sendInstruction(o.page, "Delete the Networking note");
  const group = grp(o.page, "Proposed note deletion");
  await expect(group).toBeVisible();
  return { ...o, net, subs, group };
}

test("E2E-23: deleting a main topic names its sub topics and removes them", async ({ browser, request }) => {
  const { page, close, group, net, subs } = await deleteTopicCard(browser, request);
  await expect(group).toContainText('Delete "Networking"? 3 sub topics will be deleted with it. This cannot be undone.');
  await btn(group, "Delete").click();
  await btn(group, "Confirm delete").click();
  await expect(logOf(page)).toContainText("Note deleted.");
  for (const id of [net, ...subs]) expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status).toBe(404);
  await close();
});

test("E2E-24: a sub topic added after the proposal stops the delete", async ({ browser, request }) => {
  const { page, close, group, net, subs } = await deleteTopicCard(browser, request);
  const arp = await seed(request, note("ARP", "CCNA"), net);
  await btn(group, "Delete").click();
  await btn(group, "Confirm delete").click();
  await expect(logOf(page)).toContainText("The note changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.");
  for (const id of [net, arp, ...subs]) expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status).toBe(200);
  await close();
});

test("E2E-25 [guard]: a change that names no main topic sends no parentId", async ({ browser, request }) => {
  test.setTimeout(120000);
  const db = await seed(request, note("Databases", "DB101"));
  await seed(request, note("Networking", "CCNA"));
  const idx = await seed(request, note("Indexes", "DB101", "Keys"), db);
  setReply(editReply("Indexes", { title: "Index design" }));
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, "Rename the Indexes note to Index design");
  const group = grp(page, "Proposed note change");
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const puts = requests.filter((r) => r.method === "PUT" && r.path.split("?")[0] === NOTES);
  expect(puts).toHaveLength(1);
  expect(puts[0].body ?? "").not.toContain("parentId");
  const n = await fullNote(request, idx);
  expect(n.title).toBe("Index design");
  expect(n.parentId).toBe(db);
  await close();
});

test("E2E-26: the cards and the question fit a 375 px screen in both themes", async ({ browser, request }) => {
  test.setTimeout(180000);
  const long = "Long main topic " + "x".repeat(104);
  expect(long).toHaveLength(120);
  const db = await seed(request, note("Databases", "DB101"));
  await seed(request, note("Indexes", "DB101", "Keys"), db);
  await seed(request, note("Networking", "CCNA"));
  const holder = await seed(request, note("Holder", "CCNA"));
  await seed(request, note("Child", "CCNA"), holder);
  await seed(request, note(long, "CCNA"));
  await seed(request, note(long, "Security"));
  const { page, close } = await ownerPage(browser, { width: 375, height: 800 });
  const fits = async (loc: Locator): Promise<void> => {
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375.5);
    const sw = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(sw[0]).toBeLessThanOrEqual(sw[1]);
  };
  const shots: { reply: unknown; text: string; card: string | null }[] = [
    { reply: addReply({}), text: POST1, card: "Proposed note" },
    { reply: editReply("Indexes", { mainTopic: "Networking" }), text: MOVE1, card: "Proposed note change" },
    { reply: editReply("Holder", { mainTopic: "Databases" }), text: "Put Holder under Databases", card: "Proposed note change" },
    { reply: addReply({ title: "Ports", text: "Ports", mainTopic: long }), text: `Add a note on ports under ${long}`, card: null },
  ];
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    for (const s of shots) {
      setReply(s.reply);
      await sendInstruction(page, s.text);
      if (s.card !== null) {
        const g = grp(page, s.card).last();
        await expect(g).toBeVisible();
        await expect(g).toContainText(/Networking|Databases/);
        await fits(g);
      } else {
        const q = logOf(page).getByText("Which main topic do you mean", { exact: false }).last();
        await expect(q).toBeVisible();
        await expect(q).toContainText("Long main topic");
        await fits(q);
      }
    }
  }
  await close();
});
