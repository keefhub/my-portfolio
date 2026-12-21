import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

// Intent acceptance for study-note-subtopics. Numbering follows docs/requirements/study-note-subtopics-acceptance.md:
// §6.1..§6.10 are the definition-of-done lines in order, §5.1..§5.7 the hard constraints in order.
// Shares one stand-in database file with the older note specs: every test starts with a reset; never run in parallel with them.

test.describe.configure({ mode: "default" });
test.use({ actionTimeout: 15_000 });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const NOTES = "/api/admin/study-notes/";
const HISTORY = "/api/admin/history/study-notes/";
const SEARCHING = "/api/admin/study-notes/searching/";
const ASK = "/api/admin/study-notes/ask/";
const ASSISTANT = "/api/admin/assistant/";
const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";

type NoteContent = { title: string; course: string; text: string };
const NETWORKING: NoteContent = { title: "Networking", course: "CS101", text: "Networks connect computers." };
const TCP: NoteContent = { title: "TCP", course: "CS101", text: "Segments carry ports." };
const DNS: NoteContent = { title: "DNS", course: "CS101", text: "Names map to addresses." };
const DATABASES: NoteContent = { title: "Databases", course: "DB201", text: "Databases store data." };
const INDEX: NoteContent = { title: "Index", course: "DB201", text: "An index speeds up lookups." };

