import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file and one stand-in search directory, so
// every test starts with dbReset() and searchReset(). Never run this file in parallel with
// e2e/study-notes-by-course.spec.ts, which also resets the database file.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const SEARCH_SETTING = process.env.DEEPINFRA_API_KEY ?? "";
const SEARCH_DIR = SEARCH_SETTING.startsWith(STAND_IN_PREFIX) ? SEARCH_SETTING.slice(STAND_IN_PREFIX.length) : "";

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const MODEL = "Qwen/Qwen3-Embedding-8B";
const MARK = "violet-heron-42";
const GONE = "99999999-9999-4999-8999-999999999999";

type NoteContent = { title: string; course: string; text: string };
const N1: NoteContent = { title: "Networks week 1", course: "COMP2310", text: "TCP uses a three-way handshake" };
const N2: NoteContent = { title: "Networks week 2", course: "COMP2310", text: "UDP has no handshake" };
const OLD: NoteContent = { title: "Old draft", course: "COMP2310", text: "Scratch lines." };
const NO_KEY = "Searching is not set up yet. Your note is saved.";
const DOWN = "The search service could not be reached. Your note is saved.";

// Referenced by the rows of the later Steps of this feature, which share these fixtures.
void [SEARCH_API, MODEL, MARK, GONE, N1, N2, OLD, NO_KEY, DOWN];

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

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({
    token: { ...claims },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());
void otherCookie;

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
}

function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}

function dbBreak(): void {
  writeDbFile({ ...readDbFile(), unreachable: true });
}

function dbFix(): void {
  const { unreachable: _unreachable, ...rest } = readDbFile();
  void _unreachable;
  writeDbFile(rest);
}
void [dbBreak, dbFix];

