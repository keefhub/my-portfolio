import fs from "node:fs";
import path from "node:path";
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
  // The second move's save may still be in flight (the controls are disabled until it ends); wait for it before the next test resets the database.
  await expect(btn(rowOf(page, PROJ, "Alpha"), "Move down")).toBeEnabled();
  await expect.poll(() => storedOrder("projects", "title")).toEqual(["Alpha", "Beta", "Gamma"]);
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

// ---- Phase C: the drag ----

const handleOf = (page: Page, label: string, text: string, entryLabel?: string): Locator =>
  btn(rowOf(page, label, text), "Drag " + (entryLabel ?? text));

async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no bounding box");
  return box;
}
const topOf = async (row: Locator): Promise<number> => (await boxOf(row)).y + 4;
const bottomOf = async (row: Locator): Promise<number> => {
  const b = await boxOf(row);
  return b.y + b.height - 4;
};
const middleOf = async (row: Locator): Promise<number> => {
  const b = await boxOf(row);
  return b.y + b.height / 2;
};

async function grab(page: Page, handle: Locator): Promise<number> {
  await handle.scrollIntoViewIfNeeded({ timeout: 10000 });
  const b = await boxOf(handle);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  return cx;
}

async function drag(page: Page, handle: Locator, targetY: number): Promise<void> {
  const cx = await grab(page, handle);
  await page.mouse.move(cx, targetY, { steps: 12 });
  await page.mouse.up();
}

test("E2E-01: dragging Gamma above Alpha saves the new order", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  await drag(page, handleOf(page, PROJ, "Gamma"), await topOf(rowOf(page, PROJ, "Alpha")));
  await expect.poll(() => titlesOf(page, PROJ)).toEqual(["Gamma", "Alpha", "Beta"]);
  await expect(page.getByText("Order saved")).toBeVisible();
  await context.close();
});

test("E2E-02: a dragged order is still there after a reload", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  await drag(page, handleOf(page, PROJ, "Gamma"), await topOf(rowOf(page, PROJ, "Alpha")));
  await expect(page.getByText("Order saved")).toBeVisible();
  await page.reload();
  await expect(overviewHeading(page)).toBeVisible();
  await openSection(page, "Projects");
  await expect.poll(() => titlesOf(page, PROJ)).toEqual(["Gamma", "Alpha", "Beta"]);
  expect(await storedOrder("projects", "title")).toEqual(["Gamma", "Alpha", "Beta"]);
  await context.close();
});

test("E2E-07: dragging the first category to the end saves in Tech stack", async ({ browser }) => {
  await seedTech(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Tech stack");
  await expect(rowsOf(page, TECH)).toHaveCount(3);
  await drag(page, handleOf(page, TECH, "Frontend"), await bottomOf(rowOf(page, TECH, "Tools")));
  await expect.poll(() => titlesOf(page, TECH)).toEqual(["Backend", "Tools", "Frontend"]);
  await expect(page.getByText("Order saved")).toBeVisible();
  expect(await storedOrder("tech-stack", "category")).toEqual(["Backend", "Tools", "Frontend"]);
  await context.close();
});

test("E2E-08: dragging Beta away and back to its own place changes nothing", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  const cx = await grab(page, handleOf(page, PROJ, "Beta"));
  await page.mouse.move(cx, await topOf(rowOf(page, PROJ, "Alpha")), { steps: 12 });
  await page.mouse.move(cx, await middleOf(rowOf(page, PROJ, "Beta")), { steps: 12 });
  await page.mouse.up();
  await expect(rowOf(page, PROJ, "Beta")).toBeVisible();
  await expect(page.getByText("Saving…")).toHaveCount(0);
  expect(await titlesOf(page, PROJ)).toEqual(["Alpha", "Beta", "Gamma"]);
  await expect(page.getByText("Order saved")).toHaveCount(0);
  await context.close();
});

test("E2E-09: a drop on the row's own place sends no save", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  const patches: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "PATCH") patches.push(req.url());
  });
  await drag(page, handleOf(page, PROJ, "Beta"), await middleOf(rowOf(page, PROJ, "Beta")));
  await btn(rowOf(page, PROJ, "Alpha"), "Edit").click();
  await btn(page, "Cancel").click();
  expect(patches).toHaveLength(0);
  expect(await storedOrder("projects", "title")).toEqual(["Alpha", "Beta", "Gamma"]);
  await context.close();
});

