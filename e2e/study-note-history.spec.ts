import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// A missing control fails after 15 s instead of waiting for the whole test timeout.
test.use({ actionTimeout: 15_000 });

// Shared fixtures. The tests of this file share one stand-in database file with the two older note specs
// (e2e/study-notes-by-course.spec.ts, e2e/notes-searchable-by-meaning.spec.ts), so every test starts with dbReset()
// and this file must never run in parallel with them.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

const NOTES = "/api/admin/study-notes/";
const ROUTE = "/api/admin/history/study-notes/";
const GONE = "99999999-9999-4999-8999-999999999999";

type NoteContent = { title: string; course: string; text: string };
const A1: NoteContent = { title: "Binary trees", course: "COMP2521", text: "A binary tree has at most two children per node." };
const A2: NoteContent = {
  title: "Binary trees and heaps",
  course: "COMP2521",
  text: "A binary tree has at most two children per node. A heap keeps its smallest key at the root.",
};
const A3: NoteContent = {
  title: "Trees, heaps and graphs",
  course: "COMP2521",
  text: "A binary tree has at most two children per node. A heap keeps its smallest key at the root. A graph has vertices and edges.",
};
const SORT: NoteContent = {
  title: "Sorting",
  course: "COMP2521",
  text: "Merge sort splits the list in half and merges the sorted halves.",
};

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({
  sub: "other-1",
  email: "mallory@example.test",
  name: "Mallory Intruder",
  emailVerified: true,
});

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({
    token: { ...claims },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
}

function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}

function dbBreak(): void {
  writeDbFile({ ...readDbFile(), unreachable: true });
}

function dbFix(): void {
  const { unreachable: _unreachable, ...rest } = readDbFile();
  void _unreachable;
  writeDbFile(rest);
}

type Sent = { status: number; text: string; json: unknown };

