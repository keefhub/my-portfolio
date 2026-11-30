import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const ROOT = process.cwd();
const FILES = {
  state: "src/lib/admin/saveState.ts",
  indicator: "src/app/components/admin/SaveIndicator.tsx",
  guard: "src/app/components/admin/LeaveGuard.tsx",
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

const seedExp = (base: string) =>
  add(base, "/api/admin/experience/", { position: 0, content: { year: "2022", title: "Engineer", company: "Acme", duration: "2 years", description: "Built things", details: [] } });
const seedProj = (base: string, title: string, shortDesc: string, position: number) =>
  add(base, "/api/admin/projects/", { position, content: { title, shortDesc, description: [], tech: [], github: "", demo: "" } });
const seedProjA = (base: string) => seedProj(base, "Alpha", "First", 0);
const seedProjB = (base: string) => seedProj(base, "Beta", "Second", 1);
const seedCert = (base: string) =>
  add(base, "/api/admin/certifications/", { position: 0, content: { name: "Cloud Practitioner", icon: "/badges/cloud.png", url: "https://example.test/cloud" } });
const seedTech = (base: string) =>
  add(base, "/api/admin/tech-stack/", { position: 0, content: { category: "Languages", tools: [{ name: "Go", icon: "/icons/go.svg" }] } });
async function seedProfile(base: string): Promise<void> {
  const result = await apiCall(base, "put", "/api/admin/profile/", OWNER(), {
    name: "Keith Lim", headline: "Engineer", about: ["Hello"], photo: "", email: "keith@example.com", resumeLink: "", socialLinks: [],
  });
  expect(result.status).toBe(200);
}
const seedPost = (base: string) =>
  add(base, "/api/admin/blog-posts/", {
    content: { title: "Hello world", excerpt: "Excerpt", date: "2026-03-01", slug: "hello-world", tags: [], draft: false, featured: false, coverImage: "", coverAlt: "", body: "Body" },
  });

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

async function Go(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 1000) {
    await Nav(page).getByRole("button", { name, exact: true }).click();
  } else {
    await Bar(page).getByRole("button", { name: "Menu", exact: true }).click();
    await Sheet(page).getByRole("button", { name, exact: true }).click();
  }
}

async function ownerProjects(base: string): Promise<{ content: { title: string } }[]> {
  const result = await apiCall(base, "get", "/api/admin/projects/", OWNER());
  const json = result.json as { entries?: { content: { title: string } }[] } | { content: { title: string } }[];
  return Array.isArray(json) ? json : (json.entries ?? []);
}

test.beforeEach(() => {
  dbReset();
});

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

test("E2E-25: the new modules are token-styled, client-safe and imported by no page outside the admin folders", () => {
  const sources = Object.values(FILES).map((rel) => ({ rel, text: read(rel) }));

  const forbidden: RegExp[] = [
    /#[0-9a-fA-F]{3,8}\b/,
    /\b(rgb|rgba|hsl|hsla|oklch)\(/,
    /dark:/,
    /<img/,
    /console\./,
    /process\.env/,
    /fetch\(/,
    /localStorage|sessionStorage|indexedDB|document\.cookie/,
  ];
  for (const { rel, text } of sources) {
    for (const pattern of forbidden) {
      expect(text.match(pattern), rel + " must not match " + String(pattern)).toBeNull();
    }
    const lower = text.toLowerCase();
    for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only", OLD_BACKEND]) {
      expect(lower.includes(word), rel + " must not contain " + word).toBe(false);
    }
  }

  const byRel = (rel: string): string => sources.find((s) => s.rel === rel)?.text ?? "";
  expect(byRel(FILES.state)).not.toContain('from "react"');

  const guard = byRel(FILES.guard);
  expect(guard.startsWith('"use client"')).toBe(true);
  expect(guard).toContain("alertdialog");
  expect(guard).toContain("beforeunload");
  expect(guard).toContain("Stay");
  expect(guard).toContain("Leave without saving");

  expect(byRel(FILES.indicator)).toContain('aria-live="polite"');

  const grep = spawnSync(
    "git",
    ["grep", "-n", "-E", "LeaveGuard|SaveIndicator|admin/saveState", "--", "src", ":!src/app/components/admin", ":!src/lib/admin"],
    { cwd: ROOT, encoding: "utf8" },
  );
  expect(grep.stdout).toBe("");
  expect(grep.status).toBe(1);
});

test("E2E-01: an opened entry reads Saved, an edit reads Unsaved changes, and the indicator fits a phone", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base);
  const { context, page } = await ownerPage(browser, 375, 812);
  await Go(page, "Experience");
  await Edit(Row(page, "Acme")).click();
  await expect(Saved(page)).toBeVisible();
  await expect(Unsaved(page)).toHaveCount(0);
  await expect(Heading(page, 3, "Edit entry")).toBeVisible();
  await Title(page).fill("Lead engineer");
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toHaveCount(0);
  const box = await Unsaved(page).boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(375);
  await context.close();
});

