import { execFileSync } from "node:child_process";
import fs from "node:fs";
import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file, so every test starts by
// deleting it.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

const API = "/api/admin/study-notes/";
const MARK = "violet-heron-42";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GONE = "99999999-9999-4999-8999-999999999999";

type NoteContent = { title: string; course: string; text: string };
const NOTE_A: NoteContent = {
  title: "Week 1 - Big O",
  course: "COMP101",
  text: "Big O describes how running time grows with input size.",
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

function dbBreak(): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), unreachable: true }));
}

function dbFix(): void {
  const { unreachable: _unreachable, ...rest } = readDbFile();
  void _unreachable;
  fs.writeFileSync(DB_FILE, JSON.stringify(rest));
}

type Send = {
  cookie?: string;
  query?: string;
  body?: string;
};

function send(request: APIRequestContext, method: "GET" | "POST" | "PUT" | "DELETE", options: Send = {}): Promise<APIResponse> {
  const headers: Record<string, string> = {};
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return request.fetch(API + (options.query ?? ""), {
    method,
    headers,
    data: options.body,
    maxRedirects: 0,
  });
}

const noteBody = (note: unknown): string => JSON.stringify({ note });

// The owner `POST` of one note; returns its id. Seeds run one after another, so saved order is seeding order.
async function seed(request: APIRequestContext, note: NoteContent): Promise<string> {
  const res = await send(request, "POST", { cookie: await ownerCookie(), body: noteBody(note) });
  expect(res.status(), "seed status").toBe(200);
  const json = (await res.json()) as { id: string };
  return json.id;
}

async function ownerList(request: APIRequestContext): Promise<unknown> {
  const res = await send(request, "GET", { cookie: await ownerCookie() });
  expect(res.status(), "owner list status").toBe(200);
  return res.json();
}

test("E2E-01: the owner can add, list, open, change and delete a note through the route, text kept as typed", async ({
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const typedText = "  Big O describes how running time grows with input size.\n\n# Heading **bold**  ";

  // (1) POST
  const created = await send(request, "POST", {
    cookie: owner,
    body: JSON.stringify({
      note: { title: "  Week 1 - Big O  ", course: "  COMP101  ", text: typedText },
    }),
  });
  expect(created.status()).toBe(200);
  const createdJson = (await created.json()) as { id: string };
  expect(Object.keys(createdJson)).toEqual(["id"]);
  const id = createdJson.id;
  expect(id).toMatch(UUID);

  // (2) GET list
  const listed = await send(request, "GET", { cookie: owner });
  expect(listed.status()).toBe(200);
  expect(listed.headers()["cache-control"] ?? "").toContain("no-store");
  const listedText = await listed.text();
  expect(JSON.parse(listedText)).toEqual({ notes: [{ id, title: "Week 1 - Big O", course: "COMP101", parentId: null }] });
  expect(listedText).not.toContain("Big O describes");

  // (3) GET one
  const opened = await send(request, "GET", { cookie: owner, query: "?id=" + id });
  expect(opened.status()).toBe(200);
  expect(await opened.json()).toEqual({
    note: { id, title: "Week 1 - Big O", course: "COMP101", text: typedText, parentId: null },
  });

  // (4) PUT
  const changed = await send(request, "PUT", {
    cookie: owner,
    query: "?id=" + id,
    body: noteBody({ title: "Week 1 - Big O", course: "COMP101", text: "New text." }),
  });
  expect(changed.status()).toBe(200);
  expect(await changed.json()).toEqual({ updated: true });
  const reopened = await send(request, "GET", { cookie: owner, query: "?id=" + id });
  expect(reopened.status()).toBe(200);
  const reopenedJson = (await reopened.json()) as { note: { text: string } };
  expect(reopenedJson.note.text).toBe("New text.");

  // (5) DELETE
  const removed = await send(request, "DELETE", { cookie: owner, query: "?id=" + id });
  expect(removed.status()).toBe(200);
  expect(await removed.json()).toEqual({ deleted: true });
  const finalList = await send(request, "GET", { cookie: owner });
  expect(finalList.status()).toBe(200);
  expect(await finalList.json()).toEqual({ notes: [] });
});

test("E2E-02: invalid input is refused with 400 or 404 and never adds or brings back a note", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const many = (ch: string, n: number): string => ch.repeat(n);
  const ok = { title: "T", course: "COMP101", text: "x" };

  const bodies: [string, string][] = [
    ["empty object", "{}"],
    ["empty title", noteBody({ ...ok, title: "" })],
    ["blank title", noteBody({ ...ok, title: "   " })],
    ["title of 201", noteBody({ ...ok, title: many("T", 201) })],
    ["empty course", noteBody({ ...ok, course: "" })],
    ["course of 101", noteBody({ ...ok, course: many("C", 101) })],
    ["empty text", noteBody({ ...ok, text: "" })],
    ["blank text", noteBody({ ...ok, text: "   \n\t " })],
    ["text of 100001", noteBody({ ...ok, text: many("x", 100001) })],
    ["NUL in title", noteBody({ ...ok, title: "bad\u0000title" })],
    ["NUL in course", noteBody({ ...ok, course: "bad\u0000course" })],
    ["NUL in text", noteBody({ ...ok, text: "bad\u0000text" })],
    ["title not a string", noteBody({ ...ok, title: 5 })],
    ["not json", "{not json"],
  ];
  for (const [label, body] of bodies) {
    const res = await send(request, "POST", { cookie: owner, body });
    expect(res.status(), "POST " + label + " status").toBe(400);
    expect(await res.json(), "POST " + label + " body").toEqual({ error: "invalid" });
    expect(await ownerList(request), "list after POST " + label).toEqual({ notes: [] });
  }

  const noteA = noteBody(NOTE_A);
  const putBadId = await send(request, "PUT", { cookie: owner, query: "?id=not-an-id", body: noteA });
  expect(putBadId.status()).toBe(400);
  expect(await putBadId.json()).toEqual({ error: "invalid" });
  const putNoId = await send(request, "PUT", { cookie: owner, body: noteA });
  expect(putNoId.status()).toBe(400);
  expect(await putNoId.json()).toEqual({ error: "invalid" });
  const putGone = await send(request, "PUT", { cookie: owner, query: "?id=" + GONE, body: noteA });
  expect(putGone.status()).toBe(404);
  expect(await putGone.json()).toEqual({ error: "not-found" });

  const delBadId = await send(request, "DELETE", { cookie: owner, query: "?id=not-an-id" });
  expect(delBadId.status()).toBe(400);
  expect(await delBadId.json()).toEqual({ error: "invalid" });
  const delGone = await send(request, "DELETE", { cookie: owner, query: "?id=" + GONE });
  expect(delGone.status()).toBe(404);
  expect(await delGone.json()).toEqual({ error: "not-found" });

  const getBadId = await send(request, "GET", { cookie: owner, query: "?id=not-an-id" });
  expect(getBadId.status()).toBe(400);
  expect(await getBadId.json()).toEqual({ error: "invalid" });
  const getGone = await send(request, "GET", { cookie: owner, query: "?id=" + GONE });
  expect(getGone.status()).toBe(404);
  expect(await getGone.json()).toEqual({ error: "not-found" });

  expect(await ownerList(request)).toEqual({ notes: [] });
});

