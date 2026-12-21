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
  await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: "Add tag", exact: true }).click();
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

// ---- Step 4: list entries and posts in a window ----

const EXP_ID = "11111111-1111-4111-8111-111111111111";

function seedStore(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}

async function openSection(page: Page, section: string, heading: string): Promise<void> {
  await page.goto(PANEL);
  const choose = page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: section, exact: true });
  const h = page.getByRole("heading", { name: heading, level: 2, exact: true });
  await expect(async () => {
    if (!(await h.isVisible())) await choose.click({ timeout: 5000 });
    await expect(h).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
}

function seedBackend(): void {
  seedStore({
    experience: [
      {
        id: EXP_ID,
        position: 0,
        data: {
          year: "2024",
          title: "Backend engineer",
          company: "Acme",
          duration: "Jan 2024 - Present",
          description: "Built the billing service.",
          details: [],
        },
      },
    ],
  });
}

async function openEditBackend(page: Page): Promise<void> {
  await openSection(page, "Experience", "Experience");
  const row = page.getByRole("row", { name: /Backend engineer/ });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Edit", exact: true }).click();
}

test("E2E-10: the owner opens a list entry's change form in a window", async ({ browser }) => {
  dbReset();
  seedBackend();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openEditBackend(page);
  const dialog = page.getByRole("dialog", { name: "Edit entry", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Backend engineer");
  await expect(dialog.getByLabel("Company", { exact: true })).toHaveValue("Acme");
  await expect(page.getByRole("row", { name: /Backend engineer/ })).toBeVisible();
  // Every form of the page sits in the window, except the panel's sign-out form.
  const outside = await page.locator("form").evaluateAll(
    (forms) => forms.filter((f) => !f.closest('[role="dialog"]') && !(f.textContent ?? "").includes("Sign out")).length,
  );
  expect(outside).toBe(0);
  await context.close();
});

test("E2E-11: the owner saves a list entry from its window", async ({ browser }) => {
  dbReset();
  seedBackend();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openEditBackend(page);
  const dialog = page.getByRole("dialog", { name: "Edit entry", exact: true });
  await expect(dialog.getByRole("button", { name: "Save entry", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await dialog.getByLabel("Title", { exact: true }).fill("Staff engineer");
  await dialog.getByRole("button", { name: "Save entry", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Staff engineer/ })).toBeVisible();
  await expect(async () => {
    const stored = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as { experience: { data: { title: string } }[] };
    expect(stored.experience.map((e) => e.data.title)).toEqual(["Staff engineer"]);
  }).toPass({ timeout: 10000 });
  await context.close();
});

test("E2E-22: the blog post window shows Save post and hides it while previewing", async ({ browser }) => {
  dbReset();
  seedStore({
    blog_posts: [
      {
        slug: "hello",
        status: "published",
        data: {
          title: "Hello",
          excerpt: "Hi",
          date: "2026-05-15",
          tags: ["intro"],
          featured: false,
          coverImage: "",
          coverAlt: "",
          body: "Hello body",
        },
      },
    ],
  });
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openSection(page, "Posts", "Blog posts");
  await page.getByRole("button", { name: "Add post", exact: true }).click();
  const addWindow = page.getByRole("dialog", { name: "Add post", exact: true });
  await expect(addWindow.getByRole("button", { name: "Save post", exact: true })).toBeVisible();
  await addWindow.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(addWindow).toHaveCount(0);

  await page.getByRole("row", { name: /Hello/ }).getByRole("button", { name: "Edit", exact: true }).click();
  const editWindow = page.getByRole("dialog", { name: "Edit post", exact: true });
  await expect(editWindow.getByRole("button", { name: "Save post", exact: true })).toBeVisible();
  await editWindow.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(editWindow.getByRole("button", { name: "Save post", exact: true })).toHaveCount(0);
  await expect(editWindow.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  await editWindow.getByRole("button", { name: /^Back/ }).click();
  await expect(editWindow.getByRole("button", { name: "Save post", exact: true })).toBeVisible();
  await expect(editWindow.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await context.close();
});

// ---- Step 5: notes in a window ----

async function openKnowledgeBase(page: Page): Promise<void> {
  await openSection(page, "Knowledge base", "Knowledge base");
}

test("E2E-12: a press outside the note window never closes it", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openKnowledgeBase(page);
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add note", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Title", { exact: true }).fill("Week 3 revision");
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Week 3 revision");
  await expect(page.getByText("Leave without saving?")).toHaveCount(0);
  await context.close();

  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const phone = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, hasTouch: true });
  const value = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  await phone.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  const p = await phone.newPage();
  await p.goto(PANEL);
  await p.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
  await p.getByRole("dialog", { name: "All sections" }).getByRole("button", { name: "Knowledge base", exact: true }).click();
  await p.getByRole("button", { name: "Add note", exact: true }).click();
  const d2 = p.getByRole("dialog", { name: "Add note", exact: true });
  await expect(d2).toBeVisible();
  await d2.getByLabel("Title", { exact: true }).fill("Week 3 revision");
  await p.touchscreen.tap(5, 5);
  await expect(d2).toBeVisible();
  await expect(d2.getByLabel("Title", { exact: true })).toHaveValue("Week 3 revision");
  await expect(p.getByText("Leave without saving?")).toHaveCount(0);
  await phone.close();
});

test("E2E-13: a saved note opens in an Edit note window with its values", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  const res = await page.request.post("/api/admin/study-notes/", {
    data: { note: { title: "Calculus", course: "Maths", text: "Limits and derivatives." } },
  });
  expect(res.ok()).toBe(true);
  await openKnowledgeBase(page);
  const open = page.getByRole("button", { name: /Calculus/ }).first();
  await expect(open).toBeVisible();
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Edit note", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Calculus");
  await expect(dialog.getByLabel("Course", { exact: true })).toHaveValue("Maths");
  await expect(dialog.getByRole("button", { name: "Save note", exact: true })).toBeVisible();
  await expect(page.getByText("Calculus").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Leave without saving?")).toHaveCount(0);
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add note", exact: true });
  await expect(add.getByRole("button", { name: "Save note", exact: true })).toBeVisible();
  await context.close();
});

// ---- Step 6: subscription and income windows ----

async function openSubscriptions(page: Page, width: number): Promise<void> {
  await page.goto(PANEL);
  if (width >= 1000) {
    await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Subscriptions", exact: true }).click();
  } else {
    await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("dialog", { name: "All sections" }).getByRole("button", { name: "Subscriptions", exact: true }).click();
  }
  await expect(page.locator('section[aria-label="Subscriptions section"]')).toBeVisible();
}

test("E2E-09: a double press on Save subscription sends one request", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openSubscriptions(page, 1440);
  let posts = 0;
  await page.route("**/api/admin/subscriptions/", async (route) => {
    if (route.request().method() === "POST") posts += 1;
    await route.continue();
  });
  await page.getByRole("button", { name: "Add subscription", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add subscription", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Name", { exact: true }).fill("Netflix");
  await dialog.getByLabel("Price", { exact: true }).fill("15.90");
  await dialog.getByLabel("Renewal day", { exact: true }).fill("5");
  await dialog.getByRole("button", { name: "Save subscription", exact: true }).dblclick({ delay: 0 });
  const list = page.getByRole("list", { name: "Subscriptions", exact: true });
  await expect(list.getByText("Netflix", { exact: true })).toHaveCount(1);
  expect(posts).toBe(1);
  await context.close();
});

test("E2E-16: the subscription window opens as a bottom sheet on a phone", async ({ browser }) => {
  dbReset();
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const phone = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, hasTouch: true });
  const value = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  await phone.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  const page = await phone.newPage();
  await openSubscriptions(page, 390);
  await page.getByRole("button", { name: "Add subscription", exact: true }).tap();
  const dialog = page.getByRole("dialog", { name: "Add subscription", exact: true });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(box!.width)).toBe(390);
  expect(Math.round(box!.y + box!.height)).toBe(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  for (const name of ["Save subscription", "Cancel"]) {
    const b = await dialog.getByRole("button", { name, exact: true }).boundingBox();
    expect(b, name).not.toBeNull();
    expect(b!.y + b!.height).toBeLessThanOrEqual(844);
  }
  await dialog.getByRole("button", { name: "Cancel", exact: true }).tap();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Leave without saving?")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await phone.close();
});

