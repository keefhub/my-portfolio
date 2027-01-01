import fs from "node:fs";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OTHER = (): Claims => ({ sub: "other-1", email: "someone.else@example.com", name: "Someone Else", emailVerified: true });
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

async function apiCall(base: string, method: "get" | "post" | "delete", url: string, claims: Claims | null, body?: unknown): Promise<{ status: number; text: string; json: unknown }> {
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

async function add(base: string, url: string, body: unknown): Promise<string> {
  const result = await apiCall(base, "post", url, OWNER(), body);
  expect(result.status).toBe(200);
  return String((result.json as { id?: unknown }).id ?? "");
}

type Setup = (context: BrowserContext, page: Page) => Promise<void> | void;

async function openAs(browser: Browser, base: string, claims: Claims | null, width = 1280, height = 800, setup?: Setup): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  if (claims) {
    const [name, ...rest] = (await cookieOf(claims)).split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
  }
  const page = await context.newPage();
  if (setup) await setup(context, page);
  await page.goto(PANEL);
  return { context, page };
}

const overviewHeading = (page: Page): Locator => page.getByRole("heading", { level: 2, name: "Overview", exact: true });
const searchField = (page: Page): Locator => page.getByRole("combobox", { name: "Search entries", exact: true });

async function ownerPage(browser: Browser, width = 1280, setup?: Setup): Promise<{ context: BrowserContext; page: Page }> {
  const { context, page } = await openAs(browser, baseUrlOf(), OWNER(), width, 800, setup);
  await expect(overviewHeading(page)).toBeVisible();
  return { context, page };
}

const postOf = (title: string, slug: string, date: string, draft: boolean) => ({
  title,
  excerpt: "Excerpt",
  date,
  slug,
  tags: draft ? [] : ["tagged"],
  draft,
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: "Body",
});

// Fixture M
const FIXTURE_M = { title: "Keeping the last good copy", slug: "keeping-the-last-good-copy", date: "2026-03-10", draft: false };

const menuOf = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const listbox = (page: Page): Locator => page.getByRole("listbox", { name: "Search results", exact: true });
const options = (page: Page): Locator => page.getByRole("option");
// The search index is read in the background after the panel opens; a search finds nothing until that read is in.
async function searchIndexLoaded(page: Page, text: string): Promise<void> {
  await searchField(page).fill(text);
  await expect(options(page).first()).toBeVisible();
  await searchField(page).press("Escape");
  await expect(listbox(page)).toBeHidden();
}
const editHeading = (page: Page): Locator => page.getByRole("heading", { level: 3, name: /^Edit (entry|post)$/ });
const textbox = (page: Page, name: string): Locator => page.getByRole("textbox", { name, exact: true });
const noMatch = (page: Page, text: string): Locator => page.getByText(`No entries match "${text}"`, { exact: true });

const experienceOf = (title: string, company: string) => ({ year: "2022", title, company, duration: "2 years", description: "Did the work", details: [] as string[] });
const projectOf = (title: string, shortDesc = "x", description: string[] = []) => ({ title, shortDesc, description, tech: [] as string[], github: "", demo: "" });

const seedPost = (base: string, title: string, slug: string, date: string, draft: boolean, extra: Record<string, unknown> = {}): Promise<string> =>
  add(base, "/api/admin/blog-posts/", { content: { ...postOf(title, slug, date, draft), ...extra } });
const seedMain = (base: string): Promise<string> => seedPost(base, FIXTURE_M.title, FIXTURE_M.slug, FIXTURE_M.date, FIXTURE_M.draft);
const seedExperience = (base: string, title: string, company: string): Promise<string> =>
  add(base, "/api/admin/experience/", { position: 0, content: experienceOf(title, company) });
const seedProject = (base: string, title: string, shortDesc = "x", description: string[] = [], position = 0): Promise<string> =>
  add(base, "/api/admin/projects/", { position, content: projectOf(title, shortDesc, description) });

async function seedAurora(base: string): Promise<void> {
  await seedExperience(base, "Lead", "Aurora Labs");
  await seedProject(base, "Aurora site");
  await add(base, "/api/admin/certifications/", { position: 0, content: { name: "Aurora Cert", icon: "/badges/a.png", url: "https://example.test/a" } });
  await add(base, "/api/admin/tech-stack/", { position: 0, content: { category: "Aurora Stack", tools: [{ name: "Tool", icon: "/icons/t.svg" }] } });
  await seedPost(base, "Aurora diary", "aurora-diary", "2026-03-05", true);
}

