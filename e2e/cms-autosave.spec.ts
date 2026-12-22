import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Named waits for negative assertions (used by later Steps).
export const BEFORE_DUE = 1200;
export const AFTER_DUE = 3500;
export const LATER = 2500;

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const ROOT = process.cwd();
const FILES = {
  state: "src/lib/admin/saveState.ts",
  hook: "src/app/components/admin/useAutosave.ts",
};
const OLD_BACKEND = "fire" + "base";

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

function dbRestore(): void {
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

async function apiCall(base: string, method: "get" | "post" | "put" | "delete", url: string, claims: Claims | null, body?: unknown): Promise<{ status: number; text: string; json: unknown }> {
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

const seedProjA = (base: string) =>
  add(base, "/api/admin/projects/", { position: 0, content: { title: "Alpha", shortDesc: "First", description: [], tech: [], github: "", demo: "" } });
const seedCert = (base: string) =>
  add(base, "/api/admin/certifications/", { position: 0, content: { name: "Cloud Practitioner", icon: "/badges/cloud.png", url: "https://example.test/cloud" } });
const seedExp = (base: string) =>
  add(base, "/api/admin/experience/", { position: 0, content: { year: "2022", title: "Engineer", company: "Acme", duration: "2 years", description: "Built things", details: [] } });
const seedTech = (base: string) =>
  add(base, "/api/admin/tech-stack/", { position: 0, content: { category: "Languages", tools: [{ name: "Go", icon: "/icons/go.svg" }] } });
const postBody = (title: string, slug: string, date: string, draft: boolean) => ({
  content: { title, excerpt: "Excerpt", date, slug, tags: draft ? [] : ["tagged"], draft, featured: false, coverImage: "", coverAlt: "", body: "Body" },
});
const seedPost = (base: string) => add(base, "/api/admin/blog-posts/", postBody("Hello world", "hello-world", "2026-03-01", false));
const seedDraft = (base: string) => add(base, "/api/admin/blog-posts/", postBody("Hello world", "hello-world", "2026-03-01", true));
const seedOther = (base: string) => add(base, "/api/admin/blog-posts/", postBody("Second post", "second-post", "2026-03-02", false));

async function ownerPage(browser: Browser, width = 1280, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  return { context, page };
}

const Nav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const Bar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const Sheet = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const Saved = (page: Page): Locator => page.getByText("Saved", { exact: true });
const Unsaved = (page: Page): Locator => page.getByText("Unsaved changes", { exact: true });
const Prompt = (page: Page): Locator => page.getByRole("alertdialog", { name: "Leave without saving?" });
const Stay = (page: Page): Locator => Prompt(page).getByRole("button", { name: "Stay", exact: true });
const Leave = (page: Page): Locator => Prompt(page).getByRole("button", { name: "Leave without saving", exact: true });
const Row = (page: Page, text: string): Locator => page.locator("tbody > tr").filter({ hasText: text });
const Edit = (row: Locator): Locator => row.getByRole("button", { name: "Edit", exact: true });
const Title = (page: Page): Locator => page.getByRole("textbox", { name: "Title", exact: true });
const Heading = (page: Page, level: number, name: string): Locator => page.getByRole("heading", { level, name, exact: true });
const Button = (page: Page, name: string): Locator => page.getByRole("button", { name, exact: true });

const Win = (page: Page): Locator => page.getByRole("dialog", { name: /^(Add|Edit) (entry|post)$/ });
const WinButton = (page: Page, name: string): Locator => Win(page).getByRole("button", { name, exact: true });
// An open form window covers the page with its scrim, so a real pointer cannot reach what is behind it; the press itself is sent.
async function Press(page: Page, target: Locator): Promise<void> {
  if ((await Win(page).count()) > 0) {
    await target.focus();
    await target.dispatchEvent("click");
  } else {
    await target.click();
  }
}

async function Go(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 1000) {
    await Press(page, Nav(page).getByRole("button", { name, exact: true }));
  } else {
    await Press(page, Bar(page).getByRole("button", { name: "Menu", exact: true }));
    await Press(page, Sheet(page).getByRole("button", { name, exact: true }));
  }
}

type Write = { method: string; path: string; query: string; body: string };

function recordWrites(page: Page): Write[] {
  const writes: Write[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/") || request.method() === "GET") return;
    writes.push({ method: request.method(), path: url.pathname, query: url.search, body: request.postData() ?? "" });
  });
  return writes;
}