async function cookieFor(email: string, sub: string): Promise<string> {
  const token = await encode({
    token: { sub, email, name: "Test " + sub, emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieFor(setting("ADMIN_EMAIL"), "owner-1");
const otherCookie = (): Promise<string> => cookieFor("mallory@example.test", "other-1");

function readDb(): Record<string, unknown> {
  if (!fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  const content = readDb();
  content.taskTimeNow = "2026-12-11T02:00:00.000Z";
  content.taskFinishNow = "2026-12-11T02:00:00.000Z";
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function resetServices(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    expect(dir, "stand-in directory").not.toBe("");
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) fs.rmSync(path.join(dir, name), { force: true });
  }
}
const receivedText = (dir: string): string => {
  const file = path.join(dir, "received.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

type Sent = { status: number; json: unknown; text: string };
async function send(request: APIRequestContext, method: string, url: string, cookie: string | null, data?: unknown): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, { method, headers, data: data === undefined ? undefined : JSON.stringify(data), maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), json, text };
}
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Sent> =>
  send(request, method, url, await ownerCookie(), data);

async function create(request: APIRequestContext, note: NoteContent, parentId?: string | null): Promise<string> {
  const res = await ownerSend(request, "POST", NOTES, parentId === undefined ? { note } : { note, parentId });
  expect(res.status, "create " + note.title).toBe(200);
  return (res.json as { id: string }).id;
}
type NoteRead = { id: string; title: string; course: string; text: string; parentId: string | null };
async function readNote(request: APIRequestContext, id: string): Promise<NoteRead> {
  const res = await ownerSend(request, "GET", NOTES + "?id=" + id);
  expect(res.status, "read status").toBe(200);
  return (res.json as { note: NoteRead }).note;
}
async function idOf(request: APIRequestContext, title: string): Promise<string> {
  const notes = ((await ownerSend(request, "GET", NOTES)).json as { notes: { id: string; title: string }[] }).notes;
  const found = notes.find((n) => n.title === title);
  expect(found, "note " + title).toBeDefined();
  return (found as { id: string }).id;
}
const exists = async (request: APIRequestContext, id: string): Promise<boolean> => (await ownerSend(request, "GET", NOTES + "?id=" + id)).status === 200;
async function versionCount(request: APIRequestContext, id: string): Promise<number> {
  const res = await ownerSend(request, "GET", HISTORY + "?id=" + id);
  return res.status === 200 ? (res.json as { versions: unknown[] }).versions.length : 0;
}

// ---- screen helpers ----
const screenOf = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"], [role="dialog"][aria-label="Add note"], [role="dialog"][aria-label="Edit note"]');
const h3 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 3, name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const field = (page: Page, name: "Title" | "Course" | "Text"): Locator => page.getByRole("textbox", { name, exact: true });
const mainSelect = (page: Page): Locator => page.getByLabel("Main topic", { exact: true });
const courseList = (page: Page, course: string): Locator => screenOf(page).getByRole("list", { name: "Notes in " + course, exact: true });
const subList = (page: Page, main: string): Locator => screenOf(page).getByRole("list", { name: "Sub topics of " + main, exact: true });
const confirmGroup = (page: Page): Locator => page.getByRole("group", { name: "Confirm delete", exact: true });
const NONE = "None \u2014 this is a main topic";
const HAS_SUBS = "This topic holds sub topics, so it cannot be a sub topic itself. Move or delete them first.";
const question = (title: string, n: number): string =>
  `Delete "${title}"? ${n} sub topic${n === 1 ? "" : "s"} will be deleted with it. This cannot be undone.`;
const deleteMain = (page: Page, course: string, title: string): Locator =>
  button(courseList(page, course).getByRole("listitem").filter({ has: page.getByRole("button", { name: title, exact: true }) }), "Delete").first();

async function chooseKnowledgeBase(page: Page, width: number): Promise<void> {
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  if (width >= 768) {
    await button(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  } else {
    await button(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
    await button(page.getByRole("dialog", { name: "All sections" }), "Knowledge base").click();
  }
  await expect(screenOf(page)).toBeVisible();
  await expect(h3(page, "Notes")).toBeVisible();
}
async function ownerPage(browser: Browser, width: number): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  return { context, page: await context.newPage() };
}
async function openKnowledgeBase(browser: Browser, width = 1280): Promise<{ context: BrowserContext; page: Page }> {
  const { context, page } = await ownerPage(browser, width);
  await chooseKnowledgeBase(page, width);
  return { context, page };
}
async function openNote(page: Page, title: string): Promise<void> {
  await button(screenOf(page), title).click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Title")).toHaveValue(title);
}

test("E2E-ACC-01: the owner adds a note as a sub topic of an existing main topic and the list shows it beneath (§6.1)", async ({ browser, request }) => {
  dbReset();
  await create(request, NETWORKING);
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await mainSelect(page).selectOption({ label: "Networking (CS101)" });
  await field(page, "Title").fill(TCP.title);
  await field(page, "Text").fill(TCP.text);
  await button(page, "Save note").click();
  await expect(button(subList(page, "Networking"), "TCP")).toBeVisible();
  await expect(button(courseList(page, "CS101"), "Networking")).toBeVisible();
  // Still there after the list is read again.
  await chooseKnowledgeBase(page, 1280);
  await expect(button(subList(page, "Networking"), "TCP")).toBeVisible();
  await context.close();
});

test("E2E-ACC-02: opening a main topic shows its sub topics and each opens its own note (§6.2)", async ({ browser, request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  await create(request, TCP, main);
  await create(request, DNS, main);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "Networking");
  const heading = page.getByRole("heading", { name: "Sub topics", exact: true });
  await expect(heading).toBeVisible();
  const after = heading.locator("xpath=following::button[normalize-space()='DNS' or normalize-space()='TCP']");
  await expect(after).toHaveText(["DNS", "TCP"]);
  await after.nth(1).click();
  await expect(field(page, "Title")).toHaveValue("TCP");
  await expect(field(page, "Text")).toHaveValue(TCP.text);
  await context.close();
});

test("E2E-ACC-03: a sub topic shows its main topic's course, and changing the main's course changes it on the sub topics (§6.3)", async ({ browser, request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  // A different course is sent; the stored sub topic takes the main topic's.
  const tcp = await create(request, { ...TCP, course: "Wrong" }, main);
  expect((await readNote(request, tcp)).course).toBe("CS101");
  await create(request, DNS, main);
  const { context, page } = await openKnowledgeBase(browser);
  await expect(subList(page, "Networking")).toBeVisible();
  await button(subList(page, "Networking"), "TCP").click();
  await expect(field(page, "Course")).toHaveValue("CS101");
  await button(page, "Cancel").click();
  await openNote(page, "Networking");
  await field(page, "Course").fill("CS202");
  await button(page, "Save note").click();
  await expect(page.getByText("Note saved", { exact: true })).toBeVisible();
  await expect(courseList(page, "CS202")).toBeVisible();
  await expect(subList(page, "Networking").getByRole("button", { name: /^(TCP|DNS)$/ })).toHaveText(["DNS", "TCP"]);
  await expect(courseList(page, "CS101")).toHaveCount(0);
  expect((await readNote(request, tcp)).course).toBe("CS202");
  await context.close();
});

test("E2E-ACC-04: the owner moves a sub topic to another main topic and makes another a main topic, and the list shows each there (§6.4)", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  await create(request, TCP, net);
  await create(request, DNS, net);
  await create(request, INDEX, db);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "TCP");
  await mainSelect(page).selectOption({ label: "Databases (DB201)" });
  await button(page, "Save note").click();
  await expect(page.getByText("Note saved", { exact: true })).toBeVisible();
  await expect(subList(page, "Databases").getByRole("button", { name: /^(Index|TCP)$/ })).toHaveText(["Index", "TCP"]);
  await expect(button(subList(page, "Networking"), "TCP")).toHaveCount(0);
  await button(subList(page, "Databases"), "TCP").click();
  await expect(field(page, "Course")).toHaveValue("DB201");
  await button(page, "Cancel").click();

  await openNote(page, "DNS");
  await mainSelect(page).selectOption({ label: NONE });
  await button(page, "Save note").click();
  await expect(page.getByText("Note saved", { exact: true })).toBeVisible();
  await expect(subList(page, "Networking")).toHaveCount(0);
  await expect(button(courseList(page, "CS101"), "DNS")).toBeVisible();
  expect((await readNote(request, await idOf(request, "DNS"))).parentId).toBeNull();
  await context.close();
});

test("E2E-ACC-05: a main topic that holds sub topics cannot be placed under another, and the form says why (§6.5)", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  await create(request, DATABASES);
  await create(request, TCP, net);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "Networking");
  await expect(mainSelect(page)).toBeDisabled();
  await expect(page.getByText(HAS_SUBS, { exact: true })).toBeVisible();
  await context.close();
  // A direct request is refused the same way and nothing moves.
  const direct = await ownerSend(request, "PUT", NOTES + "?id=" + net, { note: NETWORKING, parentId: await idOf(request, "Databases") });
  expect(direct.status).toBe(409);
  expect(direct.json).toEqual({ error: "has-sub-topics" });
  expect((await readNote(request, net)).parentId).toBeNull();
});

test("E2E-ACC-06: deleting a main topic with sub topics names the count; Cancel keeps all, confirming removes all (§6.6)", async ({ browser, request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const dns = await create(request, DNS, main);
  const db = await create(request, DATABASES);
  const { context, page } = await openKnowledgeBase(browser);
  await expect(subList(page, "Networking")).toBeVisible();
  await deleteMain(page, "CS101", "Networking").click();
  await expect(confirmGroup(page).getByText(question("Networking", 2), { exact: true })).toBeVisible();
  await button(confirmGroup(page), "Cancel").click();
  await expect(confirmGroup(page)).toHaveCount(0);
  for (const id of [main, tcp, dns, db]) expect(await exists(request, id), "kept after Cancel").toBe(true);
  await expect(button(subList(page, "Networking"), "TCP")).toBeVisible();

  await deleteMain(page, "CS101", "Networking").click();
  await expect(confirmGroup(page).getByText(question("Networking", 2), { exact: true })).toBeVisible();
  await button(confirmGroup(page), "Confirm delete").click();
  await expect(page.getByText("Note deleted", { exact: true })).toBeVisible();
  for (const id of [main, tcp, dns]) expect(await exists(request, id), "removed after confirming").toBe(false);
  expect(await exists(request, db)).toBe(true);
  await context.close();
});

test("E2E-ACC-07: notes saved before the change appear unchanged as main topics with no sub topics, with their saved versions (§6.7, §5.1)", async ({ browser, request }) => {
  dbReset();
  const id = await create(request, { title: "Legacy", course: "CS101", text: "Old note text." });
  const edited: NoteContent = { title: "Legacy", course: "CS101", text: "Old note text, edited." };
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + id, { note: edited })).status).toBe(200);
  expect((await ownerSend(request, "POST", SEARCHING + "?id=" + id)).status).toBe(200);
  const versions = await versionCount(request, id);
  expect(versions).toBe(2);
  const searchable = async (): Promise<boolean | undefined> =>
    ((await ownerSend(request, "GET", SEARCHING)).json as { states: { id: string; searchable: boolean }[] }).states.find((s) => s.id === id)?.searchable;
  expect(await searchable()).toBe(true);

  // Store the note as the release before the change did: no link at all.
  const file = readDb();
  file.study_notes = (file.study_notes as Record<string, unknown>[]).map((n) => {
    const { parentId: _p, ...rest } = n;
    void _p;
    return rest;
  });
  fs.writeFileSync(DB_FILE, JSON.stringify(file));

  expect(await readNote(request, id)).toEqual({ id, ...edited, parentId: null });
  expect(await versionCount(request, id)).toBe(versions);
  expect(await searchable()).toBe(true);
  const { context, page } = await openKnowledgeBase(browser);
  await expect(button(courseList(page, "CS101"), "Legacy")).toBeVisible();
  await expect(subList(page, "Legacy")).toHaveCount(0);
  await button(courseList(page, "CS101"), "Legacy").click();
  await expect(field(page, "Text")).toHaveValue(edited.text);
  await expect(page.getByText("No sub topics yet", { exact: true })).toBeVisible();
  await context.close();
});