async function seedSeries(base: string, count: number): Promise<void> {
  for (let n = 1; n <= count; n += 1) {
    await seedPost(base, `Series ${n}`, `series-${n}`, `2026-04-${String(20 - n).padStart(2, "0")}`, false);
  }
}

test.beforeEach(() => {
  dbReset();
});


test("E2E-01: the search field is in the top bar of every section and the Search button is hidden at 1280 px", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  const header = page.locator("header").filter({ has: page.getByRole("heading", { level: 1, name: "Admin", exact: true }) });
  await expect(header.getByRole("combobox", { name: "Search entries", exact: true })).toBeVisible();
  await expect(btn(page, "Search")).toBeHidden();
  for (const label of ["Profile", "Posts", "Images"]) {
    await btn(menuOf(page), label).click();
    await expect(header.getByRole("combobox", { name: "Search entries", exact: true })).toBeVisible();
    await expect(btn(page, "Search")).toBeHidden();
  }
  await context.close();
});

test("E2E-02: typing part of a title lists the matching entry with its section, drafts and all", async ({ browser }) => {
  const base = baseUrlOf();
  await seedMain(base);
  await seedPost(base, "Sunrise notes", "sunrise-notes", "2026-03-09", true);
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("last good");
  await expect(listbox(page)).toBeVisible();
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).first()).toContainText("Keeping the last good copy");
  await expect(options(page).first()).toContainText("Posts");
  await expect(searchField(page)).toHaveAttribute("aria-expanded", "true");
  await context.close();
});

test("E2E-03: clicking a result opens that entry's editor and moves focus to its heading", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("last good");
  await options(page).filter({ hasText: "Keeping the last good copy" }).click();
  await expect(editHeading(page)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Edit post" })).toBeFocused();
  await expect(textbox(page, "Title")).toHaveValue("Keeping the last good copy");
  await expect(btn(menuOf(page), "Posts")).toHaveAttribute("aria-current", "page");
  await expect(searchField(page)).toHaveValue("");
  await expect(listbox(page)).toBeHidden();
  await context.close();
});

test("E2E-04: each result shows its section and, for a post, its status", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProject(base, "Greenhouse", "Plain");
  await seedPost(base, "Greenhouse notes", "greenhouse-notes", "2026-03-02", false);
  await seedPost(base, "Greenhouse plan", "greenhouse-plan", "2026-03-01", true);
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("greenhouse");
  await expect(options(page)).toHaveCount(3);
  const first = options(page).nth(0);
  await expect(first).toContainText("Greenhouse");
  await expect(first).toContainText("Projects");
  await expect(first).not.toContainText("Draft");
  await expect(first).not.toContainText("Published");
  for (const [i, title, status] of [[1, "Greenhouse notes", "Published"], [2, "Greenhouse plan", "Draft"]] as const) {
    await expect(options(page).nth(i)).toContainText(title);
    await expect(options(page).nth(i)).toContainText("Posts");
    await expect(options(page).nth(i)).toContainText(status);
  }
  await context.close();
});

test("E2E-05: matching ignores case and surrounding spaces and finds part of a title", async ({ browser }) => {
  await seedExperience(baseUrlOf(), "Software Engineer", "Halden Freight");
  const { context, page } = await ownerPage(browser);
  for (const text of ["HALDEN", "  halden  ", "engineer, hal", "FREIGHT"]) {
    await searchField(page).fill(text);
    await expect(options(page)).toHaveCount(1);
    await expect(options(page).first()).toContainText("Software Engineer, Halden Freight");
    await expect(options(page).first()).toContainText("Experience");
  }
  await context.close();
});

test("E2E-06: the text is matched as one phrase, never as a pattern", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExperience(base, "Software Engineer", "Halden Freight");
  await seedProject(base, "Report (v2)", "x");
  const { context, page } = await ownerPage(browser);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const text of ["freight software", "software freight"]) {
    await searchField(page).fill(text);
    await expect(noMatch(page, text)).toBeVisible();
    await expect(listbox(page)).toBeHidden();
  }
  await searchField(page).fill("(");
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).first()).toContainText("Report (v2)");
  await expect(options(page).first()).toContainText("Projects");
  for (const text of [".*", "Halden  Freight"]) {
    await searchField(page).fill(text);
    await expect(noMatch(page, text)).toBeVisible();
    await expect(listbox(page)).toBeHidden();
  }
  expect(errors).toEqual([]);
  await context.close();
});

