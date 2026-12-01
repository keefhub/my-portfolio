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

test("E2E-05: the owner lists the profile versions newest first without profile text", async () => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const r = await histGet(base);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    versions: [
      { id: "3", savedAt: "2026-03-03T23:59:59.000Z", title: "Staff engineer", status: null, current: true },
      { id: "2", savedAt: "2026-03-02T10:30:45.000Z", title: "Full-stack engineer", status: null, current: false },
      { id: "1", savedAt: "2026-03-01T09:15:00.000Z", title: "Frontend engineer", status: null, current: false },
    ],
  });
  for (const secret of ["keith@example.com", "frontend@example.com", "Keith Lim", "Hello"]) {
    expect(r.text).not.toContain(secret);
  }
  const cache = await withRequest(base, async (request) => {
    const response = await request.get(HIST, { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
    return response.headers()["cache-control"] ?? "";
  });
  expect(cache).toContain("no-store");
});

test("E2E-06: a profile with no versions lists none", async () => {
  const base = baseUrlOf();
  const first = await histGet(base);
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ versions: [] });
  await putProfile(base, "Frontend engineer");
  writeDbFile({ entryHistory: {} });
  const second = await histGet(base);
  expect(second.status).toBe(200);
  expect(second.json).toEqual({ versions: [] });
});

test("E2E-07: restoring a version makes it the saved profile and records it", async () => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  writeDbFile({ updatedAt: { ...(readDbFile().updatedAt as object), profile: "2020-01-01T00:00:00.000Z" } });
  const restored = await histPost(base, { versionId: "1" });
  expect(restored.status).toBe(200);
  expect(restored.json).toEqual({ restored: true });
  const got = await apiCall(base, "get", PROFILE_URL, OWNER());
  const profile = (got.json as { profile: { headline: string; email: string } }).profile;
  expect(profile.headline).toBe("Frontend engineer");
  expect(profile.email).toBe("frontend@example.com");
  expect(pVersions().map((v) => v.id)).toEqual(["1", "2", "3", "4"]);
  expect(pVersions()[3].data.headline).toBe("Frontend engineer");
  const list = (await histGet(base)).json as { versions: Array<{ id: string; title: string; current: boolean }> };
  expect(list.versions[0]).toMatchObject({ id: "4", title: "Frontend engineer", current: true });
  expect(list.versions[list.versions.length - 1]).toMatchObject({ id: "1", title: "Frontend engineer", current: false });
  const file = readDbFile();
  const stamp = Date.parse((file.updatedAt as Record<string, string>).profile);
  expect(stamp).toBeGreaterThan(Date.parse("2020-01-01T00:00:00.000Z"));
  expect(Math.abs(Date.now() - stamp)).toBeLessThan(60000);
  expect(Object.keys(file.profile as Record<string, unknown>).sort()).toEqual(["about", "email", "headline", "name", "photo", "resumeLink", "socialLinks"]);

  dbReset();
  await putProfile(base, "A");
  await putProfile(base, "B");
  await putProfile(base, "A");
  const same = await histPost(base, { versionId: "1" });
  expect(same.status).toBe(200);
  expect(same.json).toEqual({ restored: true });
  expect(pVersions().map((v) => v.id)).toEqual(["1", "2", "3"]);
});

test("E2E-08: a restore with a bad or unknown version changes nothing", async () => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const missing = await histPost(base, { versionId: "99" });
  expect(missing.status).toBe(404);
  expect(missing.json).toEqual({ error: "not-found" });
  for (const body of [{ versionId: "3" }, { versionId: "abc" }, {}, undefined, { versionId: 1 }]) {
    const r = await histPost(base, body);
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ error: "invalid" });
  }
  expect(pVersions().map((v) => v.id)).toEqual(["1", "2", "3"]);
  expect((readDbFile().profile as { headline: string }).headline).toBe("Staff engineer");
});

