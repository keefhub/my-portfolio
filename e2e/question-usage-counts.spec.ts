import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { askPanelFiles, askPanelSource } from "./support/askPanelSource";
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file, its sibling usage file, one stand-in search
// directory, one stand-in answer directory and one stand-in storage directory, so every test that uses them starts with
// freshState(). Never run this file in the same command as an older ask spec (e2e/ask-notes-with-sources.spec.ts,
// e2e/ask-within-one-course.spec.ts, e2e/ask-about-blog-posts.spec.ts), which share the same stand-in state.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const STORE_DIR = afterPrefix(process.env.SUPABASE_URL ?? "");
const USAGE_FILE = DB_FILE + ".usage.json";

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const ASK_API = "/api/admin/study-notes/ask/";
const USAGE_API = "/api/admin/study-notes/usage/";
const POSTS_API = "/api/admin/blog-posts/";
const HISTORY_API = "/api/admin/history/study-notes/";

type NoteContent = { title: string; course: string; text: string };
type UsageRow = { day: string; kind: string; uses: number };

const T1 = "2026-12-02T12:00:00.000Z";
const NOTE_RR: NoteContent = {
  title: "Process scheduling",
  course: "Operating Systems",
  text: "Round robin gives each process a time slice of 10 ms",
};
const Q1 = "How long is a round robin time slice?";
const QCAP = "What is the capital of Australia?";
const BUILT_10 = "From your notes: Round robin gives each process a time slice of 10 ms";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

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

// One request context for every API helper of this file.
let api: APIRequestContext;

test.beforeAll(async () => {
  const baseURL = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  api = await playwrightRequest.newContext({ baseURL });
});

test.afterAll(async () => {
  await api.dispose();
});

function mark(dir: string, name: string, content = ""): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
}

function unmark(dir: string, name: string): void {
  fs.rmSync(path.join(dir, name), { force: true });
}

// Removes the database file and its usage file, and empties and recreates the three stand-in directories.
function freshState(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(EMBED_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  expect(STORE_DIR, "the test run sets SUPABASE_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.rmSync(USAGE_FILE, { force: true });
  for (const dir of [EMBED_DIR, ANSWER_DIR, STORE_DIR]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}

function writeDbFile(content: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}

function dbSet(key: string, value: unknown): void {
  writeDbFile({ ...readDbFile(), [key]: value });
}

function dbUnset(key: string): void {
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}

const setClock = (iso: string): void => dbSet("usageNow", iso);
const dbBreak = (): void => dbSet("unreachable", true);
const dbFix = (): void => dbUnset("unreachable");

function seedUsage(rows: unknown[]): void {
  fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true });
  fs.writeFileSync(USAGE_FILE, JSON.stringify({ usage_counts: rows }));
}

function usageRows(): unknown[] {
  if (!fs.existsSync(USAGE_FILE)) return [];
  const parsed = JSON.parse(fs.readFileSync(USAGE_FILE, "utf8")) as { usage_counts?: unknown[] };
  return parsed.usage_counts ?? [];
}

// Leave no switch behind: the markers of both stand-in directories and the flags of the stand-in database.
test.afterEach(() => {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    if (dir === "") continue;
    for (const name of ["unset", "down", "delay-ms", "reply-text", "stop-reason", "refuse-text"]) unmark(dir, name);
  }
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    for (const key of ["unreachable", "searchUnreachable", "usageUnreachable", "usageNow", "usageDelayMs"]) dbUnset(key);
  }
});

type Reply = { status: number; text: string; json: unknown };
type UsageReply = Reply & { headers: Record<string, string> };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function ownerSend(method: string, url: string, data?: unknown): Promise<Reply> {
  const res = await api.fetch(url, {
    method,
    headers: { cookie: await ownerCookie(), ...(data === undefined ? {} : { "content-type": "application/json" }) },
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  const text = await res.text();
  return { status: res.status(), text, json: parseJson(text) };
}

/** The owner `GET` of the usage route; a cookie text replaces the owner's, and null sends none. */
async function usageGet(cookie?: string | null, query = ""): Promise<UsageReply> {
  const headers: Record<string, string> = {};
  if (cookie === undefined) headers.cookie = await ownerCookie();
  else if (cookie !== null) headers.cookie = cookie;
  const res = await api.fetch(USAGE_API + query, { method: "GET", headers, maxRedirects: 0 });
  const text = await res.text();
  return { status: res.status(), text, json: parseJson(text), headers: res.headers() };
}

/** The owner `POST` of one note, then its set-up for searching; returns the note id. */
async function seedNote(note: NoteContent): Promise<string> {
  const saved = await ownerSend("POST", API, { note });
  expect(saved.status, "note save status").toBe(200);
  const id = (saved.json as { id: string }).id;
  expect(id, "note id").toBeTruthy();
  const searching = await ownerSend("POST", SEARCH_API + "?id=" + id);
  expect(searching.status, "set-up status").toBe(200);
  expect(searching.json).toEqual(expect.objectContaining({ searchable: true }));
  return id;
}

/** One request to the ask route with a raw body; `cookie` null sends none. */
async function rawAsk(cookie: string | null, raw: string): Promise<Reply> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie !== null) headers.cookie = cookie;
  const res = await api.fetch(ASK_API, { method: "POST", headers, data: raw, maxRedirects: 0 });
  const text = await res.text();
  return { status: res.status(), text, json: parseJson(text) };
}

const askAll = async (question: string): Promise<Reply> => rawAsk(await ownerCookie(), JSON.stringify({ question }));
const askAbout = async (question: string, course: string): Promise<Reply> =>
  rawAsk(await ownerCookie(), JSON.stringify({ question, course }));

const answeredJson = (id: string): unknown => ({
  status: "answered",
  answer: BUILT_10,
  sources: [{ id, title: "Process scheduling", course: "Operating Systems" }],
});

const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");

function gitGrep(args: string[]): string[] {
  const result = spawnSync("git", ["grep", "--untracked", ...args], { cwd: process.cwd(), encoding: "utf8" });
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .sort();
}

