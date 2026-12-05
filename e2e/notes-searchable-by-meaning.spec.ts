import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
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