test("E2E-03: anyone but the owner is refused on every method and leaves the notes untouched", async ({ request }) => {
  dbReset();
  const id = await seed(request, { title: "Week 1 - Big O", course: "COMP101", text: "Secret " + MARK });

  const visitors: [string, string | undefined, number, unknown][] = [
    ["no cookie", undefined, 401, { error: "not-signed-in" }],
    ["other account", await otherCookie(), 403, { error: "not-allowed" }],
  ];
  for (const [who, cookie, status, expected] of visitors) {
    const calls: [string, APIResponse][] = [
      ["GET list", await send(request, "GET", { cookie })],
      ["GET one", await send(request, "GET", { cookie, query: "?id=" + id })],
      [
        "POST",
        await send(request, "POST", {
          cookie,
          body: noteBody({ title: "Intruder", course: "COMP101", text: "intruder text" }),
        }),
      ],
      [
        "PUT",
        await send(request, "PUT", {
          cookie,
          query: "?id=" + id,
          body: noteBody({ title: "Hacked", course: "COMP101", text: "hacked text" }),
        }),
      ],
      ["DELETE", await send(request, "DELETE", { cookie, query: "?id=" + id })],
    ];
    for (const [label, res] of calls) {
      expect(res.status(), who + " " + label + " status").toBe(status);
      const text = await res.text();
      expect(JSON.parse(text), who + " " + label + " body").toEqual(expected);
      expect(text, who + " " + label + " leaks the note").not.toContain(MARK);
    }
  }

  const owner = await ownerCookie();
  const list = await send(request, "GET", { cookie: owner });
  expect(list.status()).toBe(200);
  expect(await list.json()).toEqual({ notes: [{ id, title: "Week 1 - Big O", course: "COMP101", parentId: null }] });
  const one = await send(request, "GET", { cookie: owner, query: "?id=" + id });
  expect(one.status()).toBe(200);
  const oneJson = (await one.json()) as { note: { text: string } };
  expect(oneJson.note.text).toBe("Secret " + MARK);
});

test("E2E-04: refusals do not depend on the database, and an unreachable database gives the owner a fixed 503", async ({
  request,
}) => {
  dbReset();
  const id = await seed(request, NOTE_A);
  dbBreak();

  const notSignedIn = { error: "not-signed-in" };
  const notAllowed = { error: "not-allowed" };
  const other = await otherCookie();

  const noCookieGet = await send(request, "GET");
  expect(noCookieGet.status()).toBe(401);
  expect(await noCookieGet.json()).toEqual(notSignedIn);

  const noCookiePost = await send(request, "POST", { body: "{not json" });
  expect(noCookiePost.status()).toBe(401);
  expect(await noCookiePost.json()).toEqual(notSignedIn);

  const noCookieDelete = await send(request, "DELETE", { query: "?id=not-an-id" });
  expect(noCookieDelete.status()).toBe(401);
  expect(await noCookieDelete.json()).toEqual(notSignedIn);

  const otherPut = await send(request, "PUT", { cookie: other, query: "?id=not-an-id", body: "{not json" });
  expect(otherPut.status()).toBe(403);
  expect(await otherPut.json()).toEqual(notAllowed);

  const otherGet = await send(request, "GET", { cookie: other, query: "?id=" + id });
  expect(otherGet.status()).toBe(403);
  expect(await otherGet.json()).toEqual(notAllowed);

  const owner = await ownerCookie();
  const broken = await send(request, "GET", { cookie: owner });
  expect(broken.status()).toBe(503);
  const brokenText = await broken.text();
  expect(JSON.parse(brokenText)).toEqual({ error: "unavailable" });
  for (const leak of ["ECONNREFUSED", "10.1.2.3", "password-marker-standin"]) {
    expect(brokenText, "503 body leaks " + leak).not.toContain(leak);
  }

  dbFix();
  const fixed = await send(request, "GET", { cookie: owner });
  expect(fixed.status()).toBe(200);
  const fixedJson = (await fixed.json()) as { notes: unknown[] };
  expect(fixedJson.notes).toHaveLength(1);
});