test("E2E-ACC-08: a question answered from a sub topic lists it as a source, and nothing about the main topic link is sent out (§6.8, §5.5)", async ({ request }) => {
  dbReset();
  resetServices();
  const main = await create(request, NETWORKING);
  const sub = await create(request, { title: "Scheduling", course: "CS101", text: "Round robin gives each process a time slice of 10 ms" }, main);
  expect((await ownerSend(request, "POST", SEARCHING + "?id=" + sub)).status).toBe(200);
  const res = await ownerSend(request, "POST", ASK, { question: "How long is a round robin time slice?" });
  expect(res.status).toBe(200);
  const json = res.json as { status: string; answer: string; sources: { id: string; title: string }[] };
  expect(json.status).toBe("answered");
  expect(json.answer).toContain("Round robin gives each process a time slice of 10 ms");
  expect(json.sources.map((s) => s.title)).toEqual(["Scheduling"]);
  expect(json.sources.map((s) => s.id)).toEqual([sub]);

  const sent = receivedText(EMBED_DIR) + "\n" + receivedText(ANSWER_DIR);
  expect(sent, "something reached the stand-ins").toContain("round robin");
  for (const bad of ["parentId", "parent_id", main, "Networking"]) expect(sent, bad + " was sent").not.toContain(bad);
});

