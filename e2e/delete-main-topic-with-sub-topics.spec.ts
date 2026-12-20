import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "default" });
test.use({ actionTimeout: 15_000 });

// Shares one stand-in database file and one stand-in search directory with the older note specs: never run in parallel with them.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const SEARCH_SETTING = process.env.DEEPINFRA_API_KEY ?? "";
const SEARCH_DIR = SEARCH_SETTING.startsWith(STAND_IN_PREFIX) ? SEARCH_SETTING.slice(STAND_IN_PREFIX.length) : "";

const NOTES = "/api/admin/study-notes/";
const SEARCH = "/api/admin/study-notes/searching/";
const HISTORY = "/api/admin/history/study-notes/";
const UNKNOWN = "99999999-9999-4999-8999-999999999999";

type NoteContent = { title: string; course: string; text: string };
const NETWORKING: NoteContent = { title: "Networking", course: "CS101", text: "Networks connect machines." };
const TCP: NoteContent = { title: "TCP", course: "CS101", text: "Segments carry ports." };
const DNS: NoteContent = { title: "DNS", course: "CS101", text: "Names map to addresses." };
const UDP: NoteContent = { title: "UDP", course: "CS101", text: "Datagrams are unordered." };
const DATABASES: NoteContent = { title: "Databases", course: "DB201", text: "Tables hold rows." };

const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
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
const otherCookie = (): Promise<string> => cookieFor("mallory@example.test", "other-1");

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
  expect(SEARCH_DIR, "stand-in search directory").not.toBe("");
  fs.rmSync(SEARCH_DIR, { recursive: true, force: true });
  fs.mkdirSync(SEARCH_DIR, { recursive: true });
}

type Sent = { status: number; json: unknown };
async function send(request: APIRequestContext, method: string, url: string, cookie: string | null, data?: unknown): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, { method, headers, data: data === undefined ? undefined : JSON.stringify(data), maxRedirects: 0 });
  let json: unknown = null;
  try {
    json = JSON.parse(await res.text());
  } catch {
    json = null;
  }
  return { status: res.status(), json };
}
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Sent> =>
  send(request, method, url, await ownerCookie(), data);

async function create(request: APIRequestContext, note: NoteContent, parentId?: string | null): Promise<string> {
  const res = await ownerSend(request, "POST", NOTES, parentId === undefined ? { note } : { note, parentId });
  expect(res.status, "create status").toBe(200);
  return (res.json as { id: string }).id;
}

async function versionCount(request: APIRequestContext, id: string): Promise<number> {
  const res = await ownerSend(request, "GET", HISTORY + "?id=" + id);
  return res.status === 200 ? (res.json as { versions: unknown[] }).versions.length : 0;
}

async function searchableIds(request: APIRequestContext): Promise<string[]> {
  const res = await ownerSend(request, "GET", SEARCH);
  expect(res.status, "states status").toBe(200);
  return (res.json as { states: { id: string }[] }).states.map((s) => s.id);
}

test("E2E-02: the owner confirms deleting a main topic that holds sub topics", async ({ request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const dns = await create(request, DNS, main);
  const udp = await create(request, UDP, main);
  const db = await create(request, DATABASES);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + tcp, { note: { ...TCP, text: "Segments carry ports and flags." } })).status).toBe(200);
  expect(await versionCount(request, tcp)).toBe(2);
  expect(await versionCount(request, db)).toBe(1);
  expect((await ownerSend(request, "POST", SEARCH + "?id=" + main)).status).toBe(200);
  expect((await ownerSend(request, "POST", SEARCH + "?id=" + tcp)).status).toBe(200);
  expect(await searchableIds(request)).toEqual(expect.arrayContaining([main, tcp]));

  const del = await ownerSend(request, "DELETE", NOTES + "?id=" + main + "&subTopics=3");
  expect(del.status).toBe(200);
  expect(del.json).toEqual({ deleted: true });

  for (const id of [main, tcp, dns, udp]) {
    expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status, "note gone").toBe(404);
    expect(await versionCount(request, id), "versions gone").toBe(0);
  }
  const states = await searchableIds(request);
  expect(states).not.toContain(main);
  expect(states).not.toContain(tcp);
  expect((await ownerSend(request, "GET", NOTES + "?id=" + db)).status).toBe(200);
  expect(await versionCount(request, db)).toBe(1);
});

