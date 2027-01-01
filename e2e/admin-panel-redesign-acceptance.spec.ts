import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for docs/requirements/admin-panel-redesign-intent.md. Every test goes through the running app
// (the built site served by `next start` and the stand-in database of playwright.config.ts); the repository checks
// read git only to compare with the commit that added the intent.
// Helpers are file-local copies of the ones in the slices' own specs.
//
// Intent lines (numbered in order):
//   §5.1 no public file changes, public pages render as before     §5.2 no new table, migration, route, setting or dependency,
//   §5.3 no test deleted, skipped or loosened                           no change to what a route accepts or answers
//   §5.4 every button and form reachable at 1440 and 375 px         §5.5 an outside press never closes a window
//   §5.6 no sideways scroll at 375 px but the toolbar               §5.7 status and error text 4.5 : 1 in both themes
//   §5.8 a status is never colour alone                             §5.9 tokens only, no raw colour, no dark:
//   §6.1 looks like the captures                                    §6.2 one page title, Publish the only ink button
//   §6.3 My tasks colours, icons, pills                             §6.4 card labels and Coming up soon share the colours
//   §6.5 forms in a window, bottom sheet on a phone                 §6.6 an outside press keeps the window and text
//   §6.7 toolbar, totals and subscriptions before charts            §6.8 yearly chart month choice, Show all months
//   §6.9 toolbar is one scrolling row at 390 px                     §6.10 one error style at 4.5 : 1
//   §6.11 the wording table                                         §6.12 Knowledge base segmented switch, quiet usage strip
//   §6.13 build and specs pass

test.describe.configure({ mode: "default" });
test.setTimeout(240000);

const STAND_IN_PREFIX = "stand-in:";
const DB_VALUE = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_VALUE.startsWith(STAND_IN_PREFIX) ? DB_VALUE.slice(STAND_IN_PREFIX.length) : "";
const SESSION_COOKIE = "authjs.session-token";
const PANEL = "/bright-warm-greenhouse/";
const CLOCK_9_DEC = "2026-12-09T02:00:00.000Z"; // 10:00 on 9 Dec in Singapore
const CLOCK_10_DEC = "2026-12-10T02:00:00.000Z";
const SUBS_API = "/api/admin/subscriptions/";
const TAGS_API = SUBS_API + "tags/";

const setting = (name: string): string => process.env[name] ?? "";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
const ownerToken = (): Promise<string> =>
  encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
const strangerToken = (): Promise<string> =>
  encode({
    token: { sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbReset(clock: string | null = null): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  if (clock !== null) writeDbFile({ taskFinishNow: clock, taskTimeNow: clock });
}
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    const content = readDbFile();
    delete content.taskFinishNow;
    delete content.taskTimeNow;
    writeDbFile(content);
  }
});

type Session = { context: BrowserContext; page: Page };
async function ownerSession(
  browser: Browser,
  width: number,
  height: number,
  options: { touch?: boolean; scheme?: "light" | "dark" } = {},
): Promise<Session> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height },
    hasTouch: options.touch === true,
    colorScheme: options.scheme ?? "light",
  });
  await context.addCookies([{ name: SESSION_COOKIE, value: await ownerToken(), url: base }]);
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("theme");
    } catch {
      /* none */
    }
  });
  return { context, page };
}

const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const h2 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 2, name, exact: true });
const sideNav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const dialogOf = (page: Page, name: string): Locator => page.getByRole("dialog", { name, exact: true });
const board = (page: Page): Locator => page.locator('section[aria-label="Tasks board"]');
const columnOf = (page: Page, name: string): Locator =>
  board(page)
    .getByRole("list", { name: "Columns" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });

// Opens a section through the side menu on a desk and through Menu on a phone.
async function openSection(page: Page, section: string): Promise<void> {
  await page.goto(PANEL);
  if (section === "Overview") {
    await expect(h2(page, "Overview")).toBeVisible();
    return;
  }
  const heading = h2(page, section === "Posts" ? "Blog posts" : section);
  await expect(async () => {
    if (!(await heading.isVisible())) {
      const side = btn(sideNav(page), section);
      if (await side.isVisible()) await side.click({ timeout: 5000 });
      else {
        await btn(page.getByRole("navigation", { name: "Main sections" }), "Menu").click({ timeout: 5000 });
        await btn(dialogOf(page, "All sections"), section).click({ timeout: 5000 });
      }
    }
    await expect(heading).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
}

// ---- colour and contrast helpers ----
const probeColor = (page: Page, token: string): Promise<string> =>
  page.evaluate((t) => {
    const div = document.createElement("div");
    div.style.color = `var(${t})`;
    document.body.appendChild(div);
    const c = getComputedStyle(div).color;
    div.remove();
    return c;
  }, token);
const styleOf = (l: Locator, prop: string): Promise<string> => l.first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const setTheme = (page: Page, theme: "light" | "dark"): Promise<void> =>
  page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);

// Contrast of an element's text against the opaque layers behind it.
function contrastOf(locator: Locator): Promise<number> {
  return locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): number[] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): number[] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]);
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg = [255, 255, 255, 1];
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
}

// ---- data helpers (through the owner-only routes) ----
async function columnIds(context: BrowserContext): Promise<Record<string, string>> {
  const reply = await context.request.get("/api/admin/tasks/columns/");
  expect(reply.status()).toBe(200);
  const columns = ((await reply.json()) as { columns: { id: string; name: string }[] }).columns;
  return Object.fromEntries(columns.map((c) => [c.name, c.id]));
}
async function postTask(context: BrowserContext, column: string, title: string, dueDate: string | null = null): Promise<void> {
  const ids = await columnIds(context);
  const reply = await context.request.post("/api/admin/tasks/", {
    data: { columnId: ids[column], title, description: "", priority: "medium", dueDate },
  });
  expect(reply.status(), title).toBe(200);
}
async function postJson(context: BrowserContext, url: string, data: unknown, method: "POST" | "PUT" | "PATCH" = "POST"): Promise<Record<string, any>> {
  const reply = await context.request.fetch(url, { method, data: JSON.stringify(data), headers: { "content-type": "application/json" }, maxRedirects: 0 });
  expect([reply.status(), url]).toEqual([200, url]);
  return (await reply.json()) as Record<string, any>;
}

const SECTIONS = ["Overview", "Tasks", "Subscriptions", "Experience", "Knowledge base"] as const;
const ALL_SECTIONS = ["Overview", "Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images", "Knowledge base", "Tasks", "Subscriptions"];

const noSideways = (page: Page): Promise<{ doc: number; view: number }> =>
  page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: window.innerWidth }));

