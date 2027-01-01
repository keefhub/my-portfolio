import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// An opened task is a modal: a dialog over a scrim, with a header, titled sections and a footer of actions.

const STAND_IN_PREFIX = "stand-in:";
const DB_FILE = (process.env.POSTGRES_URL ?? "").startsWith(STAND_IN_PREFIX) ? (process.env.POSTGRES_URL ?? "").slice(STAND_IN_PREFIX.length) : "";
const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";

async function ownerToken(): Promise<string> {
  const claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}

function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}

async function send(request: APIRequestContext, token: string, method: string, url: string, data?: unknown): Promise<unknown> {
  const res = await request.fetch(url, {
    method,
    headers: { cookie: `${SESSION_COOKIE}=${token}`, "content-type": "application/json" },
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  expect(res.status()).toBe(200);
  return res.json();
}

async function seed(request: APIRequestContext, token: string): Promise<void> {
  const { columns } = (await send(request, token, "GET", COLUMNS)) as { columns: { id: string; name: string }[] };
  const todo = columns.find((column) => column.name === "To do")!.id;
  const made = (await send(request, token, "POST", API, {
    columnId: todo,
    title: "Renew passport",
    description: "Book the **appointment** first",
    priority: "high",
    dueDate: "2026-12-20",
  })) as { task: { id: string } };
  await send(request, token, "POST", API, { columnId: todo, title: "File taxes", description: "", priority: "low", dueDate: null });
  await send(request, token, "POST", "/api/admin/tasks/checklist/", { taskId: made.task.id, text: "Photos" });
}

async function newOwnerContext(browser: Browser, token: string, scheme: "light" | "dark"): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: scheme });
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(board(page)).toBeVisible();
  return { context, page };
}

const board = (page: Page): Locator => page.locator('section[aria-label="Tasks board"]');
const card = (page: Page, title: string): Locator => board(page).getByRole("button", { name: title, exact: true });
const dialog = (page: Page, title: string): Locator => page.getByRole("dialog", { name: title, exact: true });
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const scrimOf = (page: Page): Locator => page.locator("[data-task-scrim]");
const pressScrim = (page: Page): Promise<void> => scrimOf(page).click({ position: { x: 4, y: 4 } });

async function openTask(page: Page, title = "Renew passport"): Promise<Locator> {
  await card(page, title).click();
  const modal = dialog(page, title);
  await expect(modal).toBeVisible();
  return modal;
}

test("E2E-01: an opened task is a dialog with a header, its details, titled sections and a footer of actions", async ({ browser, request }) => {
  dbReset();
  const token = await ownerToken();
  await seed(request, token);
  const { context, page } = await newOwnerContext(browser, token, "light");
  try {
    const modal = await openTask(page);
    const details = modal.getByRole("group", { name: "Task details", exact: true });
    await expect(details.getByRole("heading", { level: 4, name: "Renew passport", exact: true })).toBeVisible();
    await expect(details.getByText("To do", { exact: true })).toBeVisible();
    await expect(details.getByText("Priority: High", { exact: true })).toBeVisible();
    await expect(details.getByText("Due: 20 Dec 2026", { exact: true })).toBeVisible();
    await expect(details.getByText("Points: not set", { exact: true })).toBeVisible();
    for (const name of ["Description", "Checklist", "Dated notes", "Time tracking", "Links", "Move task"]) {
      await expect(details.getByText(name, { exact: true }).first()).toBeVisible();
    }
    await expect(details.getByRole("region", { name: "Description" })).toContainText("Book the appointment first");
    for (const name of ["Edit task", "Edit tags", "Delete", "Close"]) await expect(btn(details, name)).toBeVisible();
    await expect(modal).toHaveAttribute("aria-modal", "true");
    // The scrim covers the whole window and the dialog sits inside its column, not in a separate layer of the page.
    const box = await scrimOf(page).boundingBox();
    expect(box).toEqual({ x: 0, y: 0, width: 1280, height: 800 });
    await expect(board(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: "To do", exact: true }) }).locator("[data-task-scrim]")).toHaveCount(1);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
    await btn(details, "Close").click();
    await expect(scrimOf(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  } finally {
    await context.close();
  }
});