test("E2E-05: the table is made by one new migration that matches the first-use statement and touches no other list", async () => {
  const names = fs.readdirSync("supabase/migrations").filter((name) => name.endsWith("_study_notes.sql"));
  expect(names).toHaveLength(1);
  const name = names[0];
  expect(name).toMatch(/^[0-9]{14}_[a-z0-9_]+\.sql$/);
  expect(name > "20261202020000_merge_site_content.sql").toBe(true);

  const migration = fs.readFileSync("supabase/migrations/" + name, "utf8");
  const lower = migration.toLowerCase();
  for (const needle of [
    "create table if not exists study_notes",
    "alter table study_notes enable row level security",
    "id text primary key",
    "title text not null",
    "course text not null",
    "body text not null",
    "saved_at timestamptz not null default now()",
  ]) {
    expect(lower, "migration contains " + needle).toContain(needle);
  }
  for (const banned of ["drop ", "truncate", "delete from", "create extension"]) {
    expect(lower, "migration contains " + banned).not.toContain(banned);
  }

  const sqlText = fs.readFileSync("src/lib/server/noteSql.ts", "utf8");
  const marker = "create table if not exists study_notes (";
  const statementOf = (text: string, endMark: string): string => {
    const start = text.toLowerCase().indexOf(marker);
    expect(start, "table statement found").toBeGreaterThanOrEqual(0);
    const end = text.indexOf(endMark, start);
    const raw = text.slice(start, end === -1 ? text.length : end);
    return raw.slice(0, raw.lastIndexOf(")") + 1).replace(/\s+/g, " ");
  };
  expect(statementOf(sqlText, "`")).toBe(statementOf(migration, ";"));

  const firstLine = sqlText.split("\n").find((line) => line.trim() !== "");
  expect((firstLine ?? "").trim()).toBe('import "server-only";');

  const listSql = fs.readFileSync("src/lib/server/listSql.ts", "utf8");
  expect(listSql.split("\n")).toContain(
    'export const LIST_TABLES: readonly ListTable[] = ["experience", "projects", "certifications", "tech_categories"];',
  );
  expect(listSql).not.toContain("study_notes");
});

test("E2E-06: the newest save comes first, an edit counts as a save, and a new note with a used title is a new note", async ({
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const titlesOf = async (): Promise<string[]> => {
    const res = await send(request, "GET", { cookie: owner });
    expect(res.status()).toBe(200);
    const json = (await res.json()) as { notes: { title: string }[] };
    return json.notes.map((n) => n.title);
  };

  const firstId = await seed(request, { title: "First", course: "COMP101", text: "t1" });
  await seed(request, { title: "Second", course: "MATH201", text: "t2" });
  await seed(request, { title: "Third", course: "COMP101", text: "t3" });
  expect(await titlesOf()).toEqual(["Third", "Second", "First"]);

  const edited = await send(request, "PUT", {
    cookie: owner,
    query: "?id=" + firstId,
    body: noteBody({ title: "First", course: "COMP101", text: "t1 edited" }),
  });
  expect(edited.status()).toBe(200);
  expect(await titlesOf()).toEqual(["First", "Third", "Second"]);

  await seed(request, { title: "Third", course: "COMP101", text: "t3 again" });
  const res = await send(request, "GET", { cookie: owner });
  const list = ((await res.json()) as { notes: { id: string; title: string }[] }).notes;
  expect(list.map((n) => n.title)).toEqual(["Third", "First", "Third", "Second"]);

  const [newerThird, olderThird] = [list[0], list[2]];
  expect(newerThird.id).not.toBe(olderThird.id);
  const textOf = async (id: string): Promise<string> => {
    const one = await send(request, "GET", { cookie: owner, query: "?id=" + id });
    expect(one.status()).toBe(200);
    return ((await one.json()) as { note: { text: string } }).note.text;
  };
  expect(await textOf(newerThird.id)).toBe("t3 again");
  expect(await textOf(olderThird.id)).toBe("t3");
});

// ---------------------------------------------------------------------------------------------------------------
// The Knowledge base screen (E2E-07 to E2E-26).

const PANEL = "/bright-warm-greenhouse/";
const NOTE_M: NoteContent = {
  title: "Limits",
  course: "MATH201",
  text: "A limit is the value a function approaches.",
};
const SAVE_FAILED = "The note could not be saved. Try again, and check that you are signed in as the owner.";
const DELETE_FAILED = "The note could not be deleted. Try again, and check that you are signed in as the owner.";
const LOAD_FAILED = "The notes could not be loaded.";

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"], [role="dialog"][aria-label="Add note"], [role="dialog"][aria-label="Edit note"]');
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const topBar = (page: Page): Locator => page.locator('section[aria-label="Admin"] > header');
const h2 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 2, name, exact: true });
const h3 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 3, name, exact: true });
const textOf = (page: Page, text: string): Locator => page.getByText(text, { exact: true });
const regionOf = (page: Page, label: string): Locator => screenOf(page).getByRole("region", { name: label, exact: true });
const listOf = (page: Page, label: string): Locator =>
  screenOf(page).getByRole("list", { name: "Notes in " + label, exact: true });
const rowOf = (page: Page, title: string): Locator =>
  screenOf(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: title, exact: true }) });