test("E2E-ACC-09: the assistant proposes a note under a named main topic, and asks which one when it cannot match the name (§6.9)", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  resetServices();
  const net = await create(request, NETWORKING);
  await create(request, DATABASES);
  const reply = (mainTopic: string): unknown => ({
    kind: "note-add",
    title: "Subnet masks",
    course: null,
    text: "Subnet masks",
    mainTopic,
    leftOut: [],
  });
  const say = (value: unknown): void => fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), JSON.stringify(value));
  const { context, page } = await ownerPage(browser, 1280);
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  const log = page.getByRole("log", { name: "Assistant chat" });
  const instruct = async (text: string): Promise<void> => {
    await page.getByRole("textbox", { name: "Instruction" }).fill(text);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  };

  // A main topic that matches none is one question: no Approve, nothing saved.
  say(reply("Netwerking"));
  await instruct("Add a note on subnet masks under the Netwerking main topic");
  await expect(log).toContainText("Which main topic do you mean");
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  expect(((await ownerSend(request, "GET", NOTES)).json as { notes: unknown[] }).notes).toHaveLength(2);

  // A matching name is a proposal under that main topic; Approve saves it there.
  say(reply("Networking"));
  await instruct("Add a note on subnet masks under the Networking main topic");
  const card = page.getByRole("group", { name: "Proposed note", exact: true });
  await expect(card).toBeVisible();
  await expect(card.getByRole("group", { name: "Main topic", exact: true })).toContainText("Networking");
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(card).toContainText("Saved");
  const added = ((await ownerSend(request, "GET", NOTES)).json as { notes: { id: string; title: string; parentId: string | null }[] }).notes.find(
    (n) => n.title === "Subnet masks",
  );
  expect(added?.parentId).toBe(net);
  await button(page, "Knowledge base").click();
  await expect(button(subList(page, "Networking"), "Subnet masks")).toBeVisible();
  await context.close();
});