// ============================================================================================
// §6.2 one page title, Publish the only ink-filled button
// ============================================================================================
test("E2E-ACC-01: every screen has one page title larger and heavier than body text, and Publish is the top bar's only ink-filled button (§6.2)", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerSession(browser, 1440, 900);
  try {
    for (const theme of ["light", "dark"] as const) {
      for (const section of SECTIONS) {
        await openSection(page, section);
        await setTheme(page, theme);
        const titles = h2(page, section);
        await expect(titles, `${section} ${theme}: one page title`).toHaveCount(1);
        const title = { size: parseFloat(await styleOf(titles, "font-size")), weight: Number(await styleOf(titles, "font-weight")) };
        const body = await page.evaluate(() => ({ size: parseFloat(getComputedStyle(document.body).fontSize), weight: Number(getComputedStyle(document.body).fontWeight) }));
        expect(title.size, `${section} size`).toBeGreaterThan(body.size);
        expect(title.weight, `${section} weight`).toBeGreaterThan(body.weight);
        const filled = await page.evaluate(() => {
          const probe = document.createElement("div");
          probe.style.background = "var(--foreground)";
          document.body.appendChild(probe);
          const ink = getComputedStyle(probe).backgroundColor;
          probe.remove();
          const buttons = Array.from(document.querySelector("header")?.querySelectorAll("button") ?? []);
          return buttons.filter((b) => getComputedStyle(b).backgroundColor === ink).map((b) => (b.textContent ?? "").trim());
        });
        expect(filled, `${section} ${theme}: top bar ink buttons`).toEqual(["Publish"]);
      }
    }
  } finally {
    await context.close();
  }
});

// ============================================================================================
// §6.3 My tasks
// ============================================================================================
async function seedMyTasks(context: BrowserContext): Promise<void> {
  await columnIds(context);
  for (let i = 1; i <= 2; i++) await postTask(context, "To do", "Late " + i, "2026-12-08");
  for (let i = 1; i <= 3; i++) await postTask(context, "To do", "Soon " + i, "2026-12-1" + i);
  for (let i = 1; i <= 4; i++) await postTask(context, "In progress", "Doing " + i, null);
}
const myCard = (page: Page): Locator => page.getByRole("group", { name: "My tasks", exact: true });
const myHeadings = (page: Page): Locator => myCard(page).getByRole("heading", { level: 4 });
const MY_GROUPS = [
  { text: "Overdue 2", token: "--status-danger", count: "2" },
  { text: "Due this week 3", token: "--status-warning", count: "3" },
  { text: "In progress 4", token: "--status-success", count: "4" },
] as const;

test("E2E-ACC-02: My tasks shows Overdue in red with an alert icon, Due this week in orange and In progress in green, each bold with a count pill (§6.3)", async ({ browser }) => {
  dbReset(CLOCK_9_DEC);
  const { context, page } = await ownerSession(browser, 1280, 800);
  try {
    await seedMyTasks(context);
    await page.goto(PANEL);
    await expect(myCard(page)).toBeVisible();
    await expect(myHeadings(page)).toHaveText(MY_GROUPS.map((g) => g.text));
    const icons: string[] = [];
    for (let i = 0; i < MY_GROUPS.length; i++) {
      const g = MY_GROUPS[i];
      const heading = myHeadings(page).nth(i);
      const label = heading.locator("[data-tone]").first();
      await expect(heading.locator("svg")).toHaveCount(1);
      icons.push(await heading.locator("svg").evaluate((el) => el.innerHTML));
      await expect(heading.locator("span").last()).toHaveText(g.count);
      expect(await styleOf(label, "color"), g.text + " colour").toBe(await probeColor(page, g.token));
      expect(Number(await styleOf(label, "font-weight")), g.text + " weight").toBeGreaterThanOrEqual(700);
    }
    expect(new Set(icons).size, "three different icons").toBe(3);
    // The colours really are red, orange and green: three different hues.
    const hues = await Promise.all(MY_GROUPS.map((g) => probeColor(page, g.token)));
    expect(new Set(hues).size).toBe(3);
    await expect(myCard(page).getByRole("list", { name: "Overdue task titles", exact: true }).getByRole("listitem")).toHaveCount(2);
    await expect(btn(myCard(page), "Open Tasks")).toBeVisible();
  } finally {
    await context.close();
  }
});