const field = (page: Page, name: "Title" | "Course" | "Text"): Locator =>
  page.getByRole("textbox", { name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const leavePrompt = (page: Page): Locator => page.getByRole("alertdialog", { name: "Leave without saving?" });

async function titlesIn(list: Locator): Promise<string[]> {
  return list.getByRole("listitem").evaluateAll((items) =>
    items.map((item) => (item.querySelector("button")?.textContent ?? "").trim()),
  );
}

async function ownerTitles(request: APIRequestContext): Promise<string[]> {
  const json = (await ownerList(request)) as { notes: { title: string }[] };
  return json.notes.map((n) => n.title);
}

// Open "Knowledge base" from the menu of an already loaded panel page.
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

type Opened = { context: BrowserContext; page: Page; screen: Locator };

async function newOwnerContext(
  browser: Browser,
  width: number,
  options: { clock?: boolean; light?: boolean } = {},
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
  if (options.clock) await page.clock.install();
  return { context, page };
}

async function openKnowledgeBase(
  browser: Browser,
  width = 1280,
  options: { clock?: boolean; light?: boolean } = {},
): Promise<Opened> {
  const { context, page } = await newOwnerContext(browser, width, options);
  await page.goto(PANEL);
  await chooseKnowledgeBase(page, width);
  await waitForNotesScreen(page);
  return { context, page, screen: screenOf(page) };
}

async function fillNote(page: Page, note: NoteContent): Promise<void> {
  await field(page, "Title").fill(note.title);
  await field(page, "Course").fill(note.course);
  await field(page, "Text").fill(note.text);
}

// A copy of `contrastOf` in e2e/cms-panel-shell.spec.ts (it is not exported there).
async function contrastOf(locator: Locator): Promise<number> {
  const result = await locator.first().evaluate((el): number => {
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
  return result;
}

test("E2E-07: the owner adds a note to a course and sees it on the list", async ({ browser, request }) => {
  dbReset();
  await seed(request, NOTE_M);
  const { context, page } = await openKnowledgeBase(browser);

  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await fillNote(page, NOTE_A);
  await button(page, "Save note").click();

  await expect(textOf(page, "Note saved")).toBeVisible();
  await expect(h3(page, "Notes")).toBeVisible();
  await expect(h3(page, "Add note")).toHaveCount(0);
  await expect(button(regionOf(page, "COMP101"), NOTE_A.title)).toBeVisible();
  await expect(button(regionOf(page, "MATH201"), NOTE_M.title)).toBeVisible();
  await expect(button(regionOf(page, "MATH201"), NOTE_A.title)).toHaveCount(0);
  await expect(textOf(page, "No notes yet.")).toHaveCount(0);
  expect(await ownerTitles(request)).toEqual(["Week 1 - Big O", "Limits"]);
  await context.close();
});

test("E2E-08: a note opens with its text exactly as typed, Markdown symbols and spaces kept, nothing rendered", async ({
  browser,
  request,
}) => {
  dbReset();
  const typed = "  # Notes\n\n**bold** and `code`   \n\n- item one\n  - item two\n";
  await seed(request, { title: "Week 1 - Big O", course: "COMP101", text: typed });
  const { context, page } = await openKnowledgeBase(browser);

  await button(page, "Week 1 - Big O").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue(typed);
  await expect(field(page, "Title")).toHaveValue("Week 1 - Big O");
  await expect(field(page, "Course")).toHaveValue("COMP101");
  await expect(page.locator("main strong")).toHaveCount(0);
  await expect(page.locator("main code")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Notes" })).toHaveCount(0);
  await context.close();
});

test("E2E-09: changing a note keeps the new text and leaves the other notes alone", async ({ browser, request }) => {
  dbReset();
  await seed(request, NOTE_A);
  await seed(request, NOTE_M);
  const { context, page } = await openKnowledgeBase(browser);

  await button(page, "Week 1 - Big O").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await field(page, "Text").fill("Big O gives an upper bound on growth.");
  await button(page, "Save note").click();
  await expect(textOf(page, "Note saved")).toBeVisible();

  await button(page, "Week 1 - Big O").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue("Big O gives an upper bound on growth.");
  await expect(page.locator("body")).not.toContainText("how running time grows");
  await button(page, "Cancel").click();

  await button(page, "Limits").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue("A limit is the value a function approaches.");
  await expect(field(page, "Course")).toHaveValue("MATH201");
  await context.close();
});

test("E2E-10: a confirmed delete removes the note for good", async ({ browser, request }) => {
  dbReset();
  await seed(request, NOTE_A);
  const { context, page } = await openKnowledgeBase(browser);

  await button(rowOf(page, "Week 1 - Big O"), "Delete").click();
  const confirm = page.getByRole("group", { name: "Confirm delete", exact: true });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Delete "Week 1 - Big O"? This cannot be undone.');
  await button(confirm, "Confirm delete").click();
  await expect(textOf(page, "Note deleted")).toBeVisible();
  await expect(textOf(page, "No notes yet.")).toBeVisible();

  await page.reload();
  await chooseKnowledgeBase(page, 1280);
  await waitForNotesScreen(page);
  await expect(textOf(page, "No notes yet.")).toBeVisible();
  expect(await ownerList(request)).toEqual({ notes: [] });
  await context.close();
});

test("E2E-11: cancelling the delete question keeps the note", async ({ browser, request }) => {
  dbReset();
  await seed(request, NOTE_A);
  const { context, page } = await openKnowledgeBase(browser);

  await button(rowOf(page, "Week 1 - Big O"), "Delete").click();
  const confirm = page.getByRole("group", { name: "Confirm delete", exact: true });
  await expect(confirm).toBeVisible();
  await button(confirm, "Cancel").click();

  await expect(confirm).toHaveCount(0);
  await expect(button(regionOf(page, "COMP101"), "Week 1 - Big O")).toBeVisible();
  await expect(textOf(page, "Note deleted")).toHaveCount(0);
  expect(((await ownerList(request)) as { notes: unknown[] }).notes).toHaveLength(1);
  await context.close();
});

test("E2E-12: a note that breaks a rule is not saved and says which rule", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();

  type Case = { field: "Title" | "Course" | "Text"; value: string; message: string };
  const cases: Case[] = [
    { field: "Title", value: "", message: "Enter a title" },
    { field: "Title", value: "   ", message: "Enter a title" },
    { field: "Title", value: "T".repeat(201), message: "Enter a title of 200 characters or fewer" },
    { field: "Course", value: "", message: "Enter a course" },
    { field: "Course", value: "   ", message: "Enter a course" },
    { field: "Course", value: "C".repeat(101), message: "Enter a course of 100 characters or fewer" },
    { field: "Text", value: "", message: "Enter the note text" },
    { field: "Text", value: "   \n  ", message: "Enter the note text" },
    { field: "Text", value: "x".repeat(100001), message: "Enter note text of 100,000 characters or fewer" },
  ];
  const base: Record<string, string> = { Title: NOTE_A.title, Course: NOTE_A.course, Text: NOTE_A.text };
  for (const [index, c] of cases.entries()) {
    const label = "case " + (index + 1) + " (" + c.field + ")";
    await fillNote(page, NOTE_A);
    await field(page, c.field).fill(c.value);
    await button(page, "Save note").click();
    await expect(textOf(page, c.message), label + " message").toBeVisible();
    await expect(h3(page, "Add note"), label + " heading").toBeVisible();
    for (const name of ["Title", "Course", "Text"] as const) {
      await expect(field(page, name), label + " " + name).toHaveValue(name === c.field ? c.value : base[name]);
    }
    await expect(textOf(page, "Note saved"), label + " saved").toHaveCount(0);
    expect(await ownerList(request), label + " list").toEqual({ notes: [] });
  }
  await context.close();
});

test("E2E-13: title and course are trimmed and the longest allowed note is saved whole", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await field(page, "Title").fill(" " + "T".repeat(200) + " ");
  await field(page, "Course").fill(" " + "C".repeat(100) + " ");
  await field(page, "Text").fill("x".repeat(100000));
  await button(page, "Save note").click();
  await expect(textOf(page, "Note saved")).toBeVisible();

  const list = (await ownerList(request)) as { notes: { id: string }[] };
  expect(list.notes).toHaveLength(1);
  const one = await send(request, "GET", { cookie: await ownerCookie(), query: "?id=" + list.notes[0].id });
  expect(one.status()).toBe(200);
  const note = ((await one.json()) as { note: NoteContent }).note;
  expect(note.title).toBe("T".repeat(200));
  expect(note.course).toBe("C".repeat(100));
  expect(note.text).toBe("x".repeat(100000));
  expect(note.text.length).toBe(100000);
  await context.close();
});

test("E2E-14: an unreadable database shows the load failure, never an empty list", async ({ browser, request }) => {
  dbReset();
  await seed(request, NOTE_A);
  dbBreak();
  const { context, page } = await openKnowledgeBase(browser);

  await expect(screenOf(page).getByRole("alert").filter({ hasText: LOAD_FAILED })).toBeVisible();
  await expect(textOf(page, "No notes yet.")).toHaveCount(0);
  await expect(button(page, "Add note")).toHaveCount(0);
  const panelText = await page.locator("body").innerText();
  for (const leak of ["ECONNREFUSED", "10.1.2.3", "password-marker-standin"]) {
    expect(panelText, "panel leaks " + leak).not.toContain(leak);
  }
  await context.close();
});

test("E2E-15: a failed save keeps the form as typed and a later save works", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await fillNote(page, NOTE_A);

  dbBreak();
  await button(page, "Save note").click();
  await expect(screenOf(page).getByRole("alert").filter({ hasText: SAVE_FAILED })).toBeVisible();
  await expect(textOf(page, SAVE_FAILED)).toBeVisible();
  await expect(h3(page, "Add note")).toBeVisible();
  await expect(field(page, "Title")).toHaveValue(NOTE_A.title);
  await expect(field(page, "Course")).toHaveValue(NOTE_A.course);
  await expect(field(page, "Text")).toHaveValue(NOTE_A.text);

  dbFix();
  await button(page, "Save note").click();
  await expect(textOf(page, "Note saved")).toBeVisible();
  expect(((await ownerList(request)) as { notes: unknown[] }).notes).toHaveLength(1);
  await context.close();
});

test("E2E-16: saving a note that was deleted elsewhere fails and does not bring it back", async ({ browser, request }) => {
  dbReset();
  const id = await seed(request, NOTE_A);
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Week 1 - Big O").click();
  await expect(h3(page, "Edit note")).toBeVisible();

  const gone = await send(request, "DELETE", { cookie: await ownerCookie(), query: "?id=" + id });
  expect(gone.status()).toBe(200);

  await field(page, "Text").fill("Changed text.");
  await button(page, "Save note").click();
  await expect(screenOf(page).getByRole("alert").filter({ hasText: SAVE_FAILED })).toBeVisible();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue("Changed text.");
  expect(await ownerList(request)).toEqual({ notes: [] });

  await button(page, "Cancel").click();
  await expect(leavePrompt(page)).toBeVisible();
  await button(leavePrompt(page), "Leave without saving").click();

  await page.reload();
  await chooseKnowledgeBase(page, 1280);
  await waitForNotesScreen(page);
  await expect(textOf(page, "No notes yet.")).toBeVisible();
  await context.close();
});

test("E2E-17: notes are grouped by course, courses compared without case or outer spaces, newest save first", async ({
  browser,
  request,
}) => {
  dbReset();
  await seed(request, { title: "Beta note", course: "math201", text: "b" });
  await seed(request, { title: "Alpha note", course: "COMP101", text: "a" });
  await seed(request, { title: "Gamma note", course: "  Comp101 ", text: "g" });
  await seed(request, { title: "Delta note", course: "MATH201", text: "d" });
  const { context, page, screen } = await openKnowledgeBase(browser);

  const regions = screen.getByRole("region");
  await expect(regions).toHaveCount(2);
  expect(
    await regions.evaluateAll((els) => els.map((el) => (el.querySelector("h4")?.textContent ?? "").trim())),
  ).toEqual(["Comp101", "MATH201"]);
  await expect(regionOf(page, "Comp101")).toHaveCount(1);
  await expect(regionOf(page, "MATH201")).toHaveCount(1);
  expect(await titlesIn(listOf(page, "Comp101"))).toEqual(["Gamma note", "Alpha note"]);
  expect(await titlesIn(listOf(page, "MATH201"))).toEqual(["Delta note", "Beta note"]);
  await context.close();
});

test("E2E-18: a changed course moves the note, and an emptied course disappears", async ({ browser, request }) => {
  dbReset();
  await seed(request, { title: "Alpha note", course: "COMP101", text: "a" });
  await seed(request, { title: "Beta note", course: "MATH201", text: "b" });
  const { context, page, screen } = await openKnowledgeBase(browser);

  await button(page, "Alpha note").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await field(page, "Course").fill("math201");
  await button(page, "Save note").click();
  await expect(textOf(page, "Note saved")).toBeVisible();
  await expect(screen.getByRole("region")).toHaveCount(1);
  await expect(regionOf(page, "math201")).toBeVisible();
  await expect(regionOf(page, "COMP101")).toHaveCount(0);
  expect(await titlesIn(listOf(page, "math201"))).toEqual(["Alpha note", "Beta note"]);

  const confirmIn = (title: string): Locator => button(rowOf(page, title), "Confirm delete");
  await button(rowOf(page, "Alpha note"), "Delete").click();
  await confirmIn("Alpha note").click();
  await expect(textOf(page, "Note deleted")).toBeVisible();
  await expect(screen.getByRole("region")).toHaveCount(1);
  await expect(regionOf(page, "MATH201")).toBeVisible();
  expect(await titlesIn(listOf(page, "MATH201"))).toEqual(["Beta note"]);

  await button(rowOf(page, "Beta note"), "Delete").click();
  await confirmIn("Beta note").click();
  await expect(screen.getByRole("region")).toHaveCount(0);
  await expect(textOf(page, "No notes yet.")).toBeVisible();
  await context.close();
});

test("E2E-19: two notes with the same title in one course stay two notes, newest first", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await openKnowledgeBase(browser);
  for (const text of ["first text", "second text"]) {
    await button(page, "Add note").click();
    await expect(h3(page, "Add note")).toBeVisible();
    await fillNote(page, { title: "Same title", course: "COMP101", text });
    await button(page, "Save note").click();
    await expect(textOf(page, "Note saved")).toBeVisible();
  }
  const same = button(regionOf(page, "COMP101"), "Same title");
  await expect(same).toHaveCount(2);
  const list = (await ownerList(request)) as { notes: { id: string }[] };
  expect(list.notes).toHaveLength(2);
  expect(list.notes[0].id).not.toBe(list.notes[1].id);

  await same.nth(0).click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue("second text");
  await button(page, "Cancel").click();
  await expect(h3(page, "Notes")).toBeVisible();
  await same.nth(1).click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue("first text");
  await context.close();
});

test("E2E-20: nothing is saved on its own, the form shows unsaved changes and the leave guard asks first", async ({
  browser,
  request,
}) => {
  dbReset();
  const id = await seed(request, NOTE_A);
  await seed(request, NOTE_M);
  const { context, page } = await openKnowledgeBase(browser, 1280, { clock: true });
  const original = async (): Promise<string> => {
    const res = await send(request, "GET", { cookie: await ownerCookie(), query: "?id=" + id });
    expect(res.status()).toBe(200);
    return ((await res.json()) as { note: { text: string } }).note.text;
  };

  await button(page, "Week 1 - Big O").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(textOf(page, "Saved")).toBeVisible();
  await field(page, "Text").fill(NOTE_A.text + " more");
  await expect(textOf(page, "Unsaved changes")).toBeVisible();
  await page.clock.fastForward(10000);
  await expect(textOf(page, "Unsaved changes")).toBeVisible();
  expect(await original()).toBe(NOTE_A.text);

  await button(adminMenu(page), "Projects").dispatchEvent("click");
  await expect(leavePrompt(page)).toBeVisible();
  await expect(page.locator('section[aria-label="Projects editor"]')).toHaveCount(0);
  await button(leavePrompt(page), "Stay").click();
  await expect(leavePrompt(page)).toHaveCount(0);
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue(NOTE_A.text + " more");

  await button(page, "Cancel").click();
  await expect(leavePrompt(page)).toBeVisible();
  await button(leavePrompt(page), "Leave without saving").click();
  await expect(h3(page, "Notes")).toBeVisible();
  expect(await original()).toBe(NOTE_A.text);
  await context.close();
});

test("E2E-21: a double click on Save sends one request and adds one note", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await openKnowledgeBase(browser);
  let posts = 0;
  page.on("request", (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === API) posts += 1;
  });
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === API,
    async (route) => {
      if (route.request().method() === "POST") await held;
      await route.continue();
    },
  );

  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await fillNote(page, NOTE_A);
  await button(page, "Save note").dblclick();
  release();

  await expect(textOf(page, "Note saved")).toBeVisible();
  expect(posts).toBe(1);
  expect(((await ownerList(request)) as { notes: unknown[] }).notes).toHaveLength(1);
  await context.close();
});

