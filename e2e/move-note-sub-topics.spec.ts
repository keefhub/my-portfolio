import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "default" });
test.use({ actionTimeout: 15_000 });

// Shares one stand-in database file with the older note specs: every test starts with dbReset(); never run in parallel with them.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

const NOTES = "/api/admin/study-notes/";
const HISTORY = "/api/admin/history/study-notes/";
const SEARCHING = "/api/admin/study-notes/searching/";

type NoteContent = { title: string; course: string; text: string };
const NETWORKING: NoteContent = { title: "Networking", course: "CS101", text: "Networks connect computers." };
const TCP: NoteContent = { title: "TCP", course: "CS101", text: "Segments carry ports." };
const DNS: NoteContent = { title: "DNS", course: "CS101", text: "Names map to addresses." };
const DATABASES: NoteContent = { title: "Databases", course: "DB201", text: "Databases store data." };
const INDEX: NoteContent = { title: "Index", course: "DB201", text: "An index speeds up lookups." };

const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const UNKNOWN_ID = "01234567-89ab-4cde-8f01-23456789abcd";

async function cookieFor(email: string, sub: string): Promise<string> {
  const token = await encode({
    token: { sub, email, name: "Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieFor(setting("ADMIN_EMAIL"), "owner-1");

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

type Sent = { status: number; json: unknown };

async function send(request: APIRequestContext, method: string, url: string, data?: unknown, cookie?: string | null): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie ?? (await ownerCookie());
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, {
    method,
    headers,
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  let json: unknown = null;
  try {
    json = JSON.parse(await res.text());
  } catch {
    json = null;
  }
  return { status: res.status(), json };
}

async function create(request: APIRequestContext, note: NoteContent, parentId?: string | null): Promise<string> {
  const res = await send(request, "POST", NOTES, parentId === undefined ? { note } : { note, parentId });
  expect(res.status, "create status").toBe(200);
  return (res.json as { id: string }).id;
}

type NoteRead = { id: string; title: string; course: string; text: string; parentId: string | null };
async function readNote(request: APIRequestContext, id: string): Promise<NoteRead> {
  const res = await send(request, "GET", NOTES + "?id=" + id);
  expect(res.status, "read status").toBe(200);
  return (res.json as { note: NoteRead }).note;
}

type Version = { id: string; title: string; current: boolean };
async function versionsOf(request: APIRequestContext, id: string): Promise<Version[]> {
  const res = await send(request, "GET", HISTORY + "?id=" + id);
  expect(res.status, "history status").toBe(200);
  return (res.json as { versions: Version[] }).versions;
}

const put = (request: APIRequestContext, id: string, note: NoteContent, extra: Record<string, unknown> = {}): Promise<Sent> =>
  send(request, "PUT", NOTES + "?id=" + id, { note, ...extra });

async function listOf(request: APIRequestContext): Promise<unknown> {
  const res = await send(request, "GET", NOTES);
  expect(res.status).toBe(200);
  return res.json;
}

test("E2E-02: a sub topic moves under another main topic, taking its course, with its versions and searching kept", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const stored: NoteContent = { ...TCP, text: "Segments carry ports and numbers." };
  expect((await put(request, tcp, stored)).status).toBe(200);
  const setUp = await send(request, "POST", SEARCHING + "?id=" + tcp);
  expect(setUp.status).toBe(200);
  const before = await versionsOf(request, tcp);
  expect(before).toHaveLength(2);

  const moved = await put(request, tcp, stored, { parentId: db });
  expect(moved.status).toBe(200);
  expect(moved.json).toEqual({ updated: true });
  expect(await readNote(request, tcp)).toEqual({ id: tcp, ...stored, course: "DB201", parentId: db });
  expect(await versionsOf(request, tcp)).toEqual(before);
  const states = await send(request, "GET", SEARCHING);
  expect((states.json as { states: { id: string; searchable: boolean }[] }).states.find((s) => s.id === tcp)?.searchable).toBe(true);
});

test("E2E-04: an absent parentId keeps the link and null makes a main topic that keeps its course", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const tcp = await create(request, TCP, net);
  const before = await versionsOf(request, tcp);

  expect((await put(request, tcp, TCP)).status).toBe(200);
  expect((await readNote(request, tcp)).parentId).toBe(net);

  expect((await put(request, tcp, TCP, { parentId: null })).status).toBe(200);
  const note = await readNote(request, tcp);
  expect(note.parentId).toBeNull();
  expect(note.course).toBe("CS101");
  expect(await versionsOf(request, tcp)).toEqual(before);
});

test("E2E-05: changing a main topic's course changes it on its sub topics without new versions for them", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const tcp = await create(request, TCP, net);
  const dns = await create(request, DNS, net);
  expect(await versionsOf(request, tcp)).toHaveLength(1);
  expect(await versionsOf(request, dns)).toHaveLength(1);
  const netBefore = await versionsOf(request, net);

  expect((await put(request, net, { ...NETWORKING, course: "CS202" })).status).toBe(200);
  for (const id of [net, tcp, dns]) expect((await readNote(request, id)).course).toBe("CS202");
  expect(await versionsOf(request, tcp)).toHaveLength(1);
  expect(await versionsOf(request, dns)).toHaveLength(1);
  expect(await versionsOf(request, net)).toHaveLength(netBefore.length + 1);
  const list = (await listOf(request)) as { notes: { id: string; course: string; parentId: string | null }[] };
  for (const id of [tcp, dns]) {
    const row = list.notes.find((n) => n.id === id);
    expect(row?.course).toBe("CS202");
    expect(row?.parentId).toBe(net);
  }
});

test("E2E-08: a refused placement or a bad body answers its code and writes nothing", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const index = await create(request, INDEX, db);
  const before = await listOf(request);

  const a = await put(request, net, NETWORKING, { parentId: db });
  expect([a.status, a.json]).toEqual([409, { error: "has-sub-topics" }]);
  const b = await put(request, tcp, TCP, { parentId: index });
  expect([b.status, b.json]).toEqual([409, { error: "parent-not-found" }]);
  const c = await put(request, tcp, TCP, { parentId: tcp });
  expect([c.status, c.json]).toEqual([409, { error: "parent-not-found" }]);
  const d = await put(request, tcp, TCP, { parentId: UNKNOWN_ID });
  expect([d.status, d.json]).toEqual([409, { error: "parent-not-found" }]);
  const e = await put(request, tcp, TCP, { parentId: 5 });
  expect([e.status, e.json]).toEqual([400, { error: "invalid" }]);
  const f = await put(request, UNKNOWN_ID, TCP, { parentId: 5 });
  expect([f.status, f.json]).toEqual([404, { error: "not-found" }]);
  expect(await listOf(request)).toEqual(before);
});