async function holdPut(page: Page, pattern: RegExp, ms = 1500): Promise<void> {
  await page.route(pattern, async (route) => {
    if (route.request().method() === "PUT") {
      await new Promise((resolve) => setTimeout(resolve, ms));
      await route.continue();
    } else {
      await route.fallback();
    }
  });
}

const titleOf = (write: Write): unknown => (JSON.parse(write.body) as { content: { title: string } }).content.title;

type OwnerEntry = { id: string; content: Record<string, unknown> };
async function ownerList(base: string, url: string): Promise<OwnerEntry[]> {
  const result = await apiCall(base, "get", url, OWNER());
  expect(result.status).toBe(200);
  const json = result.json as { entries?: OwnerEntry[] } | OwnerEntry[];
  return Array.isArray(json) ? json : (json.entries ?? []);
}

const PROJECTS = /\/api\/admin\/projects\/\?id=/;
const PUBLISHED_NOTE = "Published.";

async function ownerPublish(base: string): Promise<void> {
  const result = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(result.status).toBe(200);
  expect((result.json as { published?: boolean }).published).toBe(true);
}

async function freshGet(base: string, url: string): Promise<{ status: number; text: string }> {
  return withRequest(base, async (request) => {
    const response = await request.get(url, { headers: { "cache-control": "no-cache" }, maxRedirects: 0 });
    return { status: response.status(), text: await response.text() };
  });
}

async function pollGet(base: string, url: string, needle: string): Promise<void> {
  await expect.poll(async () => (await freshGet(base, url)).text.includes(needle), { timeout: 60000 }).toBe(true);
}

async function projectsSection(browser: Browser): Promise<string> {
  const context = await browser.newContext({ baseURL: baseUrlOf() });
  try {
    const page = await context.newPage();
    await page.goto("/");
    const section = page.locator("section#projects");
    if ((await section.count()) === 0) return "";
    return (await section.textContent({ timeout: 5000 })) ?? "";
  } finally {
    await context.close();
  }
}

test.beforeEach(() => {
  dbReset();
});

test("E2E-18: the wait constant and the hook are plain, client-only and used by no public file", async () => {
  const read = (rel: string): string => {
    const full = path.join(ROOT, rel);
    expect(fs.existsSync(full), rel + " must exist").toBe(true);
    return fs.readFileSync(full, "utf8");
  };
  const state = read(FILES.state);
  const hook = read(FILES.hook);

  expect(state).toContain("export const AUTOSAVE_DELAY_MS = 2000;");

  expect(hook.startsWith('"use client"')).toBe(true);
  for (const word of ["useAutosave", "AUTOSAVE_DELAY_MS", "setTimeout", "clearTimeout"]) {
    expect(hook, FILES.hook + " must contain " + word).toContain(word);
  }
  expect(hook).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  for (const word of ["rgb(", "rgba(", "hsl(", "oklch(", "dark:", "<img", "console.", "process.env", "fetch(", "localStorage", "sessionStorage", "indexedDB", "document.cookie"]) {
    expect(hook.includes(word), FILES.hook + " must not contain " + word).toBe(false);
  }
  const lower = hook.toLowerCase();
  for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only", OLD_BACKEND]) {
    expect(lower.includes(word), FILES.hook + " must not contain " + word).toBe(false);
  }

  const grep = spawnSync(
    "git",
    ["grep", "-n", "-E", "useAutosave|AUTOSAVE_DELAY_MS", "--", "src", ":!src/app/components/admin", ":!src/lib/admin"],
    { cwd: ROOT, encoding: "utf8" },
  );
  expect(grep.stdout).toBe("");
  expect(grep.status).toBe(1);
});