test("E2E-03: the figures are the sums of today and of this UTC month, per kind, from valid rows only, and none before anything is counted", async () => {
  freshState();
  setClock(T1);
  const empty = await usageGet();
  expect(empty.status).toBe(200);
  expect(empty.json).toEqual({ questions: { today: 0, month: 0 }, study: { today: 0, month: 0 } });

  seedUsage([
    { day: "2026-11-30", kind: "question", uses: 11 },
    { day: "2026-12-01", kind: "question", uses: 2 },
    { day: "2026-12-02", kind: "question", uses: 5 },
    { day: "2026-12-03", kind: "question", uses: 7 },
    { day: "2027-01-01", kind: "question", uses: 9 },
    { day: "2026-12-02", kind: "study", uses: 4 },
    { day: "2026-12-01", kind: "study", uses: 6 },
    { day: "2026-12-02", kind: "other", uses: 99 },
    { day: "2026-12-02", kind: "question", uses: -3 },
    { day: "2026-12-02", kind: "question", uses: 1.5 },
    { day: "2026-12-02", kind: "question", uses: "7" },
    { day: "12/02/2026", kind: "question", uses: 100 },
    "junk",
    null,
    42,
  ]);

  const cases: { clock: string; expected: unknown }[] = [
    {
      clock: "2026-12-02T23:59:59.999Z",
      expected: { questions: { today: 5, month: 7 }, study: { today: 4, month: 10 } },
    },
    {
      clock: "2026-12-01T00:00:00.000Z",
      expected: { questions: { today: 2, month: 2 }, study: { today: 6, month: 6 } },
    },
    {
      clock: "2026-12-01T20:00:00-05:00",
      expected: { questions: { today: 5, month: 7 }, study: { today: 4, month: 10 } },
    },
    {
      clock: "2027-01-01T00:00:00.000Z",
      expected: { questions: { today: 9, month: 9 }, study: { today: 0, month: 0 } },
    },
    {
      clock: "2026-11-30T12:00:00.000Z",
      expected: { questions: { today: 11, month: 11 }, study: { today: 0, month: 0 } },
    },
  ];
  for (const one of cases) {
    setClock(one.clock);
    const got = await usageGet();
    expect(got.status, `status at ${one.clock}`).toBe(200);
    expect(got.json, `figures at ${one.clock}`).toEqual(one.expected);
  }
});

test("E2E-05: exactly one count is saved for each answered or not covered question, and none for any other outcome", async () => {
  freshState();
  setClock(T1);
  const id = await seedNote(NOTE_RR);
  const expectUses = (n: number): void => {
    expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: n }]);
  };

  // Counted.
  const first = await askAll(Q1);
  expect(first.status).toBe(200);
  expect(first.json).toEqual(answeredJson(id));
  expectUses(1);

  const second = await askAll(Q1);
  expect(second.status).toBe(200);
  expect(second.json).toEqual(answeredJson(id));
  expectUses(2);

  const notCovered = await askAll(QCAP);
  expect(notCovered.status).toBe(200);
  expect(notCovered.json).toEqual({ status: "not-covered" });
  expectUses(3);

  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  const answerSaysNo = await askAll(Q1);
  unmark(ANSWER_DIR, "reply-text");
  expect(answerSaysNo.status).toBe(200);
  expect(answerSaysNo.json).toEqual({ status: "not-covered" });
  expectUses(4);

  const inCourse = await askAbout(Q1, "Operating Systems");
  expect(inCourse.status).toBe(200);
  expect(inCourse.json).toEqual(answeredJson(id));
  expectUses(5);

  // Not counted.
  const courseEmpty = await askAbout(Q1, "Biology");
  expect(courseEmpty.status).toBe(200);
  expect(courseEmpty.json).toEqual({ status: "course-empty" });
  expectUses(5);

  const failures: { name: string; dir: string; marker: string; content: string }[] = [
    { name: "search service down", dir: EMBED_DIR, marker: "down", content: "1" },
    { name: "answer service down", dir: ANSWER_DIR, marker: "down", content: "1" },
    { name: "answer service unset", dir: ANSWER_DIR, marker: "unset", content: "1" },
    { name: "answer service empty reply", dir: ANSWER_DIR, marker: "reply-text", content: "" },
  ];
  for (const failure of failures) {
    mark(failure.dir, failure.marker, failure.content);
    const failed = await askAll(Q1);
    unmark(failure.dir, failure.marker);
    expect(failed.status, failure.name).toBe(503);
    expect(failed.json, failure.name).toEqual({ error: "unavailable" });
    expectUses(5);
  }

  const owner = await ownerCookie();
  const invalid: string[] = [
    '{"question":"   "}',
    '{"question":5}',
    JSON.stringify({ question: "q".repeat(1001) }),
    '{"question":"What?","course":"  "}',
    "not json",
  ];
  for (const raw of invalid) {
    const refused = await rawAsk(owner, raw);
    expect(refused.status, `invalid body ${raw.slice(0, 30)}`).toBe(400);
    expect(refused.json).toEqual({ error: "invalid" });
    expectUses(5);
  }

  const signedOut = await rawAsk(null, '{"question":"What?"}');
  expect(signedOut.status).toBe(401);
  expectUses(5);
  const stranger = await rawAsk(await otherCookie(), '{"question":"What?"}');
  expect(stranger.status).toBe(403);
  expectUses(5);

  const last = await askAll(Q1);
  expect(last.status).toBe(200);
  expect(last.json).toEqual(answeredJson(id));
  expectUses(6);
});

test("E2E-08: only a count per day and kind is stored, and no question or answer wording is kept anywhere", async () => {
  freshState();
  setClock(T1);
  await seedNote({
    title: "Zorblat locks",
    course: "Operating Systems",
    text: "A zorblat mutex protects the shared run queue",
  });
  const question = "What does a zorblat mutex protect?";
  const answered = await askAll(question);
  expect(answered.status).toBe(200);
  expect((answered.json as { status: string }).status).toBe("answered");
  expect((answered.json as { answer: string }).answer).toBe("From your notes: A zorblat mutex protects the shared run queue");

  const reduced = readDbFile();
  for (const key of ["study_notes", "study_note_parts", "entryHistory", "blog_posts", "post_search_parts"]) delete reduced[key];
  const texts: { where: string; text: string }[] = [{ where: "database file without the note and post keys", text: JSON.stringify(reduced) }];

  const folder = path.dirname(DB_FILE);
  const prefix = path.basename(DB_FILE);
  for (const name of fs.readdirSync(folder)) {
    if (!name.startsWith(prefix) || name === prefix) continue;
    const full = path.join(folder, name);
    if (fs.statSync(full).isFile()) texts.push({ where: name, text: fs.readFileSync(full, "utf8") });
  }
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else texts.push({ where: full, text: fs.readFileSync(full, "utf8") });
    }
  };
  if (fs.existsSync(STORE_DIR)) walk(STORE_DIR);

  for (const one of texts) {
    expect(one.text, `${one.where} holds no question`).not.toContain(question);
    expect(one.text, `${one.where} holds no answer wording`).not.toContain("From your notes");
  }
  expect(fs.existsSync(USAGE_FILE), "the usage file exists").toBe(true);
  expect(JSON.parse(fs.readFileSync(USAGE_FILE, "utf8"))).toEqual({
    usage_counts: [{ day: "2026-12-02", kind: "question", uses: 1 }],
  });
});

