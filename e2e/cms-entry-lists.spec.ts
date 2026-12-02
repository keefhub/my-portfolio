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

// ---------------------------------------------------------------------------
// Step 3: Certifications, Tech stack and Posts lists, and the status filter.
// ---------------------------------------------------------------------------

const POSTS = "Blog posts list";
const CERT = "Certifications list";
const TECH = "Tech categories list";

async function seedCertifications(base: string): Promise<void> {
  await add(base, "/api/admin/certifications/", { position: 0, content: { name: "Cloud Practitioner", icon: "/certs/cloud.png", url: "https://example.com/cloud" } });
  await add(base, "/api/admin/certifications/", { position: 1, content: { name: "Scrum Master", icon: "/certs/scrum.png", url: "https://example.com/scrum" } });
  blankCertificationMedia();
}

function blankCertificationMedia(): void {
  const db = readDbFile() as { certifications?: { id: string; position: number; data: { name: string; icon: string; url: string } }[] };
  for (const item of db.certifications ?? []) {
    if (item.data.name === "Scrum Master") {
      item.data.icon = "";
      item.data.url = "";
    }
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(db));
}

async function seedTechStack(base: string): Promise<void> {
  await add(base, "/api/admin/tech-stack/", {
    position: 0,
    content: {
      category: "Languages",
      tools: [
        { name: "Go", icon: "/icons/go.svg" },
        { name: "SQL", icon: "/icons/sql.svg" },
      ],
    },
  });
  await add(base, "/api/admin/tech-stack/", { position: 1, content: { category: "Cloud", tools: [{ name: "Vercel", icon: "/icons/vercel.svg" }] } });
  await add(base, "/api/admin/tech-stack/", { position: 2, content: { category: "Empty category", tools: [] } });
}

async function seedPostList(base: string, which: "all" | "published" | "drafts"): Promise<void> {
  const posts: [string, string, string, boolean][] = [
    ["Alpha Published", "alpha-published", "2026-02-10", false],
    ["Beta Published", "beta-published", "2026-02-09", false],
    ["Gamma Draft", "gamma-draft", "2026-02-08", true],
    ["Delta Draft", "delta-draft", "2026-02-07", true],
    ["Epsilon Draft", "epsilon-draft", "2026-02-06", true],
  ];
  const chosen = which === "all" ? posts : which === "published" ? posts.slice(0, 2) : posts.slice(2);
  for (const [title, slug, date, draft] of chosen) {
    await add(base, "/api/admin/blog-posts/", { content: postOf(title, slug, date, draft) });
  }
}

const textsOf = async (locator: Locator): Promise<string[]> => (await locator.allTextContents()).map((t) => t.trim());
const pressed = (button: Locator): Promise<string | null> => button.getAttribute("aria-pressed");

async function contrastOf(locator: Locator): Promise<number> {
  return locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): [number, number, number, number] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [number, number, number, number];
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg: [number, number, number, number] = [255, 255, 255, 1];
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

type Edges = Record<"top" | "right" | "bottom" | "left", boolean>;
async function bordersOf(locator: Locator): Promise<Edges> {
  return locator.first().evaluate((el) => {
    const s = getComputedStyle(el);
    const side = (n: "Top" | "Right" | "Bottom" | "Left"): boolean =>
      parseFloat(s.getPropertyValue(`border-${n.toLowerCase()}-width`)) >= 1 && s.getPropertyValue(`border-${n.toLowerCase()}-color`).replace(/\s/g, "") !== "rgba(0,0,0,0)";
    return { top: side("Top"), right: side("Right"), bottom: side("Bottom"), left: side("Left") };
  });
}
const ALL_EDGES: Edges = { top: true, right: true, bottom: true, left: true };

async function lightPage(browser: Browser, width: number): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 }, colorScheme: "light" });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("theme");
    } catch {
      /* none */
    }
  });
  await page.goto(PANEL);
  await expect(overviewHeading(page)).toBeVisible();
  return { context, page };
}

