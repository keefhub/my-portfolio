import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const ROOT = process.cwd();
const BEFORE = "2026-01-15T09:00:00.000Z";
const PUBLISHED = "2026-01-15T10:00:00.000Z";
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

const OTHER = (): Claims => ({ sub: "other-1", email: "someone.else@example.test", name: "Other Test", emailVerified: true });
const Top = (page: Page): Locator => page.locator('section[aria-label="Admin"] > header');

function dbRepair(): void {
  const file = { ...readDbFile() };
  delete file.unreachable;
  fs.writeFileSync(DB_FILE, JSON.stringify(file));
}

function writeDbFile(patch: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), ...patch }));
}

// Writes the top-level edit-time map; adds no key to any stored element.
function backdate(): void {
  const file = readDbFile();
  const map: Record<string, unknown> = {};
  const keys: [string, string][] = [
    ["experience", "id"],
    ["projects", "id"],
    ["certifications", "id"],
    ["tech_categories", "id"],
    ["blog_posts", "slug"],
  ];
  for (const [table, idKey] of keys) {
    const entries: Record<string, string> = {};
    const list = file[table];
    if (Array.isArray(list)) {
      for (const element of list) {
        const id = (element as Record<string, unknown>)[idKey];
        if (typeof id === "string") entries[id] = BEFORE;
      }
    }
    map[table] = entries;
  }
  map.profile = BEFORE;
  writeDbFile({ updatedAt: map });
}

function markPublished(at: string): void {
  writeDbFile({ publishState: { lastPublishedAt: at } });
}

const STATUS = "/api/admin/publish/status/";

async function seed(base: string, url: string, body: unknown): Promise<string> {
  const result = await apiCall(base, "post", url, OWNER(), body);
  expect(result.status).toBe(200);
  const json = result.json as { id?: unknown; entry?: { id?: unknown } };
  const id = json.id ?? json.entry?.id;
  return typeof id === "string" ? id : "";
}

const EXP = { year: "2022", title: "Engineer", company: "Acme", duration: "2 years", description: "Built things", details: [] };
const projContent = (title: string, shortDesc: string) => ({ title, shortDesc, description: [], tech: [], github: "", demo: "" });
const CERT = { name: "Cloud Practitioner", icon: "/badges/cloud.png", url: "https://example.test/cloud" };
const TECH = { category: "Languages", tools: [{ name: "Go", icon: "/icons/go.svg" }] };
const PROFILE = { name: "Keith Lim", headline: "Engineer", about: ["Hello"], photo: "", email: "keith@example.com", resumeLink: "", socialLinks: [] };
const POST = { title: "Hello world", excerpt: "Excerpt", date: "2026-03-01", slug: "hello-world", tags: [], draft: false, featured: false, coverImage: "", coverAlt: "", body: "Body" };
const DRAFT = { ...POST, title: "Draft one", slug: "draft-one", draft: true };

const sExp = (b: string) => seed(b, "/api/admin/experience/", { position: 0, content: EXP });
const sProjP = (b: string, title = "Portfolio") => seed(b, "/api/admin/projects/", { position: 0, content: projContent(title, "My site") });
const sProjB = (b: string) => seed(b, "/api/admin/projects/", { position: 1, content: projContent("Beta", "Second") });
const sCert = (b: string) => seed(b, "/api/admin/certifications/", { position: 0, content: CERT });
const sTech = (b: string) => seed(b, "/api/admin/tech-stack/", { position: 0, content: TECH });
async function sProfile(b: string): Promise<void> {
  const r = await apiCall(b, "put", "/api/admin/profile/", OWNER(), PROFILE);
  expect(r.status).toBe(200);
}
const sPost = (b: string) => seed(b, "/api/admin/blog-posts/", { content: POST });
const sDraft = (b: string) => seed(b, "/api/admin/blog-posts/", { content: DRAFT });

async function save(base: string, url: string, body: unknown): Promise<void> {
  const r = await apiCall(base, "put", url, OWNER(), body);
  expect(r.status).toBe(200);
}