/** One request with `maxRedirects: 0`; `cookie` undefined sends none. */
async function send(
  request: APIRequestContext,
  method: string,
  url: string,
  cookie?: string,
  extra: { data?: string; contentType?: string } = {},
): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  if (extra.contentType !== undefined) headers["content-type"] = extra.contentType;
  const res = await request.fetch(url, { method, headers, data: extra.data, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

async function ownerSend(
  request: APIRequestContext,
  method: string,
  url: string,
  data?: unknown,
): Promise<Sent> {
  return send(request, method, url, await ownerCookie(), {
    data: data === undefined ? undefined : JSON.stringify(data),
    contentType: data === undefined ? undefined : "application/json",
  });
}

/** The owner `POST` of one note; returns its id. */
async function create(request: APIRequestContext, note: NoteContent): Promise<string> {
  const res = await ownerSend(request, "POST", NOTES, { note });
  expect(res.status, "create status").toBe(200);
  return (res.json as { id: string }).id;
}

/** The owner `PUT` of one note; returns the status. */
async function save(request: APIRequestContext, id: string, note: NoteContent): Promise<number> {
  const res = await ownerSend(request, "PUT", NOTES + "?id=" + id, { note });
  return res.status;
}

type NoteRead = { id: string; title: string; course: string; text: string };

async function readNote(request: APIRequestContext, id: string): Promise<NoteRead> {
  const res = await ownerSend(request, "GET", NOTES + "?id=" + id);
  expect(res.status, "read note status").toBe(200);
  return (res.json as { note: NoteRead }).note;
}

/** The note reads exactly this content. */
function expectNote(note: NoteRead, id: string, expected: NoteContent): void {
  expect(note.id).toBe(id);
  expect(note.title).toBe(expected.title);
  expect(note.course).toBe(expected.course);
  expect(note.text).toBe(expected.text);
}

type Version = { id: string; savedAt: string; title: string; status: string | null; current: boolean };

/** The owner `GET ROUTE?id=<id>`. */
async function historyOf(request: APIRequestContext, id: string): Promise<Sent & { versions: Version[] }> {
  const res = await ownerSend(request, "GET", ROUTE + "?id=" + id);
  const versions = ((res.json as { versions?: Version[] } | null)?.versions ?? []) as Version[];
  return { ...res, versions };
}

/** The `POST ROUTE` with `{ id, versionId }`, as the owner unless a cookie is given. */
async function restoreOf(request: APIRequestContext, id: string, versionId: string, cookie?: string): Promise<Sent> {
  if (cookie === undefined) return ownerSend(request, "POST", ROUTE, { id, versionId });
  return send(request, "POST", ROUTE, cookie, {
    data: JSON.stringify({ id, versionId }),
    contentType: "application/json",
  });
}

/** The id of the listed save with this title. */
function versionIdOf(versions: Version[], title: string): string {
  const found = versions.find((v) => v.title === title);
  expect(found, `a listed save titled ${title}`).toBeDefined();
  return (found as Version).id;
}

const titlesOf = (versions: Version[]): string[] => versions.map((v) => v.title);

/** SORT, then A1 (id n), then A2 and A3 as saves of n. */
async function threeSaves(request: APIRequestContext): Promise<{ n: string; sorting: string }> {
  const sorting = await create(request, SORT);
  const n = await create(request, A1);
  expect(await save(request, n, A2), "save A2").toBe(200);
  expect(await save(request, n, A3), "save A3").toBe(200);
  return { n, sorting };
}

test("E2E-01: every changed save of a note records one version, an unchanged or refused save records none, a note stored before saves were kept has none, and a delete removes the note's saves", async ({ request }) => {
  dbReset();

  // (1) the first save
  const n = await create(request, A1);
  const first = await historyOf(request, n);
  expect(first.status).toBe(200);
  expect(first.versions).toHaveLength(1);
  expect(first.versions[0].title).toBe("Binary trees");
  expect(first.versions[0].current).toBe(true);
  expect(first.versions[0].status).toBeNull();
  expect(new Date(first.versions[0].savedAt).toISOString()).toBe(first.versions[0].savedAt);
  expect(Object.keys(first.versions[0]).sort()).toEqual(["current", "id", "savedAt", "status", "title"]);
  expect(first.text).not.toContain("A binary tree has at most");
  expect(first.text).not.toContain("COMP2521");

  // (2) a changed save
  expect(await save(request, n, A2)).toBe(200);
  const second = await historyOf(request, n);
  expect(second.versions).toHaveLength(2);
  expect(titlesOf(second.versions)).toEqual(["Binary trees and heaps", "Binary trees"]);
  expect(second.versions.map((v) => v.current)).toEqual([true, false]);

  // (3) the same content again
  expect(await save(request, n, A2)).toBe(200);
  expect((await historyOf(request, n)).versions, "an unchanged save records nothing").toHaveLength(2);

  // (4) the same content with untrimmed course
  expect(await save(request, n, { ...A2, course: "  COMP2521  " })).toBe(200);
  expect((await historyOf(request, n)).versions, "a course that trims to the stored one records nothing").toHaveLength(2);

  // (5) a changed text
  const longer = A2.text + " Heaps are complete trees.";
  expect(await save(request, n, { ...A2, text: longer })).toBe(200);
  expect((await historyOf(request, n)).versions).toHaveLength(3);

  // (6) a changed course and text
  expect(await save(request, n, { ...A2, text: longer, course: "COMP2522" })).toBe(200);
  const sixth = await historyOf(request, n);
  expect(sixth.versions).toHaveLength(4);
  expect(sixth.versions[0].title).toBe("Binary trees and heaps");

  // (7) a refused save
  expect(await save(request, n, { ...A2, title: "" }), "an empty title is refused").toBe(400);
  expect((await historyOf(request, n)).versions).toHaveLength(4);

  // (8) a note stored before saves were kept
  const p = await create(request, { title: "Old note", course: "COMP2521", text: "Stored before saves were kept." });
  const { entryHistory: _entryHistory, ...withoutHistory } = readDbFile();
  void _entryHistory;
  writeDbFile(withoutHistory);
  const old = await historyOf(request, p);
  expect(old.status).toBe(200);
  expect(old.json).toEqual({ versions: [] });
  expect(await save(request, p, { title: "Old note", course: "COMP2521", text: "Stored before saves were kept." })).toBe(200);
  expect((await historyOf(request, p)).json).toEqual({ versions: [] });
  expect(await save(request, p, { title: "Old note renamed", course: "COMP2521", text: "Stored before saves were kept." })).toBe(200);
  const renamed = await historyOf(request, p);
  expect(renamed.versions).toHaveLength(1);
  expect(renamed.versions[0].title).toBe("Old note renamed");
  expect(renamed.versions[0].current).toBe(true);

  // (9) a delete
  const deleted = await ownerSend(request, "DELETE", NOTES + "?id=" + n);
  expect(deleted.status).toBe(200);
  expect(deleted.json).toEqual({ deleted: true });
  const gone = await historyOf(request, n);
  expect(gone.status).toBe(200);
  expect(gone.json).toEqual({ versions: [] });
  expect((await historyOf(request, p)).versions).toHaveLength(1);
});

test("E2E-02: a note keeps its last 20 saves, one note's saves never touch another's, and a restore counts as a save", async ({ request }) => {
  dbReset();

  const m = await create(request, { title: "Other 1", course: "COMP2521", text: "Other text 1" });
  for (const i of [2, 3]) {
    expect(await save(request, m, { title: "Other " + i, course: "COMP2521", text: "Other text " + i })).toBe(200);
  }
  const n = await create(request, { title: "Save 1", course: "COMP2521", text: "Text 1" });
  for (let i = 2; i <= 22; i++) {
    expect(await save(request, n, { title: "Save " + i, course: "COMP2521", text: "Text " + i }), "save " + i).toBe(200);
  }

  const afterTwentyTwo = await historyOf(request, n);
  expect(afterTwentyTwo.versions).toHaveLength(20);
  expect(titlesOf(afterTwentyTwo.versions)).toEqual(Array.from({ length: 20 }, (_, k) => "Save " + (22 - k)));
  expect(afterTwentyTwo.versions.map((v) => v.current)).toEqual([true, ...Array.from({ length: 19 }, () => false)]);
  expect(titlesOf(afterTwentyTwo.versions)).not.toContain("Save 1");
  expect(titlesOf(afterTwentyTwo.versions)).not.toContain("Save 2");
  expect(titlesOf((await historyOf(request, m)).versions)).toEqual(["Other 3", "Other 2", "Other 1"]);

  expect(await save(request, n, { title: "Save 23", course: "COMP2521", text: "Text 23" })).toBe(200);
  const afterTwentyThree = await historyOf(request, n);
  expect(afterTwentyThree.versions).toHaveLength(20);
  expect(afterTwentyThree.versions[0].title).toBe("Save 23");
  expect(afterTwentyThree.versions[19].title).toBe("Save 4");
  expect((await historyOf(request, m)).versions).toHaveLength(3);

  const restored = await restoreOf(request, n, versionIdOf(afterTwentyThree.versions, "Save 4"));
  expect(restored.status).toBe(200);
  expect(restored.json).toEqual({ restored: true });
  const afterRestore = await historyOf(request, n);
  expect(afterRestore.versions).toHaveLength(20);
  expect(afterRestore.versions[0].title).toBe("Save 4");
  expect(afterRestore.versions[0].current).toBe(true);
  expect(afterRestore.versions[1].title).toBe("Save 23");
  expect(afterRestore.versions[19].title).toBe("Save 5");
  expect((await historyOf(request, m)).versions).toHaveLength(3);
});

test("E2E-03: the route refuses a malformed, newest, unknown or wrongly-methoded request and changes nothing", async ({ request }) => {
  dbReset();
  const { n } = await threeSaves(request);
  const versions = (await historyOf(request, n)).versions;
  const cookie = await ownerCookie();
  const json = { contentType: "application/json" };
  const body = (value: unknown) => ({ ...json, data: JSON.stringify(value) });

  const invalid = { error: "invalid" };
  const notFound = { error: "not-found" };

  const bareGet = await send(request, "GET", ROUTE + "?id=not-an-id", cookie);
  expect([bareGet.status, bareGet.json]).toEqual([400, invalid]);

  const noId = await send(request, "GET", ROUTE, cookie);
  expect([noId.status, noId.json]).toEqual([400, invalid]);

  const unknownNote = await send(request, "GET", ROUTE + "?id=" + GONE, cookie);
  expect([unknownNote.status, unknownNote.json]).toEqual([200, { versions: [] }]);

  const brokenBody = await send(request, "POST", ROUTE, cookie, { data: "{", contentType: "application/json" });
  expect([brokenBody.status, brokenBody.json]).toEqual([400, invalid]);

  expect((await send(request, "POST", ROUTE, cookie, body({ id: "bad", versionId: "1" }))).status).toBe(400);
  expect((await send(request, "POST", ROUTE, cookie, body({ id: n, versionId: "abc" }))).status).toBe(400);
  expect((await send(request, "POST", ROUTE, cookie, body({ versionId: "1" }))).status).toBe(400);

  const unknownSave = await send(request, "POST", ROUTE, cookie, body({ id: n, versionId: "999999" }));
  expect([unknownSave.status, unknownSave.json]).toEqual([404, notFound]);

  const newest = await send(request, "POST", ROUTE, cookie, body({ id: n, versionId: versions[0].id }));
  expect([newest.status, newest.json], "the newest save cannot be restored").toEqual([400, invalid]);

  const unknownNoteRestore = await send(request, "POST", ROUTE, cookie, body({ id: GONE, versionId: "1" }));
  expect([unknownNoteRestore.status, unknownNoteRestore.json]).toEqual([404, notFound]);

  expect((await send(request, "PUT", ROUTE, cookie)).status).toBe(405);
  expect((await send(request, "DELETE", ROUTE, cookie)).status).toBe(405);

  expectNote(await readNote(request, n), n, A3);
  expect(titlesOf((await historyOf(request, n)).versions)).toEqual([
    "Trees, heaps and graphs",
    "Binary trees and heaps",
    "Binary trees",
  ]);
});

test("E2E-04: a restore writes the saved title, course and text back, records one new save, leaves other notes alone and records nothing for identical content", async ({ request }) => {
  dbReset();
  const { n, sorting } = await threeSaves(request);
  const before = (await historyOf(request, n)).versions;
  const olderIds = ["Binary trees", "Binary trees and heaps", "Trees, heaps and graphs"].map((t) => versionIdOf(before, t));

  // the first restore
  const first = await restoreOf(request, n, versionIdOf(before, "Binary trees"));
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ restored: true });
  expectNote(await readNote(request, n), n, A1);
  const afterFirst = (await historyOf(request, n)).versions;
  expect(afterFirst).toHaveLength(4);
  expect(titlesOf(afterFirst)).toEqual(["Binary trees", "Trees, heaps and graphs", "Binary trees and heaps", "Binary trees"]);
  expect(afterFirst.map((v) => v.current)).toEqual([true, false, false, false]);
  expect(afterFirst.slice(1).map((v) => v.id)).toEqual([olderIds[2], olderIds[1], olderIds[0]]);

  // the other note
  expectNote(await readNote(request, sorting), sorting, SORT);
  expect((await historyOf(request, sorting)).versions).toHaveLength(1);

  // a different save, then the same save again
  const heapsId = versionIdOf(afterFirst, "Binary trees and heaps");
  const second = await restoreOf(request, n, heapsId);
  expect(second.status).toBe(200);
  const afterSecond = (await historyOf(request, n)).versions;
  expect(afterSecond).toHaveLength(5);
  expect(afterSecond[0].title).toBe("Binary trees and heaps");

  const repeated = await restoreOf(request, n, heapsId);
  expect(repeated.status).toBe(200);
  expect((await historyOf(request, n)).versions, "identical content records nothing").toHaveLength(5);

  // a note whose course changed
  const c = await create(request, { title: "Graphs", course: "COMP2521", text: "Edges join vertices." });
  expect(await save(request, c, { title: "Graphs", course: "COMP2522", text: "Edges join vertices." })).toBe(200);
  const cVersions = (await historyOf(request, c)).versions;
  expect(cVersions).toHaveLength(2);
  const restoredC = await restoreOf(request, c, cVersions[1].id);
  expect(restoredC.status).toBe(200);
  expect((await readNote(request, c)).course).toBe("COMP2521");
  const list = await ownerSend(request, "GET", NOTES);
  expect(list.status).toBe(200);
  const notes = (list.json as { notes: { id: string; course: string }[] }).notes;
  expect(notes[0].id).toBe(c);
  expect(notes[0].course).toBe("COMP2521");
});