test("E2E-02: Save returns to the list reading Saved with the new title stored", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await expect(Unsaved(page)).toBeVisible();
  await Button(page, "Save").click();
  await expect(page.getByRole("status").filter({ hasText: "Entry saved" })).toBeVisible();
  await expect(Saved(page)).toBeVisible();
  await expect(Unsaved(page)).toHaveCount(0);
  await expect(Heading(page, 3, "Edit entry")).toHaveCount(0);
  await expect(Row(page, "Alpha 2")).toHaveCount(1);
  await expect(Row(page, "Alpha 2").getByRole("rowheader")).toContainText("Alpha 2");
  const entries = await ownerProjects(base);
  expect(entries[0].content.title).toBe("Alpha 2");
  await context.close();
});

test("E2E-03: leaving an edited form asks first and Stay keeps the edit", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await Go(page, "Certifications");
  await expect(Prompt(page)).toBeVisible();
  await expect(Prompt(page)).toContainText("Your edits have not been saved. If you leave now they will be lost.");
  await expect(Heading(page, 2, "Certifications")).toHaveCount(0);
  await Stay(page).click();
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Heading(page, 3, "Edit entry")).toBeVisible();
  await expect(Heading(page, 2, "Projects")).toBeVisible();
  await expect(Title(page)).toHaveValue("Alpha 2");
  await expect(Unsaved(page)).toBeVisible();
  await context.close();
});

test("E2E-04: Leave without saving drops the edit and stores nothing", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await Go(page, "Certifications");
  await Leave(page).click();
  await expect(Heading(page, 2, "Certifications")).toBeVisible();
  await expect(Prompt(page)).toHaveCount(0);
  await Go(page, "Projects");
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Row(page, "Alpha")).toHaveCount(1);
  await expect(Row(page, "Alpha 2")).toHaveCount(0);
  const entries = await ownerProjects(base);
  expect(entries).toHaveLength(1);
  expect(entries[0].content.title).toBe("Alpha");
  await context.close();
});

test("E2E-05: reloading with an unsaved edit raises the browser's prompt", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPost(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Posts");
  await Edit(Row(page, "Hello world")).click();
  await Title(page).click();
  await Title(page).fill("");
  await Title(page).pressSequentially("Hello again");
  const dialogPromise = page.waitForEvent("dialog");
  await page.evaluate(() => {
    setTimeout(() => location.reload(), 0);
  });
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(Title(page)).toHaveValue("Hello again");
  await expect(Unsaved(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/bright-warm-greenhouse/");
  await context.close();
});

test("E2E-06: the unload prompt is asked for only while the form differs from its baseline", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const ask = (): Promise<boolean> =>
    page.evaluate(() => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
  const first = await ask();
  await Title(page).fill("Alpha 2");
  await expect(Unsaved(page)).toBeVisible();
  const second = await ask();
  await Title(page).fill("Alpha");
  await expect(Saved(page)).toBeVisible();
  const third = await ask();
  expect([first, second, third]).toEqual([false, true, false]);
  await context.close();
});

test("E2E-08: a failed Save keeps the edit unsaved and still guards the exit", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  dbBreak();
  await Button(page, "Save").click();
  await expect(page.getByRole("alert").filter({ hasText: "The entry could not be saved." })).toBeVisible();
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toHaveCount(0);
  await expect(Title(page)).toHaveValue("Alpha 2");
  await expect(Heading(page, 3, "Edit entry")).toBeVisible();
  await Go(page, "Certifications");
  await expect(Prompt(page)).toBeVisible();
  await expect(Heading(page, 2, "Certifications")).toHaveCount(0);
  await context.close();
});

test("E2E-09: putting the original value back reads Saved and leaves without asking", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await Title(page).fill("Alpha");
  await expect(Saved(page)).toBeVisible();
  await expect(Unsaved(page)).toHaveCount(0);
  await Go(page, "Certifications");
  await expect(Heading(page, 2, "Certifications")).toBeVisible();
  await expect(Prompt(page)).toHaveCount(0);
  await context.close();
});