test("E2E-02: the Posts list shows date and status cells and a status filter", async ({ browser }) => {
  await seedPostList(baseUrlOf(), "all");
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Posts");
  const table = tableOf(page, POSTS);
  const rows = rowsOf(page, POSTS);
  await expect(rows).toHaveCount(5);
  const expected = [
    ["Alpha Published", "alpha-published", "10 February 2026", "Published"],
    ["Beta Published", "beta-published", "9 February 2026", "Published"],
    ["Gamma Draft", "gamma-draft", "8 February 2026", "Draft"],
    ["Delta Draft", "delta-draft", "7 February 2026", "Draft"],
    ["Epsilon Draft", "epsilon-draft", "6 February 2026", "Draft"],
  ];
  for (const [i, [title, slug, date, status]] of expected.entries()) {
    const cells = cellsOf(rows.nth(i));
    await expect(cells.nth(0)).toContainText(title);
    await expect(cells.nth(0)).toContainText(`Slug: ${slug}`);
    expect((await cells.nth(1).textContent())?.trim()).toBe(date);
    expect((await cells.nth(2).textContent())?.trim()).toBe(status);
  }
  const group = page.getByRole("group", { name: "Filter by status" });
  await expect(group.getByRole("button")).toHaveText(["All", "Published", "Draft"]);
  const all = btn(group, "All");
  const published = btn(group, "Published");
  const draft = btn(group, "Draft");
  expect(await pressed(all)).toBe("true");
  expect(await pressed(published)).toBe("false");
  expect(await pressed(draft)).toBe("false");
  await expect(btn(table, "Move up")).toHaveCount(0);
  await expect(btn(table, "Move down")).toHaveCount(0);

  await draft.click();
  await expect(rows).toHaveCount(3);
  expect(await textsOf(rows.locator("th > span"))).toEqual(["Gamma Draft", "Delta Draft", "Epsilon Draft"]);
  expect(await pressed(draft)).toBe("true");
  expect(await pressed(all)).toBe("false");
  const statuses = await textsOf(rows.locator("td:nth-child(3)"));
  expect(statuses).not.toContain("Published");
  const bg = (b: Locator): Promise<string> => b.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await bg(draft)).not.toBe(await bg(published));

  await published.click();
  await expect(rows).toHaveCount(2);
  expect(await textsOf(rows.locator("th > span"))).toEqual(["Alpha Published", "Beta Published"]);
  await all.click();
  await expect(rows).toHaveCount(5);
  await context.close();
});

test("E2E-03: filtering never changes a post, so drafts stay off the public site", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPostList(base, "all");
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Posts");
  await btn(page.getByRole("group", { name: "Filter by status" }), "Draft").click();
  await expect(rowsOf(page, POSTS)).toHaveCount(3);

  const drafts = ["gamma-draft", "delta-draft", "epsilon-draft"];
  const slugsOf = (json: unknown): { id: string; draft: boolean }[] => {
    const list = (json as { entries?: unknown[] }).entries ?? (json as unknown[]);
    return (list as { id: string; content: { draft: boolean } }[]).map((e) => ({ id: e.id, draft: e.content.draft }));
  };
  const first = await apiCall(base, "get", "/api/admin/blog-posts/", OWNER());
  expect(first.status).toBe(200);
  const firstEntries = slugsOf(first.json);
  expect(firstEntries.map((e) => e.id).sort()).toEqual(["alpha-published", "beta-published", ...drafts].sort());
  expect(firstEntries.filter((e) => e.draft).map((e) => e.id).sort()).toEqual([...drafts].sort());

  const publish = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(publish.status).toBe(200);
  expect((publish.json as { published?: boolean }).published).toBe(true);

  await withRequest(base, async (request) => {
    const fresh = { "cache-control": "no-cache" };
    const bodyOf = async (p: string): Promise<string> => (await request.get(p, { headers: fresh })).text();
    await expect
      .poll(async () => {
        const html = await bodyOf("/blog/");
        return html.includes("Alpha Published") && html.includes("Beta Published");
      }, { timeout: 60000 })
      .toBe(true);
    await expect
      .poll(async () => {
        const rss = await bodyOf("/rss.xml");
        return rss.includes("<title><![CDATA[Alpha Published]]></title>") && rss.includes("<title><![CDATA[Beta Published]]></title>");
      }, { timeout: 60000 })
      .toBe(true);
    const blog = await bodyOf("/blog/");
    for (const title of ["Gamma Draft", "Delta Draft", "Epsilon Draft"]) expect(blog).not.toContain(title);
    expect((await request.get("/blog/gamma-draft/", { headers: fresh, maxRedirects: 0 })).status()).toBe(404);
    const rss = await bodyOf("/rss.xml");
    for (const title of ["Gamma Draft", "Delta Draft", "Epsilon Draft"]) expect(rss).not.toContain(title);
    await expect
      .poll(async () => {
        const sitemap = await bodyOf("/sitemap.xml");
        return sitemap.includes("/blog/alpha-published/") && sitemap.includes("/blog/beta-published/") && !drafts.some((slug) => sitemap.includes(slug));
      }, { timeout: 60000 })
      .toBe(true);
  });

  const second = await apiCall(base, "get", "/api/admin/blog-posts/", OWNER());
  const secondEntries = slugsOf(second.json);
  expect(secondEntries.map((e) => `${e.id}:${e.draft}`).sort()).toEqual(firstEntries.map((e) => `${e.id}:${e.draft}`).sort());
  await expect(rowsOf(page, POSTS)).toHaveCount(3);
  expect(await pressed(btn(page.getByRole("group", { name: "Filter by status" }), "Draft"))).toBe("true");
  await context.close();
});