// The stand-in search directory (the setting DEEPINFRA_API_KEY without its `stand-in:` prefix).
function searchReset(): void {
  expect(SEARCH_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(SEARCH_DIR, { recursive: true, force: true });
  fs.mkdirSync(SEARCH_DIR, { recursive: true });
}

function mark(name: string, content = ""): void {
  fs.mkdirSync(SEARCH_DIR, { recursive: true });
  fs.writeFileSync(path.join(SEARCH_DIR, name), content);
}

function unmark(name: string): void {
  fs.rmSync(path.join(SEARCH_DIR, name), { force: true });
}

function received(): { input: string[] }[] {
  const file = path.join(SEARCH_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { input: string[] });
}

// The database file's top-level key `searchUnreachable` makes the stand-in database refuse the search tables only.
function searchDown(): void {
  writeDbFile({ ...readDbFile(), searchUnreachable: true });
}

function searchUp(): void {
  const { searchUnreachable: _searchUnreachable, ...rest } = readDbFile();
  void _searchUnreachable;
  writeDbFile(rest);
}

function hashOf(title: string, text: string): string {
  return createHash("sha256").update(title + "\n" + text, "utf8").digest("hex");
}

void [mark, unmark, received, searchDown, searchUp, hashOf];

// The owner `POST` of one note; returns its id. Seeds run one after another, so saved order is seeding order.
async function seed(request: APIRequestContext, note: NoteContent): Promise<string> {
  const res = await request.fetch(API, {
    method: "POST",
    headers: { cookie: await ownerCookie(), "content-type": "application/json" },
    data: JSON.stringify({ note }),
    maxRedirects: 0,
  });
  expect(res.status(), "seed status").toBe(200);
  const json = (await res.json()) as { id: string };
  return json.id;
}

// The owner set-up of one note.
async function setUp(request: APIRequestContext, id: string): Promise<{ status: number; json: unknown }> {
  const res = await request.fetch(SEARCH_API + "?id=" + id, {
    method: "POST",
    headers: { cookie: await ownerCookie() },
    maxRedirects: 0,
  });
  return { status: res.status(), json: await res.json() };
}

// The owner read of every note's status.
async function states(request: APIRequestContext): Promise<{ id: string; searchable: boolean }[]> {
  const res = await request.fetch(SEARCH_API, {
    method: "GET",
    headers: { cookie: await ownerCookie() },
    maxRedirects: 0,
  });
  expect(res.status(), "states status").toBe(200);
  const json = (await res.json()) as { states: { id: string; searchable: boolean }[] };
  return json.states;
}

type StoredPart = {
  noteId: string;
  ordinal: number;
  headingPath: string;
  content: string;
  noteHash: string;
  model: string;
  dimensions: number;
  embedding: number[];
};

function partsOf(id: string): StoredPart[] {
  const parts = (readDbFile().study_note_parts ?? []) as StoredPart[];
  return parts.filter((p) => p.noteId === id).sort((a, b) => a.ordinal - b.ordinal);
}
void [seed, setUp, states, partsOf];

/** git grep (untracked files included, because the implementer never stages); returns the sorted matching file names. */
function gitGrepFiles(pattern: string, flags: string[], paths: string[]): string[] {
  const r = spawnSync("git", ["grep", "--untracked", "-l", ...flags, "-e", pattern, "--", ...paths], { encoding: "utf8" });
  if (r.status !== 0 && r.status !== 1) throw new Error(`git grep failed with status ${r.status}: ${r.stderr}`);
  return r.stdout
    .split("\n")
    .filter((line) => line !== "")
    .sort();
}

/** Every file under a directory, recursively. */
function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

test("E2E-20: only one server file names the setting and the provider, the setting is a stand-in in the test run, and nothing is added or shipped", () => {
  const EMBEDDING = "src/lib/server/embedding.ts";

  // (1) Only the provider module names the setting and the provider.
  expect(gitGrepFiles("DEEPINFRA_API_KEY", [], ["src"]), "files naming DEEPINFRA_API_KEY").toEqual([EMBEDDING]);
  expect(gitGrepFiles("deepinfra", ["-i"], ["src"]), "files naming deepinfra").toEqual([EMBEDDING]);

  // (2) The provider module.
  expect(fs.existsSync(EMBEDDING), `${EMBEDDING} exists`).toBe(true);
  const source = fs.readFileSync(EMBEDDING, "utf8");
  const firstLine = source.split("\n").find((line) => line.trim() !== "") ?? "";
  expect(firstLine.trim()).toBe('import "server-only";');
  for (const literal of [
    "https://api.deepinfra.com/v1/openai/embeddings",
    "Qwen/Qwen3-Embedding-8B",
    "1024",
    '"float"',
    "Bearer ",
    "AbortSignal.timeout(",
    "no-store",
    "stand-in:",
  ]) {
    expect(source, `embedding.ts contains ${literal}`).toContain(literal);
  }
  for (const name of ["embedTexts", "rebuildBudgetMs", "EMBEDDING_MODEL", "EMBEDDING_DIMENSIONS"]) {
    expect(source, `embedding.ts exports ${name}`).toMatch(new RegExp(`export\\s+(?:async\\s+)?(?:function|const)\\s+${name}\\b`));
  }
  expect(source, "embedding.ts writes nothing to the console").not.toContain("console.");

  // (3) The test run sets the setting to a stand-in, placed in the guarded block of playwright.config.ts.
  const config = fs.readFileSync("playwright.config.ts", "utf8");
  const lines = config.split("\n");
  const guard = lines.findIndex((line) => line.includes("if (process.env.TEST_WORKER_INDEX === undefined)"));
  const jsonReport = lines.findIndex((line) => line.includes("const jsonReport"));
  const settingLine = lines.findIndex((line) => line.includes("process.env.DEEPINFRA_API_KEY = "));
  expect(guard, "the guarded block exists").toBeGreaterThanOrEqual(0);
  expect(jsonReport, "const jsonReport exists").toBeGreaterThan(guard);
  expect(settingLine, "the DEEPINFRA_API_KEY line exists").toBeGreaterThan(guard);
  expect(settingLine, "the DEEPINFRA_API_KEY line sits before const jsonReport").toBeLessThan(jsonReport);
  expect(lines[settingLine]).toContain("stand-in:");
  expect(process.env.DEEPINFRA_API_KEY ?? "").toMatch(/^stand-in:/);

  // (4) Nothing of it reaches the browser bundle.
  const shipped: string[] = [];
  for (const file of filesUnder(".next/static")) {
    const text = fs.readFileSync(file, "latin1");
    if (text.includes("DEEPINFRA") || text.includes("api.deepinfra.com")) shipped.push(file);
  }
  expect(shipped, "files under .next/static naming DEEPINFRA or api.deepinfra.com").toEqual([]);

  // (5) No package was added.
  expect(() => execFileSync("git", ["diff", "--quiet", "HEAD", "--", "package.json", "package-lock.json"])).not.toThrow();
});

test("E2E-19: the migration, the first-use schema step and the validate image agree, and the shared schema step is untouched", () => {
  // (1) Exactly one migration file ends `_note_search_parts.sql`, named correctly and sorted after the notes migration.
  const names = fs.readdirSync("supabase/migrations").filter((name) => name.endsWith("_note_search_parts.sql"));
  expect(names, "migration files ending _note_search_parts.sql").toHaveLength(1);
  const migrationName = names[0];
  expect(migrationName).toMatch(/^[0-9]{14}_[a-z0-9_]+\.sql$/);
  expect(migrationName > "20261205000000_study_notes.sql", "sorts after the notes migration").toBe(true);

  // (2) The migration's text.
  const migration = fs.readFileSync(path.join("supabase/migrations", migrationName), "utf8");
  const migrationLower = migration.toLowerCase();
  for (const needle of [
    "create extension if not exists vector;",
    "create table if not exists study_note_parts",
    "references study_notes(id) on delete cascade",
    "embedding vector(1024) not null",
    "primary key (note_id, ordinal)",
    "alter table study_note_parts enable row level security",
  ]) {
    expect(migrationLower, `migration contains ${needle}`).toContain(needle);
  }
  for (const banned of ["drop ", "truncate", "delete from", "create index", "hnsw", "ivfflat", "https://"]) {
    expect(migrationLower, `migration does not contain ${banned}`).not.toContain(banned);
  }

  // (3) The create table statement is the same word for word in the migration and in the first-use step.
  const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
  const migrationTable = /create table if not exists study_note_parts \([^;]*\)/i.exec(migration);
  expect(migrationTable, "the migration holds the create table statement").not.toBeNull();
  const sqlPath = "src/lib/server/noteSearchSql.ts";
  expect(fs.existsSync(sqlPath), `${sqlPath} exists`).toBe(true);
  const sqlSource = fs.readFileSync(sqlPath, "utf8");
  const sourceTable = /create table if not exists study_note_parts \([^"'`]*\)/i.exec(sqlSource);
  expect(sourceTable, "noteSearchSql.ts holds the create table statement").not.toBeNull();
  expect(squash((sourceTable as RegExpExecArray)[0]).toLowerCase()).toBe(squash((migrationTable as RegExpExecArray)[0]).toLowerCase());

  // (4) noteSearchSql.ts starts with the server-only import and exports the schema statements.
  const firstLine = sqlSource.split("\n").find((line) => line.trim() !== "") ?? "";
  expect(firstLine.trim()).toBe('import "server-only";');
  expect(sqlSource, "noteSearchSql.ts exports NOTE_SEARCH_SCHEMA_STATEMENTS").toMatch(/export\s+const\s+NOTE_SEARCH_SCHEMA_STATEMENTS\b/);

  // (5) The validate job runs on the image that carries the vector extension.
  const workflow = fs.readFileSync(".github/workflows/database.yml", "utf8");
  expect(workflow).toContain("image: pgvector/pgvector:pg17");
  expect(workflow).not.toContain("image: postgres:17");

  // (6) The shared schema step does not mention the search table.
  const database = fs.readFileSync("src/lib/server/database.ts", "utf8");
  const from = database.indexOf("async function ensureSchema");
  const to = database.indexOf("async function run<T>");
  expect(from, "ensureSchema is in database.ts").toBeGreaterThanOrEqual(0);
  expect(to, "run<T> is in database.ts").toBeGreaterThan(from);
  const shared = database.slice(from, to);
  expect(shared).not.toContain("NOTE_SEARCH");
  expect(shared).not.toContain("study_note_parts");
});

// ---- Step 3: the service and the owner-only route ----

type Sent = { status: number; text: string; json: unknown };

/** One request with `maxRedirects: 0`; `cookie` undefined sends none. */
async function send(
  request: APIRequestContext,
  method: string,
  url: string,
  cookie?: string,
  extra: { data?: string; contentType?: string } = {},
): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  if (extra.contentType !== undefined) headers["content-type"] = extra.contentType;
  const res = await request.fetch(url, { method, headers, data: extra.data, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

async function putNote(request: APIRequestContext, id: string, note: NoteContent): Promise<number> {
  const res = await send(request, "PUT", API + "?id=" + id, await ownerCookie(), {
    data: JSON.stringify({ note }),
    contentType: "application/json",
  });
  return res.status;
}

test("E2E-07: a visitor who is not the owner cannot read the status, set up a note or rebuild, and nothing is stored or sent", async ({ request }) => {
  dbReset();
  searchReset();
  const id = await seed(request, { title: "Networks week 1", course: "COMP2310", text: "Secret " + MARK });

  const bodies: string[] = [];
  const visitors: { cookie: () => Promise<string | undefined>; status: number; body: unknown }[] = [
    { cookie: async () => undefined, status: 401, body: { error: "not-signed-in" } },
    { cookie: otherCookie, status: 403, body: { error: "not-allowed" } },
  ];
  for (const visitor of visitors) {
    const cookie = await visitor.cookie();
    const sends: Sent[] = [
      await send(request, "GET", SEARCH_API, cookie),
      await send(request, "POST", SEARCH_API, cookie),
      await send(request, "POST", SEARCH_API + "?id=" + id, cookie),
      await send(request, "POST", SEARCH_API + "?id=not-an-id", cookie, { data: "{not json", contentType: "application/json" }),
    ];
    for (const sent of sends) {
      expect(sent.status).toBe(visitor.status);
      expect(sent.json).toEqual(visitor.body);
      bodies.push(sent.text);
    }
  }

  dbBreak();
  const brokenNoCookie = await send(request, "GET", SEARCH_API);
  expect(brokenNoCookie.status).toBe(401);
  expect(brokenNoCookie.json).toEqual({ error: "not-signed-in" });
  const brokenOther = await send(request, "POST", SEARCH_API, await otherCookie());
  expect(brokenOther.status).toBe(403);
  expect(brokenOther.json).toEqual({ error: "not-allowed" });
  bodies.push(brokenNoCookie.text, brokenOther.text);
  dbFix();

  for (const body of bodies) expect(body).not.toContain(MARK);
  expect(received()).toEqual([]);
  expect(partsOf(id)).toEqual([]);
  expect(await states(request)).toEqual([{ id, searchable: false }]);
});

test("E2E-08: only the note's own words are sent to the provider, and the setting never appears in an answer", async ({ request }) => {
  dbReset();
  searchReset();
  writeDbFile({
    profile: { name: "Zed Profilename" },
    images: [{ id: "img1", name: "Zed Imagename.png", contentType: "image/png", size: 1 }],
    zedposts: [{ title: "Zed Postname" }],
  });
  const id = await seed(request, N1);
  const done = await setUp(request, id);
  expect(done.status).toBe(200);
  expect(done.json).toEqual({ searchable: true });

  expect(received()).toEqual([{ input: ["Networks week 1\n\nTCP uses a three-way handshake"] }]);
  const sentText = JSON.stringify(received());
  for (const forbidden of ["COMP2310", "Zed", "Instruct", setting("ADMIN_EMAIL"), "mallory"]) {
    expect(sentText).not.toContain(forbidden);
  }

  const read = await send(request, "GET", SEARCH_API, await ownerCookie());
  const key = setting("DEEPINFRA_API_KEY");
  expect(key).not.toBe("");
  expect(JSON.stringify(done.json)).not.toContain(key);
  expect(read.text).not.toContain(key);
});

test("E2E-09: an edit hides old parts at once, a course-only change does not, and the stored parts keep the old fingerprint until the next set-up", async ({ request }) => {
  dbReset();
  searchReset();
  const id = await seed(request, N1);
  expect((await setUp(request, id)).json).toEqual({ searchable: true });
  expect(await states(request)).toEqual([{ id, searchable: true }]);

  expect(await putNote(request, id, { title: "Networks week 1", course: "COMP2311", text: "TCP uses a three-way handshake" })).toBe(200);
  expect(await states(request)).toEqual([{ id, searchable: true }]);
  expect(received().length).toBe(1);

  expect(
    await putNote(request, id, {
      title: "Networks week 1",
      course: "COMP2310",
      text: "TCP uses a three-way handshake and a four-way close",
    }),
  ).toBe(200);
  expect(await states(request)).toEqual([{ id, searchable: false }]);
  expect(received().length).toBe(1);
  const parts = partsOf(id);
  expect(parts).toHaveLength(1);
  expect(parts[0].noteHash).toBe(hashOf("Networks week 1", "TCP uses a three-way handshake"));

  expect(await putNote(request, id, { title: "Networks week 1b", course: "COMP2310", text: "TCP uses a three-way handshake" })).toBe(200);
  expect(await states(request)).toEqual([{ id, searchable: false }]);
});

test("E2E-10: deleting a note removes its searchable parts and no other note's", async ({ request }) => {
  dbReset();
  searchReset();
  const a = await seed(request, N1);
  const b = await seed(request, N2);
  expect((await setUp(request, a)).json).toEqual({ searchable: true });
  expect((await setUp(request, b)).json).toEqual({ searchable: true });

  const del = await send(request, "DELETE", API + "?id=" + a, await ownerCookie());
  expect(del.status).toBe(200);
  expect(partsOf(a)).toEqual([]);
  expect(partsOf(b)).toHaveLength(1);
  expect(await states(request)).toEqual([{ id: b, searchable: true }]);
});

test("E2E-12: a rebuild reports an unreachable service, a missing setting, a full success and an empty database", async ({ request }) => {
  dbReset();
  searchReset();
  const a = await seed(request, N1);
  expect((await setUp(request, a)).json).toEqual({ searchable: true });
  const b = await seed(request, N2);
  const cookie = await ownerCookie();

  mark("down");
  const first = await send(request, "POST", SEARCH_API, cookie);
  expect(first.status).toBe(200);
  expect(first.json).toEqual({
    rebuilt: 0,
    failed: 1,
    complete: false,
    cause: "unreachable",
    states: [
      { id: b, searchable: false },
      { id: a, searchable: true },
    ],
  });

  unmark("down");
  mark("unset");
  const second = await send(request, "POST", SEARCH_API, cookie);
  expect(second.status).toBe(200);
  expect(second.json).toEqual({
    rebuilt: 0,
    failed: 2,
    complete: true,
    cause: "not-set-up",
    states: [
      { id: b, searchable: false },
      { id: a, searchable: true },
    ],
  });
  expect(received().length).toBe(2);

  unmark("unset");
  const third = await send(request, "POST", SEARCH_API, cookie);
  expect(third.status).toBe(200);
  expect(third.json).toEqual({
    rebuilt: 2,
    failed: 0,
    complete: true,
    states: [
      { id: b, searchable: true },
      { id: a, searchable: true },
    ],
  });
  expect(Object.keys(third.json as Record<string, unknown>)).not.toContain("cause");

  dbReset();
  const empty = await send(request, "POST", SEARCH_API, cookie);
  expect(empty.status).toBe(200);
  expect(empty.json).toEqual({ rebuilt: 0, failed: 0, complete: true, states: [] });
});

test("E2E-15: a rebuild past its time budget stops cleanly with the not-yet-searchable notes done first, and a second run finishes", async ({ request }) => {
  dbReset();
  searchReset();
  const a = await seed(request, N1);
  const b = await seed(request, N2);
  const c = await seed(request, { title: "Networks week 3", course: "COMP2310", text: "ICMP carries errors" });
  mark("delay-ms", "400");
  mark("rebuild-budget-ms", "700");
  const cookie = await ownerCookie();

  const first = await send(request, "POST", SEARCH_API, cookie);
  expect(first.status).toBe(200);
  const afterFirst = [
    { id: c, searchable: true },
    { id: b, searchable: true },
    { id: a, searchable: false },
  ];
  expect(first.json).toEqual({ rebuilt: 2, failed: 0, complete: false, states: afterFirst });
  expect(Object.keys(first.json as Record<string, unknown>)).not.toContain("cause");
  expect(await states(request)).toEqual(afterFirst);

  const second = await send(request, "POST", SEARCH_API, cookie);
  expect(second.status).toBe(200);
  expect((await states(request)).every((state) => state.searchable)).toBe(true);
});

test("E2E-16: a note is cut along its headings, fences, size and part limits as specified", async ({ request }) => {
  const fence = "```";
  const cases: { note: NoteContent; check: (id: string) => void }[] = [
    {
      note: {
        title: "Guide",
        course: "COMP2310",
        text: "Intro line\n\n# Layers\nphysical\n\n## Link\nethernet frames\n\n# Transport\nTCP and UDP\n",
      },
      check: (id) => {
        expect(received()).toHaveLength(1);
        expect(received()[0].input).toEqual([
          "Guide\n\nIntro line",
          "Guide > Layers\n\nphysical",
          "Guide > Layers > Link\n\nethernet frames",
          "Guide > Transport\n\nTCP and UDP",
        ]);
        const parts = partsOf(id);
        expect(parts.map((p) => p.ordinal)).toEqual([0, 1, 2, 3]);
        expect(parts.map((p) => p.headingPath)).toEqual(["Guide", "Guide > Layers", "Guide > Layers > Link", "Guide > Transport"]);
        expect(parts.map((p) => p.content)).toEqual(["Intro line", "physical", "ethernet frames", "TCP and UDP"]);
      },
    },
    {
      note: { title: "T2", course: "COMP2310", text: `# Real\nbody\n${fence}\n# not a heading\n${fence}\n` },
      check: (id) => {
        const content = `body\n${fence}\n# not a heading\n${fence}`;
        const parts = partsOf(id);
        expect(parts).toHaveLength(1);
        expect(parts[0].headingPath).toBe("T2 > Real");
        expect(parts[0].content).toBe(content);
        expect(received()[0].input).toEqual(["T2 > Real\n\n" + content]);
      },
    },
    {
      note: { title: "H", course: "COMP2310", text: "# Only heading" },
      check: (id) => {
        const parts = partsOf(id);
        expect(parts).toHaveLength(1);
        expect(parts[0].headingPath).toBe("H");
        expect(parts[0].content).toBe("# Only heading");
        expect(received()[0].input).toEqual(["H\n\n# Only heading"]);
      },
    },
    {
      note: { title: "S", course: "COMP2310", text: "x".repeat(2000) },
      check: (id) => {
        expect(partsOf(id).map((p) => p.content.length)).toEqual([2000]);
      },
    },
    {
      note: { title: "S", course: "COMP2310", text: "x".repeat(2001) },
      check: (id) => {
        expect(partsOf(id).map((p) => p.content.length)).toEqual([2000, 1]);
      },
    },
    {
      note: { title: "P", course: "COMP2310", text: "a".repeat(1500) + "\n\n" + "b".repeat(1500) },
      check: (id) => {
        expect(partsOf(id).map((p) => p.content)).toEqual(["a".repeat(1500), "b".repeat(1500)]);
      },
    },
    {
      note: { title: "P", course: "COMP2310", text: "a".repeat(900) + "\n\n" + "b".repeat(900) },
      check: (id) => {
        expect(partsOf(id).map((p) => p.content)).toEqual(["a".repeat(900) + "\n\n" + "b".repeat(900)]);
      },
    },
    {
      note: { title: "B", course: "COMP2310", text: "x".repeat(64001) },
      check: (id) => {
        const parts = partsOf(id);
        expect(parts).toHaveLength(33);
        expect(parts.map((p) => p.ordinal)).toEqual(Array.from({ length: 33 }, (_, index) => index));
        expect(received().map((call) => call.input.length)).toEqual([32, 1]);
      },
    },
  ];

  dbReset();
  for (const { note, check } of cases) {
    searchReset();
    const id = await seed(request, note);
    const done = await setUp(request, id);
    expect(done.status, "set-up status of " + note.title).toBe(200);
    expect(done.json).toEqual({ searchable: true });
    check(id);
  }
});

test("E2E-17: a note edited while it is being set up ends with the new text only, and twin notes keep their own parts", async ({ request }) => {
  dbReset();
  searchReset();
  const id = await seed(request, N1);
  mark("delay-ms", "800");
  const cookie = await ownerCookie();

  const firstPost = send(request, "POST", SEARCH_API + "?id=" + id, cookie);
  await expect.poll(() => received().length).toBe(1);
  const newText = "TCP uses a three-way handshake and a four-way close";
  expect(await putNote(request, id, { title: "Networks week 1", course: "COMP2310", text: newText })).toBe(200);
  const first = await firstPost;
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ searchable: true });

  expect(received()).toHaveLength(2);
  expect(received()[1].input[0]).toBe("Networks week 1\n\n" + newText);
  let parts = partsOf(id);
  expect(parts).toHaveLength(1);
  expect(parts[0].content).toBe(newText);
  expect(parts[0].noteHash).toBe(hashOf("Networks week 1", newText));

  unmark("delay-ms");
  await setUp(request, id);
  await setUp(request, id);
  parts = partsOf(id);
  expect(parts).toHaveLength(1);

  const t1 = await seed(request, { title: "Twin 1", course: "COMP2310", text: "same words" });
  const t2 = await seed(request, { title: "Twin 2", course: "COMP2310", text: "same words" });
  await setUp(request, t1);
  await setUp(request, t2);
  expect(partsOf(t1).map((p) => p.headingPath)).toEqual(["Twin 1"]);
  expect(partsOf(t2).map((p) => p.headingPath)).toEqual(["Twin 2"]);
});

test("E2E-18: an answer with the wrong number of numbers stores nothing, and a later set-up succeeds", async ({ request }) => {
  dbReset();
  searchReset();
  mark("wrong-size");
  const id = await seed(request, N1);
  const first = await setUp(request, id);
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ searchable: false, cause: "unreachable" });
  expect(partsOf(id)).toEqual([]);
  expect(await states(request)).toEqual([{ id, searchable: false }]);

  unmark("wrong-size");
  const second = await setUp(request, id);
  expect(second.status).toBe(200);
  expect(second.json).toEqual({ searchable: true });
  expect(partsOf(id)).toHaveLength(1);
});

test("E2E-21: the public pages answer the same and never carry the note, and the owner-only routes refuse a visitor", async ({ request }) => {
  dbReset();
  searchReset();
  const pages = ["/", "/blog/", "/rss.xml", "/sitemap.xml"];
  const before: number[] = [];
  for (const page of pages) before.push((await send(request, "GET", page)).status);

  const id = await seed(request, { title: "Networks week 1", course: "COMP2310", text: "Secret " + MARK });
  expect((await setUp(request, id)).json).toEqual({ searchable: true });

  const after: Sent[] = [];
  for (const page of pages) after.push(await send(request, "GET", page));
  const published = await send(request, "GET", "/api/admin/blog-posts/published/");
  const panel = await send(request, "GET", "/bright-warm-greenhouse/");
  const searching = await send(request, "GET", SEARCH_API);
  const notes = await send(request, "GET", API);

  expect(before).toEqual([200, 200, 200, 200]);
  expect(after.map((sent) => sent.status)).toEqual(before);
  for (const sent of [...after, published, panel, searching, notes]) expect(sent.text).not.toContain(MARK);
  expect(searching.status).toBe(401);
  expect(searching.json).toEqual({ error: "not-signed-in" });
  expect(notes.status).toBe(401);
  expect(notes.json).toEqual({ error: "not-signed-in" });
});

test("E2E-22: when only the search tables fail, the notes, the other sections and the public pages keep working", async ({ request }) => {
  dbReset();
  searchReset();
  const id = await seed(request, N1);
  searchDown();
  const cookie = await ownerCookie();

  const list = await send(request, "GET", API, cookie);
  expect(list.status).toBe(200);
  expect((list.json as { notes: unknown[] }).notes).toHaveLength(1);
  const created = await send(request, "POST", API, cookie, { data: JSON.stringify({ note: N2 }), contentType: "application/json" });
  expect(created.status).toBe(200);
  expect(await putNote(request, id, N1)).toBe(200);
  expect((await send(request, "GET", "/api/admin/experience/", cookie)).status).toBe(200);

  const failing: Sent[] = [
    await send(request, "GET", SEARCH_API, cookie),
    await send(request, "POST", SEARCH_API + "?id=" + id, cookie),
    await send(request, "POST", SEARCH_API, cookie),
  ];
  for (const sent of failing) {
    expect(sent.status).toBe(503);
    expect(sent.json).toEqual({ error: "unavailable" });
    for (const leak of ["ECONNREFUSED", "10.1.2.3", "password-marker-standin", "study_note_parts"]) {
      expect(sent.text).not.toContain(leak);
    }
  }
  expect((await send(request, "GET", "/")).status).toBe(200);
  expect((await send(request, "GET", "/blog/")).status).toBe(200);

  searchUp();
  expect(await states(request)).toHaveLength(2);
});

test("E2E-24: a bad id, an unknown note and an unsupported method are answered plainly and nothing is sent", async ({ request }) => {
  dbReset();
  searchReset();
  const cookie = await ownerCookie();

  const bad = await send(request, "POST", SEARCH_API + "?id=not-an-id", cookie);
  expect([bad.status, bad.json]).toEqual([400, { error: "invalid" }]);
  const empty = await send(request, "POST", SEARCH_API + "?id=", cookie);
  expect([empty.status, empty.json]).toEqual([400, { error: "invalid" }]);
  const gone = await send(request, "POST", SEARCH_API + "?id=" + GONE, cookie);
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);
  for (const method of ["PUT", "DELETE", "PATCH"]) {
    expect((await send(request, method, SEARCH_API, cookie)).status, method).toBe(405);
  }
  expect(received()).toEqual([]);
});

