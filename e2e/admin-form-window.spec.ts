import fs from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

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

async function ownerContext(browser: Browser, width: number, height: number): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const value = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  return { context, page: await context.newPage() };
}

const board = (page: Page) => page.locator('section[aria-label="Tasks board"]');
const column = (page: Page, name: string) =>
  board(page)
    .getByRole("list", { name: "Columns" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const windowOf = (page: Page) => page.getByRole("dialog", { name: "Add task", exact: true });

async function openBoard(page: Page, width: number): Promise<void> {
  await page.goto(PANEL);
  if (width >= 1000) {
    await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Tasks", exact: true }).click();
  } else {
    await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("dialog", { name: "All sections" }).getByRole("button", { name: "Tasks", exact: true }).click();
  }
  await expect(board(page)).toBeVisible();
  await expect(column(page, "To do")).toBeVisible();
}

async function openAdd(page: Page): Promise<void> {
  await column(page, "To do").getByRole("button", { name: "Add task", exact: true }).click();
  await expect(windowOf(page)).toBeVisible();
}

const otherForms = (page: Page) => page.locator("form").filter({ hasNot: page.getByRole("button", { name: "Sign out", exact: true }) });

test("E2E-01: the owner adds a task in a window", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openBoard(page, 1440);
  await openAdd(page);
  const dialog = windowOf(page);
  await expect(dialog.getByRole("button", { name: "Save task", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await expect(column(page, "To do").locator("form")).toHaveCount(0);
  await context.close();
});

test("E2E-02: the owner saves a task from the window", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openBoard(page, 1440);
  await openAdd(page);
  const dialog = windowOf(page);
  await dialog.getByLabel("Title", { exact: true }).fill("Pay rent");
  await dialog.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(column(page, "To do").getByRole("list", { name: "Tasks in To do" }).getByRole("listitem")).toHaveCount(1);
  await expect(column(page, "To do").getByRole("list", { name: "Tasks in To do" }).getByRole("button", { name: "Pay rent", exact: true })).toBeVisible();
  await expect(otherForms(page)).toHaveCount(0);
  await context.close();
});

test("E2E-03: the owner adds and renames a column in windows", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openBoard(page, 1440);
  const addWindow = page.getByRole("dialog", { name: "Add column", exact: true });
  await page.getByRole("button", { name: "Add column", exact: true }).first().click();
  await expect(addWindow).toBeVisible();
  await addWindow.getByLabel("Column name", { exact: true }).fill("Review");
  await addWindow.getByRole("button", { name: "Save column", exact: true }).click();
  await expect(addWindow).toHaveCount(0);
  await expect(column(page, "Review")).toBeVisible();

  await column(page, "Review").getByRole("button", { name: "Rename", exact: true }).click();
  const renameWindow = page.getByRole("dialog", { name: "Rename column", exact: true });
  await expect(renameWindow).toBeVisible();
  const field = renameWindow.getByLabel("Column name", { exact: true });
  await field.fill("");
  await field.fill("Checked");
  await renameWindow.getByRole("button", { name: "Save column", exact: true }).click();
  await expect(renameWindow).toHaveCount(0);
  await expect(column(page, "Checked")).toBeVisible();
  await expect(column(page, "Review")).toHaveCount(0);
  await context.close();
});

test("E2E-04: the window opens as a bottom sheet on a phone", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 390, 844);
  await openBoard(page, 390);
  await openAdd(page);
  const dialog = windowOf(page);
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(box!.width)).toBe(390);
  expect(Math.round(box!.y + box!.height)).toBe(844);
  expect(box!.y).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  for (const name of ["Save task", "Cancel"]) {
    const b = await dialog.getByRole("button", { name, exact: true }).boundingBox();
    expect(b, name).not.toBeNull();
    expect(b!.y).toBeGreaterThanOrEqual(0);
    expect(b!.y + b!.height).toBeLessThanOrEqual(844);
    expect(b!.x + b!.width).toBeLessThanOrEqual(390);
  }
  await context.close();
});

test("E2E-07: Escape closes an untouched window and asks first when text was typed", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openBoard(page, 1440);
  await openAdd(page);
  await page.keyboard.press("Escape");
  await expect(windowOf(page)).toHaveCount(0);
  await expect(page.getByText("Leave without saving?")).toHaveCount(0);

  await openAdd(page);
  const title = windowOf(page).getByLabel("Title", { exact: true });
  await title.fill("Pay rent");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Leave without saving?")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Leave without saving?")).toHaveCount(0);
  await expect(windowOf(page)).toBeVisible();
  await expect(title).toHaveValue("Pay rent");
  await context.close();
});

test("E2E-08: a double press on Save sends one request", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openBoard(page, 1440);
  let posts = 0;
  await page.route("**/api/admin/tasks/", async (route) => {
    if (route.request().method() === "POST") posts += 1;
    await route.continue();
  });
  await openAdd(page);
  const dialog = windowOf(page);
  await dialog.getByLabel("Title", { exact: true }).fill("Pay rent");
  await dialog.getByRole("button", { name: "Save task", exact: true }).dblclick({ delay: 0 });
  const cards = column(page, "To do").getByRole("list", { name: "Tasks in To do" }).getByRole("listitem");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Pay rent");
  expect(posts).toBe(1);
  await context.close();
});