test("E2E-07: text that matches nothing says so with the trimmed text", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("zzz");
  await expect(noMatch(page, "zzz")).toBeVisible();
  await expect(options(page)).toHaveCount(0);
  await expect(listbox(page)).toBeHidden();
  await searchField(page).fill("  zzz  ");
  await expect(noMatch(page, "zzz")).toBeVisible();
  await context.close();
});

test("E2E-08: empty or spaces-only text shows nothing", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  const none = async (): Promise<void> => {
    await expect(listbox(page)).toBeHidden();
    for (const text of ["No entries match", "Searching…", "Keep typing to narrow the results"]) {
      await expect(page.getByText(text)).toHaveCount(0);
    }
  };
  await searchField(page).fill("   ");
  await none();
  await searchField(page).fill("last");
  await expect(options(page)).toHaveCount(1);
  await searchField(page).fill("");
  await none();
  await context.close();
});

test("E2E-09: one search covers all five sections in menu order", async ({ browser }) => {
  await seedAurora(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("aurora");
  await expect(options(page)).toHaveCount(5);
  const expected: [string, string][] = [
    ["Lead, Aurora Labs", "Experience"],
    ["Aurora site", "Projects"],
    ["Aurora Cert", "Certifications"],
    ["Aurora Stack", "Tech stack"],
    ["Aurora diary", "Posts"],
  ];
  for (const [i, [title, section]] of expected.entries()) {
    await expect(options(page).nth(i)).toContainText(title);
    await expect(options(page).nth(i)).toContainText(section);
  }
  await context.close();
});

test("E2E-10: only titles are searched, not excerpts, slugs, bodies or descriptions", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPost(base, "Plain post", "nebula-slug", "2026-03-04", false, { excerpt: "nebula excerpt", body: "nebula body" });
  await seedProject(base, "Plain project", "nebula short", ["nebula paragraph"]);
  const { context, page } = await ownerPage(browser);
  for (const text of ["nebula", "nebula-slug", "excerpt"]) {
    await searchField(page).fill(text);
    await expect(noMatch(page, text)).toBeVisible();
    await expect(options(page)).toHaveCount(0);
  }
  await context.close();
});

test("E2E-11: two entries with the same title are told apart by their section", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProject(base, "Atlas");
  await seedPost(base, "Atlas", "atlas", "2026-03-03", false);
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("atlas");
  await expect(options(page)).toHaveCount(2);
  await expect(options(page).nth(0)).toContainText("Atlas");
  await expect(options(page).nth(0)).toContainText("Projects");
  await expect(options(page).nth(1)).toContainText("Atlas");
  await expect(options(page).nth(1)).toContainText("Posts");
  await options(page).filter({ hasText: "Posts" }).click();
  await expect(editHeading(page)).toBeVisible();
  await expect(btn(menuOf(page), "Posts")).toHaveAttribute("aria-current", "page");
  await expect(textbox(page, "Title")).toHaveValue("Atlas");
  await context.close();
});

test("E2E-12: eight matches are all listed with no narrowing message", async ({ browser }) => {
  await seedSeries(baseUrlOf(), 8);
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("series");
  await expect(options(page)).toHaveCount(8);
  await expect(page.getByText("Keep typing to narrow the results")).toHaveCount(0);
  await context.close();
});

test("E2E-13: more than eight matches show the first eight and a hint to narrow", async ({ browser }) => {
  await seedSeries(baseUrlOf(), 9);
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("series");
  await expect(options(page)).toHaveCount(8);
  for (let n = 1; n <= 8; n += 1) await expect(options(page).nth(n - 1)).toContainText(`Series ${n}`);
  await expect(listbox(page)).not.toContainText("Series 9");
  await expect(page.getByText("Keep typing to narrow the results")).toBeVisible();
  await searchField(page).fill("series 9");
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).first()).toContainText("Series 9");
  await expect(page.getByText("Keep typing to narrow the results")).toHaveCount(0);
  await context.close();
});

