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

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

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

async function openAs(browser: Browser, base: string, claims: Claims | null, width = 1280, height = 800, extra: { hasTouch?: boolean } = {}): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: base, viewport: { width, height }, ...extra });
  if (claims) {
    const [name, ...rest] = (await cookieOf(claims)).split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
  }
  const page = await context.newPage();
  await page.goto(PANEL);
  return { context, page };
}

const menuOf = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const overviewHeading = (page: Page): Locator => page.getByRole("heading", { level: 2, name: "Overview", exact: true });
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });

const tableOf = (page: Page, label: string): Locator => page.getByRole("table", { name: label });
const rowsOf = (page: Page, label: string): Locator => tableOf(page, label).locator("tbody > tr");
const rowOf = (page: Page, label: string, text: string): Locator =>
  rowsOf(page, label).filter({ has: page.getByRole("rowheader", { name: text, exact: true }) });
async function titlesOf(page: Page, label: string): Promise<string[]> {
  const texts = await rowsOf(page, label).locator("th").allTextContents();
  return texts.map((t) => t.trim());
}

const EXP = "Experience entries";
const PROJ = "Projects list";
const CERT = "Certifications list";
const TECH = "Tech categories list";

async function seedExperience(base: string): Promise<void> {
  for (const [i, title] of ["First", "Second", "Third"].entries()) {
    await add(base, "/api/admin/experience/", {
      position: i,
      content: { year: "2022", title, company: "Acme", duration: "1 year", description: "Did the work", details: [] },
    });
  }
}

async function seedProjects(base: string): Promise<void> {
  for (const [i, title] of ["Alpha", "Beta", "Gamma"].entries()) {
    await add(base, "/api/admin/projects/", {
      position: i,
      content: { title, shortDesc: "", description: [], tech: [], github: "", demo: "" },
    });
  }
}

async function seedCertifications(base: string): Promise<void> {
  for (const [i, name] of ["One", "Two", "Three"].entries()) {
    const lower = name.toLowerCase();
    await add(base, "/api/admin/certifications/", {
      position: i,
      content: { name, icon: "/certs/" + lower + ".png", url: "https://example.com/" + lower },
    });
  }
}

async function seedTech(base: string): Promise<void> {
  for (const [i, category] of ["Frontend", "Backend", "Tools"].entries()) {
    await add(base, "/api/admin/tech-stack/", { position: i, content: { category, tools: [] } });
  }
}