// ============================================================================================
// §6.4 task card labels and Coming up soon share the colours
// ============================================================================================
test("E2E-ACC-03: a task card's Overdue and Due today labels use My tasks' colours, icons and weight (§6.4)", async ({ browser }) => {
  dbReset(CLOCK_9_DEC);
  const { context, page } = await ownerSession(browser, 1280, 800);
  try {
    await columnIds(context);
    await postTask(context, "To do", "Renew passport", "2026-12-08");
    await postTask(context, "To do", "Pay rent", "2026-12-09");
    await postTask(context, "To do", "Water plants", "2026-12-20");
    await page.goto(PANEL);
    await expect(myCard(page)).toBeVisible();
    await expect(myHeadings(page)).toHaveCount(3);
    const overdueRef = myHeadings(page).nth(0).locator("[data-tone]").first();
    const weekRef = myHeadings(page).nth(1).locator("[data-tone]").first();
    const ref = {
      overdue: { color: await styleOf(overdueRef, "color"), weight: await styleOf(overdueRef, "font-weight"), icon: await myHeadings(page).nth(0).locator("svg").evaluate((e) => e.innerHTML) },
      today: { color: await styleOf(weekRef, "color"), weight: await styleOf(weekRef, "font-weight") },
    };
    await openSection(page, "Tasks");
    const card = (title: string): Locator =>
      columnOf(page, "To do").getByRole("list", { name: "Tasks in To do" }).getByRole("listitem").filter({ has: btn(page, title) });
    const overdue = card("Renew passport").locator("[data-tone]").filter({ hasText: "Overdue" });
    await expect(overdue).toHaveCount(1);
    expect(await styleOf(overdue, "color")).toBe(ref.overdue.color);
    expect(await styleOf(overdue, "font-weight")).toBe(ref.overdue.weight);
    expect(await overdue.locator("svg").first().evaluate((e) => e.innerHTML)).toBe(ref.overdue.icon);
    const today = card("Pay rent").locator("[data-tone]").filter({ hasText: "Due today" });
    await expect(today).toHaveCount(1);
    expect(await styleOf(today, "color")).toBe(ref.today.color);
    expect(await styleOf(today, "font-weight")).toBe(ref.today.weight);
    await expect(today.locator("svg").first()).toBeVisible();
    // A task not due soon carries no status label.
    await expect(card("Water plants").locator("[data-tone]")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-04: Subscriptions' Coming up soon uses the warning colour with its icon, only for a renewal within 7 days (§6.4)", async ({ browser }) => {
  dbReset(CLOCK_10_DEC);
  const { context, page } = await ownerSession(browser, 1280, 900);
  try {
    await postJson(context, SUBS_API, { name: "Soon Co", price: 10, currency: "SGD", period: "monthly", day: 14, month: null });
    await postJson(context, SUBS_API, { name: "Later Co", price: 12, currency: "SGD", period: "monthly", day: 25, month: null });
    await openSection(page, "Subscriptions");
    const entry = (name: string): Locator =>
      page.getByRole("list", { name: "Subscriptions", exact: true }).getByRole("listitem").filter({ has: page.getByRole("heading", { name, level: 3, exact: true }) });
    await expect(entry("Soon Co")).toHaveCount(1);
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      const label = entry("Soon Co").getByText("Coming up soon", { exact: true });
      await expect(label).toHaveCount(1);
      const holder = entry("Soon Co").locator("[data-tone='warning']").filter({ hasText: "Coming up soon" });
      await expect(holder).toHaveCount(1);
      await expect(holder.locator("svg").first()).toBeVisible();
      expect(await styleOf(holder, "color"), theme).toBe(await probeColor(page, "--status-warning"));
    }
    await expect(entry("Later Co").getByText("Coming up soon", { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

// ============================================================================================
// §6.5 forms open in a window
// ============================================================================================
const formsOutsideDialogs = (page: Page): Promise<number> =>
  page.locator("form").evaluateAll((forms) => forms.filter((f) => !f.closest('[role="dialog"]') && !(f.textContent ?? "").includes("Sign out")).length);

test("E2E-ACC-05: adding or changing opens a window with Save <thing> and Cancel, on every list, board and Subscriptions form (§6.5)", async ({ browser }) => {
  dbReset(CLOCK_10_DEC);
  const { context, page } = await ownerSession(browser, 1440, 900);
  try {
    await postJson(context, "/api/admin/experience/", {
      position: 0,
      content: { year: "2024", title: "Backend engineer", company: "Acme", duration: "Jan 2024 - Present", description: "Built it.", details: [] },
    });
    await postJson(context, SUBS_API + "cards/", { name: "Visa", currency: "SGD" });
    await postJson(context, SUBS_API + "income/", { amount: 3000, currency: "SGD" }, "PUT");
    const check =async (open: () => Promise<void>, title: string, save: string): Promise<void> => {
      await open();
      const dialog = dialogOf(page, title);
      await expect(dialog, title).toBeVisible();
      await expect(btn(dialog, save), `${title}: ${save}`).toBeVisible();
      await expect(btn(dialog, "Cancel"), `${title}: Cancel`).toBeVisible();
      await btn(dialog, "Cancel").click();
      await expect(dialog).toHaveCount(0);
      expect(await formsOutsideDialogs(page), `${title}: no form left open on the page`).toBe(0);
    };

    // Tasks: the add window saves and the card appears on the board.
    await openSection(page, "Tasks");
    expect(await formsOutsideDialogs(page), "board has no open form").toBe(0);
    await btn(columnOf(page, "To do"), "Add task").click();
    const taskWindow = dialogOf(page, "Add task");
    await taskWindow.getByLabel("Title", { exact: true }).fill("Pay rent");
    await btn(taskWindow, "Save task").click();
    await expect(taskWindow).toHaveCount(0);
    await expect(columnOf(page, "To do").getByRole("button", { name: "Pay rent", exact: true })).toBeVisible();
    await check(() => btn(board(page), "Add column").first().click(), "Add column", "Save column");
    await check(() => btn(board(page), "Manage tags").click().then(() => btn(page, "Add tag").first().click()), "Add tag", "Save tag");

    await openSection(page, "Experience");
    await check(() => btn(page, "Add entry").click(), "Add entry", "Save entry");
    const row = page.getByRole("row", { name: /Backend engineer/ });
    await check(() => btn(row, "Edit").click(), "Edit entry", "Save entry");

    await openSection(page, "Knowledge base");
    await check(() => btn(page, "Add note").click(), "Add note", "Save note");

    await openSection(page, "Subscriptions");
    const toolbar = page.getByRole("group", { name: "Subscriptions toolbar", exact: true });
    await check(() => btn(toolbar, "Add subscription").click(), "Add subscription", "Save subscription");
    await check(() => btn(toolbar, "Change income").click(), "Monthly income", "Save income");
    await check(() => btn(toolbar, "Add tag").click(), "Add tag", "Save tag");
    await check(() => btn(page, "Add card").click(), "Add card", "Save card");
    await check(() => btn(page, "Record amount for Cash").click(), "Amount for Cash", "Save amount");
    await check(() => btn(page, "Add repayment").click(), "Add repayment", "Save repayment");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-06: on a 390 px phone the add windows open as bottom sheets with Save and Cancel in reach (§6.5)", async ({ browser }) => {
  dbReset(CLOCK_10_DEC);
  const { context, page } = await ownerSession(browser, 390, 844, { touch: true });
  try {
    const sheet = async (title: string, save: string): Promise<void> => {
      const dialog = dialogOf(page, title);
      await expect(dialog, title).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(Math.round(box.width), `${title} width`).toBe(390);
      expect(Math.round(box.y + box.height), `${title} sits on the bottom edge`).toBe(844);
      expect(box.y, `${title} leaves the page visible above`).toBeGreaterThan(0);
      for (const name of [save, "Cancel"]) {
        const b = (await btn(dialog, name).boundingBox())!;
        expect(b.y, `${title} ${name}`).toBeGreaterThanOrEqual(0);
        expect(b.y + b.height, `${title} ${name}`).toBeLessThanOrEqual(844);
        expect(b.x + b.width, `${title} ${name}`).toBeLessThanOrEqual(390);
      }
      expect((await noSideways(page)).doc, `${title} no sideways scroll`).toBeLessThanOrEqual(390);
      await btn(dialog, "Cancel").tap();
      await expect(dialog).toHaveCount(0);
    };
    await openSection(page, "Tasks");
    await btn(columnOf(page, "To do"), "Add task").tap();
    await sheet("Add task", "Save task");
    await openSection(page, "Subscriptions");
    await btn(page, "Add subscription").tap();
    await sheet("Add subscription", "Save subscription");
    await openSection(page, "Experience");
    await btn(page, "Add entry").tap();
    await sheet("Add entry", "Save entry");
  } finally {
    await context.close();
  }
});

// ============================================================================================
// §6.6 and §5.5 an outside press never closes a window
// ============================================================================================
test("E2E-ACC-07: pressing or tapping outside an open window with typed text leaves the window and the text in place (§6.6)", async ({ browser }) => {
  dbReset();
  const desk = await ownerSession(browser, 1440, 900);
  try {
    await openSection(desk.page, "Tasks");
    await btn(columnOf(desk.page, "To do"), "Add task").click();
    const dialog = dialogOf(desk.page, "Add task");
    await dialog.getByLabel("Title", { exact: true }).fill("Pay rent");
    await desk.page.mouse.click(5, 5);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Pay rent");
    await expect(desk.page.getByText("Leave without saving?")).toHaveCount(0);
  } finally {
    await desk.context.close();
  }
  const phone = await ownerSession(browser, 390, 844, { touch: true });
  try {
    await openSection(phone.page, "Subscriptions");
    await btn(phone.page, "Add subscription").tap();
    const dialog = dialogOf(phone.page, "Add subscription");
    await dialog.getByLabel("Name", { exact: true }).fill("Netflix");
    await phone.page.touchscreen.tap(5, 5);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Netflix");
    await expect(phone.page.getByText("Leave without saving?")).toHaveCount(0);
  } finally {
    await phone.context.close();
  }
});

test("E2E-ACC-08: an outside press on the scrim, the menu or the page behind never discards typed text, while Cancel and Escape still ask first (§5.5)", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerSession(browser, 1440, 900);
  try {
    await openSection(page, "Knowledge base");
    await btn(page, "Add note").click();
    const dialog = dialogOf(page, "Add note");
    const title = dialog.getByLabel("Title", { exact: true });
    await title.fill("Week 3 revision");
    // Corners, an edge, and the place where the side menu sits behind the scrim.
    for (const [x, y] of [[5, 5], [1435, 5], [1435, 895], [5, 895], [20, 450], [720, 3]]) {
      await page.mouse.click(x, y);
      await expect(dialog, `press at ${x},${y}`).toBeVisible();
      await expect(title, `press at ${x},${y}`).toHaveValue("Week 3 revision");
    }
    await page.mouse.dblclick(5, 5);
    await expect(dialog).toBeVisible();
    await title.focus();
    // The ways that are meant to close it ask first, and Stay keeps the text.
    await page.keyboard.press("Escape");
    await expect(page.getByText("Leave without saving?")).toBeVisible();
    await btn(page, "Stay").click();
    await expect(dialog).toBeVisible();
    await expect(title).toHaveValue("Week 3 revision");
    await btn(dialog, "Cancel").click();
    await expect(page.getByText("Leave without saving?")).toBeVisible();
    await btn(page, "Leave without saving").click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await context.close();
  }
});

// ============================================================================================
// §6.7 Subscriptions order, §6.8 yearly chart, §6.9 toolbar
// ============================================================================================
async function seedSubs(context: BrowserContext, withMoney: boolean): Promise<void> {
  await postJson(context, SUBS_API + "income/", { amount: 3000, currency: "SGD" }, "PUT");
  const a = await postJson(context, SUBS_API, { name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 25, month: null });
  await postJson(context, SUBS_API, { name: "Spotify", price: 10, currency: "USD", period: "monthly", day: 26, month: null });
  const work = await postJson(context, TAGS_API, { name: "Work" });
  await postJson(context, TAGS_API, { name: "Home" });
  await postJson(context, TAGS_API + "?subscriptionId=" + a.subscription.id, { tagId: work.tag.id }, "PATCH");
  if (!withMoney) return;
  const card = await postJson(context, SUBS_API + "cards/", { name: "Visa", currency: "SGD" });
  await postJson(context, SUBS_API + "spending/", { source: "cash", month: "2026-12", amount: 35 }, "PUT");
  await postJson(context, SUBS_API + "spending-offsets/", { note: "Ann, dinner", amount: 8, source: card.card.id, month: "2026-12" });
}

test("E2E-ACC-09: the Subscriptions page shows its toolbar, totals and subscriptions before any chart, with no form open, and the first subscription is on the first phone screen (§6.7)", async ({ browser }) => {
  dbReset(CLOCK_10_DEC);
  const desk = await ownerSession(browser, 1280, 900);
  try {
    await seedSubs(desk.context, true);
    await openSection(desk.page, "Subscriptions");
    const page = desk.page;
    const ordered: Locator[] = [
      page.getByRole("group", { name: "Subscriptions toolbar", exact: true }),
      page.getByRole("list", { name: "Monthly totals", exact: true }),
      page.getByRole("list", { name: "Subscriptions", exact: true }),
      page.getByRole("group", { name: "Spend by tag", exact: true }),
      page.getByRole("group", { name: "Monthly budget", exact: true }),
      page.getByRole("group", { name: "Yearly spending", exact: true }),
    ];
    const tops: number[] = [];
    for (const l of ordered) {
      await expect(l).toBeVisible();
      tops.push((await l.boundingBox())!.y);
    }
    for (let i = 1; i < tops.length; i++) expect(tops[i], `block ${i} below block ${i - 1}`).toBeGreaterThan(tops[i - 1]);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await formsOutsideDialogs(page)).toBe(0);
  } finally {
    await desk.context.close();
  }
  dbReset(CLOCK_10_DEC);
  const phone = await ownerSession(browser, 390, 844, { touch: true });
  try {
    await seedSubs(phone.context, false);
    await openSection(phone.page, "Subscriptions");
    const first = phone.page.getByRole("list", { name: "Subscriptions", exact: true }).getByRole("listitem").first().getByRole("heading", { level: 3 });
    await expect(first).toBeVisible();
    const box = (await first.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(await phone.page.evaluate(() => window.scrollY)).toBe(0);
  } finally {
    await phone.context.close();
  }
});

test("E2E-ACC-10: choosing a month on the yearly chart by click, arrow key or bar shows its breakdown, total, income and left over, and Show all months lists every month (§6.8)", async ({ browser }) => {
  dbReset(CLOCK_10_DEC);
  const { context, page } = await ownerSession(browser, 1280, 900);
  try {
    await postJson(context, SUBS_API + "income/", { amount: 3000, currency: "SGD" }, "PUT");
    await postJson(context, SUBS_API, { name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 5, month: null });
    for (const [m, amount] of [["2026-03", 20], ["2026-06", 20], ["2026-12", 35]] as const) {
      await postJson(context, SUBS_API + "spending/", { source: "cash", month: m, amount }, "PUT");
    }
    await openSection(page, "Subscriptions");
    const year = page.getByRole("group", { name: "Yearly spending", exact: true });
    const months = year.getByRole("group", { name: "Months of the year", exact: true });
    const month = (name: string): Locator => btn(months, name);
    const text = (t: string): Locator => year.getByText(t, { exact: true });
    await expect(year).toBeVisible();
    // Opens on the current month (the clock says December).
    await expect(month("December")).toHaveAttribute("aria-pressed", "true");
    await expect(text("Total: SGD 50.00")).toBeVisible();
    await expect(text("Income: SGD 3,000.00")).toBeVisible();
    await expect(text("Left over: SGD 2,950.00")).toBeVisible();
    // Click.
    await month("March").click();
    await expect(month("March")).toHaveAttribute("aria-pressed", "true");
    await expect(text("Total: SGD 35.00")).toBeVisible();
    await expect(text("Left over: SGD 2,965.00")).toBeVisible();
    // Arrow keys move on and stop at the ends.
    await page.keyboard.press("ArrowRight");
    await expect(month("April")).toHaveAttribute("aria-pressed", "true");
    await expect(month("April")).toBeFocused();
    await expect(text("Nothing recorded")).toBeVisible();
    await expect(year.getByText(/^Total:/)).toHaveCount(0);
    await month("January").click();
    await page.keyboard.press("ArrowLeft");
    await expect(month("January")).toHaveAttribute("aria-pressed", "true");
    // A bar.
    await year.getByRole("img", { name: "Bar chart of the year's spending", exact: true }).locator(".recharts-bar-rectangle").nth(5).click();
    await expect(month("June")).toHaveAttribute("aria-pressed", "true");
    await expect(text("Total: SGD 35.00")).toBeVisible();
    // Show all months.
    const toggle = btn(year, "Show all months");
    const list = year.getByRole("list", { name: "Yearly spending amounts", exact: true });
    await expect(list).toHaveCount(0);
    await toggle.click();
    await expect(list.getByRole("listitem")).toHaveCount(12);
    await expect(list.getByRole("listitem").last()).toHaveText("December: Subscriptions SGD 15.00, Cash SGD 35.00");
  } finally {
    await context.close();
  }
});

for (const width of [390, 375]) {
  test(`E2E-ACC-11: at ${width} px the Subscriptions toolbar is one row that scrolls sideways and the page stays ${width} px wide (§6.9)`, async ({ browser }) => {
    dbReset(CLOCK_10_DEC);
    const { context, page } = await ownerSession(browser, width, 844, { touch: true });
    try {
      for (let i = 1; i <= 5; i++) await postJson(context, TAGS_API, { name: "Alphabetagammadelta" + i });
      await postJson(context, SUBS_API, { name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 25, month: null });
      await openSection(page, "Subscriptions");
      const bar = page.getByRole("group", { name: "Subscriptions toolbar", exact: true });
      await expect(bar).toBeVisible();
      const m = await bar.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, ox: getComputedStyle(el).overflowX }));
      expect(m.sw, "the row is wider than the screen").toBeGreaterThan(m.cw);
      expect(m.ox).toBe("auto");
      const boxes = await bar.getByRole("button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, h: r.height })));
      expect(boxes.length).toBeGreaterThanOrEqual(8);
      for (const b of boxes) expect(Math.abs(b.top - boxes[0].top), "one row").toBeLessThanOrEqual(2);
      // The last control is reachable by keyboard and then sits inside the screen.
      const last = btn(bar, "Alphabetagammadelta5");
      await btn(bar, "Add subscription").focus();
      for (let i = 0; i < 30; i++) {
        if (await last.evaluate((el) => el === document.activeElement)) break;
        await page.keyboard.press("Tab");
      }
      await expect(last).toBeFocused();
      expect(await last.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width);
      const w = await noSideways(page);
      expect(w.doc).toBeLessThanOrEqual(width);
    } finally {
      await context.close();
    }
  });
}

// ============================================================================================
// §6.10 one error style
// ============================================================================================
test("E2E-ACC-12: a failed save keeps the window and its text, shows one error in one style, and reaches 4.5 : 1 in both themes (§6.10)", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerSession(browser, 1280, 900);
  try {
    await page.route(/\/api\/admin\/tasks\/(\?.*)?$/, (route) =>
      route.request().method() === "POST" ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) }) : route.fallback(),
    );
    await page.route(/\/api\/admin\/subscriptions\/(\?.*)?$/, (route) =>
      route.request().method() === "POST" ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) }) : route.fallback(),
    );
    await openSection(page, "Tasks");
    await btn(columnOf(page, "To do"), "Add task").click();
    const taskWindow = dialogOf(page, "Add task");
    await taskWindow.getByLabel("Title", { exact: true }).fill("Write post");
    await btn(taskWindow, "Save task").click();
    const taskError = taskWindow.getByRole("alert").filter({ hasText: "The task could not be saved. Try again." });
    await expect(taskError).toBeVisible();
    await expect(taskWindow.getByLabel("Title", { exact: true })).toHaveValue("Write post");
    await expect(btn(taskWindow, "Save task")).toBeEnabled();

    const look = async (e: Locator): Promise<string> =>
      JSON.stringify([await styleOf(e, "color"), await styleOf(e, "font-weight"), await styleOf(e, "border-left-width"), await styleOf(e, "border-left-color"), await styleOf(e, "background-color")]);
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      expect(await contrastOf(taskError), `task error ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
    await setTheme(page, "light");
    const taskLook = await look(taskError);

    await btn(taskWindow, "Cancel").click();
    await btn(page, "Leave without saving").click();
    await expect(taskWindow).toHaveCount(0);
    await openSection(page, "Subscriptions");
    await btn(page, "Add subscription").click();
    const subWindow = dialogOf(page, "Add subscription");
    await subWindow.getByLabel("Name", { exact: true }).fill("Netflix");
    await subWindow.getByLabel("Price", { exact: true }).fill("15.90");
    await subWindow.getByLabel("Renewal day", { exact: true }).fill("5");
    await btn(subWindow, "Save subscription").click();
    const subError = subWindow.getByRole("alert");
    await expect(subError).toBeVisible();
    await expect(subWindow.getByLabel("Name", { exact: true })).toHaveValue("Netflix");
    await expect(btn(subWindow, "Save subscription")).toBeEnabled();
    expect(await look(subError), "the same error style in two screens").toBe(taskLook);
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      expect(await contrastOf(subError), `subscription error ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    await context.close();
  }
});