test("E2E-05: only the owner can list or restore a note's saves, and nothing leaks or changes when the database is unreachable", async ({ request }) => {
  dbReset();
  const { n } = await threeSaves(request);
  const versions = (await historyOf(request, n)).versions;
  expect(versions).toHaveLength(3);
  const restoreBody = JSON.stringify({ id: n, versionId: versions[2].id });

  const callers: { cookie: string | undefined; status: number; body: unknown }[] = [
    { cookie: undefined, status: 401, body: { error: "not-signed-in" } },
    { cookie: await otherCookie(), status: 403, body: { error: "not-allowed" } },
  ];

  async function refusals(): Promise<Sent[]> {
    const sent: Sent[] = [];
    for (const caller of callers) {
      sent.push(await send(request, "GET", ROUTE + "?id=" + n, caller.cookie));
      sent.push(await send(request, "POST", ROUTE, caller.cookie, { data: restoreBody, contentType: "application/json" }));
    }
    return sent;
  }

  function expectRefused(sent: Sent[]): void {
    expect(sent).toHaveLength(4);
    sent.forEach((reply, index) => {
      const caller = callers[Math.floor(index / 2)];
      expect(reply.status).toBe(caller.status);
      expect(reply.json).toEqual(caller.body);
      for (const word of ["Binary trees", "heaps", "graph", "COMP2521"]) expect(reply.text).not.toContain(word);
    });
  }

  expectRefused(await refusals());
  expectNote(await readNote(request, n), n, A3);
  expect((await historyOf(request, n)).versions).toHaveLength(3);

  dbBreak();
  try {
    expectRefused(await refusals());
    const owner = await ownerSend(request, "GET", ROUTE + "?id=" + n);
    expect([owner.status, owner.json]).toEqual([503, { error: "unavailable" }]);
  } finally {
    dbFix();
  }
  expect((await historyOf(request, n)).versions).toHaveLength(3);
});

// ---- Step 2: the History control and the restore flow on the notes screen ----

const SEARCH_SETTING = process.env.DEEPINFRA_API_KEY ?? "";
const SEARCH_DIR = SEARCH_SETTING.startsWith(STAND_IN_PREFIX) ? SEARCH_SETTING.slice(STAND_IN_PREFIX.length) : "";

// The stand-in search directory (the setting DEEPINFRA_API_KEY without its `stand-in:` prefix).
function searchReset(): void {
  expect(SEARCH_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(SEARCH_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.resolve(SEARCH_DIR), { recursive: true });
}

const PANEL = "/bright-warm-greenhouse/";
const LOAD_FAILED = "The notes could not be loaded.";
const QUESTION_CLEAN = "Restore this save? It replaces the current saved content.";
const QUESTION_DIRTY = "Restore this save? Your unsaved changes will be lost.";
const RESTORE_FAILED = "The save could not be restored. Try again, and check that you are signed in as the owner.";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"]');
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const h2 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 2, name, exact: true });
const h3 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 3, name, exact: true });
const field = (page: Page, name: "Title" | "Course" | "Text"): Locator => page.getByRole("textbox", { name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const reEscape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alertOf = (page: Page, text: string): Locator =>
  page.getByRole("alert").filter({ hasText: new RegExp("^" + reEscape(text) + "$") });
const top = (page: Page, text: string | RegExp): Locator =>
  page.locator('section[aria-label="Admin"] > header').getByRole("status").filter({ hasText: text });

const historyRegion = (page: Page): Locator => page.getByRole("region", { name: "Entry history", exact: true });
const savedList = (page: Page): Locator => historyRegion(page).getByRole("list", { name: "Saved versions", exact: true });
const savedItems = (page: Page): Locator => savedList(page).getByRole("listitem");
const savedItem = (page: Page, title: string): Locator =>
  savedItems(page).filter({ has: page.getByText(title, { exact: true }) });
const historyButton = (page: Page): Locator => button(screenOf(page), "History");
const questionOf = (page: Page): Locator => historyRegion(page).getByText(/^Restore this save\?/);

/** The saved titles in list order: the text right after each item's `time`. */
async function savedTitles(page: Page): Promise<string[]> {
  return savedItems(page).locator("time").evaluateAll((els) => els.map((el) => el.nextElementSibling?.textContent ?? ""));
}

async function chooseKnowledgeBase(page: Page, width: number): Promise<void> {
  await expect(h2(page, "Overview")).toBeVisible();
  if (width >= 768) {
    const item = button(adminMenu(page), "Knowledge base");
    await expect(item).toBeVisible();
    await item.click();
  } else {
    await button(mainBar(page), "Menu").click();
    const item = button(sheetOf(page), "Knowledge base");
    await expect(item).toBeVisible();
    await item.click();
  }
}

async function waitForNotesScreen(page: Page): Promise<void> {
  await expect(screenOf(page)).toBeVisible();
  await expect(h3(page, "Notes").or(page.getByRole("alert").filter({ hasText: LOAD_FAILED }))).toBeVisible();
}

async function newOwnerContext(
  browser: Browser,
  width: number,
  options: { light?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height: 800 },
    colorScheme: options.light ? "light" : undefined,
  });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  if (options.light) {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      try {
        localStorage.removeItem("theme");
      } catch {
        /* none */
      }
    });
  }
  return { context, page };
}