test("E2E-09: only the owner reads the figures, and a refusal holds no figure whether or not the database is up", async () => {
  freshState();
  setClock(T1);
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 5 }]);
  const stranger = await otherCookie();

  for (const state of ["up", "down"]) {
    if (state === "down") dbBreak();
    const signedOut = await usageGet(null);
    expect(signedOut.status, `signed out, database ${state}`).toBe(401);
    expect(signedOut.json).toEqual({ error: "not-signed-in" });
    const other = await usageGet(stranger);
    expect(other.status, `another account, database ${state}`).toBe(403);
    expect(other.json).toEqual({ error: "not-allowed" });
    for (const reply of [signedOut, other]) {
      expect(reply.text).not.toContain("today");
      expect(reply.text).not.toContain("month");
      expect(reply.text).not.toContain("5");
    }
  }
  const ownerDown = await usageGet();
  dbFix();
  expect(ownerDown.status).toBe(503);
  expect(ownerDown.json).toEqual({ error: "unavailable" });
});

test("E2E-10: the usage route only reads, is not cached, ignores the query and refuses every other method", async () => {
  freshState();
  setClock(T1);
  seedUsage([
    { day: "2026-12-02", kind: "question", uses: 3 },
    { day: "2026-12-02", kind: "study", uses: 2 },
  ]);
  const before = fs.readFileSync(USAGE_FILE, "utf8");
  const expected = { questions: { today: 3, month: 3 }, study: { today: 2, month: 2 } };

  const plain = await usageGet();
  expect(plain.status).toBe(200);
  expect(plain.headers["cache-control"]).toBe("no-store");
  expect(plain.headers["content-type"]).toContain("application/json");
  expect(plain.json).toEqual(expected);

  const withQuery = await usageGet(undefined, "?kind=study&day=2026-12-01");
  expect(withQuery.status).toBe(200);
  expect(withQuery.json).toEqual(expected);

  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const withBody = await ownerSend(method, USAGE_API, {});
    expect(withBody.status, `${method} with a body`).toBe(405);
    const withoutBody = await ownerSend(method, USAGE_API);
    expect(withoutBody.status, `${method} without a body`).toBe(405);
  }
  expect(fs.readFileSync(USAGE_FILE, "utf8")).toBe(before);
  expect(JSON.parse(fs.readFileSync(USAGE_FILE, "utf8"))).toEqual(JSON.parse(before));
});

test("E2E-15: a count that fails is skipped and a slow one is cut off after a second, and neither changes the answer", async () => {
  test.setTimeout(90000);
  freshState();
  setClock(T1);
  const id = await seedNote(NOTE_RR);

  // (a) the usage storage is down: the answer is the same, nothing is counted.
  dbSet("usageUnreachable", true);
  const withoutCount = await askAll(Q1);
  const fileExistedDuring = fs.existsSync(USAGE_FILE);
  dbUnset("usageUnreachable");
  expect(withoutCount.status).toBe(200);
  expect(withoutCount.json).toEqual(answeredJson(id));
  expect(fileExistedDuring, "nothing was counted").toBe(false);
  const withCount = await askAll(Q1);
  expect(withCount.status).toBe(200);
  expect(withCount.json).toEqual(answeredJson(id));
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: 1 }]);

  // (b) the write is slow: the answer waits one second at most, and the write still lands later.
  dbSet("usageDelayMs", 6000);
  let reached = false;
  try {
    const t0 = Date.now();
    const slow = await askAll(Q1);
    const elapsed = Date.now() - t0;
    const rowsAtOnce = usageRows();
    expect(slow.status).toBe(200);
    expect(slow.json).toEqual(answeredJson(id));
    expect(elapsed, "the count is cut off after a second").toBeLessThan(4000);
    expect(rowsAtOnce).not.toEqual([{ day: "2026-12-02", kind: "question", uses: 2 }]);
  } finally {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const rows = usageRows() as UsageRow[];
      if (rows.length === 1 && rows[0].uses === 2) {
        reached = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    dbUnset("usageDelayMs");
  }
  expect(reached, "a write past its cap still lands").toBe(true);
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: 2 }]);
});

test("E2E-16: five questions at once are all counted", async () => {
  freshState();
  setClock(T1);
  const id = await seedNote(NOTE_RR);
  const replies = await Promise.all([askAll(Q1), askAll(Q1), askAll(Q1), askAll(Q1), askAll(Q1)]);
  for (const reply of replies) {
    expect(reply.status).toBe(200);
    expect(reply.json).toEqual(answeredJson(id));
  }
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: 5 }]);
  const figures = await usageGet();
  expect(figures.json).toEqual({ questions: { today: 5, month: 5 }, study: { today: 0, month: 0 } });
});