// ============================================================================================
// §6.11 the wording table
// ============================================================================================
test("E2E-ACC-13: Delete, Remove, Add <thing>, Save <thing> and the full stop read as the wording table says (§6.11)", async ({ browser }) => {
  dbReset(CLOCK_9_DEC);
  const { context, page } = await ownerSession(browser, 1280, 900);
  try {
    await postJson(context, "/api/admin/tasks/columns/", { name: "Waiting" });
    await postTask(context, "To do", "Renew passport");
    const noNew = async (label: string): Promise<void> => {
      await expect(page.getByRole("button", { name: /^New\b/ }), `${label}: no "New" button`).toHaveCount(0);
    };
    // The Overview and the Assistant.
    await openSection(page, "Overview");
    await expect(page.getByText("Describe what to add, change or delete in the panel. Nothing is saved until you approve it.", { exact: true })).toBeVisible();
    await noNew("Overview");
    // Tasks: a column is gone for good, so Delete; a note and a tag say Add.
    await openSection(page, "Tasks");
    const waiting = columnOf(page, "Waiting");
    for (const name of ["Rename", "Delete", "Mark as done column"]) await expect(btn(waiting, name)).toBeVisible();
    await expect(btn(waiting, "Remove")).toHaveCount(0);
    await expect(page.getByText("No tasks here.", { exact: true }).first()).toBeVisible();
    await btn(board(page), "Manage tags").click();
    await expect(btn(board(page).getByRole("group", { name: "Manage tags", exact: true }), "Add tag")).toBeVisible();
    await noNew("Tasks");
    await btn(columnOf(page, "To do"), "Renew passport").click();
    const details = columnOf(page, "To do").getByRole("group", { name: "Task details" });
    await expect(btn(details.getByRole("group", { name: "Dated notes", exact: true }), "Add note")).toBeVisible();
    await expect(details.getByText("No notes yet.", { exact: true })).toBeVisible();
    await btn(details, "Close").click();
    await btn(waiting, "Delete").click();
    const confirm = waiting.getByRole("group", { name: "Confirm delete", exact: true });
    await expect(confirm).toContainText('Delete the column "Waiting"?');
    await btn(confirm, "Confirm delete").click();
    await expect(board(page).getByText("Column deleted.", { exact: true })).toBeVisible();
    // Subscriptions.
    await openSection(page, "Subscriptions");
    await expect(page.getByText("No subscriptions yet.", { exact: true }).first()).toBeVisible();
    for (const name of ["Add subscription", "Add tag", "Add card", "Add repayment"]) await expect(btn(page, name).first()).toBeVisible();
    await noNew("Subscriptions");
    // Images and Profile.
    await openSection(page, "Images");
    await expect(page.getByText("No images uploaded yet.", { exact: true })).toBeVisible();
    await openSection(page, "Profile");
    await expect(btn(page, "Save profile")).toBeVisible();
    await noNew("Profile");
    // Lists.
    await openSection(page, "Experience");
    await expect(btn(page, "Add entry")).toBeVisible();
    await noNew("Experience");
    await openSection(page, "Posts");
    await expect(btn(page, "Add post")).toBeVisible();
    await noNew("Posts");
    await openSection(page, "Knowledge base");
    await expect(btn(page, "Add note")).toBeVisible();
    await noNew("Knowledge base");
  } finally {
    await context.close();
  }
});