async function openKnowledgeBase(
  browser: Browser,
  width = 1280,
  options: { light?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const { context, page } = await newOwnerContext(browser, width, options);
  await page.goto(PANEL);
  await chooseKnowledgeBase(page, width);
  await waitForNotesScreen(page);
  return { context, page };
}

/** Opens the note with this title from the list and waits for its form. */
async function openNote(page: Page, title: string): Promise<void> {
  await button(screenOf(page), title).click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Title")).toHaveValue(title);
}

/** Leaves the form with Cancel, going through the leave prompt when it is asked. */
async function leaveEditor(page: Page): Promise<void> {
  await button(screenOf(page), "Cancel").click();
  const leave = button(page, "Leave without saving");
  await expect(h3(page, "Notes").or(leave)).toBeVisible();
  if (await leave.isVisible()) await leave.click();
  await expect(h3(page, "Notes")).toBeVisible();
}

/** Clicks Restore on the save with this title and confirms. */
async function restoreSave(page: Page, title: string): Promise<void> {
  await button(savedItem(page, title), "Restore").click();
  await button(historyRegion(page), "Confirm restore").click();
}

// A copy of `contrastOf` in e2e/notes-searchable-by-meaning.spec.ts (it is not exported there).
async function contrastOf(locator: Locator): Promise<number> {
  return locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): [number, number, number, number] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [
        number,
        number,
        number,
        number,
      ];
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg: [number, number, number, number] = [255, 255, 255, 1];
    for (const node of chain.reverse()) bg = over(rgba(getComputedStyle(node).backgroundColor), bg);
    const fg = over(rgba(getComputedStyle(el).color), bg);
    const lum = (c: number[]): number => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

/** Counts the requests of one method to the history route. */
function countRequests(page: Page, method: string): () => number {
  let count = 0;
  page.on("request", (req) => {
    if (req.method() === method && new URL(req.url()).pathname === ROUTE) count += 1;
  });
  return () => count;
}

test("E2E-06: the owner opens a note's saves, restores the oldest, and the editor, the saves list and the API agree", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  const { n, sorting } = await threeSaves(request);
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(3);
  expect(await savedTitles(page)).toEqual(["Trees, heaps and graphs", "Binary trees and heaps", "Binary trees"]);
  const items = savedItems(page);
  await expect(items.nth(0).getByText("Current", { exact: true })).toBeVisible();
  await expect(button(items.nth(0), "Restore")).toHaveCount(0);
  await expect(button(items.nth(1), "Restore")).toHaveCount(1);
  await expect(button(items.nth(2), "Restore")).toHaveCount(1);

  await button(savedItem(page, "Binary trees"), "Restore").click();
  await expect(historyRegion(page).getByText(QUESTION_CLEAN, { exact: true })).toBeVisible();
  await button(historyRegion(page), "Confirm restore").click();

  const restored = screenOf(page).getByText("Save restored", { exact: true });
  await expect(restored).toBeVisible();
  await expect(field(page, "Title")).toHaveValue("Binary trees");
  await expect(field(page, "Course")).toHaveValue("COMP2521");
  await expect(field(page, "Text")).toHaveValue(A1.text);
  await expect(savedItems(page)).toHaveCount(4);
  expect(await savedTitles(page)).toEqual(["Binary trees", "Trees, heaps and graphs", "Binary trees and heaps", "Binary trees"]);
  await expect(savedList(page).getByText("Current", { exact: true })).toHaveCount(1);
  await expect(savedItems(page).nth(0).getByText("Current", { exact: true })).toBeVisible();
  await expect(questionOf(page)).toHaveCount(0);
  await expect(restored).toBeVisible();

  expectNote(await readNote(request, n), n, A1);
  expect((await historyOf(request, n)).versions).toHaveLength(4);
  expectNote(await readNote(request, sorting), sorting, SORT);
  expect((await historyOf(request, sorting)).versions).toHaveLength(1);
  await context.close();
});

test("E2E-08: a restore that changes the course moves the note back under its earlier course", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  await create(request, SORT);
  const n = await create(request, A1);
  expect(await save(request, n, { ...A1, course: "COMP2522" })).toBe(200);
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Binary trees");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(2);
  await button(savedItems(page).filter({ has: button(page, "Restore") }), "Restore").click();
  await button(historyRegion(page), "Confirm restore").click();
  await expect(field(page, "Course")).toHaveValue("COMP2521");

  await leaveEditor(page);
  const screen = screenOf(page);
  await expect(screen.getByRole("heading", { level: 4, name: "COMP2521", exact: true })).toHaveCount(1);
  await expect(screen.getByRole("heading", { level: 4, name: "COMP2522", exact: true })).toHaveCount(0);
  const group = screen.getByRole("list", { name: "Notes in COMP2521", exact: true });
  await expect(button(group, "Binary trees")).toBeVisible();
  await expect(button(group, "Sorting")).toBeVisible();
  await context.close();
});

test("E2E-09: a note with 22 saves lists the newest 20, the newest marked Current", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  await create(request, { title: "Other 1", course: "COMP2521", text: "Other text 1" });
  const n = await create(request, { title: "Save 1", course: "COMP2521", text: "Text 1" });
  for (let i = 2; i <= 22; i++) {
    expect(await save(request, n, { title: "Save " + i, course: "COMP2521", text: "Text " + i }), "save " + i).toBe(200);
  }
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Save 22");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(20);
  expect(await savedTitles(page)).toEqual(Array.from({ length: 20 }, (_, k) => "Save " + (22 - k)));
  await expect(savedItems(page).nth(0).getByText("Current", { exact: true })).toBeVisible();
  await expect(button(savedList(page), "Restore")).toHaveCount(19);
  await expect(savedItem(page, "Save 1")).toHaveCount(0);
  await expect(savedItem(page, "Save 2")).toHaveCount(0);
  await context.close();
});