test("E2E-05 [guard]: the owner deletes a single sub topic and its main topic stays", async ({ request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const dns = await create(request, DNS, main);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + main, { note: { ...NETWORKING, text: "Networks connect many machines." } })).status).toBe(200);
  expect(await versionCount(request, main)).toBe(2);

  expect((await ownerSend(request, "DELETE", NOTES + "?id=" + tcp)).status).toBe(200);

  const mainRead = await ownerSend(request, "GET", NOTES + "?id=" + main);
  expect(mainRead.status).toBe(200);
  expect((mainRead.json as { note: { parentId: string | null } }).note.parentId).toBeNull();
  const dnsRead = await ownerSend(request, "GET", NOTES + "?id=" + dns);
  expect(dnsRead.status).toBe(200);
  expect((dnsRead.json as { note: { parentId: string | null } }).note.parentId).toBe(main);
  expect(await versionCount(request, main)).toBe(2);
});

test("E2E-09: another sub topic was added after the delete question was shown", async ({ request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const ids = [main, tcp, await create(request, DNS, main), await create(request, UDP, main), await create(request, { ...TCP, title: "ICMP" }, main)];
  const del = (query: string): Promise<Sent> => ownerSend(request, "DELETE", NOTES + "?id=" + query);
  const allRead = async (): Promise<void> => {
    for (const id of ids) expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status, "still there").toBe(200);
  };

  for (const q of [main + "&subTopics=3", main, tcp + "&subTopics=2"]) {
    const res = await del(q);
    expect(res.status, q).toBe(409);
    expect(res.json).toEqual({ error: "sub-topics-changed" });
  }
  for (const bad of ["", "abc", "-1", "1.5", "051", "51"]) {
    const res = await del(main + "&subTopics=" + bad);
    expect(res.status, "subTopics=" + bad).toBe(400);
    expect(res.json).toEqual({ error: "invalid" });
  }
  const missing = await del(UNKNOWN + "&subTopics=2");
  expect(missing.status).toBe(404);
  expect(missing.json).toEqual({ error: "not-found" });
  await allRead();

  expect((await del(main + "&subTopics=4")).status).toBe(200);
  for (const id of ids) expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status).toBe(404);
});

test("E2E-11 [guard]: someone who is not the owner tries to delete a main topic", async ({ request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const url = NOTES + "?id=" + main + "&subTopics=1";
  expect((await send(request, "DELETE", url, null)).status).toBe(401);
  expect((await send(request, "DELETE", url, await otherCookie())).status).toBe(403);
  expect((await ownerSend(request, "GET", NOTES + "?id=" + main)).status).toBe(200);
  expect((await ownerSend(request, "GET", NOTES + "?id=" + tcp)).status).toBe(200);
});

// ---- Knowledge base screen (Step 2) ----

const PANEL = "/bright-warm-greenhouse/";
const DELETE_FAILED = "The note could not be deleted. Try again, and check that you are signed in as the owner.";
const screenOf = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"]');
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const courseList = (page: Page, course: string): Locator => screenOf(page).getByRole("list", { name: "Notes in " + course, exact: true });
const subList = (page: Page, main: string): Locator => screenOf(page).getByRole("list", { name: "Sub topics of " + main, exact: true });
const confirmGroup = (page: Page): Locator => page.getByRole("group", { name: "Confirm delete", exact: true });
const question = (title: string, n: number): string =>
  n === 0
    ? `Delete "${title}"? This cannot be undone.`
    : `Delete "${title}"? ${n} sub topic${n === 1 ? "" : "s"} will be deleted with it. This cannot be undone.`;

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
  await expect(page.getByRole("heading", { level: 3, name: "Notes", exact: true })).toBeVisible();
}