test("E2E-09: a main topic at 50 sub topics refuses another but not a save of one already under it", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const index = await create(request, INDEX, db);
  const subs: string[] = [];
  for (let i = 0; i < 50; i += 1) subs.push(await create(request, { title: "Sub " + i, course: "CS101", text: "Text " + i }, net));

  const refused = await put(request, index, INDEX, { parentId: net });
  expect([refused.status, refused.json]).toEqual([409, { error: "sub-topic-limit" }]);
  expect((await readNote(request, index)).parentId).toBe(db);
  const list = (await listOf(request)) as { notes: { parentId: string | null }[] };
  expect(list.notes.filter((n) => n.parentId === net)).toHaveLength(50);

  const ok = await put(request, subs[0], { title: "Sub zero", course: "CS101", text: "Text 0" }, { parentId: net });
  expect(ok.status).toBe(200);
});

test("E2E-13: restoring an older version of a moved sub topic keeps its new main topic and course", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const edited: NoteContent = { ...TCP, text: "Segments carry ports and numbers." };
  expect((await put(request, tcp, edited)).status).toBe(200);
  expect((await put(request, tcp, edited, { parentId: db })).status).toBe(200);
  const versions = await versionsOf(request, tcp);
  expect(versions).toHaveLength(2);
  const older = versions.find((v) => !v.current) as Version;
  const restored = await send(request, "POST", HISTORY, { id: tcp, versionId: older.id });
  expect(restored.status, "restore status").toBe(200);
  const note = await readNote(request, tcp);
  expect(note.parentId).toBe(db);
  expect(note.course).toBe("DB201");
});