test("E2E-10: a failed drag save shows the alert", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  dbBreak();
  await drag(page, handleOf(page, PROJ, "Gamma"), await topOf(rowOf(page, PROJ, "Alpha")));
  await expect(page.getByRole("alert").filter({ hasText: "The entry could not be moved." })).toBeVisible();
  await expect(page.getByText("Order saved")).toHaveCount(0);
  await context.close();
});

test("E2E-11: after a failed drag the old order is back and stays stored", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  dbBreak();
  await drag(page, handleOf(page, PROJ, "Gamma"), await topOf(rowOf(page, PROJ, "Alpha")));
  await expect(page.getByRole("alert").filter({ hasText: "The entry could not be moved." })).toBeVisible();
  await expect.poll(() => titlesOf(page, PROJ)).toEqual(["Alpha", "Beta", "Gamma"]);
  dbFix();
  await page.reload();
  await expect(overviewHeading(page)).toBeVisible();
  await openSection(page, "Projects");
  await expect.poll(() => titlesOf(page, PROJ)).toEqual(["Alpha", "Beta", "Gamma"]);
  expect(await storedOrder("projects", "title")).toEqual(["Alpha", "Beta", "Gamma"]);
  await context.close();
});

// ---- Public pages (copied from e2e/owner-publishes-projects.spec.ts) ----

const PUBLISH = "/api/admin/publish/";
const PROJECTS_API = "/api/admin/projects/";

async function publish(base: string): Promise<void> {
  await withRequest(base, async (request) => {
    const response = await request.post(PUBLISH, { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ published: true });
  });
}

async function visitorText(base: string): Promise<string> {
  return withRequest(base, async (request) => (await request.get("/")).text());
}

async function waitFor(base: string, text: string): Promise<void> {
  await expect.poll(() => visitorText(base), { timeout: 60000 }).toContain(text);
}

async function blank(base: string): Promise<void> {
  dbReset();
  await publish(base);
  await expect.poll(async () => /<h2[^>]*>Projects<\/h2>/.test(await visitorText(base)), { timeout: 60000 }).toBe(false);
}

async function settle(base: string): Promise<void> {
  await expect.poll(async () => (await visitorText(base)) === (await visitorText(base)), { timeout: 60000 }).toBe(true);
}

async function seedCertification(base: string): Promise<void> {
  await withRequest(base, async (request) => {
    const cert = await request.post("/api/admin/certifications/", {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify({ position: 0, content: { name: "Professional Scrum Developer", icon: "/certs/scrum.png", url: "https://www.credly.com/badges/example/public_url" } }),
      maxRedirects: 0,
    });
    expect(cert.status()).toBe(200);
  });
}

type ProjectContent = { title: string; shortDesc: string; description: string[]; tech: string[]; github: string; demo: string };

async function addProject(base: string, content: ProjectContent, position: number): Promise<string> {
  return withRequest(base, async (request) => {
    const response = await request.post(PROJECTS_API, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify({ position, content }),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
    return ((await response.json()) as { id: string }).id;
  });
}

const frontTitles = async (page: Page): Promise<string[]> =>
  (await page.locator('section#projects ul[aria-label="Project cards"] > li > h3').allInnerTexts()).map((t) => t.trim());

const ALPHA: ProjectContent = { title: "Alpha", shortDesc: "Alpha summary", description: ["Alpha paragraph."], tech: ["TypeScript"], github: "https://github.com/example/alpha", demo: "" };
const BETA: ProjectContent = { title: "Beta", shortDesc: "Beta summary", description: ["Beta paragraph."], tech: ["Go"], github: "", demo: "" };
const GAMMA: ProjectContent = { title: "Gamma", shortDesc: "Gamma summary", description: ["Gamma one.", "Gamma two."], tech: ["Rust", "SQL"], github: "", demo: "https://gamma.example.com" };

async function seedPublishedProjects(base: string): Promise<void> {
  await blank(base);
  await addProject(base, ALPHA, 0);
  await addProject(base, BETA, 1);
  await addProject(base, GAMMA, 2);
  await seedCertification(base);
  await publish(base);
  await waitFor(base, "Gamma summary");
  await settle(base);
}

async function dragGammaToTop(page: Page): Promise<void> {
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  await drag(page, handleOf(page, PROJ, "Gamma"), await topOf(rowOf(page, PROJ, "Alpha")));
  await expect(page.getByText("Order saved")).toBeVisible();
}

test("E2E-13: a dragged order does not reach visitors before Publish", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPublishedProjects(base);
  const { context, page } = await ownerPage(browser);
  await dragGammaToTop(page);
  for (let i = 0; i < 2; i++) {
    const text = await visitorText(base);
    const a = text.indexOf("Alpha summary");
    const b = text.indexOf("Beta summary");
    const g = text.indexOf("Gamma summary");
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(g);
  }
  await context.close();
  await blank(base);
});