async function openKnowledgeBase(browser: Browser, width = 1280): Promise<{ context: BrowserContext; page: Page }> {
  const { context, page } = await ownerPage(browser, width);
  await chooseKnowledgeBase(page, width);
  return { context, page };
}

// A main topic's own Delete button comes first in its item; a sub topic is looked up inside its list.
const deleteMain = (page: Page, course: string, title: string): Locator =>
  button(courseList(page, course).getByRole("listitem").filter({ has: page.getByRole("button", { name: title, exact: true }) }), "Delete").first();
const deleteSub = (page: Page, main: string, title: string): Locator =>
  button(subList(page, main).getByRole("listitem").filter({ has: page.getByRole("button", { name: title, exact: true }) }), "Delete");

async function seedNetworking(request: APIRequestContext, subs: NoteContent[]): Promise<{ main: string; subs: string[]; db: string }> {
  dbReset();
  const main = await create(request, NETWORKING);
  const ids: string[] = [];
  for (const s of subs) ids.push(await create(request, s, main));
  const db = await create(request, DATABASES);
  return { main, subs: ids, db };
}

test("E2E-01: the owner confirms deleting a main topic that holds sub topics in the panel", async ({ browser, request }) => {
  await seedNetworking(request, [TCP, DNS, UDP]);
  const { context, page } = await openKnowledgeBase(browser);
  await expect(subList(page, "Networking")).toBeVisible();
  await deleteMain(page, "CS101", "Networking").click();
  await expect(confirmGroup(page).getByText(question("Networking", 3), { exact: true })).toBeVisible();
  await button(confirmGroup(page), "Confirm delete").click();
  await expect(page.getByText("Note deleted", { exact: true })).toBeVisible();
  for (const t of ["Networking", "TCP", "DNS", "UDP"]) await expect(button(screenOf(page), t)).toHaveCount(0);
  await expect(button(screenOf(page), "Databases")).toBeVisible();
  await chooseKnowledgeBase(page, 1280);
  await expect(button(screenOf(page), "Databases")).toBeVisible();
  for (const t of ["Networking", "TCP", "DNS", "UDP"]) await expect(button(screenOf(page), t)).toHaveCount(0);
  await context.close();
});

test("E2E-03: the owner cancels deleting a main topic that holds sub topics", async ({ browser, request }) => {
  await seedNetworking(request, [TCP, DNS, UDP]);
  const { context, page } = await openKnowledgeBase(browser);
  let deletes = 0;
  await page.route("**/api/admin/study-notes/**", (route) => {
    if (route.request().method() === "DELETE") deletes++;
    return route.continue();
  });
  await expect(subList(page, "Networking")).toBeVisible();
  await deleteMain(page, "CS101", "Networking").click();
  await expect(confirmGroup(page).getByText(question("Networking", 3), { exact: true })).toBeVisible();
  await button(confirmGroup(page), "Cancel").click();
  await expect(confirmGroup(page)).toHaveCount(0);
  await expect(button(courseList(page, "CS101"), "Networking")).toBeVisible();
  for (const t of ["TCP", "DNS", "UDP"]) await expect(button(subList(page, "Networking"), t)).toBeVisible();
  await button(subList(page, "Networking"), "TCP").click();
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toHaveValue("Segments carry ports.");
  expect(deletes).toBe(0);
  await context.close();
});

test("E2E-04 [guard]: the owner deletes a single sub topic and its main topic stays in the panel", async ({ browser, request }) => {
  await seedNetworking(request, [TCP, DNS]);
  const { context, page } = await openKnowledgeBase(browser);
  await deleteSub(page, "Networking", "TCP").click();
  await expect(confirmGroup(page).getByText(question("TCP", 0), { exact: true })).toBeVisible();
  await button(confirmGroup(page), "Confirm delete").click();
  await expect(page.getByText("Note deleted", { exact: true })).toBeVisible();
  await expect(button(screenOf(page), "TCP")).toHaveCount(0);
  await expect(button(courseList(page, "CS101"), "Networking")).toBeVisible();
  await expect(button(subList(page, "Networking"), "DNS")).toBeVisible();
  await context.close();
});