test("E2E-09: only the owner reaches the profile history", async () => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const results = [
    await histGet(base, null),
    await histPost(base, { versionId: "1" }, null),
    await histGet(base, NON_OWNER),
    await histPost(base, { versionId: "1" }, NON_OWNER),
  ];
  expect(results.map((r) => r.status)).toEqual([401, 401, 403, 403]);
  expect(results.map((r) => r.json)).toEqual([
    { error: "not-signed-in" },
    { error: "not-signed-in" },
    { error: "not-allowed" },
    { error: "not-allowed" },
  ]);
  for (const r of results) {
    for (const secret of ["Frontend engineer", "Staff engineer", "keith@example.com", "frontend@example.com"]) {
      expect(r.text).not.toContain(secret);
    }
  }
  expect(pVersions().length).toBe(3);
  expect((readDbFile().profile as { headline: string }).headline).toBe("Staff engineer");
});

test("E2E-10: an unreachable database gives 503 and changes nothing", async () => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  dbBreak();
  const list = await histGet(base);
  const restore = await histPost(base, { versionId: "1" });
  dbRepair();
  expect(list.status).toBe(503);
  expect(list.json).toEqual({ error: "unavailable" });
  expect(restore.status).toBe(503);
  expect(restore.json).toEqual({ error: "unavailable" });
  expect(pVersions().length).toBe(3);
  expect((readDbFile().profile as { headline: string }).headline).toBe("Staff engineer");
});

test("E2E-15: a restore does not change the public page until Publish", async () => {
  test.setTimeout(240000);
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  await putProfile(base, "Full-stack engineer");
  const pub = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(pub.status).toBe(200);
  await pollPublic(async () => (await apiCall(base, "get", "/", null)).text.includes("Full-stack engineer"));
  const restored = await histPost(base, { versionId: "1" });
  expect(restored.status).toBe(200);
  const after = await apiCall(base, "get", "/", null);
  expect(after.text).toContain("Full-stack engineer");
  expect(after.text).not.toContain("Frontend engineer");
  const pub2 = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(pub2.status).toBe(200);
  await pollPublic(async () => (await apiCall(base, "get", "/", null)).text.includes("Frontend engineer"));
});

test("E2E-27: the entry history route still refuses the profile", async () => {
  const base = baseUrlOf();
  const x = await seedExpId(base);
  await putProfile(base, "Frontend engineer");
  await putProfile(base, "Full-stack engineer");
  const g = await apiCall(base, "get", "/api/admin/history/?section=profile&id=profile", OWNER());
  const p = await apiCall(base, "post", "/api/admin/history/", OWNER(), { section: "profile", id: "profile", versionId: "1" });
  for (const r of [g, p]) {
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ error: "invalid" });
  }
  expect(dbVersions("experience", x).length).toBe(1);
  expect(pVersions().length).toBe(2);
  expect(Object.keys(readDbFile().entryHistory as object).sort()).toEqual(["experience", "profile"]);
});

const QUICK = 8000;
const openHistory = async (page: Page): Promise<void> => {
  await Button(page, "History").click({ timeout: QUICK });
};
const ASK_SAVED = "Restore this version? It replaces the current saved profile.";
const ASK_UNSAVED = "Restore this version? Your unsaved edits will be replaced.";

test("E2E-11: the History control lists the saved versions newest first", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const { context, page } = await ownerPageTz(browser);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    await expect(Region(page)).toBeVisible({ timeout: QUICK });
    const items = VersionItems(page);
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText("2026-03-03 23:59 UTC");
    await expect(items.nth(0)).toContainText("Staff engineer");
    await expect(items.nth(0)).toContainText("Current");
    await expect(items.nth(1)).toContainText("2026-03-02 10:30 UTC");
    await expect(items.nth(1)).toContainText("Full-stack engineer");
    await expect(items.nth(2)).toContainText("2026-03-01 09:15 UTC");
    await expect(items.nth(2)).toContainText("Frontend engineer");
    await expect(RestoreOf(items.nth(0))).toHaveCount(0);
    await expect(RestoreOf(items.nth(1))).toHaveCount(1);
    await expect(RestoreOf(items.nth(2))).toHaveCount(1);
    await expect(Button(page, "History")).toHaveAttribute("aria-expanded", "true");
  } finally {
    await context.close();
  }
});