test("E2E-14: a move that also changes the text adds one version holding only title, course and text", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  expect((await put(request, tcp, { ...TCP, text: "Segments carry ports and numbers." })).status).toBe(200);
  const before = await versionsOf(request, tcp);

  const text = "Segments carry ports and flags.";
  expect((await put(request, tcp, { ...TCP, text }, { parentId: db })).status).toBe(200);
  const after = await versionsOf(request, tcp);
  expect(after).toHaveLength(before.length + 1);
  const afterIds = after.map((v) => v.id);
  for (const v of before) expect(afterIds).toContain(v.id);

  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as {
    entryHistory?: Record<string, Record<string, { id: string; data: Record<string, unknown> }[]>>;
  };
  const table = Object.values(file.entryHistory ?? {}).find((t) => t[tcp] !== undefined) ?? {};
  const stored = table[tcp] ?? [];
  expect(stored.length).toBeGreaterThan(0);
  const newest = stored[stored.length - 1];
  expect(Object.keys(newest.data).sort()).toEqual(["course", "text", "title"]);
  expect(newest.data.text).toBe(text);
});

test("E2E-16 [guard]: a signed-out or other-account move is refused and changes nothing", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const out = await send(request, "PUT", NOTES + "?id=" + tcp, { note: TCP, parentId: db }, null);
  expect(out.status).toBe(401);
  const other = await send(request, "PUT", NOTES + "?id=" + tcp, { note: TCP, parentId: db }, await cookieFor("mallory@example.test", "other-1"));
  expect(other.status).toBe(403);
  expect((await readNote(request, tcp)).parentId).toBe(net);
});

test("E2E-18: restoring a main topic's older version carries its course to its sub topics without versions for them", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const tcp = await create(request, TCP, net);
  expect((await put(request, net, { ...NETWORKING, course: "CS202" })).status).toBe(200);
  expect((await readNote(request, tcp)).course).toBe("CS202");
  const versions = await versionsOf(request, net);
  expect(versions).toHaveLength(2);
  const tcpVersions = await versionsOf(request, tcp);

  const older = versions.find((v) => !v.current) as Version;
  const restored = await send(request, "POST", HISTORY, { id: net, versionId: older.id });
  expect(restored.status, "restore status").toBe(200);
  expect((await readNote(request, net)).course).toBe("CS101");
  expect((await readNote(request, tcp)).course).toBe("CS101");
  expect(await versionsOf(request, tcp)).toEqual(tcpVersions);
});

// ---- Knowledge base screen (Step 2) ----

const PANEL = "/bright-warm-greenhouse/";
const SAVED = "Note saved";
const SAVE_FAILED = "The note could not be saved. Try again, and check that you are signed in as the owner.";
const HAS_SUBS = "This topic holds sub topics, so it cannot be a sub topic itself. Move or delete them first.";
const NOT_FOUND = "That main topic no longer exists. Choose another.";
const LIMIT = "A main topic can hold at most 50 sub topics.";
const NONE = "None \u2014 this is a main topic";
const LOAD_FAILED = "The notes could not be loaded.";

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"], [role="dialog"][aria-label="Add note"], [role="dialog"][aria-label="Edit note"]');
const h3 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 3, name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const field = (page: Page, name: "Title" | "Course" | "Text"): Locator => page.getByRole("textbox", { name, exact: true });
const mainSelect = (page: Page): Locator => page.getByLabel("Main topic", { exact: true });
const subList = (page: Page, mainTitle: string): Locator =>
  screenOf(page).getByRole("list", { name: "Sub topics of " + mainTitle, exact: true });
const courseGroup = (page: Page, course: string): Locator => screenOf(page).getByRole("list", { name: "Notes in " + course, exact: true });