test("E2E-17: saving, restoring or deleting notes and posts never changes a count", async () => {
  freshState();
  setClock(T1);
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 2 }]);
  const unchanged = async (what: string): Promise<void> => {
    expect(usageRows(), `rows after ${what}`).toEqual([{ day: "2026-12-02", kind: "question", uses: 2 }]);
    const figures = await usageGet();
    expect(figures.json, `figures after ${what}`).toEqual({
      questions: { today: 2, month: 2 },
      study: { today: 0, month: 0 },
    });
  };
  const ok = async (what: string, reply: Reply): Promise<Reply> => {
    expect(reply.status, what).toBe(200);
    await unchanged(what);
    return reply;
  };

  const saved = await ok("note save", await ownerSend("POST", API, { note: NOTE_RR }));
  const id = (saved.json as { id: string }).id;
  expect(id, "note id").toBeTruthy();
  await ok("note set-up", await ownerSend("POST", SEARCH_API + "?id=" + id));
  await ok("note read", await ownerSend("GET", API + "?id=" + id));
  await ok(
    "note edit",
    await ownerSend("PUT", API + "?id=" + id, {
      note: {
        title: "Process scheduling v2",
        course: "Operating Systems",
        text: "Round robin gives each process a time slice of 20 ms",
      },
    }),
  );
  const history = await ok("history list", await ownerSend("GET", HISTORY_API + "?id=" + id));
  const versions = (history.json as { versions: { id: string; current: boolean }[] }).versions;
  const older = versions.find((version) => !version.current);
  expect(older, "an older saved version").toBeDefined();
  await ok("note restore", await ownerSend("POST", HISTORY_API, { id, versionId: (older as { id: string }).id }));
  await ok("note delete", await ownerSend("DELETE", API + "?id=" + id));

  const post = {
    title: "Usage post",
    excerpt: "Excerpt",
    date: "2026-03-01",
    slug: "usage-post",
    tags: [] as string[],
    draft: true,
    featured: false,
    coverImage: "",
    coverAlt: "",
    body: "A post body",
  };
  await ok("post save", await ownerSend("POST", POSTS_API, { content: post }));
  await ok(
    "post edit",
    await ownerSend("PUT", POSTS_API + "?id=usage-post", { content: { ...post, body: "A post body, edited" } }),
  );
  await ok("post delete", await ownerSend("DELETE", POSTS_API + "?id=usage-post"));
});

test("E2E-18: a count past ten billion is kept and added to exactly", async () => {
  freshState();
  setClock(T1);
  const id = await seedNote(NOTE_RR);
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 12345678901 }]);
  const before = await usageGet();
  expect(before.json).toEqual({
    questions: { today: 12345678901, month: 12345678901 },
    study: { today: 0, month: 0 },
  });
  const answered = await askAll(Q1);
  expect(answered.status).toBe(200);
  expect(answered.json).toEqual(answeredJson(id));
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: 12345678902 }]);
  const after = await usageGet();
  expect(after.json).toEqual({
    questions: { today: 12345678902, month: 12345678902 },
    study: { today: 0, month: 0 },
  });
});

test("E2E-19: the real clock counts on the UTC day, never a local one", async () => {
  freshState();
  await seedNote(NOTE_RR);
  const utc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
  const before = Date.now();
  const answered = await askAll(Q1);
  const after = Date.now();
  expect((answered.json as { status: string }).status).toBe("answered");
  const rows = usageRows() as UsageRow[];
  expect(rows).toHaveLength(1);
  expect(rows[0].kind).toBe("question");
  expect(rows[0].uses).toBe(1);
  expect([utc(before), utc(after)]).toContain(rows[0].day);
  const figures = await usageGet();
  expect(figures.status).toBe(200);
  const json = figures.json as Record<string, Record<string, number>>;
  for (const group of ["questions", "study"]) {
    for (const key of ["today", "month"]) {
      expect(Number.isInteger(json[group][key]), `${group}.${key} is a whole number`).toBe(true);
      expect(json[group][key], `${group}.${key} is not negative`).toBeGreaterThanOrEqual(0);
    }
  }
});

test("E2E-20: the usage code sits in the named files, with the owner check first and nothing else reaching the table", async () => {
  const sql = read("src/lib/server/usageSql.ts");
  expect(sql.trimStart().startsWith('import "server-only";')).toBe(true);
  for (const needed of ["export const USAGE_SCHEMA_STATEMENTS", "export const USAGE_RECORD_SQL", "export const USAGE_READ_SQL"]) {
    expect(sql, `usageSql.ts holds ${needed}`).toContain(needed);
  }
  for (const forbidden of ["current_date", "now()", "references", "foreign key"]) {
    expect(sql, `usageSql.ts holds no ${forbidden}`).not.toContain(forbidden);
  }

  const store = read("src/lib/server/usageStore.ts");
  expect(store.trimStart().startsWith('import "server-only";')).toBe(true);
  expect(store).toMatch(/export\s+(?:async\s+)?function\s+recordUse\b/);
  expect(store).toMatch(/export\s+(?:async\s+)?function\s+readUsage\b/);
  for (const forbidden of ["fetch(", "process.env", "console.", "maxDuration", "localStorage"]) {
    expect(store, `usageStore.ts holds no ${forbidden}`).not.toContain(forbidden);
  }
  for (const forbidden of ["anthropic", "deepinfra"]) {
    expect(store.toLowerCase(), `usageStore.ts names no ${forbidden}`).not.toContain(forbidden);
  }

  const ask = read("src/lib/server/askStore.ts");
  expect(ask.trimStart().startsWith('import "server-only";')).toBe(true);
  expect(ask.split("await recordUse(").length - 1, "askStore.ts counts in one place").toBe(1);
  for (const needed of ["readyPostSearch(", "courseKey(", "checkCourse(", "noteIds", "course-empty"]) {
    expect(ask, `askStore.ts holds ${needed}`).toContain(needed);
  }
  for (const forbidden of ["fetch(", "process.env", "console.", "writeFile", "appendFile", "Anthropic"]) {
    expect(ask, `askStore.ts holds no ${forbidden}`).not.toContain(forbidden);
  }

  const route = read("src/app/api/admin/study-notes/usage/route.ts");
  expect(route).toContain('export const dynamic = "force-dynamic"');
  expect(route).toMatch(/export\s+async\s+function\s+GET\b/);
  expect(route.indexOf("getPanelState(")).toBeGreaterThan(-1);
  expect(route.indexOf("readUsage(")).toBeGreaterThan(-1);
  expect(route.indexOf("getPanelState(")).toBeLessThan(route.indexOf("readUsage("));
  for (const forbidden of ["POST", "PUT", "PATCH", "DELETE", "request.json", "fetch(", "console.", "maxDuration", "preferredRegion", "cookies(", "headers("]) {
    expect(route, `the usage route holds no ${forbidden}`).not.toContain(forbidden);
  }

  const askRoute = read("src/app/api/admin/study-notes/ask/route.ts");
  expect(askRoute).toMatch(/export\s+(?:async\s+)?function\s+POST\b/);
  expect(askRoute.indexOf("getPanelState(")).toBeGreaterThan(-1);
  expect(askRoute.indexOf("getPanelState(")).toBeLessThan(askRoute.indexOf("request.json("));
  for (const forbidden of ["GET", "PUT", "PATCH", "DELETE"]) {
    expect(askRoute, `the ask route holds no ${forbidden}`).not.toContain(forbidden);
  }

  const database = read("src/lib/server/database.ts");
  const from = database.indexOf("async function ensureSchema");
  const to = database.indexOf("async function run<T>");
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  const schemaPart = database.slice(from, to);
  for (const forbidden of ["USAGE_", "usage_counts"]) {
    expect(schemaPart, `ensureSchema holds no ${forbidden}`).not.toContain(forbidden);
  }
  const importMatch = /import\s*\{[^}]*USAGE_SCHEMA_STATEMENTS[^}]*\}\s*from\s*"@\/lib\/server\/usageSql"/.exec(database);
  expect(importMatch, "database.ts imports USAGE_SCHEMA_STATEMENTS from usageSql").not.toBeNull();
  expect((importMatch as RegExpExecArray).index).toBeLessThan(from);
  const uses: number[] = [];
  for (let at = database.indexOf("USAGE_SCHEMA_STATEMENTS"); at !== -1; at = database.indexOf("USAGE_SCHEMA_STATEMENTS", at + 1)) uses.push(at);
  expect(uses.length).toBeGreaterThan(1);
  for (const at of uses.slice(1)) expect(at, "USAGE_SCHEMA_STATEMENTS is used after run<T>").toBeGreaterThan(to);
  for (const needed of ["usageUnreachable", "usageNow", "usageDelayMs", ".usage.json"]) {
    expect(database, `database.ts holds ${needed}`).toContain(needed);
  }

  expect(gitGrep(["-l", "usage_counts", "--", "src"])).toEqual(["src/lib/server/database.ts", "src/lib/server/usageSql.ts"]);
});