// ---- Step 4: the notes screen ----

const PANEL = "/bright-warm-greenhouse/";
const LOAD_FAILED = "The notes could not be loaded.";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"]');
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const h2 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 2, name, exact: true });
const h3 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 3, name, exact: true });
const textOf = (page: Page, text: string): Locator => page.getByText(text, { exact: true });
const regionOf = (page: Page, label: string): Locator => screenOf(page).getByRole("region", { name: label, exact: true });
const rowOf = (page: Page, title: string): Locator =>
  screenOf(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: title, exact: true }) });
const field = (page: Page, name: "Title" | "Course" | "Text"): Locator => page.getByRole("textbox", { name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const reEscape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alertOf = (page: Page, text: string): Locator =>
  page.getByRole("alert").filter({ hasText: new RegExp("^" + reEscape(text) + "$") });
const statusOf = (page: Page, title: string, status: string): Locator => rowOf(page, title).getByText(status, { exact: true });
const summaryOf = (page: Page, searchable: number, total: number): Locator =>
  screenOf(page).getByText(`${searchable} of ${total} notes searchable`, { exact: true });

async function chooseKnowledgeBase(page: Page, width: number): Promise<void> {
  await expect(h2(page, "Overview")).toBeVisible();
  if (width >= 768) {
    const item = button(adminMenu(page), "Knowledge base");
    await expect(item).toBeVisible();
    await item.click();
  } else {
    await button(mainBar(page), "Menu").click();
    const item = button(sheetOf(page), "Knowledge base");
    await expect(item).toBeVisible();
    await item.click();
  }
}

async function waitForNotesScreen(page: Page): Promise<void> {
  await expect(screenOf(page)).toBeVisible();
  await expect(h3(page, "Notes").or(page.getByRole("alert").filter({ hasText: LOAD_FAILED }))).toBeVisible();
}

async function newOwnerContext(
  browser: Browser,
  width: number,
  options: { light?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height: 800 },
    colorScheme: options.light ? "light" : undefined,
  });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  if (options.light) {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      try {
        localStorage.removeItem("theme");
      } catch {
        /* none */
      }
    });
  }
  return { context, page };
}