test("E2E-01: an edited existing entry is stored by itself two seconds after the last change, and the form stays open", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser, 1280, 800);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const writes = recordWrites(page);
  await Title(page).fill("Alpha 2");
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  await expect(Unsaved(page)).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("PUT");
  expect(writes[0].path).toBe("/api/admin/projects/");
  expect(writes[0].query.startsWith("?id=")).toBe(true);
  expect(titleOf(writes[0])).toBe("Alpha 2");
  await expect(page.getByRole("heading", { level: 3, name: "Edit entry", exact: true })).toBeVisible();
  await expect(Title(page)).toHaveValue("Alpha 2");
  const entries = await ownerList(base, "/api/admin/projects/");
  expect(entries).toHaveLength(1);
  expect(entries[0].content.title).toBe("Alpha 2");
  await WinButton(page, "Cancel").click();
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Heading(page, 2, "Projects")).toBeVisible();
  await expect(Row(page, "Alpha 2")).toHaveCount(1);
  await context.close();
});

test("E2E-03: autosaving a draft post keeps it a draft and never publishes it", async ({ browser }) => {
  const base = baseUrlOf();
  await seedDraft(base);
  await add(base, "/api/admin/blog-posts/", postBody("Companion post", "companion-post", "2026-03-03", false));
  await ownerPublish(base);
  await pollGet(base, "/blog/", "Companion post");
  const { context, page } = await ownerPage(browser);
  await Go(page, "Posts");
  await Edit(Row(page, "Hello world")).click();
  const writes = recordWrites(page);
  await Title(page).fill("Hello again");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  await expect(page.getByLabel("Status", { exact: true })).toHaveValue("Draft");
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("PUT");
  expect(writes[0].path).toBe("/api/admin/blog-posts/");
  expect(writes[0].query).toBe("?id=hello-world");
  const sent = JSON.parse(writes[0].body) as { content: { title: string; slug: string; draft: boolean } };
  expect(sent.content.title).toBe("Hello again");
  expect(sent.content.slug).toBe("hello-world");
  expect(sent.content.draft).toBe(true);
  await WinButton(page, "Cancel").click();
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Row(page, "Hello again").getByText("Draft", { exact: true })).toHaveCount(1);
  const stored = await ownerList(base, "/api/admin/blog-posts/");
  const post = stored.find((entry) => entry.content.slug === "hello-world");
  expect(post?.content.draft).toBe(true);
  await seedOther(base);
  await ownerPublish(base);
  await pollGet(base, "/blog/", "Second post");
  const blog = (await freshGet(base, "/blog/")).text;
  expect(blog).not.toContain("Hello again");
  expect(blog).not.toContain("Hello world");
  await pollGet(base, "/rss.xml", "Second post");
  const rss = (await freshGet(base, "/rss.xml")).text;
  expect(rss).not.toContain("Hello again");
  expect(rss).not.toContain("hello-world");
  await pollGet(base, "/sitemap.xml", "second-post");
  expect((await freshGet(base, "/sitemap.xml")).text).not.toContain("hello-world");
  expect((await freshGet(base, "/blog/hello-world/")).status).toBe(404);
  await context.close();
});

test("E2E-04: a refused autosave shows the field message, sends nothing and never retries", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const writes = recordWrites(page);
  await Title(page).fill("");
  const message = page.getByText("Title is required", { exact: true });
  await expect(message).toBeVisible({ timeout: 10000 });
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toHaveCount(0);
  await page.waitForTimeout(AFTER_DUE);
  expect(writes).toHaveLength(0);
  await expect(message).toBeVisible();
  expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha");
  await WinButton(page, "Cancel").click();
  await expect(Prompt(page)).toBeVisible();
  await Leave(page).click();
  await expect(Heading(page, 2, "Projects")).toBeVisible();
  await expect(Row(page, "Alpha")).toHaveCount(1);
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("");
  await expect(message).toBeVisible({ timeout: 10000 });
  await Title(page).fill("Alpha 3");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  await expect(message).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("PUT");
  expect(titleOf(writes[0])).toBe("Alpha 3");
  await context.close();
});

