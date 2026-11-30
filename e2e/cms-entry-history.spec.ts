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

const HIST = "/api/admin/history/";
const histGet = (base: string, query: string, claims: Claims | null = OWNER()) => apiCall(base, "get", HIST + query, claims);
const histPost = (base: string, body?: unknown, claims: Claims | null = OWNER()) => apiCall(base, "post", HIST, claims, body);
const expData = (company: string) => ({ ...EXP, company });
type WireVersion = { id: string; savedAt: string; title: string; status: string | null; current: boolean };
const versionsOf = (json: unknown): WireVersion[] => (json as { versions: WireVersion[] }).versions;

test("E2E-07: the owner lists the versions of an entry newest first, without content", async () => {
  const base = baseUrlOf();
  const x = await seedExpId(base);
  const D = (company: string) => expData(company);
  writeDbFile({
    entryHistory: {
      experience: {
        [x]: [
          { id: "1", savedAt: "2026-03-01T09:15:00.000Z", data: D("Acme") },
          { id: "2", savedAt: "2026-03-02T10:30:45.000Z", data: D("Acme Pte") },
          { id: "3", savedAt: "2026-03-03T23:59:59.000Z", data: D("Acme Pte Ltd") },
        ],
      },
    },
  });
  const result = await withRequest(base, async (request) => {
    const response = await request.get(HIST + "?section=experience&id=" + x, { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
    return { status: response.status(), cache: response.headers()["cache-control"] ?? "", text: await response.text() };
  });
  expect(result.status).toBe(200);
  expect(result.cache).toContain("no-store");
  expect(JSON.parse(result.text)).toEqual({
    versions: [
      { id: "3", savedAt: "2026-03-03T23:59:59.000Z", title: "Senior Engineer, Acme Pte Ltd", status: null, current: true },
      { id: "2", savedAt: "2026-03-02T10:30:45.000Z", title: "Senior Engineer, Acme Pte", status: null, current: false },
      { id: "1", savedAt: "2026-03-01T09:15:00.000Z", title: "Senior Engineer, Acme", status: null, current: false },
    ],
  });
  expect(result.text).not.toContain("Built things");
});

test("E2E-08: a post version lists its title and Draft or Published status", async () => {
  const base = baseUrlOf();
  await seedPostT(base, "Hello", false);
  await putPost(base, postContent("Hello again", true));
  const reply = await histGet(base, "?section=blog-posts&id=hello-world");
  expect(reply.status).toBe(200);
  const versions = versionsOf(reply.json);
  expect(versions.length).toBe(2);
  expect(versions[0]).toMatchObject({ title: "Hello again", status: "Draft", current: true, id: "2" });
  expect(versions[1]).toMatchObject({ title: "Hello", status: "Published", current: false, id: "1" });
});

test("E2E-09: an item with no versions lists an empty history", async () => {
  const base = baseUrlOf();
  const l = await seedProjId(base, "Legacy");
  writeDbFile({ entryHistory: {} });
  for (const query of [
    "?section=projects&id=" + l,
    "?section=projects&id=44444444-4444-4444-8444-444444444444",
    "?section=blog-posts&id=no-such-post",
  ]) {
    const reply = await histGet(base, query);
    expect(reply.status, query).toBe(200);
    expect(reply.json, query).toEqual({ versions: [] });
  }
});

test("E2E-10: restoring an older entry version makes it current and records a new version", async () => {
  const base = baseUrlOf();
  const x = await seedExpId(base);
  await putList(base, "experience", x, expData("Acme Pte"));
  await putList(base, "experience", x, expData("Acme Pte Ltd"));
  const file = readDbFile();
  const updatedAt = { ...((file.updatedAt as Record<string, Record<string, string>> | undefined) ?? {}) };
  updatedAt.experience = { ...(updatedAt.experience ?? {}), [x]: "2020-01-01T00:00:00.000Z" };
  writeDbFile({ updatedAt });

  const restore = await histPost(base, { section: "experience", id: x, versionId: "1" });
  expect(restore.status).toBe(200);
  expect(restore.json).toEqual({ restored: true });

  const list = await apiCall(base, "get", "/api/admin/experience/", OWNER());
  const entries = (list.json as { entries: { id: string; position: number; content: { company: string; title: string } }[] }).entries;
  const entry = entries.find((e) => e.id === x);
  expect(entry?.content.company).toBe("Acme");
  expect(entry?.content.title).toBe("Senior Engineer");
  expect(entry?.position).toBe(0);

  const history = await histGet(base, "?section=experience&id=" + x);
  const versions = versionsOf(history.json);
  expect(versions.length).toBe(4);
  expect(versions[0]).toMatchObject({ id: "4", title: "Senior Engineer, Acme", current: true });
  expect(versions.map((v) => v.id)).toEqual(["4", "3", "2", "1"]);
  const stamp = (readDbFile().updatedAt as Record<string, Record<string, string>>).experience[x];
  expect(new Date(stamp).getTime()).toBeGreaterThan(new Date("2025-01-01T00:00:00.000Z").getTime());
});

test("E2E-11: restoring a post version restores its content and draft state under the same slug", async () => {
  const base = baseUrlOf();
  await seedPostT(base, "Hello", false);
  await putPost(base, postContent("Hello again", true));
  type PostReply = { entry: { id: string; content: { title: string; draft: boolean; slug: string } } };

  const first = await histPost(base, { section: "blog-posts", id: "hello-world", versionId: "1" });
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ restored: true });
  const afterFirst = (await apiCall(base, "get", "/api/admin/blog-posts/?slug=hello-world", OWNER())).json as PostReply;
  expect(afterFirst.entry.content.title).toBe("Hello");
  expect(afterFirst.entry.content.draft).toBe(false);
  expect(afterFirst.entry.id).toBe("hello-world");
  expect(afterFirst.entry.content.slug).toBe("hello-world");

  const second = await histPost(base, { section: "blog-posts", id: "hello-world", versionId: "2" });
  expect(second.status).toBe(200);
  expect(second.json).toEqual({ restored: true });
  const afterSecond = (await apiCall(base, "get", "/api/admin/blog-posts/?slug=hello-world", OWNER())).json as PostReply;
  expect(afterSecond.entry.content.title).toBe("Hello again");
  expect(afterSecond.entry.content.draft).toBe(true);
  expect(afterSecond.entry.id).toBe("hello-world");
  expect(afterSecond.entry.content.slug).toBe("hello-world");

  const all = (await apiCall(base, "get", "/api/admin/blog-posts/", OWNER())).json as { entries: unknown[] };
  expect(all.entries.length).toBe(1);
});