async function openKnowledgeBase(
  browser: Browser,
  width = 1280,
  options: { light?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const { context, page } = await newOwnerContext(browser, width, options);
  await page.goto(PANEL);
  await chooseKnowledgeBase(page, width);
  await waitForNotesScreen(page);
  return { context, page };
}

async function fillNote(page: Page, note: NoteContent): Promise<void> {
  await field(page, "Title").fill(note.title);
  await field(page, "Course").fill(note.course);
  await field(page, "Text").fill(note.text);
}

async function addNote(page: Page, note: NoteContent): Promise<void> {
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await fillNote(page, note);
  await button(page, "Save").click();
}

async function deleteRow(page: Page, title: string): Promise<void> {
  await button(rowOf(page, title), "Delete").click();
  await button(page.getByRole("group", { name: "Confirm delete", exact: true }), "Confirm delete").click();
}

async function ownerNoteId(request: APIRequestContext, title: string): Promise<string> {
  const res = await request.fetch(API, { method: "GET", headers: { cookie: await ownerCookie() }, maxRedirects: 0 });
  expect(res.status()).toBe(200);
  const json = (await res.json()) as { notes: { id: string; title: string }[] };
  const found = json.notes.find((note) => note.title === title);
  expect(found, "owner list has " + title).toBeDefined();
  return (found as { id: string }).id;
}

// A copy of `contrastOf` in e2e/cms-panel-shell.spec.ts (it is not exported there).
async function contrastOf(locator: Locator): Promise<number> {
  return locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): [number, number, number, number] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [
        number,
        number,
        number,
        number,
      ];
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg: [number, number, number, number] = [255, 255, 255, 1];
    for (const node of chain.reverse()) bg = over(rgba(getComputedStyle(node).backgroundColor), bg);
    const fg = over(rgba(getComputedStyle(el).color), bg);
    const lum = (c: number[]): number => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

/** Holds every matching search request until `release()` is called; counts them. */
function holdSearchRequests(page: Page, withId: boolean): { release: () => void; seen: () => number; install: () => Promise<void> } {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let count = 0;
  return {
    release: () => release(),
    seen: () => count,
    install: async () => {
      await page.route(
        (url) => url.pathname === SEARCH_API,
        async (route) => {
          const request = route.request();
          const hasId = new URL(request.url()).searchParams.has("id");
          if (request.method() === "POST" && hasId === withId) {
            count += 1;
            await gate;
          }
          await route.continue();
        },
      );
    },
  };
}

test("E2E-01: a saved note becomes Searchable on its own, the summary follows, and the parts are stored", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  const { context, page } = await openKnowledgeBase(browser);

  await addNote(page, N1);
  await expect(button(regionOf(page, "COMP2310"), "Networks week 1")).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible({ timeout: 60_000 });
  await expect(textOf(page, "1 of 1 notes searchable")).toBeVisible({ timeout: 60_000 });
  await expect(textOf(page, "Note saved")).toBeVisible();
  await expect(textOf(page, "Not yet searchable")).toHaveCount(0);

  const html = await page.content();
  expect(html).not.toContain(SEARCH_DIR);
  expect(html).not.toContain("DEEPINFRA");

  const id = await ownerNoteId(request, "Networks week 1");
  const parts = partsOf(id);
  expect(parts).toHaveLength(1);
  const part = parts[0];
  expect(part.ordinal).toBe(0);
  expect(part.headingPath).toBe("Networks week 1");
  expect(part.content).toBe("TCP uses a three-way handshake");
  expect(part.noteHash).toBe(hashOf("Networks week 1", "TCP uses a three-way handshake"));
  expect(part.model).toBe(MODEL);
  expect(part.dimensions).toBe(1024);
  expect(part.noteId).toBe(id);
  expect(part.embedding).toHaveLength(1024);
  expect(part.embedding.every((n) => typeof n === "number" && Number.isFinite(n))).toBe(true);
  await context.close();
});