test("E2E-05: a new entry is not autosaved; Save creates it and the next edit of it is", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Button(page, "Add entry").click();
  const writes = recordWrites(page);
  await Title(page).fill("Beta");
  await page.waitForTimeout(AFTER_DUE);
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toHaveCount(0);
  expect(writes).toHaveLength(0);
  const before = await ownerList(base, "/api/admin/projects/");
  expect(before.map((entry) => entry.content.title)).toEqual(["Alpha"]);
  await WinButton(page, "Save entry").click();
  await expect(page.getByRole("status").filter({ hasText: "Entry saved" })).toBeVisible();
  await expect(Row(page, "Beta")).toHaveCount(1);
  await Edit(Row(page, "Beta")).click();
  await Title(page).fill("Beta 2");
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  expect(writes).toHaveLength(2);
  expect(writes[0].method).toBe("POST");
  expect(writes[0].path).toBe("/api/admin/projects/");
  expect(writes[1].method).toBe("PUT");
  expect(writes[1].path).toBe("/api/admin/projects/");
  expect(writes[1].query.startsWith("?id=")).toBe(true);
  expect(titleOf(writes[1])).toBe("Beta 2");
  await WinButton(page, "Cancel").click();
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Row(page, "Beta 2")).toHaveCount(1);
  await context.close();
});

test("E2E-06: a failed autosave shows the failure sentence, keeps the text, never retries by itself and a later change tries again", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  dbBreak();
  const writes = recordWrites(page);
  await Title(page).fill("Alpha 2");
  const failure = page.getByRole("alert").filter({ hasText: "The entry could not be saved" });
  await expect(failure).toBeVisible({ timeout: 10000 });
  await expect(Unsaved(page)).toBeVisible();
  await expect(Title(page)).toHaveValue("Alpha 2");
  expect(writes).toHaveLength(1);
  await page.waitForTimeout(AFTER_DUE);
  expect(writes).toHaveLength(1);
  await Title(page).pressSequentially("x");
  await expect.poll(() => writes.length, { timeout: 10000 }).toBe(2);
  await expect(Title(page)).toHaveValue("Alpha 2x");
  await Go(page, "Certifications");
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Title(page)).toHaveValue("Alpha 2x");
  dbRestore();
  await WinButton(page, "Save entry").click();
  await expect(page.getByRole("status").filter({ hasText: "Entry saved" })).toBeVisible();
  expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha 2x");
  await context.close();
});

test("E2E-07: an autosave changes the panel's copy only; the public page changes after Publish", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await ownerPublish(base);
  await expect.poll(async () => (await projectsSection(browser)).includes("Alpha"), { timeout: 60000 }).toBe(true);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha 2");
  const read1 = await projectsSection(browser);
  expect(read1).toContain("Alpha");
  expect(read1).not.toContain("Alpha 2");
  await page.waitForTimeout(LATER);
  const read2 = await projectsSection(browser);
  expect(read2).toContain("Alpha");
  expect(read2).not.toContain("Alpha 2");
  await Press(page, Button(page, "Publish"));
  await expect(page.getByRole("status").filter({ hasText: PUBLISHED_NOTE })).toBeVisible({ timeout: 10000 });
  await expect.poll(async () => (await projectsSection(browser)).includes("Alpha 2"), { timeout: 60000 }).toBe(true);
  await context.close();
});

test("E2E-08: every change restarts the wait and the stored content is the trimmed one", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const writes = recordWrites(page);
  await Title(page).fill("Alpha 2");
  await page.waitForTimeout(BEFORE_DUE);
  await Title(page).fill("Alpha 23 ");
  await page.waitForTimeout(BEFORE_DUE);
  expect(writes).toHaveLength(0);
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("PUT");
  expect(titleOf(writes[0])).toBe("Alpha 23");
  await expect(Title(page)).toHaveValue("Alpha 23 ");
  await page.waitForTimeout(LATER);
  expect(writes).toHaveLength(1);
  expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha 23");
  await context.close();
});

