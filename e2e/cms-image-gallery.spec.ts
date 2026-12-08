import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Private helpers, copied from e2e/owner-uploads-images.spec.ts (never imported). The tests of this file share the
// stand-in database file and storage folder with the other specs, so each starts by resetting both.

const STAND_IN_PREFIX = "stand-in:";
const ROOT = process.cwd();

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

function readDb(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
}

// Write a temporary file in the same folder, then rename it onto the database file (carried rule 34).
let tempCounter = 0;
function writeDbAtomic(content: Record<string, unknown>): void {
  tempCounter += 1;
  const temp = DB_FILE + "." + process.pid + "." + tempCounter + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(content));
  fs.renameSync(temp, DB_FILE);
}

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({
  sub: "other-1",
  email: "mallory@example.test",
  name: "Mallory Intruder",
  emailVerified: true,
});
const UNVERIFIED = (): Claims => ({
  sub: "owner-2",
  email: setting("ADMIN_EMAIL"),
  name: "Unverified Owner",
  emailVerified: false,
});

async function mint(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}

const cookieOf = async (claims: Claims): Promise<string> => SESSION_COOKIE + "=" + (await mint(claims));

const LIST_API = "/api/admin/images/";
const UPLOAD_API = "/api/admin/images/upload/";

const publicOf = (id: string): string => "https://stand-in.invalid/storage/v1/object/public/images/" + id;

// ---- image fixtures ----

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0, 0);
  return Buffer.concat([length, body, crc]);
}

// A grayscale 8-bit PNG of the given size, zero-padded after IEND to exactly n bytes.
function pngSized(width: number, height: number, n: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 0;
  const row = Buffer.alloc(width + 1);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const bytes = Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  const out = Buffer.alloc(Math.max(n, bytes.length));
  bytes.copy(out);
  return out;
}

// The svg text followed by spaces up to exactly n bytes.
function svgOf(attributes: string, n: number): Buffer {
  const head = '<svg xmlns="http://www.w3.org/2000/svg"' + attributes + '><rect width="10" height="10"/></svg>';
  return Buffer.from(head + " ".repeat(Math.max(0, n - head.length)));
}

function put(id: string, bytes: Buffer, type: string): void {
  fs.mkdirSync(STORE_DIR, { recursive: true });
  fs.writeFileSync(STORE_DIR + "/" + id, bytes);
  fs.writeFileSync(STORE_DIR + "/" + id + ".type", type);
}

type StoredImageFixture = { id: string; name: string; contentType: string; size: number };

const HEADSHOT: StoredImageFixture = {
  id: "11111111-1111-4111-8111-111111111111.png",
  name: "headshot.png",
  contentType: "image/png",
  size: 307200,
};
const png10 = (id: string, name: string): StoredImageFixture => ({ id, name, contentType: "image/png", size: 2048 });
const SHOT = png10("22222222-2222-4222-8222-222222222222.png", "shot.png");
const COVER = png10("33333333-3333-4333-8333-333333333333.png", "cover.png");
const BADGE = png10("44444444-4444-4444-8444-444444444444.png", "badge.png");
const MULTI = png10("55555555-5555-4555-8555-555555555555.png", "multi.png");
const SPARE = png10("66666666-6666-4666-8666-666666666666.png", "spare.png");
const EXP = png10("77777777-7777-4777-8777-777777777777.png", "exp.png");

const SEVEN = [HEADSHOT, SHOT, COVER, BADGE, MULTI, SPARE, EXP];

const svgRecord = (id: string, name: string, size: number): StoredImageFixture => ({
  id,
  name,
  contentType: "image/svg+xml",
  size,
});
const LOGO = svgRecord("88888888-8888-4888-8888-888888888888.svg", "logo.svg", 2048);
const SIZED = svgRecord("99999999-9999-4999-8999-999999999999.svg", "sized.svg", 1024);
const VIEWBOX = svgRecord("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.svg", "viewbox.svg", 1024);

function bytesOf(record: StoredImageFixture): Buffer {
  if (record.id === HEADSHOT.id) return pngSized(800, 600, 307200);
  if (record.id === LOGO.id) return svgOf("", 2048);
  if (record.id === SIZED.id) return svgOf(' width="64" height="32"', 1024);
  if (record.id === VIEWBOX.id) return svgOf(' viewBox="0 0 24 24"', 1024);
  return pngSized(10, 10, 2048);
}

// Writes the image records under the stand-in key `images`, in the order given, and their bytes in the storage folder.
function seedImages(records: StoredImageFixture[]): void {
  const base = readDb();
  writeDbAtomic({ ...base, images: records });
  for (const record of records) {
    put(record.id, bytesOf(record), record.contentType);
  }
}

function seedContent(): void {
  seedImages(SEVEN);
  writeDbAtomic({
    ...readDb(),
    profile: {
      name: "Keith Lim",
      headline: "Software Engineer",
      about: [],
      photo: publicOf(HEADSHOT.id),
      email: "",
      resumeLink: "",
      socialLinks: [],
    },
    projects: [
      {
        id: "proj-1",
        position: 0,
        data: {
          title: "Portfolio site",
          shortDesc: "",
          description: ["![shot](" + publicOf(SHOT.id) + ")"],
          tech: [],
          github: "",
          demo: "",
        },
      },
    ],
    certifications: [
      { id: "cert-1", position: 0, data: { name: "AWS Cloud Practitioner", icon: publicOf(BADGE.id), url: "" } },
    ],
    tech_categories: [
      {
        id: "tech-1",
        position: 0,
        data: { category: "Languages", tools: [{ name: "TypeScript", icon: publicOf(MULTI.id) }] },
      },
    ],
    experience: [
      {
        id: "exp-1",
        position: 0,
        data: {
          year: "2024",
          title: "Engineer",
          company: "Acme",
          duration: "1 yr",
          description: "Logo " + publicOf(EXP.id),
          details: [],
        },
      },
    ],
    blog_posts: [
      {
        slug: "hello",
        status: "draft",
        data: {
          title: "Hello",
          excerpt: "x",
          date: "2026-01-01",
          slug: "hello",
          tags: [],
          draft: true,
          featured: false,
          coverImage: publicOf(COVER.id),
          coverAlt: "",
          body: "Hi",
        },
      },
      {
        slug: "world",
        status: "published",
        data: {
          title: "World",
          excerpt: "x",
          date: "2026-01-02",
          slug: "world",
          tags: [],
          draft: false,
          featured: false,
          coverImage: "",
          coverAlt: "",
          body: "![m](" + publicOf(MULTI.id) + ")",
        },
      },
    ],
  });
}

type Reply = { status: number; text: string; json: unknown; cacheControl: string };

async function send(
  request: APIRequestContext,
  method: "GET" | "POST",
  url: string,
  options: { cookie?: string; body?: string } = {},
): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const response = await request.fetch(url, { method, headers, data: options.body, maxRedirects: 0 });
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status(), text, json, cacheControl: response.headers()["cache-control"] ?? "" };
}

