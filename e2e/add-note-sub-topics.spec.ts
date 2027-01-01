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

type NoteContent = { title: string; course: string; text: string };
const MAIN: NoteContent = { title: "Operating systems", course: "CS2106", text: "An operating system manages hardware." };
const SCHED: NoteContent = { title: "Scheduling", course: "CS2106", text: "Round robin gives each process a time slice." };
const SCHED2: NoteContent = { title: "Scheduling policies", course: "CS2106", text: "Priority scheduling picks the highest priority." };

const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
async function otherCookie(): Promise<string> {
  const token = await encode({
    token: { sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}

async function ownerCookie(): Promise<string> {
  const token = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

type Sent = { status: number; json: unknown };

async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Sent> {
  const headers: Record<string, string> = { cookie: await ownerCookie() };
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
  const body = parentId === undefined ? { note } : { note, parentId };
  const res = await ownerSend(request, "POST", NOTES, body);
  expect(res.status, "create status").toBe(200);
  return (res.json as { id: string }).id;
}

type NoteRead = { id: string; title: string; course: string; text: string; parentId: string | null };
async function readNote(request: APIRequestContext, id: string): Promise<NoteRead> {
  const res = await ownerSend(request, "GET", NOTES + "?id=" + id);
  expect(res.status, "read status").toBe(200);
  return (res.json as { note: NoteRead }).note;
}

type Version = { id: string; title: string; current: boolean; savedAt: string };
async function versionsOf(request: APIRequestContext, id: string): Promise<Version[]> {
  const res = await ownerSend(request, "GET", HISTORY + "?id=" + id);
  expect(res.status, "history status").toBe(200);
  return (res.json as { versions: Version[] }).versions;
}

test("E2E-04: a sub topic takes its main topic's course", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, { title: "Scheduling", course: "Other", text: SCHED.text }, main);
  const note = await readNote(request, sub);
  expect(note.course).toBe("CS2106");
  expect(note.parentId).toBe(main);
});

test("E2E-05: notes saved before the change read as main topics and keep their saved versions", async ({ request }) => {
  dbReset();
  const id = await create(request, { title: "Networks", course: "CS2106", text: "Packets travel in layers." });
  const edited: NoteContent = { title: "Networks II", course: "CS2106", text: "Packets travel in layers. Routers forward them." };
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + id, { note: edited })).status).toBe(200);
  const before = await versionsOf(request, id);
  expect(before).toHaveLength(2);

  // Store the note as an older release did: no parentId key.
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  const stored = file.study_notes as Record<string, unknown>[];
  expect(stored).toHaveLength(1);
  file.study_notes = stored.map((n) => {
    const { parentId: _p, ...rest } = n;
    void _p;
    return rest;
  });
  fs.writeFileSync(DB_FILE, JSON.stringify(file));

  const list = await ownerSend(request, "GET", NOTES);
  expect(list.status).toBe(200);
  expect((list.json as { notes: unknown[] }).notes).toEqual([
    { id, title: edited.title, course: edited.course, parentId: null },
  ]);
  expect(await readNote(request, id)).toEqual({ id, ...edited, parentId: null });
  expect(await versionsOf(request, id)).toEqual(before);
});

test("E2E-15: restoring a version of a sub topic keeps its main topic and course", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + sub, { note: SCHED2 })).status).toBe(200);
  const versions = await versionsOf(request, sub);
  const older = versions.find((v) => v.title === SCHED.title);
  expect(older, "the older save is listed").toBeDefined();
  const restored = await ownerSend(request, "POST", HISTORY, { id: sub, versionId: (older as Version).id });
  expect(restored.status, "restore status").toBe(200);
  const note = await readNote(request, sub);
  expect(note.title).toBe(SCHED.title);
  expect(note.parentId).toBe(main);
  expect(note.course).toBe("CS2106");
});

test("E2E-08: the main topic choice never offers a sub topic", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  await create(request, { title: "Networks", course: "CS2106", text: "Packets." });
  const under = await ownerSend(request, "POST", NOTES, { note: SCHED2, parentId: sub });
  expect(under.status).toBe(409);
  expect(under.json).toEqual({ error: "parent-not-found" });
  const unknown = await ownerSend(request, "POST", NOTES, { note: SCHED2, parentId: "a1b2c3d4-e5f6-4a1b-8c3d-4e5f6a1b2c3d" });
  expect(unknown.status).toBe(409);
  expect(unknown.json).toEqual({ error: "parent-not-found" });
  const bad = await ownerSend(request, "POST", NOTES, { note: SCHED2, parentId: 5 });
  expect(bad.status).toBe(400);
  expect(bad.json).toEqual({ error: "invalid" });
  const list = await ownerSend(request, "GET", NOTES);
  expect((list.json as { notes: unknown[] }).notes).toHaveLength(3);
});

