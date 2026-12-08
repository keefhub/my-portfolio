import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

// Acceptance of docs/requirements/cms-admin-redesign-intent.md. Every helper is copied from the earlier specs (never
// imported). Numbered lines (§5.n, §6.n) are the intent lines in order; docs/requirements/cms-admin-redesign-acceptance.md
// maps them to the tests below.

const ROOT = process.cwd();
const BASE_COMMIT = "14c5d56fe6d675f9c3eea1b71d554c7e3e89f3b9";

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const STORE_URL = process.env.SUPABASE_URL ?? "";
const STORE_DIR = STORE_URL.startsWith(STAND_IN_PREFIX) ? STORE_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

function storeReset(): void {
  if (STORE_DIR !== "") fs.rmSync(STORE_DIR, { recursive: true, force: true });
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
}

// Carried rule 34: a unique temporary file per write, then a rename onto the shared file.
let tempCounter = 0;
function writeDbAtomic(content: Record<string, unknown>): void {
  tempCounter += 1;
  const temp = DB_FILE + "." + process.pid + "." + tempCounter + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(content));
  fs.renameSync(temp, DB_FILE);
}

function writeDbFile(patch: Record<string, unknown>): void {
  writeDbAtomic({ ...readDbFile(), ...patch });
}

function dbBreak(): void {
  writeDbFile({ unreachable: true });
}

function dbRepair(): void {
  const { unreachable: _gone, ...rest } = readDbFile();
  void _gone;
  writeDbAtomic(rest);
}

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "someone.else@example.test", name: "Other Test", emailVerified: true });
const UNVERIFIED = (): Claims => ({ sub: "owner-2", email: setting("ADMIN_EMAIL"), name: "Unverified Owner", emailVerified: false });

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

type Method = "get" | "post" | "put" | "patch" | "delete";
type Reply = { status: number; text: string; json: unknown };

async function callWith(base: string, method: Method, url: string, cookie: string | null, body?: unknown): Promise<Reply> {
  return withRequest(base, async (request) => {
    const headers: Record<string, string> = {};
    if (cookie !== null) headers.cookie = cookie;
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

async function apiCall(base: string, method: Method, url: string, claims: Claims | null, body?: unknown): Promise<Reply> {
  return callWith(base, method, url, claims ? await cookieOf(claims) : null, body);
}

async function add(base: string, url: string, body: unknown): Promise<string> {
  const result = await apiCall(base, "post", url, OWNER(), body);
  expect(result.status, result.text).toBe(200);
  const json = result.json as { id?: unknown; entry?: { id?: unknown } };
  const id = json.id ?? json.entry?.id;
  return typeof id === "string" ? id : "";
}

async function put(base: string, url: string, body: unknown): Promise<void> {
  const result = await apiCall(base, "put", url, OWNER(), body);
  expect(result.status, result.text).toBe(200);
}

async function listOf(base: string, route: string): Promise<{ id?: string; position: number; content: Record<string, unknown> }[]> {
  const result = await apiCall(base, "get", "/api/admin/" + route + "/", OWNER());
  expect(result.status).toBe(200);
  return (result.json as { entries: { id?: string; position: number; content: Record<string, unknown> }[] }).entries;
}

// ---------------------------------------------------------------------------
// Fixtures.
// ---------------------------------------------------------------------------

type ExpContent = { year: string; title: string; company: string; duration: string; description: string; details: string[]; startMonth?: string; endMonth?: string; current?: boolean };
const expContent = (title: string, company: string, extra: Partial<ExpContent> = {}): ExpContent => ({
  year: "2022", title, company, duration: "2 years", description: "Built things", details: [], ...extra,
});
const projContent = (title: string, shortDesc = "My site") => ({ title, shortDesc, description: [] as string[], tech: [] as string[], github: "", demo: "" });
const certContent = (name: string) => ({ name, icon: "/badges/cloud.png", url: "https://example.test/cloud" });
const techContent = (category: string) => ({ category, tools: [{ name: "Go", icon: "/icons/go.svg" }] });
const postContent = (title: string, slug: string, date = "2026-03-01", draft = false, body = "Body") => ({
  title, excerpt: "Excerpt", date, slug, tags: [] as string[], draft, featured: false, coverImage: "", coverAlt: "", body,
});
const PROFILE = (headline: string) => ({ name: "Keith Lim", headline, about: ["Hello"], photo: "", email: "keith@example.com", resumeLink: "", socialLinks: [] as string[] });

const seedExp = (base: string, title = "Engineer", company = "Acme", position = 0, extra: Partial<ExpContent> = {}) =>
  add(base, "/api/admin/experience/", { position, content: expContent(title, company, extra) });
const seedProj = (base: string, title: string, shortDesc = "My site", position = 0) =>
  add(base, "/api/admin/projects/", { position, content: projContent(title, shortDesc) });
const seedCert = (base: string, name = "Cloud Practitioner", position = 0) => add(base, "/api/admin/certifications/", { position, content: certContent(name) });
const seedTech = (base: string, category = "Languages", position = 0) => add(base, "/api/admin/tech-stack/", { position, content: techContent(category) });
const seedPost = (base: string, title: string, slug: string, date = "2026-03-01", draft = false, body = "Body") =>
  add(base, "/api/admin/blog-posts/", { content: postContent(title, slug, date, draft, body) });
const seedProfile = (base: string, headline = "Engineer") => put(base, "/api/admin/profile/", PROFILE(headline));

// ---------------------------------------------------------------------------
// Page helpers.
// ---------------------------------------------------------------------------

type Open = { width?: number; height?: number; timezoneId?: string; now?: string; hasTouch?: boolean; counter?: boolean; storage?: boolean; claims?: Claims | null };

async function openOwner(browser: Browser, o: Open = {}): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width: o.width ?? 1280, height: o.height ?? 800 },
    ...(o.timezoneId ? { timezoneId: o.timezoneId } : {}),
    ...(o.hasTouch ? { hasTouch: true } : {}),
  });
  const claims = o.claims === undefined ? OWNER() : o.claims;
  if (claims) {
    const [name, ...rest] = (await cookieOf(claims)).split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
  }
  if (o.storage) await routeStorage(context);
  const page = await context.newPage();
  if (o.now) await page.clock.setFixedTime(new Date(o.now));
  if (o.counter) {
    await page.addInitScript(() => {
      (window as unknown as { __clicks: number }).__clicks = 0;
      document.addEventListener("click", () => { (window as unknown as { __clicks: number }).__clicks += 1; }, true);
    });
  }
  await page.goto(PANEL);
  if (o.claims === undefined) await expect(Heading(page, 2, "Overview")).toBeVisible();
  return { context, page };
}

const clicksOf = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __clicks: number }).__clicks);

const Nav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const Bar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const Sheet = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const Top = (page: Page): Locator => page.locator('section[aria-label="Admin"] > header');
const TopText = (page: Page, text: string): Locator => Top(page).getByText(text, { exact: true });
const Heading = (page: Page, level: number, name: string): Locator => page.getByRole("heading", { level, name, exact: true });
const Button = (page: Page, name: string): Locator => page.getByRole("button", { name, exact: true });
const Row = (page: Page, text: string): Locator => page.locator("tbody > tr").filter({ hasText: text });
const Edit = (row: Locator): Locator => row.getByRole("button", { name: "Edit", exact: true });
const Title = (page: Page): Locator => page.getByRole("textbox", { name: "Title", exact: true });
const Saved = (page: Page): Locator => page.getByText("Saved", { exact: true });
const Unsaved = (page: Page): Locator => page.getByText("Unsaved changes", { exact: true });
const Prompt = (page: Page): Locator => page.getByRole("alertdialog", { name: "Leave without saving?" });
const Stay = (page: Page): Locator => Prompt(page).getByRole("button", { name: "Stay", exact: true });
const Leave = (page: Page): Locator => Prompt(page).getByRole("button", { name: "Leave without saving", exact: true });
const AlertWith = (page: Page, text: string): Locator => page.getByRole("alert").filter({ hasText: text });
const StatusWith = (page: Page, text: string): Locator => page.getByRole("status").filter({ hasText: text });
const PublishBtn = (page: Page): Locator => Top(page).getByRole("button", { name: "Publish", exact: true });
const SearchField = (page: Page): Locator => page.getByRole("combobox", { name: "Search entries", exact: true });
const SearchOptions = (page: Page): Locator => page.getByRole("listbox", { name: "Search results", exact: true }).getByRole("option");
const Region = (page: Page): Locator => page.getByRole("region", { name: "Entry history" });
const VersionItems = (page: Page): Locator => Region(page).getByRole("list", { name: "Saved versions" }).getByRole("listitem");
const RestoreOf = (item: Locator): Locator => item.getByRole("button", { name: "Restore", exact: true });
const NotLive = (page: Page): Locator => page.getByRole("list", { name: "Not live changes", exact: true });
const EDIT_HEADING = (page: Page): Locator => Heading(page, 3, "Edit entry");
const SCREEN = 'section[aria-label$=" editor"], section[aria-label="Image library"]';

const ENTRY_SAVED = "Entry saved";
const PUBLISH_OK = "Published. Visitors will see the changes within a minute.";
const PUBLISH_FAIL = "The site could not be published because the database could not be reached. Try again later.";
const SECTIONS = ["Overview", "Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images"];

async function Go(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 1000) {
    await Nav(page).getByRole("button", { name, exact: true }).click();
  } else {
    await Bar(page).getByRole("button", { name: "Menu", exact: true }).click();
    await Sheet(page).getByRole("button", { name, exact: true }).click();
  }
}

async function expectScreen(page: Page, label: string): Promise<void> {
  if (label === "Overview") await expect(Heading(page, 2, "Overview")).toBeVisible();
  else await expect(page.locator(SCREEN)).toBeVisible();
}

async function noSidewaysScroll(page: Page, where: string): Promise<void> {
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(widths.scroll, where).toBeLessThanOrEqual(widths.client);
}

const rowTexts = (menu: Locator): Promise<string[]> => menu.getByRole("listitem").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));

function recordWrites(page: Page): { method: string; path: string; query: string; body: string }[] {
  const writes: { method: string; path: string; query: string; body: string }[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/") || request.method() === "GET") return;
    writes.push({ method: request.method(), path: url.pathname, query: url.search, body: request.postData() ?? "" });
  });
  return writes;
}

const AFTER_DUE = 3500;

// The month and the calendar controls (copied from the calendar and month specs).
const DateButton = (page: Page): Locator => page.getByRole("button", { name: /^Date\b/ });
const Calendar = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a date", exact: true });
const Day = (page: Page, text: string): Locator => Calendar(page).getByRole("button", { name: text, exact: true });
const MonthTitle = (page: Page): Locator => Calendar(page).getByText(/^[A-Z][a-z]{2} \d{4}$/);
const CalStep = (page: Page, name: string): Locator => Calendar(page).getByRole("button", { name, exact: true });
const StartBtn = (page: Page): Locator => page.getByRole("button", { name: /^Start month\b/ });
const EndBtn = (page: Page): Locator => page.getByRole("button", { name: /^End month\b/ });
const StillBox = (page: Page): Locator => page.getByRole("checkbox", { name: "I still work here", exact: true });
const MonthDialog = (page: Page, which: "start" | "end"): Locator =>
  page.getByRole("dialog", { name: which === "start" ? "Choose a start month" : "Choose an end month", exact: true });
const MonthBtn = (dialog: Locator, text: string): Locator => dialog.getByRole("button", { name: text, exact: true });
const YearTitle = (dialog: Locator): Locator => dialog.getByText(/^\d{4}$/);
const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

async function chooseMonth(page: Page, which: "start" | "end", iso: string): Promise<void> {
  const dialog = MonthDialog(page, which);
  await (which === "start" ? StartBtn(page) : EndBtn(page)).click();
  await expect(dialog).toBeVisible();
  const shown = Number((await YearTitle(dialog).first().textContent({ timeout: 5000 })) ?? "0");
  const target = Number(iso.slice(0, 4));
  const label = NAMES[Number(iso.slice(5, 7)) - 1] + " " + target;
  for (let i = 0; i < Math.abs(target - shown); i += 1) {
    await dialog.getByRole("button", { name: target > shown ? "Next year" : "Previous year", exact: true }).click();
  }
  await MonthBtn(dialog, label).click();
}

// The post editor (copied from the visual editor spec).
const Surface = (page: Page): Locator => page.getByRole("textbox", { name: "Post text", exact: true });
const BodyBox = (page: Page): Locator => page.getByRole("textbox", { name: "Body", exact: true });
const Toolbar = (page: Page): Locator => page.getByRole("toolbar", { name: "Formatting" });
const ViewButton = (page: Page, name: "Visual" | "Markdown"): Locator => page.getByRole("button", { name, exact: true });