// ---- E2E-01: the pure rules, run in a child process of tsx ----

const ID1 = "aaaaaaaa-0000-4000-8000-000000000001.png";
const ID2 = "aaaaaaaa-0000-4000-8000-000000000002.png";
const ID3 = "aaaaaaaa-0000-4000-8000-000000000003.png";
const ID9 = "aaaaaaaa-0000-4000-8000-000000000009.png";

type Rules = {
  dims: string[];
  svg: unknown[];
  text: string[];
  usage: unknown;
  guard: boolean[];
  messages: string[];
};

function runRules(): Rules {
  const script = `
    import { formatDimensions, svgDimensions, IMAGE_MESSAGES } from ${JSON.stringify(path.resolve("src/lib/admin/images.ts"))};
    import { usageText, usageFromSources, isImageUsage, IMAGE_USAGE_MESSAGES } from ${JSON.stringify(path.resolve("src/lib/admin/imageUsage.ts"))};
    const ID1 = ${JSON.stringify(ID1)}, ID2 = ${JSON.stringify(ID2)}, ID3 = ${JSON.stringify(ID3)}, ID9 = ${JSON.stringify(ID9)};
    const result = {
      dims: [[800, 600], [1, 1], [64.5, 32.4], [0, 10], [10, 0], [NaN, 5], [-3, 4]].map(([w, h]) => formatDimensions(w, h)),
      svg: [
        '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
        '<svg width="64" height="32"/>',
        '<svg width="64px" height="32.5px">',
        '<svg viewBox="0 0 24 24">',
        '<svg width="100%" height="100%">',
        '<svg width="2em" height="1em">',
        '<svg width="64">',
        '<svg stroke-width="3" height="32">',
        '<?xml version="1.0"?>\\n<!-- c -->\\n<svg\\n width=\\'10\\'\\n height = "20">',
        '<svg width="0" height="10">',
        '',
        'not svg',
        '<svg data-x="a>b" width="5" height="6">',
      ].map((m) => svgDimensions(m)),
      text: [
        [],
        [{ section: "profile", title: "", draft: false }],
        [{ section: "projects", title: "Portfolio site", draft: false }],
        [{ section: "blog-posts", title: "Hello", draft: true }],
        [{ section: "certifications", title: "AWS Cloud Practitioner", draft: false }],
        [{ section: "tech-stack", title: "Languages", draft: false }, { section: "blog-posts", title: "World", draft: false }],
        [{ section: "experience", title: "Engineer", draft: false }],
      ].map((u) => usageText(u)),
      usage: usageFromSources([ID1, ID2, ID3], [
        { section: "profile", title: "", draft: false, text: "x " + ID1 + " y" },
        { section: "projects", title: "P", draft: false, text: JSON.stringify({ d: ID2 }) },
        { section: "blog-posts", title: "H", draft: true, text: ID1 + " and " + ID2 + " and " + ID9 },
      ]),
      guard: [
        {},
        { a: [{ section: "profile", title: "", draft: false }] },
        { a: [{ section: "nope", title: "", draft: false }] },
        { a: "x" },
        null,
        [],
      ].map((v) => isImageUsage(v)),
      messages: [
        IMAGE_USAGE_MESSAGES.notUsed,
        IMAGE_USAGE_MESSAGES.unavailable,
        IMAGE_USAGE_MESSAGES.loadFailed,
        IMAGE_USAGE_MESSAGES.checking,
        IMAGE_MESSAGES.oneAtATime,
        IMAGE_MESSAGES.noFile,
      ],
    };
    process.stdout.write("RESULT" + JSON.stringify(result));
  `;
  const run = spawnSync(path.resolve("node_modules/.bin/tsx"), ["-e", script], { encoding: "utf8", cwd: ROOT });
  expect(run.status, run.stderr).toBe(0);
  return JSON.parse(run.stdout.slice(run.stdout.indexOf("RESULT") + "RESULT".length)) as Rules;
}

test("E2E-01: the size, usage and message rules give the story's texts and results", async () => {
  dbReset();
  storeReset();
  const r = runRules();

  expect(r.dims).toEqual(["800 × 600", "1 × 1", "65 × 32", "—", "—", "—", "—"]);
  expect(r.svg).toEqual([
    null,
    { width: 64, height: 32 },
    { width: 64, height: 32.5 },
    null,
    null,
    null,
    null,
    null,
    { width: 10, height: 20 },
    null,
    null,
    null,
    { width: 5, height: 6 },
  ]);
  expect(r.text).toEqual([
    "Not used",
    "Used in: Profile photo",
    'Used in: Project "Portfolio site"',
    'Used in: Post "Hello" (draft)',
    'Used in: Certification "AWS Cloud Practitioner"',
    'Used in: Tech stack "Languages"; Post "World"',
    'Used in: Experience "Engineer"',
  ]);
  expect(r.usage).toEqual({
    [ID1]: [
      { section: "profile", title: "", draft: false },
      { section: "blog-posts", title: "H", draft: true },
    ],
    [ID2]: [
      { section: "projects", title: "P", draft: false },
      { section: "blog-posts", title: "H", draft: true },
    ],
    [ID3]: [],
  });
  expect(r.guard).toEqual([true, true, false, false, false, false]);
  expect(r.messages).toEqual([
    "Not used",
    "Usage unavailable",
    "Where images are used could not be loaded.",
    "Checking use…",
    "Drop one image at a time",
    "Choose an image first.",
  ]);
});

// ---- E2E-02: the owner-only usage read, read-only, and the plain list unchanged ----

test("E2E-02: the usage read lists where each image is used, writes nothing, leaves the plain list alone and fails with the fixed 503", async ({
  request,
}) => {
  dbReset();
  storeReset();
  seedContent();
  const owner = await cookieOf(OWNER());

  const first = await send(request, "GET", LIST_API + "?usage=1", { cookie: owner });
  const before = fs.readFileSync(DB_FILE, "utf8");
  const second = await send(request, "GET", LIST_API + "?usage=1", { cookie: owner });
  const after = fs.readFileSync(DB_FILE, "utf8");

  expect(first.status).toBe(200);
  expect(first.cacheControl).toContain("no-store");
  expect(first.json).toEqual({
    usage: {
      [HEADSHOT.id]: [{ section: "profile", title: "", draft: false }],
      [SHOT.id]: [{ section: "projects", title: "Portfolio site", draft: false }],
      [COVER.id]: [{ section: "blog-posts", title: "Hello", draft: true }],
      [BADGE.id]: [{ section: "certifications", title: "AWS Cloud Practitioner", draft: false }],
      [MULTI.id]: [
        { section: "tech-stack", title: "Languages", draft: false },
        { section: "blog-posts", title: "World", draft: false },
      ],
      [SPARE.id]: [],
      [EXP.id]: [{ section: "experience", title: "Engineer", draft: false }],
    },
  });
  expect(second.status).toBe(200);
  expect(second.json).toEqual(first.json);
  expect(after).toBe(before);

  const expectedList = {
    images: SEVEN.map((entry) => ({
      id: entry.id,
      name: entry.name,
      url: publicOf(entry.id),
      contentType: entry.contentType,
      size: entry.size,
    })),
  };
  for (const query of ["", "?usage=0", "?usage=true"]) {
    const plain = await send(request, "GET", LIST_API + query, { cookie: owner });
    expect(plain.status, query).toBe(200);
    expect(plain.json, query).toEqual(expectedList);
  }

  writeDbAtomic({ ...readDb(), unreachable: true });
  const broken = await send(request, "GET", LIST_API + "?usage=1", { cookie: owner });
  expect(broken.status).toBe(503);
  expect(broken.json).toEqual({ error: "unavailable" });
  expect(broken.text).not.toContain("password-marker-standin");
  expect(broken.text).not.toContain("stand-in:");
});

