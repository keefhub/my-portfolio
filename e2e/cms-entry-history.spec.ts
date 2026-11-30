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
void [seedExp, seedProjA, seedProjB, seedCert, seedTech, seedProfile, seedPost, NON_OWNER, ownerPageTz, VersionItems, dbRepair, writeDbFile, dbBreak, ownerPage, Go, Edit, Row, Title, Heading, Button, Saved, Unsaved, Nav, Bar, Sheet];

const EXP = { year: "2022", title: "Senior Engineer", company: "Acme", duration: "2 years", description: "Built things", details: [] };
const seedExpId = (base: string) => idOf(base, "/api/admin/experience/", { position: 0, content: EXP });
const projContent = (title: string) => ({ title, shortDesc: "My site", description: [], tech: [], github: "", demo: "" });
const seedProjId = (base: string, title: string, position = 0) => idOf(base, "/api/admin/projects/", { position, content: projContent(title) });
const certContent = (name: string, url: string) => ({ name, icon: "/badges/cloud.png", url });
const seedCertId = (base: string, name: string, url: string) => idOf(base, "/api/admin/certifications/", { position: 0, content: certContent(name, url) });
const seedTechId = (base: string) =>
  idOf(base, "/api/admin/tech-stack/", { position: 0, content: { category: "Languages", tools: [{ name: "Go", icon: "/icons/go.svg" }] } });
const postContent = (title: string, draft: boolean) => ({
  title, excerpt: "Excerpt", date: "2026-03-01", slug: "hello-world", tags: [], draft, featured: false, coverImage: "", coverAlt: "", body: "Body",
});
const seedPostT = (base: string, title: string, draft: boolean) => add(base, "/api/admin/blog-posts/", { content: postContent(title, draft) });
const putPost = async (base: string, content: unknown) => {
  const r = await apiCall(base, "put", "/api/admin/blog-posts/?id=hello-world", OWNER(), { content });
  expect(r.status).toBe(200);
};
const putList = async (base: string, route: string, id: string, content: unknown) => {
  const r = await apiCall(base, "put", "/api/admin/" + route + "/?id=" + id, OWNER(), { content });
  expect(r.status).toBe(200);
};

test.beforeEach(() => {
  dbReset();
});

type Stored = { id?: string; slug?: string; position?: number; status?: string; data: unknown };
const stored = (key: string): Stored[] => (readDbFile()[key] as Stored[] | undefined) ?? [];

test("E2E-01: creating an item records its first version in the same write", async () => {
  const base = baseUrlOf();
  const expId = await seedExpId(base);
  const projId = await seedProjId(base, "Portfolio");
  const certId = await seedCertId(base, "AWS Cloud Practitioner", "https://example.test/c1");
  const techId = await seedTechId(base);
  await seedPostT(base, "Hello", false);

  const cases: [string, string][] = [
    ["experience", expId], ["projects", projId], ["certifications", certId], ["tech_categories", techId], ["blog_posts", "hello-world"],
  ];
  for (const [key, id] of cases) {
    const versions = dbVersions(key, id);
    expect(versions.length, key).toBe(1);
    const v = versions[0];
    expect(v.id).toBe("1");
    expect(new Date(v.savedAt).toISOString()).toBe(v.savedAt);
    expect(Math.abs(Date.now() - new Date(v.savedAt).getTime())).toBeLessThan(60000);
    const element = stored(key).find((e) => (e.id ?? e.slug) === id);
    expect(element, key).toBeDefined();
    expect(v.data).toEqual(element?.data);
    if (key === "blog_posts") expect(v.status).toBe("published");
    else expect("status" in v).toBe(false);
    const keys = Object.keys(element ?? {}).sort();
    expect(keys).toEqual(key === "blog_posts" ? ["data", "slug", "status"] : ["data", "id", "position"]);
  }
});

test("E2E-02: each changed save adds a version in order", async () => {
  const base = baseUrlOf();
  const id = await seedExpId(base);
  await putList(base, "experience", id, { ...EXP, company: "Acme Pte" });
  await putList(base, "experience", id, { ...EXP, company: "Acme Pte Ltd" });
  const versions = dbVersions("experience", id);
  expect(versions.map((v) => v.data.company)).toEqual(["Acme", "Acme Pte", "Acme Pte Ltd"]);
  expect(versions.map((v) => v.id)).toEqual(["1", "2", "3"]);
  const times = versions.map((v) => new Date(v.savedAt).getTime());
  expect(times).toEqual([...times].sort((a, b) => a - b));
});