test("E2E-10: an untouched new entry leaves freely and a typed one asks", async ({ browser }) => {
  const base = baseUrlOf();
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Button(page, "Add entry").click();
  await expect(Heading(page, 3, "Add entry")).toBeVisible();
  await expect(Saved(page)).toBeVisible();
  await expect(Unsaved(page)).toHaveCount(0);
  await Go(page, "Certifications");
  await expect(Heading(page, 2, "Certifications")).toBeVisible();
  await expect(Prompt(page)).toHaveCount(0);
  await Go(page, "Projects");
  await Button(page, "Add entry").click();
  await Title(page).fill("Zeta");
  await expect(Unsaved(page)).toBeVisible();
  await Go(page, "Certifications");
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(Heading(page, 3, "Add entry")).toBeVisible();
  await expect(Title(page)).toHaveValue("Zeta");
  await context.close();
});

test("E2E-13: Cancel asks only when the form has unsaved edits", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Button(page, "Cancel").click();
  await expect(Heading(page, 3, "Edit entry")).toHaveCount(0);
  await expect(Row(page, "Alpha")).toHaveCount(1);
  await expect(Prompt(page)).toHaveCount(0);
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await Button(page, "Cancel").click();
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(Title(page)).toHaveValue("Alpha 2");
  await expect(Unsaved(page)).toBeVisible();
  await Button(page, "Cancel").click();
  await Leave(page).click();
  await expect(Heading(page, 3, "Edit entry")).toHaveCount(0);
  await expect(Row(page, "Alpha")).toHaveCount(1);
  await expect(Row(page, "Alpha 2")).toHaveCount(0);
  await expect(Saved(page)).toBeVisible();
  await context.close();
});

test("E2E-14: picking a search result from an edited form asks first", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedProjB(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  const search = page.getByRole("combobox", { name: "Search entries", exact: true });
  await search.fill("Beta");
  await page.getByRole("option").filter({ hasText: "Beta" }).click();
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(Title(page)).toHaveValue("Alpha 2");
  await expect(Unsaved(page)).toBeVisible();
  await search.fill("Beta");
  await page.getByRole("option").filter({ hasText: "Beta" }).click();
  await Leave(page).click();
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Heading(page, 3, "Edit entry")).toBeVisible();
  await expect(Title(page)).toHaveValue("Beta");
  await expect(Saved(page)).toBeVisible();
  await expect(Unsaved(page)).toHaveCount(0);
  await context.close();
});

test("E2E-15: the bottom bar and the All sections sheet ask first on a phone", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  await seedPost(base);
  const { context, page } = await ownerPage(browser, 375, 812);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await Bar(page).getByRole("button", { name: "Posts", exact: true }).click();
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(Title(page)).toHaveValue("Alpha 2");
  await expect(Unsaved(page)).toBeVisible();
  await Bar(page).getByRole("button", { name: "Menu", exact: true }).click();
  await Sheet(page).getByRole("button", { name: "Certifications", exact: true }).click();
  await expect(Sheet(page)).toHaveCount(0);
  await expect(Prompt(page)).toBeVisible();
  await Leave(page).click();
  await expect(Heading(page, 2, "Certifications")).toBeVisible();
  await expect(Prompt(page)).toHaveCount(0);
  await context.close();
});

test("E2E-16: Sign out from an edited form asks first and Stay keeps the owner signed in", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await Button(page, "Sign out").click();
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Title(page)).toHaveValue("Alpha 2");
  await expect(Button(page, "Sign out")).toBeVisible();
  await expect(Button(page, "Sign in with Google")).toHaveCount(0);
  await context.close();
});

test("E2E-17: choosing the section already open changes nothing and does not ask", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await Go(page, "Projects");
  await expect(Heading(page, 3, "Edit entry")).toBeVisible();
  await expect(Title(page)).toHaveValue("Alpha 2");
  await expect(Unsaved(page)).toBeVisible();
  await expect(Prompt(page)).toHaveCount(0);
  await context.close();
});