// ============================================================================================
// §6.12 Knowledge base
// ============================================================================================
test("E2E-ACC-14: the Knowledge base area switch is a segmented control with readable contrast and the usage counts sit in a quiet strip above it (§6.12)", async ({ browser }) => {
  dbReset();
  for (const [width, height] of [[1280, 900], [375, 800]]) {
    const { context, page } = await ownerSession(browser, width, height);
    try {
      await page.route("**/api/admin/study-notes/usage/", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ questions: { today: 2, month: 5 }, study: { today: 1, month: 3 } }) }),
      );
      await openSection(page, "Knowledge base");
      const group = page.getByRole("group", { name: "Knowledge base areas", exact: true });
      await expect(group).toBeVisible();
      await expect(group.getByRole("button")).toHaveText(["Notes", "Ask", "Study"]);
      for (const theme of ["light", "dark"] as const) {
        await setTheme(page, theme);
        for (const name of ["Ask", "Notes"]) {
          const chosen = btn(group, name);
          await chosen.click();
          await expect(chosen).toHaveAttribute("aria-pressed", "true");
          expect(await contrastOf(chosen), `${width} ${theme} ${name} contrast`).toBeGreaterThanOrEqual(4.5);
          expect(await styleOf(chosen, "box-shadow"), `${theme} ${name} is lifted`).not.toBe("none");
          for (const other of ["Notes", "Ask", "Study"].filter((n) => n !== name)) {
            await expect(btn(group, other)).toHaveAttribute("aria-pressed", "false");
            expect(await styleOf(btn(group, other), "background-color")).not.toBe(await styleOf(chosen, "background-color"));
            expect(await contrastOf(btn(group, other)), `${width} ${theme} ${other} contrast`).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
      const usage = page.getByRole("region", { name: "Usage", exact: true });
      await expect(usage.getByText("Questions today (UTC): 2", { exact: true })).toBeVisible();
      const u = (await usage.boundingBox())!;
      const g = (await group.boundingBox())!;
      expect(u.y + u.height, "usage above the switch").toBeLessThanOrEqual(g.y + 0.5);
      expect(await styleOf(usage, "background-color"), "no box").toBe("rgba(0, 0, 0, 0)");
      expect(parseFloat(await styleOf(usage, "font-size"))).toBeGreaterThanOrEqual(14);
      const w = await noSideways(page);
      expect(w.doc).toBeLessThanOrEqual(w.view);
    } finally {
      await context.close();
    }
  }
});