test("E2E-03: a save with the same content adds no version, key order ignored, posts compare status too", async () => {
  const base = baseUrlOf();
  const url1 = "https://example.test/c1";
  const c = await seedCertId(base, "AWS Cloud Practitioner", url1);
  await putList(base, "certifications", c, certContent("AWS Cloud Practitioner", url1));
  await putList(base, "certifications", c, certContent("AWS Cloud Practitioner", url1));
  expect(dbVersions("certifications", c).length).toBe(1);
  const url2 = "https://example.test/c2";
  await putList(base, "certifications", c, certContent("AWS Cloud Practitioner", url2));
  await putList(base, "certifications", c, certContent("AWS Cloud Practitioner", url2));
  expect(dbVersions("certifications", c).length).toBe(2);
  await putList(base, "certifications", c, { url: url2, icon: "/badges/cloud.png", name: "AWS Cloud Practitioner" });
  expect(dbVersions("certifications", c).length).toBe(2);

  await seedPostT(base, "Hello", false);
  await putPost(base, postContent("Hello", false));
  expect(dbVersions("blog_posts", "hello-world").length).toBe(1);
  await putPost(base, postContent("Hello", true));
  const afterStatus = dbVersions("blog_posts", "hello-world");
  expect(afterStatus.length).toBe(2);
  expect(afterStatus[afterStatus.length - 1].status).toBe("draft");
  await putPost(base, postContent("Hello", true));
  expect(dbVersions("blog_posts", "hello-world").length).toBe(2);
});

test("E2E-04: saving a legacy entry unchanged adds none, the first real change adds one", async () => {
  const base = baseUrlOf();
  const p = await seedProjId(base, "Portfolio");
  writeDbFile({ entryHistory: {} });
  await putList(base, "projects", p, projContent("Portfolio"));
  expect(dbVersions("projects", p).length).toBe(0);
  await putList(base, "projects", p, projContent("Portfolio 2"));
  const versions = dbVersions("projects", p);
  expect(versions.length).toBe(1);
  expect(versions[0].data.title).toBe("Portfolio 2");
  expect(versions[0].id).toBe("1");
});

test("E2E-05: history is capped at 20 per item and never prunes another item", async () => {
  const base = baseUrlOf();
  const p = await seedProjId(base, "Portfolio 1");
  const o = await seedProjId(base, "Other", 1);
  for (let n = 2; n <= 20; n++) await putList(base, "projects", p, projContent("Portfolio " + n));
  let versions = dbVersions("projects", p);
  expect(versions.length).toBe(20);
  expect(versions[0].data.title).toBe("Portfolio 1");
  expect(versions[versions.length - 1].data.title).toBe("Portfolio 20");
  await putList(base, "projects", p, projContent("Portfolio 21"));
  versions = dbVersions("projects", p);
  expect(versions.length).toBe(20);
  expect(versions[0].data.title).toBe("Portfolio 2");
  expect(versions[versions.length - 1].data.title).toBe("Portfolio 21");
  expect(versions.map((v) => v.id)).toEqual(Array.from({ length: 20 }, (_, i) => String(i + 2)));
  const other = dbVersions("projects", o);
  expect(other.length).toBe(1);
  expect(other[0].data.title).toBe("Other");
  const element = stored("projects").find((e) => e.id === p);
  expect((element?.data as { title: string }).title).toBe("Portfolio 21");
});

test("E2E-06: reorder and refused writes record nothing, delete drops the history", async () => {
  const base = baseUrlOf();
  const a = await seedProjId(base, "Portfolio");
  const b = await seedProjId(base, "Beta", 1);
  await seedPostT(base, "Hello", false);
  const reorder = await apiCall(base, "patch", "/api/admin/projects/", OWNER(), { changes: [{ id: a, position: 1 }, { id: b, position: 0 }] });
  expect(reorder.status).toBe(200);
  expect(dbVersions("projects", a).length).toBe(1);
  expect(dbVersions("projects", b).length).toBe(1);
  const ghostId = "22222222-2222-4222-8222-222222222222";
  const ghost = await apiCall(base, "put", "/api/admin/projects/?id=" + ghostId, OWNER(), { content: projContent("Ghost") });
  expect(ghost.status).toBe(404);
  const history = (readDbFile().entryHistory ?? {}) as Record<string, Record<string, unknown>>;
  expect(Object.keys(history.projects ?? {})).not.toContain(ghostId);
  const del = await apiCall(base, "delete", "/api/admin/projects/?id=" + a, OWNER());
  expect(del.status).toBe(200);
  expect(dbVersions("projects", a)).toEqual([]);
  expect(dbVersions("projects", b).length).toBe(1);
  const delPost = await apiCall(base, "delete", "/api/admin/blog-posts/?id=hello-world", OWNER());
  expect(delPost.status).toBe(200);
  expect(dbVersions("blog_posts", "hello-world")).toEqual([]);
  await seedPostT(base, "Hello", false);
  const again = dbVersions("blog_posts", "hello-world");
  expect(again.length).toBe(1);
  expect(again[0].id).toBe("1");
});