async function awaitViewControl(page: Page): Promise<void> {
  await expect(ViewButton(page, "Visual")).toBeVisible({ timeout: 8000 });
}

async function openNewPost(page: Page, title: string, excerpt: string, slug: string): Promise<void> {
  await Go(page, "Posts");
  await Button(page, "New post").click();
  await awaitViewControl(page);
  await Title(page).fill(title);
  await page.getByRole("textbox", { name: "Excerpt", exact: true }).fill(excerpt);
  await page.getByRole("textbox", { name: "Slug", exact: true }).fill(slug);
}

async function openPost(page: Page, title: string): Promise<void> {
  await Go(page, "Posts");
  await Edit(Row(page, title)).click();
  await awaitViewControl(page);
}

// ---------------------------------------------------------------------------
// Public-site helpers.
// ---------------------------------------------------------------------------

async function publishApi(base: string): Promise<void> {
  const result = await apiCall(base, "post", "/api/admin/publish/", OWNER());
  expect(result.status, result.text).toBe(200);
  expect(result.json).toEqual({ published: true });
}

async function freshGet(base: string, url: string): Promise<{ status: number; text: string }> {
  return withRequest(base, async (request) => {
    const response = await request.get(url, { headers: { "cache-control": "no-cache" }, maxRedirects: 0 });
    return { status: response.status(), text: await response.text() };
  });
}

// Carried rule 4: whatever is asserted on a public page after Publish polls.
async function pollHas(base: string, url: string, needle: string): Promise<void> {
  await expect.poll(async () => (await freshGet(base, url)).text.includes(needle), { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe(true);
}

async function pollLacks(base: string, url: string, needle: string): Promise<void> {
  await expect.poll(async () => (await freshGet(base, url)).text.includes(needle), { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe(false);
}

async function pollStatus(base: string, url: string, status: number): Promise<void> {
  await expect.poll(async () => (await freshGet(base, url)).status, { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe(status);
}

const strip = (html: string): string => html.replace(/<script[\s\S]*?<\/script>/g, "");

async function blank(base: string): Promise<void> {
  dbReset();
  await publishApi(base);
  await expect.poll(async () => /<h2[^>]*>Projects<\/h2>/.test((await freshGet(base, "/")).text), { timeout: 60000 }).toBe(false);
}

test.beforeEach(() => {
  dbReset();
  storeReset();
});

test.afterAll(async () => {
  try {
    dbReset();
    storeReset();
    await publishApi(baseUrlOf());
  } catch {
    // the next spec file resets the stand-in itself
  }
});

// ---------------------------------------------------------------------------
// Image helpers (copied from the gallery spec).
// ---------------------------------------------------------------------------

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0, 0);
  return Buffer.concat([length, body, crc]);
}
function pngSized(width: number, height: number, n: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 0;
  const row = Buffer.alloc(width + 1);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const bytes = Buffer.concat([PNG_SIGNATURE, chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  const out = Buffer.alloc(Math.max(n, bytes.length));
  bytes.copy(out);
  return out;
}

type ImageRow = { id: string; name: string; contentType: string; size: number };
const publicOf = (id: string): string => "https://stand-in.invalid/storage/v1/object/public/images/" + id;
const imageRow = (id: string, name: string, size = 2048): ImageRow => ({ id, name, contentType: "image/png", size });
const HEADSHOT = imageRow("11111111-1111-4111-8111-111111111111.png", "headshot.png", 307200);
const SHOT = imageRow("22222222-2222-4222-8222-222222222222.png", "shot.png");
const COVER = imageRow("33333333-3333-4333-8333-333333333333.png", "cover.png");
const SPARE = imageRow("66666666-6666-4666-8666-666666666666.png", "spare.png");
const GREEN = imageRow("44444444-4444-4444-8444-444444444444.png", "greenhouse.png");

function putStored(id: string, bytes: Buffer, type: string): void {
  fs.mkdirSync(STORE_DIR, { recursive: true });
  fs.writeFileSync(STORE_DIR + "/" + id, bytes);
  fs.writeFileSync(STORE_DIR + "/" + id + ".type", type);
}

function seedImages(rows: ImageRow[]): void {
  writeDbFile({ images: rows });
  for (const r of rows) putStored(r.id, r.id === HEADSHOT.id ? pngSized(800, 600, 307200) : pngSized(10, 10, 2048), r.contentType);
}

async function routeStorage(context: BrowserContext): Promise<void> {
  const uploadPrefix = "/storage/v1/object/upload/sign/images/";
  const publicPrefix = "/storage/v1/object/public/images/";
  await context.route("https://stand-in.invalid/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const cors = { "access-control-allow-origin": "*" };
    if (method === "OPTIONS") {
      await route.fulfill({ status: 204, headers: { ...cors, "access-control-allow-methods": "*", "access-control-allow-headers": "*" } });
      return;
    }
    if (method === "PUT" && url.pathname.startsWith(uploadPrefix)) {
      const id = decodeURIComponent(url.pathname.slice(uploadPrefix.length));
      putStored(id, request.postDataBuffer() ?? Buffer.alloc(0), request.headers()["content-type"] ?? "");
      await route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ Key: "images/" + id }) });
      return;
    }
    if ((method === "GET" || method === "HEAD") && url.pathname.startsWith(publicPrefix)) {
      const id = decodeURIComponent(url.pathname.slice(publicPrefix.length));
      if (!fs.existsSync(STORE_DIR + "/" + id)) {
        await route.fulfill({ status: 404, headers: cors, body: "" });
        return;
      }
      const type = fs.existsSync(STORE_DIR + "/" + id + ".type") ? fs.readFileSync(STORE_DIR + "/" + id + ".type", "utf8") : "application/octet-stream";
      await route.fulfill({ status: 200, headers: { ...cors, "content-type": type }, body: fs.readFileSync(STORE_DIR + "/" + id) });
      return;
    }
    await route.fulfill({ status: 404, headers: cors, body: "" });
  });
}

const Library = (page: Page): Locator => page.locator('section[aria-label="Image library"]');
const Cards = (page: Page): Locator => page.getByRole("list", { name: "Uploaded images" }).getByRole("listitem");
const CardOf = (page: Page, name: string): Locator => Cards(page).filter({ has: page.getByText(name, { exact: true }) });
const DropArea = (page: Page): Locator => page.getByRole("group", { name: "Drop area" });
const BrowseBtn = (page: Page): Locator => DropArea(page).getByRole("button", { name: "Browse", exact: true });
const ConfirmGroup = (page: Page): Locator => page.getByRole("group", { name: "Confirm delete" });

type DropFile = { name: string; type: string; size?: number; base64?: string };
async function dropOn(page: Page, files: DropFile[]): Promise<void> {
  const dataTransfer = await page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const file of list) {
      const bytes = file.base64 !== undefined ? Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)) : new Uint8Array(file.size ?? 0);
      dt.items.add(new File([bytes], file.name, { type: file.type }));
    }
    return dt;
  }, files);
  await DropArea(page).dispatchEvent("drop", { dataTransfer });
}

// ---------------------------------------------------------------------------
// §6.1  The side menu.
// ---------------------------------------------------------------------------