test("E2E-12: each version shows its saved time in UTC", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  await putProfile(base, "Full-stack engineer");
  await putProfile(base, "Staff engineer");
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    const items = VersionItems(page);
    await expect(items).toHaveCount(3);
    const order = ["Staff engineer", "Full-stack engineer", "Frontend engineer"];
    const stored = pVersions().reverse();
    for (let i = 0; i < 3; i++) {
      await expect(items.nth(i)).toContainText(order[i]);
      const iso = stored[i].savedAt;
      const time = items.nth(i).locator("time");
      await expect(time).toHaveAttribute("datetime", iso);
      await expect(time).toHaveText(iso.slice(0, 10) + " " + iso.slice(11, 16) + " UTC");
    }
  } finally {
    await context.close();
  }
});

test("E2E-13: restoring an older version makes it the saved profile", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  await putProfile(base, "Full-stack engineer");
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    await RestoreOf(VersionItems(page).nth(1)).click();
    await expect(page.getByText(ASK_SAVED)).toBeVisible();
    await Button(page, "Confirm restore").click();
    await expect(Headline(page)).toHaveValue("Frontend engineer");
    await expect(Restored(page)).toBeVisible();
    await expect(Saved(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);
    const items = VersionItems(page);
    await expect(items).toHaveCount(3, { timeout: 15000 });
    await expect(items.nth(0)).toContainText("Frontend engineer");
    await expect(items.nth(0)).toContainText("Current");
    await expect(items.nth(1)).toContainText("Full-stack engineer");
    await expect(items.nth(2)).toContainText("Frontend engineer");
    expect(headlines()).toEqual(["Frontend engineer", "Full-stack engineer", "Frontend engineer"]);
  } finally {
    await context.close();
  }
});

test("E2E-14: a restore counts as a change not live", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  await putProfile(base, "Full-stack engineer");
  writeDbFile({
    publishState: { lastPublishedAt: "2020-01-01T00:00:00.000Z" },
    updatedAt: { ...(readDbFile().updatedAt as object), profile: "2019-12-31T00:00:00.000Z" },
  });
  const { context, page } = await ownerPage(browser);
  try {
    await expect(top(page, "No changes waiting")).toBeVisible();
    await Go(page, "Profile");
    await openHistory(page);
    const items = VersionItems(page);
    await expect(items).toHaveCount(2);
    await RestoreOf(items.filter({ hasText: "Frontend engineer" })).click();
    await Button(page, "Confirm restore").click();
    await expect(top(page, "1 change not live")).toBeVisible({ timeout: 15000 });
  } finally {
    await context.close();
  }
});

test("E2E-16: cancelling a restore changes nothing", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const { context, page } = await ownerPage(browser);
  try {
    const log = histRequests(page);
    await Go(page, "Profile");
    await openHistory(page);
    await RestoreOf(VersionItems(page).nth(2)).click();
    await expect(page.getByText(ASK_SAVED)).toBeVisible();
    await Button(page, "Cancel restore").click();
    await expect(Button(page, "Confirm restore")).toHaveCount(0);
    await expect(Headline(page)).toHaveValue("Staff engineer");
    await expect(VersionItems(page)).toHaveCount(3);
    expect(log.filter((e) => e.startsWith("POST"))).toEqual([]);
    expect(pVersions().length).toBe(3);
  } finally {
    await context.close();
  }
});

test("E2E-17: a restore with unsaved edits replaces them", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const { context, page } = await ownerPage(browser);
  try {
    const log = histRequests(page);
    await Go(page, "Profile");
    await openHistory(page);
    await expect(VersionItems(page)).toHaveCount(3);
    await Headline(page).fill("Typed headline");
    await EmailBox(page).fill("not-an-email");
    await expect(Unsaved(page)).toBeVisible();
    await RestoreOf(VersionItems(page).nth(2)).click();
    await expect(page.getByText(ASK_UNSAVED)).toBeVisible();
    await Button(page, "Cancel restore").click();
    await expect(Headline(page)).toHaveValue("Typed headline");
    await expect(EmailBox(page)).toHaveValue("not-an-email");
    await expect(Unsaved(page)).toBeVisible();
    expect(log.filter((e) => e.startsWith("POST"))).toEqual([]);
    expect(pVersions().length).toBe(3);
    await RestoreOf(VersionItems(page).nth(2)).click();
    await Button(page, "Confirm restore").click();
    await expect(Headline(page)).toHaveValue("Frontend engineer");
    await expect(EmailBox(page)).toHaveValue("frontend@example.com");
    await expect(Saved(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);
    expect(pVersions().length).toBe(4);
  } finally {
    await context.close();
  }
});