test("E2E-12: invalid and unknown requests are refused and change nothing", async () => {
  const base = baseUrlOf();
  const a = await seedExpId(base);
  await putList(base, "experience", a, expData("Acme Pte"));
  await putList(base, "experience", a, expData("Acme Pte Ltd"));
  const b = await idOf(base, "/api/admin/experience/", { position: 1, content: { ...EXP, title: "Other" } });

  const invalid = { error: "invalid" };
  const posts: [string, unknown, number, unknown][] = [
    ["1", { section: "experience", id: a, versionId: "99" }, 404, { error: "not-found" }],
    ["2", { section: "experience", id: a, versionId: "3" }, 400, invalid],
    ["3", { section: "profile", id: "profile", versionId: "1" }, 400, invalid],
    ["4", { section: "images", id: a, versionId: "1" }, 400, invalid],
    ["5", { section: "experience", id: "not-an-id", versionId: "1" }, 400, invalid],
    ["6", { section: "blog-posts", id: "Bad Slug", versionId: "1" }, 400, invalid],
    ["7", { section: "experience", id: a, versionId: "abc" }, 400, invalid],
    ["8", undefined, 400, invalid],
    ["9", { section: "experience", id: b, versionId: "3" }, 404, { error: "not-found" }],
  ];
  for (const [label, body, status, json] of posts) {
    const reply = await histPost(base, body);
    expect(reply.status, label).toBe(status);
    expect(reply.json, label).toEqual(json);
  }
  const gets: [string, string][] = [
    ["10", ""],
    ["11", "?section=profile&id=profile"],
    ["12", "?section=experience&id=not-an-id"],
  ];
  for (const [label, query] of gets) {
    const reply = await histGet(base, query);
    expect(reply.status, label).toBe(400);
    expect(reply.json, label).toEqual(invalid);
  }
  expect(dbVersions("experience", a).map((v) => v.id)).toEqual(["1", "2", "3"]);
  expect(dbVersions("experience", b).length).toBe(1);
  const element = stored("experience").find((e) => e.id === a);
  expect((element?.data as { company: string }).company).toBe("Acme Pte Ltd");
});