// ---- E2E-03: every sender but the owner is refused before anything is read ----

test("E2E-03: the usage read and the other image routes refuse a visitor, a wrong account and an unverified owner without a leak or a write", async ({
  request,
}) => {
  dbReset();
  storeReset();
  seedContent();
  const stateBefore = fs.readFileSync(DB_FILE, "utf8");

  const senders: { label: string; cookie: string | undefined; status: number; error: string }[] = [
    { label: "no cookie", cookie: undefined, status: 401, error: "not-signed-in" },
    { label: "not a token", cookie: SESSION_COOKIE + "=not-a-token", status: 401, error: "not-signed-in" },
    { label: "other account", cookie: await cookieOf(OTHER()), status: 403, error: "not-allowed" },
    { label: "unverified owner", cookie: await cookieOf(UNVERIFIED()), status: 403, error: "not-allowed" },
  ];
  const leaks = ["headshot.png", "Portfolio site", "Hello", "World", "AWS Cloud Practitioner", "Languages", "Engineer"];

  for (const sender of senders) {
    const calls: { label: string; reply: Reply }[] = [
      { label: "usage", reply: await send(request, "GET", LIST_API + "?usage=1", { cookie: sender.cookie }) },
      { label: "list", reply: await send(request, "GET", LIST_API, { cookie: sender.cookie }) },
      {
        label: "upload address",
        reply: await send(request, "POST", UPLOAD_API, {
          cookie: sender.cookie,
          body: JSON.stringify({ name: "small.png", type: "image/png", size: 2048 }),
        }),
      },
      {
        label: "register",
        reply: await send(request, "POST", LIST_API, {
          cookie: sender.cookie,
          body: JSON.stringify({
            id: "88888888-8888-4888-8888-888888888888.png",
            name: "x.png",
            type: "image/png",
            size: 70,
          }),
        }),
      },
    ];
    for (const call of calls) {
      const where = sender.label + " / " + call.label;
      expect(call.reply.status, where).toBe(sender.status);
      expect(call.reply.json, where).toEqual({ error: sender.error });
      expect(call.reply.cacheControl, where).toContain("no-store");
      for (const leak of leaks) expect(call.reply.text.includes(leak), where + " / " + leak).toBe(false);
    }
  }

  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(stateBefore);
});


// ---- browser helpers (Step 2): the gallery screen ----

const PANEL = "/bright-warm-greenhouse/";

// Answers every GET of a stored file with its stored type and a CORS header, and takes an upload with a PUT.
async function routeStorage(context: BrowserContext): Promise<void> {
  const uploadPrefix = "/storage/v1/object/upload/sign/images/";
  const publicPrefix = "/storage/v1/object/public/images/";
  await context.route("https://stand-in.invalid/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const cors = { "access-control-allow-origin": "*" };
    if (method === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: { ...cors, "access-control-allow-methods": "*", "access-control-allow-headers": "*" },
      });
      return;
    }
    if (method === "PUT" && url.pathname.startsWith(uploadPrefix)) {
      const id = decodeURIComponent(url.pathname.slice(uploadPrefix.length));
      fs.mkdirSync(STORE_DIR, { recursive: true });
      fs.writeFileSync(STORE_DIR + "/" + id, request.postDataBuffer() ?? Buffer.alloc(0));
      fs.writeFileSync(STORE_DIR + "/" + id + ".type", request.headers()["content-type"] ?? "");
      await route.fulfill({
        status: 200,
        headers: { ...cors, "content-type": "application/json" },
        body: JSON.stringify({ Key: "images/" + id }),
      });
      return;
    }
    if ((method === "GET" || method === "HEAD") && url.pathname.startsWith(publicPrefix)) {
      const id = decodeURIComponent(url.pathname.slice(publicPrefix.length));
      if (!fs.existsSync(STORE_DIR + "/" + id)) {
        await route.fulfill({ status: 404, headers: cors, body: "" });
        return;
      }
      const type = fs.existsSync(STORE_DIR + "/" + id + ".type")
        ? fs.readFileSync(STORE_DIR + "/" + id + ".type", "utf8")
        : "application/octet-stream";
      await route.fulfill({
        status: 200,
        headers: { ...cors, "content-type": type },
        body: fs.readFileSync(STORE_DIR + "/" + id),
      });
      return;
    }
    await route.fulfill({ status: 404, headers: cors, body: "" });
  });
}

async function ownerPage(
  browser: Browser,
  baseURL: string,
  options: Parameters<Browser["newContext"]>[0] = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext(options);
  await context.addCookies([{ name: SESSION_COOKIE, value: await mint(OWNER()), url: baseURL }]);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await routeStorage(context);
  const page = await context.newPage();
  return { context, page };
}

const menu = (page: Page) => page.getByRole("navigation", { name: "Admin sections" });

async function ensureMenu(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 1280) >= 768) return;
  if ((await page.getByRole("dialog", { name: "All sections" }).count()) > 0) return;
  await page.getByRole("button", { name: "Menu", exact: true }).click({ timeout: 5000 });
}

const library = (page: Page) => page.locator('section[aria-label="Image library"]');
const itemsOf = (page: Page) => page.getByRole("list", { name: "Uploaded images" }).getByRole("listitem");
const cardOf = (page: Page, name: string) =>
  itemsOf(page).filter({ has: page.getByText(name, { exact: true }) });
const libraryAlert = (page: Page, text: string) => library(page).getByRole("alert").filter({ hasText: text });
const libraryStatus = (page: Page, text: string) => library(page).getByRole("status").filter({ hasText: text });
const dropArea = (page: Page) => page.getByRole("group", { name: "Drop area" });
const browseButton = (page: Page) => dropArea(page).getByRole("button", { name: "Browse", exact: true });
const fileField = (page: Page) => page.getByLabel("Image file", { exact: true });
const confirmGroup = (page: Page) => page.getByRole("group", { name: "Confirm delete" });
const imagesHeading = (page: Page) => page.getByRole("heading", { name: "Images", exact: true });