test("E2E-06 [guard]: the question for a main topic with no sub topics is unchanged", async ({ browser, request }) => {
  await seedNetworking(request, [TCP]);
  const { context, page } = await openKnowledgeBase(browser);
  await deleteMain(page, "DB201", "Databases").click();
  await expect(confirmGroup(page).getByText(question("Databases", 0), { exact: true })).toBeVisible();
  await context.close();
});

test("E2E-07: the question names one sub topic in the singular", async ({ browser, request }) => {
  await seedNetworking(request, [TCP]);
  const { context, page } = await openKnowledgeBase(browser);
  await deleteMain(page, "CS101", "Networking").click();
  await expect(confirmGroup(page).getByText(question("Networking", 1), { exact: true })).toBeVisible();
  await button(confirmGroup(page), "Confirm delete").click();
  await expect(page.getByText("Note deleted", { exact: true })).toBeVisible();
  await expect(button(screenOf(page), "Networking")).toHaveCount(0);
  await expect(button(screenOf(page), "TCP")).toHaveCount(0);
  await context.close();
});

test("E2E-08: another sub topic was added after the delete question was shown", async ({ browser, request }) => {
  const seeded = await seedNetworking(request, [TCP, DNS, UDP]);
  const { context, page } = await openKnowledgeBase(browser);
  await deleteMain(page, "CS101", "Networking").click();
  await expect(confirmGroup(page).getByText(question("Networking", 3), { exact: true })).toBeVisible();
  const arp = await create(request, { title: "ARP", course: "CS101", text: "Maps IP to MAC." }, seeded.main);
  await button(confirmGroup(page), "Confirm delete").click();
  const changed = page.getByText('"Networking" changed, so nothing was deleted.', { exact: true });
  await expect(changed).toBeVisible();
  await expect(confirmGroup(page)).toHaveCount(0);
  for (const t of ["TCP", "DNS", "UDP", "ARP"]) await expect(button(subList(page, "Networking"), t)).toBeVisible();
  await expect(changed).toBeVisible();
  for (const id of [seeded.main, ...seeded.subs, arp]) expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status).toBe(200);
  await context.close();
});

test("E2E-10: deleting fails because the notes could not be reached", async ({ browser, request }) => {
  await seedNetworking(request, [TCP, DNS, UDP]);
  const { context, page } = await openKnowledgeBase(browser);
  const failing = (route: Route): Promise<void> =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' })
      : route.continue();
  await page.route("**/api/admin/study-notes/**", failing);
  await deleteMain(page, "CS101", "Networking").click();
  await expect(confirmGroup(page).getByText(question("Networking", 3), { exact: true })).toBeVisible();
  await button(confirmGroup(page), "Confirm delete").click();
  await expect(page.getByText(DELETE_FAILED, { exact: true })).toBeVisible();
  await expect(button(courseList(page, "CS101"), "Networking")).toBeVisible();
  for (const t of ["TCP", "DNS", "UDP"]) await expect(button(subList(page, "Networking"), t)).toBeVisible();
  await page.unroute("**/api/admin/study-notes/**", failing);
  await button(confirmGroup(page), "Confirm delete").click();
  await expect(page.getByText("Note deleted", { exact: true })).toBeVisible();
  await context.close();
});

test("E2E-12: at 375 px the question wraps inside the screen in both themes", async ({ browser, request }) => {
  await seedNetworking(request, [TCP, DNS, UDP]);
  const { context, page } = await openKnowledgeBase(browser, 375);
  await deleteMain(page, "CS101", "Networking").click();
  const text = confirmGroup(page).getByText(question("Networking", 3), { exact: true });
  await expect(text).toBeVisible();
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), theme + ": page fits").toBe(true);
    const box = (await text.boundingBox()) as { x: number; width: number; height: number };
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vw);
    const lh = await text.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2);
    expect(box.height, theme + ": wrapped").toBeGreaterThan(1.5 * lh);
    for (const name of ["Confirm delete", "Cancel"]) {
      const b = (await button(confirmGroup(page), name).boundingBox()) as { x: number; width: number };
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(vw);
    }
  }
  await context.close();
});