test("E2E-14: a result of every section opens that section's editor on that entry", async ({ browser }) => {
  await seedAurora(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  const pairs: [string, string, string, string][] = [
    ["lead, aurora", "Title", "Lead", "Experience"],
    ["aurora site", "Title", "Aurora site", "Projects"],
    ["aurora cert", "Name", "Aurora Cert", "Certifications"],
    ["aurora stack", "Category name", "Aurora Stack", "Tech stack"],
    ["aurora diary", "Title", "Aurora diary", "Posts"],
  ];
  for (const [text, field, value, section] of pairs) {
    await searchField(page).fill(text);
    await expect(options(page)).toHaveCount(1);
    await options(page).first().click();
    await expect(editHeading(page)).toBeVisible();
    await expect(textbox(page, field)).toHaveValue(value);
    await expect(btn(menuOf(page), section)).toHaveAttribute("aria-current", "page");
    // The open form window covers the menu with its scrim, so the press itself is sent.
    await btn(menuOf(page), "Overview").dispatchEvent("click");
    await expect(overviewHeading(page)).toBeVisible();
  }
  await context.close();
});

test("E2E-15: the next search reflects a save, a rename and a delete without a reload", async ({ browser }) => {
  const { context, page } = await ownerPage(browser);
  await btn(menuOf(page), "Projects").click();
  await btn(page, "Add entry").click();
  await textbox(page, "Title").fill("Fresh Harbor");
  await btn(page.getByRole("dialog", { name: /^(Add|Edit) (entry|post)$/ }), "Save entry").click();
  await expect(page.getByText("Entry saved")).toBeVisible();
  await searchField(page).fill("fresh harbor");
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).first()).toContainText("Fresh Harbor");
  await expect(options(page).first()).toContainText("Projects");
  const row = page.getByRole("table", { name: "Projects list" }).locator("tbody > tr").filter({ hasText: "Fresh Harbor" });
  await btn(row, "Edit").click();
  await textbox(page, "Title").fill("Renamed Lantern");
  await btn(page.getByRole("dialog", { name: /^(Add|Edit) (entry|post)$/ }), "Save entry").click();
  await expect(page.getByText("Entry saved")).toBeVisible();
  await searchField(page).fill("renamed lantern");
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).first()).toContainText("Renamed Lantern");
  await searchField(page).fill("fresh harbor");
  await expect(noMatch(page, "fresh harbor")).toBeVisible();
  const renamed = page.getByRole("table", { name: "Projects list" }).locator("tbody > tr").filter({ hasText: "Renamed Lantern" });
  await btn(renamed, "Delete").click();
  await btn(page.getByRole("group", { name: "Confirm delete" }), "Confirm delete").click();
  await expect(page.getByText("No projects yet.")).toBeVisible();
  await searchField(page).fill("renamed lantern");
  await expect(noMatch(page, "renamed lantern")).toBeVisible();
  await context.close();
});

test("E2E-17: a search right after opening a section still finds entries while that list reloads", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await searchIndexLoaded(page, "last good");
  await page.route("**/api/admin/blog-posts/", async (route) => {
    if (route.request().method() === "GET") await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await btn(menuOf(page), "Posts").click();
  await searchField(page).fill("last good");
  await expect(options(page)).toHaveCount(1, { timeout: 1500 });
  await expect(options(page).first()).toContainText("Keeping the last good copy");
  await expect(page.getByRole("table", { name: "Posts list" })).toBeVisible();
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).first()).toContainText("Keeping the last good copy");
  await context.close();
});

test("E2E-18: a result whose entry was deleted elsewhere says so and leaves the list usable", async ({ browser }) => {
  const base = baseUrlOf();
  const id = await seedMain(base);
  const { context, page } = await ownerPage(browser);
  await searchIndexLoaded(page, "last good");
  const removed = await apiCall(base, "delete", `/api/admin/blog-posts/?id=${encodeURIComponent(id)}`, OWNER());
  expect(removed.status).toBe(200);
  await searchField(page).fill("last good");
  await options(page).first().click();
  await expect(btn(menuOf(page), "Posts")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("That entry could not be found.")).toBeVisible();
  await expect(editHeading(page)).toHaveCount(0);
  await expect(page.getByText("No posts yet.")).toBeVisible();
  await context.close();
});

test("E2E-19: a section that cannot be read is named and the others are still searched", async ({ browser }) => {
  await seedProject(baseUrlOf(), "Greenhouse");
  const { context, page } = await ownerPage(browser, 1280, async (ctx) => {
    for (const path of ["**/api/admin/experience/", "**/api/admin/tech-stack/"]) {
      await ctx.route(path, (route) => (route.request().method() === "GET" ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue()));
    }
  });
  const line = page.getByText("Some sections could not be searched: Experience, Tech stack");
  await searchField(page).fill("greenhouse");
  await expect(line).toBeVisible();
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).first()).toContainText("Greenhouse");
  await expect(options(page).first()).toContainText("Projects");
  const lineBox = await line.boundingBox();
  const listBox = await listbox(page).boundingBox();
  expect(lineBox).not.toBeNull();
  expect(listBox).not.toBeNull();
  expect(lineBox!.y).toBeLessThan(listBox!.y);
  await searchField(page).fill("zzz");
  await expect(page.getByRole("alert").filter({ hasText: "Some sections could not be searched" })).toBeVisible();
  await expect(page.getByText("No entries match")).toHaveCount(0);
  await context.close();
});