test("E2E-22: the Knowledge base section is the last menu item, the last Overview card and in the phone Menu sheet", async ({
  browser,
  request,
}) => {
  dbReset();
  await seed(request, NOTE_A);
  const wide = await newOwnerContext(browser, 1280);
  await wide.page.goto(PANEL);
  const { page } = wide;
  await expect(h2(page, "Overview")).toBeVisible();
  const items = adminMenu(page).getByRole("listitem");
  await expect(items).toHaveCount(11);
  await expect(items.nth(8)).toHaveText("Knowledge base");
  const cards = page.getByRole("list", { name: "Section overview" }).getByRole("listitem");
  await expect(cards).toHaveCount(10);
  await expect(cards.nth(7).getByRole("heading", { level: 3 })).toHaveText("Knowledge base");
  await expect(cards.nth(7)).toContainText("Your study notes, grouped by course.");
  await expect(cards.nth(7)).not.toContainText("Entries");
  await button(page, "Open Knowledge base").click();
  await expect(h2(page, "Knowledge base")).toBeVisible();
  await expect(screenOf(page)).toBeVisible();
  await expect(button(adminMenu(page), "Knowledge base")).toHaveAttribute("aria-current", "page");
  await wide.context.close();

  const phone = await newOwnerContext(browser, 375);
  const pp = phone.page;
  await pp.goto(PANEL);
  await expect(h2(pp, "Overview")).toBeVisible();
  await expect
    .poll(() => mainBar(pp).getByRole("button").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim())))
    .toEqual(["Overview", "Profile", "Posts", "Images", "Menu"]);
  await button(mainBar(pp), "Menu").click();
  const sheet = sheetOf(pp);
  await expect(sheet).toBeVisible();
  const entry = button(sheet, "Knowledge base");
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(sheet).toBeHidden();
  await expect(screenOf(pp)).toBeVisible();
  await phone.context.close();
});