test("E2E-10: a note stored before saves were kept lists no saves and offers no restore", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  await create(request, { title: "Old note", course: "COMP2521", text: "Stored before saves were kept." });
  const { entryHistory: _entryHistory, ...withoutHistory } = readDbFile();
  void _entryHistory;
  writeDbFile(withoutHistory);
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Old note");
  await historyButton(page).click();
  await expect(screenOf(page).getByText("No earlier saves yet", { exact: true })).toBeVisible();
  await expect(savedList(page)).toHaveCount(0);
  await expect(button(screenOf(page), "Restore")).toHaveCount(0);
  await context.close();
});

test("E2E-11: the add form has no History button, and a note with one save lists it as Current with no Restore", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  await create(request, SORT);
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await button(screenOf(page), "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await expect(field(page, "Title")).toBeVisible();
  await expect(historyButton(page)).toHaveCount(0);
  await leaveEditor(page);

  await openNote(page, "Sorting");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(1);
  expect(await savedTitles(page)).toEqual(["Sorting"]);
  await expect(savedItems(page).nth(0).getByText("Current", { exact: true })).toBeVisible();
  await expect(button(savedList(page), "Restore")).toHaveCount(0);
  await context.close();
});

test("E2E-12: History toggles, and the panel closes when another note is opened, the form is left or a save succeeds", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  await threeSaves(request);
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(historyRegion(page)).toBeVisible();
  await historyButton(page).click();
  await expect(historyRegion(page)).toHaveCount(0);
  await expect(historyButton(page)).toHaveAttribute("aria-expanded", "false");
  await historyButton(page).click();
  await expect(historyRegion(page)).toBeVisible();
  await expect(historyButton(page)).toHaveAttribute("aria-expanded", "true");

  await leaveEditor(page);
  await openNote(page, "Sorting");
  await expect(historyButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(historyRegion(page)).toHaveCount(0);

  await historyButton(page).click();
  await expect(historyRegion(page)).toBeVisible();
  await field(page, "Text").fill("Merge sort splits the list in half.");
  await button(screenOf(page), "Save").click();
  await expect(screenOf(page).getByText("Note saved", { exact: true })).toBeVisible();
  await openNote(page, "Sorting");
  await expect(historyButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(historyRegion(page)).toHaveCount(0);
  await context.close();
});

test("E2E-13: at 375 px the saves list and the question fit and stay readable in both themes", async ({ browser, request }) => {
  test.setTimeout(150_000);
  dbReset();
  await threeSaves(request);
  const { context, page } = await openKnowledgeBase(browser, 375, { light: true });
  const html = page.locator("html");

  for (const theme of ["light", "dark"] as const) {
    if ((await html.getAttribute("data-theme")) !== theme) {
      await button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
    }
    await expect(html).toHaveAttribute("data-theme", theme);

    await openNote(page, "Trees, heaps and graphs");
    await historyButton(page).click();
    await expect(savedItems(page)).toHaveCount(3);
    const items = savedItems(page);
    const titles = ["Trees, heaps and graphs", "Binary trees and heaps", "Binary trees"];
    for (let i = 0; i < 3; i++) {
      const item = items.nth(i);
      expect(await item.locator("time").innerText(), theme + ": time " + i).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
      await expect(item.getByText(titles[i], { exact: true })).toBeVisible();
      if (i === 0) {
        await expect(item.getByText("Current", { exact: true })).toBeVisible();
        await expect(button(item, "Restore")).toHaveCount(0);
      } else {
        await expect(button(item, "Restore")).toHaveCount(1);
      }
      expect(await contrastOf(item.locator("time")), theme + ": time contrast " + i).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOf(item.getByText(titles[i], { exact: true })), theme + ": title contrast " + i).toBeGreaterThanOrEqual(4.5);
    }
    expect(await contrastOf(button(items.nth(1), "Restore")), theme + ": button contrast").toBeGreaterThanOrEqual(4.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme + ": page width").toBeLessThanOrEqual(375);

    await button(savedItem(page, "Binary trees"), "Restore").click();
    await expect(historyRegion(page).getByText(QUESTION_CLEAN, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme + ": page width with the question").toBeLessThanOrEqual(375);
    await button(historyRegion(page), "Cancel restore").click();
    await expect(questionOf(page)).toHaveCount(0);
    await leaveEditor(page);
  }
  await context.close();
});

test("E2E-14: at 375 px a 200-character title in the saves list wraps inside the screen", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  const n = await create(request, { title: "Q".repeat(200), course: "COMP2521", text: "t" });
  expect(await save(request, n, { title: "R".repeat(200), course: "COMP2521", text: "t" })).toBe(200);
  const { context, page } = await openKnowledgeBase(browser, 375);

  await button(screenOf(page), "R".repeat(200)).click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    const item = savedItems(page).nth(i);
    const size = await item.evaluate((el) => ({ w: el.scrollWidth, cw: el.clientWidth }));
    expect(size.w, "item " + i + " scrollWidth").toBeLessThanOrEqual(size.cw);
    const right = await item.locator("time").evaluate((el) => el.nextElementSibling?.getBoundingClientRect().right ?? Number.MAX_VALUE);
    expect(right, "title " + i + " right edge").toBeLessThanOrEqual(375);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await context.close();
});

test("E2E-15: cancelling a restore or reloading with the question open changes nothing, and unsaved edits are named in the question", async ({ browser, request }) => {
  test.setTimeout(150_000);
  dbReset();
  searchReset();
  const { n } = await threeSaves(request);
  const first = await openKnowledgeBase(browser, 1280);
  const posts = countRequests(first.page, "POST");
  const page = first.page;

  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(3);

  // (1) cancel
  await button(savedItem(page, "Binary trees"), "Restore").click();
  await expect(historyRegion(page).getByText(QUESTION_CLEAN, { exact: true })).toBeVisible();
  await button(historyRegion(page), "Cancel restore").click();
  await expect(questionOf(page)).toHaveCount(0);
  await expect(field(page, "Title")).toHaveValue("Trees, heaps and graphs");
  expect(posts(), "cancel sends no POST").toBe(0);

  // (2) reload with the question open
  await button(savedItem(page, "Binary trees"), "Restore").click();
  await expect(questionOf(page)).toBeVisible();
  await page.reload();
  expect(posts(), "reload sends no POST").toBe(0);
  expectNote(await readNote(request, n), n, A3);
  expect((await historyOf(request, n)).versions).toHaveLength(3);
  await first.context.close();

  // (3) unsaved edits
  const second = await openKnowledgeBase(browser, 1280);
  const next = second.page;
  await openNote(next, "Trees, heaps and graphs");
  await historyButton(next).click();
  await expect(savedItems(next)).toHaveCount(3);
  await field(next, "Text").fill(A3.text + " Extra.");
  await button(savedItem(next, "Binary trees and heaps"), "Restore").click();
  await expect(historyRegion(next).getByText(QUESTION_DIRTY, { exact: true })).toBeVisible();
  await button(historyRegion(next), "Cancel restore").click();
  await expect(questionOf(next)).toHaveCount(0);
  await expect(field(next, "Text")).toHaveValue(A3.text + " Extra.");
  await button(savedItem(next, "Binary trees and heaps"), "Restore").click();
  await button(historyRegion(next), "Confirm restore").click();
  await expect(field(next, "Text")).toHaveValue(A2.text);
  await expect(field(next, "Title")).toHaveValue("Binary trees and heaps");
  await expect(screenOf(next).getByText("Save restored", { exact: true })).toBeVisible();
  await second.context.close();
});

