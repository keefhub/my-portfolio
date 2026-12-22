import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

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
    content: { title: "Hello world", excerpt: "Excerpt", date: "2026-03-01", slug: "hello-world", tags: ["tagged"], draft: false, featured: false, coverImage: "", coverAlt: "", body: "Body" },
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
const POST = { title: "Hello world", excerpt: "Excerpt", date: "2026-03-01", slug: "hello-world", tags: ["tagged"], draft: false, featured: false, coverImage: "", coverAlt: "", body: "Body" };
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

const PUBLISH_OK = "Published. Visitors will see the changes within a minute.";
const PUBLISH_FAIL = "The site could not be published because the database could not be reached. Try again later.";
const PubButton = (page: Page): Locator => Top(page).getByRole("button", { name: "Publish", exact: true });
const TopText = (page: Page, text: string): Locator => Top(page).getByText(text, { exact: true });

async function openAs(browser: Browser, claims: Claims | null, extra: { timezoneId?: string } = {}): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, ...extra });
  if (claims) {
    const [name, ...rest] = (await cookieOf(claims)).split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
  }
  const page = await context.newPage();
  return { context, page };
}

test("E2E-12: the not-live count sits next to Publish and stays on every screen", async ({ browser }) => {
  const base = baseUrlOf();
  await story1(base);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    const text = TopText(page, "2 changes not live");
    await expect(text).toBeVisible();
    await expect(PubButton(page)).toBeVisible();
    const t = await text.boundingBox();
    const b = await PubButton(page).boundingBox();
    expect(t).not.toBeNull();
    expect(b).not.toBeNull();
    if (t && b) {
      expect(t.x, "status sits at or right of the button").toBeGreaterThanOrEqual(b.x + b.width - 1);
      expect(t.y < b.y + b.height && b.y < t.y + t.height, "vertical ranges overlap").toBe(true);
    }
    await Go(page, "Posts");
    await expect(TopText(page, "2 changes not live")).toBeVisible();
    await Go(page, "Profile");
    await expect(TopText(page, "2 changes not live")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-13: the count wording is singular for one and says no changes when none", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await sExp(base);
  await sPost(base);
  backdate();
  markPublished(PUBLISHED);
  await save(base, "/api/admin/blog-posts/?id=hello-world", { content: POST });
  const one = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(one.page, "1 change not live")).toBeVisible();
    await expect(Top(one.page).getByText("1 changes not live", { exact: true })).toHaveCount(0);
  } finally {
    await one.context.close();
  }
  dbReset();
  await sExp(base);
  backdate();
  markPublished(PUBLISHED);
  const none = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(none.page, "No changes waiting")).toBeVisible();
    await expect(TopText(none.page, "Last published 2026-01-15 10:00 UTC")).toBeVisible();
    await expect(Top(none.page).getByText(/changes not live/)).toHaveCount(0);
  } finally {
    await none.context.close();
  }
});

test("E2E-14: at 375 px the count stays next to Publish with no sideways scroll", async ({ browser }) => {
  const base = baseUrlOf();
  await story1(base);
  const { context, page } = await ownerPage(browser, 375, 667);
  try {
    const text = TopText(page, "2 changes not live");
    await expect(text).toBeVisible();
    await expect(PubButton(page)).toBeVisible();
    const t = await text.boundingBox();
    const b = await PubButton(page).boundingBox();
    expect(t).not.toBeNull();
    expect(b).not.toBeNull();
    if (t && b) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x + t.width).toBeLessThanOrEqual(375);
      expect(Math.abs(t.y - (b.y + b.height))).toBeLessThanOrEqual(80);
    }
    const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  } finally {
    await context.close();
  }
});