test("E2E-02: with no key set, the save stands, the note is Not yet searchable, and the owner can read and leave", async ({ browser }) => {
  dbReset();
  searchReset();
  mark("unset");
  const { context, page } = await openKnowledgeBase(browser);

  await addNote(page, N2);
  await expect(alertOf(page, NO_KEY)).toBeVisible();
  await expect(statusOf(page, "Networks week 2", "Not yet searchable")).toBeVisible();
  await expect(textOf(page, "0 of 1 notes searchable")).toBeVisible();

  await button(page, "Networks week 2").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue("UDP has no handshake");
  await button(page, "Cancel").click();
  await button(adminMenu(page), "Projects").click();
  await expect(page.locator('section[aria-label="Projects editor"]')).toBeVisible();
  expect(received()).toEqual([]);
  await context.close();
});

test("E2E-03: with the service unreachable, the save stands, the note is Not yet searchable, and the owner can read and leave", async ({ browser }) => {
  dbReset();
  searchReset();
  mark("down");
  const { context, page } = await openKnowledgeBase(browser);

  await addNote(page, N2);
  await expect(alertOf(page, DOWN)).toBeVisible();
  await expect(statusOf(page, "Networks week 2", "Not yet searchable")).toBeVisible();

  await button(page, "Networks week 2").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Text")).toHaveValue("UDP has no handshake");
  await button(page, "Cancel").click();
  await button(adminMenu(page), "Projects").click();
  await expect(page.locator('section[aria-label="Projects editor"]')).toBeVisible();
  expect(received()).toHaveLength(1);
  await context.close();
});