test("E2E-13: a signed-out or non-owner caller gets nothing and changes nothing", async () => {
  const base = baseUrlOf();
  const x = await seedExpId(base);
  await putList(base, "experience", x, expData("Acme Pte"));
  const restoreBody = { section: "experience", id: x, versionId: "1" };
  const query = "?section=experience&id=" + x;
  const cases: [string, Awaited<ReturnType<typeof apiCall>>, number, string][] = [
    ["signed-out GET", await histGet(base, query, null), 401, "not-signed-in"],
    ["signed-out POST", await histPost(base, restoreBody, null), 401, "not-signed-in"],
    ["non-owner GET", await histGet(base, query, NON_OWNER), 403, "not-allowed"],
    ["non-owner POST", await histPost(base, restoreBody, NON_OWNER), 403, "not-allowed"],
  ];
  for (const [label, reply, status, error] of cases) {
    expect(reply.status, label).toBe(status);
    expect(reply.json, label).toEqual({ error });
    for (const word of ["Senior Engineer", "Acme", "savedAt", "versions"]) expect(reply.text, label + " " + word).not.toContain(word);
  }
  expect(dbVersions("experience", x).length).toBe(2);
  const element = stored("experience").find((e) => e.id === x);
  expect((element?.data as { company: string }).company).toBe("Acme Pte");
});

test("E2E-14: a database failure answers 503 and loses nothing", async () => {
  const base = baseUrlOf();
  const x = await seedExpId(base);
  await putList(base, "experience", x, expData("Acme Pte"));
  await putList(base, "experience", x, expData("Acme Pte Ltd"));
  dbBreak();
  try {
    const listed = await histGet(base, "?section=experience&id=" + x);
    expect(listed.status).toBe(503);
    expect(listed.json).toEqual({ error: "unavailable" });
    const restored = await histPost(base, { section: "experience", id: x, versionId: "1" });
    expect(restored.status).toBe(503);
    expect(restored.json).toEqual({ error: "unavailable" });
  } finally {
    dbRepair();
  }
  expect(dbVersions("experience", x).length).toBe(3);
  const element = stored("experience").find((e) => e.id === x);
  expect((element?.data as { company: string }).company).toBe("Acme Pte Ltd");
});

