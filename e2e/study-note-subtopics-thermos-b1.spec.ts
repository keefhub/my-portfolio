import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.use({ actionTimeout: 15_000 });

// Shares one stand-in database file with the other note specs: every test starts with dbReset(); never run in parallel with them.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const NOTES = "/api/admin/study-notes/";
const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const LOAD_FAILED = "The notes could not be loaded.";

type NoteContent = { title: string; course: string; text: string };
const NETWORKING: NoteContent = { title: "Networking", course: "CS101", text: "Networks connect computers." };
const TCP: NoteContent = { title: "TCP", course: "CS101", text: "Segments carry ports." };

const setting = (name: string): string => process.env[name] ?? "";
async function ownerCookie(): Promise<string> {
  const token = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}
async function create(request: APIRequestContext, note: NoteContent, parentId?: string | null): Promise<string> {
  const res = await request.fetch(NOTES, {
    method: "POST",
    headers: { cookie: await ownerCookie(), "content-type": "application/json" },
    data: JSON.stringify(parentId === undefined ? { note } : { note, parentId }),
    maxRedirects: 0,
  });
  expect(res.status(), "create status").toBe(200);
  return ((await res.json()) as { id: string }).id;
}

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"]');
const h3 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 3, name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const field = (page: Page, name: "Title" | "Course" | "Text"): Locator => page.getByRole("textbox", { name, exact: true });

async function openKnowledgeBase(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  await button(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  await expect(screenOf(page)).toBeVisible();
  await expect(h3(page, "Notes").or(page.getByRole("alert").filter({ hasText: LOAD_FAILED }))).toBeVisible();
  return { context, page };
}

async function openNetworking(browser: Browser, request: APIRequestContext): Promise<{ context: BrowserContext; page: Page }> {
  dbReset();
  const net = await create(request, NETWORKING);
  await create(request, TCP, net);
  const opened = await openKnowledgeBase(browser);
  await button(screenOf(opened.page), "Networking").click();
  await expect(h3(opened.page, "Edit note")).toBeVisible();
  await expect(field(opened.page, "Title")).toHaveValue("Networking");
  return opened;
}

test("thermos B1: with an edited title, the sub topic button asks first; Stay keeps the edit", async ({ browser, request }) => {
  const { context, page } = await openNetworking(browser, request);
  await field(page, "Title").fill("Networking basics");
  // The form opens in a window over the list, so the edited form is left through its Close button.
  await page.getByRole("dialog", { name: "Edit note" }).getByRole("button", { name: "Close", exact: true }).click();
  await expect(button(page, "Leave without saving")).toBeVisible();
  await button(page, "Stay").click();
  await expect(button(page, "Leave without saving")).toHaveCount(0);
  await expect(field(page, "Title")).toHaveValue("Networking basics");
  await expect(h3(page, "Edit note")).toBeVisible();
  await context.close();
});

test("thermos B1: leaving through the prompt opens the sub topic", async ({ browser, request }) => {
  const { context, page } = await openNetworking(browser, request);
  await field(page, "Title").fill("Networking basics");
  await page.getByRole("dialog", { name: "Edit note" }).getByRole("button", { name: "Close", exact: true }).click();
  await button(page, "Leave without saving").click();
  await button(screenOf(page), "TCP").click();
  await expect(field(page, "Title")).toHaveValue("TCP");
  await expect(field(page, "Text")).toHaveValue(TCP.text);
  await context.close();
});

test("thermos B1 [guard]: with no edit the sub topic opens at once with no prompt", async ({ browser, request }) => {
  const { context, page } = await openNetworking(browser, request);
  await page.getByRole("dialog", { name: "Edit note" }).getByRole("button", { name: "Close", exact: true }).click();
  await expect(button(page, "Leave without saving")).toHaveCount(0);
  await button(screenOf(page), "TCP").click();
  await expect(field(page, "Title")).toHaveValue("TCP");
  await expect(button(page, "Leave without saving")).toHaveCount(0);
  await context.close();
});