test("E2E-23 [guard]: the window sends the same task body as the inline form did", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openBoard(page, 1440);
  const bodies: Record<string, unknown>[] = [];
  await page.route("**/api/admin/tasks/", async (route) => {
    if (route.request().method() === "POST") bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.continue();
  });
  await openAdd(page);
  const dialog = windowOf(page);
  await dialog.getByLabel("Title", { exact: true }).fill("Pay rent");
  await dialog.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(column(page, "To do").getByRole("button", { name: "Pay rent", exact: true })).toBeVisible();
  expect(bodies).toHaveLength(1);
  const body = bodies[0];
  expect(body.title).toBe("Pay rent");
  expect(body.description).toBe("");
  expect(body.priority).toBe("medium");
  expect(body.dueDate).toBeNull();
  expect(body.points).toBeNull();
  expect(Object.keys(body).filter((k) => k === "repeats" && body[k] !== "none")).toEqual([]);
  expect(body.sprintId === undefined || body.sprintId === null || body.sprintId === "").toBe(true);
  await context.close();
});

const manageGroup = (page: Page) => board(page).getByRole("group", { name: "Manage tags", exact: true });
const tagWindow = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

async function openManageTags(page: Page): Promise<void> {
  await openBoard(page, 1440);
  await board(page).getByRole("button", { name: "Manage tags", exact: true }).click();
  await expect(manageGroup(page)).toBeVisible();
}

async function openUnsavedTag(page: Page): Promise<void> {
  await openManageTags(page);
  await manageGroup(page).getByRole("button", { name: "Add tag", exact: true }).click();
  await expect(tagWindow(page, "Add tag")).toBeVisible();
  await tagWindow(page, "Add tag").getByLabel("Tag name", { exact: true }).fill("urgent");
}

test("E2E-05: cancelling a tag window with typed text asks first", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openUnsavedTag(page);
  await tagWindow(page, "Add tag").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("Leave without saving?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stay", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave without saving", exact: true })).toBeVisible();
  await context.close();
});

test("E2E-06: Stay keeps the tag window and its text, leaving drops it", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openUnsavedTag(page);
  const dialog = tagWindow(page, "Add tag");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Tag name", { exact: true })).toHaveValue("urgent");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Leave without saving", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(manageGroup(page).getByRole("list", { name: "All tags" }).getByText("urgent")).toHaveCount(0);
  await context.close();
});

test("E2E-14: the owner adds and edits a board tag in windows", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openManageTags(page);
  await manageGroup(page).getByRole("button", { name: "Add tag", exact: true }).click();
  const addWin = tagWindow(page, "Add tag");
  await addWin.getByLabel("Tag name", { exact: true }).fill("urgent");
  await addWin.getByRole("button", { name: "Save tag", exact: true }).click();
  await expect(addWin).toHaveCount(0);
  const list = manageGroup(page).getByRole("list", { name: "All tags" });
  await expect(list.getByText("urgent", { exact: true })).toBeVisible();

  await manageGroup(page).getByRole("button", { name: "Edit tag urgent", exact: true }).click();
  const editWin = tagWindow(page, "Edit tag");
  await expect(editWin).toBeVisible();
  await editWin.getByLabel("Tag name", { exact: true }).fill("urgent!");
  await editWin.getByRole("button", { name: "Save tag", exact: true }).click();
  await expect(editWin).toHaveCount(0);
  await expect(list.getByText("urgent!", { exact: true })).toBeVisible();
  await expect(board(page).locator("form")).toHaveCount(0);
  await context.close();
});

test("E2E-15: the owner adds and renames a subscription tag in windows", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Subscriptions", exact: true }).click();
  const area = page.getByRole("group", { name: "Subscription tags", exact: true });
  await expect(area).toBeVisible();
  await area.getByRole("button", { name: "Add tag", exact: true }).click();
  const addWin = tagWindow(page, "Add tag");
  await expect(addWin).toBeVisible();
  await addWin.getByLabel("Tag name", { exact: true }).fill("bills");
  await addWin.getByRole("button", { name: "Save tag", exact: true }).click();
  await expect(addWin).toHaveCount(0);
  const list = area.getByRole("list", { name: "All subscription tags" });
  await expect(list.getByText("bills", { exact: true })).toBeVisible();

  await area.getByRole("button", { name: "Rename tag bills", exact: true }).click();
  const renameWin = tagWindow(page, "Rename tag");
  await expect(renameWin).toBeVisible();
  await renameWin.getByLabel("Tag name", { exact: true }).fill("bills2");
  await renameWin.getByRole("button", { name: "Save tag", exact: true }).click();
  await expect(renameWin).toHaveCount(0);
  await expect(list.getByText("bills2", { exact: true })).toBeVisible();
  await expect(area.locator("form")).toHaveCount(0);
  await context.close();
});