test("E2E-04: a filter with no drafts says so and Show all posts brings the list back", async ({ browser }) => {
  await seedPostList(baseUrlOf(), "published");
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Posts");
  const group = page.getByRole("group", { name: "Filter by status" });
  await expect(rowsOf(page, POSTS)).toHaveCount(2);
  await btn(group, "Draft").click();
  await expect(tableOf(page, POSTS)).toHaveCount(0);
  await expect(page.getByText("No draft posts.")).toBeVisible();
  await expect(btn(page, "Show all posts")).toBeVisible();
  expect(await pressed(btn(group, "Draft"))).toBe("true");
  await btn(page, "Show all posts").click();
  await expect(rowsOf(page, POSTS)).toHaveCount(2);
  expect(await textsOf(rowsOf(page, POSTS).locator("th > span"))).toEqual(["Alpha Published", "Beta Published"]);
  expect(await pressed(btn(group, "All"))).toBe("true");
  await expect(page.getByText("No draft posts.")).toHaveCount(0);
  await context.close();
});

test("E2E-05: a filter with no published posts says so and Show all posts brings the list back", async ({ browser }) => {
  await seedPostList(baseUrlOf(), "drafts");
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Posts");
  const group = page.getByRole("group", { name: "Filter by status" });
  await expect(rowsOf(page, POSTS)).toHaveCount(3);
  await btn(group, "Published").click();
  await expect(tableOf(page, POSTS)).toHaveCount(0);
  await expect(page.getByText("No published posts.")).toBeVisible();
  await expect(btn(page, "Show all posts")).toBeVisible();
  await btn(page, "Show all posts").click();
  await expect(rowsOf(page, POSTS)).toHaveCount(3);
  expect(await textsOf(rowsOf(page, POSTS).locator("th > span"))).toEqual(["Gamma Draft", "Delta Draft", "Epsilon Draft"]);
  expect(await pressed(btn(group, "All"))).toBe("true");
  await context.close();
});

test("E2E-06: an empty section shows its sentence and add button and no table or filter", async ({ browser }) => {
  const { context, page } = await ownerPage(browser);
  const pairs: [string, string, string][] = [
    ["Experience", "No experience entries yet.", "Add entry"],
    ["Projects", "No projects yet.", "Add entry"],
    ["Certifications", "No certifications yet.", "Add certification"],
    ["Tech stack", "No tech categories yet.", "Add category"],
    ["Posts", "No posts yet.", "New post"],
  ];
  for (const [section, sentence, button] of pairs) {
    await openSection(page, section);
    await expect(page.getByText(sentence)).toBeVisible();
    await expect(btn(page, button)).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    if (section === "Posts") {
      for (const name of ["All", "Published", "Draft"]) await expect(btn(page, name)).toHaveCount(0);
    }
  }
  await context.close();
});