test("E2E-09: a main topic holding 50 sub topics refuses a 51st, and a sub topic can still be changed", async ({ request }) => {
  test.setTimeout(120_000);
  dbReset();
  const main = await create(request, MAIN);
  let first = "";
  for (let i = 0; i < 50; i++) {
    const id = await create(request, { title: "Sub " + i, course: "CS2106", text: "Text " + i }, main);
    if (i === 0) first = id;
  }
  const over = await ownerSend(request, "POST", NOTES, { note: SCHED, parentId: main });
  expect(over.status).toBe(409);
  expect(over.json).toEqual({ error: "sub-topic-limit" });
  const list = await ownerSend(request, "GET", NOTES);
  expect((list.json as { notes: unknown[] }).notes).toHaveLength(51);
  const put = await ownerSend(request, "PUT", NOTES + "?id=" + first, { note: { title: "Sub zero", course: "CS2106", text: "Changed" } });
  expect(put.status).toBe(200);
});

test("E2E-18: a main topic that holds a sub topic cannot be deleted until the sub topic is", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  const first = await ownerSend(request, "DELETE", NOTES + "?id=" + main);
  expect(first.status).toBe(409);
  expect(first.json).toEqual({ error: "sub-topics-changed" });
  expect(((await ownerSend(request, "GET", NOTES)).json as { notes: unknown[] }).notes).toHaveLength(2);
  expect((await ownerSend(request, "DELETE", NOTES + "?id=" + sub)).status).toBe(200);
  expect((await ownerSend(request, "DELETE", NOTES + "?id=" + main)).status).toBe(200);
});

test("E2E-12 [guard]: a question whose answer is in a sub topic is answered from it and lists it as a source", async ({ request }) => {
  dbReset();
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    expect(dir, "stand-in directory").not.toBe("");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
  const main = await create(request, MAIN);
  const sub = await create(request, { title: "Scheduling", course: "CS2106", text: "Round robin gives each process a time slice of 10 ms" }, main);
  expect((await readNote(request, sub)).parentId).toBe(main);
  const set = await ownerSend(request, "POST", NOTES + "searching/?id=" + sub);
  expect(set.status).toBe(200);
  const res = await ownerSend(request, "POST", NOTES + "ask/", { question: "How long is a round robin time slice?" });
  expect(res.status).toBe(200);
  const json = res.json as { status: string; answer: string; sources: { id: string; title: string }[] };
  expect(json.status).toBe("answered");
  expect(json.answer).toContain("Round robin gives each process a time slice of 10 ms");
  expect(json.sources.map((x) => x.title)).toEqual(["Scheduling"]);
});

test("E2E-13 [guard]: notes and sub topics stay private", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  const body = JSON.stringify({ note: SCHED2, parentId: main });
  const cookies: [string | null, number][] = [[null, 401], [await otherCookie(), 403]];
  for (const [cookie, status] of cookies) {
    const headers: Record<string, string> = cookie === null ? {} : { cookie };
    const calls: [string, string, string | undefined][] = [
      ["GET", NOTES, undefined],
      ["GET", NOTES + "?id=" + sub, undefined],
      ["POST", NOTES, body],
      ["PUT", NOTES + "?id=" + sub, JSON.stringify({ note: SCHED2 })],
      ["DELETE", NOTES + "?id=" + sub, undefined],
    ];
    for (const [method, url, data] of calls) {
      const res = await request.fetch(url, {
        method,
        headers: data === undefined ? headers : { ...headers, "content-type": "application/json" },
        data,
        maxRedirects: 0,
      });
      expect(res.status(), `${method} ${url} ${status}`).toBe(status);
      expect(await res.text()).not.toContain("Scheduling");
    }
  }
  for (const url of ["/sitemap.xml", "/rss.xml"]) {
    const res = await request.get(url);
    expect(await res.text()).not.toContain("Scheduling");
  }
  const status = await ownerSend(request, "GET", "/api/admin/publish/status/");
  expect(JSON.stringify(status.json)).not.toContain("Scheduling");
});