test("E2E-21: one new migration creates the counts table, safe to run twice, with no link to notes or posts", async () => {
  const dir = path.join(process.cwd(), "supabase/migrations");
  const names = fs.readdirSync(dir);
  const file = "20261206020000_usage_counts.sql";
  expect(names.filter((name) => name === file)).toHaveLength(1);
  expect(file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
  expect(file > "20261206010000_post_search_parts.sql").toBe(true);
  for (const suffix of ["_note_search_parts.sql", "_post_search_parts.sql", "_study_notes.sql"]) {
    expect(file.endsWith(suffix), `the name does not end with ${suffix}`).toBe(false);
  }

  const migration = fs.readFileSync(path.join(dir, file), "utf8");
  const code = migration
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  const lower = code.toLowerCase();
  for (const forbidden of ["references", "foreign key", "drop", "delete", "create index", "create extension", "blog_posts", "study_notes"]) {
    expect(lower, `the migration holds no ${forbidden}`).not.toContain(forbidden);
  }

  const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
  const trimmed = code.trim();
  expect(trimmed.endsWith(";"), "every statement ends with a semicolon").toBe(true);
  const parts = trimmed.split(";");
  expect(parts.pop()?.trim(), "nothing follows the last semicolon").toBe("");
  const statements = parts.map(collapse);
  expect(statements).toHaveLength(2);

  const sqlText = read("src/lib/server/usageSql.ts");
  const start = sqlText.indexOf("create table if not exists usage_counts");
  expect(start).toBeGreaterThan(-1);
  const end = sqlText.slice(start).search(/["'`]/);
  expect(end).toBeGreaterThan(-1);
  const createStatement = collapse(sqlText.slice(start, start + end));
  expect(statements[0]).toBe(createStatement);
  expect(statements[1]).toBe("alter table usage_counts enable row level security");
  expect(sqlText).toContain("alter table usage_counts enable row level security");

  const workflow = read(".github/workflows/database.yml");
  expect(workflow).toContain("pgvector/pgvector:pg17");
});

// ---------------------------------------------------------------------------------------------------------------
// Step 2: the browser reads the figures and the Knowledge base section shows them.
// ---------------------------------------------------------------------------------------------------------------

const PANEL = "/bright-warm-greenhouse/";
const Q2 = "What does round robin give each process?";
const NOT_COVERED = "Your notes do not cover this question.";
const UNAVAILABLE = "Answers are not available right now. Your notes are saved.";
const LOAD_FAILED = "Usage could not be loaded.";

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const sectionsNav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');
const questionBox = (page: Page): Locator => askScreen(page).getByRole("textbox", { name: "Your question", exact: true });
const askButton = (page: Page): Locator => button(askScreen(page), "Ask");
// The newest turn's answer (the chat can hold several turns).
const answerRegion = (page: Page): Locator => askScreen(page).getByRole("region", { name: "Answer", exact: true }).last();
const screenAlert = (page: Page): Locator => askScreen(page).getByRole("alert");
const usageRegion = (page: Page): Locator => page.getByRole("region", { name: "Usage", exact: true });
const figure = (page: Page, text: string): Locator => usageRegion(page).getByText(text, { exact: true });

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerPage(
  browser: Browser,
  width = 1280,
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
  await page.goto(PANEL);
  return { context, page };
}

// From the loaded panel open "Knowledge base" (the side menu on a desktop, the Menu sheet on a phone). The Notes area is the default.
async function openKnowledgeBase(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 768) {
    await button(sectionsNav(page), "Knowledge base").click();
  } else {
    await button(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
    await button(page.getByRole("dialog", { name: "All sections" }), "Knowledge base").click();
  }
  await expect(areasGroup(page)).toBeVisible();
}

// Presses Ask in the group of areas; nothing else (openKnowledgeBase ran before).
async function openAsk(page: Page): Promise<void> {
  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
}

async function typeAndAsk(page: Page, question: string): Promise<void> {
  await questionBox(page).fill(question);
  await askButton(page).click();
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  if (theme === "dark") await expect(html).toHaveAttribute("data-theme", "dark");
  else await expect.poll(async () => (await html.getAttribute("data-theme")) ?? "light").toBe("light");
}

const questionUses = (): number => {
  const rows = usageRows() as UsageRow[];
  const one = rows.find((row) => row.kind === "question");
  return one === undefined ? 0 : one.uses;
};

test("E2E-01: the four figures start at zero, follow each answered question without a reload, and are the same after a reload", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);

  // (1) Before any question.
  await expect(figure(page, "Questions today (UTC): 0")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 0")).toBeVisible();
  await expect(figure(page, "Study requests today (UTC): 0")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 0")).toBeVisible();

  // (2) Three questions, the first and the third worded alike.
  await openAsk(page);
  const questions = [Q1, Q2, Q1];
  for (let n = 1; n <= questions.length; n++) {
    await typeAndAsk(page, questions[n - 1]);
    await expect.poll(questionUses, { timeout: 5000, intervals: [100] }).toBe(n);
    await expect(questionBox(page)).toHaveValue("", { timeout: 5000 });
    await expect(answerRegion(page), `answer ${n}`).toContainText(BUILT_10);
  }

  // (3) No reload.
  await expect(figure(page, "Questions today (UTC): 3")).toBeVisible({ timeout: 5000 });
  await expect(figure(page, "Questions this month (UTC): 3")).toBeVisible({ timeout: 5000 });
  await expect(figure(page, "Study requests today (UTC): 0")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 0")).toBeVisible();

  // (4) After a reload.
  await page.reload();
  await openKnowledgeBase(page);
  await expect(figure(page, "Questions today (UTC): 3")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 3")).toBeVisible();
  await expect(figure(page, "Study requests today (UTC): 0")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 0")).toBeVisible();
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: 3 }]);
  await context.close();
});

test("E2E-02: today and this month add up the right days, and a day of last month or of another day is left out", async ({ browser }) => {
  freshState();
  setClock("2026-12-02T09:30:00.000Z");
  const examples: [number, number, number, number, number][] = [
    [0, 0, 0, 0, 0],
    [4, 0, 0, 0, 0],
    [0, 3, 0, 0, 3],
    [4, 3, 2, 2, 5],
  ];
  for (const [nov30, dec1, dec2, today, month] of examples) {
    const rows: UsageRow[] = [];
    if (nov30 > 0) rows.push({ day: "2026-11-30", kind: "question", uses: nov30 });
    if (dec1 > 0) rows.push({ day: "2026-12-01", kind: "question", uses: dec1 });
    if (dec2 > 0) rows.push({ day: "2026-12-02", kind: "question", uses: dec2 });
    seedUsage(rows);
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    const name = `example ${nov30}/${dec1}/${dec2}`;
    await expect(figure(page, `Questions today (UTC): ${today}`), `today (${name})`).toBeVisible();
    await expect(figure(page, `Questions this month (UTC): ${month}`), `month (${name})`).toBeVisible();
    await expect(figure(page, "Study requests today (UTC): 0"), `study today (${name})`).toBeVisible();
    await expect(figure(page, "Study requests this month (UTC): 0"), `study month (${name})`).toBeVisible();
    await context.close();
  }
});

test("E2E-04: a counted question moves the figure by one, and an answer that fails moves nothing, even after the count's one second cap", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  const cases: { name: string; question: string; marker?: string }[] = [
    { name: "a: covered", question: Q1 },
    { name: "b: not covered", question: QCAP },
    { name: "c: answer service down", question: Q1, marker: "down" },
    { name: "d: answer key missing", question: Q1, marker: "unset" },
  ];
  for (const one of cases) {
    seedUsage([{ day: "2026-12-02", kind: "question", uses: 2 }]);
    unmark(ANSWER_DIR, "down");
    unmark(ANSWER_DIR, "unset");
    if (one.marker !== undefined) mark(ANSWER_DIR, one.marker, "1");
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await expect(figure(page, "Questions today (UTC): 2"), `before (${one.name})`).toBeVisible();
    await openAsk(page);
    await typeAndAsk(page, one.question);

    if (one.name.startsWith("a")) {
      await expect(answerRegion(page), `answer (${one.name})`).toContainText(BUILT_10, { timeout: 5000 });
      const sources = askScreen(page).getByRole("list", { name: "Sources", exact: true });
      await expect(sources.getByRole("listitem"), `one source (${one.name})`).toHaveCount(1);
      await expect(sources, `source title (${one.name})`).toContainText("Process scheduling");
      await expect(figure(page, "Questions today (UTC): 3"), `figure (${one.name})`).toBeVisible({ timeout: 5000 });
    } else if (one.name.startsWith("b")) {
      await expect(askScreen(page).getByText(NOT_COVERED, { exact: true }), `not covered (${one.name})`).toBeVisible({ timeout: 5000 });
      await expect(askScreen(page).getByRole("heading", { name: "Sources" }), `no sources (${one.name})`).toHaveCount(0);
      await expect(figure(page, "Questions today (UTC): 3"), `figure (${one.name})`).toBeVisible({ timeout: 5000 });
    } else {
      await expect(screenAlert(page), `alert (${one.name})`).toHaveText(UNAVAILABLE, { timeout: 5000 });
      await expect(answerRegion(page), `no answer (${one.name})`).toBeHidden();
      await page.waitForTimeout(1500);
      await expect(figure(page, "Questions today (UTC): 2"), `figure (${one.name})`).toBeVisible();
      expect(usageRows(), `rows (${one.name})`).toEqual([{ day: "2026-12-02", kind: "question", uses: 2 }]);
    }
    await context.close();
  }
});

test("E2E-06: question figures and study figures are kept apart, and a question moves only the question figures", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  const seeded: UsageRow[] = [
    { day: "2026-12-01", kind: "question", uses: 1 },
    { day: "2026-12-02", kind: "question", uses: 2 },
    { day: "2026-12-02", kind: "study", uses: 4 },
    { day: "2026-12-01", kind: "study", uses: 6 },
  ];
  seedUsage(seeded);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);

  await expect(figure(page, "Questions today (UTC): 2")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 3")).toBeVisible();
  await expect(figure(page, "Study requests today (UTC): 4")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 10")).toBeVisible();
  const paragraphs = usageRegion(page).locator("p");
  await expect(paragraphs).toHaveCount(2);
  const first = paragraphs.nth(0);
  const second = paragraphs.nth(1);
  await expect(first.getByText("Questions today (UTC): 2", { exact: true })).toBeVisible();
  await expect(first.getByText("Questions this month (UTC): 3", { exact: true })).toBeVisible();
  await expect(first).not.toContainText("Study");
  await expect(second.getByText("Study requests today (UTC): 4", { exact: true })).toBeVisible();
  await expect(second.getByText("Study requests this month (UTC): 10", { exact: true })).toBeVisible();
  await expect(second).not.toContainText("Questions");

  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toContainText(BUILT_10, { timeout: 5000 });
  await expect(figure(page, "Questions today (UTC): 3")).toBeVisible({ timeout: 5000 });
  await expect(figure(page, "Questions this month (UTC): 4")).toBeVisible({ timeout: 5000 });
  await expect(figure(page, "Study requests today (UTC): 4")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 10")).toBeVisible();
  const rows = usageRows() as UsageRow[];
  const study = rows.filter((row) => row.kind === "study");
  expect(study).toHaveLength(2);
  expect(study).toEqual(expect.arrayContaining([seeded[2], seeded[3]]));
  await context.close();
});

test("E2E-07: figures that cannot be read show one alert and no figure, the rest of the section still works, and the counts come back when readable", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 5 }]);
  dbSet("usageUnreachable", true);

  const direct = await usageGet();
  expect(direct.status).toBe(503);
  expect(direct.json).toEqual({ error: "unavailable" });

  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  const alert = usageRegion(page).getByRole("alert");
  await expect(alert).toHaveText(LOAD_FAILED);
  await expect(figure(page, "Questions today (UTC): 0")).toHaveCount(0);
  await expect(figure(page, "Study requests today (UTC): 0")).toHaveCount(0);
  await expect(figure(page, "Questions today (UTC): 5")).toHaveCount(0);

  await expect(page.getByText("Process scheduling").first()).toBeVisible();
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toContainText(BUILT_10, { timeout: 5000 });
  await expect(usageRegion(page).getByRole("alert")).toHaveText(LOAD_FAILED);
  await expect(figure(page, "Questions today (UTC): 0")).toHaveCount(0);

  dbUnset("usageUnreachable");
  await page.reload();
  await openKnowledgeBase(page);
  await expect(figure(page, "Questions today (UTC): 5")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 5")).toBeVisible();
  await expect(figure(page, "Study requests today (UTC): 0")).toBeVisible();
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: 5 }]);
  await context.close();
});