test("E2E-09: changing the form back to what is stored sends nothing", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const writes = recordWrites(page);
  await Title(page).fill("Alpha 2");
  await Title(page).fill("Alpha");
  await expect(Saved(page)).toBeVisible();
  await expect(Unsaved(page)).toHaveCount(0);
  await page.waitForTimeout(AFTER_DUE);
  expect(writes).toHaveLength(0);
  expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha");
  await WinButton(page, "Cancel").click();
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Row(page, "Alpha")).toHaveCount(1);
  await context.close();
});

test("E2E-10: Save cancels a pending autosave and waits for one in flight, so one request is sent", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  {
    const { context, page } = await ownerPage(browser);
    await Go(page, "Projects");
    await Edit(Row(page, "Alpha")).click();
    const writes = recordWrites(page);
    await Title(page).fill("Alpha 2");
    await WinButton(page, "Save entry").click();
    await expect(page.getByRole("status").filter({ hasText: "Entry saved" })).toBeVisible();
    await expect(Row(page, "Alpha 2")).toHaveCount(1);
    await page.waitForTimeout(AFTER_DUE);
    expect(writes).toHaveLength(1);
    await context.close();
  }
  dbReset();
  await seedProjA(base);
  {
    const { context, page } = await ownerPage(browser);
    await holdPut(page, PROJECTS);
    await Go(page, "Projects");
    await Edit(Row(page, "Alpha")).click();
    const writes = recordWrites(page);
    await Title(page).fill("Alpha 2");
    await page.waitForRequest((request) => request.method() === "PUT", { timeout: 10000 });
    await WinButton(page, "Save entry").click();
    await expect(page.getByRole("status").filter({ hasText: "Entry saved" })).toBeVisible({ timeout: 10000 });
    expect(writes).toHaveLength(1);
    await expect(Row(page, "Alpha 2")).toHaveCount(1);
    expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha 2");
    await context.close();
  }
});

test("E2E-11: while an autosave is in flight the fields stay enabled and the next typing is stored afterwards", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await holdPut(page, PROJECTS);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const writes = recordWrites(page);
  await Title(page).fill("Alpha 2");
  await page.waitForRequest((request) => request.method() === "PUT", { timeout: 10000 });
  await expect(Title(page)).toBeEnabled();
  await expect(WinButton(page, "Save entry")).toBeEnabled();
  const firstResponse = page.waitForResponse((response) => response.request().method() === "PUT");
  await Title(page).pressSequentially(" more");
  await firstResponse;
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toBeVisible({ timeout: 15000 });
  expect(writes.filter((write) => write.method === "PUT").map(titleOf)).toEqual(["Alpha 2", "Alpha 2 more"]);
  expect(writes).toHaveLength(2);
  await expect(Title(page)).toHaveValue("Alpha 2 more");
  await expect(Title(page)).toBeFocused();
  expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha 2 more");
  await context.close();
});