test("E2E-18: a failed restore keeps the profile and shows the failure", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    await expect(VersionItems(page)).toHaveCount(3);
    dbBreak();
    await RestoreOf(VersionItems(page).nth(1)).click();
    await Button(page, "Confirm restore").click();
    await expect(page.getByRole("alert").filter({ hasText: "The version could not be restored." })).toBeVisible({ timeout: 20000 });
    await expect(Headline(page)).toHaveValue("Staff engineer");
    await expect(Saved(page)).toBeVisible();
    await expect(VersionItems(page)).toHaveCount(3);
    await expect(VersionItems(page).nth(0)).toContainText("Current");
    dbRepair();
    expect(pVersions().length).toBe(3);
    expect((readDbFile().profile as { headline: string }).headline).toBe("Staff engineer");
  } finally {
    dbRepair();
    await context.close();
  }
});

test("E2E-19: a history that cannot load shows the failure, not an empty list", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Profile");
    await expect(Headline(page)).toHaveValue("Frontend engineer");
    dbBreak();
    await openHistory(page);
    await expect(page.getByRole("alert").filter({ hasText: "The history could not be loaded." })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText("No saved versions yet")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Restore", exact: true })).toHaveCount(0);
    dbRepair();
  } finally {
    dbRepair();
    await context.close();
  }
});

test("E2E-20: a profile with no versions says so", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  writeDbFile({ entryHistory: {} });
  const first = await ownerPage(browser);
  try {
    await Go(first.page, "Profile");
    await openHistory(first.page);
    await expect(first.page.getByText("No saved versions yet")).toBeVisible();
    await expect(VersionItems(first.page)).toHaveCount(0);
    await expect(first.page.getByRole("button", { name: "Restore", exact: true })).toHaveCount(0);
  } finally {
    await first.context.close();
  }
  dbReset();
  const second = await ownerPage(browser);
  try {
    await Go(second.page, "Profile");
    await expect(second.page.getByText("No profile has been saved yet.")).toBeVisible();
    await openHistory(second.page);
    await expect(second.page.getByText("No saved versions yet")).toBeVisible();
    await expect(VersionItems(second.page)).toHaveCount(0);
    await expect(second.page.getByRole("button", { name: "Restore", exact: true })).toHaveCount(0);
  } finally {
    await second.context.close();
  }
});

test("E2E-21: autosave and Save add versions to the open history", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    const items = VersionItems(page);
    await expect(items).toHaveCount(1);
    await expect(items.nth(0)).toContainText("Current");
    await Headline(page).fill("Autosaved headline");
    await expect(Saved(page)).toBeVisible({ timeout: 15000 });
    await expect(items).toHaveCount(2, { timeout: 15000 });
    await expect(items.nth(0)).toContainText("Autosaved headline");
    await expect(items.nth(0)).toContainText("Current");
    await expect(items.nth(1)).not.toContainText("Current");
    await Button(page, "Save").click();
    await expect(page.getByRole("status").filter({ hasText: "Profile saved" })).toBeVisible();
    expect(pVersions().length).toBe(2);
    await expect(items).toHaveCount(2);
    await Headline(page).fill("Manual headline");
    await Button(page, "Save").click();
    await expect(items).toHaveCount(3, { timeout: 15000 });
    await expect(items.nth(0)).toContainText("Manual headline");
    expect(headlines()).toEqual(["Frontend engineer", "Autosaved headline", "Manual headline"]);
  } finally {
    await context.close();
  }
});