test("E2E-14: a dragged order reaches visitors after Publish", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPublishedProjects(base);
  const { context, page } = await ownerPage(browser);
  await dragGammaToTop(page);
  await btn(page, "Publish").click();
  await expect
    .poll(
      async () => {
        const text = await visitorText(base);
        const g = text.indexOf("Gamma summary");
        return g >= 0 && g < text.indexOf("Alpha summary");
      },
      { timeout: 60000 },
    )
    .toBe(true);
  const fresh = await browser.newContext({ baseURL: base });
  const front = await fresh.newPage();
  await front.goto("/");
  await expect.poll(() => frontTitles(front), { timeout: 60000 }).toEqual(["Gamma", "Alpha", "Beta"]);
  await fresh.close();
  await context.close();
  await blank(base);
});

test("E2E-15: the drag shows the dragged row and the landing line", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  const alpha = rowOf(page, PROJ, "Alpha");
  const beta = rowOf(page, PROJ, "Beta");
  const gamma = rowOf(page, PROJ, "Gamma");
  const cx = await grab(page, handleOf(page, PROJ, "Gamma"));
  await page.mouse.move(cx, await topOf(alpha), { steps: 12 });
  await expect(gamma).toHaveAttribute("data-dragging", "true");
  await expect(alpha).toHaveAttribute("data-drop", "before");
  await expect(beta).not.toHaveAttribute("data-drop", /.*/);
  await expect(gamma).not.toHaveAttribute("data-drop", /.*/);
  await page.mouse.move(cx, await middleOf(gamma), { steps: 12 });
  await expect(page.locator("[data-drop]")).toHaveCount(0);
  await expect(gamma).toHaveAttribute("data-dragging", "true");
  await page.mouse.move(cx, await bottomOf(gamma), { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("[data-dragging]")).toHaveCount(0);
  await expect(page.locator("[data-drop]")).toHaveCount(0);
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  expect(await titlesOf(page, PROJ)).toEqual(["Alpha", "Beta", "Gamma"]);

  const cx2 = await grab(page, handleOf(page, PROJ, "Alpha"));
  await page.mouse.move(cx2, await bottomOf(gamma), { steps: 12 });
  await expect(gamma).toHaveAttribute("data-drop", "after");
  await page.mouse.up();
  await expect.poll(() => titlesOf(page, PROJ)).toEqual(["Beta", "Gamma", "Alpha"]);
  // The save is still in flight here; the next test resets the stand-in database, which a late write would bring back.
  await expect.poll(() => storedOrder("projects", "title")).toEqual(["Beta", "Gamma", "Alpha"]);
  await context.close();
});