test("E2E-14: Experience, Certifications, Tech stack and Posts autosave an existing entry", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base);
  await seedCert(base);
  await seedTech(base);
  await seedPost(base);
  const { context, page } = await ownerPage(browser);
  const cases: { section: string; entry: string; field: Locator; value: string; url: string; key: string; query: string }[] = [
    { section: "Experience", entry: "Acme", field: Title(page), value: "Engineer 2", url: "/api/admin/experience/", key: "title", query: "" },
    { section: "Certifications", entry: "Cloud Practitioner", field: page.getByRole("textbox", { name: "Name", exact: true }), value: "Cloud Practitioner 2", url: "/api/admin/certifications/", key: "name", query: "" },
    { section: "Tech stack", entry: "Languages", field: page.getByRole("textbox", { name: "Category name", exact: true }), value: "Languages 2", url: "/api/admin/tech-stack/", key: "category", query: "" },
    { section: "Posts", entry: "Hello world", field: Title(page), value: "Hello world 2", url: "/api/admin/blog-posts/", key: "title", query: "?id=hello-world" },
  ];
  for (const item of cases) {
    await Go(page, item.section);
    await Edit(Row(page, item.entry)).click();
    const writes = recordWrites(page);
    await item.field.fill(item.value);
    await expect(Saved(page)).toBeVisible({ timeout: 10000 });
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe("PUT");
    expect(writes[0].path).toBe(item.url);
    if (item.query !== "") expect(writes[0].query).toBe(item.query);
    const entries = await ownerList(base, item.url);
    expect(entries).toHaveLength(1);
    expect(entries[0].content[item.key]).toBe(item.value);
    if (item.section === "Posts") expect(entries[0].content.slug).toBe("hello-world");
    await WinButton(page, "Cancel").click();
    await expect(Prompt(page)).toHaveCount(0);
  }
  await context.close();
});

test("E2E-15: leaving with Leave without saving before the wait ends stores nothing", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const writes = recordWrites(page);
  await Title(page).fill("Alpha 2");
  await Go(page, "Certifications");
  await expect(Prompt(page)).toBeVisible();
  await Leave(page).click();
  await expect(Heading(page, 2, "Certifications")).toBeVisible();
  await page.waitForTimeout(AFTER_DUE);
  expect(writes).toHaveLength(0);
  expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha");
  await context.close();
});

test("E2E-16: after an autosave, leaving and reloading ask nothing", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  await Go(page, "Certifications");
  await expect(Heading(page, 2, "Certifications")).toBeVisible();
  await expect(Prompt(page)).toHaveCount(0);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha 2")).click();
  await Title(page).fill("Alpha 3");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  await page.reload();
  expect(dialogs).toEqual([]);
  await expect(Heading(page, 2, "Overview")).toBeVisible();
  expect((await ownerList(base, "/api/admin/projects/"))[0].content.title).toBe("Alpha 3");
  await context.close();
});

test("E2E-17: at 375 px the saved and failure states stay inside the screen", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser, 375, 800);
  await Go(page, "Projects");
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await Title(page).fill("Alpha 2");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  const saved = await Saved(page).boundingBox();
  expect(saved).not.toBeNull();
  expect(saved!.x).toBeGreaterThanOrEqual(0);
  expect(saved!.x + saved!.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  dbBreak();
  await Title(page).fill("Alpha 2 and a long title that keeps going so the failure message has to wrap on a phone");
  const failure = page.getByRole("alert").filter({ hasText: "The entry could not be saved" });
  await expect(failure).toBeVisible({ timeout: 10000 });
  const box = await failure.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  const unsaved = await Unsaved(page).boundingBox();
  expect(unsaved).not.toBeNull();
  expect(unsaved!.x + unsaved!.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await context.close();
});

test("E2E-19: an autosave sends the same request as Save", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  type Sent = { method: string; path: string; query: string; contentType: string; body: string };
  const sent: Sent[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/") || request.method() === "GET") return;
    sent.push({ method: request.method(), path: url.pathname, query: url.search, contentType: request.headers()["content-type"] ?? "", body: request.postData() ?? "" });
  });
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  expect(sent).toHaveLength(1);
  const idA = (await ownerList(base, "/api/admin/projects/"))[0].id;
  const a = sent[0];
  dbReset();
  await seedProjA(base);
  const idB = (await ownerList(base, "/api/admin/projects/"))[0].id;
  await page.reload();
  await expect(Heading(page, 2, "Overview")).toBeVisible();
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await WinButton(page, "Save entry").click();
  await expect.poll(() => sent.length, { timeout: 10000 }).toBe(2);
  const b = sent[1];
  expect(a.method).toBe("PUT");
  expect(b.method).toBe("PUT");
  expect(a.path).toBe("/api/admin/projects/");
  expect(b.path).toBe("/api/admin/projects/");
  expect(a.query).toBe("?id=" + idA);
  expect(b.query).toBe("?id=" + idB);
  expect(a.contentType).toBe(b.contentType);
  expect(a.body.split(idA).join("ID")).toBe(b.body.split(idB).join("ID"));
  await context.close();
});