test("E2E-22: nothing is requested while the history is closed", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Frontend engineer");
  const { context, page } = await ownerPage(browser);
  try {
    const log = histRequests(page);
    await Go(page, "Profile");
    await Headline(page).fill("Closed edit");
    await expect(Saved(page)).toBeVisible({ timeout: 15000 });
    expect(log).toEqual([]);
    await openHistory(page);
    await expect.poll(() => log).toEqual(["GET /api/admin/history/profile/"]);
    await openHistory(page);
    await Headline(page).fill("Closed again");
    await expect(Saved(page)).toBeVisible({ timeout: 15000 });
    expect(log).toEqual(["GET /api/admin/history/profile/"]);
    await expect(Region(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-23: a restore works after the profile changed elsewhere", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    await expect(VersionItems(page)).toHaveCount(3);
    await putProfile(base, "Fourth engineer");
    await RestoreOf(VersionItems(page).nth(2)).click();
    await Button(page, "Confirm restore").click();
    await expect(Headline(page)).toHaveValue("Frontend engineer");
    await expect(Saved(page)).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "could not" })).toHaveCount(0);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    const items = VersionItems(page);
    await expect(items).toHaveCount(5, { timeout: 15000 });
    await expect(items.nth(0)).toContainText("Frontend engineer");
    await expect(items.nth(0)).toContainText("Current");
    await expect(items.nth(1)).toContainText("Fourth engineer");
    expect(pVersions().map((v) => v.id)).toEqual(["1", "2", "3", "4", "5"]);
    expect((readDbFile().profile as { headline: string }).headline).toBe("Frontend engineer");
  } finally {
    await context.close();
  }
});

test("E2E-24: a version that names a deleted photo restores as it was", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  writeDbFile({
    entryHistory: {
      profile: {
        profile: [
          { id: "1", savedAt: "2026-03-01T09:15:00.000Z", data: P("Frontend engineer", { photo: "/images/deleted-photo.png" }) },
          { id: "2", savedAt: "2026-03-02T10:30:45.000Z", data: P("Staff engineer") },
        ],
      },
    },
  });
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    await RestoreOf(VersionItems(page).nth(1)).click();
    await Button(page, "Confirm restore").click();
    await expect(PhotoPath(page)).toHaveValue("/images/deleted-photo.png");
    await expect(Saved(page)).toBeVisible();
    await expect(Restored(page)).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "could not" })).toHaveCount(0);
    expect((readDbFile().profile as { photo: string }).photo).toBe("/images/deleted-photo.png");
  } finally {
    await context.close();
  }
});

test("E2E-25: the history fits a 375 px screen", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const { context, page } = await ownerPage(browser, 375, 800);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    const items = VersionItems(page);
    await expect(items).toHaveCount(3);
    const dims = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(dims.scroll).toBeLessThanOrEqual(375);
    expect(dims.inner).toBe(375);
    for (const i of [1, 2]) {
      const button = RestoreOf(items.nth(i));
      await button.scrollIntoViewIfNeeded();
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  } finally {
    await context.close();
  }
});

test("E2E-26: the history uses the theme tokens in both themes", async ({ browser }) => {
  const base = baseUrlOf();
  await putProfile(base, "Staff engineer");
  await plantV3(base);
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Profile");
    await openHistory(page);
    const items = VersionItems(page);
    await expect(items).toHaveCount(3);
    const css = (loc: Locator, prop: string): Promise<string> => loc.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
    const seen: Record<string, string> = {};
    for (const theme of ["light", "dark"]) {
      const html = page.locator("html");
      if ((await html.getAttribute("data-theme")) !== theme) {
        const toggle = theme === "dark" ? "Switch to dark mode" : "Switch to light mode";
        await Button(page, toggle).click();
      }
      await expect(html).toHaveAttribute("data-theme", theme);
      const restore = RestoreOf(items.nth(1));
      const history = Button(page, "History");
      const span = items.nth(1).locator("span").filter({ hasText: "Full-stack engineer" }).first();
      const heading = Heading(page, 2, "Profile");
      const rBg = await css(restore, "background-color");
      expect(await css(history, "background-color")).toBe(rBg);
      expect(await css(history, "color")).toBe(await css(restore, "color"));
      expect(await css(span, "color")).toBe(await css(heading, "color"));
      seen[theme] = rBg;
    }
    expect(seen.light).not.toBe(seen.dark);
  } finally {
    await context.close();
  }
});

function readSrc(rel: string): string {
  return fs.readFileSync(rel, "utf8");
}

