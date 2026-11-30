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

async function apiCall(base: string, method: "get" | "post" | "put" | "patch" | "delete", url: string, claims: Claims | null, body?: unknown): Promise<{ status: number; text: string; json: unknown }> {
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

function dbRepair(): void {
  const { unreachable: _gone, ...rest } = readDbFile();
  void _gone;
  fs.writeFileSync(DB_FILE, JSON.stringify(rest));
}

function writeDbFile(patch: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), ...patch }));
}

type Version = { id: string; savedAt: string; status?: string; data: Record<string, unknown> };

function dbVersions(key: string, id: string): Version[] {
  const history = readDbFile().entryHistory as Record<string, Record<string, Version[]>> | undefined;
  return history?.[key]?.[id] ?? [];
}

const NON_OWNER: Claims = { sub: "visitor-1", email: "visitor@example.com", name: "Visitor", emailVerified: true };

async function idOf(base: string, url: string, body: unknown): Promise<string> {
  const result = await apiCall(base, "post", url, OWNER(), body);
  expect(result.status).toBe(200);
  return String((result.json as { id?: unknown }).id);
}

async function ownerPageTz(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, timezoneId: "Pacific/Auckland" });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  return { context, page };
}

const Region = (page: Page): Locator => page.getByRole("region", { name: "Entry history" });
const VersionItems = (page: Page): Locator => Region(page).getByRole("list", { name: "Saved versions" }).getByRole("listitem");

const EXP = { year: "2022", title: "Senior Engineer", company: "Acme", duration: "2 years", description: "Built things", details: [] };
const seedExpId = (base: string) => idOf(base, "/api/admin/experience/", { position: 0, content: EXP });

const PROFILE_URL = "/api/admin/profile/";
const HIST = "/api/admin/history/profile/";
const P = (headline: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: "Keith Lim", headline, about: ["Hello"], photo: "", email: "keith@example.com", resumeLink: "", socialLinks: [], ...extra,
});

async function putProfile(base: string, headline: string, extra: Record<string, unknown> = {}): Promise<void> {
  const r = await apiCall(base, "put", PROFILE_URL, OWNER(), P(headline, extra));
  expect(r.status).toBe(200);
}

const pVersions = (): Version[] => dbVersions("profile", "profile");
const headlines = (): unknown[] => pVersions().map((v) => v.data.headline);
const histGet = (base: string, claims: Claims | null = OWNER()) => apiCall(base, "get", HIST, claims);
const histPost = (base: string, body: unknown, claims: Claims | null = OWNER()) => apiCall(base, "post", HIST, claims, body);

async function plantV3(base: string): Promise<void> {
  await putProfile(base, "Staff engineer");
  writeDbFile({
    entryHistory: {
      ...((readDbFile().entryHistory as Record<string, unknown> | undefined) ?? {}),
      profile: {
        profile: [
          { id: "1", savedAt: "2026-03-01T09:15:00.000Z", data: P("Frontend engineer", { email: "frontend@example.com" }) },
          { id: "2", savedAt: "2026-03-02T10:30:45.000Z", data: P("Full-stack engineer") },
          { id: "3", savedAt: "2026-03-03T23:59:59.000Z", data: P("Staff engineer") },
        ],
      },
    },
  });
}

const Headline = (page: Page): Locator => page.getByRole("textbox", { name: "Headline", exact: true });
const EmailBox = (page: Page): Locator => page.getByRole("textbox", { name: "Email", exact: true });
const PhotoPath = (page: Page): Locator => page.getByRole("textbox", { name: "Photo path", exact: true });
const RestoreOf = (item: Locator): Locator => item.getByRole("button", { name: "Restore", exact: true });
const Restored = (page: Page): Locator => page.getByRole("status").filter({ hasText: /^Restored$/ });
const top = (page: Page, text: string | RegExp): Locator =>
  page.locator('section[aria-label="Admin"] > header').getByRole("status").filter({ hasText: text });

function histRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.pathname.startsWith("/api/admin/history/")) seen.push(req.method() + " " + u.pathname + u.search);
  });
  return seen;
}

const pollPublic = (check: () => Promise<boolean>) => expect.poll(check, { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe(true);

test.beforeEach(() => {
  dbReset();
});

test("E2E-01: every profile save records a version in order", async () => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  await putProfile(base, "Full-stack engineer");
  await putProfile(base, "Staff engineer");
  const file = readDbFile();
  const versions = pVersions();
  expect(versions.map((v) => v.id)).toEqual(["1", "2", "3"]);
  expect(headlines()).toEqual(["Frontend engineer", "Full-stack engineer", "Staff engineer"]);
  for (const v of versions) {
    expect(new Date(v.savedAt).toISOString()).toBe(v.savedAt);
    expect(Math.abs(Date.now() - new Date(v.savedAt).getTime())).toBeLessThan(60000);
    expect("status" in v).toBe(false);
  }
  const times = versions.map((v) => new Date(v.savedAt).getTime());
  expect(times).toEqual([...times].sort((a, b) => a - b));
  expect(versions[0].data).toEqual(P("Frontend engineer"));
  expect(Object.keys(file.profile as Record<string, unknown>).sort()).toEqual(["about", "email", "headline", "name", "photo", "resumeLink", "socialLinks"]);
  expect(typeof (file.updatedAt as Record<string, unknown>).profile).toBe("string");
});

test("E2E-02: a save with the same content adds no version", async () => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  await putProfile(base, "Frontend engineer");
  expect(pVersions().length).toBe(1);
  await putProfile(base, "  Frontend engineer  ");
  expect(pVersions().length).toBe(1);
  await putProfile(base, "Frontend engineer", { email: "second@example.com" });
  expect(pVersions().length).toBe(2);
  await putProfile(base, "Frontend engineer", { email: "second@example.com" });
  expect(pVersions().length).toBe(2);
  const bad = await apiCall(base, "put", PROFILE_URL, OWNER(), P("Frontend engineer", { name: "" }));
  expect(bad.status).toBe(400);
  expect(pVersions().length).toBe(2);
  expect(pVersions()[1].data.email).toBe("second@example.com");
});

test("E2E-03: saving a legacy profile unchanged adds none and the first change adds one", async () => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  writeDbFile({ entryHistory: {} });
  await putProfile(base, "Frontend engineer");
  expect(pVersions().length).toBe(0);
  await putProfile(base, "Full-stack engineer");
  expect(pVersions().length).toBe(1);
  expect(pVersions()[0].id).toBe("1");
  expect(pVersions()[0].data.headline).toBe("Full-stack engineer");
});

test("E2E-04: the profile history is capped at 20 and touches no other item", async () => {
  const base = baseUrlOf();
  const x = await seedExpId(base);
  await putProfile(base, "First draft");
  for (let i = 2; i <= 20; i++) await putProfile(base, "Version " + i);
  expect(pVersions().length).toBe(20);
  expect(headlines()[0]).toBe("First draft");
  await putProfile(base, "Version 21");
  expect(pVersions().length).toBe(20);
  const expected: string[] = [];
  for (let i = 2; i <= 21; i++) expected.push("Version " + i);
  expect(headlines()).toEqual(expected);
  expect(pVersions().map((v) => v.id)).toEqual(expected.map((_, k) => String(k + 2)));
  expect(headlines()).not.toContain("First draft");
  expect(dbVersions("experience", x).length).toBe(1);
});