test("E2E-11: the figures fit a 375 px screen, a ten digit count included, stay readable in both themes", async ({ browser }) => {
  freshState();
  setClock(T1);
  seedUsage([
    { day: "2026-12-02", kind: "question", uses: 2 },
    { day: "2026-12-02", kind: "study", uses: 12345678901 },
  ]);
  const texts = [
    "Questions today (UTC): 2",
    "Questions this month (UTC): 2",
    "Study requests today (UTC): 12345678901",
    "Study requests this month (UTC): 12345678901",
  ];
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await ownerPage(browser, 375, { light: true });
    await openKnowledgeBase(page);
    await setTheme(page, theme);
    for (const text of texts) await expect(figure(page, text), `${text} (${theme})`).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width (${theme})`).toBeLessThanOrEqual(375);
    const measured = await page.evaluate((figureTexts) => {
      const region = document.querySelector('[aria-label="Usage"]');
      if (region === null) return null;
      const box = region.getBoundingClientRect();
      const toRgb = (css: string): [number, number, number] => {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const ctx = canvas.getContext("2d");
        if (ctx === null) return [0, 0, 0];
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      const luminance = ([r, g, b]: [number, number, number]): number => {
        const lin = (v: number): number => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      };
      const spans = Array.from(region.querySelectorAll("span")).filter((el) => figureTexts.includes(el.textContent ?? ""));
      return {
        regionScroll: region.scrollWidth,
        regionClient: region.clientWidth,
        spans: spans.map((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          let background = "rgb(255, 255, 255)";
          for (let node: Element | null = el.parentElement; node !== null; node = node.parentElement) {
            const value = getComputedStyle(node).backgroundColor;
            if (value !== "rgba(0, 0, 0, 0)" && value !== "transparent") {
              background = value;
              break;
            }
          }
          const a = luminance(toRgb(style.color));
          const c = luminance(toRgb(background));
          return {
            text: el.textContent ?? "",
            x: rect.x,
            right: rect.x + rect.width,
            insideRegion: rect.x >= box.x - 0.5 && rect.x + rect.width <= box.x + box.width + 0.5,
            fontSize: parseFloat(style.fontSize),
            ratio: (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05),
          };
        }),
      };
    }, texts);
    expect(measured, `the usage region exists (${theme})`).not.toBeNull();
    const m = measured as NonNullable<typeof measured>;
    expect(m.regionScroll, `the region does not overflow (${theme})`).toBeLessThanOrEqual(m.regionClient);
    expect(m.spans.map((span) => span.text).sort(), `the four figure spans (${theme})`).toEqual([...texts].sort());
    for (const span of m.spans) {
      expect(span.x, `${span.text} left edge (${theme})`).toBeGreaterThanOrEqual(0);
      expect(span.right, `${span.text} right edge (${theme})`).toBeLessThanOrEqual(375);
      expect(span.insideRegion, `${span.text} inside the region (${theme})`).toBe(true);
      expect(span.fontSize, `${span.text} font size (${theme})`).toBeGreaterThanOrEqual(14);
      expect(span.ratio, `${span.text} contrast (${theme})`).toBeGreaterThanOrEqual(4.5);
    }
    expect((await page.locator("html").getAttribute("data-theme")) ?? "light", `theme (${theme})`).toBe(theme);
    await context.close();
  }
});

test("E2E-12: the usage line is above the areas in Notes and in Ask, and the figure moves after an answer without a reload", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);

  const above = async (where: string): Promise<void> => {
    await expect(usageRegion(page), `visible in ${where}`).toBeVisible();
    const region = await usageRegion(page).boundingBox();
    const group = await areasGroup(page).boundingBox();
    expect(region, `region box (${where})`).not.toBeNull();
    expect(group, `group box (${where})`).not.toBeNull();
    expect((region as { y: number }).y, `region above the areas (${where})`).toBeLessThan((group as { y: number }).y);
  };
  await above("Notes");
  await expect(figure(page, "Questions today (UTC): 0")).toBeVisible();
  await openAsk(page);
  await above("Ask");
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toContainText(BUILT_10, { timeout: 5000 });
  await expect(figure(page, "Questions today (UTC): 1")).toBeVisible({ timeout: 5000 });

  await button(areasGroup(page), "Notes").click();
  await above("Notes again");
  await expect(figure(page, "Questions today (UTC): 1")).toBeVisible();
  await expect(usageRegion(page).getByRole("alert")).toHaveCount(0);
  await context.close();
});

test("E2E-13: a lost ask request leaves the figures as they were and reads them no more", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 2 }]);
  const { context, page } = await ownerPage(browser);
  let reads = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/api/admin/study-notes/usage/")) reads += 1;
  });
  await openKnowledgeBase(page);
  await expect(figure(page, "Questions today (UTC): 2")).toBeVisible();
  await openAsk(page);
  await page.route("**/api/admin/study-notes/ask/", (route) => route.abort());
  await typeAndAsk(page, Q1);

  await expect(screenAlert(page)).toHaveText(UNAVAILABLE, { timeout: 5000 });
  await page.waitForTimeout(500);
  await expect(figure(page, "Questions today (UTC): 2")).toBeVisible();
  expect(reads, "the usage route was read once, when the section opened").toBe(1);
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: 2 }]);
  await context.close();
});

test("E2E-14: an answer that arrives after the owner left the Ask area still moves the figure", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  mark(EMBED_DIR, "delay-ms", "1500");
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await button(areasGroup(page), "Notes").click();

  await expect(askScreen(page)).toBeHidden();
  await expect(figure(page, "Questions today (UTC): 1")).toBeVisible({ timeout: 8000 });
  await expect(figure(page, "Questions this month (UTC): 1")).toBeVisible({ timeout: 8000 });
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "question", uses: 1 }]);
  await context.close();
});

test("E2E-22: the new browser files stay client-safe and token-styled, and the section and Ask panel hold the wiring and every older pinned name", async () => {
  const files = [
    "src/lib/admin/usage.ts",
    "src/lib/admin/usageClient.ts",
    "src/app/components/admin/UsageLine.tsx",
    "src/app/components/admin/KnowledgeBase.tsx",
    ...askPanelFiles().map((part) => part.file),
  ];
  const text: Record<string, string> = {};
  for (const file of files) {
    expect(fs.existsSync(path.join(process.cwd(), file)), `${file} exists`).toBe(true);
    text[file] = read(file);
  }
  for (const file of files) {
    const content = text[file];
    for (const forbidden of ["lib/server", "server-only", "process.env", "console.", "localStorage", "dangerouslySetInnerHTML", "https://", "dark:", "rgb(", "hsl("]) {
      expect(content, `${file} holds no ${forbidden}`).not.toContain(forbidden);
    }
    expect(content, `${file} holds no hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    for (const name of ["anthropic", "deepinfra"]) {
      expect(content.toLowerCase(), `${file} names no ${name}`).not.toContain(name);
    }
  }

  const usage = text["src/lib/admin/usage.ts"];
  for (const needed of [
    "Questions today (UTC)",
    "Questions this month (UTC)",
    "Study requests today (UTC)",
    "Study requests this month (UTC)",
    "Usage could not be loaded.",
    "Loading usage…",
  ]) {
    expect(usage, `usage.ts holds ${needed}`).toContain(needed);
  }
  expect(usage, "usage.ts has no fetch(").not.toContain("fetch(");

  const client = text["src/lib/admin/usageClient.ts"];
  for (const needed of ["/api/admin/study-notes/usage/", 'cache: "no-store"', "AbortSignal.timeout(12000)"]) {
    expect(client, `usageClient.ts holds ${needed}`).toContain(needed);
  }

  const line = text["src/app/components/admin/UsageLine.tsx"];
  expect(line.trimStart().startsWith('"use client";'), "UsageLine.tsx starts with use client").toBe(true);
  for (const needed of ['aria-label="Usage"', "var(--foreground)", "overflowWrap", "Notice"]) {
    expect(line, `UsageLine.tsx holds ${needed}`).toContain(needed);
  }
  for (const forbidden of ["minHeight", "fetch("]) {
    expect(line, `UsageLine.tsx holds no ${forbidden}`).not.toContain(forbidden);
  }

  const section = text["src/app/components/admin/KnowledgeBase.tsx"];
  expect(section).toContain("<UsageLine");
  expect(section).toContain("onAnswered");
  expect(section).not.toContain("fetch(");
  expect(section.indexOf("<UsageLine"), "the usage line comes before the areas group").toBeLessThan(section.indexOf('aria-label="Knowledge base areas"'));

  const ask = askPanelSource();
  expect(ask).toContain("onAnswered");
  for (const pinned of ["<fieldset", "<legend", 'type="checkbox"', "createHttpNotesStore", "groupNotes", "askedAboutLine", "courseEmptyMessage", "onOpenPost"]) {
    expect(ask, `AskPanel.tsx holds ${pinned}`).toContain(pinned);
  }
  for (const forbidden of ["<select", "maxLength"]) {
    for (const part of askPanelFiles()) expect(part.text, `${part.file} holds no ${forbidden}`).not.toContain(forbidden);
  }
});