type Change = { section: string; id: string; title: string };
type Status = { lastPublishedAt: string | null; changes: Change[] };
async function status(base: string): Promise<Status> {
  const r = await apiCall(base, "get", STATUS, OWNER());
  expect(r.status).toBe(200);
  return r.json as Status;
}

async function rawGet(base: string): Promise<{ status: number; text: string; cache: string }> {
  return withRequest(base, async (request) => {
    const res = await request.get(STATUS, { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
    return { status: res.status(), text: await res.text(), cache: res.headers()["cache-control"] ?? "" };
  });
}

async function story1(base: string): Promise<{ expId: string }> {
  dbReset();
  const expId = await sExp(base);
  await sPost(base);
  await sProjP(base);
  await sProfile(base);
  backdate();
  markPublished(PUBLISHED);
  await save(base, "/api/admin/experience/?id=" + expId, { content: EXP });
  await save(base, "/api/admin/blog-posts/?id=hello-world", { content: POST });
  return { expId };
}

async function pollFeed(base: string, needle: string): Promise<void> {
  await expect
    .poll(async () => (await apiCall(base, "get", "/rss.xml", null)).text, { timeout: 60000, intervals: [1000, 2000, 3000] })
    .toContain(needle);
}

test.beforeEach(() => {
  dbReset();
});

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

test("E2E-01: the status lists the saved changes made after the last Publish, with their titles", async () => {
  const base = baseUrlOf();
  const { expId } = await story1(base);
  const r = await apiCall(base, "get", STATUS, OWNER());
  expect(r.status).toBe(200);
  const body = r.json as Status;
  expect(body.lastPublishedAt).toBe(PUBLISHED);
  expect(body.changes).toEqual([
    { section: "experience", id: expId, title: "Engineer, Acme" },
    { section: "blog-posts", id: "hello-world", title: "Hello world" },
  ]);
  expect(r.text).not.toContain("Portfolio");
  expect(r.text).not.toContain("Profile");
});

test("E2E-02: saving the same entry again counts it once", async () => {
  const base = baseUrlOf();
  dbReset();
  const expId = await sExp(base);
  await sPost(base);
  backdate();
  markPublished(PUBLISHED);
  const url = "/api/admin/experience/?id=" + expId;
  await save(base, url, { content: EXP });
  await save(base, url, { content: EXP });
  await save(base, url, { content: { ...EXP, title: "Staff" } });
  const body = await status(base);
  expect(body.changes).toEqual([{ section: "experience", id: expId, title: "Staff, Acme" }]);
  expect(body.changes).toHaveLength(1);
});

test("E2E-03: a save in each section, and a reorder, counts the touched records", async () => {
  const base = baseUrlOf();
  const cases: { name: string; titles: string[]; sections: string[]; act: (ids: Record<string, string>) => Promise<void> }[] = [
    { name: "profile", titles: ["Profile"], sections: ["profile"], act: () => save(base, "/api/admin/profile/", PROFILE) },
    { name: "cert", titles: ["Cloud Practitioner"], sections: ["certifications"], act: (i) => save(base, "/api/admin/certifications/?id=" + i.cert, { content: CERT }) },
    { name: "tech", titles: ["Languages"], sections: ["tech-stack"], act: (i) => save(base, "/api/admin/tech-stack/?id=" + i.tech, { content: TECH }) },
    { name: "draft", titles: ["Draft one"], sections: ["blog-posts"], act: () => save(base, "/api/admin/blog-posts/?id=draft-one", { content: DRAFT }) },
    {
      name: "reorder",
      titles: ["Beta", "Portfolio"],
      sections: ["projects", "projects"],
      act: async (i) => {
        const p = await withRequest(base, async (request) =>
          request.patch("/api/admin/projects/", {
            headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
            data: JSON.stringify({ changes: [{ id: i.projP, position: 1 }, { id: i.projB, position: 0 }] }),
            maxRedirects: 0,
          }),
        );
        expect(p.status()).toBe(200);
      },
    },
  ];
  for (const c of cases) {
    dbReset();
    const ids: Record<string, string> = {};
    ids.exp = await sExp(base);
    ids.projP = await sProjP(base);
    ids.projB = await sProjB(base);
    ids.cert = await sCert(base);
    ids.tech = await sTech(base);
    await sProfile(base);
    await sPost(base);
    await sDraft(base);
    backdate();
    markPublished(PUBLISHED);
    expect((await status(base)).changes, c.name + " before").toEqual([]);
    await c.act(ids);
    const after = await status(base);
    expect(after.changes.map((x) => x.title), c.name).toEqual(c.titles);
    expect(after.changes.map((x) => x.section), c.name).toEqual(c.sections);
  }
});

test("E2E-04: deleting a changed entry removes it from the count", async () => {
  const base = baseUrlOf();
  dbReset();
  const p = await sProjP(base);
  await sProjB(base);
  backdate();
  markPublished(PUBLISHED);
  await save(base, "/api/admin/projects/?id=" + p, { content: projContent("Portfolio", "My site") });
  expect((await status(base)).changes).toEqual([{ section: "projects", id: p, title: "Portfolio" }]);
  const del = await apiCall(base, "delete", "/api/admin/projects/?id=" + p, OWNER());
  expect(del.status).toBe(200);
  expect((await status(base)).changes).toEqual([]);
});

test("E2E-05: with no Publish recorded everything counts, and the profile joins once saved", async () => {
  const base = baseUrlOf();
  dbReset();
  await sExp(base);
  await sProjP(base);
  await sCert(base);
  await sTech(base);
  await sPost(base);
  await sDraft(base);
  // seeded order per the row: posts follow their slug order in the read
  const first = await status(base);
  expect(first.lastPublishedAt).toBeNull();
  expect(first.changes.map((c) => c.title)).toEqual(["Engineer, Acme", "Portfolio", "Cloud Practitioner", "Languages", "Draft one", "Hello world"]);
  await sProfile(base);
  const second = await status(base);
  expect(second.changes).toHaveLength(7);
  expect(second.changes[0]).toEqual({ section: "profile", id: "main", title: "Profile" });
});

test("E2E-06: the owner check comes before any database read", async () => {
  const base = baseUrlOf();
  dbReset();
  await sProjP(base, "Secret Project");
  markPublished(PUBLISHED);
  dbBreak();
  const anon = await apiCall(base, "get", STATUS, null);
  expect(anon.status).toBe(401);
  expect(anon.text).toBe('{"error":"not-signed-in"}');
  const other = await apiCall(base, "get", STATUS, OTHER());
  expect(other.status).toBe(403);
  expect(other.text).toBe('{"error":"not-allowed"}');
  expect(anon.text).not.toContain("Secret Project");
  expect(other.text).not.toContain("Secret Project");
});

test("E2E-07: the status is a no-store read-only route that answers 503 when the database is down", async () => {
  const base = baseUrlOf();
  dbReset();
  await sExp(base);
  const ok = await rawGet(base);
  expect(ok.status).toBe(200);
  expect(ok.cache).toContain("no-store");
  dbBreak();
  const down = await rawGet(base);
  expect(down.status).toBe(503);
  expect(down.text).toBe('{"error":"unavailable"}');
  expect(down.cache).toContain("no-store");
  dbRepair();
  expect((await apiCall(base, "post", STATUS, OWNER(), {})).status).toBe(405);
  expect((await apiCall(base, "put", STATUS, OWNER(), {})).status).toBe(405);
  expect((await apiCall(base, "delete", STATUS, OWNER())).status).toBe(405);
});

test("E2E-08: Publish records the time and the count returns to zero", async () => {
  const base = baseUrlOf();
  await story1(base);
  const t0 = Date.now();
  const pub = await withRequest(base, async (request) => {
    const res = await request.post("/api/admin/publish/", { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
    return { status: res.status(), text: await res.text(), cache: res.headers()["cache-control"] ?? "" };
  });
  const t1 = Date.now();
  expect(pub.status).toBe(200);
  expect(JSON.parse(pub.text)).toEqual({ published: true });
  expect(pub.cache).toContain("no-store");
  const state = readDbFile().publishState as { lastPublishedAt?: string } | undefined;
  const recorded = new Date(state?.lastPublishedAt ?? "").getTime();
  expect(recorded).toBeGreaterThanOrEqual(t0 - 2000);
  expect(recorded).toBeLessThanOrEqual(t1 + 2000);
  const body = await status(base);
  expect(body.lastPublishedAt).toBe(state?.lastPublishedAt);
  expect(body.changes).toEqual([]);
});

test("E2E-09: a failed Publish records nothing, and a repaired database still counts the changes", async () => {
  const base = baseUrlOf();
  await story1(base);
  dbBreak();
  const pub = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(pub.status).toBe(503);
  expect(pub.text).toBe('{"error":"unavailable"}');
  expect(readDbFile().publishState).toEqual({ lastPublishedAt: PUBLISHED });
  dbRepair();
  const body = await status(base);
  expect(body.lastPublishedAt).toBe(PUBLISHED);
  expect(body.changes).toHaveLength(2);
});

test("E2E-10: a save changes the count but not the public feed until Publish", async () => {
  const base = baseUrlOf();
  dbReset();
  await sPost(base);
  const first = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(first.status).toBe(200);
  await pollFeed(base, "Hello world");
  await save(base, "/api/admin/blog-posts/?id=hello-world", { content: { ...POST, title: "Hello again" } });
  const body = await status(base);
  expect(body.changes).toEqual([{ section: "blog-posts", id: "hello-world", title: "Hello again" }]);
  const rss = await apiCall(base, "get", "/rss.xml", null);
  expect(rss.text).toContain("Hello world");
  expect(rss.text).not.toContain("Hello again");
  const sitemap = await apiCall(base, "get", "/sitemap.xml", null);
  expect(sitemap.status).toBe(200);
  const second = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(second.status).toBe(200);
  await pollFeed(base, "Hello again");
  expect((await status(base)).changes).toEqual([]);
});

test("E2E-11: the status route, the Publish order and the storage module follow the rules", () => {
  const route = read("src/app/api/admin/publish/status/route.ts");
  expect(route).toContain("export async function GET");
  expect(route).toContain("no-store");
  for (const bad of ["export async function POST", "export async function PUT", "export async function PATCH", "export async function DELETE", "process.env", "fetch(", "cookies(", "headers("]) {
    expect(route.includes(bad), "status route must not contain " + bad).toBe(false);
  }
  expect(route.indexOf("getPanelState(")).toBeGreaterThanOrEqual(0);
  expect(route.indexOf("getPanelState(")).toBeLessThan(route.indexOf("loadPublishStatus("));

  const publish = read("src/app/api/admin/publish/route.ts");
  const order = ["getPanelState(", "loadProfile(", "refreshPublishedSite(", "recordPublish("].map((w) => publish.indexOf(w));
  for (const i of order) expect(i).toBeGreaterThanOrEqual(0);
  for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
  expect(publish.split("refreshPublishedSite(").length - 1).toBe(1);
  expect(publish.includes("revalidatePath(")).toBe(false);

  const sql = read("src/lib/server/publishSql.ts");
  expect(sql).toContain("create table if not exists publish_state");
  expect(sql).toContain("enable row level security");
  expect(sql).toContain("last_published_at");

  const server = read("src/lib/server/publishStatus.ts");
  expect(server.startsWith('import "server-only"')).toBe(true);
  expect(server).not.toContain("@/lib/auth");
  expect(server.toLowerCase()).not.toContain("image");
  expect(server.toLowerCase()).not.toContain(OLD_BACKEND);

  expect(read("src/lib/server/database.ts")).toContain("PUBLISH_SCHEMA_STATEMENTS");

  const grep = spawnSync(
    "git",
    [
      "grep", "-l", "publishStatus\\|publishSql", "--",
      "src/app/page.tsx", "src/app/layout.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts",
      "src/lib/server/publicPosts.ts", "src/lib/server/publicProfile.ts", "src/lib/server/publicExperience.ts",
      "src/lib/server/publicProjects.ts", "src/lib/server/publicTechStack.ts", "src/lib/server/publicCertifications.ts",
    ],
    { cwd: ROOT, encoding: "utf8" },
  );
  expect(grep.stdout).toBe("");
});
