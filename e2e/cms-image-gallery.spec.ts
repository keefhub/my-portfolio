import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { expect, test, type APIRequestContext } from "@playwright/test";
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

// Writes the image records under the stand-in key `images`, in the order given, and their bytes in the storage folder.
function seedImages(records: StoredImageFixture[]): void {
  const base = readDb();
  writeDbAtomic({ ...base, images: records });
  for (const record of records) {
    const bytes = record.id === HEADSHOT.id ? pngSized(800, 600, 307200) : pngSized(10, 10, 2048);
    put(record.id, bytes, record.contentType);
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