test("E2E-14 [guard]: a saved version of a sub topic holds only title, course and text", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + sub, { note: SCHED2 })).status).toBe(200);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + sub, { note: { ...SCHED2, text: "Third text" } })).status).toBe(200);
  const res = await ownerSend(request, "GET", HISTORY + "?id=" + sub);
  expect(res.status).toBe(200);
  const versions = (res.json as { versions: unknown[] }).versions;
  expect(versions.length).toBeGreaterThanOrEqual(3);
  expect(JSON.stringify(versions)).not.toContain("parent");
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  const history = (file.entryHistory ?? {}) as Record<string, Record<string, unknown>>;
  const rows = (history.study_notes?.[sub] ?? []) as { data?: Record<string, unknown> }[];
  expect(rows.length).toBeGreaterThanOrEqual(3);
  for (const r of rows) {
    expect(r.data).toBeTruthy();
    expect(Object.keys(r.data ?? {}).sort()).toEqual(["course", "text", "title"]);
  }
});

// ---- Knowledge base screen (Step 3) ----

const PANEL = "/bright-warm-greenhouse/";
const SAVE_FAILED = "The note could not be saved. Try again, and check that you are signed in as the owner.";
const DELETE_FAILED = "The note could not be deleted. Try again, and check that you are signed in as the owner.";
const LOAD_FAILED = "The notes could not be loaded.";
const NONE = "None \u2014 this is a main topic";
const NETWORKS: NoteContent = { title: "Networks", course: "CS2106", text: "Packets travel in layers." };
const UNAVAILABLE = { status: 503, contentType: "application/json", body: '{"error":"unavailable"}' };

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"], [role="dialog"][aria-label="Add note"], [role="dialog"][aria-label="Edit note"]');
const h3 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 3, name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const field = (page: Page, name: "Title" | "Course" | "Text"): Locator => page.getByRole("textbox", { name, exact: true });
const mainSelect = (page: Page): Locator => page.getByLabel("Main topic", { exact: true });
const subList = (page: Page, mainTitle: string): Locator =>
  screenOf(page).getByRole("list", { name: "Sub topics of " + mainTitle, exact: true });
const courseList = (page: Page): Locator => screenOf(page).getByRole("list", { name: "Notes in CS2106", exact: true });

async function ownerPage(browser: Browser, width: number): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  return { context, page: await context.newPage() };
}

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
}

async function openKnowledgeBase(browser: Browser, width = 1280): Promise<{ context: BrowserContext; page: Page }> {
  const { context, page } = await ownerPage(browser, width);
  await chooseKnowledgeBase(page, width);
  await expect(h3(page, "Notes").or(page.getByRole("alert").filter({ hasText: LOAD_FAILED }))).toBeVisible();
  return { context, page };
}

async function fillSub(page: Page, note: NoteContent): Promise<void> {
  await field(page, "Title").fill(note.title);
  await field(page, "Text").fill(note.text);
}

test("E2E-01: the owner adds a sub topic under a main topic and it is listed beneath it", async ({ browser, request }) => {
  dbReset();
  await create(request, MAIN);
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await mainSelect(page).selectOption({ label: "Operating systems (CS2106)" });
  await fillSub(page, SCHED);
  await button(page, "Save note").click();

  const sub = subList(page, "Operating systems");
  await expect(sub.getByRole("button", { name: "Scheduling", exact: true })).toBeVisible();
  await expect(sub.getByRole("button", { name: "Operating systems", exact: true })).toHaveCount(0);
  await expect(button(courseList(page), "Operating systems")).toBeVisible();
  await context.close();
});

test("E2E-02: an opened main topic lists its sub topics by title and each opens", async ({ browser, request }) => {
  dbReset();
  const main = await create(request, MAIN);
  await create(request, SCHED, main);
  await create(request, { title: "Memory", course: "CS2106", text: "Paging maps pages to frames." }, main);
  const { context, page } = await openKnowledgeBase(browser);
  await button(courseList(page), "Operating systems").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  const heading = page.getByRole("heading", { name: "Sub topics", exact: true });
  await expect(heading).toBeVisible();
  const after = heading.locator("xpath=following::button[normalize-space()='Memory' or normalize-space()='Scheduling']");
  await expect(after).toHaveText(["Memory", "Scheduling"]);
  await after.nth(1).click();
  await expect(field(page, "Title")).toHaveValue("Scheduling");
  await expect(field(page, "Text")).toHaveValue(SCHED.text);
  await expect(field(page, "Course")).toHaveValue("CS2106");
  await context.close();
});