test("E2E-ACC-01: at 1280 px a side menu lists the eight sections with each list section's entry count (§6.1)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base, "Engineer", "Acme", 0);
  await seedExp(base, "Analyst", "Beta", 1);
  for (const [i, t] of ["Alpha", "Beta", "Gamma"].entries()) await seedProj(base, t, "x", i);
  await seedCert(base);
  await seedTech(base, "Languages", 0);
  await seedTech(base, "Cloud", 1);
  for (const [i, d] of [false, false, false, true].entries()) await seedPost(base, "Post " + i, "post-" + i, "2026-01-0" + (i + 1), d);
  const { context, page } = await openOwner(browser, { width: 1280 });
  try {
    const menu = Nav(page);
    await expect(menu.getByRole("listitem")).toHaveCount(10);
    await expect.poll(() => rowTexts(menu)).toEqual(["Overview", "Profile", "Experience2", "Projects3", "Certifications1", "Tech stack2", "Posts4", "Images0", "Knowledge base", "Tasks"]);
    await expect(menu.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(Bar(page)).toBeHidden();
    for (const label of SECTIONS.slice(1)) {
      await menu.getByRole("button", { name: label, exact: true }).click();
      await expectScreen(page, label);
      await expect(menu.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
    }
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.2  The phone layout.
// ---------------------------------------------------------------------------

test("E2E-ACC-02: at 375 px the same sections are reachable from the bottom bar and the menu and no screen scrolls sideways (§6.2, §5.15)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base);
  await seedProj(base, "Portfolio");
  await seedCert(base);
  await seedTech(base);
  await seedPost(base, "Hello world", "hello-world");
  await seedProfile(base);
  const { context, page } = await openOwner(browser, { width: 375, height: 667 });
  try {
    await expect(Bar(page)).toBeVisible();
    await expect(Nav(page)).toBeHidden();
    await Bar(page).getByRole("button", { name: "Menu", exact: true }).click();
    await expect(Sheet(page)).toBeVisible();
    for (const label of SECTIONS) await expect(Sheet(page).getByRole("button", { name: label, exact: true })).toBeVisible();
    await Sheet(page).getByRole("button", { name: "Profile", exact: true }).click();
    await expect(Sheet(page)).toHaveCount(0);
    for (const label of SECTIONS) {
      await Go(page, label);
      await expectScreen(page, label);
      await noSidewaysScroll(page, label);
    }
    await Bar(page).getByRole("button", { name: "Overview", exact: true }).click();
    await expect(Heading(page, 2, "Overview")).toBeVisible();
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.3  Within three clicks.
// ---------------------------------------------------------------------------

test("E2E-ACC-03: from opening the panel every list section's entry editor opens within three clicks, at a desk and on a phone (§6.3)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base);
  await seedProj(base, "Portfolio");
  await seedCert(base);
  await seedTech(base);
  await seedPost(base, "Hello world", "hello-world");
  const targets: [string, string][] = [
    ["Experience", "Engineer"], ["Projects", "Portfolio"], ["Certifications", "Cloud Practitioner"], ["Tech stack", "Languages"], ["Posts", "Hello world"],
  ];
  for (const width of [1280, 375]) {
    for (const [section, rowText] of targets) {
      const { context, page } = await openOwner(browser, { width, counter: true });
      try {
        await Go(page, section);
        await Edit(Row(page, rowText)).click();
        await expect(EDIT_HEADING(page), width + " " + section).toBeVisible();
        const clicks = await clicksOf(page);
        expect(clicks, width + " " + section).toBeLessThanOrEqual(3);
      } finally {
        await context.close();
      }
    }
  }
});

// ---------------------------------------------------------------------------
// §6.4  Search.
// ---------------------------------------------------------------------------

test("E2E-ACC-04: typing part of a title in the search lists the entry whatever its section and choosing it opens it (§6.4)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base);
  await seedProj(base, "Greenhouse tools");
  await seedCert(base, "Cloud Practitioner");
  await seedTech(base);
  await seedPost(base, "Sunrise notes", "sunrise-notes", "2026-03-09", true);
  const { context, page } = await openOwner(browser, { counter: true });
  try {
    await SearchField(page).fill("  PRACT ");
    await expect(SearchOptions(page)).toHaveCount(1);
    await expect(SearchOptions(page).first()).toContainText("Cloud Practitioner");
    await expect(SearchOptions(page).first()).toContainText("Certifications");
    await SearchOptions(page).first().click();
    await expect(EDIT_HEADING(page)).toBeVisible();
    await expect(Nav(page).getByRole("button", { name: "Certifications", exact: true })).toHaveAttribute("aria-current", "page");
    await expect.poll(() => page.locator("input, textarea").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toContain("Cloud Practitioner");
    expect(await clicksOf(page)).toBeLessThanOrEqual(3);

    await Go(page, "Projects");
    await SearchField(page).fill("sunrise");
    await expect(SearchOptions(page)).toHaveCount(1);
    await expect(SearchOptions(page).first()).toContainText("Sunrise notes");
    await expect(SearchOptions(page).first()).toContainText("Draft");
    await SearchOptions(page).first().click();
    await expect(EDIT_HEADING(page)).toBeVisible();
    await expect(page.getByLabel("Status", { exact: true })).toHaveValue("Draft");
    await expect(Title(page)).toHaveValue("Sunrise notes");

    await SearchField(page).fill("greenhouse");
    await expect(SearchOptions(page)).toHaveCount(1);
    await SearchField(page).fill("no such title anywhere");
    await expect(SearchOptions(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.5  The lists.
// ---------------------------------------------------------------------------

test("E2E-ACC-05: each list section shows its entries with title and key details, and Posts show Draft or Published and filter by status (§6.5)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base, "Engineer", "Acme", 0);
  await seedProj(base, "Portfolio", "My personal site", 0);
  await seedCert(base, "Cloud Practitioner");
  await seedTech(base, "Languages");
  await seedPost(base, "Alpha Published", "alpha-published", "2026-02-10", false);
  await seedPost(base, "Beta Published", "beta-published", "2026-02-09", false);
  await seedPost(base, "Gamma Draft", "gamma-draft", "2026-02-08", true);
  const { context, page } = await openOwner(browser);
  try {
    const cases: [string, string[], string[]][] = [
      ["Experience", ["Title", "Company", "Year", "Actions"], ["Engineer", "Acme", "2022 (2 years)"]],
      ["Projects", ["Title", "Short description", "Tech", "Actions"], ["Portfolio", "My personal site"]],
      ["Certifications", ["Name", "Badge", "Credential link", "Actions"], ["Cloud Practitioner", "https://example.test/cloud"]],
      ["Tech stack", ["Category", "Items", "Actions"], ["Languages", "1 item"]],
    ];
    for (const [section, headers, texts] of cases) {
      await Go(page, section);
      await expect(page.locator("thead th")).toHaveText(headers);
      await expect(page.locator("tbody > tr")).toHaveCount(1);
      for (const t of texts) await expect(page.locator("tbody > tr").first()).toContainText(t);
    }
    await Go(page, "Posts");
    await expect(page.locator("tbody > tr")).toHaveCount(3);
    await expect(Row(page, "Alpha Published")).toContainText("10 February 2026");
    await expect(Row(page, "Alpha Published").getByText("Published", { exact: true })).toHaveCount(1);
    await expect(Row(page, "Gamma Draft").getByText("Draft", { exact: true })).toHaveCount(1);
    const group = page.getByRole("group", { name: "Filter by status" });
    await expect(group.getByRole("button")).toHaveText(["All", "Published", "Draft"]);
    await group.getByRole("button", { name: "Draft", exact: true }).click();
    await expect(page.locator("tbody > tr")).toHaveCount(1);
    await expect(Row(page, "Gamma Draft")).toHaveCount(1);
    await group.getByRole("button", { name: "Published", exact: true }).click();
    await expect(page.locator("tbody > tr")).toHaveCount(2);
    await expect(Row(page, "Gamma Draft")).toHaveCount(0);
    await group.getByRole("button", { name: "All", exact: true }).click();
    await expect(page.locator("tbody > tr")).toHaveCount(3);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.6  Reorder.
// ---------------------------------------------------------------------------

const PROJ_TABLE = "Projects list";
const rowsOf = (page: Page, label: string): Locator => page.getByRole("table", { name: label }).locator("tbody > tr");
const rowOf = (page: Page, label: string, text: string): Locator => rowsOf(page, label).filter({ has: page.getByRole("rowheader", { name: text, exact: true }) });
async function titlesOf(page: Page, label: string): Promise<string[]> {
  return (await rowsOf(page, label).locator("th").allTextContents()).map((t) => t.trim());
}
async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no bounding box");
  return box;
}
async function dragTo(page: Page, handle: Locator, targetY: number): Promise<void> {
  await handle.scrollIntoViewIfNeeded({ timeout: 10000 });
  const b = await boxOf(handle);
  const cx = b.x + b.width / 2;
  await page.mouse.move(cx, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(cx, targetY, { steps: 12 });
  await page.mouse.up();
}

const ALPHA = projContent("Alpha", "Alpha summary");
const BETA = projContent("Beta", "Beta summary");
const GAMMA = projContent("Gamma", "Gamma summary");

test("E2E-ACC-06: dragging a project to the top saves the order, visitors keep the old order until Publish and then see the new one (§6.6)", async ({ browser }) => {
  const base = baseUrlOf();
  await blank(base);
  for (const [i, c] of [ALPHA, BETA, GAMMA].entries()) await add(base, "/api/admin/projects/", { position: i, content: c });
  await add(base, "/api/admin/certifications/", { position: 0, content: certContent("Professional Scrum Developer") });
  await publishApi(base);
  await pollHas(base, "/", "Gamma summary");
  await expect.poll(async () => (await freshGet(base, "/")).text === (await freshGet(base, "/")).text, { timeout: 60000 }).toBe(true);
  const order = (text: string): boolean => text.indexOf("Alpha summary") < text.indexOf("Beta summary") && text.indexOf("Beta summary") < text.indexOf("Gamma summary");
  const { context, page } = await openOwner(browser);
  try {
    await Go(page, "Projects");
    await expect(rowsOf(page, PROJ_TABLE)).toHaveCount(3);
    const target = await boxOf(rowOf(page, PROJ_TABLE, "Alpha"));
    await dragTo(page, rowOf(page, PROJ_TABLE, "Gamma").getByRole("button", { name: "Drag Gamma", exact: true }), target.y + 4);
    await expect(page.getByText("Order saved")).toBeVisible();
    await expect.poll(() => titlesOf(page, PROJ_TABLE)).toEqual(["Gamma", "Alpha", "Beta"]);
    expect((await listOf(base, "projects")).sort((a, b) => a.position - b.position).map((e) => e.content.title)).toEqual(["Gamma", "Alpha", "Beta"]);
    for (let i = 0; i < 2; i += 1) expect(order((await freshGet(base, "/")).text)).toBe(true);
    await PublishBtn(page).click();
    await expect(StatusWith(page, PUBLISH_OK)).toBeVisible();
    await expect.poll(async () => {
      const t = (await freshGet(base, "/")).text;
      return t.indexOf("Gamma summary") >= 0 && t.indexOf("Gamma summary") < t.indexOf("Alpha summary") && t.indexOf("Alpha summary") < t.indexOf("Beta summary");
    }, { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe(true);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-07: Move up and Move down reorder from the keyboard and with a tap on a phone and the order is stored (§6.6)", async ({ browser }) => {
  const base = baseUrlOf();
  for (const [i, t] of ["First", "Second", "Third"].entries()) await seedExp(base, t, "Acme", i);
  for (const [i, t] of ["Alpha", "Beta", "Gamma"].entries()) await seedProj(base, t, "x", i);
  const a = await openOwner(browser);
  try {
    await Go(a.page, "Projects");
    await expect(rowsOf(a.page, PROJ_TABLE)).toHaveCount(3);
    await expect(rowOf(a.page, PROJ_TABLE, "Alpha").getByRole("button", { name: "Move up", exact: true })).toHaveCount(0);
    await rowOf(a.page, PROJ_TABLE, "Alpha").getByRole("button", { name: "Move down", exact: true }).focus();
    await a.page.keyboard.press("Enter");
    await expect.poll(() => titlesOf(a.page, PROJ_TABLE)).toEqual(["Beta", "Alpha", "Gamma"]);
    await expect(a.page.getByText("Order saved")).toBeVisible();
    expect((await listOf(base, "projects")).sort((x, y) => x.position - y.position).map((e) => e.content.title)).toEqual(["Beta", "Alpha", "Gamma"]);
  } finally {
    await a.context.close();
  }
  const b = await openOwner(browser, { width: 375, height: 1400, hasTouch: true });
  try {
    await Go(b.page, "Experience");
    await expect(rowsOf(b.page, "Experience entries")).toHaveCount(3);
    await rowOf(b.page, "Experience entries", "Third").getByRole("button", { name: "Move up", exact: true }).tap();
    await expect.poll(() => titlesOf(b.page, "Experience entries")).toEqual(["First", "Third", "Second"]);
    await expect(b.page.getByText("Order saved")).toBeVisible();
    expect((await listOf(base, "experience")).sort((x, y) => x.position - y.position).map((e) => e.content.title)).toEqual(["First", "Third", "Second"]);
  } finally {
    await b.context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.7 – §6.9  Save state, autosave, leave guard.
// ---------------------------------------------------------------------------

test("E2E-ACC-08: the editor reads Saved when the entry is stored, Unsaved changes after an edit and Saved again once it is stored (§6.7)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProj(base, "Alpha");
  for (const width of [1280, 375]) {
    const { context, page } = await openOwner(browser, { width });
    try {
      await Go(page, "Projects");
      await Edit(Row(page, "Alpha")).click();
      await expect(Saved(page)).toBeVisible();
      await expect(Unsaved(page)).toHaveCount(0);
      await Title(page).fill("Alpha " + width);
      await expect(Unsaved(page)).toBeVisible();
      await expect(Saved(page)).toHaveCount(0);
      await Button(page, "Save").click();
      await expect(StatusWith(page, ENTRY_SAVED)).toBeVisible();
      await expect(Saved(page)).toBeVisible();
      await expect(Unsaved(page)).toHaveCount(0);
      expect((await listOf(base, "projects"))[0].content.title).toBe("Alpha " + width);
      await put(base, "/api/admin/projects/?id=" + (await listOf(base, "projects"))[0].id, { content: projContent("Alpha") });
    } finally {
      await context.close();
    }
  }
});

test("E2E-ACC-09: a couple of seconds after the owner stops typing an existing entry is saved without Save, and an edit that fails a check is not saved and shows its message (§6.8)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProj(base, "Alpha");
  const { context, page } = await openOwner(browser);
  try {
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
    expect((await listOf(base, "projects"))[0].content.title).toBe("Alpha 2");
    await expect(EDIT_HEADING(page)).toBeVisible();

    await Title(page).fill("");
    await expect(page.getByText("Title is required", { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(Unsaved(page)).toBeVisible();
    await page.waitForTimeout(AFTER_DUE);
    expect(writes).toHaveLength(1);
    expect((await listOf(base, "projects"))[0].content.title).toBe("Alpha 2");

    await Title(page).fill("Alpha 3");
    await expect(Saved(page)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Title is required", { exact: true })).toHaveCount(0);
    expect(writes).toHaveLength(2);
    expect((await listOf(base, "projects"))[0].content.title).toBe("Alpha 3");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-10: leaving an editor with unsaved changes asks first, staying keeps the edits, and a reload raises the browser's prompt (§6.9, §5.5)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProj(base, "Alpha");
  await seedCert(base);
  const { context, page } = await openOwner(browser);
  try {
    await Go(page, "Projects");
    await Edit(Row(page, "Alpha")).click();
    await Title(page).fill("Alpha 2");
    await Go(page, "Certifications");
    await expect(Prompt(page)).toBeVisible();
    await expect(Prompt(page)).toContainText("Your edits have not been saved. If you leave now they will be lost.");
    await Stay(page).click();
    await expect(Prompt(page)).toHaveCount(0);
    await expect(EDIT_HEADING(page)).toBeVisible();
    await expect(Title(page)).toHaveValue("Alpha 2");

    // an empty title is never autosaved, so the edit stays unsaved for the rest of the test
    await Title(page).fill("");
    await expect(Unsaved(page)).toBeVisible();
    const dialogPromise = page.waitForEvent("dialog");
    await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
    const dialog = await dialogPromise;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await expect(Title(page)).toHaveValue("");
    expect(new URL(page.url()).pathname).toBe(PANEL);

    await Go(page, "Certifications");
    await expect(Prompt(page)).toBeVisible();
    await Leave(page).click();
    await expect(Prompt(page)).toHaveCount(0);
    await expect(Heading(page, 2, "Certifications")).toBeVisible();
    const kept = String((await listOf(base, "projects"))[0].content.title);
    expect(["Alpha", "Alpha 2"]).toContain(kept);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.10  History.
// ---------------------------------------------------------------------------

const EDITION = (n: number): string => "Edition " + String(n).padStart(2, "0");

test("E2E-ACC-11: the owner opens an entry's history of its last 20 saves, restores one, the public site waits for Publish and the 21st save drops the oldest (§6.10, §5.11)", async ({ browser }) => {
  test.setTimeout(240000);
  const base = baseUrlOf();
  await add(base, "/api/admin/blog-posts/", { content: postContent(EDITION(1), "history-post") });
  for (let n = 2; n <= 21; n += 1) await put(base, "/api/admin/blog-posts/?id=history-post", { content: postContent(EDITION(n), "history-post", "2026-03-01", false, "Body " + n) });
  await publishApi(base);
  await pollHas(base, "/blog/", EDITION(21));
  const { context, page } = await openOwner(browser);
  try {
    await openPost(page, EDITION(21));
    await Button(page, "History").click();
    await expect(Region(page)).toBeVisible();
    await expect(VersionItems(page)).toHaveCount(20);
    await expect(VersionItems(page).first()).toContainText(EDITION(21));
    await expect(VersionItems(page).first()).toContainText("Current");
    await expect(VersionItems(page).last()).toContainText(EDITION(2));
    await expect(VersionItems(page).filter({ hasText: EDITION(1) })).toHaveCount(0);
    await RestoreOf(VersionItems(page).filter({ hasText: EDITION(5) })).click();
    await Button(page, "Confirm restore").click();
    await expect(Title(page)).toHaveValue(EDITION(5));
    await expect(StatusWith(page, "Save restored")).toBeVisible();
    await expect(VersionItems(page)).toHaveCount(20);
    await expect(VersionItems(page).filter({ hasText: EDITION(2) })).toHaveCount(0);
    await expect(VersionItems(page).first()).toContainText(EDITION(5));
    for (let i = 0; i < 2; i += 1) {
      const blog = (await freshGet(base, "/blog/")).text;
      expect(blog).toContain(EDITION(21));
      expect(blog).not.toContain(EDITION(5));
    }
    await PublishBtn(page).click();
    await expect(StatusWith(page, PUBLISH_OK)).toBeVisible();
    await pollHas(base, "/blog/", EDITION(5));
    await pollLacks(base, "/blog/", EDITION(21));
  } finally {
    await context.close();
  }
});

test("E2E-ACC-41: past 20 saves the profile and a list entry each keep only the last 20 versions, the oldest dropped (§5.11)", async () => {
  test.setTimeout(240000);
  const base = baseUrlOf();
  for (let n = 1; n <= 21; n += 1) await seedProfile(base, "Profile headline " + n);
  const expId = await seedExp(base, "Role 1", "Cap Co");
  for (let n = 2; n <= 21; n += 1) await put(base, "/api/admin/experience/?id=" + expId, { content: expContent("Role " + n, "Cap Co") });
  const profile = await apiCall(base, "get", "/api/admin/history/profile/", OWNER());
  expect(profile.status).toBe(200);
  const profileVersions = (profile.json as { versions: { title: string }[] }).versions;
  expect(profileVersions).toHaveLength(20);
  expect(profileVersions[0].title).toBe("Profile headline 21");
  expect(profileVersions.map((version) => version.title)).not.toContain("Profile headline 1");
  const entry = await apiCall(base, "get", "/api/admin/history/?section=experience&id=" + expId, OWNER());
  expect(entry.status).toBe(200);
  const entryVersions = (entry.json as { versions: { title: string }[] }).versions;
  expect(entryVersions).toHaveLength(20);
  expect(entryVersions[0].title).toContain("Role 21");
  expect(entryVersions.some((version) => /^Role 1\b/.test(version.title))).toBe(false);
});

test("E2E-ACC-12: the profile has the same history and a restored version becomes the saved profile (§6.10)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProfile(base, "Frontend engineer");
  await seedProfile(base, "Full-stack engineer");
  const { context, page } = await openOwner(browser);
  try {
    await Go(page, "Profile");
    await Button(page, "History").click();
    await expect(VersionItems(page)).toHaveCount(2);
    await expect(VersionItems(page).first()).toContainText("Current");
    await RestoreOf(VersionItems(page).nth(1)).click();
    await Button(page, "Confirm restore").click();
    await expect(page.getByRole("textbox", { name: "Headline", exact: true })).toHaveValue("Frontend engineer");
    await expect(VersionItems(page)).toHaveCount(3, { timeout: 15000 });
    const stored = await apiCall(base, "get", "/api/admin/profile/", OWNER());
    expect(JSON.stringify(stored.json)).toContain("Frontend engineer");
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.11 / §6.12  The not-live count and Publish.
// ---------------------------------------------------------------------------

const BEFORE = "2026-01-15T09:00:00.000Z";
const PUBLISHED = "2026-01-15T10:00:00.000Z";

// Writes the top-level edit-time map; adds no key to any stored element (carried rule 23).
function backdate(): void {
  const file = readDbFile();
  const map: Record<string, unknown> = {};
  const keys: [string, string][] = [["experience", "id"], ["projects", "id"], ["certifications", "id"], ["tech_categories", "id"], ["blog_posts", "slug"]];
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

// Two changes (an experience entry and a post) after the last Publish; a project and the profile are older.
async function twoChanges(base: string): Promise<void> {
  const expId = await seedExp(base);
  await seedPost(base, "Hello world", "hello-world");
  await seedProj(base, "Portfolio");
  await seedProfile(base);
  backdate();
  markPublished(PUBLISHED);
  await put(base, "/api/admin/experience/?id=" + expId, { content: expContent("Engineer", "Acme") });
  await put(base, "/api/admin/blog-posts/?id=hello-world", { content: postContent("Hello world", "hello-world") });
}

test("E2E-ACC-13: next to Publish the panel counts the saved changes not yet live, the Overview lists them, and after a Publish it shows none and the last publish time, also after a reload and on another device (§6.11)", async ({ browser }) => {
  const base = baseUrlOf();
  await twoChanges(base);
  const a = await openOwner(browser);
  let b: { context: BrowserContext; page: Page } | null = null;
  try {
    await expect(TopText(a.page, "2 changes not live")).toBeVisible();
    await expect(Top(a.page).getByRole("button", { name: "Publish", exact: true })).toBeVisible();
    await expect(Heading(a.page, 3, "Not live")).toBeVisible();
    const items = NotLive(a.page).getByRole("listitem");
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).getByRole("button")).toHaveAccessibleName("Experience: Engineer, Acme");
    await expect(items.nth(1).getByRole("button")).toHaveAccessibleName("Posts: Hello world");
    await NotLive(a.page).getByRole("button", { name: "Experience: Engineer, Acme", exact: true }).click();
    await expect(EDIT_HEADING(a.page)).toBeVisible();
    await Go(a.page, "Overview");
    await PublishBtn(a.page).click();
    await expect(StatusWith(a.page, PUBLISH_OK)).toBeVisible();
    await expect(TopText(a.page, "No changes waiting")).toBeVisible();
    const last = Top(a.page).getByText(/^Last published \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
    await expect(last).toBeVisible();
    const stamp = (await last.textContent()) ?? "";
    const recorded = (readDbFile().publishState as { lastPublishedAt?: string }).lastPublishedAt ?? "";
    expect(stamp).toBe("Last published " + recorded.slice(0, 10) + " " + recorded.slice(11, 16) + " UTC");
    await a.page.reload();
    await expect(TopText(a.page, "No changes waiting")).toBeVisible();
    await expect(TopText(a.page, stamp)).toBeVisible();
    b = await openOwner(browser);
    await expect(TopText(b.page, "No changes waiting")).toBeVisible();
    await expect(TopText(b.page, stamp)).toBeVisible();
    await expect(NotLive(b.page).getByRole("listitem")).toHaveCount(0);
  } finally {
    await a.context.close();
    if (b) await b.context.close();
  }
});

test("E2E-ACC-14: when Publish fails the panel says so and the not-live count and time are unchanged (§6.12)", async ({ browser }) => {
  const base = baseUrlOf();
  await twoChanges(base);
  const { context, page } = await openOwner(browser);
  try {
    await expect(TopText(page, "2 changes not live")).toBeVisible();
    dbBreak();
    await PublishBtn(page).click();
    await expect(AlertWith(page, PUBLISH_FAIL)).toBeVisible();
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

// ---------------------------------------------------------------------------
// §6.13 / §6.14  The visual post editor.
// ---------------------------------------------------------------------------

test("E2E-ACC-15: a post is written in the visual editor with headings, bold, italics, lists, links and code, shown in a Markdown view, stored as Markdown and rendered on its public page as written (§6.13, §5.10)", async ({ browser }) => {
  const base = baseUrlOf();
  const { context, page } = await openOwner(browser);
  try {
    await openNewPost(page, "Release notes", "What changed", "release-notes");
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "Published" });
    await Surface(page).click();
    const tool = (name: string): Locator => Toolbar(page).getByRole("button", { name, exact: true });
    await tool("Heading").click();
    await page.keyboard.type("Release heading");
    await page.keyboard.press("Enter");
    await tool("Bold").click();
    await page.keyboard.type("strong phrase");
    await tool("Bold").click();
    await page.keyboard.type(" and ");
    await tool("Italic").click();
    await page.keyboard.type("slanted phrase");
    await tool("Italic").click();
    await page.keyboard.press("Enter");
    await tool("Bulleted list").click();
    await page.keyboard.type("first item");
    await page.keyboard.press("Enter");
    await page.keyboard.type("second item");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Read the docs");
    for (let i = 0; i < 4; i += 1) await page.keyboard.press("Shift+ArrowLeft");
    await tool("Link").click();
    await page.getByRole("textbox", { name: "Link address", exact: true }).fill("https://example.com/docs");
    await Button(page, "Apply link").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await tool("Code").click();
    await page.keyboard.type("npm run build");

    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toBeVisible();
    const shown = await BodyBox(page).inputValue();
    expect(shown).toContain("## Release heading");
    expect(shown).toContain("**strong phrase**");
    await ViewButton(page, "Visual").click();
    await expect(Surface(page)).toBeVisible();

    await Button(page, "Save").click();
    await expect(page.getByText(ENTRY_SAVED).first()).toBeVisible();
    await PublishBtn(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();

    const posts = (readDbFile().blog_posts ?? []) as { slug: string; data: { body: string } }[];
    const body = posts.find((p) => p.slug === "release-notes")?.data.body ?? "";
    expect(body).toContain("## Release heading");
    expect(body).toContain("**strong phrase**");
    expect(body).toContain("*slanted phrase*");
    expect(body).toContain("[docs](https://example.com/docs)");
    expect(body).toContain("`npm run build`");
    expect(body).not.toMatch(/<(p|h2|strong|em|ul|li)[ >]/);

    await expect.poll(async () => (await freshGet(base, "/blog/release-notes/")).text, { timeout: 60000 }).toMatch(/<h2[^>]*>Release heading/);
    const html = (await freshGet(base, "/blog/release-notes/")).text;
    expect(html).toContain("<strong>strong phrase</strong>");
    expect(html).toContain("<em>slanted phrase</em>");
    expect(html).toContain('<a href="https://example.com/docs">docs</a>');
    expect(html).toMatch(/<li>(<p>)?first item/);
    expect(html).toMatch(/<li>(<p>)?second item/);
    expect(html).toMatch(/<code[^>]*>npm run build<\/code>/);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-16: an image chosen from the library is inserted into the post and appears on its public page after Publish (§6.13)", async ({ browser }) => {
  const base = baseUrlOf();
  writeDbAtomic({ images: [GREEN] });
  const url = publicOf(GREEN.id);
  const { context, page } = await openOwner(browser);
  try {
    await openNewPost(page, "Garden tour", "Excerpt", "garden-tour");
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "Published" });
    await Surface(page).click();
    await page.keyboard.type("Welcome");
    await expect(Button(page, "Insert image")).toBeVisible({ timeout: 8000 });
    await Button(page, "Insert image").click();
    const picker = page.getByRole("dialog", { name: "Choose an image", exact: true });
    await expect(picker).toBeVisible();
    await picker.getByRole("button", { name: "greenhouse.png", exact: true }).click();
    await expect(picker).toHaveCount(0);
    const inserted = Surface(page).getByRole("img").and(page.locator('[src="' + url + '"]'));
    await expect(inserted).toHaveCount(1);
    await expect(inserted).toBeVisible();
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue("Welcome\n\n![greenhouse.png](" + url + ")\n");
    await Button(page, "Save").click();
    await expect(page.getByText(ENTRY_SAVED).first()).toBeVisible();
    await PublishBtn(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();
    await pollHas(base, "/blog/garden-tour/", '<img src="' + url + '" alt="greenhouse.png">');
  } finally {
    await context.close();
  }
});

test("E2E-ACC-17: an existing post opened, switched between views and saved without edits renders exactly the same on its public page (§6.14, §5.7)", async ({ browser }) => {
  const base = baseUrlOf();
  const original = "# Hello\n\n- one\n- two\n\nSome **bold** text.";
  await seedPost(base, "Hello world", "hello-world", "2026-03-01", false, original);
  await publishApi(base);
  await pollHas(base, "/blog/hello-world/", "Some");
  let before = "";
  await expect.poll(async () => { before = strip((await freshGet(base, "/blog/hello-world/")).text); return before.includes("Some"); }, { timeout: 60000 }).toBe(true);
  const { context, page } = await openOwner(browser);
  try {
    await expect(TopText(page, "No changes waiting")).toBeVisible();
    await openPost(page, "Hello world");
    await expect(Surface(page)).toBeVisible();
    const writes = recordWrites(page);
    await page.waitForTimeout(AFTER_DUE);
    expect(writes).toEqual([]);
    await expect(Unsaved(page)).toHaveCount(0);
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue(original);
    await ViewButton(page, "Visual").click();
    await expect(Surface(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);
    await Button(page, "Save").click();
    await expect(page.getByText(ENTRY_SAVED).first()).toBeVisible();
    const posts = (readDbFile().blog_posts ?? []) as { slug: string; data: { body: string } }[];
    expect(posts.find((p) => p.slug === "hello-world")?.data.body).toBe(original);
    await seedPost(base, "Marker post", "marker-post");
    await PublishBtn(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();
    await pollHas(base, "/blog/", "Marker post");
    await expect.poll(async () => strip((await freshGet(base, "/blog/hello-world/")).text), { timeout: 60000 }).toBe(before);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.15  The calendar.
// ---------------------------------------------------------------------------

const NOW = "2026-11-30T10:00:00Z";

test("E2E-ACC-18: a post's date is chosen from a calendar by mouse or keyboard without typing and the public page shows the same date in any time zone (§6.15, §5.14)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPost(base, "Notes on moving", "moving-notes", "2026-05-15");
  const { context, page } = await openOwner(browser, { timezoneId: "Pacific/Tongatapu", now: NOW });
  try {
    await openPost(page, "Notes on moving");
    await expect(page.getByRole("textbox", { name: "Date" })).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("15 May 2026");
    await DateButton(page).click();
    await expect(Calendar(page)).toBeVisible();
    await expect(MonthTitle(page)).toHaveText("May 2026");
    await CalStep(page, "Next month").click();
    await expect(MonthTitle(page)).toHaveText("Jun 2026");
    await Day(page, "20 Jun 2026").click();
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("20 Jun 2026");
    await expect.poll(async () => (await listOf(base, "blog-posts"))[0].content.date, { timeout: 20000 }).toBe("2026-06-20");
    await expect(Saved(page)).toBeVisible();

    await DateButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(Day(page, "20 Jun 2026")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(Day(page, "27 Jun 2026")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(DateButton(page)).toHaveText("27 Jun 2026");
    await expect.poll(async () => (await listOf(base, "blog-posts"))[0].content.date, { timeout: 20000 }).toBe("2026-06-27");

    await PublishBtn(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();
    await pollHas(base, "/blog/moving-notes/", "27 June 2026");
  } finally {
    await context.close();
  }
  for (const timezoneId of ["Pacific/Kiritimati", "America/Los_Angeles"]) {
    const visitor = await browser.newContext({ baseURL: base, timezoneId });
    try {
      const pub = await visitor.newPage();
      await pub.goto("/blog/moving-notes/");
      await expect(pub.locator('time[datetime="2026-06-27"]').first()).toHaveText("27 June 2026");
    } finally {
      await visitor.close();
    }
  }
});

// ---------------------------------------------------------------------------
// §6.16 / §6.17  Experience months.
// ---------------------------------------------------------------------------

const ACME = expContent("Software Engineer", "Acme", { year: "2022", duration: "Two busy years", description: "Built the billing service." });
const BETA_EXP = expContent("Analyst", "Beta", { year: "2021", duration: "Jan 2021 - Mar 2023", description: "Reported on sales." });
const GAMMA_EXP = expContent("Intern", "Gamma", { year: "2019", duration: "Summer, 3 months", description: "Filed reports." });
const storedExp = (): { id: string; position: number; data: Record<string, unknown> }[] => (readDbFile().experience ?? []) as { id: string; position: number; data: Record<string, unknown> }[];

async function openEntry(page: Page, title: string): Promise<void> {
  await Go(page, "Experience");
  await Edit(Row(page, title)).click();
  await expect(EDIT_HEADING(page)).toBeVisible();
  await expect(StartBtn(page)).toBeVisible({ timeout: 5000 });
}

test("E2E-ACC-19: an Experience entry's start and end are chosen as months with an I still work here switch, limits are enforced and the public timeline shows the generated text (§6.16)", async ({ browser }) => {
  const base = baseUrlOf();
  await add(base, "/api/admin/experience/", { position: 0, content: ACME });
  await publishApi(base);
  await pollHas(base, "/", "Two busy years");
  const { context, page } = await openOwner(browser, { timezoneId: "UTC", now: NOW });
  try {
    await openEntry(page, "Software Engineer");
    await expect(page.getByRole("textbox", { name: "Year", exact: true })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Duration", exact: true })).toHaveCount(0);
    await chooseMonth(page, "start", "2022-06");
    await chooseMonth(page, "end", "2024-02");

    // limits: no end before the start, no month after the current UTC month
    await EndBtn(page).click();
    const dialog = MonthDialog(page, "end");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Previous year", exact: true }).click();
    await expect(YearTitle(dialog)).toHaveText("2023");
    await dialog.getByRole("button", { name: "Previous year", exact: true }).click();
    await expect(YearTitle(dialog)).toHaveText("2022");
    await expect(MonthBtn(dialog, "May 2022")).toHaveAttribute("aria-disabled", "true");
    await MonthBtn(dialog, "May 2022").click({ force: true });
    await expect(dialog).toBeVisible();
    await expect(EndBtn(page)).toHaveText("Feb 2024");
    await expect(MonthBtn(dialog, "Jun 2022")).not.toHaveAttribute("aria-disabled", "true");
    for (let i = 0; i < 4; i += 1) await dialog.getByRole("button", { name: "Next year", exact: true }).click();
    await expect(YearTitle(dialog)).toHaveText("2026");
    await expect(MonthBtn(dialog, "Dec 2026")).toHaveAttribute("aria-disabled", "true");
    await expect(MonthBtn(dialog, "Nov 2026")).not.toHaveAttribute("aria-disabled", "true");
    await MonthBtn(dialog, "Dec 2026").click({ force: true });
    await expect(dialog).toBeVisible();
    await expect(EndBtn(page)).toHaveText("Feb 2024");
    await page.keyboard.press("Escape");
    await expect(EndBtn(page)).toHaveText("Feb 2024");

    // the start picker refuses a month in the future as well
    await StartBtn(page).click();
    const startDialog = MonthDialog(page, "start");
    await expect(startDialog).toBeVisible();
    for (let i = 0; i < 4; i += 1) await startDialog.getByRole("button", { name: "Next year", exact: true }).click();
    await expect(YearTitle(startDialog)).toHaveText("2026");
    await expect(MonthBtn(startDialog, "Dec 2026")).toHaveAttribute("aria-disabled", "true");
    await MonthBtn(startDialog, "Dec 2026").click({ force: true });
    await expect(startDialog).toBeVisible();
    await expect(StartBtn(page)).toHaveText("Jun 2022");
    await page.keyboard.press("Escape");
    await expect(StartBtn(page)).toHaveText("Jun 2022");

    await Button(page, "Save").click();
    await expect(StatusWith(page, ENTRY_SAVED)).toBeVisible();
    expect(storedExp()[0].data).toEqual({ ...ACME, year: "2022", duration: "Jun 2022 – Feb 2024", startMonth: "2022-06", endMonth: "2024-02", current: false });
    for (let i = 0; i < 2; i += 1) expect((await freshGet(base, "/")).text).toContain("Two busy years");
    await PublishBtn(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();
    await pollHas(base, "/", "Jun 2022 – Feb 2024");

    await openEntry(page, "Software Engineer");
    await StillBox(page).click();
    await expect(StillBox(page)).toBeChecked();
    await expect(EndBtn(page)).toHaveCount(0);
    await chooseMonth(page, "start", "2024-03");
    await Button(page, "Save").click();
    await expect(StatusWith(page, ENTRY_SAVED)).toBeVisible();
    expect(storedExp()[0].data.duration).toBe("Mar 2024 – present");
    expect(storedExp()[0].data.current).toBe(true);
    await PublishBtn(page).click();
    await pollHas(base, "/", "Mar 2024 – present");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-20: an entry with recognisable text opens with its months pre-filled and one that is not shows its text and empty pickers, writing nothing (§6.17)", async ({ browser }) => {
  const base = baseUrlOf();
  await add(base, "/api/admin/experience/", { position: 0, content: BETA_EXP });
  await add(base, "/api/admin/experience/", { position: 1, content: GAMMA_EXP });
  const before = JSON.stringify(storedExp());
  const { context, page } = await openOwner(browser, { timezoneId: "UTC", now: NOW });
  try {
    const writes = recordWrites(page);
    await openEntry(page, "Analyst");
    await expect(StartBtn(page)).toHaveText("Jan 2021");
    await expect(EndBtn(page)).toHaveText("Mar 2023");
    await expect(page.getByText("Current wording")).toHaveCount(0);
    await expect(Saved(page)).toBeVisible();
    await page.waitForTimeout(AFTER_DUE);
    await expect(Saved(page)).toBeVisible();
    await Button(page, "Cancel").click();
    await openEntry(page, "Intern");
    await expect(page.getByText("Current wording: 2019 (Summer, 3 months)", { exact: true })).toBeVisible();
    await expect(StartBtn(page)).toHaveText("Choose a month");
    await expect(EndBtn(page)).toHaveText("Choose a month");
    await page.waitForTimeout(AFTER_DUE);
    await expect(Saved(page)).toBeVisible();
    expect(writes).toHaveLength(0);
    expect(JSON.stringify(storedExp())).toBe(before);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-21: an existing Experience entry's public year and duration text change only after the owner saves that entry and then publishes (§6.17, §5.8)", async ({ browser }) => {
  const base = baseUrlOf();
  await add(base, "/api/admin/experience/", { position: 0, content: BETA_EXP });
  await publishApi(base);
  await pollHas(base, "/", "Jan 2021 - Mar 2023");
  const { context, page } = await openOwner(browser, { timezoneId: "UTC", now: NOW });
  try {
    await openEntry(page, "Analyst");
    await Button(page, "Cancel").click();
    expect(storedExp()[0].data).toEqual(BETA_EXP);
    let text = (await freshGet(base, "/")).text;
    expect(text).toContain("Jan 2021 - Mar 2023");
    expect(text).not.toContain("Jan 2021 – Mar 2023");

    await openEntry(page, "Analyst");
    await Button(page, "Save").click();
    await expect(StatusWith(page, ENTRY_SAVED)).toBeVisible();
    expect(storedExp()[0].data.duration).toBe("Jan 2021 – Mar 2023");
    for (let i = 0; i < 2; i += 1) {
      text = (await freshGet(base, "/")).text;
      expect(text).toContain("Jan 2021 - Mar 2023");
      expect(text).not.toContain("Jan 2021 – Mar 2023");
    }
    await PublishBtn(page).click();
    await pollHas(base, "/", "Jan 2021 – Mar 2023");
    await pollLacks(base, "/", "Jan 2021 - Mar 2023");
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.18  The image gallery.
// ---------------------------------------------------------------------------

function seedGalleryContent(): void {
  seedImages([HEADSHOT, SHOT, COVER, SPARE]);
  writeDbFile({
    profile: { name: "Keith Lim", headline: "Software Engineer", about: [], photo: publicOf(HEADSHOT.id), email: "", resumeLink: "", socialLinks: [] },
    projects: [{ id: "proj-1", position: 0, data: { ...projContent("Portfolio site", ""), description: ["![shot](" + publicOf(SHOT.id) + ")"] } }],
    blog_posts: [{ slug: "hello", status: "draft", data: { ...postContent("Hello", "hello", "2026-01-01", true, "Hi"), coverImage: publicOf(COVER.id) } }],
  });
}

test("E2E-ACC-22: the images section shows each image with its size, pixel dimensions and where it is used, at a desk and on a phone (§6.18)", async ({ browser }) => {
  for (const width of [1280, 375]) {
    dbReset();
    storeReset();
    seedGalleryContent();
    const { context, page } = await openOwner(browser, { width, storage: true });
    try {
      await Go(page, "Images");
      await expect(Cards(page)).toHaveCount(4);
      const head = CardOf(page, "headshot.png");
      await expect(head.getByText("300 KB", { exact: true })).toBeVisible();
      await expect(head.getByText("800 × 600", { exact: true })).toBeVisible();
      await expect(head.locator("img")).toHaveAttribute("src", publicOf(HEADSHOT.id));
      await expect(head.getByText("Used in: Profile photo", { exact: true })).toBeVisible();
      await expect(CardOf(page, "shot.png").getByText('Used in: Project "Portfolio site"', { exact: true })).toBeVisible();
      await expect(CardOf(page, "cover.png").getByText('Used in: Post "Hello" (draft)', { exact: true })).toBeVisible();
      await expect(CardOf(page, "spare.png").getByText("Not used", { exact: true })).toBeVisible();
      await expect(CardOf(page, "spare.png").getByText("10 × 10", { exact: true })).toBeVisible();
      await expect(Library(page).getByRole("alert")).toHaveCount(0);
      await noSidewaysScroll(page, "gallery " + width);
    } finally {
      await context.close();
    }
  }
});

test("E2E-ACC-42: an SVG shows the pixels it declares and a dash when it declares no size (§6.18)", async ({ browser }) => {
  const sized: ImageRow = { id: "88888888-8888-4888-8888-888888888888.svg", name: "sized.svg", contentType: "image/svg+xml", size: 300 };
  const bare: ImageRow = { id: "99999999-9999-4999-8999-999999999999.svg", name: "bare.svg", contentType: "image/svg+xml", size: 200 };
  writeDbFile({ images: [sized, bare] });
  putStored(sized.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><rect width="120" height="80"/></svg>'), "image/svg+xml");
  putStored(bare.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24"/></svg>'), "image/svg+xml");
  const { context, page } = await openOwner(browser, { storage: true });
  try {
    await Go(page, "Images");
    await expect(Cards(page)).toHaveCount(2);
    await expect(CardOf(page, "sized.svg").getByText("120 × 80", { exact: true })).toBeVisible();
    await expect(CardOf(page, "bare.svg").getByText("\u2014", { exact: true })).toBeVisible();
    await expect(CardOf(page, "bare.svg").getByText("\u2026", { exact: true })).toHaveCount(0);
    await expect(Library(page).getByRole("alert").filter({ hasText: "could not" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-23: a PNG dropped on the area or chosen with Browse is uploaded at once with its size and pixels, and a delete asks first (§6.18, §5.4)", async ({ browser }) => {
  seedImages([HEADSHOT]);
  const { context, page } = await openOwner(browser, { storage: true });
  try {
    await Go(page, "Images");
    await expect(Cards(page)).toHaveCount(1);
    await dropOn(page, [{ name: "dropped.png", type: "image/png", base64: pngSized(40, 30, 2048).toString("base64") }]);
    await expect(CardOf(page, "dropped.png")).toHaveCount(1);
    await expect(CardOf(page, "dropped.png").getByText("40 × 30", { exact: true })).toBeVisible();
    await expect(CardOf(page, "dropped.png").getByText("2 KB", { exact: true })).toBeVisible();
    await expect(Cards(page).first()).toContainText("dropped.png");

    const chooserPending = page.waitForEvent("filechooser");
    await BrowseBtn(page).focus();
    await expect(BrowseBtn(page)).toBeFocused();
    await page.keyboard.press("Enter");
    const chooser = await chooserPending;
    await chooser.setFiles({ name: "browsed.png", mimeType: "image/png", buffer: pngSized(20, 10, 3072) });
    await expect(CardOf(page, "browsed.png").getByText("20 × 10", { exact: true })).toBeVisible();
    await expect(Cards(page)).toHaveCount(3);
    const stored = (readDbFile().images as ImageRow[]).map((r) => r.name);
    expect(stored).toEqual(expect.arrayContaining(["dropped.png", "browsed.png", "headshot.png"]));

    await page.reload();
    await Go(page, "Images");
    await expect(Cards(page)).toHaveCount(3);

    const card = CardOf(page, "dropped.png");
    await card.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(ConfirmGroup(page)).toBeVisible();
    await expect(Cards(page)).toHaveCount(3);
    await ConfirmGroup(page).getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(ConfirmGroup(page)).toHaveCount(0);
    await expect(Cards(page)).toHaveCount(3);
    expect((readDbFile().images as ImageRow[]).some((r) => r.name === "dropped.png")).toBe(true);
    await card.getByRole("button", { name: "Delete", exact: true }).click();
    await ConfirmGroup(page).getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(Cards(page)).toHaveCount(2);
    expect((readDbFile().images as ImageRow[]).some((r) => r.name === "dropped.png")).toBe(false);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-24: an image over 5 MB, a wrong type, an empty file or two files at once is refused with its reason, sends nothing and the library is unchanged (§6.18)", async ({ browser }) => {
  const base = baseUrlOf();
  const cases: { label: string; files?: DropFile[]; chosen?: { name: string; mimeType: string; buffer: Buffer }; message: string }[] = [
    { label: "over 5 MB", files: [{ name: "big.png", type: "image/png", size: 5242881 }], message: "That image is over 5 MB" },
    { label: "pdf", files: [{ name: "doc.pdf", type: "application/pdf", size: 8 }], message: "Only PNG, JPEG, WebP or SVG images can be uploaded" },
    { label: "empty", files: [{ name: "empty.png", type: "image/png", size: 0 }], message: "That file is empty" },
    { label: "two files", files: [{ name: "one.png", type: "image/png", size: 100 }, { name: "two.png", type: "image/png", size: 100 }], message: "Drop one image at a time" },
    { label: "browse over 5 MB", chosen: { name: "six.png", mimeType: "image/png", buffer: Buffer.alloc(6291456) }, message: "That image is over 5 MB" },
  ];
  for (const entry of cases) {
    dbReset();
    storeReset();
    seedImages([HEADSHOT]);
    const { context, page } = await openOwner(browser, { storage: true });
    try {
      const posts: string[] = [];
      page.on("request", (r) => { if (r.method() === "POST" && new URL(r.url()).pathname.startsWith("/api/admin/images/")) posts.push(new URL(r.url()).pathname); });
      await Go(page, "Images");
      await expect(Cards(page)).toHaveCount(1);
      if (entry.files !== undefined) {
        await dropOn(page, entry.files);
      } else if (entry.chosen !== undefined) {
        const chooserPending = page.waitForEvent("filechooser");
        await BrowseBtn(page).click();
        const chooser = await chooserPending;
        await chooser.setFiles(entry.chosen);
      }
      await expect(Library(page).getByRole("alert").filter({ hasText: entry.message }), entry.label).toBeVisible();
      expect(posts, entry.label).toEqual([]);
      await expect(Cards(page), entry.label).toHaveCount(1);
      expect(readDbFile().images, entry.label).toEqual([HEADSHOT]);
    } finally {
      await context.close();
    }
  }
  dbReset();
  seedImages([HEADSHOT]);
  const before = JSON.stringify(readDbFile());
  for (const body of [
    { name: "doc.pdf", type: "application/pdf", size: 100 },
    { name: "big.png", type: "image/png", size: 5242881 },
    { name: "empty.png", type: "image/png", size: 0 },
  ]) {
    const reply = await apiCall(base, "post", "/api/admin/images/upload/", OWNER(), body);
    expect(reply.status, JSON.stringify(body)).toBe(400);
  }
  expect(JSON.stringify(readDbFile())).toBe(before);
});

// ---------------------------------------------------------------------------
// §6.19  Light and dark themes.
// ---------------------------------------------------------------------------

function contrastOf(locator: Locator): Promise<number> {
  return locator.evaluate((el) => {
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
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("data-theme", /^(light|dark)$/);
  for (let i = 0; i < 2; i += 1) {
    if ((await page.locator("html").getAttribute("data-theme")) === theme) break;
    await Button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  }
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

test("E2E-ACC-25: every panel screen keeps readable text and a visible panel in both the light and the dark theme (§6.19)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base);
  await seedProj(base, "Portfolio");
  await seedCert(base);
  await seedTech(base);
  await seedPost(base, "Hello world", "hello-world");
  await seedProfile(base);
  seedImages([HEADSHOT]);
  const { context, page } = await openOwner(browser, { storage: true });
  try {
    const pageBg: Record<string, string> = {};
    for (const theme of ["light", "dark"] as const) {
      await setTheme(page, theme);
      for (const label of SECTIONS) {
        await Go(page, label);
        await expectScreen(page, label);
        const heading = page.getByRole("heading", { level: 2 }).first();
        expect(await contrastOf(heading), theme + " " + label + " heading").toBeGreaterThanOrEqual(4.5);
        expect(await contrastOf(Nav(page).getByRole("button", { name: label, exact: true })), theme + " " + label + " menu").toBeGreaterThanOrEqual(4.5);
        if (["Experience", "Projects", "Certifications", "Tech stack", "Posts"].includes(label)) {
          expect(await contrastOf(page.locator("tbody th").first()), theme + " " + label + " row").toBeGreaterThanOrEqual(4.5);
        }
        if (label === "Images") expect(await contrastOf(Cards(page).first().getByText("headshot.png", { exact: true })), theme + " image name").toBeGreaterThanOrEqual(4.5);
      }
      await Go(page, "Projects");
      await Edit(Row(page, "Portfolio")).click();
      expect(await contrastOf(Saved(page)), theme + " saved").toBeGreaterThanOrEqual(4.5);
      await Button(page, "Cancel").click();
      pageBg[theme] = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    }
    expect(pageBg.light).not.toBe(pageBg.dark);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §6.20  The earlier admin tests.
// ---------------------------------------------------------------------------

test("E2E-ACC-26: every earlier admin spec file is still present, holds its tests and carries no silencing marker (§6.20)", () => {
  const marker = new RegExp("\\.(" + ["sk" + "ip", "on" + "ly", "fix" + "me"].join("|") + ")\\s*\\(");
  const own = "cms-admin-redesign-acceptance.spec.ts";
  const files = fs.readdirSync(path.join(ROOT, "e2e")).filter((f) => /^(owner|cms|retire)-.*\.spec\.ts$/.test(f) && f !== own);
  expect(files.length).toBeGreaterThanOrEqual(32);
  let total = 0;
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, "e2e", file), "utf8");
    const count = (text.match(/^\s*test\(/gm) ?? []).length;
    expect(count, file).toBeGreaterThan(0);
    expect(marker.test(text), file + " holds a silencing marker").toBe(false);
    total += count;
  }
  expect(total).toBeGreaterThanOrEqual(786);
});

// ---------------------------------------------------------------------------
// §5.1  Only the owner.
// ---------------------------------------------------------------------------

test("E2E-ACC-27: signed out or as another account nothing from the database is shown and every admin endpoint refuses without a leak or a write (§5.1)", async ({ browser }) => {
  const base = baseUrlOf();
  const expId = await seedExp(base, "Secret Role", "Hidden Co");
  const projId = await seedProj(base, "Secret Project");
  const certId = await seedCert(base, "Secret Cert");
  const techId = await seedTech(base, "Secret Category");
  await seedPost(base, "Secret Post", "secret-post");
  await seedProfile(base, "Secret Headline");
  seedImages([HEADSHOT]);
  const leaks = ["Secret Role", "Hidden Co", "Secret Project", "Secret Cert", "Secret Category", "Secret Post", "Secret Headline", "headshot.png"];

  const views: { claims: Claims | null; shown: (page: Page) => Locator }[] = [
    { claims: null, shown: (page) => Button(page, "Sign in with Google") },
    { claims: OTHER(), shown: (page) => page.getByText("This account is not allowed to use the admin panel.") },
  ];
  for (const view of views) {
    const { context, page } = await openOwner(browser, { claims: view.claims });
    try {
      const urls: string[] = [];
      page.on("request", (r) => urls.push(r.url()));
      await page.goto(PANEL);
      await expect(view.shown(page).first()).toBeVisible();
      for (const word of leaks) await expect(page.locator("body")).not.toContainText(word);
      await expect(page.locator("tbody > tr")).toHaveCount(0);
      expect(urls.filter((u) => u.includes("/api/admin/"))).toEqual([]);
    } finally {
      await context.close();
    }
  }

  const uuid = "11111111-1111-4111-8111-111111111111";
  const calls: [Method, string, unknown?][] = [
    ["get", "/api/admin/profile/"], ["put", "/api/admin/profile/", PROFILE("Hacked")],
    ["get", "/api/admin/images/"], ["get", "/api/admin/images/?usage=1"],
    ["post", "/api/admin/images/upload/", { name: "x.png", type: "image/png", size: 100 }],
    ["post", "/api/admin/images/", { id: uuid + ".png", name: "x.png", type: "image/png", size: 70 }],
    ["delete", "/api/admin/images/?id=" + HEADSHOT.id],
    ["get", "/api/admin/experience/"], ["post", "/api/admin/experience/", { position: 9, content: expContent("Hacked", "Co") }],
    ["put", "/api/admin/experience/?id=" + expId, { content: expContent("Hacked", "Co") }], ["delete", "/api/admin/experience/?id=" + expId],
    ["get", "/api/admin/projects/"], ["post", "/api/admin/projects/", { position: 9, content: projContent("Hacked") }],
    ["put", "/api/admin/projects/?id=" + projId, { content: projContent("Hacked") }], ["delete", "/api/admin/projects/?id=" + projId],
    ["patch", "/api/admin/projects/", { changes: [{ id: projId, position: 3 }] }],
    ["get", "/api/admin/certifications/"], ["delete", "/api/admin/certifications/?id=" + certId],
    ["get", "/api/admin/tech-stack/"], ["delete", "/api/admin/tech-stack/?id=" + techId],
    ["get", "/api/admin/blog-posts/"], ["get", "/api/admin/blog-posts/?slug=secret-post"],
    ["post", "/api/admin/blog-posts/", { content: postContent("Hacked", "hacked") }], ["delete", "/api/admin/blog-posts/?id=secret-post"],
    ["post", "/api/admin/publish/"], ["get", "/api/admin/publish/status/"],
    ["get", "/api/admin/history/?section=experience&id=" + expId], ["post", "/api/admin/history/", { section: "experience", id: expId, versionId: "1" }],
    ["get", "/api/admin/history/profile/"], ["post", "/api/admin/history/profile/", { versionId: "1" }],
  ];
  const senders: { label: string; cookie: string | null; status: number; error: string }[] = [
    { label: "no cookie", cookie: null, status: 401, error: "not-signed-in" },
    { label: "not a token", cookie: SESSION_COOKIE + "=not-a-token", status: 401, error: "not-signed-in" },
    { label: "other account", cookie: await cookieOf(OTHER()), status: 403, error: "not-allowed" },
    { label: "unverified owner", cookie: await cookieOf(UNVERIFIED()), status: 403, error: "not-allowed" },
  ];
  const stateBefore = fs.readFileSync(DB_FILE, "utf8");
  const storeBefore = fs.readdirSync(STORE_DIR).sort();
  for (const sender of senders) {
    for (const [method, url, body] of calls) {
      const where = sender.label + " " + method + " " + url;
      const reply = await callWith(base, method, url, sender.cookie, body);
      expect(reply.status, where).toBe(sender.status);
      expect(reply.json, where).toEqual({ error: sender.error });
      for (const word of leaks) expect(reply.text.includes(word), where + " leaks " + word).toBe(false);
    }
  }
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(stateBefore);
  expect(fs.readdirSync(STORE_DIR).sort()).toEqual(storeBefore);
});

// ---------------------------------------------------------------------------
// §5.2  Saving never reaches visitors before Publish.
// ---------------------------------------------------------------------------

test("E2E-ACC-28: a save, an autosave and a restored version change no public page, feed or sitemap until the owner presses Publish (§5.2)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPost(base, "Alpha title", "alpha-post");
  await publishApi(base);
  await pollHas(base, "/blog/", "Alpha title");
  await pollHas(base, "/rss.xml", "Alpha title");
  await pollHas(base, "/sitemap.xml", "alpha-post");
  await pollHas(base, "/blog/alpha-post/", "Alpha title");
  const unchanged = async (label: string): Promise<void> => {
    for (let i = 0; i < 2; i += 1) {
      for (const url of ["/blog/", "/blog/alpha-post/", "/rss.xml"]) {
        const text = (await freshGet(base, url)).text;
        expect(text, label + " " + url).toContain("Alpha title");
        expect(text, label + " " + url).not.toContain("Beta title");
        expect(text, label + " " + url).not.toContain("Gamma title");
      }
      expect((await freshGet(base, "/sitemap.xml")).text, label).toContain("alpha-post");
    }
  };
  await put(base, "/api/admin/blog-posts/?id=alpha-post", { content: postContent("Beta title", "alpha-post") });
  await unchanged("saved");
  const { context, page } = await openOwner(browser);
  try {
    await openPost(page, "Beta title");
    await Title(page).fill("Gamma title");
    await expect(Saved(page)).toBeVisible({ timeout: 10000 });
    expect((await listOf(base, "blog-posts"))[0].content.title).toBe("Gamma title");
    await unchanged("autosaved");
    await Button(page, "History").click();
    await RestoreOf(VersionItems(page).filter({ hasText: "Beta title" })).click();
    await Button(page, "Confirm restore").click();
    await expect(Title(page)).toHaveValue("Beta title");
    await unchanged("restored");
    await PublishBtn(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();
    await pollHas(base, "/blog/", "Beta title");
    expect((await freshGet(base, "/blog/")).text).not.toContain("Gamma title");
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §5.3  A draft is never public.
// ---------------------------------------------------------------------------

test("E2E-ACC-29: a draft post never appears on a public page, the feed, the sitemap or the public read, however it is saved, and a published post made a draft disappears (§5.3)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPost(base, "Visible post", "visible-post");
  await seedPost(base, "Secret draft", "secret-draft", "2026-03-02", true);
  await publishApi(base);
  await pollHas(base, "/blog/", "Visible post");
  const noDraft = async (label: string): Promise<void> => {
    for (const url of ["/blog/", "/rss.xml", "/sitemap.xml"]) {
      const text = (await freshGet(base, url)).text;
      expect(text, label + " " + url).not.toContain("Secret draft");
      expect(text, label + " " + url).not.toContain("secret-draft");
    }
    expect((await freshGet(base, "/blog/secret-draft/")).status, label).toBe(404);
    const read = await apiCall(base, "get", "/api/admin/blog-posts/published/", null);
    expect(read.status).toBe(200);
    expect(read.text, label).not.toContain("Secret draft");
  };
  await pollHas(base, "/rss.xml", "Visible post");
  await noDraft("first publish");
  const { context, page } = await openOwner(browser);
  try {
    await openPost(page, "Secret draft");
    await Title(page).fill("Secret draft two");
    await expect(Saved(page)).toBeVisible({ timeout: 10000 });
    await seedPost(base, "Marker post", "marker-post");
    await PublishBtn(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();
    await pollHas(base, "/blog/", "Marker post");
    for (const url of ["/blog/", "/rss.xml", "/sitemap.xml"]) {
      const text = (await freshGet(base, url)).text;
      expect(text, url).not.toContain("Secret draft");
      expect(text, url).not.toContain("secret-draft");
    }
    expect((await freshGet(base, "/blog/secret-draft/")).status).toBe(404);

    // choosing the current section again only keeps the open editor, so leave it first
    await Button(page, "Cancel").click();
    await expect(EDIT_HEADING(page)).toHaveCount(0);
    await openPost(page, "Visible post");
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "Draft" });
    await Button(page, "Save").click();
    await expect(page.getByText(ENTRY_SAVED).first()).toBeVisible();
    await PublishBtn(page).click();
    await pollLacks(base, "/blog/", "Visible post");
    await pollLacks(base, "/rss.xml", "Visible post");
    await pollLacks(base, "/sitemap.xml", "visible-post");
    await pollStatus(base, "/blog/visible-post/", 404);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §5.4  Delete asks first.
// ---------------------------------------------------------------------------

test("E2E-ACC-30: Delete only asks, Cancel leaves the item in place and only Confirm delete removes it, in every list section (§5.4)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedExp(base, "Engineer", "Acme");
  await seedProj(base, "Portfolio");
  await seedCert(base, "Cloud Practitioner");
  await seedTech(base, "Languages");
  await seedPost(base, "Hello world", "hello-world");
  const cases: [string, string, string][] = [
    ["Experience", "experience", "Engineer"], ["Projects", "projects", "Portfolio"], ["Certifications", "certifications", "Cloud Practitioner"],
    ["Tech stack", "tech-stack", "Languages"], ["Posts", "blog-posts", "Hello world"],
  ];
  const { context, page } = await openOwner(browser);
  try {
    for (const [section, route, title] of cases) {
      await Go(page, section);
      const stored = async (): Promise<boolean> => JSON.stringify((await apiCall(base, "get", "/api/admin/" + route + "/", OWNER())).json).includes(title);
      await Row(page, title).getByRole("button", { name: "Delete", exact: true }).click();
      const group = page.getByRole("group", { name: "Confirm delete" });
      await expect(group, section).toBeVisible();
      await expect(group.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
      await expect(Row(page, title)).toHaveCount(1);
      expect(await stored(), section + " while asking").toBe(true);
      await group.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.getByRole("group", { name: "Confirm delete" })).toHaveCount(0);
      await expect(Row(page, title)).toHaveCount(1);
      expect(await stored(), section + " after cancel").toBe(true);
      await Row(page, title).getByRole("button", { name: "Delete", exact: true }).click();
      await page.getByRole("group", { name: "Confirm delete" }).getByRole("button", { name: "Confirm delete", exact: true }).click();
      await expect(Row(page, title)).toHaveCount(0);
      expect(await stored(), section + " after confirm").toBe(false);
    }
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §5.5  Leaving a dirty editor, every way out.
// ---------------------------------------------------------------------------

test("E2E-ACC-31: every way out of an editor with unsaved changes asks first and choosing to stay keeps the edit, at a desk and on a phone (§5.5)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProj(base, "Alpha");
  await seedCert(base, "Cloud Practitioner");
  const dirty = async (page: Page): Promise<void> => {
    await Go(page, "Projects");
    await Edit(Row(page, "Alpha")).click();
    // an empty title is never autosaved, so the editor stays dirty
    await Title(page).fill("");
    await expect(Unsaved(page)).toBeVisible();
  };
  const stays = async (page: Page, where: string): Promise<void> => {
    await expect(Prompt(page), where).toBeVisible();
    await Stay(page).click();
    await expect(Prompt(page), where).toHaveCount(0);
    await expect(EDIT_HEADING(page), where).toBeVisible();
    await expect(Title(page), where).toHaveValue("");
    await expect(Unsaved(page), where).toBeVisible();
  };
  const desk = await openOwner(browser);
  try {
    await dirty(desk.page);
    await Nav(desk.page).getByRole("button", { name: "Certifications", exact: true }).click();
    await stays(desk.page, "menu");
    await Button(desk.page, "Cancel").click();
    await stays(desk.page, "cancel");
    await SearchField(desk.page).fill("practitioner");
    await SearchOptions(desk.page).first().click();
    await stays(desk.page, "search");
    await Nav(desk.page).getByRole("button", { name: "Overview", exact: true }).click();
    await stays(desk.page, "overview");
    expect((await listOf(base, "projects"))[0].content.title).toBe("Alpha");
  } finally {
    await desk.context.close();
  }
  const phone = await openOwner(browser, { width: 375, height: 667 });
  try {
    await dirty(phone.page);
    await Bar(phone.page).getByRole("button", { name: "Overview", exact: true }).click();
    await stays(phone.page, "bottom bar");
    await Bar(phone.page).getByRole("button", { name: "Menu", exact: true }).click();
    await Sheet(phone.page).getByRole("button", { name: "Certifications", exact: true }).click();
    await stays(phone.page, "sheet");
    expect((await listOf(base, "projects"))[0].content.title).toBe("Alpha");
  } finally {
    await phone.context.close();
  }
});

// ---------------------------------------------------------------------------
// §5.6  Public output for unchanged content.
// ---------------------------------------------------------------------------

test("E2E-ACC-32: a tour through every editor without a change, followed by Publish, leaves the landing page, a post page, the feed item and the sitemap addresses as they were before the tour (§5.6)", async ({ browser }) => {
  test.setTimeout(240000);
  const base = baseUrlOf();
  await seedProfile(base, "Platform engineer");
  await seedExp(base);
  await seedProj(base, "Portfolio");
  await seedCert(base);
  await seedTech(base);
  await seedPost(base, "Hello world", "hello-world", "2026-03-01", false, "# Hello\n\nSome **bold** text.");
  await seedPost(base, "Draft one", "draft-one", "2026-03-02", true);
  await publishApi(base);
  await pollHas(base, "/", "Platform engineer");
  await pollHas(base, "/blog/hello-world/", "Some");
  await pollHas(base, "/rss.xml", "Hello world");
  const snapshot = async (): Promise<{ home: string; post: string; item: string; locs: string[] }> => {
    const rss = (await freshGet(base, "/rss.xml")).text;
    const sitemap = (await freshGet(base, "/sitemap.xml")).text;
    return {
      home: strip((await freshGet(base, "/")).text),
      post: strip((await freshGet(base, "/blog/hello-world/")).text),
      item: (rss.match(/<item>[\s\S]*?<\/item>/g) ?? []).filter((i) => i.includes("hello-world")).join("\n"),
      locs: (sitemap.match(/<loc>[^<]*<\/loc>/g) ?? []).filter((l) => !l.includes("marker-post")).sort(),
    };
  };
  // an earlier test may have left a kept copy of this address with other text; wait for this test's own
  // copy, then for two snapshots in a row that agree, and compare the tour against that
  await pollLacks(base, "/blog/hello-world/", "<li>one</li>");
  let first = await snapshot();
  await expect.poll(async () => {
    const next = await snapshot();
    const same = JSON.stringify(next) === JSON.stringify(first);
    first = next;
    return same;
  }, { timeout: 60000 }).toBe(true);
  const { context, page } = await openOwner(browser);
  try {
    await Go(page, "Profile");
    await expect(page.getByRole("region", { name: "Profile editor", exact: true })).toBeVisible();
    for (const [section, text] of [["Experience", "Engineer"], ["Projects", "Portfolio"], ["Certifications", "Cloud Practitioner"], ["Tech stack", "Languages"], ["Posts", "Hello world"], ["Posts", "Draft one"]]) {
      await Go(page, section);
      await Edit(Row(page, text)).click();
      await expect(EDIT_HEADING(page)).toBeVisible();
      await page.waitForTimeout(500);
      await Button(page, "Cancel").click();
      await expect(EDIT_HEADING(page)).toHaveCount(0);
    }
    await page.waitForTimeout(AFTER_DUE);
    await seedPost(base, "Marker post", "marker-post");
    await PublishBtn(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();
    await pollHas(base, "/blog/", "Marker post");
    await pollHas(base, "/sitemap.xml", "marker-post");
    const second = await snapshot();
    expect(second.home).toBe(first.home);
    expect(second.post).toBe(first.post);
    expect(second.item).toBe(first.item);
    expect(second.locs).toEqual(first.locs);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §5.9  No admin, editor or sign-in code on public pages.
// ---------------------------------------------------------------------------

test("E2E-ACC-33: the scripts and pages a visitor loads contain no editor, admin or sign-in code, and the editor code loads only when a post is opened in the panel (§5.9)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedProfile(base);
  await seedPost(base, "Hello world", "hello-world");
  await publishApi(base);
  await pollHas(base, "/blog/hello-world/", "Hello world");
  const forbidden = [/prosemirror/i, /milkdown/i, /next-auth/i, /authjs/i, /\/api\/admin\//, /sign in with google/i];
  for (const address of ["/", "/blog/", "/blog/hello-world/"]) {
    const page = await freshGet(base, address);
    expect(page.status).toBe(200);
    const scripts = [...new Set(page.text.match(/\/_next\/static\/[^"' \\]+\.js/g) ?? [])];
    expect(scripts.length, address).toBeGreaterThanOrEqual(3);
    for (const re of forbidden) expect(re.test(page.text), address + " " + re).toBe(false);
    for (const script of scripts) {
      const reply = await freshGet(base, script);
      for (const re of forbidden) expect(re.test(reply.text), script + " " + re).toBe(false);
    }
  }
  const imports = spawnSync(
    "git",
    ["grep", "-nE", "lib/admin|lib/auth|components/admin|milkdown", "--", "src/app/page.tsx", "src/app/layout.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts", "src/app/components/blog"],
    { cwd: ROOT, encoding: "utf8" },
  );
  expect(imports.stdout).toBe("");

  const found: string[] = [];
  const reads: Promise<void>[] = [];
  const { context, page } = await openOwner(browser);
  try {
    page.on("response", (response) => {
      if (!new URL(response.url()).pathname.endsWith(".js")) return;
      reads.push(response.text().then((text) => { if (/prosemirror/i.test(text)) found.push(response.url()); }, () => undefined));
    });
    await Go(page, "Posts");
    await expect(Row(page, "Hello world")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await Promise.all(reads);
    expect(found.length).toBe(0);
    await Edit(Row(page, "Hello world")).click();
    await expect(Surface(page)).toBeVisible({ timeout: 8000 });
    await Promise.all(reads);
    expect(found.length).toBeGreaterThanOrEqual(1);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// §5.10, §5.12, §5.13, §5.16  Static guards.
// ---------------------------------------------------------------------------

function gitOut(args: string[]): string {
  const run = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return run.stdout;
}

test("E2E-ACC-34: posts are stored as Markdown in the database and the repository holds no post or other site content (§5.10)", async () => {
  const base = baseUrlOf();
  await seedPost(base, "Markdown post", "markdown-post", "2026-03-01", false, "## A heading\n\n- one\n- two\n\n**bold** text");
  const posts = (readDbFile().blog_posts ?? []) as { slug: string; data: { body: string } }[];
  expect(posts.find((p) => p.slug === "markdown-post")?.data.body).toBe("## A heading\n\n- one\n- two\n\n**bold** text");
  const tracked = gitOut(["ls-files"]).split("\n").filter((f) => f !== "");
  expect(tracked.filter((f) => /(^|\/)(content|posts|_posts)\//.test(f))).toEqual([]);
  expect(tracked.filter((f) => /^src\/.*\.(md|mdx)$/.test(f))).toEqual([]);
  expect(fs.existsSync(path.join(ROOT, "content"))).toBe(false);
  expect(fs.existsSync(path.join(ROOT, "src/content"))).toBe(false);
});

test("E2E-ACC-35: no environment variable, service, workflow or build file is added and Milkdown is the only new library (§5.12)", () => {
  const pkgNow = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const pkgThen = JSON.parse(gitOut(["show", BASE_COMMIT + ":package.json"])) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const names = (p: typeof pkgNow): string[] => [...Object.keys(p.dependencies ?? {}), ...Object.keys(p.devDependencies ?? {})].sort();
  const added = names(pkgNow).filter((n) => !names(pkgThen).includes(n));
  expect(added).toEqual(["@milkdown/core", "@milkdown/plugin-history", "@milkdown/preset-commonmark", "@milkdown/prose", "@milkdown/utils"]);
  expect(names(pkgThen).filter((n) => !names(pkgNow).includes(n))).toEqual([]);

  const envOf = (rev: string): string[] =>
    [...new Set(gitOut(["grep", "-hoE", "process\\.env\\.[A-Za-z_]+", rev, "--", "src", "next.config.ts"]).split("\n").filter((l) => l !== ""))].sort();
  const before = envOf(BASE_COMMIT);
  const now = envOf("HEAD");
  expect(now.filter((n) => !before.includes(n))).toEqual([]);

  expect(gitOut(["diff", "--name-only", BASE_COMMIT, "HEAD", "--", "vercel.json", ".github", "next.config.ts", "src/app/api/auth"]).trim()).toBe("");
  const routes = gitOut(["diff", "--name-only", "--diff-filter=A", BASE_COMMIT, "HEAD", "--", "src/app/api"]).split("\n").filter((f) => f !== "");
  for (const route of routes) expect(route.startsWith("src/app/api/admin/"), route).toBe(true);
});

test("E2E-ACC-36: the panel files hold no raw colour value and no dark: variant and style only with the theme tokens (§5.13)", () => {
  const files = gitOut(["ls-files", "src/app/components/admin", "src/lib/admin", "src/app/bright-warm-greenhouse"]).split("\n").filter((f) => f !== "");
  expect(files.length).toBeGreaterThan(30);
  const bad = [/#[0-9a-fA-F]{3,8}\b/, /\b(rgb|hsl|oklch|lab|lch)a?\(/, /dark:/];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    for (const re of bad) expect(re.test(text), rel + " matches " + re).toBe(false);
  }
  const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
  expect(css).toContain('[data-theme="dark"]');
});

test("E2E-ACC-37: no secret, password or environment file is tracked in the repository (§5.16)", () => {
  const tracked = gitOut(["ls-files"]).split("\n").filter((f) => f !== "");
  expect(tracked.filter((f) => /(^|\/)\.env/.test(f))).toEqual([]);
  expect(fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8")).toContain(".env");
  const hits = gitOut(["grep", "-nE", "eyJ[A-Za-z0-9_-]{20,}\\.|postgres(ql)?://[^:[:space:]]+:[^@[:space:]]+@|(SERVICE_ROLE_KEY|AUTH_SECRET|AUTH_GOOGLE_SECRET)[\"']?[ ]*[:=][ ]*[\"'][A-Za-z0-9+/_=.-]{12,}[\"']", "--", ".", ":!e2e", ":!docs", ":!package-lock.json", ":!spec", ":!requirement", ":!.run-logs"]);
  expect(hits).toBe("");
});

// ---------------------------------------------------------------------------
// §5.11  Versions are never readable without the owner.
// ---------------------------------------------------------------------------

test("E2E-ACC-38: an entry's or the profile's saved versions are refused to a visitor and to another account and appear on no public page (§5.11)", async () => {
  const base = baseUrlOf();
  const expId = await seedExp(base, "Versioned Role", "Old Co");
  await put(base, "/api/admin/experience/?id=" + expId, { content: expContent("Versioned Role Two", "Old Co") });
  await seedProfile(base, "Versioned headline one");
  await seedProfile(base, "Versioned headline two");
  await seedPost(base, "Versioned post", "versioned-post");
  const leaks = ["Versioned Role", "Versioned headline", "Versioned post"];
  const owner = await apiCall(base, "get", "/api/admin/history/?section=experience&id=" + expId, OWNER());
  expect(owner.status).toBe(200);
  expect((owner.json as { versions: unknown[] }).versions).toHaveLength(2);
  const before = fs.readFileSync(DB_FILE, "utf8");
  const senders: { cookie: string | null; status: number; error: string }[] = [
    { cookie: null, status: 401, error: "not-signed-in" },
    { cookie: await cookieOf(OTHER()), status: 403, error: "not-allowed" },
  ];
  for (const sender of senders) {
    for (const [method, url, body] of [
      ["get", "/api/admin/history/?section=experience&id=" + expId, undefined],
      ["get", "/api/admin/history/?section=blog-posts&id=versioned-post", undefined],
      ["post", "/api/admin/history/", { section: "experience", id: expId, versionId: "1" }],
      ["get", "/api/admin/history/profile/", undefined],
      ["post", "/api/admin/history/profile/", { versionId: "1" }],
    ] as [Method, string, unknown][]) {
      const reply = await callWith(base, method, url, sender.cookie, body);
      expect(reply.status, method + " " + url).toBe(sender.status);
      expect(reply.json, method + " " + url).toEqual({ error: sender.error });
      for (const word of leaks) expect(reply.text.includes(word)).toBe(false);
    }
  }
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);
  const publicRead = await apiCall(base, "get", "/api/admin/blog-posts/published/", null);
  expect(publicRead.text).not.toContain("savedAt");
  expect(publicRead.text).not.toContain("versions");
  for (const url of ["/", "/blog/", "/rss.xml"]) {
    const text = (await freshGet(base, url)).text;
    expect(text, url).not.toContain("entryHistory");
    expect(text, url).not.toContain("entry_versions");
  }
});

// ---------------------------------------------------------------------------
// §5.14  Dates in UTC.
// ---------------------------------------------------------------------------

test("E2E-ACC-39: dates and times in the panel are the same UTC day wherever the browser is (§5.14)", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPost(base, "Edge post", "edge-post", "2026-03-01");
  await seedExp(base);
  backdate();
  markPublished("2026-01-15T23:30:00.000Z");
  for (const timezoneId of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Tokyo", "America/Los_Angeles"]) {
    const { context, page } = await openOwner(browser, { timezoneId });
    try {
      await expect(TopText(page, "Last published 2026-01-15 23:30 UTC")).toBeVisible();
      await Go(page, "Posts");
      await expect(Row(page, "Edge post")).toContainText("1 March 2026");
      await Edit(Row(page, "Edge post")).click();
      await expect(DateButton(page)).toHaveText("1 Mar 2026");
    } finally {
      await context.close();
    }
  }
});

// ---------------------------------------------------------------------------
// §5.15  375 px, every screen.
// ---------------------------------------------------------------------------

test("E2E-ACC-40: every panel screen, editor, history, calendar and month picker fits in 375 px with no sideways scroll even with long unbroken values (§5.15)", async ({ browser }) => {
  test.setTimeout(240000);
  const base = baseUrlOf();
  const long = "L" + "x".repeat(78);
  await add(base, "/api/admin/experience/", { position: 0, content: expContent(long, long, { duration: "Jun 2022 – Feb 2024", startMonth: "2022-06", endMonth: "2024-02", current: false }) });
  await seedProj(base, long, long);
  await seedCert(base, long);
  await seedTech(base, long);
  await seedPost(base, long, "long-post", "2026-03-01", false, "x".repeat(200));
  await seedProfile(base, long);
  const longImage = imageRow("77777777-7777-4777-8777-777777777777.png", long + ".png");
  writeDbFile({ images: [HEADSHOT, longImage] });
  putStored(HEADSHOT.id, pngSized(800, 600, 307200), "image/png");
  putStored(longImage.id, pngSized(10, 10, 2048), "image/png");
  const { context, page } = await openOwner(browser, { width: 375, height: 667, storage: true });
  try {
    await noSidewaysScroll(page, "Overview");
    for (const label of SECTIONS) {
      await Go(page, label);
      await expectScreen(page, label);
      await noSidewaysScroll(page, label);
    }
    for (const [section, text] of [["Experience", "L"], ["Projects", "L"], ["Certifications", "L"], ["Tech stack", "L"], ["Posts", "L"]]) {
      await Go(page, section);
      await Edit(Row(page, text).first()).click();
      await expect(EDIT_HEADING(page)).toBeVisible();
      await noSidewaysScroll(page, section + " editor");
      await expect(Button(page, "History")).toBeVisible();
      await Button(page, "History").click();
      await expect(Region(page)).toBeVisible();
      await noSidewaysScroll(page, section + " history");
      await Button(page, "History").click();
      if (section === "Experience") {
        await StartBtn(page).click();
        await expect(MonthDialog(page, "start")).toBeVisible();
        await noSidewaysScroll(page, "month picker");
        await page.keyboard.press("Escape");
      }
      if (section === "Posts") {
        await DateButton(page).click();
        await expect(Calendar(page)).toBeVisible();
        await noSidewaysScroll(page, "calendar");
        await page.keyboard.press("Escape");
      }
      await Button(page, "Cancel").click();
      await expect(EDIT_HEADING(page)).toHaveCount(0);
    }
    await Go(page, "Profile");
    await Button(page, "History").click();
    await noSidewaysScroll(page, "profile history");
  } finally {
    await context.close();
  }
});
