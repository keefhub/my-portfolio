import fs from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// A form window keeps focus while it is open and gives it back to the button that opened it.

const STAND_IN_PREFIX = "stand-in:";
const DB_VALUE = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_VALUE.startsWith(STAND_IN_PREFIX) ? DB_VALUE.slice(STAND_IN_PREFIX.length) : "";

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";

function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}

async function ownerContext(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  const value = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  return { context, page: await context.newPage() };
}

const board = (page: Page): Locator => page.locator('section[aria-label="Tasks board"]');
const column = (page: Page, name: string): Locator =>
  board(page)
    .getByRole("list", { name: "Columns" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const windowOf = (page: Page, name: string): Locator => page.getByRole("dialog", { name, exact: true });

async function openBoard(page: Page): Promise<void> {
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(board(page)).toBeVisible();
  await expect(column(page, "To do")).toBeVisible();
}

const hasFocusInside = (dialog: Locator): Promise<boolean> => dialog.evaluate((el) => el.contains(document.activeElement));

async function openByKeyboard(page: Page, opener: Locator, dialog: Locator): Promise<void> {
  await opener.focus();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect.poll(() => hasFocusInside(dialog), { message: "focus moves into the window" }).toBe(true);
}

/** A mouse press on the scrim, well away from the centred window. */
const pressScrim = (page: Page): Promise<void> => page.mouse.click(5, 5);

test("E2E-C1-01: closing Rename with Escape focuses that Rename button again", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await openBoard(page);
  const opener = column(page, "To do").getByRole("button", { name: "Rename", exact: true });
  const dialog = windowOf(page, "Rename column");
  await openByKeyboard(page, opener, dialog);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await context.close();
});

test("E2E-C1-02: cancelling Add column focuses the Add column button again", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await openBoard(page);
  const opener = board(page).getByRole("button", { name: "Add column", exact: true }).first();
  const dialog = windowOf(page, "Add column");
  await openByKeyboard(page, opener, dialog);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await context.close();
});

test("E2E-C1-03: closing Add task with Escape focuses that column's Add task button again", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await openBoard(page);
  const opener = column(page, "In progress").getByRole("button", { name: "Add task", exact: true });
  const dialog = windowOf(page, "Add task");
  await openByKeyboard(page, opener, dialog);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await context.close();
});

test("E2E-C1-04: closing Edit tag with Escape focuses that Edit tag button again", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  const made = await context.request.post("/api/admin/tasks/tags/", { data: { name: "urgent", colour: 1 } });
  expect(made.status()).toBe(200);
  await openBoard(page);
  await board(page).getByRole("button", { name: "Manage tags", exact: true }).click();
  const opener = board(page)
    .getByRole("group", { name: "Manage tags", exact: true })
    .getByRole("button", { name: "Edit tag urgent", exact: true });
  const dialog = windowOf(page, "Edit tag");
  await openByKeyboard(page, opener, dialog);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await context.close();
});

test("E2E-C1-05: a press on the scrim keeps focus in the window, so Escape still closes it", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await openBoard(page);
  const opener = board(page).getByRole("button", { name: "Add column", exact: true }).first();
  const dialog = windowOf(page, "Add column");
  await openByKeyboard(page, opener, dialog);
  await pressScrim(page);
  await expect(dialog).toBeVisible();
  expect(await hasFocusInside(dialog), "focus is still inside the dialog").toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await context.close();
});

test("E2E-C1-06: after a scrim press, Tab stays in the window and Escape still asks about typed text", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await openBoard(page);
  const opener = board(page).getByRole("button", { name: "Add column", exact: true }).first();
  const dialog = windowOf(page, "Add column");
  await openByKeyboard(page, opener, dialog);
  const field = dialog.getByLabel("Column name", { exact: true });
  await field.fill("Review");
  await pressScrim(page);
  await expect(dialog).toBeVisible();
  expect(await hasFocusInside(dialog), "focus is still inside the dialog after the press").toBe(true);
  await page.keyboard.press("Tab");
  expect(await hasFocusInside(dialog), "focus is inside the dialog after Tab").toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByText("Leave without saving?")).toBeVisible();
  await page.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(field).toHaveValue("Review");
  await context.close();
});
