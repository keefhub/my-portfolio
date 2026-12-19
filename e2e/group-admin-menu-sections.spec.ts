import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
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

async function ownerSend(base: string, method: "post" | "delete", url: string, body?: unknown): Promise<{ id?: string; status: number; json: unknown }> {
  return withRequest(base, async (request) => {
    const headers: Record<string, string> = { cookie: await cookieOf(OWNER()) };
    const options: { headers: Record<string, string>; maxRedirects: number; data?: string } = { headers, maxRedirects: 0 };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      options.data = JSON.stringify(body);
    }
    const response = await request[method](url, options);
    const json = (await response.json().catch(() => ({}))) as { id?: string };
    return { id: json.id, status: response.status(), json };
  });
}

async function add(base: string, url: string, body: unknown): Promise<string> {
  const result = await ownerSend(base, "post", url, body);
  expect(result.status).toBe(200);
  return result.id ?? "";
}

const post = (n: number, draft: boolean) => ({
  title: "Post " + n,
  excerpt: "Excerpt",
  date: "2026-01-0" + n,
  slug: "post-" + n,
  tags: draft ? ([] as string[]) : ["notes"],
  draft,
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: "Body",
});

// F-COUNTS: 3 experience, 2 projects, 0 certifications, 4 tech stack categories, 5 posts (2 drafts).
async function seedCounts(base: string): Promise<void> {
  for (const [i, title] of ["Role A", "Role B", "Role C"].entries()) {
    await add(base, "/api/admin/experience/", {
      position: i,
      content: { year: "2020", title, company: "Acme", duration: "1 year", description: "Did the work", details: [] },
    });
  }
  for (const [i, title] of ["Project A", "Project B"].entries()) {
    await add(base, "/api/admin/projects/", {
      position: i,
      content: { title, shortDesc: "", description: [], tech: [], github: "", demo: "" },
    });
  }
  for (const [i, category] of ["Languages", "Frameworks", "Tools", "Cloud"].entries()) {
    await add(base, "/api/admin/tech-stack/", {
      position: i,
      content: { category, tools: [{ name: "Item", icon: "/icons/item.svg" }] },
    });
  }
  for (let n = 1; n <= 5; n += 1) {
    await add(base, "/api/admin/blog-posts/", { content: post(n, n >= 4) });
  }
}

async function openAs(browser: Browser, base: string, claims: Claims | null, width = 1280, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  if (claims) {
    const [name, ...rest] = (await cookieOf(claims)).split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
  }
  const page = await context.newPage();
  await page.goto(PANEL);
  return { context, page };
}