test("E2E-02: Close, Escape and a press outside close the task and focus returns to its card", async ({ browser, request }) => {
  dbReset();
  const token = await ownerToken();
  await seed(request, token);
  const { context, page } = await newOwnerContext(browser, token, "light");
  try {
    let modal = await openTask(page);
    await expect(modal).toBeFocused();
    await btn(modal, "Close").click();
    await expect(scrimOf(page)).toHaveCount(0);
    await expect(card(page, "Renew passport")).toBeFocused();

    modal = await openTask(page);
    await page.keyboard.press("Escape");
    await expect(scrimOf(page)).toHaveCount(0);
    await expect(card(page, "Renew passport")).toBeFocused();

    await openTask(page);
    await pressScrim(page);
    await expect(scrimOf(page)).toHaveCount(0);
    await expect(card(page, "Renew passport")).toBeFocused();

    // A press inside the dialog never closes it.
    modal = await openTask(page);
    await modal.getByRole("heading", { level: 4, name: "Renew passport", exact: true }).click();
    await expect(modal).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-03: Escape typed in a field keeps the text and the task open", async ({ browser, request }) => {
  dbReset();
  const token = await ownerToken();
  await seed(request, token);
  const { context, page } = await newOwnerContext(browser, token, "light");
  try {
    const modal = await openTask(page);
    const field = modal.getByLabel("New checklist item");
    await field.fill("Passport photos");
    await page.keyboard.press("Escape");
    await expect(modal).toBeVisible();
    await expect(field).toHaveValue("Passport photos");
  } finally {
    await context.close();
  }
});

test("E2E-04: a form is never thrown away by Escape or a press outside, and Cancel returns to the details", async ({ browser, request }) => {
  dbReset();
  const token = await ownerToken();
  await seed(request, token);
  const { context, page } = await newOwnerContext(browser, token, "light");
  try {
    const modal = await openTask(page);
    await btn(modal, "Edit task").click();
    const form = modal.getByRole("form", { name: "Change task" });
    await expect(form).toBeVisible();
    await expect(modal.getByRole("heading", { level: 4, name: "Change task", exact: true })).toBeVisible();
    await form.getByLabel("Title").fill("Renew passport now");
    await page.keyboard.press("Escape");
    await pressScrim(page);
    await expect(form).toBeVisible();
    await expect(form.getByLabel("Title")).toHaveValue("Renew passport now");
    await btn(form, "Cancel").click();
    await expect(modal.getByRole("group", { name: "Task details", exact: true })).toBeVisible();
    await expect(modal).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-05: Tab and Shift+Tab stay inside the open task", async ({ browser, request }) => {
  dbReset();
  const token = await ownerToken();
  await seed(request, token);
  const { context, page } = await newOwnerContext(browser, token, "light");
  try {
    const modal = await openTask(page);
    const inside = (): Promise<boolean> => modal.evaluate((el) => el.contains(document.activeElement));
    for (let step = 0; step < 45; step += 1) {
      await page.keyboard.press("Tab");
      expect(await inside(), `Tab ${step + 1}`).toBe(true);
    }
    for (let step = 0; step < 45; step += 1) {
      await page.keyboard.press("Shift+Tab");
      expect(await inside(), `Shift+Tab ${step + 1}`).toBe(true);
    }
  } finally {
    await context.close();
  }
});

test("E2E-06: at 375 px the task fills the screen, nothing scrolls sideways and the footer stays in reach, in both themes", async ({ browser, request }) => {
  dbReset();
  const token = await ownerToken();
  await seed(request, token);
  for (const scheme of ["light", "dark"] as const) {
    const { context, page } = await newOwnerContext(browser, token, scheme);
    try {
      await page.setViewportSize({ width: 375, height: 700 });
      const modal = await openTask(page);
      const box = await modal.boundingBox();
      expect(box?.width).toBe(375);
      expect(box?.height).toBe(700);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      const body = modal.getByRole("group", { name: "Task details", exact: true });
      for (const name of ["Edit task", "Edit tags", "Delete", "Close"]) {
        const target = btn(body, name);
        await expect(target).toBeVisible();
        const at = await target.boundingBox();
        expect(at!.x).toBeGreaterThanOrEqual(0);
        expect(at!.x + at!.width).toBeLessThanOrEqual(375);
        expect(at!.y + at!.height).toBeLessThanOrEqual(700);
        expect(at!.height).toBeGreaterThanOrEqual(44 - 1);
      }
      // Its own text is readable against its own background.
      const colours = await modal.evaluate((el) => {
        const style = getComputedStyle(el);
        return { text: style.color, back: style.backgroundColor };
      });
      expect(colours.text).not.toBe(colours.back);
    } finally {
      await context.close();
    }
  }
});

test("E2E-07: a task can still be dragged to another column and its card opens the modal", async ({ browser, request }) => {
  dbReset();
  const token = await ownerToken();
  await seed(request, token);
  const { context, page } = await newOwnerContext(browser, token, "light");
  try {
    const target = board(page).getByRole("list", { name: "Tasks in To do" });
    await expect(target.getByRole("button", { name: "File taxes", exact: true })).toBeVisible();
    const source = card(page, "File taxes");
    const column = board(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: "In progress", exact: true }) });
    const from = await source.boundingBox();
    const to = await column.boundingBox();
    await page.mouse.move(from!.x + 20, from!.y + 10);
    await page.mouse.down();
    await page.mouse.move(to!.x + 40, to!.y + 60, { steps: 12 });
    await page.mouse.up();
    await expect(board(page).getByRole("list", { name: "Tasks in In progress" }).getByRole("button", { name: "File taxes", exact: true })).toBeVisible();
    await expect(scrimOf(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});