test("E2E-15: a successful Publish returns the count to zero and shows the recorded time", async ({ browser }) => {
  const base = baseUrlOf();
  await story1(base);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(page, "2 changes not live")).toBeVisible();
    const t0 = Date.now();
    await PubButton(page).click();
    await expect(page.getByRole("status").filter({ hasText: PUBLISH_OK })).toBeVisible();
    const L = (await status(base)).lastPublishedAt ?? "";
    expect(new Date(L).getTime()).toBeGreaterThan(t0 - 2000);
    await expect(TopText(page, "No changes waiting")).toBeVisible();
    await expect(TopText(page, "Last published " + L.slice(0, 10) + " " + L.slice(11, 16) + " UTC")).toBeVisible();
    await expect(Top(page).getByText("Not published since this update", { exact: true })).toHaveCount(0);
    await expect(Top(page).getByText("2 changes not live", { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-16: the count and the time come from the server after a reload and on another device", async ({ browser }) => {
  const base = baseUrlOf();
  const { expId } = await story1(base);
  const a = await ownerPage(browser, 1280, 800);
  let b: { context: BrowserContext; page: Page } | null = null;
  try {
    await expect(TopText(a.page, "2 changes not live")).toBeVisible();
    await PubButton(a.page).click();
    await expect(TopText(a.page, "No changes waiting")).toBeVisible();
    const lastLine = Top(a.page).getByText(/^Last published \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
    await expect(lastLine).toBeVisible();
    const T = (await lastLine.textContent({ timeout: 5000 })) ?? "";
    expect(T).not.toBe("");
    await a.page.reload();
    await expect(TopText(a.page, T)).toBeVisible();
    await expect(TopText(a.page, "No changes waiting")).toBeVisible();
    b = await ownerPage(browser, 1280, 800);
    await expect(TopText(b.page, T)).toBeVisible();
    await expect(TopText(b.page, "No changes waiting")).toBeVisible();
    await save(base, "/api/admin/experience/?id=" + expId, { content: EXP });
    await a.page.reload();
    await b.page.reload();
    for (const p of [a.page, b.page]) {
      await expect(TopText(p, "1 change not live")).toBeVisible();
      await expect(TopText(p, T)).toBeVisible();
    }
  } finally {
    await a.context.close();
    if (b) await b.context.close();
  }
});

test("E2E-17: the last Publish time is shown in UTC whatever the browser time zone", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await sExp(base);
  backdate();
  markPublished("2026-01-15T23:30:00.000Z");
  const zones = ["Asia/Tokyo", "America/Los_Angeles"];
  const opened: BrowserContext[] = [];
  try {
    for (const timezoneId of zones) {
      const { context, page } = await openAs(browser, OWNER(), { timezoneId });
      opened.push(context);
      await page.goto(PANEL);
      await expect(TopText(page, "Last published 2026-01-15 23:30 UTC")).toBeVisible();
    }
  } finally {
    for (const c of opened) await c.close();
  }
});

test("E2E-18: a failed Publish keeps the old count and time and records nothing", async ({ browser }) => {
  const base = baseUrlOf();
  await story1(base);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(page, "2 changes not live")).toBeVisible();
    dbBreak();
    await PubButton(page).click();
    await expect(page.getByRole("alert").filter({ hasText: PUBLISH_FAIL })).toBeVisible();
    await expect(TopText(page, "2 changes not live")).toBeVisible();
    await expect(TopText(page, "Last published 2026-01-15 10:00 UTC")).toBeVisible();
    await expect(Top(page).getByText("No changes waiting", { exact: true })).toHaveCount(0);
    expect(readDbFile().publishState).toEqual({ lastPublishedAt: PUBLISHED });
    dbRepair();
    await page.reload();
    await expect(TopText(page, "2 changes not live")).toBeVisible();
    await expect(TopText(page, "Last published 2026-01-15 10:00 UTC")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-19: with no Publish recorded every record counts and the time line says so", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await sExp(base);
  await sProjP(base);
  await sCert(base);
  await sTech(base);
  await sPost(base);
  await sDraft(base);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(page, "Not published since this update")).toBeVisible();
    await expect(TopText(page, "6 changes not live")).toBeVisible();
    await expect(Top(page).getByText(/Last published/)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-20: a visitor and a non-owner see no status and never request it", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await sProjP(base, "Secret Project");
  markPublished(PUBLISHED);
  const forbidden = ["changes not live", "No changes waiting", "Last published", "Not published since this update", "Secret Project"];
  const cases: { claims: Claims | null; expected: () => (page: Page) => Locator }[] = [
    { claims: null, expected: () => (page) => page.getByRole("button", { name: "Sign in with Google", exact: true }) },
    { claims: OTHER(), expected: () => (page) => page.getByText("This account is not allowed to use the admin panel.") },
  ];
  for (const c of cases) {
    const { context, page } = await openAs(browser, c.claims);
    const urls: string[] = [];
    page.on("request", (r) => urls.push(r.url()));
    try {
      await page.goto(PANEL);
      await expect(c.expected()(page).first()).toBeVisible();
      for (const word of forbidden) await expect(page.locator("body")).not.toContainText(word);
      expect(urls.filter((u) => u.includes("/api/admin/publish/status/"))).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test("E2E-21: when the status cannot be read the top bar says so and shows no count", async ({ browser }) => {
  const base = baseUrlOf();
  await story1(base);
  dbBreak();
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(page, "The not-live count could not be loaded")).toBeVisible();
    await expect(Top(page).getByText("No changes waiting", { exact: true })).toHaveCount(0);
    await expect(Top(page).getByText("2 changes not live", { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-22: the status is a polite live region and uses only the theme tokens", async ({ browser }) => {
  const base = baseUrlOf();
  await story1(base);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(page, "2 changes not live")).toBeVisible();
    const region = Top(page).getByRole("status").filter({ hasText: "2 changes not live" });
    await expect(region).toHaveCount(1);
    await expect(region).toHaveAttribute("aria-live", "polite");
    await expect(region).toHaveAttribute("aria-atomic", "true");
    const colours = async (): Promise<{ own: string; probes: string[] }> =>
      region.evaluate((el) => {
        const probes = ["--foreground", "--foreground-soft", "--muted", "--accent-secondary"].map((token) => {
          const span = document.createElement("span");
          span.style.color = "var(" + token + ")";
          document.body.appendChild(span);
          const value = getComputedStyle(span).color;
          span.remove();
          return value;
        });
        return { own: getComputedStyle(el).color, probes };
      });
    const light = await colours();
    expect(light.probes).toContain(light.own);
    await toTheme(page, "dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const dark = await colours();
    expect(dark.probes).toContain(dark.own);
  } finally {
    await context.close();
  }
  const bad = [/#[0-9a-fA-F]{3,8}\b/, /rgba?\(/, /hsla?\(/, /dark:/];
  for (const rel of ["src/app/components/admin/PublishStatus.tsx", "src/lib/admin/publishStatus.ts", "src/app/components/admin/panel.module.css"]) {
    const source = read(rel);
    for (const re of bad) expect(re.test(source), rel + " matches " + re).toBe(false);
  }
});

const NotLive = (page: Page): Locator => page.getByRole("list", { name: "Not live changes", exact: true });

async function part1(base: string): Promise<void> {
  dbReset();
  const projId = await sProjP(base);
  await sProfile(base);
  await sExp(base);
  backdate();
  markPublished(PUBLISHED);
  await save(base, "/api/admin/projects/?id=" + projId, { content: projContent("Portfolio", "My site") });
  await save(base, "/api/admin/profile/", PROFILE);
}

test("E2E-23: the Overview lists the not-live changes by section and title", async ({ browser }) => {
  const base = baseUrlOf();
  await part1(base);
  const one = await ownerPage(browser, 375, 667);
  try {
    await expect(Heading(one.page, 3, "Not live")).toBeVisible();
    const items = NotLive(one.page).getByRole("listitem");
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).getByRole("button")).toHaveAccessibleName("Profile");
    await expect(items.nth(1).getByRole("button")).toHaveAccessibleName("Projects: Portfolio");
    await expect(NotLive(one.page).getByRole("button", { name: "Experience: Engineer, Acme", exact: true })).toHaveCount(0);
  } finally {
    await one.context.close();
  }
  dbReset();
  await sExp(base);
  await sProjP(base);
  await sCert(base);
  await sTech(base);
  await sPost(base);
  await sDraft(base);
  const two = await ownerPage(browser, 1280, 800);
  try {
    const items = NotLive(two.page).getByRole("listitem");
    await expect(items).toHaveCount(6);
    const names = ["Experience: Engineer, Acme", "Projects: Portfolio", "Certifications: Cloud Practitioner", "Tech stack: Languages", "Posts: Draft one", "Posts: Hello world"];
    for (let i = 0; i < names.length; i++) {
      await expect(items.nth(i).getByRole("button")).toHaveAccessibleName(names[i]);
    }
  } finally {
    await two.context.close();
  }
});

test("E2E-24: a Not live item opens its editor, and Profile opens the profile", async ({ browser }) => {
  const base = baseUrlOf();
  await part1(base);
  const { context, page } = await ownerPage(browser, 375, 667);
  try {
    await NotLive(page).getByRole("button", { name: "Projects: Portfolio", exact: true }).click();
    await expect(Heading(page, 3, "Edit entry")).toBeVisible();
    await expect(Title(page)).toHaveValue("Portfolio");
    await Press(page, Bar(page).getByRole("button", { name: "Overview", exact: true }));
    await NotLive(page).getByRole("button", { name: "Profile", exact: true }).click();
    const region = page.getByRole("region", { name: "Profile editor", exact: true });
    await expect(region).toBeVisible();
    await expect(region.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Keith Lim");
  } finally {
    await context.close();
  }
});

test("E2E-25: a long unbroken title in the Not live list stays inside 375 px", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const long = "L" + "x".repeat(78);
  const id = await sProjP(base, long);
  backdate();
  markPublished(PUBLISHED);
  await save(base, "/api/admin/projects/?id=" + id, { content: projContent(long, "My site") });
  const { context, page } = await ownerPage(browser, 375, 667);
  try {
    const button = NotLive(page).getByRole("button").filter({ hasText: /^Projects: Lxxxxxxxx/ });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  } finally {
    await context.close();
  }
});

test("E2E-26: saving an entry and the profile updates the count without a reload", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await sProjP(base);
  await sProfile(base);
  backdate();
  markPublished(PUBLISHED);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(page, "No changes waiting")).toBeVisible();
    await Go(page, "Projects");
    await Edit(Row(page, "Portfolio")).click();
    await Title(page).fill("Portfolio 2");
    await WinButton(page, "Save entry").click();
    await expect(page.getByText("Entry saved").first()).toBeVisible();
    await expect(TopText(page, "1 change not live")).toBeVisible();
    await Go(page, "Profile");
    await page.getByRole("textbox", { name: "Headline", exact: true }).fill("Staff engineer");
    await Button(page, "Save profile").click();
    await expect(page.getByText("Profile saved").first()).toBeVisible();
    await expect(TopText(page, "2 changes not live")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-27: an autosave updates the count without a Save click or a reload", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await sProjP(base);
  backdate();
  markPublished(PUBLISHED);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await Go(page, "Projects");
    await Edit(Row(page, "Portfolio")).click();
    await Title(page).fill("Portfolio auto");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(TopText(page, "1 change not live")).toBeVisible({ timeout: 10000 });
  } finally {
    await context.close();
  }
});

test("E2E-28: deleting a changed entry lowers the count", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const id = await sProjP(base);
  await sProjB(base);
  backdate();
  markPublished(PUBLISHED);
  await save(base, "/api/admin/projects/?id=" + id, { content: projContent("Portfolio", "My site") });
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(page, "1 change not live")).toBeVisible();
    await Go(page, "Projects");
    await Row(page, "Portfolio").getByRole("button", { name: "Delete", exact: true }).click();
    await Button(page, "Confirm delete").click();
    await expect(page.getByText("Entry deleted").first()).toBeVisible();
    await expect(TopText(page, "No changes waiting")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-29: a reorder updates the count without a reload", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await sProjP(base);
  await sProjB(base);
  backdate();
  markPublished(PUBLISHED);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await expect(TopText(page, "No changes waiting")).toBeVisible();
    await Go(page, "Projects");
    await Row(page, "Beta").getByRole("button", { name: "Move up", exact: true }).click();
    await expect(page.getByText("Order saved").first()).toBeVisible();
    await expect(TopText(page, "2 changes not live")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-30: the earlier owner specs keep their tests and expect the status text, and the status code stays in the panel's folders", async () => {
  const countTests = (rel: string): number => read(rel).split("\n").filter((line) => /^test\(/.test(line)).length;
  const ownerText = (rel: string): string => {
    const match = /const T_OWNER =\s*"([^"]*)"/.exec(read(rel));
    expect(match, `${rel} holds a T_OWNER constant`).not.toBeNull();
    return match![1];
  };
  const signIn = "e2e/owner-google-sign-in.spec.ts";
  const hosting = "e2e/hosting-and-backend-migration-acceptance.spec.ts";
  expect(countTests(signIn)).toBeGreaterThanOrEqual(33);
  expect(countTests(hosting)).toBeGreaterThanOrEqual(32);
  for (const rel of [signIn, hosting]) {
    // The menu gained group headings ("Site content") in the redesign; the status text and the menu entries are what count.
    expect(ownerText(rel)).toContain("Admin Publish No changes waiting Not published since this update");
    expect(ownerText(rel)).toMatch(/Not published since this update (Site content )?Overview Profile/);
  }
  const found = spawnSync("git", ["grep", "-l", "publishStatus\\|PublishStatus", "--", "src"], { cwd: ROOT, encoding: "utf8" });
  const files = found.stdout.split("\n").map((line) => line.trim()).filter(Boolean);
  expect(files.length).toBeGreaterThan(0);
  const allowed = ["src/app/components/admin/", "src/lib/admin/", "src/lib/server/", "src/app/api/admin/"];
  for (const file of files) {
    expect(allowed.some((prefix) => file.startsWith(prefix)), `${file} sits in an allowed folder`).toBe(true);
  }
  const panelFolders = ["src/app/components/admin/", "src/lib/admin/"];
  const allowedImporters = [...panelFolders, "src/app/bright-warm-greenhouse/", "src/app/api/", "src/lib/server/"];
  const listed = spawnSync("git", ["ls-files", "--", "src"], { cwd: ROOT, encoding: "utf8" });
  const outside = listed.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((file) => /\.(ts|tsx)$/.test(file) && !allowedImporters.some((prefix) => file.startsWith(prefix)));
  for (const file of files.filter((f) => panelFolders.some((prefix) => f.startsWith(prefix)))) {
    const base = path.basename(file).replace(/\.(ts|tsx)$/, "");
    const importLine = new RegExp(`(from\\s+|import\\s*\\(\\s*|require\\(\\s*)["'][^"']*/${base}["']`);
    for (const other of outside) {
      expect(importLine.test(read(other)), `${other} must not import ${file}`).toBe(false);
    }
  }
});

test("E2E-31: the documents describe the status route and the Publish table", async () => {
  const claude = read("CLAUDE.md");
  expect(claude).toContain("/api/admin/publish/status/");
  expect(claude).toContain("src/app/api/admin/publish/status/route.ts");
  expect(claude).toContain("publish_state");
  const reference = read("Reference.md");
  expect(reference).toContain("PublishStatus.tsx");
  expect(reference).toContain("publish_state");
});