test("E2E-20: while the first read is running the field says it is searching, then lists the match", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await openAs(browser, baseUrlOf(), OWNER(), 1280, 800, async (ctx) => {
    await ctx.route("**/api/admin/experience/", async (route) => {
      if (route.request().method() === "GET") await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.continue();
    });
  });
  await searchField(page).fill("last good");
  await expect(page.getByText("Searching…")).toBeVisible();
  await expect(options(page)).toHaveCount(1);
  await expect(options(page).first()).toContainText("Keeping the last good copy");
  await expect(page.getByText("Searching…")).toHaveCount(0);
  await context.close();
});

test("E2E-21: pressing outside closes the results, keeps the text and focusing the field reopens them", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("last good");
  await expect(listbox(page)).toBeVisible();
  await overviewHeading(page).click({ position: { x: 2, y: 2 } });
  await expect(listbox(page)).toBeHidden();
  await expect(searchField(page)).toHaveValue("last good");
  await searchField(page).click();
  await expect(listbox(page)).toBeVisible();
  await expect(options(page)).toHaveCount(1);
  await context.close();
});

test("E2E-22: a visitor who is not the owner never receives the field, a title or an admin request", async ({ browser }) => {
  const base = baseUrlOf();
  await seedMain(base);
  for (const claims of [null, OTHER()]) {
    const requests: string[] = [];
    const { context, page } = await openAs(browser, base, claims, 1280, 800, (_ctx, p) => {
      p.on("request", (req) => {
        if (new URL(req.url()).pathname.startsWith("/api/admin/")) requests.push(req.url());
      });
    });
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("/");
    await page.waitForTimeout(1000);
    await expect(page.getByRole("combobox")).toHaveCount(0);
    await expect(btn(page, "Search")).toHaveCount(0);
    expect(await page.locator("body").innerText()).not.toContain("Keeping the last good copy");
    expect(requests).toEqual([]);
    await context.close();
  }
  const { context, page } = await ownerPage(browser);
  await expect(searchField(page)).toBeVisible();
  await context.close();
});

test("E2E-23: nothing about a search is stored or put in the address", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await searchField(page).fill("last good");
  await options(page).first().click();
  await expect(editHeading(page)).toBeVisible();
  const state = await page.evaluate(() => {
    const dump = (s: Storage): string[] => Object.keys(s).flatMap((k) => [k, s.getItem(k) ?? ""]);
    return {
      stored: [...dump(window.localStorage), ...dump(window.sessionStorage)],
      cookie: document.cookie,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
    };
  });
  for (const item of state.stored) {
    expect(item).not.toContain("last good");
    expect(item).not.toContain("Keeping");
  }
  expect(state.cookie).not.toContain("last good");
  expect(state.cookie).not.toContain("Keeping");
  expect(state.pathname).toBe(PANEL);
  expect(state.search).toBe("");
  expect(state.hash).toBe("");
  await page.reload();
  await expect(overviewHeading(page)).toBeVisible();
  await expect(searchField(page)).toHaveValue("");
  await context.close();
});

test("E2E-24: searching and opening an entry leaves the public pages free of the search field and of drafts", async ({ browser }) => {
  const base = baseUrlOf();
  await add(base, "/api/admin/blog-posts/", { content: postOf(FIXTURE_M.title, FIXTURE_M.slug, FIXTURE_M.date, FIXTURE_M.draft) });
  await add(base, "/api/admin/blog-posts/", { content: postOf("Greenhouse plan", "greenhouse-plan", "2026-03-01", true) });

  const { context, page } = await ownerPage(browser);
  try {
    const field = searchField(page);
    await field.fill("greenhouse");
    await page.getByRole("option").first().click();
  } finally {
    await context.close();
  }

  for (const path of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const result = await apiCall(base, "get", path, null);
    expect(result.status, path).toBe(200);
    expect(result.text, path).not.toContain("Search entries");
    expect(result.text, path).not.toContain("Greenhouse plan");
  }
});