test("E2E-17: the owner sets the income in a window", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openSubscriptions(page, 1440);
  const box = page.getByRole("group", { name: "Monthly income", exact: true });
  const bar = page.getByRole("group", { name: "Subscriptions toolbar", exact: true });
  await expect(box).toBeVisible();
  await bar.getByRole("button", { name: "Set income", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Monthly income", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Income amount", { exact: true }).fill("3000");
  await dialog.getByLabel("Income currency", { exact: true }).selectOption("USD");
  await dialog.getByRole("button", { name: "Save income", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(box).toContainText("USD 3,000.00");
  await expect(bar.getByRole("button", { name: "Change income", exact: true })).toBeVisible();
  await expect(box.locator("form")).toHaveCount(0);
  await expect(page.getByLabel("Income amount", { exact: true })).toHaveCount(0);
  await context.close();
});

test("E2E-18: the owner changes a subscription in a window", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  const res = await page.request.post("/api/admin/subscriptions/", {
    data: { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 5, month: null },
  });
  expect(res.ok()).toBe(true);
  await openSubscriptions(page, 1440);
  const list = page.getByRole("list", { name: "Subscriptions", exact: true });
  await expect(list.getByText("Netflix", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit Netflix", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit subscription", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Netflix");
  await expect(dialog.getByLabel("Price", { exact: true })).toHaveValue("15.90");
  await dialog.getByLabel("Price", { exact: true }).fill("17.00");
  await dialog.getByRole("button", { name: "Save subscription", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(list).toContainText("17.00");
  await context.close();
});

// ---- Step 7: card, amount and repayment windows ----

const liveAlerts = (page: Page) => page.getByRole("alert").filter({ hasText: /\S/ });

test("E2E-19: a card window with no name stays open and sends nothing", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openSubscriptions(page, 1440);
  let posts = 0;
  await page.route("**/api/admin/subscriptions/cards/", async (route) => {
    if (route.request().method() === "POST") posts += 1;
    await route.continue();
  });
  const cards = page.getByRole("group", { name: "Spending cards", exact: true });
  await cards.getByRole("button", { name: "Add card", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add card", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Save card", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(liveAlerts(page)).toHaveCount(1);
  await expect(liveAlerts(page)).toHaveText("Give the card a name.");
  expect(posts).toBe(0);
  await context.close();
});

test("E2E-20: a failed repayment save keeps the window and its values", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openSubscriptions(page, 1440);
  const monthly = page.getByRole("group", { name: "Monthly spending", exact: true });
  const picker = page.getByRole("dialog", { name: "Choose a spending month", exact: true });
  await monthly.getByRole("button", { name: /^Spending month/ }).click();
  await expect(picker).toBeVisible();
  const target = picker.getByRole("button", { name: "Jun 2026", exact: true });
  const heading = picker.getByText(/^\d{4}$/).first();
  for (let i = 0; i < 20 && (await target.count()) === 0; i++) {
    const shown = Number((await heading.textContent()) ?? "0");
    await picker.getByRole("button", { name: shown > 2026 ? "Previous year" : "Next year", exact: true }).click();
  }
  await target.click();
  await expect(monthly.getByRole("button", { name: /^Spending month/ })).toContainText("Jun 2026");

  let posts = 0;
  await page.route("**/api/admin/subscriptions/spending-offsets/", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    posts += 1;
    if (posts === 1) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    return route.continue();
  });
  await page.getByRole("group", { name: "Repayments", exact: true }).getByRole("button", { name: "Add repayment", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add repayment", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Note", { exact: true }).fill("Lunch");
  await dialog.getByLabel("Amount", { exact: true }).fill("12.50");
  await dialog.getByLabel("Paid on", { exact: true }).selectOption({ label: "Cash" });
  await expect(dialog).toContainText("Jun 2026");
  const save = dialog.getByRole("button", { name: "Save repayment", exact: true });
  await save.click();
  await expect.poll(() => posts).toBe(1);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Note", { exact: true })).toHaveValue("Lunch");
  await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("12.50");
  await expect(dialog.getByLabel("Paid on", { exact: true })).toHaveValue("cash");
  await expect(dialog).toContainText("Jun 2026");
  await expect(liveAlerts(page)).toHaveCount(1);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(posts).toBe(2);
  await expect(page.getByRole("list", { name: "Repayments of the month", exact: true })).toContainText("Lunch");
  await context.close();
});

test("E2E-21: the owner records an amount in a window", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser, 1440, 900);
  await openSubscriptions(page, 1440);
  const monthly = page.getByRole("group", { name: "Monthly spending", exact: true });
  await monthly.getByRole("button", { name: "Record amount for Cash", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Amount for Cash", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Amount for Cash", { exact: true }).fill("40");
  await dialog.getByRole("button", { name: "Save amount", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(monthly.getByRole("listitem").filter({ hasText: "Cash" })).toContainText("40.00");
  await context.close();
});
