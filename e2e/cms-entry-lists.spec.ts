import fs from "node:fs";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
}

function dbBreak(): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), unreachable: true }));
}

function dbFix(): void {
  const { unreachable: _unreachable, ...rest } = readDbFile();
  void _unreachable;
  fs.writeFileSync(DB_FILE, JSON.stringify(rest));
}

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "someone.else@example.com", name: "Someone Else", emailVerified: true });

async function cookieOf(claims: Claims): Promise<string> {
  const value = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + value;
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function withRequest<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
}

async function apiCall(base: string, method: "get" | "post", url: string, claims: Claims | null, body?: unknown): Promise<{ status: number; text: string; json: unknown }> {
  return withRequest(base, async (request) => {
    const headers: Record<string, string> = {};
    if (claims) headers.cookie = await cookieOf(claims);
    const options: { headers: Record<string, string>; maxRedirects: number; data?: string } = { headers, maxRedirects: 0 };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      options.data = JSON.stringify(body);
    }
    const response = await request[method](url, options);
    const text = await response.text();
    let json: unknown = {};
    try {
      json = JSON.parse(text);
    } catch {
      json = {};
    }
    return { status: response.status(), text, json };
  });
}

async function add(base: string, url: string, body: unknown): Promise<void> {
  const result = await apiCall(base, "post", url, OWNER(), body);
  expect(result.status).toBe(200);
}

async function openAs(browser: Browser, base: string, claims: Claims | null, width = 1280, height = 800, counter = false): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  if (claims) {
    const [name, ...rest] = (await cookieOf(claims)).split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
  }
  const page = await context.newPage();
  if (counter) await installClickCounter(page);
  await page.goto(PANEL);
  return { context, page };
}

async function installClickCounter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __clicks: number }).__clicks = 0;
    document.addEventListener(
      "click",
      () => {
        (window as unknown as { __clicks: number }).__clicks += 1;
      },
      true,
    );
  });
}

const clicksOf = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __clicks: number }).__clicks);

const menuOf = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const overviewHeading = (page: Page): Locator => page.getByRole("heading", { level: 2, name: "Overview", exact: true });

const tableOf = (page: Page, label: string): Locator => page.getByRole("table", { name: label });
const rowsOf = (page: Page, label: string): Locator => tableOf(page, label).locator("tbody > tr");
const rowOf = (page: Page, label: string, text: string): Locator => rowsOf(page, label).filter({ hasText: text });
const cellsOf = (row: Locator): Locator => row.locator("th, td");
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });

const EXP = "Experience entries";
const PROJ = "Projects list";

async function seedExperience(base: string): Promise<void> {
  const rows = [
    ["Senior Engineer", "Acme", "2022", "2 years"],
    ["Engineer", "Globex", "2020", "2 years"],
    ["Intern", "Initech", "2019", "6 months"],
  ];
  for (const [i, [title, company, year, duration]] of rows.entries()) {
    await add(base, "/api/admin/experience/", {
      position: i,
      content: { year, title, company, duration, description: "Did the work", details: [] },
    });
  }
}

const project = (title: string, shortDesc: string, tech: string[]) => ({ title, shortDesc, description: [] as string[], tech, github: "", demo: "" });

async function seedProjects(base: string): Promise<void> {
  await add(base, "/api/admin/projects/", { position: 0, content: project("Portfolio site", "My personal site", ["Next.js", "Supabase"]) });
  await add(base, "/api/admin/projects/", { position: 1, content: project("Blog engine", "Markdown blog", ["TypeScript"]) });
}

const postOf = (title: string, slug: string, date: string, draft: boolean) => ({
  title,
  excerpt: "Excerpt",
  date,
  slug,
  tags: [] as string[],
  draft,
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: "Body",
});

async function seedPosts(base: string): Promise<void> {
  const posts: [string, string, string, boolean][] = [
    ["Alpha Published", "alpha-published", "2026-02-10", false],
    ["Beta Published", "beta-published", "2026-02-09", false],
    ["Gamma Draft", "gamma-draft", "2026-02-08", true],
    ["Delta Draft", "delta-draft", "2026-02-07", true],
    ["Epsilon Draft", "epsilon-draft", "2026-02-06", true],
  ];
  for (const [title, slug, date, draft] of posts) {
    await add(base, "/api/admin/blog-posts/", { content: postOf(title, slug, date, draft) });
  }
}