// ============================================================================================
// §5.1 §5.2 §5.3 §5.9 repository and wire checks
// ============================================================================================
const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
// The commit that added the intent is the last one before the goal's own work.
const BASE = (): string => git("log", "--diff-filter=A", "--format=%H", "--", "docs/requirements/admin-panel-redesign-intent.md").trim().split("\n").pop() ?? "";

test("E2E-ACC-15: public pages render as before and no public file differs from before the goal (§5.1)", async ({ browser }) => {
  const base = BASE();
  expect(base).toMatch(/^[0-9a-f]{40}$/);
  const changed = git("diff", "--name-only", base, "HEAD", "--", "src/app/page.tsx", "src/app/layout.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts", "src/app/components/blog", "src/app/not-found.tsx", "public", "next.config.ts", "vercel.json")
    .trim()
    .split("\n")
    .filter((l) => l !== "");
  expect(changed, "public files changed by the goal").toEqual([]);
  const everything = git("diff", "--name-only", base, "HEAD", "--", "src").trim().split("\n").filter((l) => l !== "");
  const outside = everything.filter((f) => !/^src\/(app\/components\/admin\/|lib\/admin\/|app\/globals\.css$)/.test(f));
  expect(outside, "files under src/ outside the admin panel and its tokens").toEqual([]);
  dbReset();
  const context = await browser.newContext({ baseURL: baseUrlOf() });
  try {
    const page = await context.newPage();
    for (const url of ["/", "/blog/"]) {
      const reply = await page.goto(url);
      expect(reply?.status(), url).toBe(200);
      expect(await page.locator("[data-admin-shell], [data-admin-root]").count(), `${url} carries no panel marker`).toBe(0);
      const tokens = await page.evaluate(() => ["--status-danger", "--status-warning", "--status-success"].map((t) => getComputedStyle(document.documentElement).getPropertyValue(t).trim()));
      expect(tokens, `${url} defines no panel status token`).toEqual(["", "", ""]);
    }
    for (const url of ["/rss.xml", "/sitemap.xml", "/robots.txt"]) {
      const reply = await context.request.get(url);
      expect(reply.status(), url).toBe(200);
      expect(await reply.text(), url).not.toContain("bright-warm-greenhouse");
    }
  } finally {
    await context.close();
  }
});