test("E2E-14: the status filter works from the keyboard and resets on reload", async ({ browser }) => {
  await seedPostList(baseUrlOf(), "all");
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Posts");
  const group = page.getByRole("group", { name: "Filter by status" });
  const all = btn(group, "All");
  const published = btn(group, "Published");
  const draft = btn(group, "Draft");
  const rows = rowsOf(page, POSTS);
  await expect(rows).toHaveCount(5);
  await draft.focus();
  await page.keyboard.press("Space");
  await expect(draft).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(3);
  await published.focus();
  await page.keyboard.press("Enter");
  await expect(published).toHaveAttribute("aria-pressed", "true");
  await expect(draft).toHaveAttribute("aria-pressed", "false");
  await expect(rows).toHaveCount(2);
  await page.reload();
  await expect(overviewHeading(page)).toBeVisible();
  await openSection(page, "Posts");
  await expect(rowsOf(page, POSTS)).toHaveCount(5);
  await expect(btn(page.getByRole("group", { name: "Filter by status" }), "All")).toHaveAttribute("aria-pressed", "true");
  await expect(btn(page.getByRole("group", { name: "Filter by status" }), "Published")).toHaveAttribute("aria-pressed", "false");
  await expect(btn(page.getByRole("group", { name: "Filter by status" }), "Draft")).toHaveAttribute("aria-pressed", "false");
  void all;
  await context.close();
});

test("E2E-16: post dates show the same day in any time zone", async ({ browser }) => {
  const base = baseUrlOf();
  await add(base, "/api/admin/blog-posts/", { content: postOf("Early Month", "early-month", "2026-03-01", false) });
  await add(base, "/api/admin/blog-posts/", { content: postOf("Late Year", "late-year", "2026-12-31", true) });
  for (const timezoneId of ["America/Los_Angeles", "Pacific/Auckland"]) {
    const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, timezoneId });
    const [name, ...rest] = (await cookieOf(OWNER())).split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
    const page = await context.newPage();
    await page.goto(PANEL);
    await expect(overviewHeading(page)).toBeVisible();
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(timezoneId);
    await openSection(page, "Posts");
    const rows = rowsOf(page, POSTS);
    await expect(rows).toHaveCount(2);
    const late = cellsOf(rows.nth(0));
    await expect(late.nth(0)).toContainText("Late Year");
    expect((await late.nth(1).textContent())?.trim()).toBe("31 December 2026");
    expect((await late.nth(2).textContent())?.trim()).toBe("Draft");
    const early = cellsOf(rows.nth(1));
    await expect(early.nth(0)).toContainText("Early Month");
    expect((await early.nth(1).textContent())?.trim()).toBe("1 March 2026");
    expect((await early.nth(2).textContent())?.trim()).toBe("Published");
    await context.close();
  }
});