async function ownerPage(browser: Browser, width = 1280, counter = false): Promise<{ context: BrowserContext; page: Page }> {
  const { context, page } = await openAs(browser, baseUrlOf(), OWNER(), width, 800, counter);
  await expect(overviewHeading(page)).toBeVisible();
  return { context, page };
}

async function openSection(page: Page, label: string): Promise<void> {
  await btn(menuOf(page), label).click();
}

async function openSectionPhone(page: Page, label: string): Promise<void> {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await btn(page.getByRole("dialog", { name: "All sections" }), label).click();
}

test.beforeEach(() => {
  dbReset();
});

test("E2E-01: the Experience list is a table with the key details of each entry", async ({ browser }) => {
  await seedExperience(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Experience");
  const table = tableOf(page, EXP);
  await expect(table).toBeVisible();
  await expect(table.locator("thead th")).toHaveText(["Title", "Company", "Year", "Actions"]);
  const rows = rowsOf(page, EXP);
  await expect(rows).toHaveCount(3);
  const expected = [
    ["Senior Engineer", "Acme", "2022 (2 years)"],
    ["Engineer", "Globex", "2020 (2 years)"],
    ["Intern", "Initech", "2019 (6 months)"],
  ];
  for (const [i, texts] of expected.entries()) {
    const cells = cellsOf(rows.nth(i));
    await expect(cells).toHaveCount(4);
    const all = (await cells.allTextContents()).map((t) => t.trim());
    expect(all.slice(0, -1)).toEqual(texts);
    await expect(btn(rows.nth(i), "Edit")).toHaveCount(1);
    await expect(btn(rows.nth(i), "Delete")).toHaveCount(1);
    expect(await rows.nth(i).evaluate((el) => getComputedStyle(el).display)).toBe("table-row");
  }
  await expect(table.getByRole("rowheader")).toHaveCount(3);
  await context.close();
});

test("E2E-07: at 375 px a long title wraps inside a card with no sideways scroll", async ({ browser }) => {
  await add(baseUrlOf(), "/api/admin/projects/", { position: 0, content: project("W".repeat(120), "Short description text", ["React", "Supabase"]) });
  const { context, page } = await ownerPage(browser, 375);
  await openSectionPhone(page, "Projects");
  const rows = rowsOf(page, PROJ);
  await expect(rows).toHaveCount(1);
  const row = rows.first();
  expect(await row.evaluate((el) => getComputedStyle(el).display)).toBe("block");
  await expect(row).toContainText("Short description text");
  await expect(row).toContainText("React, Supabase");
  for (const name of ["Edit", "Delete"]) {
    const button = btn(row, name);
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  }
  const rowBox = await row.boundingBox();
  expect(rowBox).not.toBeNull();
  expect(rowBox!.x).toBeGreaterThanOrEqual(0);
  expect(rowBox!.x + rowBox!.width).toBeLessThanOrEqual(375);
  const header = row.locator("th").first();
  const metrics = await header.evaluate((el) => ({ height: el.getBoundingClientRect().height, scroll: el.scrollWidth, client: el.clientWidth }));
  expect(metrics.height).toBeGreaterThan(48);
  expect(metrics.scroll).toBeLessThanOrEqual(metrics.client);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const border = await row.evaluate((el) => {
    const s = getComputedStyle(el);
    return (["Top", "Right", "Bottom", "Left"] as const).map((edge) => ({
      width: parseFloat(s.getPropertyValue(`border-${edge.toLowerCase()}-width`)),
      color: s.getPropertyValue(`border-${edge.toLowerCase()}-color`),
    }));
  });
  for (const edge of border) {
    expect(edge.width).toBeGreaterThanOrEqual(1);
    expect(edge.color).not.toBe("rgba(0, 0, 0, 0)");
  }
  await context.close();
});

test("E2E-08: at 1280 px a project opens for editing in two clicks", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser, 1280, true);
  await openSection(page, "Projects");
  await btn(rowOf(page, PROJ, "Portfolio site"), "Edit").click();
  await expect(page.getByRole("heading", { name: "Edit entry" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Portfolio site");
  const clicks = await clicksOf(page);
  expect(clicks).toBe(2);
  expect(clicks).toBeLessThanOrEqual(3);
  await context.close();
});

test("E2E-09: at 375 px a project opens for editing in three clicks", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser, 375, true);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await btn(page.getByRole("dialog", { name: "All sections" }), "Projects").click();
  await btn(rowOf(page, PROJ, "Portfolio site"), "Edit").click();
  await expect(page.getByRole("heading", { name: "Edit entry" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Portfolio site");
  const clicks = await clicksOf(page);
  expect(clicks).toBe(3);
  expect(clicks).toBeLessThanOrEqual(3);
  await context.close();
});

test("E2E-10: Delete only asks, and Cancel changes nothing", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjects(base);
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(2);
  await btn(rowOf(page, PROJ, "Portfolio site"), "Delete").click();
  const group = page.getByRole("group", { name: "Confirm delete" });
  await expect(group).toBeVisible();
  await expect(group).toContainText('Delete "Portfolio site"? This cannot be undone.');
  await expect(btn(group, "Cancel")).toBeVisible();
  await expect(btn(group, "Confirm delete")).toBeVisible();
  await expect(rowsOf(page, PROJ)).toHaveCount(2);
  const during = await apiCall(base, "get", "/api/admin/projects/", OWNER());
  expect(JSON.stringify(during.json)).toContain("Portfolio site");
  expect(JSON.stringify(during.json)).toContain("Blog engine");
  await btn(group, "Cancel").click();
  await expect(page.getByRole("group", { name: "Confirm delete" })).toHaveCount(0);
  await expect(rowsOf(page, PROJ)).toHaveCount(2);
  await expect(rowOf(page, PROJ, "Portfolio site")).toBeVisible();
  const after = await apiCall(base, "get", "/api/admin/projects/", OWNER());
  expect(JSON.stringify(after.json)).toContain("Portfolio site");
  expect(JSON.stringify(after.json)).toContain("Blog engine");
  await context.close();
});

test("E2E-11: Confirm delete removes the entry for good", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjects(base);
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await btn(rowOf(page, PROJ, "Portfolio site"), "Delete").click();
  await btn(page.getByRole("group", { name: "Confirm delete" }), "Confirm delete").click();
  await expect(rowsOf(page, PROJ)).toHaveCount(1);
  await expect(rowOf(page, PROJ, "Portfolio site")).toHaveCount(0);
  await expect(rowOf(page, PROJ, "Blog engine")).toBeVisible();
  const api = await apiCall(base, "get", "/api/admin/projects/", OWNER());
  const text = JSON.stringify(api.json);
  expect(text).toContain("Blog engine");
  expect(text).not.toContain("Portfolio site");
  await page.reload();
  await expect(overviewHeading(page)).toBeVisible();
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(1);
  await expect(rowOf(page, PROJ, "Blog engine")).toBeVisible();
  await context.close();
});

test("E2E-12: deleting the last entry shows the empty sentence", async ({ browser }) => {
  await add(baseUrlOf(), "/api/admin/projects/", { position: 0, content: project("Only project", "", []) });
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await btn(rowOf(page, PROJ, "Only project"), "Delete").click();
  await btn(page.getByRole("group", { name: "Confirm delete" }), "Confirm delete").click();
  await expect(page.getByText("No projects yet.")).toBeVisible();
  await expect(btn(page, "Add entry")).toBeVisible();
  await expect(tableOf(page, PROJ)).toHaveCount(0);
  await context.close();
});

test("E2E-13: a failed read shows only the alert, and the list returns after the fix", async ({ browser }) => {
  await seedExperience(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  dbBreak();
  await openSection(page, "Experience");
  await expect(page.getByRole("alert").filter({ hasText: "The entries could not be loaded." })).toBeVisible();
  await expect(page.getByText("No experience entries yet.")).toHaveCount(0);
  await expect(tableOf(page, EXP)).toHaveCount(0);
  await expect(btn(page, "Add entry")).toHaveCount(0);
  dbFix();
  await openSection(page, "Projects");
  await openSection(page, "Experience");
  await expect(rowsOf(page, EXP)).toHaveCount(3);
  await context.close();
});

test("E2E-15: Move up and Move down sit in each row and reorder the list", async ({ browser }) => {
  const base = baseUrlOf();
  await add(base, "/api/admin/projects/", { position: 2, content: project("Charlie", "", []) });
  await add(base, "/api/admin/projects/", { position: 0, content: project("Alpha", "", []) });
  await add(base, "/api/admin/projects/", { position: 1, content: project("Bravo", "", []) });
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  const titles = (): Promise<string[]> => rowsOf(page, PROJ).locator("th").allTextContents().then((t) => t.map((s) => s.trim()));
  await expect.poll(titles).toEqual(["Alpha", "Bravo", "Charlie"]);
  const alpha = rowOf(page, PROJ, "Alpha");
  const bravo = rowOf(page, PROJ, "Bravo");
  const charlie = rowOf(page, PROJ, "Charlie");
  await expect(btn(alpha, "Edit")).toHaveCount(1);
  await expect(btn(alpha, "Move down")).toHaveCount(1);
  await expect(btn(alpha, "Delete")).toHaveCount(1);
  await expect(btn(alpha, "Move up")).toHaveCount(0);
  await expect(btn(bravo, "Move up")).toHaveCount(1);
  await expect(btn(bravo, "Move down")).toHaveCount(1);
  await expect(btn(charlie, "Move up")).toHaveCount(1);
  await expect(btn(charlie, "Move down")).toHaveCount(0);
  await btn(alpha, "Move down").click();
  await expect(page.getByText("Order saved")).toBeVisible();
  await expect.poll(titles).toEqual(["Bravo", "Alpha", "Charlie"]);
  const api = await apiCall(base, "get", "/api/admin/projects/", OWNER());
  const entries = (api.json as { entries?: { position: number; content: { title: string } }[] }).entries ?? (api.json as { position: number; content: { title: string } }[]);
  const ordered = [...entries].sort((a, b) => a.position - b.position).map((e) => e.content.title);
  expect(ordered).toEqual(["Bravo", "Alpha", "Charlie"]);
  await context.close();
});

test("E2E-20: with two tabs each list shows what it loaded and the last save wins", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjects(base);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  for (const p of [pageA, pageB]) {
    await p.goto(PANEL);
    await expect(overviewHeading(p)).toBeVisible();
    await openSection(p, "Projects");
    await expect(rowsOf(p, PROJ)).toHaveCount(2);
  }
  await btn(rowOf(pageA, PROJ, "Portfolio site"), "Delete").click();
  await btn(pageA.getByRole("group", { name: "Confirm delete" }), "Confirm delete").click();
  await expect(rowsOf(pageA, PROJ)).toHaveCount(1);
  await expect(rowsOf(pageB, PROJ)).toHaveCount(2);
  await btn(rowOf(pageB, PROJ, "Blog engine"), "Edit").click();
  await pageB.getByRole("textbox", { name: "Title", exact: true }).fill("Blog engine v2");
  await btn(pageB, "Save").click();
  await expect(pageB.getByText("Entry saved")).toBeVisible();
  expect(await pageB.locator("body").innerText()).not.toMatch(/conflict|out of date|changed elsewhere/i);
  const api = await apiCall(base, "get", "/api/admin/projects/", OWNER());
  const text = JSON.stringify(api.json);
  expect(text).toContain("Blog engine v2");
  expect(text).not.toContain("Portfolio site");
  expect((text.match(/"title"/g) ?? []).length).toBe(1);
  await pageB.reload();
  await expect(overviewHeading(pageB)).toBeVisible();
  await openSection(pageB, "Projects");
  await expect(rowsOf(pageB, PROJ)).toHaveCount(1);
  await context.close();
});

test("E2E-22: a visitor who is not the owner sees no entries and gets no data", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjects(base);
  await seedPosts(base);
  const cases: { claims: Claims | null; marker: (page: Page) => Locator; status: number; body: string }[] = [
    { claims: OTHER(), marker: (p) => p.getByText("This account is not allowed to use the admin panel."), status: 403, body: '{"error":"not-allowed"}' },
    { claims: null, marker: (p) => p.getByRole("button", { name: "Sign in with Google" }), status: 401, body: '{"error":"not-signed-in"}' },
  ];
  for (const c of cases) {
    const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
    if (c.claims) {
      const [name, ...rest] = (await cookieOf(c.claims)).split("=");
      await context.addCookies([{ name, value: rest.join("="), url: base }]);
    }
    const page = await context.newPage();
    const urls: string[] = [];
    page.on("request", (r) => urls.push(r.url()));
    await page.goto(PANEL);
    await expect(c.marker(page)).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    for (const name of ["Edit", "Delete", "Add entry", "New post"]) {
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
    }
    expect(urls.filter((u) => u.includes("/api/admin/"))).toEqual([]);
    await context.close();
    for (const url of ["/api/admin/projects/", "/api/admin/blog-posts/"]) {
      const res = await apiCall(base, "get", url, c.claims);
      expect(res.status).toBe(c.status);
      expect(res.text.replace(/\s/g, "")).toBe(c.body);
      expect(res.text).not.toContain("entries");
    }
  }
});