async function openScreen(page: Page, label: string, shown: Locator): Promise<void> {
  const button = menu(page).getByRole("button", { name: label, exact: true });
  await expect(async () => {
    await ensureMenu(page);
    await button.click({ timeout: 5000 });
    await expect(shown).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

async function openImages(page: Page): Promise<void> {
  await page.goto(PANEL);
  await openScreen(page, "Images", imagesHeading(page));
}

type DropFile = { name: string; type: string; size?: number; base64?: string };

// A DataTransfer built in the page: bytes from base64, or n zero bytes.
async function dataTransferOf(page: Page, files: DropFile[]) {
  return page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const file of list) {
      const bytes =
        file.base64 !== undefined
          ? Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))
          : new Uint8Array(file.size ?? 0);
      dt.items.add(new File([bytes], file.name, { type: file.type }));
    }
    return dt;
  }, files);
}

async function dropOn(page: Page, files: DropFile[]): Promise<void> {
  const dataTransfer = await dataTransferOf(page, files);
  await dropArea(page).dispatchEvent("drop", { dataTransfer });
}

// The 640 x 480 JPEG of E2E-09 and E2E-10: drawn once in a page, then zero-padded in Node to exactly 1572864 bytes.
let PHOTO_JPEG: Buffer | undefined;
async function photoJpeg(browser: Browser): Promise<Buffer> {
  if (PHOTO_JPEG !== undefined) return PHOTO_JPEG;
  const page = await browser.newPage();
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d");
    if (context === null) return "";
    context.fillStyle = "#888888";
    context.fillRect(0, 0, 640, 480);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (blob === null) return "";
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(text);
  });
  await page.close();
  const raw = Buffer.from(base64, "base64");
  expect(raw.length).toBeGreaterThan(100);
  const padded = Buffer.alloc(1572864);
  raw.copy(padded);
  PHOTO_JPEG = padded;
  return padded;
}

const ID_PATTERN = /^[0-9a-f-]{36}\.jpg$/;

function storedIds(): string[] {
  if (!fs.existsSync(STORE_DIR)) return [];
  return fs.readdirSync(STORE_DIR).filter((name) => name !== "unreachable" && !name.endsWith(".type"));
}

function recordPosts(page: Page): string[] {
  const posts: string[] = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === "POST" && (pathname === LIST_API || pathname === UPLOAD_API)) posts.push(pathname);
  });
  return posts;
}

function fresh(records: StoredImageFixture[]): void {
  dbReset();
  storeReset();
  seedImages(records);
}

// ---- E2E-04 / E2E-05: one card, wide and phone ----

async function checkOneCard(page: Page, width: number): Promise<void> {
  await expect(itemsOf(page)).toHaveCount(1);
  const card = itemsOf(page).first();
  const img = card.locator("img");
  await expect(img).toHaveCount(1);
  await expect(img).toHaveAttribute("alt", "headshot.png");
  await expect(img).toHaveAttribute("src", publicOf(HEADSHOT.id));
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(800);
  await expect(card.getByText("headshot.png", { exact: true })).toBeVisible();
  await expect(card.getByText("300 KB", { exact: true })).toBeVisible();
  await expect(card.getByText("800 × 600", { exact: true })).toBeVisible();
  const sizes = await page.evaluate(() => {
    const main = document.querySelector("main");
    return {
      root: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      mainScroll: main?.scrollWidth ?? 0,
      mainClient: main?.clientWidth ?? 0,
    };
  });
  expect(sizes.root).toBeLessThanOrEqual(width);
  if (width < 768) {
    expect(sizes.body).toBeLessThanOrEqual(width);
    const right = await card.evaluate((el) => el.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(width);
  } else {
    expect(sizes.mainScroll).toBeLessThanOrEqual(sizes.mainClient);
  }
}

test("E2E-04: a 1280 px window shows one card with the preview, name, size and pixel dimensions and no sideways scroll", async ({
  browser,
  baseURL,
}) => {
  fresh([HEADSHOT]);
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  await openImages(page);
  await checkOneCard(page, 1280);
  await context.close();
});

test("E2E-05: a 375 px window shows the same card inside the screen with no sideways scroll", async ({
  browser,
  baseURL,
}) => {
  fresh([HEADSHOT]);
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 375, height: 800 } });
  await openImages(page);
  await checkOneCard(page, 375);
  await context.close();
});

// ---- E2E-06: where each image is used ----

test("E2E-06: each card says where its image is used, in the fixed order and wording", async ({ browser, baseURL }) => {
  dbReset();
  storeReset();
  seedContent();
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  await openImages(page);
  await expect(itemsOf(page)).toHaveCount(7);
  const expected: [string, string][] = [
    ["headshot.png", "Used in: Profile photo"],
    ["shot.png", 'Used in: Project "Portfolio site"'],
    ["cover.png", 'Used in: Post "Hello" (draft)'],
    ["badge.png", 'Used in: Certification "AWS Cloud Practitioner"'],
    ["multi.png", 'Used in: Tech stack "Languages"; Post "World"'],
    ["spare.png", "Not used"],
    ["exp.png", 'Used in: Experience "Engineer"'],
  ];
  for (const [name, text] of expected) {
    await expect(cardOf(page, name).getByText(text, { exact: true }), name).toBeVisible();
  }
  await expect(library(page).getByRole("alert")).toHaveCount(0);
  await context.close();
});

// ---- E2E-07: the usage read fails alone ----

test("E2E-07: a failed usage read keeps the list, marks each card unavailable and clears on the next visit", async ({
  browser,
  baseURL,
}) => {
  dbReset();
  storeReset();
  seedImages([HEADSHOT, LOGO]);
  writeDbAtomic({
    ...readDb(),
    profile: {
      name: "Keith Lim",
      headline: "Software Engineer",
      about: [],
      photo: publicOf(HEADSHOT.id),
      email: "",
      resumeLink: "",
      socialLinks: [],
    },
  });
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  const usageRead = (url: URL): boolean => url.pathname === LIST_API && url.searchParams.get("usage") === "1";
  await page.route(usageRead, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
  });
  await openImages(page);
  await expect(itemsOf(page)).toHaveCount(2);
  await expect(cardOf(page, "headshot.png").getByText("300 KB", { exact: true })).toBeVisible();
  await expect(cardOf(page, "logo.svg").getByText("2 KB", { exact: true })).toBeVisible();
  for (const name of ["headshot.png", "logo.svg"]) {
    await expect(cardOf(page, name).getByText("Usage unavailable", { exact: true })).toBeVisible();
  }
  await expect(library(page).getByText("Where images are used could not be loaded.", { exact: true })).toHaveCount(1);
  await expect(library(page).getByText("Where images are used could not be loaded.", { exact: true })).toBeVisible();
  await expect(library(page).getByRole("alert")).toHaveCount(0);

  await page.unroute(usageRead);
  await page.reload();
  await openScreen(page, "Images", imagesHeading(page));
  await expect(itemsOf(page)).toHaveCount(2);
  await expect(cardOf(page, "headshot.png").getByText("Used in: Profile photo", { exact: true })).toBeVisible();
  await expect(cardOf(page, "logo.svg").getByText("Not used", { exact: true })).toBeVisible();
  await expect(library(page).getByText("Usage unavailable", { exact: true })).toHaveCount(0);
  await expect(library(page).getByText("Where images are used could not be loaded.", { exact: true })).toHaveCount(0);
  await context.close();
});