async function openKnowledgeBase(browser: Browser, width = 1280): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  if (width >= 768) {
    await button(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  } else {
    await button(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
    await button(page.getByRole("dialog", { name: "All sections" }), "Knowledge base").click();
  }
  await expect(screenOf(page)).toBeVisible();
  await expect(h3(page, "Notes").or(page.getByRole("alert").filter({ hasText: LOAD_FAILED }))).toBeVisible();
  return { context, page };
}

async function openNote(page: Page, title: string): Promise<void> {
  await button(screenOf(page), title).click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Title")).toHaveValue(title);
}

test("E2E-01: the owner moves a sub topic under another main topic", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  await create(request, TCP, net);
  await create(request, INDEX, db);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "TCP");
  await mainSelect(page).selectOption({ label: "Databases (DB201)" });
  await expect(field(page, "Course")).toHaveValue("DB201");
  await expect(field(page, "Course")).toHaveAttribute("readonly", "");
  await button(page, "Save note").click();
  await expect(page.getByText(SAVED, { exact: true })).toBeVisible();
  const dbSubs = subList(page, "Databases");
  await expect(dbSubs.getByRole("button", { name: /^(Index|TCP)$/ })).toHaveText(["Index", "TCP"]);
  await expect(subList(page, "Networking")).toHaveCount(0);
  await button(dbSubs, "TCP").click();
  await expect(field(page, "Title")).toHaveValue("TCP");
  await expect(field(page, "Text")).toHaveValue(TCP.text);
  await expect(field(page, "Course")).toHaveValue("DB201");
  await expect(mainSelect(page).locator("option:checked")).toHaveText("Databases (DB201)");
  await context.close();
});

test("E2E-03: the owner makes a sub topic a main topic of its own", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  await create(request, TCP, net);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "TCP");
  await mainSelect(page).selectOption({ label: NONE });
  await button(page, "Save note").click();
  await expect(page.getByText(SAVED, { exact: true })).toBeVisible();
  await expect(subList(page, "Networking")).toHaveCount(0);
  await expect(button(courseGroup(page, "CS101"), "TCP")).toBeVisible();
  await expect(subList(page, "TCP")).toHaveCount(0);
  await button(courseGroup(page, "CS101"), "TCP").click();
  await expect(field(page, "Title")).toHaveValue("TCP");
  await expect(field(page, "Course")).toHaveValue("CS101");
  await expect(field(page, "Course")).not.toHaveAttribute("readonly", "");
  await expect(page.getByText("No sub topics yet", { exact: true })).toBeVisible();
  await context.close();
});

test("E2E-06: changing a main topic's course changes it on its sub topics in the list", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  await create(request, TCP, net);
  await create(request, DNS, net);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "Networking");
  await field(page, "Course").fill("CS202");
  await button(page, "Save note").click();
  await expect(page.getByText(SAVED, { exact: true })).toBeVisible();
  const group = courseGroup(page, "CS202");
  await expect(button(group, "Networking")).toBeVisible();
  await expect(subList(page, "Networking").getByRole("button", { name: /^(TCP|DNS)$/ })).toHaveText(["DNS", "TCP"]);
  await expect(courseGroup(page, "CS101")).toHaveCount(0);
  // The list was read again: a sub topic opened and moved to no main topic keeps the course it shows.
  await button(subList(page, "Networking"), "TCP").click();
  await expect(field(page, "Course")).toHaveValue("CS202");
  await mainSelect(page).selectOption({ label: NONE });
  await expect(field(page, "Course")).toHaveValue("CS202");
  await button(page, "Save note").click();
  await expect(button(courseGroup(page, "CS202"), "TCP")).toBeVisible();
  await expect(courseGroup(page, "CS101")).toHaveCount(0);
  await context.close();
});

test("E2E-07: a main topic that holds sub topics cannot be placed", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  await create(request, DATABASES);
  await create(request, TCP, net);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "Networking");
  await expect(mainSelect(page)).toBeVisible();
  await expect(mainSelect(page)).toBeDisabled();
  await expect(page.getByText(HAS_SUBS, { exact: true })).toBeVisible();
  await field(page, "Title").fill("Networking basics");
  await button(page, "Save note").click();
  await expect(page.getByText(SAVED, { exact: true })).toBeVisible();
  await context.close();
});