test("E2E-ACC-10: signed out or as another account, every notes route refuses and shows no note (§6.10, §5.6)", async ({ request }) => {
  dbReset();
  resetServices();
  const main = await create(request, NETWORKING);
  const sub = await create(request, TCP, main);
  const body = { note: DNS, parentId: main };
  const cases: [string | null, number, string][] = [
    [null, 401, "not-signed-in"],
    [await otherCookie(), 403, "not-allowed"],
  ];
  for (const [cookie, status, error] of cases) {
    const calls: [string, string, unknown][] = [
      ["GET", NOTES, undefined],
      ["GET", NOTES + "?id=" + sub, undefined],
      ["POST", NOTES, body],
      ["PUT", NOTES + "?id=" + sub, { note: DNS, parentId: null }],
      ["DELETE", NOTES + "?id=" + main + "&subTopics=1", undefined],
      ["GET", HISTORY + "?id=" + sub, undefined],
      ["GET", SEARCHING, undefined],
      ["POST", ASK, { question: "What is TCP?" }],
      ["POST", ASSISTANT, { instruction: "Delete the Networking note" }],
    ];
    for (const [method, url, data] of calls) {
      const res = await send(request, method, url, cookie, data);
      expect(res.status, `${method} ${url} as ${error}`).toBe(status);
      expect(res.json).toEqual({ error });
      expect(res.text).not.toContain("Networking");
      expect(res.text).not.toContain("TCP");
    }
  }
  expect(await exists(request, main)).toBe(true);
  expect(await exists(request, sub)).toBe(true);
  expect((await readNote(request, sub)).parentId).toBe(main);
  // Not on any public page, feed, sitemap or Publish.
  for (const url of ["/", "/blog/", "/sitemap.xml", "/rss.xml"]) {
    const res = await request.get(url);
    const text = await res.text();
    expect(text, url).not.toContain("Networking");
    expect(text, url).not.toContain("Segments carry ports");
  }
  const status = await ownerSend(request, "GET", "/api/admin/publish/status/");
  expect(JSON.stringify(status.json)).not.toContain("TCP");
});

test("E2E-ACC-11: a sub topic is never moved or deleted by anything but a confirmed owner action (§5.2)", async ({ request }) => {
  dbReset();
  resetServices();
  const main = await create(request, NETWORKING);
  const other = await create(request, DATABASES);
  const tcp = await create(request, TCP, main);
  const dns = await create(request, DNS, main);

  // A delete that does not carry the confirmed count removes nothing.
  for (const url of [NOTES + "?id=" + main, NOTES + "?id=" + main + "&subTopics=1", NOTES + "?id=" + main + "&subTopics=3"]) {
    const res = await ownerSend(request, "DELETE", url);
    expect(res.status, url).toBe(409);
    expect(res.json).toEqual({ error: "sub-topics-changed" });
  }
  for (const id of [main, tcp, dns]) expect(await exists(request, id)).toBe(true);

  // A save with no parentId, and a restore of an older version, leave the sub topic where it is.
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + tcp, { note: { ...TCP, text: "Changed text." } })).status).toBe(200);
  expect((await readNote(request, tcp)).parentId).toBe(main);
  const versions = ((await ownerSend(request, "GET", HISTORY + "?id=" + tcp)).json as { versions: { id: string; current: boolean }[] }).versions;
  const older = versions.find((v) => !v.current);
  expect(older).toBeDefined();
  expect((await ownerSend(request, "POST", HISTORY, { id: tcp, versionId: older!.id })).status).toBe(200);
  expect((await readNote(request, tcp)).parentId).toBe(main);

  // An assistant proposal alone moves nothing; only Approve (a browser save) would.
  fs.writeFileSync(
    path.join(ANSWER_DIR, "assistant-reply"),
    JSON.stringify({ kind: "note-edit", target: "TCP", targetCourse: null, set: { mainTopic: "Databases" }, append: null, leftOut: [] }),
  );
  const proposal = await ownerSend(request, "POST", ASSISTANT, { instruction: "Move the TCP note under Databases" });
  expect(proposal.status).toBe(200);
  expect((proposal.json as { kind: string }).kind).toBe("note-edit");
  expect((await readNote(request, tcp)).parentId).toBe(main);
  expect((await readNote(request, other)).parentId).toBeNull();
});