async function pollPublic(base: string, check: () => Promise<boolean>): Promise<void> {
  await expect.poll(check, { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe(true);
  void base;
}

test("E2E-15: restoring a published post changes no public page until Publish", async () => {
  test.setTimeout(240000);
  const base = baseUrlOf();
  const feed = "<title><![CDATA[Hello]]></title>";
  await seedPostT(base, "Hello", false);
  expect((await apiCall(base, "post", "/api/admin/publish/", OWNER())).status).toBe(200);
  await pollPublic(base, async () => {
    const rss = await apiCall(base, "get", "/rss.xml", null);
    const page = await apiCall(base, "get", "/blog/hello-world/", null);
    return rss.text.includes(feed) && page.status === 200;
  });
  await putPost(base, postContent("Hello again", false));
  await putPost(base, postContent("Hello third", false));
  const restore = await histPost(base, { section: "blog-posts", id: "hello-world", versionId: "2" });
  expect(restore.status).toBe(200);

  const rssAfter = await apiCall(base, "get", "/rss.xml", null);
  const pageAfter = await apiCall(base, "get", "/blog/hello-world/", null);
  expect(rssAfter.text).toContain(feed);
  expect(rssAfter.text).not.toContain("Hello again");
  expect(pageAfter.text).toContain("Hello");
  expect(pageAfter.text).not.toContain("Hello again");

  expect((await apiCall(base, "post", "/api/admin/publish/", OWNER())).status).toBe(200);
  await pollPublic(base, async () => {
    const rss = await apiCall(base, "get", "/rss.xml", null);
    const page = await apiCall(base, "get", "/blog/hello-world/", null);
    return rss.text.includes("<title><![CDATA[Hello again]]></title>") && page.text.includes("Hello again");
  });
});

test("E2E-16: restoring a draft version of a published post removes it from the public site only after Publish", async () => {
  test.setTimeout(240000);
  const base = baseUrlOf();
  await seedPostT(base, "Hello", false);
  expect((await apiCall(base, "post", "/api/admin/publish/", OWNER())).status).toBe(200);
  await pollPublic(base, async () => (await apiCall(base, "get", "/rss.xml", null)).text.includes("<![CDATA[Hello]]>"));
  await putPost(base, postContent("Hello", true));
  await putPost(base, postContent("Hello", false));
  const restore = await histPost(base, { section: "blog-posts", id: "hello-world", versionId: "2" });
  expect(restore.status).toBe(200);
  expect((await apiCall(base, "post", "/api/admin/publish/", OWNER())).status).toBe(200);
  await pollPublic(base, async () => {
    const rss = await apiCall(base, "get", "/rss.xml", null);
    const map = await apiCall(base, "get", "/sitemap.xml", null);
    const page = await apiCall(base, "get", "/blog/hello-world/", null);
    return !rss.text.includes("<![CDATA[Hello]]>") && !map.text.includes("/blog/hello-world/") && page.status === 404;
  });
  const entry = (await apiCall(base, "get", "/api/admin/blog-posts/?slug=hello-world", OWNER())).json as { entry: { content: { draft: boolean } } };
  expect(entry.entry.content.draft).toBe(true);
});

test("E2E-31: the history files keep their server-only, cap and owner-check rules", async () => {
  const read = (path: string): string => fs.readFileSync(path, "utf8");
  const firstLine = (text: string): string => text.split("\n").find((l) => l.trim() !== "") ?? "";
  const sql = read("src/lib/server/historySql.ts");
  const storeText = read("src/lib/server/historyStore.ts");
  const route = read("src/app/api/admin/history/route.ts");

  expect(firstLine(sql).trim()).toBe('import "server-only";');
  expect(sql).toMatch(/HISTORY_LIMIT[^=\n]*=\s*20\b/);
  for (const piece of ["create table if not exists entry_versions", "kind text not null", "enable row level security", "is distinct from"]) {
    expect(sql, piece).toContain(piece);
  }
  expect(sql).not.toMatch(/check\s*\(\s*kind/);
  const capped =
    /limit\s+(19\b|\$\{\s*HISTORY_LIMIT\s*-\s*1\s*\})/.test(sql) ||
    (/limit\s+\$\{\s*[A-Za-z_]+\s*\}/.test(sql) && /=\s*HISTORY_LIMIT\s*-\s*1/.test(sql));
  expect(capped).toBe(true);

  expect(firstLine(storeText).trim()).toBe('import "server-only";');
  for (const [name, text] of [["historyStore.ts", storeText], ["route.ts", route]] as const) {
    for (const word of ["admin/sections", "admin/counts", "PanelNav", "Overview", "panel.module", "revalidate"]) {
      expect(text, name + " " + word).not.toContain(word);
    }
  }
  const guard = route.indexOf("getPanelState");
  expect(guard).toBeGreaterThanOrEqual(0);
  const search = route.indexOf("searchParams");
  const json = route.indexOf("request.json");
  if (search >= 0) expect(guard).toBeLessThan(search);
  if (json >= 0) expect(guard).toBeLessThan(json);
  const methods = [...route.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map((m) => m[1]).sort();
  expect(methods).toEqual(["GET", "POST"]);
});