test("E2E-18: restoring a note deleted elsewhere shows the failure, closes the question and brings nothing back", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  const { n } = await threeSaves(request);
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(3);
  const deleted = await ownerSend(request, "DELETE", NOTES + "?id=" + n);
  expect(deleted.status).toBe(200);

  await restoreSave(page, "Binary trees");
  await expect(alertOf(page, RESTORE_FAILED)).toBeVisible();
  await expect(questionOf(page)).toHaveCount(0);

  const list = await ownerSend(request, "GET", NOTES);
  const notes = (list.json as { notes: { id: string; title: string }[] }).notes;
  expect(notes.map((note) => note.title)).toEqual(["Sorting"]);
  expect(notes.some((note) => note.id === n)).toBe(false);
  expect((await historyOf(request, n)).json).toEqual({ versions: [] });

  await leaveEditor(page);
  await page.reload();
  await chooseKnowledgeBase(page, 1280);
  await waitForNotesScreen(page);
  await expect(button(screenOf(page), "Sorting")).toBeVisible();
  for (const title of ["Binary trees", "Trees, heaps and graphs", "Binary trees and heaps"]) {
    await expect(button(screenOf(page), title)).toHaveCount(0);
  }
  await context.close();
});

test("E2E-19: a history that cannot load and a restore that cannot be sent each show their message and change nothing", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  const { n } = await threeSaves(request);
  const { context, page } = await openKnowledgeBase(browser, 1280);

  // (a) the list cannot be loaded
  let gets = 0;
  const failGets = async (route: import("@playwright/test").Route): Promise<void> => {
    if (route.request().method() === "GET") {
      gets += 1;
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
      return;
    }
    await route.continue();
  };
  const onRoute = (url: URL): boolean => url.pathname === ROUTE;
  await page.route(onRoute, failGets);
  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(alertOf(page, "The history could not be loaded.")).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(screenOf(page).getByText("No earlier saves yet", { exact: true })).toHaveCount(0);
  expect(gets, "one load request").toBe(1);

  // (b) the restore cannot be sent
  await page.unroute(onRoute, failGets);
  await historyButton(page).click();
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(3);
  await field(page, "Text").fill(A3.text + " Extra.");
  await button(savedItem(page, "Binary trees"), "Restore").click();
  const abortPosts = async (route: import("@playwright/test").Route): Promise<void> => {
    if (route.request().method() === "POST") {
      await route.abort();
      return;
    }
    await route.continue();
  };
  await page.route(onRoute, abortPosts);
  await button(historyRegion(page), "Confirm restore").click();
  await expect(alertOf(page, RESTORE_FAILED)).toBeVisible();
  await expect(field(page, "Text")).toHaveValue(A3.text + " Extra.");
  await expect(field(page, "Title")).toHaveValue("Trees, heaps and graphs");
  await expect(savedItems(page)).toHaveCount(3);
  expectNote(await readNote(request, n), n, A3);
  expect((await historyOf(request, n)).versions).toHaveLength(3);
  await context.close();
});

test("E2E-20: a double tap on Confirm restore sends one request, and a later restore of another save sends a second", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  await threeSaves(request);
  const { context, page } = await openKnowledgeBase(browser, 1280);
  const posts = countRequests(page, "POST");

  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(3);
  await button(savedItem(page, "Binary trees"), "Restore").click();
  await button(historyRegion(page), "Confirm restore").dblclick();
  await expect(savedItems(page)).toHaveCount(4);
  await expect(button(historyRegion(page), "Confirm restore")).toHaveCount(0);
  expect(posts(), "one POST after the double tap").toBe(1);

  await restoreSave(page, "Binary trees and heaps");
  await expect(savedItems(page)).toHaveCount(5);
  expect((await savedTitles(page))[0]).toBe("Binary trees and heaps");
  expect(posts(), "two POSTs in all").toBe(2);
  await context.close();
});

test("E2E-21: a restore leaves the top bar and the public pages as they were", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  await threeSaves(request);
  const addresses = ["/", "/blog/", "/rss.xml", "/sitemap.xml"];
  async function fetchPublic(): Promise<{ status: number; text: string }[]> {
    const out: { status: number; text: string }[] = [];
    for (const address of addresses) {
      const res = await request.get(address);
      out.push({ status: res.status(), text: await res.text() });
    }
    return out;
  }
  const before = await fetchPublic();
  const { context, page } = await openKnowledgeBase(browser, 1280);
  await expect(top(page, "No changes waiting")).toBeVisible();

  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(3);
  await restoreSave(page, "Binary trees");
  await expect(screenOf(page).getByText("Save restored", { exact: true })).toBeVisible();
  await expect(field(page, "Title")).toHaveValue("Binary trees");
  await expect(top(page, "No changes waiting")).toBeVisible();

  const after = await fetchPublic();
  for (let i = 0; i < addresses.length; i++) {
    expect(before[i].status, addresses[i] + " before").toBe(200);
    expect(after[i].status, addresses[i] + " after").toBe(200);
    expect(after[i].text, addresses[i] + " is unchanged").toBe(before[i].text);
    for (const word of ["A binary tree has at most", "A heap keeps", "Binary trees"]) {
      expect(before[i].text, addresses[i] + " before has no " + word).not.toContain(word);
      expect(after[i].text, addresses[i] + " after has no " + word).not.toContain(word);
    }
  }
  await context.close();
});

// ---- Step 3: searching is set up again after a restore; the docs say it ----

const SEARCH_API = "/api/admin/study-notes/searching/";

// Helpers copied from e2e/notes-searchable-by-meaning.spec.ts (they are not exported there).
function mark(name: string, content = ""): void {
  fs.mkdirSync(SEARCH_DIR, { recursive: true });
  fs.writeFileSync(path.join(SEARCH_DIR, name), content);
}

function unmark(name: string): void {
  fs.rmSync(path.join(SEARCH_DIR, name), { force: true });
}

/** What the stand-in search service received, one entry per request. */
function received(): { input: string[] }[] {
  const file = path.join(SEARCH_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { input: string[] });
}

function hashOf(title: string, text: string): string {
  return createHash("sha256").update(title + "\n" + text, "utf8").digest("hex");
}

/** The owner set-up of one note. */
async function setUp(request: APIRequestContext, id: string): Promise<{ status: number; json: unknown }> {
  const res = await request.fetch(SEARCH_API + "?id=" + id, {
    method: "POST",
    headers: { cookie: await ownerCookie() },
    maxRedirects: 0,
  });
  return { status: res.status(), json: await res.json() };
}

