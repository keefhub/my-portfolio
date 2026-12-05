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