test("E2E-18: a refused Save keeps the form unsaved", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("");
  await Button(page, "Save").click();
  await expect(page.getByRole("alert").filter({ hasText: "Title is required" })).toBeVisible();
  await expect(Unsaved(page)).toBeVisible();
  await expect(Saved(page)).toHaveCount(0);
  await expect(Title(page)).toHaveValue("");
  await context.close();
});

test("E2E-19: the indicator is one polite live region whose text changes in place", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const handle = await Saved(page).elementHandle();
  expect(handle).not.toBeNull();
  expect(await handle!.getAttribute("aria-live")).toBe("polite");
  expect(await handle!.getAttribute("aria-atomic")).toBe("true");
  expect(await handle!.getAttribute("role")).toBeNull();
  expect(await handle!.evaluate((el) => el.textContent)).toBe("Saved");
  await Title(page).fill("Alpha 2");
  await expect.poll(() => handle!.evaluate((el) => el.textContent)).toBe("Unsaved changes");
  expect(await handle!.evaluate((el) => el.isConnected)).toBe(true);
  await context.close();
});

test("E2E-21: the prompt moves focus to Stay, cycles with Tab and Escape returns focus", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).fill("Alpha 2");
  await Go(page, "Certifications");
  await expect(Stay(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(Leave(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(Stay(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(Leave(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(Prompt(page)).toHaveCount(0);
  await expect(Title(page)).toHaveValue("Alpha 2");
  await expect(Nav(page).getByRole("button", { name: "Certifications", exact: true })).toBeFocused();
  await context.close();
});

test("E2E-22: the indicator and the prompt keep a 4.5 contrast ratio in both themes", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);

  const contrastOf = (locator: Locator): Promise<number> =>
    locator.evaluate((el) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      const rgba = (css: string): [number, number, number, number] => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = "#000000";
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3] / 255];
      };
      const over = (top: [number, number, number, number], under: [number, number, number]): [number, number, number] => [
        top[0] * top[3] + under[0] * (1 - top[3]),
        top[1] * top[3] + under[1] * (1 - top[3]),
        top[2] * top[3] + under[2] * (1 - top[3]),
      ];
      const chain: Element[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) chain.unshift(n);
      let bg: [number, number, number] = [255, 255, 255];
      for (const node of chain) bg = over(rgba(getComputedStyle(node).backgroundColor), bg);
      const fg = over(rgba(getComputedStyle(el).color), bg);
      const lum = (c: [number, number, number]): number => {
        const lin = c.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
      };
      const a = lum(fg);
      const b = lum(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });

  const ratios: number[] = [];
  const themes: string[] = [];
  for (const theme of ["light", "dark"]) {
    for (let i = 0; i < 2; i += 1) {
      const current = await page.locator("html").getAttribute("data-theme");
      if (current === theme) break;
      const toggle = page.getByRole("button", { name: theme === "dark" ? "Switch to dark mode" : "Switch to light mode", exact: true });
      await toggle.click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    }
    themes.push((await page.locator("html").getAttribute("data-theme")) ?? "");
    await Go(page, "Projects");
    await Edit(Row(page, "Alpha")).click();
    ratios.push(await contrastOf(Saved(page)));
    await Title(page).fill("Alpha 2");
    ratios.push(await contrastOf(Unsaved(page)));
    await Go(page, "Certifications");
    await expect(Prompt(page)).toBeVisible();
    const labelId = await Prompt(page).getAttribute("aria-labelledby");
    expect(labelId).not.toBeNull();
    ratios.push(await contrastOf(page.locator("[id='" + labelId + "']")));
    ratios.push(await contrastOf(Stay(page)));
    ratios.push(await contrastOf(Leave(page)));
    await Stay(page).click();
    await Button(page, "Cancel").click();
    await Leave(page).click();
  }
  expect(themes).toEqual(["light", "dark"]);
  expect(ratios).toHaveLength(10);
  for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
  await context.close();
});

test("E2E-23: the guard stores nothing and sends no request", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  await seedCert(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  const record = (): Promise<{ local: string[]; session: string[]; idb: (string | undefined)[] }> =>
    page.evaluate(async () => ({
      local: Object.keys(localStorage).sort(),
      session: Object.keys(sessionStorage).sort(),
      idb: (await indexedDB.databases()).map((d) => d.name).sort(),
    }));
  const before = await record();
  const seen: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) seen.push(r.url());
  });
  seen.length = 0;
  await Title(page).fill("Alpha 2");
  await Title(page).pressSequentially("x");
  await Go(page, "Certifications");
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(Prompt(page)).toHaveCount(0);
  const after = await record();
  expect(after).toEqual(before);
  expect(seen).toHaveLength(0);
  await context.close();
});