test("E2E-10: a main topic that already holds 50 sub topics refuses another move", async ({ browser, request }) => {
  test.setTimeout(150_000);
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  await create(request, INDEX, db);
  for (let i = 0; i < 50; i += 1) await create(request, { title: "Sub " + i, course: "CS101", text: "Text " + i }, net);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "Index");
  await mainSelect(page).selectOption({ label: "Networking (CS101)" });
  await button(page, "Save note").click();
  await expect(page.getByText(LIMIT, { exact: true })).toBeVisible();
  await expect(mainSelect(page).locator("option:checked")).toHaveText("Networking (CS101)");
  await button(page, "Cancel").click();
  const leave = button(page, "Leave without saving");
  await expect(leave).toBeVisible();
  await leave.click();
  await expect(h3(page, "Edit note")).toHaveCount(0);
  await expect(button(subList(page, "Databases"), "Index")).toBeVisible();
  await context.close();
});

test("E2E-11: a move that fails to save keeps the sub topic where it was", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  await create(request, DATABASES);
  await create(request, TCP, net);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "TCP");
  await page.route("**/api/admin/study-notes/**", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' })
      : route.continue(),
  );
  await mainSelect(page).selectOption({ label: "Databases (DB201)" });
  await button(page, "Save note").click();
  await expect(page.getByText(SAVE_FAILED, { exact: true })).toBeVisible();
  await expect(mainSelect(page).locator("option:checked")).toHaveText("Databases (DB201)");
  await button(page, "Cancel").click();
  const leave = button(page, "Leave without saving");
  await expect(leave).toBeVisible();
  await leave.click();
  await expect(h3(page, "Edit note")).toHaveCount(0);
  await expect(button(subList(page, "Networking"), "TCP")).toBeVisible();
  await context.close();
});

test("E2E-12: a move under a main topic that was deleted is refused and the note stays", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "TCP");
  await mainSelect(page).selectOption({ label: "Databases (DB201)" });
  expect((await send(request, "DELETE", NOTES + "?id=" + db)).status).toBe(200);
  await button(page, "Save note").click();
  await expect(page.getByText(NOT_FOUND, { exact: true })).toBeVisible();
  const note = await readNote(request, tcp);
  expect(note.parentId).toBe(net);
  expect(note.course).toBe("CS101");
  await context.close();
});

test("E2E-15: at 375 px the reason text wraps inside the screen in both themes", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  await create(request, TCP, net);
  const { context, page } = await openKnowledgeBase(browser, 375);
  const reason = page.getByText(HAS_SUBS, { exact: true });
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await openNote(page, "Networking");
    await expect(reason).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), theme + ": page fits").toBe(true);
    const box = (await reason.boundingBox()) as { x: number; width: number; height: number };
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vw);
    const line = await reason.evaluate((el) => {
      const cs = getComputedStyle(el);
      const lh = parseFloat(cs.lineHeight);
      return Number.isNaN(lh) ? parseFloat(cs.fontSize) * 1.2 : lh;
    });
    expect(box.height, theme + ": wrapped").toBeGreaterThan(1.5 * line);
    await button(page, "Cancel").click();
    await expect(reason).toHaveCount(0);
  }
  await context.close();
});

test("E2E-17: the main topic choice of a main topic offers no sub topic and the move lands under the other", async ({ browser, request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  await create(request, DATABASES);
  await create(request, TCP, net);
  const { context, page } = await openKnowledgeBase(browser);
  await openNote(page, "Databases");
  await expect(mainSelect(page)).toBeEnabled();
  await expect(mainSelect(page).locator("option")).toHaveText([NONE, "Networking (CS101)"]);
  await mainSelect(page).selectOption({ label: "Networking (CS101)" });
  await button(page, "Save note").click();
  await expect(page.getByText(SAVED, { exact: true })).toBeVisible();
  await expect(subList(page, "Networking").getByRole("button", { name: "Databases", exact: true })).toBeVisible();
  await button(subList(page, "Networking"), "Databases").click();
  await expect(field(page, "Course")).toHaveValue("CS101");
  await context.close();
});