test("E2E-23: notes are not changes to publish and the top-bar search does not find them", async ({
  browser,
  request,
}) => {
  dbReset();
  await seed(request, NOTE_A);
  const { context, page } = await openKnowledgeBase(browser);

  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await fillNote(page, { title: "Fresh note", course: "COMP101", text: "fresh text" });
  await button(page, "Save note").click();
  await expect(textOf(page, "Note saved")).toBeVisible();

  await expect(topBar(page).getByText("No changes waiting", { exact: true })).toBeVisible();
  const status = await request.get("/api/admin/publish/status/", {
    headers: { cookie: await ownerCookie() },
    maxRedirects: 0,
  });
  expect(status.status()).toBe(200);
  const statusJson = (await status.json()) as { changes: unknown[] };
  expect(statusJson.changes).toEqual([]);

  await page.getByRole("combobox", { name: "Search entries", exact: true }).fill("Week 1");
  await expect(textOf(page, 'No entries match "Week 1"')).toBeVisible();
  await expect(page.getByRole("option")).toHaveCount(0);
  await context.close();
});

test("E2E-24: at 375 px the list and the form fit with no sideways scroll and stay readable in both themes", async ({
  browser,
  request,
}) => {
  dbReset();
  const longTitle = "Q".repeat(120);
  const longText = "Z".repeat(300);
  await seed(request, { title: longTitle, course: "COMP101", text: longText });
  const { context, page, screen } = await openKnowledgeBase(browser, 375, { light: true });
  const html = page.locator("html");
  const pageWidth = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);
  const overflow = (box: Locator): Promise<{ w: number; cw: number; h: number; ch: number; right: number }> =>
    box.evaluate((el) => ({
      w: el.scrollWidth,
      cw: el.clientWidth,
      h: el.scrollHeight,
      ch: el.clientHeight,
      right: el.getBoundingClientRect().right,
    }));

  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await expect(html).toHaveAttribute("data-theme", theme);

    const titleButton = button(screen, longTitle);
    await expect(titleButton).toBeVisible();
    expect(await pageWidth(), theme + ": list page width").toBeLessThanOrEqual(375);
    const t = await overflow(titleButton);
    expect(t.w, theme + ": title button scrollWidth").toBeLessThanOrEqual(t.cw);
    expect(t.right, theme + ": title button right edge").toBeLessThanOrEqual(375);
    const listChecks: Record<string, Locator> = {
      "h2 Knowledge base": h2(page, "Knowledge base"),
      "h3 Notes": h3(page, "Notes"),
      "h4 COMP101": screen.getByRole("heading", { level: 4, name: "COMP101", exact: true }),
      "title button": titleButton,
      "Delete button": button(screen, "Delete"),
      "Add note button": button(screen, "Add note"),
    };
    for (const [what, locator] of Object.entries(listChecks)) {
      expect(await contrastOf(locator), theme + ": " + what).toBeGreaterThanOrEqual(4.5);
    }

    await titleButton.click();
    await expect(h3(page, "Edit note")).toBeVisible();
    await expect(field(page, "Title")).toHaveValue(longTitle);
    await expect(field(page, "Text")).toHaveValue(longText);
    expect(await pageWidth(), theme + ": form page width").toBeLessThanOrEqual(375);
    for (const name of ["Title", "Text"] as const) {
      await expect
        .poll(
          async () => {
            const m = await overflow(field(page, name));
            return m.w <= m.cw && m.h <= m.ch + 1;
          },
          { message: theme + ": " + name + " box shows all its content" },
        )
        .toBe(true);
    }
    const formChecks: Record<string, Locator> = {
      "label Title": screen.locator("label").filter({ hasText: /^Title$/ }),
      "label Course": screen.locator("label").filter({ hasText: /^Course$/ }),
      "label Text": screen.locator("label").filter({ hasText: /^Text$/ }),
      "Save button": button(page, "Save note"),
      "Cancel button": button(page, "Cancel"),
      "typed title": field(page, "Title"),
      "typed text": field(page, "Text"),
    };
    for (const [what, locator] of Object.entries(formChecks)) {
      expect(await contrastOf(locator), theme + ": " + what).toBeGreaterThanOrEqual(4.5);
    }
    await button(page, "Cancel").click();
    await expect(h3(page, "Notes")).toBeVisible();
  }
  await context.close();
});