test("E2E-25: the results use the theme colours in both themes", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  expect(await page.locator("html").getAttribute("data-theme")).not.toBe("dark");
  const read = async (): Promise<{ bg: string; color: string; probeBg: string; probeColor: string; border: string }> => {
    await searchField(page).fill("last good");
    await expect(listbox(page)).toBeVisible();
    return page.evaluate(() => {
      const list = document.querySelector('[role="listbox"]') as HTMLElement;
      const probe = document.createElement("div");
      probe.style.cssText = "background: var(--surface); color: var(--foreground)";
      document.body.appendChild(probe);
      const p = getComputedStyle(probe);
      const l = getComputedStyle(list);
      const out = { bg: l.backgroundColor, color: l.color, probeBg: p.backgroundColor, probeColor: p.color, border: l.borderTopWidth };
      probe.remove();
      return out;
    });
  };
  const light = await read();
  await toTheme(page, "dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const dark = await read();
  for (const r of [light, dark]) {
    expect(r.bg).toBe(r.probeBg);
    expect(r.color).toBe(r.probeColor);
    expect(r.border).toBe("1px");
  }
  expect(light.bg).not.toBe(dark.bg);
  await context.close();
});

test("E2E-26: ListEditor declares one entry-opening prop and every editor passes only that one", () => {
  const dir = "src/app/components/admin/";
  const listSource = fs.readFileSync(dir + "ListEditor.tsx", "utf8");
  const typeMatch = /type\s+ListEditorProps\b[^=]*=\s*\{([\s\S]*?)\n\};/.exec(listSource) ?? /type\s+\w*Props\w*(?:<[^>]*>)?\s*=\s*\{([^]*?\n\};)/.exec(listSource);
  expect(typeMatch).not.toBeNull();
  const propNames = [...(typeMatch?.[1] ?? "").matchAll(/^\s{2}(\w+)\??\s*:/gm)].map((m) => m[1]);
  expect(propNames).toContain("openEntryId");
  const openingLike = /^(open|onOpen|initialOpen|initialEntry|selectedEntry|focusEntry|editEntry|openEntry)/i;
  expect(propNames.filter((n) => openingLike.test(n))).toEqual(["openEntryId"]);

  for (const editor of ["BlogPosts", "Experience", "TechStack", "Projects", "Certifications"]) {
    const source = fs.readFileSync(dir + editor + "Editor.tsx", "utf8");
    const tag = /<ListEditor\b[^>]*?>?\s*[\s\S]*?\n\s*(?:\/>|>)/.exec(source);
    expect(tag, editor + " renders ListEditor").not.toBeNull();
    const start = source.indexOf("<ListEditor");
    const header = source.slice(start, start + 600);
    const attrs = [...header.matchAll(/^\s+(\w+)=\{/gm)].map((m) => m[1]);
    expect(attrs, editor + " passes openEntryId").toContain("openEntryId");
    expect(attrs.filter((n) => openingLike.test(n)), editor + " passes no other opening prop").toEqual(["openEntryId"]);
    expect(/openEntryId=\{\s*props\.openEntryId\s*\}/.test(source), editor + " forwards its openEntryId").toBe(true);
  }
});

async function seedQuarry(base: string): Promise<void> {
  await seedProject(base, "Quarry A", "x", [], 0);
  await seedProject(base, "Quarry B", "x", [], 1);
}

test("E2E-16: typing, arrow keys and Escape make no request to the admin API", async ({ browser }) => {
  const base = baseUrlOf();
  await seedMain(base);
  await seedPost(base, "Quarry A", "quarry-a", "2026-03-08", false);
  await seedPost(base, "Quarry B", "quarry-b", "2026-03-07", false);
  const { context, page } = await ownerPage(browser);
  await searchIndexLoaded(page, "last good");
  const urls: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/admin/")) urls.push(path);
  });
  await searchField(page).fill("last good");
  await searchField(page).press("ArrowDown");
  await searchField(page).fill("quarry");
  await expect(options(page)).toHaveCount(2);
  await searchField(page).press("ArrowDown");
  await searchField(page).press("ArrowUp");
  await searchField(page).press("Escape");
  expect(urls).toHaveLength(0);
  await context.close();
});

test("E2E-27: the slash key focuses the search field, also when a button has focus", async ({ browser }) => {
  const base = baseUrlOf();
  await seedMain(base);
  await seedProject(base, "Quarry A", "x", [], 0);
  const { context, page } = await ownerPage(browser);
  await page.keyboard.press("/");
  await expect(searchField(page)).toBeFocused();
  await btn(menuOf(page), "Projects").click();
  await expect(btn(menuOf(page), "Projects")).toBeFocused();
  await page.keyboard.press("/");
  await expect(searchField(page)).toBeFocused();
  await context.close();
});