const PROFILE_URL = "/api/admin/profile/";
const seedProfile = async (base: string): Promise<void> => {
  const result = await apiCall(base, "put", PROFILE_URL, OWNER(), {
    name: "Keith Lim", headline: "Engineer", about: ["Hello"], photo: "", email: "keith@example.com", resumeLink: "", socialLinks: [],
  });
  expect(result.status).toBe(200);
};
const Headline = (page: Page): Locator => page.getByRole("textbox", { name: "Headline", exact: true });
const headlineOf = (write: Write): unknown => (JSON.parse(write.body) as { headline: string }).headline;
const ownerHeadline = async (base: string): Promise<unknown> => {
  const result = await apiCall(base, "get", PROFILE_URL, OWNER());
  expect(result.status).toBe(200);
  const profile = (result.json as { profile: { headline: string } | null }).profile;
  return profile === null ? null : profile.headline;
};

test("E2E-02: an edited stored profile is stored by itself and a reload asks nothing", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProfile(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Profile");
  await expect(Headline(page)).toHaveValue("Engineer");
  const writes = recordWrites(page);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });
  await Headline(page).fill("Software engineer");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("PUT");
  expect(writes[0].path).toBe(PROFILE_URL);
  expect(headlineOf(writes[0])).toBe("Software engineer");
  await page.reload();
  expect(dialogs).toEqual([]);
  await expect(Heading(page, 2, "Overview")).toBeVisible();
  await Go(page, "Profile");
  await expect(Headline(page)).toHaveValue("Software engineer");
  expect(await ownerHeadline(base)).toBe("Software engineer");
  await context.close();
});

test("E2E-12: a refused profile autosave shows the message and sends nothing; a failed one shows the failure and keeps the text", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProfile(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Profile");
  await expect(Headline(page)).toHaveValue("Engineer");
  const writes = recordWrites(page);
  await Headline(page).fill("");
  const message = page.getByText("Headline is required", { exact: true });
  await expect(message).toBeVisible({ timeout: 10000 });
  await expect(Unsaved(page)).toBeVisible();
  await page.waitForTimeout(AFTER_DUE);
  expect(writes).toHaveLength(0);
  expect(await ownerHeadline(base)).toBe("Engineer");
  await Headline(page).fill("Staff engineer");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  await expect(message).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("PUT");
  expect(headlineOf(writes[0])).toBe("Staff engineer");
  dbBreak();
  await Headline(page).fill("Principal engineer");
  const failure = page.getByRole("alert").filter({ hasText: "The profile could not be saved" });
  await expect(failure).toBeVisible({ timeout: 10000 });
  await expect(Unsaved(page)).toBeVisible();
  await expect(Headline(page)).toHaveValue("Principal engineer");
  await Go(page, "Projects");
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(Headline(page)).toHaveValue("Principal engineer");
  await context.close();
});

test("E2E-13: a profile that was never stored is not autosaved; after its first Save it is", async ({ browser }) => {
  const base = baseUrlOf();
  const { context, page } = await ownerPage(browser);
  await Go(page, "Profile");
  await expect(page.getByRole("status").filter({ hasText: "No profile has been saved yet." })).toBeVisible();
  const writes = recordWrites(page);
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Keith Lim");
  await Headline(page).fill("Engineer");
  await page.waitForTimeout(AFTER_DUE);
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toHaveCount(0);
  expect(writes).toHaveLength(0);
  expect(await ownerHeadline(base)).toBeNull();
  await Button(page, "Save profile").click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved" })).toBeVisible();
  await Headline(page).fill("Engineer II");
  await expect(Saved(page)).toBeVisible({ timeout: 10000 });
  expect(writes).toHaveLength(2);
  expect(writes[0].method).toBe("PUT");
  expect(writes[1].method).toBe("PUT");
  expect(writes[0].path).toBe(PROFILE_URL);
  expect(writes[1].path).toBe(PROFILE_URL);
  expect(headlineOf(writes[1])).toBe("Engineer II");
  expect(await ownerHeadline(base)).toBe("Engineer II");
  await context.close();
});