test("E2E-04: an edited note is never shown Searchable, not while its set-up runs, not after it fails, not after a reload", async ({ browser, request }) => {
  dbReset();
  searchReset();
  const id = await seed(request, N1);
  expect((await setUp(request, id)).json).toEqual({ searchable: true });
  const { context, page } = await openKnowledgeBase(browser);
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();

  mark("down");
  const hold = holdSearchRequests(page, true);
  await hold.install();
  await button(page, "Networks week 1").click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await field(page, "Text").fill("TCP uses a three-way handshake and a four-way close");
  await button(page, "Save").click();

  await expect(h3(page, "Notes")).toBeVisible();
  await expect(statusOf(page, "Networks week 1", "Setting up searching")).toBeVisible();
  await expect(textOf(page, "Searchable")).toHaveCount(0);
  expect(await states(request)).toEqual([{ id, searchable: false }]);

  hold.release();
  await expect(statusOf(page, "Networks week 1", "Not yet searchable")).toBeVisible();
  await expect(alertOf(page, DOWN)).toBeVisible();
  await expect(textOf(page, "0 of 1 notes searchable")).toBeVisible();
  await expect(textOf(page, "Searchable")).toHaveCount(0);

  await button(page, "Networks week 1").click();
  await expect(field(page, "Text")).toHaveValue("TCP uses a three-way handshake and a four-way close");
  const parts = partsOf(id);
  expect(parts).toHaveLength(1);
  expect(parts[0].noteHash).toBe(hashOf("Networks week 1", "TCP uses a three-way handshake"));

  await page.reload();
  await chooseKnowledgeBase(page, 1280);
  await waitForNotesScreen(page);
  await expect(statusOf(page, "Networks week 1", "Not yet searchable")).toBeVisible();
  await expect(textOf(page, "Searchable")).toHaveCount(0);
  await context.close();
});

test("E2E-05: the list shows each note's status and the summary, a delete updates them, and Rebuild searching makes every note Searchable", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  const a = await seed(request, N1);
  expect((await setUp(request, a)).json).toEqual({ searchable: true });
  mark("down");
  const b = await seed(request, N2);
  const o = await seed(request, OLD);
  expect((await setUp(request, b)).json).toEqual({ searchable: false, cause: "unreachable" });
  expect((await setUp(request, o)).json).toEqual({ searchable: false, cause: "unreachable" });
  const { context, page } = await openKnowledgeBase(browser);

  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
  await expect(statusOf(page, "Networks week 2", "Not yet searchable")).toBeVisible();
  await expect(statusOf(page, "Old draft", "Not yet searchable")).toBeVisible();
  await expect(summaryOf(page, 1, 3)).toBeVisible();

  await deleteRow(page, "Old draft");
  await expect(textOf(page, "Note deleted")).toBeVisible();
  await expect(summaryOf(page, 1, 2)).toBeVisible();

  unmark("down");
  await button(page, "Rebuild searching").click();
  await expect(textOf(page, "Searching was rebuilt for 2 notes.")).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
  await expect(statusOf(page, "Networks week 2", "Searchable")).toBeVisible();
  await expect(textOf(page, "Not yet searchable")).toHaveCount(0);
  await expect(summaryOf(page, 2, 2)).toBeVisible();
  expect(partsOf(o)).toEqual([]);
  expect(partsOf(a)).toHaveLength(1);
  expect(partsOf(b)).toHaveLength(1);
  await context.close();
});

test("E2E-06: at 375 px the status, the summary and the button fit and stay readable in both themes", async ({ browser, request }) => {
  dbReset();
  searchReset();
  mark("unset");
  const longTitle = "Q".repeat(120);
  const a = await seed(request, N2);
  const b = await seed(request, { title: longTitle, course: "COMP2310", text: "z" });
  expect((await setUp(request, a)).json).toEqual({ searchable: false, cause: "not-set-up" });
  expect((await setUp(request, b)).json).toEqual({ searchable: false, cause: "not-set-up" });
  const { context, page } = await openKnowledgeBase(browser, 375, { light: true });
  const html = page.locator("html");

  for (const theme of ["light", "dark"] as const) {
    if ((await html.getAttribute("data-theme")) !== theme) {
      await button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
    }
    await expect(html).toHaveAttribute("data-theme", theme);

    const status = statusOf(page, "Networks week 2", "Not yet searchable");
    await expect(status).toBeVisible();
    await expect(summaryOf(page, 0, 2)).toBeVisible();
    await expect(button(page, "Rebuild searching")).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme + ": page width").toBeLessThanOrEqual(375);
    const row = await rowOf(page, "Networks week 2").evaluate((el) => ({ w: el.scrollWidth, cw: el.clientWidth }));
    expect(row.w, theme + ": row scrollWidth").toBeLessThanOrEqual(row.cw);
    const longStatus = rowOf(page, longTitle).getByText("Not yet searchable", { exact: true });
    await expect(longStatus).toBeVisible();
    const right = await longStatus.evaluate((el) => el.getBoundingClientRect().right);
    expect(right, theme + ": long row status right edge").toBeLessThanOrEqual(375);

    expect(await contrastOf(screenOf(page).getByText("Not yet searchable", { exact: true })), theme + ": status").toBeGreaterThanOrEqual(4.5);
    expect(await contrastOf(summaryOf(page, 0, 2)), theme + ": summary").toBeGreaterThanOrEqual(4.5);
    expect(await contrastOf(button(page, "Rebuild searching")), theme + ": button").toBeGreaterThanOrEqual(4.5);
  }
  await context.close();
});