test("E2E-25: a note that cannot be opened says so and the list stays", async ({ browser, request }) => {
  dbReset();
  await seed(request, NOTE_A);
  const { context, page } = await openKnowledgeBase(browser);
  await page.route(
    (url) => url.pathname === API && url.searchParams.has("id"),
    (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }),
  );

  await button(page, "Week 1 - Big O").click();
  await expect(screenOf(page).getByRole("alert").filter({ hasText: "The note could not be loaded." })).toBeVisible();
  await expect(textOf(page, "The note could not be loaded.")).toBeVisible();
  await expect(h3(page, "Notes")).toBeVisible();
  await expect(h3(page, "Edit note")).toHaveCount(0);
  await context.close();
});

test("E2E-26: a delete that fails says so and the note stays", async ({ browser, request }) => {
  dbReset();
  await seed(request, NOTE_A);
  const { context, page } = await openKnowledgeBase(browser);
  await page.route(
    (url) => url.pathname === API,
    (route) =>
      route.request().method() === "DELETE"
        ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' })
        : route.continue(),
  );

  await button(rowOf(page, "Week 1 - Big O"), "Delete").click();
  await button(page.getByRole("group", { name: "Confirm delete", exact: true }), "Confirm delete").click();
  await expect(screenOf(page).getByRole("alert").filter({ hasText: DELETE_FAILED })).toBeVisible();
  await expect(textOf(page, DELETE_FAILED)).toBeVisible();
  await expect(button(regionOf(page, "COMP101"), "Week 1 - Big O")).toBeVisible();
  await expect(textOf(page, "Note deleted")).toHaveCount(0);
  expect(((await ownerList(request)) as { notes: unknown[] }).notes).toHaveLength(1);
  await context.close();
});