const menuOf = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" }).filter({ visible: true });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const sectionOf = (page: Page, label: string): Locator => page.locator(`section[aria-label="${label}"]`);
const SITE = ["Overview", "Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images"];
const PERSONAL = ["Knowledge base", "Tasks", "Subscriptions"];
const IMAGE_IDS = [1, 2, 3, 4, 5].map((n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-${n === 0 ? 0 : 4}${String(n).repeat(3)}-${String(n).repeat(4)}-${String(n).repeat(12)}.png`);

function seedImages(): void {
  const images = IMAGE_IDS.map((id, i) => ({ id, name: `${"abcde"[i]}.png`, contentType: "image/png", size: 2048 }));
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), images }));
}

async function ownerMenu(browser: Browser, width: number, height: number, seed = true): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  if (seed) {
    await seedCounts(base);
    seedImages();
  }
  const { context, page } = await openAs(browser, base, OWNER(), width, height);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true }).filter({ hasNot: page.locator("nav") }).first()).toBeVisible();
  return { context, page };
}

const headingsOf = (menu: Locator): Promise<string[]> => menu.getByRole("heading", { level: 2 }).evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
const buttonsOf = (list: Locator): Promise<string[]> => list.getByRole("button").evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\d+$|–$/, "").trim()));

async function checkGroups(menu: Locator): Promise<void> {
  await expect.poll(() => headingsOf(menu)).toEqual(["Site content", "Personal"]);
  const site = menu.getByRole("list", { name: "Site content" });
  const personal = menu.getByRole("list", { name: "Personal" });
  await expect.poll(() => buttonsOf(site)).toEqual(SITE);
  await expect.poll(() => buttonsOf(personal)).toEqual(PERSONAL);
  await expect(menu.getByRole("listitem")).toHaveCount(11);
}

async function checkOrder(menu: Locator): Promise<void> {
  const siteHead = await menu.getByRole("heading", { level: 2, name: "Site content" }).boundingBox();
  const siteList = await menu.getByRole("list", { name: "Site content" }).boundingBox();
  const personalHead = await menu.getByRole("heading", { level: 2, name: "Personal" }).boundingBox();
  const lastSite = await menu.getByRole("list", { name: "Site content" }).getByRole("listitem").last().boundingBox();
  expect(siteHead && siteList && personalHead && lastSite).toBeTruthy();
  expect(siteHead!.y).toBeLessThan(siteList!.y);
  expect(personalHead!.y).toBeGreaterThan(lastSite!.y + lastSite!.height - 1);
}

test.beforeEach(() => {
  dbReset();
});

test("E2E-01: the desktop menu is grouped under two headings", async ({ browser }) => {
  const { context, page } = await ownerMenu(browser, 1280, 800);
  const menu = menuOf(page);
  await checkGroups(menu);
  await checkOrder(menu);
  await context.close();
});

test("E2E-02: the phone sheet is grouped and Sign out stays last", async ({ browser }) => {
  const { context, page } = await ownerMenu(browser, 375, 812);
  await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
  const sheet = sheetOf(page);
  await expect(sheet).toBeVisible();
  const nav = sheet.getByRole("navigation", { name: "Admin sections" });
  await checkGroups(nav);
  const signOut = sheet.getByRole("button", { name: "Sign out", exact: true });
  await expect(signOut).toBeVisible();
  await expect
    .poll(async () => {
      const last = await nav.getByRole("list", { name: "Personal" }).getByRole("listitem").last().boundingBox();
      const out = await signOut.boundingBox();
      return !!last && !!out && out.y > last.y + last.height - 1;
    })
    .toBe(true);
  await context.close();
});

test("E2E-03: choosing a row in Personal marks only that row", async ({ browser }) => {
  const { context, page } = await ownerMenu(browser, 1280, 800);
  const menu = menuOf(page);
  await menu.getByRole("list", { name: "Personal" }).getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(sectionOf(page, "Tasks board")).toBeVisible();
  await expect(menu.getByRole("list", { name: "Personal" }).getByRole("button", { name: "Tasks", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(menu.locator("button[aria-current]")).toHaveCount(1);
  await expect(menu.getByRole("button", { name: "Overview", exact: true })).not.toHaveAttribute("aria-current", /.*/);
  await context.close();
});

test("E2E-04: counts stay on their rows in both menus", async ({ browser }) => {
  const { context, page } = await ownerMenu(browser, 1280, 800);
  const menu = menuOf(page);
  const site = menu.getByRole("list", { name: "Site content" });
  await expect(site.locator("#count-experience")).toHaveText("3");
  await expect(site.locator("#count-images")).toHaveText("5");
  const personal = menu.getByRole("list", { name: "Personal" });
  for (const label of PERSONAL) {
    const row = personal.getByRole("listitem").filter({ has: page.getByRole("button", { name: label, exact: true }) });
    await expect(row.locator('[id^="count-"], [id^="sheet-count-"]')).toHaveCount(0);
    expect((await row.textContent())?.trim()).toBe(label);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
  const nav = sheetOf(page).getByRole("navigation", { name: "Admin sections" });
  await expect(nav.getByRole("list", { name: "Site content" }).locator("#sheet-count-experience")).toHaveText("3");
  await expect(nav.getByRole("list", { name: "Site content" }).locator("#sheet-count-images")).toHaveText("5");
  await context.close();
});

test("E2E-05: with unreadable counts the groups still show and work", async ({ browser }) => {
  const base = baseUrlOf();
  await seedCounts(base);
  dbBreak();
  const { context, page } = await openAs(browser, base, OWNER());
  await expect(page.getByRole("alert").filter({ hasText: "The counts could not be loaded." })).toBeVisible();
  const menu = menuOf(page);
  await expect.poll(() => headingsOf(menu)).toEqual(["Site content", "Personal"]);
  await expect(menu.getByRole("list", { name: "Site content" }).getByRole("button")).toHaveCount(8);
  await expect(menu.getByRole("list", { name: "Personal" }).getByRole("button")).toHaveCount(3);
  await menu.getByRole("list", { name: "Personal" }).getByRole("button", { name: "Subscriptions", exact: true }).click();
  // With the database broken the section opens in its load-failed state, which has no section landmark.
  await expect(page.getByRole("heading", { level: 2, name: "Subscriptions", exact: true })).toBeVisible();
  await expect(menu.getByRole("list", { name: "Personal" }).getByRole("button", { name: "Subscriptions", exact: true })).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-06 [guard]: the phone bottom bar is unchanged", async ({ browser }) => {
  const { context, page } = await ownerMenu(browser, 375, 812);
  const bar = page.getByRole("navigation", { name: "Main sections" });
  await expect.poll(() => bar.getByRole("button").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()))).toEqual(["Overview", "Profile", "Posts", "Images", "Menu"]);
  await expect(bar.getByRole("heading")).toHaveCount(0);
  await context.close();
});

test("E2E-07 [guard]: the public pages show no group heading", async ({ page }) => {
  for (const url of ["/", "/blog/"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "Site content" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Personal" })).toHaveCount(0);
    expect(await page.locator("body").innerText()).not.toContain("Site content");
  }
});

test("E2E-08: the sheet's headings are plain text and it fits 375 px", async ({ browser }) => {
  const { context, page } = await ownerMenu(browser, 375, 812);
  await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
  const sheet = sheetOf(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("h2")).toHaveCount(2);
  await expect(sheet.getByRole("button", { name: "Site content" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Personal" })).toHaveCount(0);
  await expect(sheet.getByRole("list", { name: "Site content" })).toHaveCount(1);
  await expect(sheet.getByRole("list", { name: "Personal" })).toHaveCount(1);
  const fits = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="All sections"]');
    return { page: document.documentElement.scrollWidth <= window.innerWidth, dialog: !!dialog && dialog.scrollWidth <= dialog.clientWidth };
  });
  expect(fits).toEqual({ page: true, dialog: true });
  await context.close();
});

test("E2E-09: the heading texts live in sections.ts only", async () => {
  const files = spawnSync("git", ["ls-files", "src"], { encoding: "utf8" }).stdout.split("\n").filter((f) => f !== "");
  const holding = (needle: string): string[] =>
    files.filter((f) => fs.existsSync(f) && fs.readFileSync(f, "utf8").includes(needle));
  expect(holding("Site content")).toEqual(["src/lib/admin/sections.ts"]);
  expect(holding('"Personal"')).toEqual(["src/lib/admin/sections.ts"]);
});