test("E2E-11: with no notes the screen shows only the empty line, with no summary and no button, and again after the last note is deleted", async ({ browser, request }) => {
  dbReset();
  searchReset();
  const { context, page } = await openKnowledgeBase(browser);

  const expectEmpty = async (when: string): Promise<void> => {
    await expect(textOf(page, "No notes yet."), when).toHaveCount(1);
    await expect(button(page, "Rebuild searching"), when).toHaveCount(0);
    await expect(screenOf(page).getByText(/notes searchable/), when).toHaveCount(0);
  };
  await expectEmpty("empty database");

  const id = await seed(request, N1);
  expect((await setUp(request, id)).json).toEqual({ searchable: true });
  await page.reload();
  await chooseKnowledgeBase(page, 1280);
  await waitForNotesScreen(page);
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
  await deleteRow(page, "Networks week 1");
  await expect(textOf(page, "Note deleted")).toBeVisible();
  await expectEmpty("after the delete");
  await context.close();
});

test("E2E-13: Rebuild searching reports an unreachable service, a missing setting and a refused note, and a failed set-up after a save is reported", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  const a = await seed(request, N1);
  expect((await setUp(request, a)).json).toEqual({ searchable: true });
  await seed(request, N2);
  mark("down");
  const { context, page } = await openKnowledgeBase(browser);
  const rebuild = button(page, "Rebuild searching");

  // (a) the service is unreachable
  await rebuild.click();
  await expect(alertOf(page, "Some notes could not be made searchable. The search service could not be reached.")).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
  await expect(statusOf(page, "Networks week 2", "Not yet searchable")).toBeVisible();
  await expect(summaryOf(page, 1, 2)).toBeVisible();
  await expect(rebuild).toBeEnabled();

  // (b) the setting is missing
  unmark("down");
  mark("unset");
  await rebuild.click();
  await expect(alertOf(page, "Some notes could not be made searchable. Searching is not set up yet.")).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
  await expect(statusOf(page, "Networks week 2", "Not yet searchable")).toBeVisible();
  await expect(summaryOf(page, 1, 2)).toBeVisible();

  // (c) one note is refused by the provider, the others are done
  unmark("unset");
  mark("refuse-text", "BLOCKME");
  const r = await seed(request, { title: "Networks week 3", course: "COMP2310", text: "BLOCKME is refused" });
  await page.reload();
  await chooseKnowledgeBase(page, 1280);
  await waitForNotesScreen(page);
  await button(page, "Rebuild searching").click();
  await expect(alertOf(page, "Some notes could not be made searchable. The search service could not be reached.")).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
  await expect(statusOf(page, "Networks week 2", "Searchable")).toBeVisible();
  await expect(statusOf(page, "Networks week 3", "Not yet searchable")).toBeVisible();
  await expect(summaryOf(page, 2, 3)).toBeVisible();
  expect(partsOf(r)).toEqual([]);

  // (d) a save whose set-up is refused
  await addNote(page, { title: "Networks week 4", course: "COMP2310", text: "BLOCKME again" });
  await expect(alertOf(page, DOWN)).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page, "Networks week 4", "Not yet searchable")).toBeVisible();
  await button(page, "Networks week 4").click();
  await expect(field(page, "Text")).toHaveValue("BLOCKME again");
  await context.close();
});

test("E2E-14: a second press during a rebuild does nothing, and the screen recovers when it ends", async ({ browser, request }) => {
  test.setTimeout(120_000);
  dbReset();
  searchReset();
  await seed(request, N1);
  const { context, page } = await openKnowledgeBase(browser);
  const hold = holdSearchRequests(page, false);
  await hold.install();
  const rebuild = button(page, "Rebuild searching");

  await rebuild.click();
  await expect(rebuild).toBeDisabled();
  await expect(textOf(page, "Rebuilding searching…")).toBeVisible();
  await rebuild.click({ force: true });
  await expect.poll(() => hold.seen()).toBe(1);
  expect(hold.seen()).toBe(1);

  hold.release();
  await expect(textOf(page, "Searching was rebuilt for 1 note.")).toBeVisible({ timeout: 60_000 });
  await expect(rebuild).toBeEnabled();
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
  expect(hold.seen()).toBe(1);
  await context.close();
});

test("E2E-23: with only the search tables down the notes cannot be loaded and the owner can leave, and with only searching down a save still stands", async ({ browser, request }) => {
  dbReset();
  searchReset();
  await seed(request, N1);
  searchDown();
  const first = await openKnowledgeBase(browser);
  await expect(alertOf(first.page, LOAD_FAILED)).toBeVisible();
  await expect(button(first.page, "Add note")).toHaveCount(0);
  await button(adminMenu(first.page), "Projects").click();
  await expect(first.page.locator('section[aria-label="Projects editor"]')).toBeVisible();
  await first.context.close();

  searchUp();
  const { context, page } = await openKnowledgeBase(browser);
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await fillNote(page, { title: "Networks week 3", course: "COMP2310", text: "ARP maps addresses" });
  searchDown();
  await button(page, "Save").click();
  await expect(alertOf(page, DOWN)).toBeVisible();
  await expect(statusOf(page, "Networks week 3", "Not yet searchable")).toBeVisible();
  expect(await ownerNoteId(request, "Networks week 3")).not.toBe("");
  await context.close();
});

test("E2E-27: a save that changes only the course leaves the note Searchable, shows the normal notice with no alert, and sends nothing to the provider", async ({ browser, request }) => {
  dbReset();
  searchReset();
  const id = await seed(request, N1);
  expect((await setUp(request, id)).json).toEqual({ searchable: true });
  const { context, page } = await openKnowledgeBase(browser);
  await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
  await expect(summaryOf(page, 1, 1)).toBeVisible();

  // From here the provider is down: any attempt to set the note up again would fail and be counted.
  mark("down");
  try {
    const providerCallsBefore = received().length;
    let searchPosts = 0;
    page.on("request", (req) => {
      if (req.method() === "POST" && new URL(req.url()).pathname === SEARCH_API) searchPosts += 1;
    });

    await button(page, "Networks week 1").click();
    await expect(h3(page, "Edit note")).toBeVisible();
    await field(page, "Course").fill("COMP2311");
    await button(page, "Save").click();

    await expect(h3(page, "Notes")).toBeVisible();
    await expect(button(regionOf(page, "COMP2311"), "Networks week 1")).toBeVisible();
    await expect(textOf(page, "Note saved")).toBeVisible();
    await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
    await expect(textOf(page, "Setting up searching")).toHaveCount(0);
    await expect(summaryOf(page, 1, 1)).toBeVisible();

    // Give a wrongly started set-up time to fail, then check nothing changed and nothing was sent.
    await page.waitForTimeout(1500);
    // Scoped to the editor region: Next.js's route announcer is an empty role=alert on every page.
    await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
    await expect(textOf(page, "Note saved")).toBeVisible();
    await expect(statusOf(page, "Networks week 1", "Searchable")).toBeVisible();
    await expect(textOf(page, "Not yet searchable")).toHaveCount(0);
    await expect(summaryOf(page, 1, 1)).toBeVisible();
    expect(searchPosts, "no set-up request left the browser").toBe(0);
    expect(received().length, "nothing reached the provider").toBe(providerCallsBefore);
    expect(await states(request)).toEqual([{ id, searchable: true }]);
  } finally {
    // Restore the provider so later tests (and other specs in the same run) do not see it down.
    unmark("down");
    await context.close();
  }
});