test("E2E-20: the browser's leave prompt appears for a dirty editor and not for a clean one", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  const seen: string[] = [];
  page.on("dialog", (dialog) => {
    seen.push(dialog.type());
    void dialog.accept();
  });
  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await expect(Saved(page)).toBeVisible();
  await page.reload();
  await expect(Heading(page, 2, "Overview")).toBeVisible();
  expect(seen).toEqual([]);

  await Go(page, "Projects");
  await Edit(Row(page, "Alpha")).click();
  await Title(page).click();
  await Title(page).pressSequentially("x");
  await expect(Unsaved(page)).toBeVisible();
  const dialogPromise = page.waitForEvent("dialog");
  await page.evaluate(() => {
    setTimeout(() => location.reload(), 0);
  });
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe("beforeunload");
  await expect(Heading(page, 2, "Overview")).toBeVisible();
  expect(seen).toEqual(["beforeunload"]);
  await context.close();
});

const NameField = (page: Page): Locator => page.getByRole("textbox", { name: "Name", exact: true });

test("E2E-07: the Profile opens reading Saved and leaves without asking", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProfile(base);
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Profile");
  await expect(Heading(page, 2, "Profile")).toBeVisible();
  await expect(NameField(page)).toHaveValue("Keith Lim");
  await expect(Saved(page)).toBeVisible();
  await Go(page, "Projects");
  await expect(Heading(page, 2, "Projects")).toBeVisible();
  await expect(Row(page, "Alpha")).toHaveCount(1);
  await expect(Prompt(page)).toHaveCount(0);
  await context.close();
});

test("E2E-11: every editor opened untouched reads Saved and leaves without asking", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProfile(base);
  await seedExp(base);
  await seedProjA(base);
  await seedCert(base);
  await seedTech(base);
  await seedPost(base);
  const { context, page } = await ownerPage(browser);
  const cases: { section: string; row: string | null }[] = [
    { section: "Profile", row: null },
    { section: "Experience", row: "Acme" },
    { section: "Projects", row: "Alpha" },
    { section: "Certifications", row: "Cloud Practitioner" },
    { section: "Tech stack", row: "Languages" },
    { section: "Posts", row: "Hello world" },
  ];
  for (const c of cases) {
    await Go(page, c.section);
    if (c.row !== null) {
      await Edit(Row(page, c.row)).click();
      await expect(Heading(page, 3, "Edit entry")).toBeVisible();
    }
    await expect(Saved(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);
    await Go(page, "Overview");
    await expect(Heading(page, 2, "Overview")).toBeVisible();
    await expect(Prompt(page)).toHaveCount(0);
  }
  await context.close();
});

test("E2E-12: a saved Profile reads Saved and a later edit back reads Unsaved changes and guards the exit", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProfile(base);
  await seedProjA(base);
  const { context, page } = await ownerPage(browser);
  await Go(page, "Profile");
  await NameField(page).fill("Keith L");
  await expect(Unsaved(page)).toBeVisible();
  await Button(page, "Save").click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved" })).toBeVisible();
  await expect(Saved(page)).toBeVisible();
  await expect(Unsaved(page)).toHaveCount(0);
  await expect(NameField(page)).toHaveValue("Keith L");
  await NameField(page).fill("Keith Lim");
  await expect(Unsaved(page)).toBeVisible();
  await Go(page, "Projects");
  await expect(Prompt(page)).toBeVisible();
  await Stay(page).click();
  await expect(NameField(page)).toHaveValue("Keith Lim");
  await expect(Heading(page, 2, "Profile")).toBeVisible();
  await expect(Unsaved(page)).toBeVisible();
  await context.close();
});