test("E2E-17: the Posts table is readable and bordered in both themes at 1280 px", async ({ browser }) => {
  await seedPostList(baseUrlOf(), "all");
  const { context, page } = await lightPage(browser, 1280);
  await openSection(page, "Posts");
  const table = tableOf(page, POSTS);
  await expect(table).toBeVisible();
  const rows = rowsOf(page, POSTS);
  await expect(rows).toHaveCount(5);
  const group = page.getByRole("group", { name: "Filter by status" });
  const html = page.locator("html");
  const measure = async (theme: string): Promise<void> => {
    const targets: Record<string, Locator> = {
      "header Title": table.locator("thead th", { hasText: "Title" }),
      "title span": rows.nth(0).locator("th > span").first(),
      "slug line": rows.nth(0).getByText("Slug: alpha-published"),
      "date cell": rows.nth(0).locator("td").first(),
      "badge Published": rows.nth(0).getByText("Published", { exact: true }),
      "badge Draft": rows.nth(2).getByText("Draft", { exact: true }),
      "Edit button": btn(rows.nth(0), "Edit"),
      "New post button": btn(page, "New post"),
      "All (pressed)": btn(group, "All"),
      "Draft (not pressed)": btn(group, "Draft"),
    };
    for (const [what, locator] of Object.entries(targets)) {
      expect(await contrastOf(locator), `${theme}: ${what}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(await bordersOf(table), `${theme}: table`).toEqual(ALL_EDGES);
    expect((await bordersOf(table.locator("thead th", { hasText: "Title" }))).bottom, `${theme}: header bottom`).toBe(true);
    expect(await bordersOf(rows.nth(0).getByText("Published", { exact: true })), `${theme}: badge`).toEqual(ALL_EDGES);
  };
  await measure("light");
  await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await measure("dark");
  await page.getByRole("button", { name: "Switch to light mode", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await context.close();
});

test("E2E-18: the Posts cards are readable and bordered in both themes at 375 px", async ({ browser }) => {
  await seedPostList(baseUrlOf(), "all");
  const { context, page } = await lightPage(browser, 375);
  await page.getByRole("button", { name: "Posts", exact: true }).click();
  await expect(tableOf(page, POSTS)).toBeVisible();
  const rows = rowsOf(page, POSTS);
  await expect(rows).toHaveCount(5);
  const group = page.getByRole("group", { name: "Filter by status" });
  const html = page.locator("html");
  const measure = async (theme: string): Promise<void> => {
    const targets: Record<string, Locator> = {
      "title span": rows.nth(0).locator("th > span").first(),
      "slug line": rows.nth(0).getByText("Slug: alpha-published"),
      "date cell": rows.nth(0).locator("td").first(),
      "badge Published": rows.nth(0).getByText("Published", { exact: true }),
      "badge Draft": rows.nth(2).getByText("Draft", { exact: true }),
      "Edit button": btn(rows.nth(0), "Edit"),
      "New post button": btn(page, "New post"),
      "All": btn(group, "All"),
      "Draft": btn(group, "Draft"),
    };
    for (const [what, locator] of Object.entries(targets)) {
      expect(await contrastOf(locator), `${theme}: ${what}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(await bordersOf(rows.nth(0)), `${theme}: card`).toEqual(ALL_EDGES);
    expect(await bordersOf(rows.nth(0).getByText("Published", { exact: true })), `${theme}: badge`).toEqual(ALL_EDGES);
  };
  await measure("light");
  await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await measure("dark");
  await page.getByRole("button", { name: "Switch to light mode", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(rows).toHaveCount(5);
  expect(await rows.nth(0).evaluate((el) => getComputedStyle(el).display)).toBe("block");
  await context.close();
});

test("E2E-19: long values never cause sideways scroll at 375 px in any section", async ({ browser }) => {
  const base = baseUrlOf();
  const LONG = "W".repeat(120);
  await add(base, "/api/admin/experience/", { position: 0, content: { year: "2022", title: LONG, company: LONG, duration: "1 year", description: "Did the work", details: [] } });
  await add(base, "/api/admin/projects/", { position: 0, content: project(LONG, LONG, [LONG]) });
  await add(base, "/api/admin/certifications/", {
    position: 0,
    content: { name: LONG, icon: "/certs/" + "w".repeat(100) + ".png", url: "https://example.com/" + "w".repeat(100) },
  });
  await add(base, "/api/admin/tech-stack/", {
    position: 0,
    content: { category: "W".repeat(80), tools: [{ name: "W".repeat(80), icon: "/icons/" + "w".repeat(100) + ".svg" }] },
  });
  await add(base, "/api/admin/blog-posts/", { content: postOf(LONG, "w".repeat(100), "2026-01-01", true) });
  const { context, page } = await ownerPage(browser, 375);
  const sections: [string, string][] = [
    ["Experience", EXP],
    ["Projects", PROJ],
    ["Certifications", CERT],
    ["Tech stack", TECH],
    ["Posts", POSTS],
  ];
  const widths = (): Promise<number[]> => page.evaluate(() => [document.documentElement.scrollWidth, document.body.scrollWidth]);
  for (const [section, label] of sections) {
    await openSectionPhone(page, section);
    await expect(tableOf(page, label)).toBeVisible();
    for (const w of await widths()) expect(w, `${section} closed`).toBeLessThanOrEqual(375);
    await btn(rowsOf(page, label).first(), "Delete").click();
    await expect(page.getByRole("group", { name: "Confirm delete" })).toBeVisible();
    for (const w of await widths()) expect(w, `${section} asking`).toBeLessThanOrEqual(375);
  }
  await context.close();
});

test("E2E-21: the list screen reaches no public page, script or stylesheet", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPostList(base, "all");
  const publish = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(publish.status).toBe(200);
  expect((publish.json as { published?: boolean }).published).toBe(true);

  const bodies: string[] = [];
  await withRequest(base, async (request) => {
    const fresh = { "cache-control": "no-cache" };
    await expect
      .poll(async () => (await (await request.get("/blog/", { headers: fresh })).text()).includes("Alpha Published"), { timeout: 60000 })
      .toBe(true);
    for (const path of ["/", "/blog/"]) {
      const html = await (await request.get(path, { headers: fresh })).text();
      bodies.push(html);
      const urls = new Set<string>();
      for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) urls.add(m[1]);
      for (const m of html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)) urls.add(m[1]);
      for (const m of html.matchAll(/<link[^>]*href="([^"]+)"[^>]*rel="stylesheet"/g)) urls.add(m[1]);
      for (const u of urls) {
        const url = new URL(u, base);
        if (url.origin !== new URL(base).origin) continue;
        bodies.push(await (await request.get(url.pathname + url.search, { headers: fresh })).text());
      }
    }
  });
  expect(bodies.length).toBeGreaterThan(2);
  for (const text of bodies) {
    for (const word of ["cmsEntryList", "Show all posts", "No draft posts."]) expect(text).not.toContain(word);
  }

  const { context, page } = await ownerPage(browser);
  await openSection(page, "Posts");
  await expect(tableOf(page, POSTS)).toBeVisible();
  const urls = await page.evaluate(() => {
    const found = new Set<string>();
    document.querySelectorAll("script[src]").forEach((el) => found.add((el as HTMLScriptElement).src));
    document.querySelectorAll("link[rel=stylesheet]").forEach((el) => found.add((el as HTMLLinkElement).href));
    performance.getEntriesByType("resource").forEach((e) => {
      if (/\.(js|css)(\?|$)/.test(new URL(e.name).pathname + new URL(e.name).search)) found.add(e.name);
    });
    return [...found];
  });
  const scripts: string[] = [];
  const styles: string[] = [];
  for (const u of urls) {
    const url = new URL(u);
    if (url.origin !== new URL(base).origin) continue;
    const text = await (await page.request.get(url.pathname + url.search)).text();
    if (/\.css(\?|$)/.test(url.pathname)) styles.push(text);
    else scripts.push(text);
  }
  expect(scripts.some((s) => s.includes("Show all posts") && s.includes("No draft posts."))).toBe(true);
  expect(styles.some((s) => s.includes("cmsEntryList"))).toBe(true);
  await context.close();
});

test("E2E-23: Projects, Certifications and Tech stack rows show their key details", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjects(base);
  await add(base, "/api/admin/projects/", { position: 2, content: project("Bare project", "", []) });
  await seedCertifications(base);
  await seedTechStack(base);
  const { context, page } = await ownerPage(browser);

  await openSection(page, "Projects");
  await expect(tableOf(page, PROJ)).toBeVisible();
  await expect(tableOf(page, PROJ).locator("thead th")).toHaveText(["Title", "Short description", "Tech", "Actions"]);
  const projectRows = rowsOf(page, PROJ);
  await expect(projectRows).toHaveCount(3);
  const projectExpected = [
    ["Portfolio site", "My personal site", "Next.js, Supabase"],
    ["Blog engine", "Markdown blog", "TypeScript"],
    ["Bare project", "none", "none"],
  ];
  for (const [i, texts] of projectExpected.entries()) {
    expect((await textsOf(cellsOf(projectRows.nth(i)))).slice(0, -1)).toEqual(texts);
  }

  await openSection(page, "Certifications");
  await expect(tableOf(page, CERT)).toBeVisible();
  await expect(tableOf(page, CERT).locator("thead th")).toHaveText(["Name", "Badge", "Credential link", "Actions"]);
  const certRows = rowsOf(page, CERT);
  await expect(certRows).toHaveCount(2);
  const certExpected = [
    ["Cloud Practitioner", "/certs/cloud.png", "https://example.com/cloud"],
    ["Scrum Master", "none", "none"],
  ];
  for (const [i, texts] of certExpected.entries()) {
    expect((await textsOf(cellsOf(certRows.nth(i)))).slice(0, -1)).toEqual(texts);
  }

  await openSection(page, "Tech stack");
  await expect(tableOf(page, TECH)).toBeVisible();
  await expect(tableOf(page, TECH).locator("thead th")).toHaveText(["Category", "Items", "Actions"]);
  const languages = rowOf(page, TECH, "Languages");
  const itemsCell = cellsOf(languages).nth(1);
  await expect(itemsCell).toContainText("2 items");
  const languageGroup = itemsCell.getByRole("group", { name: "Items of Languages" });
  await expect(languageGroup).toHaveCount(1);
  expect(await textsOf(languageGroup.locator("p"))).toEqual(["Go: path /icons/go.svg", "SQL: path /icons/sql.svg"]);
  const cloud = rowOf(page, TECH, "Cloud");
  await expect(cellsOf(cloud).nth(1)).toContainText("1 item");
  const cloudGroup = cellsOf(cloud).nth(1).getByRole("group", { name: "Items of Cloud" });
  await expect(cloudGroup).toHaveCount(1);
  expect(await textsOf(cloudGroup.locator("p"))).toEqual(["Vercel: path /icons/vercel.svg"]);
  const empty = rowOf(page, TECH, "Empty category");
  const emptyCell = cellsOf(empty).nth(1);
  expect((await emptyCell.textContent())?.trim()).toBe("0 items");
  await expect(emptyCell.getByRole("group")).toHaveCount(0);
  await context.close();
});