test("E2E-28: the profile history guards hold for the server, client and import rules", async () => {
  const { execFileSync } = await import("node:child_process");
  const sql = readSrc("src/lib/server/historySql.ts");
  expect(sql.startsWith('import "server-only";')).toBe(true);
  expect(sql).toMatch(/HISTORY_LIMIT[^=\n]*=\s*20\b/);
  expect(sql).toContain("kind = 'profile'");
  expect(sql).toContain("PROFILE_HISTORY_ITEM");
  expect(sql).toContain("on conflict (id) do update");
  expect(sql).toContain("is distinct from");
  expect(sql).not.toContain("check (kind");

  const store = readSrc("src/lib/server/historyStore.ts");
  const route = readSrc("src/app/api/admin/history/profile/route.ts");
  expect(store.startsWith('import "server-only";')).toBe(true);
  expect(store).toContain("createProfileHistoryService");
  for (const text of [store, route]) {
    for (const word of ["admin/sections", "admin/counts", "PanelNav", "Overview", "panel.module", "revalidate"]) {
      expect(text).not.toContain(word);
    }
  }

  expect(route.indexOf("getPanelState")).toBeGreaterThanOrEqual(0);
  expect(route.indexOf("getPanelState")).toBeLessThan(route.indexOf("request.json"));
  const methods = [...route.matchAll(/export\s+(?:async\s+function|function|const)\s+([A-Z]+)\b/g)].map((m) => m[1]).sort();
  expect(methods).toEqual(["GET", "POST"]);
  expect(route).toContain("force-dynamic");
  expect(route).toContain("no-store");

  const clientFiles = [
    "src/lib/admin/history.ts",
    "src/lib/admin/historyClient.ts",
    "src/app/components/admin/HistoryPanel.tsx",
    "src/app/components/admin/ProfileEditor.tsx",
  ];
  const banned = [/#[0-9a-fA-F]{3,8}\b/, /\b(rgb|rgba|hsl|hsla|oklch)\(/, /dark:/, /<img/, /console\./, /process\.env/, /localStorage/, /sessionStorage/];
  for (const file of clientFiles) {
    const text = readSrc(file);
    for (const pattern of banned) expect(pattern.test(text), `${file} ${pattern}`).toBe(false);
    const lower = text.toLowerCase();
    for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only"]) {
      expect(lower.includes(word), `${file} ${word}`).toBe(false);
    }
  }
  for (const file of ["src/lib/admin/history.ts", "src/lib/admin/historyClient.ts"]) {
    const bad = readSrc(file)
      .split("\n")
      .filter((line) => /^\s*(import|export)\b/.test(line) && !/^\s*(import|export)\s+type\b/.test(line) && line.includes('from "@/lib/admin/'));
    expect(bad, file).toEqual([]);
  }

  expect(readSrc("src/app/components/admin/ProfileEditor.tsx")).toContain("HistoryPanel");
  expect(readSrc("src/app/components/admin/ProfileEditor.tsx")).toContain("useAutosave");
  expect(readSrc("src/app/components/admin/HistoryPanel.tsx")).toContain("profile");

  const listed = execFileSync(
    "git",
    ["grep", "-l", "-E", "history/profile|createProfileHistoryService|loadProfileHistory|restoreProfileVersion|PROFILE_HISTORY", "--", "src"],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter(Boolean);
  expect(listed.length).toBeGreaterThan(0);
  const allowed = ["src/app/components/admin/", "src/lib/admin/", "src/lib/server/", "src/app/api/admin/", "src/app/bright-warm-greenhouse/"];
  for (const file of listed) {
    expect(allowed.some((prefix) => file.startsWith(prefix)), file).toBe(true);
  }
});

test("E2E-29: the documents describe the profile history route", async () => {
  const claude = readSrc("CLAUDE.md");
  expect(claude).toContain("/api/admin/history/profile/");
  expect(claude).toContain("src/app/api/admin/history/profile/route.ts");
  expect(claude).toContain("last 20 saves of the profile");
  const reference = readSrc("Reference.md");
  expect(reference).toContain("/api/admin/history/profile/");
  expect(reference).toContain("No saved versions yet");
});