test("E2E-ACC-16: no table, migration, route, setting or dependency was added, and the admin routes still refuse the wrong person and the wrong body (§5.2)", async ({ browser }) => {
  const base = BASE();
  const untouched = git("diff", "--name-only", base, "HEAD", "--", "src/app/api", "src/lib/server", "supabase", "package.json", "package-lock.json", "docs/approved-dependencies.json", ".github", "src/lib/admin/access.ts", "src/lib/auth.ts")
    .trim()
    .split("\n")
    .filter((l) => l !== "");
  expect(untouched, "files that must not change").toEqual([]);
  const added = git("diff", "--name-only", "--diff-filter=A", base, "HEAD", "--", "src").trim().split("\n").filter((l) => l !== "");
  expect(added.filter((f) => /\/route\.ts$|\.sql$/.test(f)), "no new route or SQL").toEqual([]);

  dbReset();
  const context = await browser.newContext({ baseURL: baseUrlOf() });
  try {
    const request = context.request;
    const call = async (cookie: string | null, method: string, url: string, data?: unknown): Promise<number> => {
      const headers: Record<string, string> = {};
      if (cookie !== null) headers.cookie = SESSION_COOKIE + "=" + cookie;
      if (data !== undefined) headers["content-type"] = "application/json";
      return (await request.fetch(url, { method, headers, data: data === undefined ? undefined : JSON.stringify(data), maxRedirects: 0 })).status();
    };
    const owner = await ownerToken();
    const stranger = await strangerToken();
    for (const url of ["/api/admin/tasks/", "/api/admin/subscriptions/", "/api/admin/experience/", "/api/admin/study-notes/", "/api/admin/publish/status/"]) {
      expect([401, 403], `${url} signed out`).toContain(await call(null, "GET", url));
      expect([401, 403], `${url} stranger`).toContain(await call(stranger, "GET", url));
      expect(await call(owner, "GET", url), `${url} owner`).toBe(200);
    }
    expect([401, 403]).toContain(await call(stranger, "POST", "/api/admin/publish/"));
    // The same bodies are still refused as they were.
    expect(await call(owner, "POST", "/api/admin/tasks/", {})).toBe(400);
    expect(await call(owner, "POST", "/api/admin/subscriptions/", { name: "", price: -1, currency: "XXX", period: "monthly", day: 0, month: null })).toBe(400);
    expect(await call(owner, "DELETE", "/api/admin/subscriptions/cards/?id=cash")).toBe(400);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-17: no existing test was deleted or skipped (§5.3)", async () => {
  const base = BASE();
  const count = (text: string): number => (text.match(/(^|[^\w.])test(\.each)?\(/g) ?? []).length;
  const before = git("ls-tree", "-r", "--name-only", base, "e2e").trim().split("\n").filter((f) => f.endsWith(".spec.ts"));
  expect(before.length).toBeGreaterThan(50);
  const lost: string[] = [];
  for (const file of before) {
    if (!fs.existsSync(file)) {
      lost.push(`${file}: deleted`);
      continue;
    }
    const was = count(git("show", `${base}:${file}`));
    const now = count(fs.readFileSync(file, "utf8"));
    if (now < was) lost.push(`${file}: ${was} tests before, ${now} now`);
  }
  expect(lost, "specs that lost tests").toEqual([]);
  const skipped: string[] = [];
  for (const file of fs.readdirSync("e2e").filter((f) => f.endsWith(".spec.ts"))) {
    if (file === "admin-panel-redesign-design.spec.ts" || file === "admin-panel-redesign-acceptance.spec.ts") continue;
    if (/\.(skip|fixme|only)\(|test\.fail\(/.test(fs.readFileSync("e2e/" + file, "utf8"))) skipped.push(file);
  }
  expect(skipped, "specs that skip, fixme or only a test").toEqual([]);
});

test("E2E-ACC-18: styling added by the goal uses tokens, with no raw colour value and no dark: variant (§5.9)", async () => {
  const base = BASE();
  const diff = git("diff", "-U0", "--no-color", base, "HEAD", "--", "src/app", "src/lib/admin");
  let file = "";
  const offenders: string[] = [];
  const raw = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(|\blab\(/;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ b/")) {
      file = line.slice(6);
      continue;
    }
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    const text = line.slice(1);
    if (/^\s*(\/\/|\/\*|\*)/.test(text)) continue;
    if (/\bdark:/.test(text) && /\.(tsx|ts|css)$/.test(file)) offenders.push(`${file}: dark: variant: ${text.trim()}`);
    if (!/\.(css|tsx)$/.test(file)) continue;
    if (file === "src/app/globals.css" && /^\s*--[\w-]+\s*:/.test(text)) continue; // a token's own definition
    const quotedOrCss = file.endsWith(".css") ? raw.test(text) : /["'`]#[0-9a-fA-F]{3,8}["'`]|\brgba?\(|\bhsla?\(/.test(text);
    if (quotedOrCss) offenders.push(`${file}: raw colour: ${text.trim()}`);
  }
  expect(offenders).toEqual([]);
  // The three status tokens exist, in the admin blocks only.
  const css = fs.readFileSync("src/app/globals.css", "utf8");
  for (const token of ["--status-danger", "--status-warning", "--status-success"]) {
    const declarations = css.split("\n").filter((l) => new RegExp("^\\s*" + token + "\\s*:").test(l)).length;
    expect(declarations, token + " declared once per theme").toBeGreaterThanOrEqual(2);
  }
});

// ============================================================================================
// §5.4 reachability, §5.6 no sideways scroll
// ============================================================================================
test("E2E-ACC-19: every create button is reachable and works at 1440 px by keyboard and at 375 px by touch (§5.4)", async ({ browser }) => {
  dbReset(CLOCK_10_DEC);
  const desk = await ownerSession(browser, 1440, 900);
  try {
    const page = desk.page;
    await postJson(desk.context, SUBS_API + "cards/", { name: "Visa", currency: "SGD" });
    await postJson(desk.context, SUBS_API + "income/", { amount: 3000, currency: "SGD" }, "PUT");
    const byKeyboard = async (trigger: Locator, title: string): Promise<void> => {
      await trigger.focus();
      await expect(trigger).toBeFocused();
      await page.keyboard.press("Enter");
      const dialog = dialogOf(page, title);
      await expect(dialog, title).toBeVisible();
      expect(await dialog.evaluate((el) => el.contains(document.activeElement)), `${title}: focus moves into the window`).toBe(true);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    };
    await openSection(page, "Tasks");
    await byKeyboard(btn(columnOf(page, "To do"), "Add task"), "Add task");
    await byKeyboard(btn(board(page), "Add column").first(), "Add column");
    await openSection(page, "Experience");
    await byKeyboard(btn(page, "Add entry"), "Add entry");
    await openSection(page, "Knowledge base");
    await byKeyboard(btn(page, "Add note"), "Add note");
    await openSection(page, "Subscriptions");
    for (const [name, title] of [["Add subscription", "Add subscription"], ["Change income", "Monthly income"], ["Add tag", "Add tag"], ["Add card", "Add card"], ["Add repayment", "Add repayment"], ["Record amount for Cash", "Amount for Cash"]]) {
      await byKeyboard(btn(page, name).first(), title);
    }
  } finally {
    await desk.context.close();
  }
  const phone = await ownerSession(browser, 375, 800, { touch: true });
  try {
    const page = phone.page;
    const byTouch = async (trigger: Locator, title: string): Promise<void> => {
      await trigger.scrollIntoViewIfNeeded();
      await trigger.tap();
      const dialog = dialogOf(page, title);
      await expect(dialog, title).toBeVisible();
      await btn(dialog, "Cancel").tap();
      await expect(dialog).toHaveCount(0);
    };
    await openSection(page, "Tasks");
    await byTouch(btn(columnOf(page, "To do"), "Add task"), "Add task");
    await byTouch(btn(board(page), "Add column").first(), "Add column");
    await openSection(page, "Experience");
    await byTouch(btn(page, "Add entry"), "Add entry");
    await openSection(page, "Knowledge base");
    await byTouch(btn(page, "Add note"), "Add note");
    await openSection(page, "Subscriptions");
    for (const [name, title] of [["Add subscription", "Add subscription"], ["Change income", "Monthly income"], ["Add tag", "Add tag"], ["Add card", "Add card"], ["Add repayment", "Add repayment"], ["Record amount for Cash", "Amount for Cash"]]) {
      await byTouch(btn(page, name).first(), title);
    }
    // Publish, Menu and Sign out are still within reach.
    await expect(btn(page, "Publish")).toBeVisible();
    await btn(page.getByRole("navigation", { name: "Main sections" }), "Menu").tap();
    await expect(btn(dialogOf(page, "All sections"), "Sign out")).toBeVisible();
  } finally {
    await phone.context.close();
  }
});

test("E2E-ACC-20: at 375 px no admin screen scrolls sideways, with or without a window open, and only the Subscriptions toolbar row scrolls (§5.6)", async ({ browser }) => {
  dbReset(CLOCK_10_DEC);
  const { context, page } = await ownerSession(browser, 375, 800, { touch: true });
  try {
    await seedSubs(context, true);
    await postTask(context, "To do", "A task with a rather long title to test wrapping on a phone screen", "2026-12-08");
    for (const section of ALL_SECTIONS) {
      await openSection(page, section);
      const w = await noSideways(page);
      expect(w.doc, `${section} at 375 px`).toBeLessThanOrEqual(375);
    }
    await openSection(page, "Subscriptions");
    const bar = page.getByRole("group", { name: "Subscriptions toolbar", exact: true });
    expect(await bar.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
    const others = await page.evaluate(() => {
      const bar = document.querySelector('[aria-label="Subscriptions toolbar"]');
      return Array.from(document.querySelectorAll("main *"))
        .filter((el) => !bar?.contains(el) && el !== bar)
        .filter((el) => {
          const s = getComputedStyle(el);
          return (s.overflowX === "auto" || s.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1 && s.display !== "none";
        })
        .map((el) => el.tagName + "." + String((el as HTMLElement).className).slice(0, 40));
    });
    expect(others, "other rows that scroll sideways").toEqual([]);
    for (const [section, trigger, title] of [["Tasks", "Add task", "Add task"], ["Subscriptions", "Add subscription", "Add subscription"], ["Experience", "Add entry", "Add entry"], ["Knowledge base", "Add note", "Add note"]]) {
      await openSection(page, section);
      await btn(section === "Tasks" ? columnOf(page, "To do") : page, trigger).tap();
      await expect(dialogOf(page, title)).toBeVisible();
      expect((await noSideways(page)).doc, `${title} window at 375 px`).toBeLessThanOrEqual(375);
      const box = (await dialogOf(page, title).boundingBox())!;
      expect(box.x + box.width, `${title} sheet inside the screen`).toBeLessThanOrEqual(375);
      await btn(dialogOf(page, title), "Cancel").tap();
    }
  } finally {
    await context.close();
  }
});

// ============================================================================================
// §5.7 contrast, §5.8 never colour alone
// ============================================================================================
test("E2E-ACC-21: status labels reach 4.5 : 1 against their background in both themes (§5.7)", async ({ browser }) => {
  dbReset(CLOCK_9_DEC);
  const { context, page } = await ownerSession(browser, 1280, 900);
  try {
    await seedMyTasks(context);
    await postTask(context, "To do", "Pay rent", "2026-12-09");
    await postJson(context, SUBS_API, { name: "Soon Co", price: 10, currency: "SGD", period: "monthly", day: 12, month: null });
    await page.goto(PANEL);
    await expect(myCard(page)).toBeVisible();
    const probes: [string, () => Locator][] = [];
    for (let i = 0; i < 3; i++) probes.push([`My tasks group ${i + 1}`, () => myHeadings(page).nth(i).locator("[data-tone]").first()]);
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      for (const [name, locator] of probes) expect(await contrastOf(locator()), `${name} ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
    await openSection(page, "Tasks");
    const card = columnOf(page, "To do").getByRole("list", { name: "Tasks in To do" }).getByRole("listitem");
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      for (const word of ["Overdue", "Due today"]) {
        expect(await contrastOf(card.locator("[data-tone]").filter({ hasText: word })), `card ${word} ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    await openSection(page, "Subscriptions");
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      expect(await contrastOf(page.locator("[data-tone='warning']").filter({ hasText: "Coming up soon" })), `Coming up soon ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    await context.close();
  }
});

test("E2E-ACC-22: with colour taken away every status still shows its word and its own icon (§5.8)", async ({ browser }) => {
  dbReset(CLOCK_9_DEC);
  const { context, page } = await ownerSession(browser, 1280, 900);
  try {
    await seedMyTasks(context);
    await postTask(context, "To do", "Pay rent", "2026-12-09");
    await postJson(context, SUBS_API, { name: "Soon Co", price: 10, currency: "SGD", period: "monthly", day: 12, month: null });
    await page.goto(PANEL);
    await expect(myCard(page)).toBeVisible();
    await page.addStyleTag({ content: "html { filter: grayscale(1); }" });
    const shown = async (label: Locator, word: string): Promise<string> => {
      await expect(label, word).toHaveCount(1);
      await expect(label.locator("svg").first(), word + " icon").toBeVisible();
      const box = (await label.locator("svg").first().boundingBox())!;
      expect(box.width).toBeGreaterThan(0);
      expect((await label.innerText()).toLowerCase()).toContain(word.toLowerCase());
      return label.locator("svg").first().evaluate((e) => e.innerHTML);
    };
    const icons = [
      await shown(myHeadings(page).nth(0), "Overdue"),
      await shown(myHeadings(page).nth(1), "Due this week"),
      await shown(myHeadings(page).nth(2), "In progress"),
    ];
    expect(new Set(icons).size, "the three My tasks icons differ").toBe(3);
    await openSection(page, "Tasks");
    await page.addStyleTag({ content: "html { filter: grayscale(1); }" });
    const card = columnOf(page, "To do").getByRole("list", { name: "Tasks in To do" }).getByRole("listitem");
    const overdueIcon = await shown(card.filter({ has: btn(page, "Late 1") }).locator("[data-tone]").filter({ hasText: "Overdue" }), "Overdue");
    await shown(card.filter({ has: btn(page, "Pay rent") }).locator("[data-tone]").filter({ hasText: "Due today" }), "Due today");
    expect(overdueIcon).toBe(icons[0]);
    await openSection(page, "Subscriptions");
    await page.addStyleTag({ content: "html { filter: grayscale(1); }" });
    await shown(page.locator("[data-tone='warning']").filter({ hasText: "Coming up soon" }), "Coming up soon");
  } finally {
    await context.close();
  }
});