// ---- E2E-08: SVG sizes come from the markup ----

test("E2E-08: an SVG shows its declared size, or a dash when none is declared, and nothing is embedded", async ({
  browser,
  baseURL,
}) => {
  fresh([LOGO, SIZED, VIEWBOX]);
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  await openImages(page);
  await expect(itemsOf(page)).toHaveCount(3);
  const logo = cardOf(page, "logo.svg");
  await expect(logo.getByText("2 KB", { exact: true })).toBeVisible();
  await expect(logo.getByText("—", { exact: true })).toHaveCount(1);
  const sized = cardOf(page, "sized.svg");
  await expect(sized.getByText("1 KB", { exact: true })).toBeVisible();
  await expect(sized.getByText("64 × 32", { exact: true })).toBeVisible();
  const viewbox = cardOf(page, "viewbox.svg");
  await expect(viewbox.getByText("1 KB", { exact: true })).toBeVisible();
  await expect(viewbox.getByText("—", { exact: true })).toHaveCount(1);
  await expect(page.locator("object, embed, iframe")).toHaveCount(0);
  await context.close();
});

// ---- E2E-09 / E2E-10: a drop and the keyboard path upload at once ----

async function checkPhotoCard(page: Page): Promise<void> {
  const card = cardOf(page, "photo.jpg");
  await expect(card).toHaveCount(1);
  await expect(card.getByText("1.5 MB", { exact: true })).toBeVisible();
  await expect(card.getByText("640 × 480", { exact: true })).toBeVisible();
}

function checkStoredPhoto(): void {
  const images = readDb().images as { id: string; name: string; contentType: string; size: number }[];
  expect(images).toHaveLength(2);
  expect(images[0].id).toMatch(ID_PATTERN);
  expect(images[0]).toEqual({ id: images[0].id, name: "photo.jpg", contentType: "image/jpeg", size: 1572864 });
  expect(fs.statSync(STORE_DIR + "/" + images[0].id).size).toBe(1572864);
}

test("E2E-09: dropping a JPEG uploads it at once, shows it first with its size and pixels, and keeps it after a reload", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90000);
  const jpeg = await photoJpeg(browser);
  fresh([HEADSHOT]);
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  await openImages(page);
  await expect(itemsOf(page)).toHaveCount(1);
  await dropOn(page, [{ name: "photo.jpg", type: "image/jpeg", base64: jpeg.toString("base64") }]);
  await checkPhotoCard(page);
  await expect(itemsOf(page)).toHaveCount(2);
  await expect(itemsOf(page).first()).toContainText("photo.jpg");
  checkStoredPhoto();
  await page.reload();
  await openScreen(page, "Images", imagesHeading(page));
  await expect(itemsOf(page)).toHaveCount(2);
  await checkPhotoCard(page);
  await context.close();
});

test("E2E-10: Browse takes the keyboard, opens the file chooser and uploads the chosen JPEG at once", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90000);
  const jpeg = await photoJpeg(browser);
  fresh([HEADSHOT]);
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  await openImages(page);
  await expect(itemsOf(page)).toHaveCount(1);
  const browse = browseButton(page);
  const chooserPending = page.waitForEvent("filechooser");
  await browse.focus();
  await expect(browse).toBeFocused();
  await page.keyboard.press("Enter");
  const chooser = await chooserPending;
  await chooser.setFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: jpeg });
  await checkPhotoCard(page);
  await expect(itemsOf(page)).toHaveCount(2);
  checkStoredPhoto();
  await page.reload();
  await openScreen(page, "Images", imagesHeading(page));
  await expect(itemsOf(page)).toHaveCount(2);
  await checkPhotoCard(page);
  await expect(library(page).getByRole("button", { name: "Upload", exact: true })).toHaveCount(0);
  await context.close();
});

// ---- E2E-11: a refused file sends nothing ----

test("E2E-11: an oversize, wrong-type, empty or double drop and an oversize Browse choice send nothing and say why", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120000);
  const cases: { label: string; files?: DropFile[]; chosen?: { name: string; mimeType: string; buffer: Buffer }; message: string }[] = [
    {
      label: "over 5 MB",
      files: [{ name: "big.png", type: "image/png", size: 5242881 }],
      message: "That image is over 5 MB",
    },
    {
      label: "pdf",
      files: [{ name: "doc.pdf", type: "application/pdf", size: 8 }],
      message: "Only PNG, JPEG, WebP or SVG images can be uploaded",
    },
    {
      label: "empty",
      files: [{ name: "empty.png", type: "image/png", size: 0 }],
      message: "That file is empty",
    },
    {
      label: "two files",
      files: [
        { name: "one.png", type: "image/png", size: 100 },
        { name: "two.png", type: "image/png", size: 100 },
      ],
      message: "Drop one image at a time",
    },
    {
      label: "browse over 5 MB",
      chosen: { name: "six.png", mimeType: "image/png", buffer: Buffer.alloc(6291456) },
      message: "That image is over 5 MB",
    },
  ];
  for (const entry of cases) {
    fresh([HEADSHOT]);
    const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
    const posts = recordPosts(page);
    await openImages(page);
    await expect(itemsOf(page)).toHaveCount(1);
    if (entry.files !== undefined) {
      await dropOn(page, entry.files);
    } else if (entry.chosen !== undefined) {
      const chooserPending = page.waitForEvent("filechooser");
      await browseButton(page).click();
      const chooser = await chooserPending;
      await chooser.setFiles(entry.chosen);
    }
    await expect(libraryAlert(page, entry.message), entry.label).toHaveText(entry.message);
    expect(posts, entry.label).toEqual([]);
    await expect(itemsOf(page), entry.label).toHaveCount(1);
    await expect(itemsOf(page).first()).toContainText("headshot.png");
    expect(readDb().images, entry.label).toEqual([HEADSHOT]);
    expect(storedIds(), entry.label).toEqual([HEADSHOT.id]);
    await context.close();
  }
});

// ---- E2E-12: an empty drop, a drop elsewhere and a failing upload ----