test("E2E-ACC-12: a delete question that went stale because a sub topic was added deletes nothing, and the panel says so (§5.2, §5.3)", async ({ browser, request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const { context, page } = await openKnowledgeBase(browser);
  await expect(subList(page, "Networking")).toBeVisible();
  await deleteMain(page, "CS101", "Networking").click();
  await expect(confirmGroup(page).getByText(question("Networking", 1), { exact: true })).toBeVisible();
  const added = await create(request, DNS, main);
  await button(confirmGroup(page), "Confirm delete").click();
  await expect(page.getByText('"Networking" changed, so nothing was deleted.', { exact: true })).toBeVisible();
  for (const id of [main, tcp, added]) expect(await exists(request, id), "kept").toBe(true);
  await context.close();
});

test("E2E-ACC-13: a note can never be nested more than one level, whether through the form or a direct request (§5.4)", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);

  const underSub = await ownerSend(request, "POST", NOTES, { note: DNS, parentId: tcp });
  expect(underSub.status).toBe(409);
  expect(underSub.json).toEqual({ error: "parent-not-found" });
  const moveUnderSub = await ownerSend(request, "PUT", NOTES + "?id=" + db, { note: DATABASES, parentId: tcp });
  expect(moveUnderSub.status).toBe(409);
  expect(moveUnderSub.json).toEqual({ error: "parent-not-found" });
  const mainUnderMain = await ownerSend(request, "PUT", NOTES + "?id=" + net, { note: NETWORKING, parentId: db });
  expect(mainUnderMain.status).toBe(409);
  expect(mainUnderMain.json).toEqual({ error: "has-sub-topics" });
  const underSelf = await ownerSend(request, "PUT", NOTES + "?id=" + db, { note: DATABASES, parentId: db });
  expect(underSelf.status).toBe(409);
  const notes = ((await ownerSend(request, "GET", NOTES)).json as { notes: { id: string; parentId: string | null }[] }).notes;
  expect(notes).toHaveLength(3);
  const byId = new Map(notes.map((n) => [n.id, n.parentId]));
  expect(byId.get(net)).toBeNull();
  expect(byId.get(db)).toBeNull();
  expect(byId.get(tcp)).toBe(net);

  // The form never offers a sub topic as a main topic.
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await expect(mainSelect(page).locator("option")).toHaveText([NONE, "Networking (CS101)", "Databases (DB201)"]);
  await context.close();
});

test("E2E-ACC-14: the Knowledge base list, form and delete question fit a 375 px screen in both themes (§5.7)", async ({ browser, request }) => {
  dbReset();
  const mainTitle = "A main topic with a long title for the narrow screen check 12345";
  const main = await create(request, { ...NETWORKING, title: mainTitle });
  const longTitle = "Sixty characters long title for the narrow screen check 1234";
  expect(longTitle).toHaveLength(60);
  await create(request, { ...TCP, title: longTitle }, main);
  await create(request, DNS, main);
  const { context, page } = await openKnowledgeBase(browser, 375);
  const docFits = async (label: string): Promise<void> => {
    const ok = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(ok, label + ": page fits").toBe(true);
  };
  await expect(subList(page, mainTitle)).toBeVisible();
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await docFits(theme + " list");
    expect(await subList(page, mainTitle).evaluate((el) => el.scrollWidth <= el.clientWidth), theme + ": nested list fits").toBe(true);
  }
  // The form opens in a window that covers the theme switch, so the theme is set before the form is opened.
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await button(courseList(page, "CS101"), mainTitle).click();
    await expect(h3(page, "Edit note")).toBeVisible();
    await docFits(theme + " form");
    await expect(mainSelect(page)).toBeDisabled();
    await expect(page.getByText(HAS_SUBS, { exact: true })).toBeVisible();
    const box = await page.getByText(HAS_SUBS, { exact: true }).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375.5);
    await button(page, "Cancel").click();
    await expect(h3(page, "Edit note")).toHaveCount(0);
  }
  await deleteMain(page, "CS101", mainTitle).click();
  await expect(confirmGroup(page)).toBeVisible();
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await docFits(theme + " delete question");
    const box = await confirmGroup(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375.5);
  }
  await context.close();
});