test("E2E-19: no handle and no move controls on lists that cannot be reordered", async ({ browser }) => {
  const base = baseUrlOf();
  const none = async (page: Page): Promise<void> => {
    await expect(page.getByRole("button", { name: /^Drag / })).toHaveCount(0);
    await expect(btn(page, "Move up")).toHaveCount(0);
    await expect(btn(page, "Move down")).toHaveCount(0);
  };
  await add(base, "/api/admin/projects/", {
    position: 0,
    content: { title: "Solo", shortDesc: "", description: [], tech: [], github: "", demo: "" },
  });
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowOf(page, PROJ, "Solo")).toBeVisible();
  await none(page);

  dbReset();
  await page.reload();
  await expect(overviewHeading(page)).toBeVisible();
  await openSection(page, "Projects");
  await expect(page.getByText("No projects yet.")).toBeVisible();
  await none(page);

  for (const [i, [title, slug, date]] of [
    ["Alpha Post", "alpha-post", "2026-02-10"],
    ["Beta Post", "beta-post", "2026-02-09"],
  ].entries()) {
    void i;
    await add(base, "/api/admin/blog-posts/", {
      content: { title, excerpt: "Excerpt", date, slug, tags: [], draft: false, featured: false, coverImage: "", coverAlt: "", body: "Body" },
    });
  }
  await page.reload();
  await expect(overviewHeading(page)).toBeVisible();
  await openSection(page, "Posts");
  await expect(tableOf(page, "Blog posts list")).toBeVisible();
  await expect(rowsOf(page, "Blog posts list")).toHaveCount(2);
  await none(page);

  await openSection(page, "Profile");
  await expect(page.getByRole("heading", { level: 2, name: "Profile", exact: true })).toBeVisible();
  await none(page);

  await openSection(page, "Images");
  await expect(page.getByRole("heading", { level: 2, name: "Images", exact: true })).toBeVisible();
  await none(page);
  await context.close();
});

test("E2E-20: each row has one handle outside the tab order", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  for (const x of ["Alpha", "Beta", "Gamma"]) {
    await expect(handleOf(page, PROJ, x)).toHaveCount(1);
    await expect(handleOf(page, PROJ, x)).toHaveAttribute("tabindex", "-1");
  }
  await btn(rowOf(page, PROJ, "Alpha"), "Delete").focus();
  await page.keyboard.press("Tab");
  await expect(btn(rowOf(page, PROJ, "Beta"), "Edit")).toBeFocused();
  await context.close();
});

test("E2E-22: handles and move controls are disabled while a drag save is running", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  let held: (() => Promise<void>) | null = null;
  await page.route("**/api/admin/projects/", async (route) => {
    if (route.request().method() === "PATCH") {
      held = () => route.continue();
      return;
    }
    await route.continue();
  });
  await drag(page, handleOf(page, PROJ, "Gamma"), await topOf(rowOf(page, PROJ, "Alpha")));
  await expect.poll(() => held !== null).toBe(true);
  await expect(page.getByRole("status").filter({ hasText: "Saving…" })).toBeVisible();
  const handles = await page.getByRole("button", { name: /^Drag / }).all();
  expect(handles.length).toBeGreaterThan(0);
  for (const h of handles) await expect(h).toBeDisabled();
  for (const name of ["Move up", "Move down"]) {
    const controls = await btn(page, name).all();
    expect(controls.length).toBeGreaterThan(0);
    for (const c of controls) await expect(c).toBeDisabled();
  }
  await (held as unknown as () => Promise<void>)();
  await expect(page.getByText("Order saved")).toBeVisible();
  expect(await titlesOf(page, PROJ)).toEqual(["Gamma", "Alpha", "Beta"]);
  await context.close();
});

test("E2E-23: public pages carry no drag code and no drag library is installed", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjects(base);

  const addresses = async (page: Page): Promise<string[]> =>
    page.evaluate(() => {
      const out: string[] = [];
      document.querySelectorAll("script[src]").forEach((el) => out.push((el as HTMLScriptElement).src));
      document.querySelectorAll('link[rel="stylesheet"][href]').forEach((el) => out.push((el as HTMLLinkElement).href));
      return out;
    });
  const sameOrigin = (urls: string[]): string[] => urls.filter((u) => u.startsWith(base));

  const { context, page } = await ownerPage(browser);
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  const panelSheets = sameOrigin(await addresses(page)).filter((u) => u.endsWith(".css") || u.includes(".css"));
  let panelCss = "";
  await withRequest(base, async (request) => {
    for (const u of panelSheets) panelCss += await (await request.get(u)).text();
  });
  expect(panelCss).toContain("dragHandle");
  await context.close();

  const pub = await browser.newContext({ baseURL: base });
  const front = await pub.newPage();
  const seen = new Set<string>();
  for (const url of ["/", "/blog/"]) {
    await front.goto(url);
    for (const u of sameOrigin(await addresses(front))) seen.add(u);
  }
  await withRequest(base, async (request) => {
    for (const u of seen) {
      const body = await (await request.get(u)).text();
      expect(body, u).not.toContain("dragHandle");
      expect(body, u).not.toContain("Drag to reorder");
      expect(body, u).not.toContain("The entry could not be moved.");
    }
  });
  await pub.close();

  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  expect(names.filter((n) => /dnd|drag|sortable|reorder/i.test(n)).sort()).toEqual(["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities"]);
});