/** The owner read of every note's status. */
async function states(request: APIRequestContext): Promise<{ id: string; searchable: boolean }[]> {
  const res = await request.fetch(SEARCH_API, {
    method: "GET",
    headers: { cookie: await ownerCookie() },
    maxRedirects: 0,
  });
  expect(res.status(), "states status").toBe(200);
  return ((await res.json()) as { states: { id: string; searchable: boolean }[] }).states;
}

type StoredPart = { noteId: string; ordinal: number; noteHash: string };

function partsOf(id: string): StoredPart[] {
  const parts = (readDbFile().study_note_parts ?? []) as StoredPart[];
  return parts.filter((p) => p.noteId === id).sort((a, b) => a.ordinal - b.ordinal);
}

/** git grep (untracked files included, because the implementer never stages); returns the sorted matching file names. */
function gitGrepFiles(pattern: string, flags: string[], paths: string[]): string[] {
  const r = spawnSync("git", ["grep", "--untracked", "-l", ...flags, "-e", pattern, "--", ...paths], { encoding: "utf8" });
  if (r.status !== 0 && r.status !== 1) throw new Error(`git grep failed with status ${r.status}: ${r.stderr}`);
  return r.stdout
    .split("\n")
    .filter((line) => line !== "")
    .sort();
}

const rowOf = (page: Page, title: string): Locator =>
  screenOf(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: title, exact: true }) });
const statusOf = (page: Page, title: string, status: string): Locator => rowOf(page, title).getByText(status, { exact: true });
const summaryOf = (page: Page, searchable: number, total: number): Locator =>
  screenOf(page).getByText(`${searchable} of ${total} notes searchable`, { exact: true });
const regionOf = (page: Page, label: string): Locator => screenOf(page).getByRole("region", { name: label, exact: true });

/** Holds every set-up request that carries an id (the status read has none) until `release()` is called. */
function holdSearchRequests(page: Page): { release: () => void; install: () => Promise<void> } {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    release: () => release(),
    install: async () => {
      await page.route(
        (url) => url.pathname === SEARCH_API,
        async (route) => {
          const request = route.request();
          if (request.method() === "POST" && new URL(request.url()).searchParams.has("id")) await gate;
          await route.continue();
        },
      );
    },
  };
}

test("E2E-07: restoring a save sets the note up again from the restored text only, and the list row follows", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  const { n } = await threeSaves(request);
  expect((await setUp(request, n)).json).toEqual({ searchable: true });
  const before = received().length;
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(3);
  await restoreSave(page, "Binary trees");
  await expect(screenOf(page).getByText("Save restored", { exact: true })).toBeVisible();
  await leaveEditor(page);

  await expect(statusOf(page, "Binary trees", "Searchable")).toBeVisible({ timeout: 60_000 });
  await expect(summaryOf(page, 1, 2)).toBeVisible();
  const parts = partsOf(n);
  expect(parts.length).toBeGreaterThanOrEqual(1);
  for (const part of parts) {
    expect(part.noteHash).toBe(hashOf(A1.title, A1.text));
    expect(part.noteHash).not.toBe(hashOf(A3.title, A3.text));
  }
  const sent = received();
  expect(sent.length, "one request to the search service").toBe(before + 1);
  const inputs = sent[sent.length - 1].input.join("\n");
  expect(inputs).toContain("A binary tree has at most two children per node.");
  expect(inputs).not.toContain("A graph has vertices and edges.");
  expect(inputs).not.toContain("Merge sort");
  await context.close();
});

test("E2E-16: a restore whose set-up fails keeps Save restored, shows Not yet searchable, and Rebuild searching recovers", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  const { n, sorting } = await threeSaves(request);
  expect((await setUp(request, n)).json).toEqual({ searchable: true });
  mark("down");
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Trees, heaps and graphs");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(3);
  await restoreSave(page, "Binary trees");
  await expect(screenOf(page).getByText("Save restored", { exact: true })).toBeVisible();
  await page.waitForTimeout(1500);

  await expect(screenOf(page).getByText("Save restored", { exact: true })).toBeVisible();
  await expect(field(page, "Title")).toHaveValue("Binary trees");
  await expect(field(page, "Text")).toHaveValue(A1.text);
  await expect(screenOf(page).getByRole("alert")).toHaveCount(0);

  await leaveEditor(page);
  await expect(statusOf(page, "Binary trees", "Not yet searchable")).toBeVisible();
  await expect(statusOf(page, "Binary trees", "Searchable")).toHaveCount(0);
  await expect(summaryOf(page, 0, 2)).toBeVisible();

  const read = await states(request);
  expect([...read].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
    [
      { id: sorting, searchable: false },
      { id: n, searchable: false },
    ].sort((a, b) => a.id.localeCompare(b.id)),
  );
  const parts = partsOf(n);
  expect(parts.length).toBeGreaterThanOrEqual(1);
  for (const part of parts) expect(part.noteHash).toBe(hashOf(A3.title, A3.text));

  unmark("down");
  await button(page, "Rebuild searching").click();
  await expect(screenOf(page).getByText("Searching was rebuilt for 2 notes.", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page, "Binary trees", "Searchable")).toBeVisible({ timeout: 60_000 });
  await context.close();
});

test("E2E-17: while the set-up after a restore is held the row reads Setting up searching, never Searchable", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  const { n } = await threeSaves(request);
  await setUp(request, n);
  const { context, page } = await openKnowledgeBase(browser, 1280);
  const hold = holdSearchRequests(page);
  await hold.install();

  try {
    await openNote(page, "Trees, heaps and graphs");
    await historyButton(page).click();
    await expect(savedItems(page)).toHaveCount(3);
    await restoreSave(page, "Binary trees");
    await expect(screenOf(page).getByText("Save restored", { exact: true })).toBeVisible();
    await leaveEditor(page);

    await expect(statusOf(page, "Binary trees", "Setting up searching")).toBeVisible();
    await expect(statusOf(page, "Binary trees", "Searchable")).toHaveCount(0);
    const held = (await states(request)).find((s) => s.id === n);
    expect(held, "the restored note is listed").toBeDefined();
    expect(held?.searchable).toBe(false);
  } finally {
    hold.release();
  }

  await expect(statusOf(page, "Binary trees", "Searchable")).toBeVisible({ timeout: 60_000 });
  const parts = partsOf(n);
  expect(parts.length).toBeGreaterThanOrEqual(1);
  for (const part of parts) expect(part.noteHash).toBe(hashOf(A1.title, A1.text));
  await context.close();
});