test("E2E-12: an empty drop is refused, a drop elsewhere is cancelled and a failing upload leaves the list as it was", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120000);

  // (a) a drop with no file
  fresh([HEADSHOT]);
  const a = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  const postsA = recordPosts(a.page);
  await openImages(a.page);
  await expect(itemsOf(a.page)).toHaveCount(1);
  const empty = await a.page.evaluateHandle(() => new DataTransfer());
  await dropArea(a.page).dispatchEvent("drop", { dataTransfer: empty });
  await expect(libraryAlert(a.page, "Choose an image first.")).toHaveText("Choose an image first.");
  expect(postsA).toEqual([]);
  await a.context.close();

  // (b) a file dropped outside the drop area
  fresh([HEADSHOT]);
  const b = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  const postsB = recordPosts(b.page);
  await openImages(b.page);
  await expect(itemsOf(b.page)).toHaveCount(1);
  await expect(dropArea(b.page)).toBeVisible();
  const prevented = await b.page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["x"], "a.png", { type: "image/png" }));
    const event = new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await expect(itemsOf(b.page)).toHaveCount(1);
  expect(postsB).toEqual([]);
  expect(new URL(b.page.url()).pathname.endsWith("/bright-warm-greenhouse/")).toBe(true);
  await b.context.close();

  // (c) storage unreachable when the file is sent
  fresh([HEADSHOT]);
  const c = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  try {
    await openImages(c.page);
    await expect(cardOf(c.page, "headshot.png")).toBeVisible();
    fs.writeFileSync(STORE_DIR + "/unreachable", "");
    await dropOn(c.page, [{ name: "small.png", type: "image/png", base64: pngSized(10, 10, 100).toString("base64") }]);
    await expect(libraryAlert(c.page, "The image could not be uploaded.")).toHaveText("The image could not be uploaded.");
    await expect(itemsOf(c.page)).toHaveCount(1);
    await expect(itemsOf(c.page).first()).toContainText("headshot.png");
    expect(readDb().images).toEqual([HEADSHOT]);
  } finally {
    fs.rmSync(STORE_DIR + "/unreachable", { force: true });
    await c.context.close();
  }
});

// ---- E2E-13: two drops in one moment send one request ----

test("E2E-13: while an upload runs, Browse and the field are disabled and a second drop sends no second request", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90000);
  fresh([HEADSHOT]);
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = 0;
  await page.route(
    (url) => url.pathname === UPLOAD_API,
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      held += 1;
      await gate;
      await route.continue();
    },
  );
  await openImages(page);
  await expect(itemsOf(page)).toHaveCount(1);
  const small: DropFile = { name: "small.png", type: "image/png", base64: pngSized(10, 10, 2048).toString("base64") };
  await dropOn(page, [small]);
  await expect(libraryStatus(page, "Uploading…")).toBeVisible();
  await expect(browseButton(page)).toBeDisabled();
  await expect(fileField(page)).toBeDisabled();
  await expect.poll(() => held).toBe(1);
  await dropOn(page, [small]);
  await page.waitForTimeout(500);
  expect(held).toBe(1);
  release();
  await expect(itemsOf(page)).toHaveCount(2);
  expect(held).toBe(1);
  expect(readDb().images as unknown[]).toHaveLength(2);
  await context.close();
});

// ---- E2E-16: tokens, long names and the phone, in both themes ----

test("E2E-16: a long name fits a phone and the cards and drop area follow the theme tokens in light and dark", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120000);
  const longName = "N".repeat(116) + ".png";
  const surfaceByTheme: Record<string, string> = {};
  for (const theme of ["light", "dark"]) {
    fresh([{ ...HEADSHOT, name: longName }, SPARE]);
    const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 375, height: 800 } });
    await page.addInitScript((t) => {
      try {
        localStorage.setItem("theme", t);
      } catch {
        // storage unavailable: the page falls back to its default theme
      }
    }, theme);
    await openImages(page);
    await expect(itemsOf(page)).toHaveCount(2);

    const item = itemsOf(page).first();
    await expect(item.getByText(longName, { exact: true })).toBeVisible();
    await expect(item.getByText("300 KB", { exact: true })).toBeVisible();
    await expect(item.getByText("800 × 600", { exact: true })).toBeVisible();
    await expect(item.getByText("Not used", { exact: true })).toBeVisible();

    const root = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(root, theme + " root width").toBeLessThanOrEqual(375);
    const boxes = await page.locator("button, input, img").evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          label: node.tagName + " " + (node.textContent ?? "").slice(0, 20),
          x: rect.x,
          right: rect.x + rect.width,
          width: rect.width,
          height: rect.height,
        };
      }),
    );
    for (const box of boxes) {
      if (box.width === 0 && box.height === 0) continue;
      expect(box.x, theme + " " + box.label).toBeGreaterThanOrEqual(0);
      expect(box.right, theme + " " + box.label).toBeLessThanOrEqual(375);
    }

    const probe = (property: "backgroundColor" | "color", token: string) =>
      page.evaluate(
        ([prop, value]) => {
          const div = document.createElement("div");
          (div.style as unknown as Record<string, string>)[prop] = value;
          document.body.appendChild(div);
          const computed = (getComputedStyle(div) as unknown as Record<string, string>)[prop];
          div.remove();
          return computed;
        },
        [property, "var(" + token + ")"] as const,
      );
    const computed = (locator: Locator, property: string) =>
      locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);

    const surfaceAlt = await probe("backgroundColor", "--surface-alt");
    expect(await computed(item, "background-color"), theme + " card").toBe(surfaceAlt);
    expect(await computed(item.getByText(longName, { exact: true }), "color"), theme + " name").toBe(
      await probe("color", "--foreground"),
    );
    const muted = await probe("color", "--muted");
    expect(await computed(item.getByText("300 KB", { exact: true }), "color"), theme + " size").toBe(muted);
    expect(await computed(item.getByText("800 × 600", { exact: true }), "color"), theme + " dimensions").toBe(muted);
    expect(await computed(item.getByText("Not used", { exact: true }), "color"), theme + " usage").toBe(muted);

    const area = dropArea(page);
    expect(await computed(area, "background-color"), theme + " area before").toBe(surfaceAlt);
    const dataTransfer = await dataTransferOf(page, [{ name: "a.png", type: "image/png", size: 10 }]);
    await area.dispatchEvent("dragenter", { dataTransfer });
    const subtle = await probe("backgroundColor", "--accent-primary-subtle");
    const blue = await probe("backgroundColor", "--accent-primary");
    await expect.poll(() => computed(area, "background-color"), { message: theme + " area after" }).toBe(subtle);
    await expect.poll(() => computed(area, "border-top-color"), { message: theme + " area border" }).toBe(blue);

    surfaceByTheme[theme] = surfaceAlt;
    if (theme === "dark") await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await context.close();
  }
  expect(surfaceByTheme.dark).not.toBe(surfaceByTheme.light);
});

// ---- E2E-17: copy and the confirmed delete still work on the card ----