test("E2E-25: the screen's files stay in their layers, name no secret, no colour value and no server code, and the route is owner-first", () => {
  const CLIENT = [
    "src/lib/admin/noteSearch.ts",
    "src/lib/admin/notesClient.ts",
    "src/app/components/admin/NotesEditor.tsx",
    "src/app/components/admin/notes.module.css",
  ];
  const SERVER = [
    "src/lib/server/noteParts.ts",
    "src/lib/server/noteSearchSql.ts",
    "src/lib/server/noteSearchStore.ts",
    "src/lib/server/embedding.ts",
  ];
  const ROUTE = "src/app/api/admin/study-notes/searching/route.ts";

  const listed = gitGrepFiles("noteSearch|study_note_parts|embedding\\.ts|noteParts|searching/", ["-E"], ["src"]);
  const allowed = ["src/app/api/admin/", "src/app/components/admin/", "src/lib/admin/", "src/lib/server/"];
  for (const file of listed) {
    expect(
      allowed.some((prefix) => file.startsWith(prefix)),
      `${file} sits in an allowed layer`,
    ).toBe(true);
  }
  for (const file of ["src/app/page.tsx", "src/app/layout.tsx", "src/app/rss.xml/route.ts", "src/app/sitemap.ts"]) {
    expect(listed, `${file} is not listed`).not.toContain(file);
  }
  expect(listed.filter((file) => file.startsWith("src/app/blog/")), "nothing under src/app/blog/").toEqual([]);

  const read = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };

  const banned = ["lib/server", "lib/auth", "postgres", "server-only", "deepinfra", "https://", "announcecontentchange", "rgb(", "hsl(", "dark:"];
  const hexColour = /#[0-9a-fA-F]{3,8}\b/;
  for (const file of CLIENT) {
    const text = read(file);
    const lower = text.toLowerCase();
    for (const needle of banned) expect(lower, `${file} does not contain ${needle}`).not.toContain(needle);
    expect(hexColour.test(text), `${file} has no hex colour`).toBe(false);
  }
  expect(read(CLIENT[0]), "noteSearch.ts has no fetch(").not.toContain("fetch(");
  expect(read(CLIENT[1]), "notesClient.ts has fetch(").toContain("fetch(");
  expect(read(CLIENT[2]), "NotesEditor.tsx has no fetch(").not.toContain("fetch(");
  expect(read(CLIENT[2]), "NotesEditor.tsx has no maxLength").not.toContain("maxLength");

  for (const file of SERVER) {
    const text = read(file);
    const firstLine = text.split("\n").find((line) => line.trim() !== "") ?? "";
    expect(firstLine.trim(), `${file} starts with the server-only import`).toBe('import "server-only";');
    if (file === "src/lib/server/embedding.ts") expect(text, `${file} has fetch(`).toContain("fetch(");
    else expect(text, `${file} has no fetch(`).not.toContain("fetch(");
  }

  const route = read(ROUTE);
  expect(route).not.toContain("fetch(");
  expect(route).toContain("getPanelState");
  expect(route).toContain('export const dynamic = "force-dynamic"');
  expect(route).toMatch(/export\s+(?:async\s+)?function\s+GET\b/);
  expect(route).toMatch(/export\s+(?:async\s+)?function\s+POST\b/);
  for (const method of ["PUT", "DELETE", "PATCH"]) {
    expect(route, `route exports no ${method}`).not.toMatch(new RegExp(`export\\s+(?:async\\s+)?(?:function|const)\\s+${method}\\b`));
  }
  expect(route).not.toContain("maxDuration");
  expect(route).not.toContain("preferredRegion");
  const ownerCheck = route.indexOf("getPanelState(");
  const urlRead = route.indexOf("new URL(request.url)");
  expect(ownerCheck, "the route calls getPanelState(").toBeGreaterThanOrEqual(0);
  expect(urlRead, "the route reads the request url").toBeGreaterThanOrEqual(0);
  expect(ownerCheck, "the owner check comes before the url is read").toBeLessThan(urlRead);

  expect(gitGrepFiles('from "postgres"', [], ["src"]), "only database.ts names the database library").toEqual(["src/lib/server/database.ts"]);
});

test("E2E-26: the standing documents say eight settings, name the new route, table and files, and the profile is left for the owner", () => {
  const readDoc = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const claude = readDoc("CLAUDE.md");
  for (const text of [
    "The site reads twelve settings by name",
    "DEEPINFRA_API_KEY",
    "/api/admin/study-notes/searching/",
    "src/app/api/admin/study-notes/searching/route.ts",
    "study_note_parts",
    "src/lib/server/embedding.ts",
  ]) {
    expect(claude, `CLAUDE.md contains ${text}`).toContain(text);
  }
  for (const text of ["The site reads seven settings by name", "nothing sends them outside the site"]) {
    expect(claude, `CLAUDE.md no longer contains ${text}`).not.toContain(text);
  }

  const readme = readDoc("README.md");
  for (const text of ["The site reads twelve settings by name", "DEEPINFRA_API_KEY"]) {
    expect(readme, `README.md contains ${text}`).toContain(text);
  }
  expect(readme, "README.md no longer says seven settings").not.toContain("seven settings");

  const reference = readDoc("Reference.md");
  for (const text of ["DEEPINFRA_API_KEY", "study_note_parts", "embedding.ts", "noteSearchStore.ts"]) {
    expect(reference, `Reference.md contains ${text}`).toContain(text);
  }

  const overview = readDoc("docs/features/OVERVIEW.md");
  for (const text of ["DEEPINFRA_API_KEY", "Qwen/Qwen3-Embedding-8B"]) {
    expect(overview, `OVERVIEW.md contains ${text}`).toContain(text);
  }

  const template = readDoc(".github/pull_request_template.md").split("\n");
  const heading = template.indexOf("## Settings to set in Vercel");
  expect(heading, "the template has the settings heading").toBeGreaterThanOrEqual(0);
  const block: string[] = [];
  for (const line of template.slice(heading + 1)) {
    if (line.startsWith("## ")) break;
    block.push(line);
  }
  const names = [
    "AUTH_SECRET",
    "AUTH_GOOGLE_ID",
    "AUTH_GOOGLE_SECRET",
    "ADMIN_EMAIL",
    "POSTGRES_URL",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "DEEPINFRA_API_KEY",
    "ANTHROPIC_API_KEY",
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "CRON_SECRET",
  ];
  expect(block.filter((line) => line.startsWith("- "))).toEqual(names.map((name) => `- \`${name}\``));
  for (const line of block) expect(line, "no line of the settings block holds =").not.toContain("=");

  const profile = readDoc(".claude/repo-profile.md");
  expect(profile, "the profile still says seven settings").toContain("The site reads seven settings by name");
  expect(profile, "the profile is left for the owner").not.toContain("DEEPINFRA_API_KEY");
});