test("E2E-20: the two editors use the hook, stay plain and client-safe, and the guard, the indicator and the section editors do not", () => {
  const dir = "src/app/components/admin/";
  const read = (rel: string): string => {
    const full = path.join(ROOT, rel);
    expect(fs.existsSync(full), rel + " must exist").toBe(true);
    return fs.readFileSync(full, "utf8");
  };
  for (const rel of [FILES.hook, FILES.state, dir + "LeaveGuard.tsx", dir + "SaveIndicator.tsx"]) read(rel);
  const two = ["ListEditor.tsx", "ProfileEditor.tsx"].map((name) => ({ rel: dir + name, text: read(dir + name) }));
  const forbidden: RegExp[] = [
    /dark:/,
    /<img/,
    /console\./,
    /process\.env/,
    /#[0-9a-fA-F]{3,8}\b/,
    /\b(rgb|rgba|hsl|hsla|oklch)\(/,
    /localStorage/,
    /sessionStorage/,
    /indexedDB/,
  ];
  for (const { rel, text } of two) {
    expect(text, rel + " must contain useAutosave").toContain("useAutosave");
    for (const pattern of forbidden) {
      expect(text.match(pattern), rel + " must not match " + String(pattern)).toBeNull();
    }
    const lower = text.toLowerCase();
    for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only", OLD_BACKEND]) {
      expect(lower.includes(word), rel + " must not contain " + word).toBe(false);
    }
  }

  const list = two[0].text;
  const start = list.indexOf("export type ListEditorProps");
  expect(start).toBeGreaterThanOrEqual(0);
  const end = list.indexOf("\n};", start);
  const names = list
    .slice(start, end)
    .split("\n")
    .map((line) => /^\s{2}(\w+)\??\s*:/.exec(line)?.[1])
    .filter((n): n is string => n !== undefined);
  expect(names).toEqual([
    "heading", "savingOn", "store", "label", "emptyContent", "check", "renderFields", "emptyText", "listLabel",
    "addLabel", "thing", "newPosition", "columns", "filter", "deleteText", "movable", "order", "saveFailure",
    "hideFormActions", "openEntryId", "search",
  ]);

  const without = [
    "LeaveGuard.tsx", "SaveIndicator.tsx", "AdminPanel.tsx", "ExperienceEditor.tsx", "ProjectsEditor.tsx",
    "CertificationsEditor.tsx", "TechStackEditor.tsx", "BlogPostsEditor.tsx",
  ];
  for (const name of without) {
    expect(read(dir + name), dir + name + " must not contain useAutosave").not.toContain("useAutosave");
  }

  const reference = read("Reference.md");
  for (const word of ["useAutosave", "Autosave", "two seconds"]) {
    expect(reference, "Reference.md must contain " + word).toContain(word);
  }
});

test("E2E-21: the earlier save-state spec keeps its tests and expectations and skips none", () => {
  const rel = "e2e/cms-editor-save-state.spec.ts";
  const full = path.join(ROOT, rel);
  expect(fs.existsSync(full), rel + " must exist").toBe(true);
  const text = fs.readFileSync(full, "utf8");
  const testCount = text.split("\n").filter((line) => /^\s*test\(/.test(line)).length;
  const expectCount = text.split("expect(").length - 1;
  expect(testCount, rel + " test count").toBeGreaterThanOrEqual(25);
  expect(expectCount, rel + " expect( count").toBeGreaterThanOrEqual(172);
  for (const needle of ["test." + "skip(", "." + "skip(", "." + "fixme(", "test." + "only("]) {
    expect(text.includes(needle), rel + " must not contain " + needle).toBe(false);
  }
});