async function ownerPage(browser: Browser, width = 1280): Promise<{ context: BrowserContext; page: Page }> {
  const { context, page } = await openAs(browser, baseUrlOf(), OWNER(), width, 800);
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

async function storedOrder(section: string, field: string): Promise<string[]> {
  const res = await apiCall(baseUrlOf(), "get", "/api/admin/" + section + "/", OWNER());
  const body = res.json as { entries: { position: number; content: Record<string, unknown> }[] };
  return [...body.entries].sort((a, b) => a.position - b.position).map((e) => String(e.content[field]));
}

test.beforeEach(() => {
  dbReset();
});

test("E2E-03: Move up works with a tap on a phone", async ({ browser }) => {
  await seedExperience(baseUrlOf());
  const { context, page } = await openAs(browser, baseUrlOf(), OWNER(), 375, 1400, { hasTouch: true });
  await expect(overviewHeading(page)).toBeVisible();
  await openSectionPhone(page, "Experience");
  await expect(rowsOf(page, EXP)).toHaveCount(3);
  await btn(rowOf(page, EXP, "Third"), "Move up").tap();
  await expect.poll(() => titlesOf(page, EXP)).toEqual(["First", "Third", "Second"]);
  await expect(page.getByText("Order saved")).toBeVisible();
  await context.close();
});

test("E2E-04: focus returns to the Move up control after a tap", async ({ browser }) => {
  await seedExperience(baseUrlOf());
  const { context, page } = await openAs(browser, baseUrlOf(), OWNER(), 375, 1400, { hasTouch: true });
  await expect(overviewHeading(page)).toBeVisible();
  await openSectionPhone(page, "Experience");
  await expect(rowsOf(page, EXP)).toHaveCount(3);
  await btn(rowOf(page, EXP, "Third"), "Move up").tap();
  await expect.poll(() => titlesOf(page, EXP)).toEqual(["First", "Third", "Second"]);
  await expect(page.getByText("Order saved")).toBeVisible();
  await expect(btn(rowOf(page, EXP, "Third"), "Move up")).toBeFocused();
  await context.close();
});

test("E2E-05: Move down works from the keyboard", async ({ browser }) => {
  await seedCertifications(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Certifications");
  await expect(rowsOf(page, CERT)).toHaveCount(3);
  await btn(rowOf(page, CERT, "One"), "Move down").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => titlesOf(page, CERT)).toEqual(["Two", "One", "Three"]);
  await expect(page.getByText("Order saved")).toBeVisible();
  await context.close();
});

test("E2E-06: the first row has no Move up and the last row has no Move down", async ({ browser }) => {
  await seedTech(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Tech stack");
  await expect(rowsOf(page, TECH)).toHaveCount(3);
  const frontend = rowOf(page, TECH, "Frontend");
  const backend = rowOf(page, TECH, "Backend");
  const tools = rowOf(page, TECH, "Tools");
  await expect(btn(frontend, "Move up")).toHaveCount(0);
  await expect(btn(frontend, "Move down")).toHaveCount(1);
  await expect(btn(tools, "Move down")).toHaveCount(0);
  await expect(btn(tools, "Move up")).toHaveCount(1);
  await expect(btn(backend, "Move up")).toHaveCount(1);
  await expect(btn(backend, "Move down")).toHaveCount(1);
  await context.close();
});

test("E2E-12: a failed save restores the order and shows the alert", async ({ browser }) => {
  await seedExperience(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Experience");
  await expect(rowsOf(page, EXP)).toHaveCount(3);
  dbBreak();
  await btn(rowOf(page, EXP, "First"), "Move down").click();
  await expect(page.getByRole("alert").filter({ hasText: "The entry could not be moved." })).toBeVisible();
  await expect.poll(() => titlesOf(page, EXP)).toEqual(["First", "Second", "Third"]);
  await expect(page.getByText("Order saved")).toHaveCount(0);
  await context.close();
});

test("E2E-18: focus follows the moved entry's move control through keyboard moves", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  await btn(rowOf(page, PROJ, "Beta"), "Move up").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => titlesOf(page, PROJ)).toEqual(["Beta", "Alpha", "Gamma"]);
  await expect(btn(rowOf(page, PROJ, "Beta"), "Move up")).toHaveCount(0);
  await expect(btn(rowOf(page, PROJ, "Beta"), "Move down")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => titlesOf(page, PROJ)).toEqual(["Alpha", "Beta", "Gamma"]);
  await expect(btn(rowOf(page, PROJ, "Beta"), "Move down")).toBeFocused();
  await context.close();
});

test("E2E-24: Move down saves in every reorderable list", async ({ browser }) => {
  const lists: { list: string; seed: (base: string) => Promise<void>; label: string; first: string; second: string; third: string; section: string; field: string }[] = [
    { list: "Experience", seed: seedExperience, label: EXP, first: "First", second: "Second", third: "Third", section: "experience", field: "title" },
    { list: "Projects", seed: seedProjects, label: PROJ, first: "Alpha", second: "Beta", third: "Gamma", section: "projects", field: "title" },
    { list: "Certifications", seed: seedCertifications, label: CERT, first: "One", second: "Two", third: "Three", section: "certifications", field: "name" },
    { list: "Tech stack", seed: seedTech, label: TECH, first: "Frontend", second: "Backend", third: "Tools", section: "tech-stack", field: "category" },
  ];
  for (const l of lists) {
    dbReset();
    await l.seed(baseUrlOf());
    const { context, page } = await ownerPage(browser);
    await openSection(page, l.list);
    await expect(rowsOf(page, l.label)).toHaveCount(3);
    await btn(rowOf(page, l.label, l.first), "Move down").click();
    const expected = [l.second, l.first, l.third];
    await expect.poll(() => titlesOf(page, l.label)).toEqual(expected);
    await expect(page.getByText("Order saved")).toBeVisible();
    expect(await storedOrder(l.section, l.field)).toEqual(expected);
    await context.close();
  }
});
