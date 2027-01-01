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
const NOT_SAVED = "The bottom bar was not saved. It stays as it was.";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function ownerCookie(): Promise<string> {
  const token = await encode({ token: { ...OWNER() }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  writeDbFile(content);
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) dbUnsetFlag(BREAK_KEY);
});

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

// `hold` (optional) is a promise the first GET of the bar route waits for.
async function phone(browser: Browser, hold?: Promise<void>): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 375, height: 812 } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  if (hold !== undefined) {
    let first = true;
    await context.route("**/api/admin/bottom-bar/", async (route) => {
      if (first && route.request().method() === "GET") {
        first = false;
        await hold;
      }
      await route.continue();
    });
  }
  const page = await context.newPage();
  await page.goto(PANEL);
  return { context, page };
}

const barOf = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const pickerOf = (page: Page): Locator => page.getByRole("dialog", { name: "Customize bottom bar" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const barTexts = async (page: Page): Promise<string[]> => (await barOf(page).getByRole("button").allTextContents()).map((t) => t.trim());
const expectBar = async (page: Page, texts: string[]): Promise<void> => {
  await expect.poll(() => barTexts(page)).toEqual(texts);
};
async function openSheet(page: Page): Promise<void> {
  await barOf(page).getByRole("button", { name: "Menu", exact: true }).click();
  await expect(sheetOf(page)).toBeVisible();
}
async function openPicker(page: Page): Promise<void> {
  await openSheet(page);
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
const expectChoice = async (page: Page, labels: string[]): Promise<void> => {
  await expect.poll(() => choiceOf(page)).toEqual(labels);
};
const pick = (page: Page, name: string): Locator => pickerOf(page).getByRole("button", { name, exact: true });
async function seed(request: APIRequestContext, sections: string[]): Promise<void> {
  const res = await request.fetch(API, {
    method: "PUT",
    headers: { cookie: await ownerCookie(), "content-type": "application/json" },
    data: JSON.stringify({ sections }),
    maxRedirects: 0,
  });
  expect(res.status()).toBe(200);
}
async function removeDefaults(page: Page): Promise<void> {
  for (const l of ["Overview", "Profile", "Posts", "Images"]) await pick(page, `Remove ${l}`).click();
}
// A held first read: returns the promise to pass to phone() and the function that releases it.
function gate(): { hold: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { hold, release };
}
// Remove the four defaults, add Tasks and Subscriptions, break, click Save.
async function failedSave(page: Page): Promise<void> {
  await openPicker(page);
  await removeDefaults(page);
  await pick(page, "Add Tasks").click();
  await pick(page, "Add Subscriptions").click();
  dbSetFlag(BREAK_KEY);
  await pick(page, "Save").click();
  await expect(pickerOf(page).getByRole("alert")).toHaveText(NOT_SAVED);
}

test("E2E-01: a failed read shows the default bar, and after a retry the picker shows the stored choice", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks", "subscriptions"]);
  dbSetFlag(BREAK_KEY);
  const { context, page } = await phone(browser);
  await expectBar(page, DEFAULT_BAR);
  await expect(page.getByText("Application error")).toHaveCount(0);
  await openSheet(page);
  dbUnsetFlag(BREAK_KEY);
  await sheetOf(page).getByRole("button", { name: "Customize bottom bar" }).click();
  await expect(pickerOf(page)).toBeVisible();
  await expectChoice(page, ["Tasks", "Subscriptions"]);
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  await pick(page, "Close").click();
  await expect(pickerOf(page)).toHaveCount(0);
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks", "subscriptions"] }]);
  await context.close();
});

test("E2E-02: while the read is slow Save is disabled, then the picker shows the stored choice", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks", "subscriptions"]);
  const { hold, release } = gate();
  const { context, page } = await phone(browser, hold);
  await openPicker(page);
  await expectChoice(page, ["Overview", "Profile", "Posts", "Images"]);
  await expect(pick(page, "Save")).toBeDisabled();
  release();
  await expectChoice(page, ["Tasks", "Subscriptions"]);
  await expect(pick(page, "Save")).toBeEnabled();
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  await context.close();
});

test("E2E-09: an edit made while the read is slow is replaced by the stored bar when it arrives", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks", "subscriptions"]);
  const { hold, release } = gate();
  const { context, page } = await phone(browser, hold);
  await openPicker(page);
  await pick(page, "Remove Overview").click();
  await expect(pick(page, "Save")).toBeDisabled();
  await expectChoice(page, ["Profile", "Posts", "Images"]);
  release();
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  await expectChoice(page, ["Tasks", "Subscriptions"]);
  await expect(pick(page, "Save")).toBeEnabled();
  await pick(page, "Remove Subscriptions").click();
  await pick(page, "Save").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expectBar(page, ["Tasks", "Menu"]);
  await expect.poll(() => readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks"] }]);
  await context.close();
});

test("E2E-04: a failed save keeps the picks and the sentence through changes, and Escape discards them", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await expectBar(page, DEFAULT_BAR);
  await failedSave(page);
  const alert = pickerOf(page).getByRole("alert");
  await expect(pickerOf(page)).toBeVisible();
  await expectChoice(page, ["Tasks", "Subscriptions"]);
  await expectBar(page, DEFAULT_BAR);
  expect(readDbFile()).not.toHaveProperty("admin_bottom_bar");
  await pick(page, "Move Subscriptions up").click();
  await expectChoice(page, ["Subscriptions", "Tasks"]);
  await expect(alert).toBeVisible();
  await expect(alert).toHaveText(NOT_SAVED);
  await pick(page, "Move Subscriptions down").click();
  await expectChoice(page, ["Tasks", "Subscriptions"]);
  await expect(pick(page, "Save")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(pickerOf(page)).toHaveCount(0);
  await openPicker(page);
  await expectChoice(page, ["Overview", "Profile", "Posts", "Images"]);
  await expect(page.getByText("The bottom bar was not saved")).toHaveCount(0);
  await context.close();
});

test("E2E-05: after a failed save a later successful save stores the picks and clears the sentence", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await expectBar(page, DEFAULT_BAR);
  await failedSave(page);
  await pick(page, "Move Subscriptions up").click();
  await pick(page, "Move Subscriptions down").click();
  await expectChoice(page, ["Tasks", "Subscriptions"]);
  await expect(pickerOf(page).getByRole("alert")).toHaveText(NOT_SAVED);
  dbUnsetFlag(BREAK_KEY);
  await pick(page, "Save").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expect(page.getByText("Bottom bar saved")).toBeVisible();
  await expect(page.getByText("The bottom bar was not saved")).toHaveCount(0);
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  await expect.poll(() => readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks", "subscriptions"] }]);
  await context.close();
});

test("E2E-06 [guard]: the other sections stay in the sheet", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks", "subscriptions"]);
  dbSetFlag(BREAK_KEY);
  const { context, page } = await phone(browser);
  await expectBar(page, DEFAULT_BAR);
  await openSheet(page);
  const nav = sheetOf(page).getByRole("navigation", { name: "Admin sections" });
  await expect(nav.getByRole("button")).toHaveCount(11);
  expect((await nav.getByRole("button").allTextContents()).map((t) => t.trim())).toEqual([
    "Overview",
    "Profile",
    "Experience",
    "Projects",
    "Certifications",
    "Tech stack",
    "Posts",
    "Images",
    "Knowledge base",
    "Tasks",
    "Subscriptions",
  ]);
  expect((await barTexts(page)).at(-1)).toBe("Menu");
  await context.close();
});

test("E2E-07 [guard]: an unknown stored choice is left alone", async ({ browser }) => {
  dbReset();
  writeDbFile({ admin_bottom_bar: [{ sections: ["nope", "also-nope"] }] });
  const { context, page } = await phone(browser);
  await expectBar(page, DEFAULT_BAR);
  await openPicker(page);
  await expectChoice(page, ["Overview", "Profile", "Posts", "Images"]);
  await pick(page, "Close").click();
  await expect(pickerOf(page)).toHaveCount(0);
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["nope", "also-nope"] }]);
  await context.close();
});
