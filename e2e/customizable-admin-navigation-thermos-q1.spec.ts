import fs from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const PANEL = "/bright-warm-greenhouse/";
const BREAK_KEY = "adminBottomBarUnreachable";
const NOT_SAVED = "The bottom bar was not saved. It stays as it was.";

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
async function openPicker(page: Page): Promise<void> {
  await barOf(page).getByRole("button", { name: "Menu", exact: true }).click();
  await expect(sheetOf(page)).toBeVisible();
  await sheetOf(page).getByRole("button", { name: "Customize bottom bar" }).click();
  await expect(pickerOf(page)).toBeVisible();
  await expect(sheetOf(page)).toHaveCount(0);
}
const alertOf = (page: Page): Locator => pickerOf(page).getByRole("alert");

async function firstFailedSave(page: Page): Promise<void> {
  await openPicker(page);
  dbSetFlag(BREAK_KEY);
  await pick(page, "Save").click();
  await expect(alertOf(page)).toHaveText(NOT_SAVED);
}

test("Q1-1: the not-saved alert is hidden while a second save is in flight and shows again when it fails", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await firstFailedSave(page);

  let release: () => void = () => undefined;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  await context.route("**/api/admin/bottom-bar/", async (route) => {
    if (route.request().method() === "PUT") {
      started = true;
      await hold;
    }
    await route.continue();
  });

  await pick(page, "Save").click();
  await expect.poll(() => started).toBe(true);
  await expect(alertOf(page)).toHaveCount(0);
  release();
  await expect(alertOf(page)).toHaveText(NOT_SAVED);
  await expect(pickerOf(page)).toBeVisible();
  await context.close();
});

test("Q1-2: moving a pick after a failed save leaves the alert visible", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await firstFailedSave(page);
  await pick(page, "Move Profile down").click();
  await expect(alertOf(page)).toBeVisible();
  await expect(alertOf(page)).toHaveText(NOT_SAVED);
  await context.close();
});