test("E2E-03: choosing a main topic fills and locks the course; the saved sub topic sits in that group", async ({ browser, request }) => {
  dbReset();
  await create(request, MAIN);
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await field(page, "Course").fill("ZZ9999");
  await mainSelect(page).selectOption({ label: "Operating systems (CS2106)" });
  await expect(field(page, "Course")).toHaveValue("CS2106");
  await expect(field(page, "Course")).toHaveAttribute("readonly", "");
  await fillSub(page, SCHED);
  await button(page, "Save note").click();
  await expect(courseList(page).getByRole("list", { name: "Sub topics of Operating systems", exact: true })).toBeVisible();
  await expect(subList(page, "Operating systems").getByRole("button", { name: "Scheduling", exact: true })).toBeVisible();
  await context.close();
});

test("E2E-06: notes saved before the change are top-level main topics with no sub topics", async ({ browser, request }) => {
  dbReset();
  await create(request, NETWORKS);
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  file.study_notes = (file.study_notes as Record<string, unknown>[]).map((n) => {
    const { parentId: _p, ...rest } = n;
    void _p;
    return rest;
  });
  fs.writeFileSync(DB_FILE, JSON.stringify(file));
  const { context, page } = await openKnowledgeBase(browser);
  await expect(button(courseList(page), "Networks")).toBeVisible();
  await expect(subList(page, "Networks")).toHaveCount(0);
  await button(courseList(page), "Networks").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(page.getByText("No sub topics yet", { exact: true })).toBeVisible();
  await expect(mainSelect(page)).toBeVisible();
  await expect(mainSelect(page)).toBeEnabled();
  await context.close();
});

test("E2E-07: the main topic choice never offers a sub topic", async ({ browser, request }) => {
  dbReset();
  const main = await create(request, MAIN);
  await create(request, NETWORKS);
  await create(request, SCHED, main);
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await expect(mainSelect(page)).toBeVisible();
  await expect(mainSelect(page).locator("option")).toHaveText([NONE, "Networks (CS2106)", "Operating systems (CS2106)"]);
  await context.close();
});

test("E2E-10: a main topic holding 50 sub topics refuses another and the form stays as typed", async ({ browser, request }) => {
  test.setTimeout(150_000);
  dbReset();
  const main = await create(request, MAIN);
  for (let i = 0; i < 50; i++) await create(request, { title: "Sub " + i, course: "CS2106", text: "Text " + i }, main);
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await mainSelect(page).selectOption({ label: "Operating systems (CS2106)" });
  await fillSub(page, { title: "Deadlocks", course: "CS2106", text: "Four conditions." });
  await button(page, "Save note").click();
  await expect(page.getByText("A main topic can hold at most 50 sub topics.", { exact: true })).toBeVisible();
  await expect(field(page, "Title")).toHaveValue("Deadlocks");
  await expect(field(page, "Text")).toHaveValue("Four conditions.");
  await expect(mainSelect(page).locator("option:checked")).toHaveText("Operating systems (CS2106)");
  await expect(screenOf(page).getByRole("button", { name: "Deadlocks", exact: true })).toHaveCount(0);
  await context.close();
});

test("E2E-11: a failed save under a main topic keeps the form and adds nothing", async ({ browser, request }) => {
  dbReset();
  await create(request, MAIN);
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await mainSelect(page).selectOption({ label: "Operating systems (CS2106)" });
  await fillSub(page, SCHED);
  await page.route("**/api/admin/study-notes/", (route) =>
    route.request().method() === "POST" ? route.fulfill(UNAVAILABLE) : route.continue(),
  );
  await button(page, "Save note").click();
  await expect(page.getByText(SAVE_FAILED, { exact: true })).toBeVisible();
  await expect(field(page, "Title")).toHaveValue(SCHED.title);
  await expect(field(page, "Text")).toHaveValue(SCHED.text);
  await expect(mainSelect(page).locator("option:checked")).toHaveText("Operating systems (CS2106)");
  const list = await ownerSend(request, "GET", NOTES);
  expect((list.json as { notes: unknown[] }).notes).toHaveLength(1);
  await context.close();
});