test("E2E-23: the standing docs describe the usage route, the count and the usage line without a banned phrase or a setting value", async () => {
  const claude = read("CLAUDE.md");
  const reference = read("Reference.md");

  const routeLines = claude
    .split("\n")
    .filter((line) => line.includes("/api/admin/study-notes/usage/") && line.includes("src/app/api/admin/study-notes/usage/route.ts"));
  expect(routeLines.length, "CLAUDE.md holds a Routes line with the usage address and its route file").toBeGreaterThanOrEqual(1);
  expect(
    routeLines.some((line) => line.includes("GET only") && line.includes("owner check")),
    "the usage Routes line holds GET only and owner check",
  ).toBe(true);

  const storageStart = claude.indexOf("**Content storage.**");
  expect(storageStart, "CLAUDE.md holds the Content storage paragraph").toBeGreaterThanOrEqual(0);
  const storageEnd = claude.indexOf("\n\n", storageStart);
  const storage = claude.slice(storageStart, storageEnd === -1 ? undefined : storageEnd);
  for (const needed of ["usage_counts", "never fails an answer"]) {
    expect(storage, `the Content storage paragraph holds ${needed}`).toContain(needed);
  }

  for (const needed of ["UsageLine", "usageStore.ts", "recordUse", "usageClient", "onAnswered", "usage_counts", "Usage could not be loaded."]) {
    expect(reference, `Reference.md holds ${needed}`).toContain(needed);
  }

  const settingNames = [
    "AUTH_SECRET",
    "AUTH_GOOGLE_ID",
    "AUTH_GOOGLE_SECRET",
    "ADMIN_EMAIL",
    "POSTGRES_URL",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "DEEPINFRA_API_KEY",
    "ANTHROPIC_API_KEY",
  ];
  const bannedPhrases = ["prerendered", "at build time", "build-time", "content/blog", "only API route", "five settings", "four settings"];
  for (const [name, text] of [
    ["CLAUDE.md", claude],
    ["Reference.md", reference],
  ] as const) {
    for (const phrase of bannedPhrases) {
      expect(text, `${name} holds no ${phrase}`).not.toContain(phrase);
    }
    for (const setting of settingNames) {
      expect(text, `${name} holds no ${setting} directly followed by = and a non-space character`).not.toMatch(new RegExp(`${setting}=\\S`));
    }
  }
});