test("E2E-17: Copy address, the delete confirmation, Cancel and Confirm work on a card", async ({ browser, baseURL }) => {
  fresh([HEADSHOT]);
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  await openImages(page);
  await expect(itemsOf(page)).toHaveCount(1);
  const card = itemsOf(page).first();
  await card.getByRole("button", { name: "Copy address", exact: true }).click();
  await expect(libraryStatus(page, "Address copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(publicOf(HEADSHOT.id));

  await card.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirmGroup(page)).toContainText(
    'Delete "headshot.png"? Records that still use this image will show a broken image.',
  );
  await expect(confirmGroup(page).getByRole("button", { name: "Confirm", exact: true })).toBeVisible();
  await expect(confirmGroup(page).getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await confirmGroup(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirmGroup(page)).toHaveCount(0);
  await expect(itemsOf(page)).toHaveCount(1);

  await card.getByRole("button", { name: "Delete", exact: true }).click();
  await confirmGroup(page).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(library(page).getByText("No images uploaded yet", { exact: true })).toBeVisible();
  expect(readDb().images).toEqual([]);
  expect(storedIds()).toEqual([]);
  await context.close();
});

// ---- E2E-14 / E2E-15: the count beside "Images" in the menu ----

const menuImagesRow = (page: Page) =>
  menu(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: /^Images/ }) });

test("E2E-14: the Images count follows an upload and a confirmed delete without a reload and survives one", async ({
  browser,
  baseURL,
}) => {
  fresh([SHOT, COVER, BADGE]);
  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  await page.goto(PANEL);
  await expect.poll(async () => (await menuImagesRow(page).first().textContent())?.replace(/\s+/g, "")).toBe("Images3");

  await openScreen(page, "Images", imagesHeading(page));
  await expect(itemsOf(page)).toHaveCount(3);
  await fileField(page).setInputFiles({ name: "d.png", mimeType: "image/png", buffer: pngSized(10, 10, 2048) });
  await expect(itemsOf(page)).toHaveCount(4);
  await expect.poll(async () => (await menuImagesRow(page).first().textContent())?.replace(/\s+/g, "")).toBe("Images4");
  await expect(itemsOf(page)).toHaveCount(4);

  const card = cardOf(page, "d.png");
  await card.getByRole("button", { name: "Delete", exact: true }).click();
  await confirmGroup(page).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(itemsOf(page)).toHaveCount(3);
  await expect.poll(async () => (await menuImagesRow(page).first().textContent())?.replace(/\s+/g, "")).toBe("Images3");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview", exact: true }).first()).toBeVisible();
  await expect.poll(async () => (await menuImagesRow(page).first().textContent())?.replace(/\s+/g, "")).toBe("Images3");
  await context.close();
});

test("E2E-15: the Images count is 0 with no images, a dash when unreadable, and shows in the phone sheet", async ({
  browser,
  baseURL,
}) => {
  const rowText = async (page: Page): Promise<string | undefined> =>
    (await menuImagesRow(page).first().textContent())?.replace(/\s+/g, "");

  // (a) no images
  dbReset();
  storeReset();
  {
    const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
    await page.goto(PANEL);
    await expect.poll(() => rowText(page)).toBe("Images0");
    await context.close();
  }

  // (b) unreadable, then readable after a reload
  fresh([SHOT, COVER]);
  const stored = readDb();
  writeDbAtomic({ ...stored, unreachable: true });
  {
    const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
    await page.goto(PANEL);
    await expect.poll(() => rowText(page)).toBe("Images–");
    expect(await rowText(page)).not.toMatch(/\d/);
    const { unreachable: _removed, ...rest } = readDb();
    void _removed;
    writeDbAtomic(rest);
    await page.reload();
    await expect.poll(() => rowText(page)).toBe("Images2");
    await context.close();
  }

  // (c) the phone sheet
  fresh([SHOT, COVER]);
  {
    const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 375, height: 800 } });
    await page.goto(PANEL);
    await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
    const sheetRow = page
      .getByRole("dialog", { name: "All sections" })
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: /^Images/ }) });
    await expect
      .poll(async () => (await sheetRow.first().textContent())?.replace(/\s+/g, ""))
      .toBe("Images2");
    await context.close();
  }
});

// ---- E2E-18: the repository guards (no browser) ----

const BASELINE = "986f4b4";

