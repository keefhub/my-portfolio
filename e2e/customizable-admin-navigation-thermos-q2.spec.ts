import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/bottom-bar/";
const PANEL = "/bright-warm-greenhouse/";
const BREAK_KEY = "adminBottomBarUnreachable";
const DEFAULT_BAR = ["Overview", "Profile", "Posts", "Images", "Menu"];
const LOAD_FAILED = "The saved bottom bar could not be loaded.";

const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";

async function ownerCookie(): Promise<string> {
  const claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
  const token = await encode({ token: claims, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}

test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) dbUnsetFlag(BREAK_KEY);
});

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function phone(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 375, height: 812 } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  return { context, page };
}

const barOf = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const pickerOf = (page: Page): Locator => page.getByRole("dialog", { name: "Customize bottom bar" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const pick = (page: Page, name: string): Locator => pickerOf(page).getByRole("button", { name, exact: true });
const barTexts = async (page: Page): Promise<string[]> => (await barOf(page).getByRole("button").allTextContents()).map((t) => t.trim());
async function openPicker(page: Page): Promise<void> {
  await barOf(page).getByRole("button", { name: "Menu", exact: true }).click();
  await expect(sheetOf(page)).toBeVisible();
  await sheetOf(page).getByRole("button", { name: "Customize bottom bar" }).click();
  await expect(pickerOf(page)).toBeVisible();
  await expect(sheetOf(page)).toHaveCount(0);
}
const choiceOf = async (page: Page): Promise<string[]> => {
  const labels = await pickerOf(page)
    .getByRole("list", { name: "Bottom bar sections" })
    .getByRole("button", { name: /^Remove / })
    .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  return labels.map((l) => l.replace(/^Remove /, ""));
};
async function seed(request: APIRequestContext, sections: string[]): Promise<void> {
  const res = await request.fetch(API, {
    method: "PUT",
    headers: { cookie: await ownerCookie(), "content-type": "application/json" },
    data: JSON.stringify({ sections }),
    maxRedirects: 0,
  });
  expect(res.status()).toBe(200);
}
const statusOf = (page: Page): Locator => pickerOf(page).getByRole("status").filter({ hasText: LOAD_FAILED });

test("Q2-1: a failed read is said in the picker, Save is blocked, and Retry reads the stored choice", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks", "subscriptions"]);
  dbSetFlag(BREAK_KEY);
  const { context, page } = await phone(browser);
  await openPicker(page);
  await expect(statusOf(page)).toHaveText(LOAD_FAILED);
  await expect(pick(page, "Retry")).toBeVisible();
  await expect(pick(page, "Save")).toBeDisabled();
  await expect.poll(() => barTexts(page)).toEqual(DEFAULT_BAR);

  await pick(page, "Retry").click();
  await expect(statusOf(page)).toHaveText(LOAD_FAILED);
  await expect(pick(page, "Save")).toBeDisabled();

  dbUnsetFlag(BREAK_KEY);
  await pick(page, "Retry").click();
  await expect(statusOf(page)).toHaveCount(0);
  await expect(pick(page, "Retry")).toHaveCount(0);
  await expect(pick(page, "Save")).toBeEnabled();
  await expect.poll(() => choiceOf(page)).toEqual(["Tasks", "Subscriptions"]);
  await context.close();
});

test("Q2-2: with the read failed the stored choice is unchanged after the picker is closed", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks", "subscriptions"]);
  dbSetFlag(BREAK_KEY);
  const { context, page } = await phone(browser);
  await openPicker(page);
  await expect(statusOf(page)).toHaveText(LOAD_FAILED);
  await expect(pick(page, "Save")).toBeDisabled();
  await pick(page, "Close").click();
  await expect(pickerOf(page)).toHaveCount(0);
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks", "subscriptions"] }]);
  await context.close();
});