// ---- Step 4: touch and phone rules for the handle ----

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

test("E2E-16: a touch drag reorders entries on a phone", async ({ browser }) => {
  await seedExperience(baseUrlOf());
  const { context, page } = await openAs(browser, baseUrlOf(), OWNER(), 375, 1400, { hasTouch: true });
  await expect(overviewHeading(page)).toBeVisible();
  await openSectionPhone(page, "Experience");
  await expect(rowsOf(page, EXP)).toHaveCount(3);
  const handle = handleOf(page, EXP, "Third", "Third at Acme");
  await handle.scrollIntoViewIfNeeded({ timeout: 10000 });
  const b = await boxOf(handle);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const targetY = await topOf(rowOf(page, EXP, "First"));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx, y: cy }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: cx, y: cy + ((targetY - cy) * i) / 12 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => titlesOf(page, EXP)).toEqual(["Third", "First", "Second"]);
  await expect(page.getByText("Order saved")).toBeVisible();
  expect(await storedOrder("experience", "title")).toEqual(["Third", "First", "Second"]);
  await context.close();
});

test("E2E-17: dragging on a phone never scrolls sideways and the handle is touch-sized", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const { context, page } = await openAs(browser, baseUrlOf(), OWNER(), 375, 1400, { hasTouch: false });
  await expect(overviewHeading(page)).toBeVisible();
  await openSectionPhone(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  const widths = (): Promise<{ doc: number; body: number }> =>
    page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  const cx = await grab(page, handleOf(page, PROJ, "Gamma"));
  await page.mouse.move(cx, await topOf(rowOf(page, PROJ, "Alpha")), { steps: 12 });
  const held = await widths();
  expect(held.doc).toBeLessThanOrEqual(375);
  expect(held.body).toBeLessThanOrEqual(375);
  await page.mouse.up();
  await expect(page.getByText("Order saved")).toBeVisible();
  const after = await widths();
  expect(after.doc).toBeLessThanOrEqual(375);
  expect(after.body).toBeLessThanOrEqual(375);
  const beta = handleOf(page, PROJ, "Beta");
  const box = await boxOf(beta);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  const style = await beta.evaluate((el) => {
    const s = getComputedStyle(el);
    return { touchAction: s.touchAction, userSelect: s.userSelect };
  });
  expect(style.touchAction).toBe("none");
  expect(style.userSelect).toBe("none");
  await context.close();
});

test("E2E-21: the handle is readable in both themes and keyboard focus stays visible", async ({ browser }) => {
  await seedProjects(baseUrlOf());
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "light" });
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
  await openSection(page, "Projects");
  await expect(rowsOf(page, PROJ)).toHaveCount(3);
  for (const theme of ["light", "dark"]) {
    if (theme === "dark") await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await btn(rowOf(page, PROJ, "Alpha"), "Edit").focus();
    await page.keyboard.press("Tab");
    const down = btn(rowOf(page, PROJ, "Alpha"), "Move down");
    await expect(down, theme).toBeFocused();
    const outline = await down.evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
    });
    expect(outline.style, theme).not.toBe("none");
    expect(outline.width, theme).toBeGreaterThanOrEqual(2);
    const handle = handleOf(page, PROJ, "Alpha");
    expect(await contrastOf(handle), theme).toBeGreaterThanOrEqual(3);
    expect(await handle.evaluate((el) => getComputedStyle(el).cursor), theme).toBe("grab");
  }
  await context.close();
});