test("E2E-16: a failed list read offers Try again, and an older read never overwrites a newer one", async ({ browser, request }) => {
  dbReset();
  await create(request, MAIN);
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const body = (title: string): string =>
    JSON.stringify({ notes: [{ id: "a1b2c3d4-e5f6-4a1b-8c3d-4e5f6a1b2c3d", title, course: "CS2106", parentId: null }] });
  const isList = (url: string): boolean => {
    const u = new URL(url, base);
    return u.pathname === NOTES && u.search === "";
  };

  // Part one: one 503, then Try again shows the notes.
  const one = await ownerPage(browser, 1280);
  let reads = 0;
  await one.page.route("**/api/admin/study-notes/**", (route) => {
    const req = route.request();
    if (req.method() === "GET" && isList(req.url()) && reads++ === 0) return route.fulfill(UNAVAILABLE);
    return route.continue();
  });
  await chooseKnowledgeBase(one.page, 1280);
  await expect(one.page.getByText(LOAD_FAILED, { exact: true })).toBeVisible();
  await button(one.page, "Try again").click();
  await expect(button(screenOf(one.page), "Operating systems")).toBeVisible();
  await one.context.close();

  // Part two: the older read arrives last and is ignored.
  const two = await ownerPage(browser, 1280);
  let n = 0;
  await two.page.route("**/api/admin/study-notes/**", async (route) => {
    const req = route.request();
    if (req.method() !== "GET" || !isList(req.url())) return route.continue();
    const mine = ++n;
    if (mine === 1) return route.fulfill(UNAVAILABLE);
    if (mine === 2) {
      await new Promise((r) => setTimeout(r, 1500));
      return route.fulfill({ status: 200, contentType: "application/json", body: body("Old note") });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: body("New note") });
  });
  await chooseKnowledgeBase(two.page, 1280);
  await expect(two.page.getByText(LOAD_FAILED, { exact: true })).toBeVisible();
  await button(two.page, "Try again").click();
  await button(two.page, "Try again").click();
  const screen = screenOf(two.page);
  await expect(button(screen, "New note")).toBeVisible();
  await two.page.waitForTimeout(2000);
  await expect(button(screen, "New note")).toBeVisible();
  await expect(button(screen, "Old note")).toHaveCount(0);
  await two.context.close();
});

test("E2E-17: at 375 px a long sub topic title and the choice stay inside the screen in both themes", async ({ browser, request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const longTitle = "Sixty characters long title for the narrow screen check 1234";
  expect(longTitle).toHaveLength(60);
  await create(request, { title: longTitle, course: "CS2106", text: "Long." }, main);
  const { context, page } = await openKnowledgeBase(browser, 375);
  const nested = subList(page, "Operating systems");
  await expect(nested).toBeVisible();
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    expect(await nested.evaluate((el) => el.scrollWidth <= el.clientWidth), theme + ": nested list fits").toBe(true);
  }
  const select = mainSelect(page);
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await button(page, "Add note").click();
    await expect(select).toBeVisible();
    const doc = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(doc, theme + ": page fits").toBe(true);
    const box = await select.boundingBox();
    expect(box, "select box").not.toBeNull();
    const b = box as { x: number; width: number };
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(vw);
    await button(page, "Cancel").click();
    await expect(select).toHaveCount(0);
  }
  await context.close();
});

test("E2E-19: a main topic with a sub topic is not deleted; the sub topic form locks the choice; None frees the course", async ({ browser, request }) => {
  dbReset();
  const main = await create(request, MAIN);
  await create(request, SCHED, main);
  const { context, page } = await openKnowledgeBase(browser);
  await expect(subList(page, "Operating systems")).toBeVisible();
  await button(courseList(page).getByRole("listitem").first(), "Delete").first().click();
  const confirm = page.getByRole("group", { name: "Confirm delete", exact: true });
  await expect(confirm).toBeVisible();
  await button(confirm, "Cancel").click();
  await expect(confirm).toHaveCount(0);
  await expect(button(courseList(page), "Operating systems")).toBeVisible();

  await button(subList(page, "Operating systems"), "Scheduling").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(mainSelect(page)).toBeEnabled();
  await expect(mainSelect(page).locator("option:checked")).toHaveText("Operating systems (CS2106)");

  await button(page, "Cancel").click();
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await field(page, "Course").fill("ZZ9999");
  await mainSelect(page).selectOption({ label: "Operating systems (CS2106)" });
  await expect(field(page, "Course")).toHaveValue("CS2106");
  await mainSelect(page).selectOption({ label: NONE });
  await expect(field(page, "Course")).not.toHaveAttribute("readonly", "");
  await expect(field(page, "Course")).toHaveValue("ZZ9999");
  await context.close();
});