test("E2E-28: the slash key is typed normally inside an editor field", async ({ browser }) => {
  const { context, page } = await ownerPage(browser);
  await btn(menuOf(page), "Projects").click();
  await btn(page, "Add entry").click();
  await textbox(page, "Title").click();
  await page.keyboard.press("a");
  await page.keyboard.press("/");
  await page.keyboard.press("b");
  await expect(textbox(page, "Title")).toHaveValue("a/b");
  await expect(searchField(page)).not.toBeFocused();
  await context.close();
});

test("E2E-29: the arrow keys move the highlight and Enter opens the highlighted result", async ({ browser }) => {
  await seedQuarry(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await page.keyboard.press("/");
  await page.keyboard.type("quarry");
  await expect(options(page)).toHaveCount(2);
  const first = options(page).nth(0);
  const second = options(page).nth(1);
  const field = searchField(page);
  await page.keyboard.press("ArrowDown");
  await expect(first).toHaveAttribute("aria-selected", "true");
  await expect(second).toHaveAttribute("aria-selected", "false");
  const firstId = await first.getAttribute("id");
  expect(firstId).toBeTruthy();
  await expect(field).toHaveAttribute("aria-activedescendant", firstId ?? "");
  await page.keyboard.press("ArrowDown");
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(first).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("ArrowDown");
  await expect(second).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await expect(first).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(first).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("Enter");
  await expect(editHeading(page)).toBeVisible();
  await expect(textbox(page, "Title")).toHaveValue("Quarry B");
  await context.close();
});

test("E2E-30: Enter with nothing highlighted opens nothing, and ArrowUp from the first result clears the highlight", async ({ browser }) => {
  await seedQuarry(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await page.keyboard.press("/");
  await page.keyboard.type("quarry");
  await expect(options(page)).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(editHeading(page)).toHaveCount(0);
  await expect(listbox(page)).toBeVisible();
  await expect(options(page)).toHaveCount(2);
  await expect(overviewHeading(page)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(options(page).nth(0)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await expect(options(page).nth(0)).not.toHaveAttribute("aria-selected", "true");
  await expect(options(page).nth(1)).not.toHaveAttribute("aria-selected", "true");
  await expect(searchField(page)).not.toHaveAttribute("aria-activedescendant", /.+/);
  await context.close();
});

test("E2E-31: a result chosen with the keyboard opens, and Escape empties the field and keeps focus there", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser);
  await page.keyboard.press("/");
  await page.keyboard.type("last good");
  await expect(options(page)).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(editHeading(page)).toBeVisible();
  await expect(textbox(page, "Title")).toHaveValue("Keeping the last good copy");
  await btn(menuOf(page), "Overview").focus();
  await btn(menuOf(page), "Overview").dispatchEvent("click");
  await expect(overviewHeading(page)).toBeVisible();
  // The window gives focus back to the field it was opened from; a pointer press on the menu would have left it on the menu button.
  await btn(menuOf(page), "Overview").focus();
  await page.keyboard.press("/");
  await page.keyboard.type("last good");
  await expect(listbox(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(listbox(page)).toBeHidden();
  await expect(searchField(page)).toHaveValue("");
  await expect(searchField(page)).toBeFocused();
  await context.close();
});

test("E2E-32: on a phone the Search button opens a full-width field and choosing a result closes it", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser, 375);
  await expect(searchField(page)).toBeHidden();
  await expect(btn(page, "Search")).toBeVisible();
  await btn(page, "Search").click();
  await expect(searchField(page)).toBeVisible();
  await expect(searchField(page)).toBeFocused();
  const box = await searchField(page).boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(295);
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
  await page.keyboard.type("last good");
  await options(page).filter({ hasText: "Keeping the last good copy" }).click();
  await expect(editHeading(page)).toBeVisible();
  await expect(textbox(page, "Title")).toHaveValue("Keeping the last good copy");
  await expect(searchField(page)).toBeHidden();
  await expect(btn(page, "Publish")).toBeVisible();
  await expect(btn(page, "Menu")).toBeVisible();
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  await context.close();
});

test("E2E-33: a very long title wraps inside the results on a phone", async ({ browser }) => {
  await seedProject(baseUrlOf(), "W".repeat(120));
  const { context, page } = await ownerPage(browser, 375);
  await btn(page, "Search").click();
  await page.keyboard.type("WWW");
  await expect(options(page)).toHaveCount(1);
  const box = await options(page).first().boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
  const own = await options(page).first().evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(own.scroll).toBeLessThanOrEqual(own.client);
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  await context.close();
});

test("E2E-34: on a phone Escape closes the field and returns focus to the Search button, and slash reopens it", async ({ browser }) => {
  await seedMain(baseUrlOf());
  const { context, page } = await ownerPage(browser, 375);
  await btn(page, "Search").click();
  await page.keyboard.type("last");
  await page.keyboard.press("Escape");
  await expect(searchField(page)).toBeHidden();
  await expect(btn(page, "Search")).toBeFocused();
  await btn(page, "Search").click();
  await expect(searchField(page)).toBeVisible();
  await expect(searchField(page)).toHaveValue("");
  await overviewHeading(page).click();
  await page.keyboard.press("/");
  await expect(searchField(page)).toBeVisible();
  await expect(searchField(page)).toBeFocused();
  await context.close();
});

test("E2E-35: the new search files hold no raw colour, storage, request or server import, and no other app file imports them", () => {
  const files = ["src/lib/admin/search.ts", "src/app/components/admin/SearchBar.tsx", "src/app/components/admin/searchBar.module.css"];
  const forbidden: Array<[string, RegExp]> = [
    ["hex colour", /#[0-9a-fA-F]{3,8}\b/],
    ["rgb colour", /\brgba?\(/],
    ["hsl colour", /\bhsla?\(/],
    ["dark variant", /dark:/],
    ["localStorage", /localStorage/],
    ["sessionStorage", /sessionStorage/],
    ["indexedDB", /indexedDB/],
    ["cookie", /document\.cookie/],
    ["fetch call", /fetch\(/],
    ["process.env", /process\.env/],
    ["console", /console\./],
    ["server import", /from "@\/lib\/server/],
    ["auth import", /from "@\/lib\/auth/],
  ];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const [label, pattern] of forbidden) {
      expect(pattern.test(source), `${file} has no ${label}`).toBe(false);
    }
  }

  const excluded = ["src/app/components/admin", "src/app/bright-warm-greenhouse", "src/app/api"];
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = dir + "/" + entry.name;
      if (entry.isDirectory()) return excluded.includes(full) ? [] : walk(full);
      return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
    });
  const others = walk("src/app");
  expect(others.length).toBeGreaterThan(0);
  for (const file of others) {
    const source = fs.readFileSync(file, "utf8");
    expect(source.includes("lib/admin/search"), `${file} does not import lib/admin/search`).toBe(false);
    expect(source.includes("components/admin"), `${file} does not import components/admin`).toBe(false);
  }
});

test("E2E-36: no earlier admin spec lost a test or gained a skip", () => {
  const baselines: Record<string, number> = {
    "cms-entry-lists": 25,
    "cms-panel-shell": 24,
    "cms-reorder-entries": 24,
    "hosting-and-backend-migration-acceptance": 33,
    "owner-edits-profile": 30,
    "owner-google-sign-in": 33,
    "owner-manages-blog-posts": 34,
    "owner-manages-certifications": 33,
    "owner-manages-experience": 28,
    "owner-manages-projects": 29,
    "owner-manages-tech-stack": 33,
    "owner-previews-blog-post": 17,
    "owner-publishes-blog-posts": 22,
    "owner-publishes-certifications": 15,
    "owner-publishes-experience": 17,
    "owner-publishes-posts-to-feeds": 17,
    "owner-publishes-profile": 22,
    "owner-publishes-projects": 16,
    "owner-publishes-tech-stack": 14,
    "owner-uploads-images": 35,
    "public-site-reads-database-acceptance": 19,
    "retire-repo-content": 16,
    "site-smoke": 3,
    "site-survives-database-outage": 11,
  };
  const skipPattern = /test\.(skip|fixme|only)\(|\.skip\(|\.fixme\(/;
  for (const [name, baseline] of Object.entries(baselines)) {
    const source = fs.readFileSync(`e2e/${name}.spec.ts`, "utf8");
    const count = source.split("\n").filter((line) => /^\s*test\(/.test(line)).length;
    expect(count, `${name} keeps at least ${baseline} tests`).toBeGreaterThanOrEqual(baseline);
    expect(skipPattern.test(source), `${name} has no skip, fixme or only`).toBe(false);
  }
});