function gitOut(args: string[]): string {
  const run = spawnSync("git", args, { encoding: "utf8", cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  expect(run.status, "git " + args.join(" ") + ": " + run.stderr).toBe(0);
  return run.stdout;
}

const readText = (file: string): string => fs.readFileSync(path.join(ROOT, file), "utf8");

// The silencing markers are assembled from pieces so this file never holds them literally (carried rule 20).
const MARKERS = ["skip", "fixme", "only"];
const P7 = new RegExp("test\\.(" + MARKERS.join("|") + ")\\(|\\.(" + MARKERS.slice(0, 2).join("|") + ")\\(");

// Every title of a `test(` call site: the source text from the opening quote or backtick through the closing one.
function titlesOf(source: string): string[] {
  const titles: string[] = [];
  const pattern = /^\s*test\(\s*(["'`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/gm;
  for (const match of source.matchAll(pattern)) titles.push(match[1] + match[2] + match[1]);
  return titles;
}

const testCount = (source: string): number => source.split("\n").filter((line) => /^\s*test\(/.test(line)).length;
const expectCount = (source: string): number => source.split("expect(").length - 1;

test("E2E-18: the gallery stays client-only and token-styled, the usage read stays server-side and read-only, nothing is added to routes or dependencies, earlier specs lose nothing, and the docs name it", () => {
  // (1) the client files
  const clientFiles = [
    "src/app/components/admin/ImageLibrary.tsx",
    "src/app/components/admin/imageGallery.module.css",
    "src/lib/admin/imageUsage.ts",
    "src/lib/admin/images.ts",
  ];
  const forbidden: Array<[string, RegExp]> = [
    ["P1", /#[0-9a-fA-F]{3,8}\b/],
    ["P2", /\b(rgb|rgba|hsl|hsla|oklch)\(/],
    ["P3", /dark:/],
    ["P4", /console\./],
    ["P5", /process\.env/],
    ["P6", /localStorage|sessionStorage|indexedDB|document\.cookie/],
  ];
  expect(clientFiles.length).toBeGreaterThan(0);
  const client: Record<string, string> = {};
  for (const file of clientFiles) {
    const text = readText(file);
    client[file] = text;
    expect(text.length, file + " is not empty").toBeGreaterThan(0);
    for (const [name, pattern] of forbidden) {
      expect(pattern.test(text), file + " matches " + name).toBe(false);
    }
    const lower = text.toLowerCase();
    for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only"]) {
      expect(lower.includes(word), file + " names " + word).toBe(false);
    }
  }
  expect(client["src/app/components/admin/imageGallery.module.css"]).toContain("var(--");
  for (const text of ["Drop area", "Browse", "Image file", "Uploaded images"]) {
    expect(client["src/app/components/admin/ImageLibrary.tsx"], text).toContain(text);
  }

  // (2) the server module
  const store = readText("src/lib/server/imageUsageStore.ts");
  const firstLine = store.split("\n").find((line) => line.trim() !== "");
  expect(firstLine?.trim()).toBe('import "server-only";');
  for (const word of [
    "writeProfileRecord",
    "insertListRecord",
    "updateListRecord",
    "deleteListRecord",
    "reorderListRecords",
    "insertPostRecord",
    "updatePostRecord",
    "deletePostRecord",
    "insertImageRecord",
    "deleteImageRecord",
    "writePublishTime",
    "fetch(",
    "admin/sections",
    "admin/counts",
    "PanelNav",
    "Overview",
    "panel.module",
  ]) {
    expect(store.includes(word), "imageUsageStore.ts names " + word).toBe(false);
  }

  // (3) no new route file
  const routes = gitOut(["ls-files", "src/app/api/admin/images"]).split("\n").filter((line) => line !== "").sort();
  expect(routes).toEqual(["src/app/api/admin/images/route.ts", "src/app/api/admin/images/upload/route.ts"]);

  // (4) where the name appears
  const named = gitOut(["grep", "-l", "imageUsage", "--", "src"]).split("\n").filter((line) => line !== "");
  expect(named.length).toBeGreaterThan(0);
  expect(named).toContain("src/lib/server/imageUsageStore.ts");
  expect(fs.existsSync(path.resolve("src/lib/admin/imageUsage.ts")), "src/lib/admin/imageUsage.ts exists").toBe(true);
  for (const file of named) {
    expect(
      ["src/app/components/admin/", "src/lib/admin/", "src/lib/server/", "src/app/api/admin/"].some((prefix) =>
        file.startsWith(prefix),
      ),
      file + " is outside the admin and server folders",
    ).toBe(true);
  }

  // (5) no dependency change
  // Only the three @dnd-kit packages and the lockfile keys under node_modules/@dnd-kit/ may differ from the baseline.
  const stripDnd = (pkgText: string, lockText: string): { pkg: unknown; lock: unknown } => {
    const pkg = JSON.parse(pkgText) as { dependencies?: Record<string, string> };
    for (const name of ["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities"]) delete pkg.dependencies?.[name];
    const lock = JSON.parse(lockText) as { packages: Record<string, { dependencies?: Record<string, string> }> };
    for (const key of Object.keys(lock.packages)) if (key.startsWith("node_modules/@dnd-kit/")) delete lock.packages[key];
    for (const name of ["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities"]) delete lock.packages[""]?.dependencies?.[name];
    return { pkg, lock };
  };
  const gallery = stripDnd(readText("package.json"), readText("package-lock.json"));
  const galleryBase = stripDnd(gitOut(["show", BASELINE + ":package.json"]), gitOut(["show", BASELINE + ":package-lock.json"]));
  expect(gallery.pkg).toEqual(galleryBase.pkg);
  expect(gallery.lock).toEqual(galleryBase.lock);

  // (6) the six earlier specs keep every title and do not lose a test or an assertion
  const earlier = [
    "e2e/owner-uploads-images.spec.ts",
    "e2e/hosting-and-backend-migration-acceptance.spec.ts",
    "e2e/owner-google-sign-in.spec.ts",
    "e2e/cms-panel-shell.spec.ts",
    "e2e/owner-manages-certifications.spec.ts",
    "e2e/owner-manages-tech-stack.spec.ts",
  ];
  expect(earlier.length).toBeGreaterThan(0);
  for (const file of earlier) {
    const before = gitOut(["show", BASELINE + ":" + file]);
    const now = readText(file);
    const oldTitles = titlesOf(before);
    const newTitles = new Set(titlesOf(now));
    expect(oldTitles.length, file + " has titles at the baseline").toBeGreaterThan(0);
    expect(
      oldTitles.filter((title) => !newTitles.has(title)),
      file + " lost a title",
    ).toEqual([]);
    expect(testCount(now), file + " test count").toBeGreaterThanOrEqual(testCount(before));
    expect(expectCount(now), file + " expect( count").toBeGreaterThanOrEqual(expectCount(before));
    expect(P7.test(now), file + " holds a silencing marker").toBe(false);
  }

  // (7) the documents
  const reference = readText("Reference.md");
  for (const text of ["imageUsage", "Drop area", "usage=1"]) {
    expect(reference, "Reference.md names " + text).toContain(text);
  }
  const claude = readText("CLAUDE.md");
  expect(claude.split("?usage=1").length - 1, "CLAUDE.md ?usage=1 once").toBe(1);
  expect(claude).toContain("/api/admin/images/upload/");
  const usageRows = claude.split("\n").filter((line) => line.includes("?usage=1"));
  expect(usageRows.length).toBe(1);
  expect(usageRows[0].startsWith("| `/api/admin/images/` ")).toBe(true);
});

// ---- E2E-19: the public pages are untouched by the gallery ----

test("E2E-19: the public pages answer the same before and after an upload and a revisit of the screens", async ({
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(120000);
  fresh([SPARE]);
  const addresses = ["/", "/blog/", "/rss.xml", "/sitemap.xml"];
  const readAll = async (): Promise<Array<{ status: number; text: string }>> => {
    const out: Array<{ status: number; text: string }> = [];
    for (const address of addresses) {
      const response = await request.get((baseURL as string) + address, { maxRedirects: 0 });
      out.push({ status: response.status(), text: await response.text() });
    }
    return out;
  };

  // A page marked stale by an earlier Publish is served once more from its old copy while it renews in the
  // background, so the baseline is the first read that two consecutive full reads agree on.
  let before = await readAll();
  await expect(async () => {
    const next = await readAll();
    const settled = next.every((reply, index) => reply.status === before[index].status && reply.text === before[index].text);
    before = next;
    expect(settled, "the four addresses stopped renewing").toBe(true);
  }).toPass({ timeout: 30000 });
  before.forEach((reply, index) => expect(reply.status, addresses[index] + " before").toBe(200));

  const { context, page } = await ownerPage(browser, baseURL as string, { viewport: { width: 1280, height: 800 } });
  await openImages(page);
  await expect(itemsOf(page)).toHaveCount(1);
  await dropOn(page, [{ name: "small.png", type: "image/png", base64: pngSized(10, 10, 2048).toString("base64") }]);
  await expect(cardOf(page, "small.png")).toBeVisible();
  await openScreen(page, "Overview", page.getByRole("heading", { name: "Overview", exact: true }).first());
  await openScreen(page, "Images", imagesHeading(page));
  await expect(cardOf(page, "small.png")).toBeVisible();
  await context.close();

  const after = await readAll();
  after.forEach((reply, index) => expect(reply.status, addresses[index] + " after").toBe(200));
  for (let index = 0; index < addresses.length; index += 1) {
    expect(after[index].text, addresses[index] + " text").toBe(before[index].text);
  }
  for (const index of [0, 1]) {
    expect(after[index].text.includes("small.png"), addresses[index] + " names the upload").toBe(false);
    expect(after[index].text.includes("Used in"), addresses[index] + " shows usage").toBe(false);
  }
});