test("E2E-22: the standing docs name the history route and the restore, and no line holds a setting set to a value", () => {
  const read = (file: string): string => fs.readFileSync(file, "utf8");
  const claude = read("CLAUDE.md");
  const reference = read("Reference.md");
  const spec = read("docs/features/study-note-history/spec.md");
  const impact = read("docs/features/study-note-history/impact.md");

  for (const needle of [
    "/api/admin/history/study-notes/",
    "src/app/api/admin/history/study-notes/route.ts",
    "study_notes",
    "entry_versions",
  ]) {
    expect(claude, "CLAUDE.md contains " + needle).toContain(needle);
  }
  expect(claude).not.toContain("not saved in versions yet");
  for (const needle of ["history/study-notes", "NotesEditor.tsx", "entry_versions", "Save restored"]) {
    expect(reference, "Reference.md contains " + needle).toContain(needle);
  }

  const assignment =
    /(AUTH_SECRET|AUTH_GOOGLE_ID|AUTH_GOOGLE_SECRET|ADMIN_EMAIL|POSTGRES_URL|SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|DEEPINFRA_API_KEY)=\S/;
  for (const [name, content] of [
    ["CLAUDE.md", claude],
    ["Reference.md", reference],
    ["spec.md", spec],
    ["impact.md", impact],
  ] as const) {
    const bad = content.split("\n").filter((line) => assignment.test(line));
    expect(bad, name + " has no setting set to a value").toEqual([]);
  }
});

test("E2E-23: the new route, store, SQL and screen code keep the boundaries, and nothing is added or shipped", () => {
  const read = (file: string): string => fs.readFileSync(file, "utf8");
  const banned = ["admin/sections", "admin/counts", "PanelNav", "Overview", "panel.module", "revalidate"];

  // (1) the route
  const routeSource = read("src/app/api/admin/history/study-notes/route.ts");
  expect(routeSource).toContain("getPanelState");
  expect(routeSource).toContain('export const dynamic = "force-dynamic"');
  expect(routeSource).not.toContain("fetch(");
  expect(routeSource).not.toContain("maxDuration");
  const exported = new Set<string>();
  for (const m of routeSource.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+(\w+)/g)) exported.add(m[1]);
  for (const m of routeSource.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const piece of m[1].split(",")) {
      const name = piece.trim().split(/\s+as\s+/).pop() ?? "";
      if (name !== "") exported.add(name);
    }
  }
  exported.delete("dynamic");
  expect([...exported].sort()).toEqual(["GET", "POST"]);
  const guard = routeSource.indexOf("getPanelState(");
  const url = routeSource.indexOf("new URL(");
  const json = routeSource.indexOf("request.json");
  expect(guard, "getPanelState( is called").toBeGreaterThanOrEqual(0);
  expect(url, "new URL( is used").toBeGreaterThan(guard);
  expect(json, "request.json is used").toBeGreaterThan(guard);
  for (const word of banned) expect(routeSource, "route has no " + word).not.toContain(word);

  // (2) the store
  const storeSource = read("src/lib/server/historyStore.ts");
  expect(storeSource.startsWith('import "server-only";')).toBe(true);
  expect(storeSource).toContain("createNoteHistoryService");
  expect(storeSource).not.toContain("embedding");
  expect(storeSource).not.toContain("noteSearchStore");
  for (const word of banned) expect(storeSource, "store has no " + word).not.toContain(word);

  // (3) where the kind is named
  const allowed = ["src/app/api/admin/", "src/app/components/admin/", "src/lib/admin/", "src/lib/server/"];
  for (const file of gitGrepFiles("study_notes", [], ["src"])) {
    expect(
      allowed.some((prefix) => file.startsWith(prefix)),
      file + " is in an allowed folder",
    ).toBe(true);
  }
  expect(gitGrepFiles("'study_notes'", [], ["supabase/migrations"])).toEqual([]);

  // (4) the SQL
  const sqlSource = read("src/lib/server/historySql.ts");
  expect(sqlSource).toContain("'study_notes'");
  expect(sqlSource).toContain("is distinct from");
  expect(sqlSource).toMatch(/HISTORY_LIMIT\s*(?::\s*\w+)?\s*=\s*20\b/);

  // (5) the browser files
  const hex = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/;
  for (const file of [
    "src/lib/admin/history.ts",
    "src/lib/admin/historyClient.ts",
    "src/app/components/admin/HistoryPanel.tsx",
    "src/app/components/admin/NotesEditor.tsx",
  ]) {
    const source = read(file);
    for (const word of ["lib/server", "postgres", "server-only", "console.", "process.env", "rgb(", "hsl(", "dark:"]) {
      expect(source, file + " has no " + word).not.toContain(word);
    }
    expect(hex.test(source), file + " has no hex colour").toBe(false);
  }
  const notesEditor = read("src/app/components/admin/NotesEditor.tsx");
  expect(notesEditor).not.toContain("fetch(");
  expect(notesEditor).not.toContain("announceContentChange");
  const client = read("src/lib/admin/historyClient.ts");
  const start = client.indexOf("export async function restoreNoteVersion");
  expect(start, "restoreNoteVersion exists").toBeGreaterThanOrEqual(0);
  const next = client.indexOf("export", start + "export".length);
  const restoreText = client.slice(start, next === -1 ? undefined : next);
  expect(restoreText).not.toContain("announceContentChange");

  // (6) no package change
  const diff = spawnSync("git", ["diff", "--quiet", "HEAD", "--", "package.json", "package-lock.json"]);
  expect(diff.status, "package files are unchanged").toBe(0);

  // (7) console lines and maxDuration
  expect(gitGrepFiles("console\\.", [], ["src"])).toEqual(["src/lib/auth.ts", "src/lib/server/database.ts", "src/lib/server/storage.ts"]);
  expect(gitGrepFiles("maxDuration", [], ["src"])).toEqual([]);

  // (8) the search key is named in one file only
  expect(gitGrepFiles("DEEPINFRA_API_KEY", [], ["src"])).toEqual(["src/lib/server/embedding.ts"]);
});

test("E2E-24: restoring a save that differs only by course moves the note and sends nothing to the search service", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  await create(request, SORT);
  const n = await create(request, A1);
  expect(await save(request, n, { ...A1, course: "COMP2522" })).toBe(200);
  expect((await setUp(request, n)).json).toEqual({ searchable: true });
  const before = received().length;
  const { context, page } = await openKnowledgeBase(browser, 1280);

  await openNote(page, "Binary trees");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(2);
  const restorable = savedItems(page).filter({ has: button(page, "Restore") });
  await expect(restorable).toHaveCount(1);
  await button(restorable, "Restore").click();
  await button(historyRegion(page), "Confirm restore").click();
  await expect(screenOf(page).getByText("Save restored", { exact: true })).toBeVisible();
  await page.waitForTimeout(1500);

  await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
  await expect(screenOf(page).getByText("Save restored", { exact: true })).toBeVisible();
  await leaveEditor(page);

  await expect(statusOf(page, "Binary trees", "Searchable")).toBeVisible();
  await expect(statusOf(page, "Binary trees", "Not yet searchable")).toHaveCount(0);
  await expect(button(regionOf(page, "COMP2521"), "Binary trees")).toBeVisible();
  await expect(button(regionOf(page, "COMP2521"), "Sorting")).toBeVisible();
  expect(received().length, "nothing was sent to the search service").toBe(before);
  await context.close();
});