test("E2E-24: no earlier spec file lost a test or an assertion and none was skipped", () => {
  const baselines: Record<string, [number, number]> = {
    "cms-entry-lists": [25, 225],
    "cms-global-search": [36, 208],
    "cms-panel-shell": [24, 160],
    "cms-reorder-entries": [24, 124],
    "hosting-and-backend-migration-acceptance": [33, 420],
    "owner-edits-profile": [30, 251],
    "owner-google-sign-in": [33, 185],
    "owner-manages-blog-posts": [34, 404],
    "owner-manages-certifications": [34, 444],
    "owner-manages-experience": [29, 340],
    "owner-manages-projects": [30, 368],
    "owner-manages-tech-stack": [34, 555],
    "owner-previews-blog-post": [17, 186],
    "owner-publishes-blog-posts": [22, 136],
    "owner-publishes-certifications": [15, 100],
    "owner-publishes-experience": [17, 112],
    "owner-publishes-posts-to-feeds": [17, 100],
    "owner-publishes-profile": [22, 142],
    "owner-publishes-projects": [16, 141],
    "owner-publishes-tech-stack": [14, 112],
    "owner-uploads-images": [35, 443],
    "public-site-reads-database-acceptance": [20, 117],
    ["retire-" + "fire" + "base"]: [27, 128],
    "retire-repo-content": [18, 80],
    "site-smoke": [3, 10],
    "site-survives-database-outage": [11, 97],
  };
  const skipPattern = /test\.(skip|fixme|only)\(|\.skip\(|\.fixme\(/;
  for (const [name, [tests, expects]] of Object.entries(baselines)) {
    const rel = "e2e/" + name + ".spec.ts";
    const text = read(rel);
    const testCount = text.split("\n").filter((line) => /^\s*test\(/.test(line)).length;
    const expectCount = text.split("expect(").length - 1;
    expect(testCount, rel + " test count").toBeGreaterThanOrEqual(tests);
    expect(expectCount, rel + " expect( count").toBeGreaterThanOrEqual(expects);
    expect(skipPattern.test(text), rel + " must not skip a test").toBe(false);
  }
});

test("E2E-26: the editors stay token-styled and client-safe, ListEditorProps is unchanged and the docs name the guard", () => {
  const dir = "src/app/components/admin/";
  const tsx = ["ListEditor.tsx", "ProfileEditor.tsx", "AdminPanel.tsx"].map((name) => ({ rel: dir + name, text: read(dir + name) }));
  const forbidden: RegExp[] = [
    /#[0-9a-fA-F]{3,8}\b/,
    /\b(rgb|rgba|hsl|hsla|oklch)\(/,
    /dark:/,
    /<img/,
    /console\./,
    /process\.env/,
  ];
  for (const { rel, text } of tsx) {
    for (const pattern of forbidden) {
      expect(text.match(pattern), rel + " must not match " + String(pattern)).toBeNull();
    }
    const lower = text.toLowerCase();
    for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only", OLD_BACKEND]) {
      expect(lower.includes(word), rel + " must not contain " + word).toBe(false);
    }
  }
  const byName = (name: string): string => tsx.find((s) => s.rel === dir + name)?.text ?? "";

  const list = byName("ListEditor.tsx");
  const start = list.indexOf("export type ListEditorProps");
  expect(start).toBeGreaterThanOrEqual(0);
  const end = list.indexOf("\n};", start);
  const block = list.slice(start, end).split("\n");
  const names = block.map((line) => /^\s{2}(\w+)\??\s*:/.exec(line)?.[1]).filter((n): n is string => n !== undefined);
  expect(names).toEqual([
    "heading", "savingOn", "store", "label", "emptyContent", "check", "renderFields", "emptyText", "listLabel",
    "addLabel", "newPosition", "columns", "filter", "deleteText", "movable", "order", "saveFailure",
    "hideFormActions", "openEntryId", "search",
  ]);

  for (const needle of ['from "@/lib/admin/saveState"', "useLeaveGuard", "EditorHeading", "ListStore", "entryList.module.css", "StatusBadge"]) {
    expect(list, "ListEditor.tsx must contain " + needle).toContain(needle);
  }
  expect(list).not.toContain("rowDetails");

  const profile = byName("ProfileEditor.tsx");
  expect(profile).toContain("useLeaveGuard");
  expect(profile).toContain("EditorHeading");

  const panel = byName("AdminPanel.tsx");
  for (const needle of [
    "LeaveGuardProvider", "ProfileEditor", "ImageLibrary", "ExperienceEditor", "ProjectsEditor",
    "CertificationsEditor", "TechStackEditor", "BlogPostsEditor",
  ]) {
    expect(panel, "AdminPanel.tsx must contain " + needle).toContain(needle);
  }

  const reference = read("Reference.md");
  for (const needle of ["LeaveGuard", "SaveIndicator", "Unsaved changes"]) {
    expect(reference, "Reference.md must contain " + needle).toContain(needle);
  }
});