test("E2E-27: the public pages answer the same before and after a note is saved and show nothing of it", async ({
  request,
}) => {
  dbReset();
  const pages = ["/", "/blog/", "/rss.xml", "/sitemap.xml"];
  const before: number[] = [];
  for (const path of pages) before.push((await request.get(path)).status());

  await seed(request, { title: "Week 1 - Big O", course: "COMP101", text: "Secret " + MARK });

  const after: number[] = [];
  const bodies: [string, string][] = [];
  for (const path of pages) {
    const res = await request.get(path);
    after.push(res.status());
    bodies.push([path, await res.text()]);
  }
  expect(after).toEqual(before);
  expect(after).toEqual([200, 200, 200, 200]);

  for (const path of ["/api/admin/blog-posts/published/", "/bright-warm-greenhouse/", API]) {
    const res = await request.get(path);
    bodies.push([path, await res.text()]);
  }
  expect(bodies).toHaveLength(7);
  for (const [path, body] of bodies) {
    expect(body, "body of " + path + " contains the saved text").not.toContain(MARK);
  }
});

test("E2E-28: nothing public imports the notes code, the server files are server-only and the files keep to their layer", async () => {
  const listed = execFileSync(
    "git",
    ["grep", "-l", "-E", "study-notes|study_notes|NotesEditor|notesClient|admin/notes|noteStore|noteSql", "--", "src"],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter((line) => line !== "");
  expect(listed.length).toBeGreaterThan(0);
  const allowed = ["src/app/api/admin/", "src/app/components/admin/", "src/lib/admin/", "src/lib/server/"];
  for (const file of listed) {
    expect(
      allowed.some((prefix) => file.startsWith(prefix)),
      "listed file " + file + " is under an allowed folder",
    ).toBe(true);
  }
  for (const banned of ["src/app/page.tsx", "src/app/layout.tsx", "src/app/rss.xml/route.ts", "src/app/sitemap.ts"]) {
    expect(listed, banned + " is not listed").not.toContain(banned);
  }
  expect(listed.filter((file) => file.startsWith("src/app/blog/"))).toEqual([]);

  const paths = {
    notes: "src/lib/admin/notes.ts",
    client: "src/lib/admin/notesClient.ts",
    sql: "src/lib/server/noteSql.ts",
    store: "src/lib/server/noteStore.ts",
    route: "src/app/api/admin/study-notes/route.ts",
    editor: "src/app/components/admin/NotesEditor.tsx",
    css: "src/app/components/admin/notes.module.css",
  };
  const text: Record<string, string> = {};
  for (const [key, path] of Object.entries(paths)) text[key] = fs.readFileSync(path, "utf8");

  for (const key of ["sql", "store"]) {
    expect(text[key], key + " starts with the server-only import").toMatch(/^\s*import "server-only";/);
  }

  const forbidden: [string, (value: string) => boolean][] = [
    ["https://", (v) => v.includes("https://")],
    ["anthropic", (v) => v.toLowerCase().includes("anthropic")],
    ["deepinfra", (v) => v.toLowerCase().includes("deepinfra")],
    ["a hex colour", (v) => /#[0-9a-fA-F]{3,8}\b/.test(v)],
    ["rgb(", (v) => v.includes("rgb(")],
    ["hsl(", (v) => v.includes("hsl(")],
    ["dark:", (v) => v.includes("dark:")],
  ];
  for (const [key, value] of Object.entries(text)) {
    for (const [label, found] of forbidden) {
      expect(found(value), paths[key as keyof typeof paths] + " contains " + label).toBe(false);
    }
    expect(value.includes("fetch("), paths[key as keyof typeof paths] + " contains fetch(").toBe(key === "client");
  }

  for (const key of ["notes", "client", "editor", "css"]) {
    for (const needle of ["lib/server", "lib/auth", "postgres", "server-only"]) {
      expect(text[key].includes(needle), paths[key as keyof typeof paths] + " contains " + needle).toBe(false);
    }
  }
  for (const key of ["client", "editor"]) {
    for (const needle of ["announceContentChange", "useAutosave"]) {
      expect(text[key].includes(needle), paths[key as keyof typeof paths] + " contains " + needle).toBe(false);
    }
  }
  expect(text.editor).not.toContain("maxLength");

  expect(text.route).toContain("getPanelState");
  expect(text.route).toContain('export const dynamic = "force-dynamic"');
  for (const method of ["GET", "POST", "PUT", "DELETE"]) {
    expect(text.route, "route exports " + method).toMatch(
      new RegExp("export\\s+(async\\s+function\\s+" + method + "\\b|const\\s+" + method + "\\b|\\{[^}]*\\b" + method + "\\b[^}]*\\})"),
    );
  }
  expect(text.route).not.toMatch(/\bPATCH\b/);
});

test("E2E-29: CLAUDE.md and Reference.md name the notes route, component and table", async () => {
  const claude = fs.readFileSync("CLAUDE.md", "utf8");
  const reference = fs.readFileSync("Reference.md", "utf8");
  expect(claude).toContain("/api/admin/study-notes/");
  expect(claude).toContain("src/app/api/admin/study-notes/route.ts");
  expect(claude).toContain("study_notes");
  expect(reference).toContain("NotesEditor.tsx");
  expect(reference).toContain("study_notes");
});