test("E2E-25: the list files keep to tokens, stay client-safe and name their pieces", async () => {
  const fs2 = fs;
  const admin = "src/app/components/admin/";
  const lib = "src/lib/admin/";
  const files = [
    admin + "ListEditor.tsx",
    admin + "entryList.module.css",
    admin + "ExperienceEditor.tsx",
    admin + "ProjectsEditor.tsx",
    admin + "CertificationsEditor.tsx",
    admin + "TechStackEditor.tsx",
    admin + "BlogPostsEditor.tsx",
    lib + "list.ts",
    lib + "experience.ts",
    lib + "projects.ts",
    lib + "certifications.ts",
    lib + "techstack.ts",
    lib + "blogposts.ts",
  ];
  expect(files.length).toBe(13);
  const oldBackend = "fire" + "base";
  const read = (p: string): string => fs2.readFileSync(p, "utf8");
  for (const p of files) {
    const text = read(p);
    expect(text, `${p}: hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text, `${p}: colour function`).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch)\(/);
    for (const word of ["dark:", "<img", "console.", "process.env"]) expect(text, `${p}: ${word}`).not.toContain(word);
    const lower = text.toLowerCase();
    for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only", oldBackend]) expect(lower, `${p}: ${word}`).not.toContain(word);
  }
  const editor = read(admin + "ListEditor.tsx");
  for (const word of ['from "@/lib/admin/list"', "ListStore", "entryList.module.css", "StatusBadge"]) expect(editor).toContain(word);
  expect(editor).not.toContain("rowDetails");
  expect(read(admin + "entryList.module.css")).toContain("cmsEntryList");
  for (const p of files.filter((f) => f.startsWith(lib))) expect(read(p), `${p}: react import`).not.toContain('from "react"');
  const { execSync } = await import("node:child_process");
  const grep = execSync('git grep -n "entryList.module" -- src', { cwd: process.cwd(), encoding: "utf8" }).trim().split("\n");
  expect(grep.length).toBe(1);
  expect(grep[0].startsWith("src/app/components/admin/ListEditor.tsx")).toBe(true);
});

test("E2E-24: no earlier admin spec lost a test or gained a skip", async () => {
  const baseline: Record<string, number> = {
    "cms-panel-shell": 24,
    "hosting-and-backend-migration-acceptance": 33,
    "owner-edits-profile": 30,
    "owner-google-sign-in": 33,
    "owner-manages-blog-posts": 34,
    "owner-manages-certifications": 34,
    "owner-manages-experience": 29,
    "owner-manages-projects": 30,
    "owner-manages-tech-stack": 34,
    "owner-previews-blog-post": 17,
    "owner-publishes-blog-posts": 22,
    "owner-publishes-certifications": 15,
    "owner-publishes-experience": 17,
    "owner-publishes-posts-to-feeds": 17,
    "owner-publishes-profile": 22,
    "owner-publishes-projects": 16,
    "owner-publishes-tech-stack": 14,
    "owner-uploads-images": 35,
    "public-site-reads-database-acceptance": 20,
    "retire-firebase": 27,
    "retire-repo-content": 18,
    "site-smoke": 3,
    "site-survives-database-outage": 11,
  };
  expect(Object.keys(baseline).length).toBe(23);
  for (const [name, minimum] of Object.entries(baseline)) {
    const text = fs.readFileSync(`e2e/${name}.spec.ts`, "utf8");
    const count = text.split("\n").filter((line) => /^\s*test\(/.test(line)).length;
    expect(count, `${name}: test count`).toBeGreaterThanOrEqual(minimum);
    expect(text, `${name}: skip, fixme or only`).not.toMatch(/test\.(skip|fixme|only)\(|\.skip\(|\.fixme\(/);
  }
});
