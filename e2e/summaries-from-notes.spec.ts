import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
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
// e2e/ask-within-one-course.spec.ts, e2e/ask-about-blog-posts.spec.ts), the usage spec (e2e/question-usage-counts.spec.ts)
// or the quiz spec (e2e/quiz-and-flashcards-from-notes.spec.ts), which share the same stand-in state.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const STORE_DIR = afterPrefix(process.env.SUPABASE_URL ?? "");
const USAGE_FILE = DB_FILE + ".usage.json";

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const SUMMARY_API = "/api/admin/study-notes/summary/";
const USAGE_API = "/api/admin/study-notes/usage/";

type NoteContent = { title: string; course: string; text: string };
type UsageRow = { day: string; kind: string; uses: number };
type Source = { id: string; title: string; course: string };

const T1 = "2026-12-02T12:00:00.000Z";
const KEYS: NoteContent = {
  title: "Week 1 - Keys",
  course: "Databases",
  text: "A primary key identifies each row of a table",
};
const NORM: NoteContent = {
  title: "Week 3 - Normal forms",
  course: "Databases",
  text: "Third normal form removes transitive dependencies",
};
const PACK: NoteContent = {
  title: "Week 1 - Packets",
  course: "Networks",
  text: "A packet carries a header and a payload",
};
const NORM_EDIT = "Boyce-Codd form tightens third normal form";
const QI = "Instruct: Given a question about the owner's study notes, retrieve the note passages that answer it\nQuery:";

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
type SummaryReply = Reply & { headers: Record<string, string> };
type SummarisedJson = { status: string; summary: string; sources: Source[] };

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

/** The owner `GET` of the usage route. */
async function usageGet(): Promise<Reply> {
  const res = await api.fetch(USAGE_API, { method: "GET", headers: { cookie: await ownerCookie() }, maxRedirects: 0 });
  const text = await res.text();
  return { status: res.status(), text, json: parseJson(text) };
}

/** One request to the summary route with a raw body; `cookie` null sends none. */
async function summarisePost(cookie: string | null, raw: string): Promise<SummaryReply> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie !== null) headers.cookie = cookie;
  const res = await api.fetch(SUMMARY_API, { method: "POST", headers, data: raw, maxRedirects: 0 });
  const text = await res.text();
  return { status: res.status(), text, json: parseJson(text), headers: res.headers() };
}

const summarise = async (body: unknown): Promise<SummaryReply> => summarisePost(await ownerCookie(), JSON.stringify(body));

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

function linesOf(file: string): unknown[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
}
const embedLines = (): { input: string[] }[] => linesOf(path.join(EMBED_DIR, "received.jsonl")) as { input: string[] }[];
const answerLines = (): { body: Record<string, unknown> }[] =>
  linesOf(path.join(ANSWER_DIR, "received.jsonl")) as { body: Record<string, unknown> }[];
const userText = (line: { body: Record<string, unknown> }): string => {
  const messages = line.body.messages as { content: string }[];
  return messages[0].content;
};
const lastUserText = (): string => {
  const lines = answerLines();
  expect(lines.length, "an answer request was recorded").toBeGreaterThan(0);
  return userText(lines[lines.length - 1]);
};

function clearReceived(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) fs.rmSync(path.join(dir, "received.jsonl"), { force: true });
}

const usesOf = (kind: string): number => {
  const rows = usageRows() as UsageRow[];
  const row = rows.find((one) => one.kind === kind && one.day === "2026-12-02");
  return row === undefined ? 0 : row.uses;
};
const studyUses = (): number => usesOf("study");
const questionUses = (): number => usesOf("question");

const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const countOf = (text: string, part: string): number => text.split(part).length - 1;

function gitGrep(args: string[]): string[] {
  const result = spawnSync("git", ["grep", "--untracked", ...args], { cwd: process.cwd(), encoding: "utf8" });
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .sort();
}

const byTitle = (a: Source, b: Source): number => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
const titlesOf = (sources: Source[]): string[] => sources.map((one) => one.title);

const NOT_COVERED_JSON = { status: "not-covered" };
const INVALID_JSON = { error: "invalid" };
const UNAVAILABLE_JSON = { error: "unavailable" };
const NOT_SET_UP_JSON = { error: "not-set-up" };

test("E2E-01: a summary of a course or of a topic holds the chosen notes' text and lists only the notes it came from", async () => {
  // (a) a course.
  freshState();
  setClock(T1);
  const idKeys = await seedNote(KEYS);
  const idNorm = await seedNote(NORM);
  await seedNote(PACK);
  clearReceived();

  const courseReply = await summarise({ course: "Databases" });
  expect(courseReply.status).toBe(200);
  expect(courseReply.headers["cache-control"]).toBe("no-store");
  const courseJson = courseReply.json as SummarisedJson;
  expect(Object.keys(courseJson).sort()).toEqual(["sources", "status", "summary"]);
  expect(courseJson.status).toBe("summarised");
  const courseSources = [...courseJson.sources].sort(byTitle);
  for (const one of courseSources) expect(Object.keys(one).sort()).toEqual(["course", "id", "title"]);
  expect(courseSources).toEqual([
    { id: idKeys, title: "Week 1 - Keys", course: "Databases" },
    { id: idNorm, title: "Week 3 - Normal forms", course: "Databases" },
  ]);
  expect(courseJson.summary).toContain(KEYS.text);
  expect(courseJson.summary).toContain(NORM.text);
  expect(courseJson.summary).not.toContain(PACK.text);

  // (b) a topic.
  freshState();
  setClock(T1);
  await seedNote(KEYS);
  const idNorm2 = await seedNote(NORM);
  await seedNote(PACK);
  clearReceived();

  const topicReply = await summarise({ topic: "normal forms" });
  expect(topicReply.status).toBe(200);
  expect(topicReply.headers["cache-control"]).toBe("no-store");
  const topicJson = topicReply.json as SummarisedJson;
  expect(Object.keys(topicJson).sort()).toEqual(["sources", "status", "summary"]);
  expect(topicJson.status).toBe("summarised");
  expect(topicJson.summary).toBe(NORM.text);
  expect(topicJson.sources).toEqual([{ id: idNorm2, title: "Week 3 - Normal forms", course: "Databases" }]);
  expect(Object.keys(topicJson.sources[0]).sort()).toEqual(["course", "id", "title"]);
  expect(topicReply.text).not.toContain(KEYS.text);
  expect(topicReply.text).not.toContain(PACK.text);
});

test("E2E-02: only the topic and the text of the chosen notes are sent to the services", async () => {
  freshState();
  setClock(T1);
  await seedNote(KEYS);
  await seedNote(NORM);
  await seedNote(PACK);
  clearReceived();

  // (1) a topic.
  const first = await summarise({ topic: "normal forms" });
  expect(first.status).toBe(200);
  expect(embedLines()).toEqual([{ input: [QI + "normal forms"] }]);
  const afterFirst = answerLines();
  expect(afterFirst).toHaveLength(1);
  expect(Object.keys(afterFirst[0].body).sort()).toEqual(["max_tokens", "messages", "model", "output_config", "system"]);
  expect(afterFirst[0].body.model).toBe("claude-haiku-5-5");
  expect(userText(afterFirst[0])).toBe("Task: summary\nTopic: normal forms\n\nNotes:\n\n[1] Week 3 - Normal forms\n" + NORM.text);
  const firstWhole = JSON.stringify(afterFirst[0]);
  for (const secret of ["primary key", "Week 1", "Databases", "Networks", "Packets", "payload", setting("ADMIN_EMAIL")]) {
    expect(firstWhole, `the first recorded request holds no ${secret}`).not.toContain(secret);
  }

  // (2) a course and no topic: no search call at all.
  const second = await summarise({ course: "Databases" });
  expect(second.status).toBe(200);
  expect(embedLines(), "no search call without a topic").toHaveLength(1);
  const afterSecond = answerLines();
  expect(afterSecond).toHaveLength(2);
  const secondText = userText(afterSecond[1]);
  expect(secondText.startsWith("Task: summary\n\nNotes:\n\n[1] ")).toBe(true);
  for (const present of [NORM.text, KEYS.text, "Week 1 - Keys", "Week 3 - Normal forms"]) {
    expect(secondText, `the second user text holds ${present}`).toContain(present);
  }
  for (const absent of ["Topic:", PACK.text, "Packets", "Networks"]) {
    expect(secondText, `the second user text holds no ${absent}`).not.toContain(absent);
  }
  const secondWhole = JSON.stringify(afterSecond[1]);
  for (const secret of ["Databases", setting("ADMIN_EMAIL")]) {
    expect(secondWhole, `the second recorded request holds no ${secret}`).not.toContain(secret);
  }
});

test("E2E-03: the sources are the notes the model cited, each once, in the order of first citation", async () => {
  freshState();
  setClock(T1);
  const idKeys = await seedNote(KEYS);
  const idNorm = await seedNote(NORM);
  const idOf: Record<string, string> = { [KEYS.title]: idKeys, [NORM.title]: idNorm };
  clearReceived();

  // (1) the order of the passages.
  const base = await summarise({ course: "Databases" });
  expect(base.status).toBe(200);
  const sent = lastUserText();
  const first = /\[1\] (.*)/.exec(sent)?.[1];
  const second = /\[2\] (.*)/.exec(sent)?.[1];
  expect(first, "passage 1 title").toBeDefined();
  expect(second, "passage 2 title").toBeDefined();
  expect([first, second].sort()).toEqual(["Week 1 - Keys", "Week 3 - Normal forms"]);

  const run = async (text: string): Promise<SummarisedJson> => {
    mark(ANSWER_DIR, "reply-text", text);
    try {
      const reply = await summarise({ course: "Databases" });
      expect(reply.status, text).toBe(200);
      return reply.json as SummarisedJson;
    } finally {
      unmark(ANSWER_DIR, "reply-text");
    }
  };
  const expectOwnFields = (sources: Source[]): void => {
    for (const one of sources) {
      expect(one.id).toBe(idOf[one.title]);
      expect(one.course).toBe("Databases");
    }
  };

  // (2) only the second passage.
  const only = await run('{"summary":"Second only","sources":[2]}');
  expect(only.summary).toBe("Second only");
  expect(only.sources).toHaveLength(1);
  expect(only.sources[0].title).toBe(second);
  expectOwnFields(only.sources);

  // (3) both, second first.
  const both = await run('{"summary":"Both","sources":[2,1]}');
  expect(both.summary).toBe("Both");
  expect(titlesOf(both.sources)).toEqual([second, first]);
  expectOwnFields(both.sources);

  // (4) a repeated citation lists a note once.
  const twice = await run('{"summary":"Twice","sources":[1,1,2,1]}');
  expect(twice.summary).toBe("Twice");
  expect(titlesOf(twice.sources)).toEqual([first, second]);
  expectOwnFields(twice.sources);

  // (5) a note that was sent but not cited is not listed.
  const one = await run('{"summary":"One","sources":[1]}');
  expect(one.summary).toBe("One");
  expect(one.sources).toHaveLength(1);
  expect(one.sources[0].title).toBe(first);
  expectOwnFields(one.sources);
});

test("E2E-04: an edited note is summarised from its new text and a deleted note is never summarised", async () => {
  // (a) an edited note, set up again.
  freshState();
  setClock(T1);
  const idNorm = await seedNote(NORM);
  await seedNote(KEYS);
  const edited = await ownerSend("PUT", API + "?id=" + idNorm, {
    note: { title: "Week 3 - Normal forms", course: "Databases", text: NORM_EDIT },
  });
  expect(edited.status).toBe(200);
  const searching = await ownerSend("POST", SEARCH_API + "?id=" + idNorm);
  expect(searching.status).toBe(200);
  clearReceived();

  const reply = await summarise({ course: "Databases" });
  expect(reply.status).toBe(200);
  const json = reply.json as SummarisedJson;
  expect(json.status).toBe("summarised");
  expect(json.summary).toContain(NORM_EDIT);
  expect(json.summary).toContain(KEYS.text);
  expect(json.summary).not.toContain("transitive");
  expect(titlesOf([...json.sources].sort(byTitle))).toEqual(["Week 1 - Keys", "Week 3 - Normal forms"]);
  const lines = answerLines();
  expect(lines).toHaveLength(1);
  expect(userText(lines[0])).toContain(NORM_EDIT);
  expect(userText(lines[0])).not.toContain("transitive");

  // (b) a deleted note.
  freshState();
  setClock(T1);
  const idNorm2 = await seedNote(NORM);
  const idKeys = await seedNote(KEYS);
  const deleted = await ownerSend("DELETE", API + "?id=" + idNorm2);
  expect(deleted.status).toBe(200);
  clearReceived();

  const after = await summarise({ course: "Databases" });
  expect(after.status).toBe(200);
  const afterJson = after.json as SummarisedJson;
  expect(afterJson.status).toBe("summarised");
  expect(afterJson.summary).toBe(KEYS.text);
  expect(afterJson.sources).toEqual([{ id: idKeys, title: "Week 1 - Keys", course: "Databases" }]);
  const afterLines = answerLines();
  expect(afterLines).toHaveLength(1);
  expect(userText(afterLines[0])).toContain(KEYS.text);
  for (const absent of ["transitive", "Normal forms"]) {
    expect(userText(afterLines[0]), `the user text holds no ${absent}`).not.toContain(absent);
  }
  expect(after.text).not.toContain("transitive");
  expect(after.text).not.toContain("Normal");
});

test("E2E-05: a request needs a valid course or topic, and a refused one reaches no service", async () => {
  freshState();
  setClock(T1);

  // (A) valid with no notes: not covered, nothing sent.
  const valid: unknown[] = [
    { topic: "😀".repeat(200) },
    { topic: "  " + "x".repeat(200) + "  " },
    { topic: "x".repeat(200), course: null },
    { topic: "osmosis", course: " Biology " },
    { topic: "a", kind: "quiz" },
  ];
  for (const body of valid) {
    const reply = await summarise(body);
    expect(reply.status, `valid ${JSON.stringify(body).slice(0, 60)}`).toBe(200);
    expect(reply.json).toEqual(NOT_COVERED_JSON);
  }
  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([]);
  expect(usageRows()).toEqual([]);

  // (B) invalid.
  const invalid: unknown[] = [
    { topic: "😀".repeat(201) },
    { topic: "x".repeat(201) },
    {},
    { topic: null },
    { topic: "   " },
    { topic: 5 },
    { topic: "a\u0000b" },
    { course: "   " },
    { course: 5 },
    { course: "x".repeat(101) },
    { kind: "quiz" },
  ];
  for (const body of invalid) {
    const reply = await summarise(body);
    expect(reply.status, `invalid ${JSON.stringify(body).slice(0, 60)}`).toBe(400);
    expect(reply.json).toEqual(INVALID_JSON);
  }
  const owner = await ownerCookie();
  for (const raw of ["not json", "[]", "null"]) {
    const reply = await summarisePost(owner, raw);
    expect(reply.status, `raw body ${raw}`).toBe(400);
    expect(reply.json).toEqual(INVALID_JSON);
  }
  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([]);
  expect(usageRows()).toEqual([]);

  // (C) a blank topic with a course is a course-only request.
  await seedNote(KEYS);
  clearReceived();
  const course = await summarise({ course: "Databases", topic: "   " });
  expect(course.status).toBe(200);
  const json = course.json as SummarisedJson;
  expect(json.status).toBe("summarised");
  expect(json.summary).toBe(KEYS.text);
  expect(json.sources).toHaveLength(1);
  expect(json.sources[0].title).toBe("Week 1 - Keys");
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toHaveLength(1);
});

test("E2E-06: a note that is not searchable, or not in the course, is never sent, and the topic still needs a match", async () => {
  freshState();
  setClock(T1);
  const id = await seedNote(KEYS);
  const changed = await ownerSend("PUT", API + "?id=" + id, {
    note: { title: "Week 1 - Keys", course: "Databases", text: "A foreign key refers to a row in another table" },
  });
  expect(changed.status).toBe(200);
  clearReceived();

  const cases: unknown[] = [
    { course: "Databases", topic: "key" },
    { course: "Databases" },
    { topic: "key" },
    { course: "Physics", topic: "key" },
  ];
  for (const body of cases) {
    const reply = await summarise(body);
    expect(reply.status, JSON.stringify(body)).toBe(200);
    expect(reply.json, JSON.stringify(body)).toEqual(NOT_COVERED_JSON);
  }
  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([{ input: [QI + "key"] }, { input: [QI + "key"] }]);
  expect(usageRows()).toEqual([]);

  const searching = await ownerSend("POST", SEARCH_API + "?id=" + id);
  expect(searching.status).toBe(200);
  const last = await summarise({ course: "  DATABASES " });
  expect(last.status).toBe(200);
  const json = last.json as SummarisedJson;
  expect(json.status).toBe("summarised");
  expect(json.summary).toBe("A foreign key refers to a row in another table");
  expect(json.sources).toEqual([{ id, title: "Week 1 - Keys", course: "Databases" }]);
});

test("E2E-07: a failure anywhere is a plain failure, never partial, never not covered, and never counted", async () => {
  freshState();
  setClock(T1);
  await seedNote(KEYS);
  clearReceived();
  const BODY = { course: "Databases", topic: "primary key" };
  const COURSE_ONLY = { course: "Databases" };

  type Case = {
    name: string;
    body: unknown;
    before: () => void;
    after: () => void;
    expectStatus: number;
    expectJson: unknown;
    noAnswer?: boolean;
  };
  const cases: Case[] = [
    { name: "a: search down", body: BODY, before: () => mark(EMBED_DIR, "down", "1"), after: () => unmark(EMBED_DIR, "down"), expectStatus: 503, expectJson: UNAVAILABLE_JSON, noAnswer: true },
    { name: "b: search unset", body: BODY, before: () => mark(EMBED_DIR, "unset", "1"), after: () => unmark(EMBED_DIR, "unset"), expectStatus: 503, expectJson: NOT_SET_UP_JSON, noAnswer: true },
    { name: "c: search down, no topic", body: COURSE_ONLY, before: () => mark(EMBED_DIR, "down", "1"), after: () => unmark(EMBED_DIR, "down"), expectStatus: 200, expectJson: "summarised" },
    { name: "d: not json", body: BODY, before: () => mark(ANSWER_DIR, "reply-text", "not json"), after: () => unmark(ANSWER_DIR, "reply-text"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "e: a bad source", body: BODY, before: () => mark(ANSWER_DIR, "reply-text", '{"summary":"LEAK","sources":[9]}'), after: () => unmark(ANSWER_DIR, "reply-text"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "f: unfinished reply", body: BODY, before: () => mark(ANSWER_DIR, "stop-reason", "max_tokens"), after: () => unmark(ANSWER_DIR, "stop-reason"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "g: empty reply", body: BODY, before: () => mark(ANSWER_DIR, "reply-text", ""), after: () => unmark(ANSWER_DIR, "reply-text"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "h: database down", body: BODY, before: () => dbBreak(), after: () => dbFix(), expectStatus: 503, expectJson: UNAVAILABLE_JSON, noAnswer: true },
    { name: "i: search read down", body: BODY, before: () => dbSet("searchUnreachable", true), after: () => dbUnset("searchUnreachable"), expectStatus: 503, expectJson: UNAVAILABLE_JSON, noAnswer: true },
    { name: "j: answer unset", body: BODY, before: () => mark(ANSWER_DIR, "unset", "1"), after: () => unmark(ANSWER_DIR, "unset"), expectStatus: 503, expectJson: NOT_SET_UP_JSON },
    { name: "k: answer down", body: BODY, before: () => mark(ANSWER_DIR, "down", "1"), after: () => unmark(ANSWER_DIR, "down"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "l: no sources", body: BODY, before: () => mark(ANSWER_DIR, "reply-text", '{"summary":"LEAK","sources":[]}'), after: () => unmark(ANSWER_DIR, "reply-text"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "m: the quiz shape", body: BODY, before: () => mark(ANSWER_DIR, "reply-text", '{"items":[]}'), after: () => unmark(ANSWER_DIR, "reply-text"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
  ];

  for (const one of cases) {
    one.before();
    const reply = await summarise(one.body);
    const answersSeen = answerLines().length;
    const embedsSeen = embedLines().length;
    one.after();
    clearReceived();
    expect(reply.headers["cache-control"], `${one.name}: cache-control`).toBe("no-store");
    expect(reply.status, `${one.name}: status`).toBe(one.expectStatus);
    if (one.expectJson === "summarised") {
      const json = reply.json as SummarisedJson;
      expect(json.status, `${one.name}: summarised`).toBe("summarised");
      expect(json.sources, `${one.name}: one source`).toHaveLength(1);
      expect(embedsSeen, `${one.name}: no search call without a topic`).toBe(0);
    } else {
      expect(reply.json, `${one.name}: body`).toEqual(one.expectJson);
      for (const leaked of ["LEAK", "Week 1", "primary key", "summary", "not-covered"]) {
        expect(reply.text, `${one.name}: the failure holds no ${leaked}`).not.toContain(leaked);
      }
    }
    if (one.noAnswer === true) expect(answersSeen, `${one.name}: nothing was sent to the answer service`).toBe(0);
  }
  expect(studyUses(), "only the one success was counted").toBe(1);
  expect((usageRows() as UsageRow[]).filter((row) => row.kind === "study")).toEqual([
    { day: "2026-12-02", kind: "study", uses: 1 },
  ]);
});

test("E2E-08: the reply is read strictly, and anything else fails whole", async () => {
  freshState();
  setClock(T1);
  const id = await seedNote(KEYS);
  const source: Source = { id, title: "Week 1 - Keys", course: "Databases" };
  const run = async (text: string): Promise<SummaryReply> => {
    mark(ANSWER_DIR, "reply-text", text);
    try {
      return await summarise({ course: "Databases" });
    } finally {
      unmark(ANSWER_DIR, "reply-text");
    }
  };
  const expectOk = (reply: SummaryReply, summary: string, name: string): void => {
    expect(reply.status, name).toBe(200);
    const json = reply.json as SummarisedJson;
    expect(Object.keys(json).sort(), name).toEqual(["sources", "status", "summary"]);
    expect(json.status, name).toBe("summarised");
    expect(json.summary, name).toBe(summary);
    expect(json.sources, name).toEqual([source]);
  };
  const plain = '{"summary":"S1","sources":[1]}';
  const fenced = "```json\n" + plain + "\n```";

  // (1) to (6): read summaries.
  expectOk(await run(plain), "S1", "(1) plain");
  expectOk(await run(fenced), "S1", "(2) fenced");
  expectOk(await run('{"summary":"S1","sources":[1],"note":"x","extra":{"a":1}}'), "S1", "(3) extra keys");
  expectOk(await run('{"summary":"  S1\\nS2\\n","sources":[1]}'), "S1\nS2", "(4) trimmed");
  expectOk(await run('{"summary":"' + "a".repeat(6000) + '","sources":[1]}'), "a".repeat(6000), "(5) the longest summary");
  expectOk(await run("  " + plain + "\n"), "S1", "(6) outer space");

  // (7) not covered.
  for (const text of ["NOT_COVERED", "NOT_COVERED.", "  NOT_COVERED\n"]) {
    const reply = await run(text);
    expect(reply.status, JSON.stringify(text)).toBe(200);
    expect(reply.json, JSON.stringify(text)).toEqual(NOT_COVERED_JSON);
  }

  // (8) failures.
  const failures: string[] = [
    "Here you go:\n" + fenced,
    fenced + "\nThanks",
    '{"summary":"S1"}',
    '{"summary":"S1","sources":[]}',
    '{"summary":"","sources":[1]}',
    '{"summary":"   ","sources":[1]}',
    '{"summary":5,"sources":[1]}',
    '{"summary":"S1","sources":[0]}',
    '{"summary":"S1","sources":[2]}',
    '{"summary":"S1","sources":[1.5]}',
    '{"summary":"S1","sources":["1"]}',
    '{"summary":"S1","sources":[null]}',
    '{"summary":"S1","sources":1}',
    '{"summary":"S1","sources":[1,2]}',
    '{"summary":"' + "a".repeat(6001) + '","sources":[1]}',
    '{"items":[]}',
    '{"items":[{"prompt":"P","answer":"A","source":1}]}',
    "[]",
    "{}",
    "null",
    '"S1"',
  ];
  for (const text of failures) {
    const reply = await run(text);
    const name = JSON.stringify(text.slice(0, 70));
    expect(reply.status, name).toBe(503);
    expect(reply.json, name).toEqual(UNAVAILABLE_JSON);
    expect(reply.text, name).not.toContain("S1");
  }
});

test("E2E-09: one count is saved for each reply of the answer service that was read, and nothing else is counted", async () => {
  freshState();
  setClock(T1);
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 7 }]);
  await seedNote(KEYS);

  // (1) and (2): summarised.
  const first = await summarise({ course: "Databases" });
  expect(first.status).toBe(200);
  expect((first.json as SummarisedJson).status).toBe("summarised");
  expect(studyUses()).toBe(1);
  const second = await summarise({ topic: "primary key" });
  expect(second.status).toBe(200);
  expect((second.json as SummarisedJson).status).toBe("summarised");
  expect(studyUses()).toBe(2);

  // (3) the answer service says not covered.
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  const third = await summarise({ course: "Databases" });
  unmark(ANSWER_DIR, "reply-text");
  expect(third.status).toBe(200);
  expect(third.json).toEqual(NOT_COVERED_JSON);
  expect(studyUses()).toBe(3);

  // (4) the search decides: no answer request, no count.
  const answersBefore = answerLines().length;
  const fourth = await summarise({ topic: "Kerberos" });
  expect(fourth.status).toBe(200);
  expect(fourth.json).toEqual(NOT_COVERED_JSON);
  expect(answerLines().length).toBe(answersBefore);
  expect(studyUses()).toBe(3);

  // (5) no note of the course.
  const fifth = await summarise({ course: "Physics" });
  expect(fifth.status).toBe(200);
  expect(fifth.json).toEqual(NOT_COVERED_JSON);
  expect(studyUses()).toBe(3);

  // (6) failures.
  const failing: { name: string; body: unknown; before: () => void; after: () => void }[] = [
    { name: "not json", body: { course: "Databases" }, before: () => mark(ANSWER_DIR, "reply-text", "not json"), after: () => unmark(ANSWER_DIR, "reply-text") },
    { name: "answer down", body: { course: "Databases" }, before: () => mark(ANSWER_DIR, "down", "1"), after: () => unmark(ANSWER_DIR, "down") },
    { name: "answer unset", body: { course: "Databases" }, before: () => mark(ANSWER_DIR, "unset", "1"), after: () => unmark(ANSWER_DIR, "unset") },
    { name: "search down", body: { topic: "primary key" }, before: () => mark(EMBED_DIR, "down", "1"), after: () => unmark(EMBED_DIR, "down") },
    { name: "database down", body: { course: "Databases" }, before: () => dbBreak(), after: () => dbFix() },
  ];
  for (const one of failing) {
    one.before();
    const reply = await summarise(one.body);
    one.after();
    expect(reply.status, one.name).toBe(503);
    expect(studyUses(), `${one.name}: not counted`).toBe(3);
  }

  // (7) invalid requests.
  for (const body of [{}, { kind: "quiz" }]) {
    const reply = await summarise(body);
    expect(reply.status, JSON.stringify(body)).toBe(400);
    expect(studyUses(), `${JSON.stringify(body)}: not counted`).toBe(3);
  }

  // (8) refused requests.
  const refusedBody = JSON.stringify({ course: "Databases" });
  const signedOut = await summarisePost(null, refusedBody);
  expect(signedOut.status).toBe(401);
  expect(studyUses()).toBe(3);
  const notOwner = await summarisePost(await otherCookie(), refusedBody);
  expect(notOwner.status).toBe(403);
  expect(studyUses()).toBe(3);

  // (9) the usage line.
  const usage = await usageGet();
  expect(usage.json).toEqual({ questions: { today: 7, month: 7 }, study: { today: 3, month: 3 } });
  expect(questionUses()).toBe(7);

  // (10) five requests at once.
  const together = await Promise.all([1, 2, 3, 4, 5].map(() => summarise({ course: "Databases" })));
  for (const reply of together) {
    expect(reply.status).toBe(200);
    expect((reply.json as SummarisedJson).status).toBe("summarised");
  }
  expect(studyUses()).toBe(8);
  const usageAfter = await usageGet();
  expect(usageAfter.json).toEqual({ questions: { today: 7, month: 7 }, study: { today: 8, month: 8 } });
  expect(questionUses()).toBe(7);

  // (11) a count that cannot be saved never changes the reply.
  dbSet("usageUnreachable", true);
  const uncounted = await summarise({ course: "Databases" });
  expect(uncounted.status).toBe(200);
  expect(uncounted.json).toEqual(together[0].json);
  expect(studyUses()).toBe(8);
  dbUnset("usageUnreachable");
  const counted = await summarise({ course: "Databases" });
  expect(counted.status).toBe(200);
  expect((counted.json as SummarisedJson).status).toBe("summarised");
  expect(studyUses()).toBe(9);
});

test("E2E-10: only the owner can summarise, and a refused request reads, sends and counts nothing", async () => {
  freshState();
  setClock(T1);
  await seedNote(KEYS);
  const seeded = [{ day: "2026-12-02", kind: "study", uses: 3 }];
  seedUsage(seeded);
  clearReceived();

  const body = '{"course":"Databases"}';
  const other = await otherCookie();
  const leaks = ["Week 1", "primary", "summary", "sources", "today", "month", "3"];
  for (const state of ["up", "down"]) {
    if (state === "down") dbBreak();
    const signedOut = await summarisePost(null, body);
    expect(signedOut.status, `${state}: signed out`).toBe(401);
    expect(signedOut.json, `${state}: signed out`).toEqual({ error: "not-signed-in" });
    const notOwner = await summarisePost(other, body);
    expect(notOwner.status, `${state}: another account`).toBe(403);
    expect(notOwner.json, `${state}: another account`).toEqual({ error: "not-allowed" });
    for (const reply of [signedOut, notOwner]) {
      for (const leaked of leaks) expect(reply.text, `${state}: the refusal holds no ${leaked}`).not.toContain(leaked);
    }
  }
  dbFix();

  // The refusal comes before the body is read.
  const unreadable = await summarisePost(null, "not json");
  expect(unreadable.status).toBe(401);

  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([]);
  expect(usageRows()).toEqual(seeded);

  for (const method of ["GET", "PUT", "PATCH", "DELETE"]) {
    const reply = await ownerSend(method, SUMMARY_API);
    expect(reply.status, `owner ${method}`).toBe(405);
  }
});

test("E2E-11: a slow service is cut at its deadline and a slow reply is still answered", async () => {
  test.setTimeout(60000);
  freshState();
  setClock(T1);
  await seedNote(KEYS);

  // (a) a slow answer that still finishes.
  mark(ANSWER_DIR, "delay-ms", "1500");
  const startA = Date.now();
  const slow = await summarise({ course: "Databases" });
  const elapsedA = Date.now() - startA;
  unmark(ANSWER_DIR, "delay-ms");
  expect(slow.status).toBe(200);
  expect((slow.json as SummarisedJson).status).toBe("summarised");
  expect(elapsedA).toBeLessThan(4000);
  expect(studyUses()).toBe(1);

  // (b) a search that never answers is cut at 2.5 s.
  mark(EMBED_DIR, "delay-ms", "60000");
  const startB = Date.now();
  const search = await summarise({ course: "Databases", topic: "primary key" });
  const elapsedB = Date.now() - startB;
  unmark(EMBED_DIR, "delay-ms");
  expect(search.status).toBe(503);
  expect(search.json).toEqual(UNAVAILABLE_JSON);
  expect(elapsedB).toBeGreaterThanOrEqual(2000);
  expect(elapsedB).toBeLessThan(5000);
  expect(studyUses()).toBe(1);

  // (c) an answer that never comes is cut at 8 s.
  mark(ANSWER_DIR, "delay-ms", "60000");
  const startC = Date.now();
  const answer = await summarise({ course: "Databases" });
  const elapsedC = Date.now() - startC;
  unmark(ANSWER_DIR, "delay-ms");
  expect(answer.status).toBe(503);
  expect(answer.json).toEqual(UNAVAILABLE_JSON);
  expect(elapsedC).toBeGreaterThanOrEqual(7000);
  expect(elapsedC).toBeLessThan(10500);
  expect(studyUses()).toBe(1);
});

test("E2E-12: at most 5 notes, 12 passages and 16000 characters are sent", async () => {
  freshState();
  setClock(T1);

  // (1) seven notes: the five newest.
  for (let i = 1; i <= 7; i += 1) await seedNote({ title: "N" + i, course: "Many", text: "alpha beta N" + i });
  const many = await summarise({ course: "Many" });
  expect(many.status).toBe(200);
  const manyJson = many.json as SummarisedJson;
  expect(manyJson.status).toBe("summarised");
  expect(new Set(titlesOf(manyJson.sources))).toEqual(new Set(["N3", "N4", "N5", "N6", "N7"]));
  expect(manyJson.sources).toHaveLength(5);
  const manyText = lastUserText();
  expect(manyText).toContain("[1] N7");
  expect(manyText).toContain("[5] N3");
  expect(manyText).not.toContain("[6] ");

  // (2) fifteen sections: twelve passages.
  const sections = Array.from({ length: 15 }, (_, index) => "## Section " + (index + 1) + "\n\nosmosis fact " + (index + 1)).join("\n\n");
  await seedNote({ title: "Big", course: "Big", text: sections });
  const bigCourse = await summarise({ course: "Big" });
  expect(bigCourse.status).toBe(200);
  const bigCourseJson = bigCourse.json as SummarisedJson;
  expect(bigCourseJson.status).toBe("summarised");
  expect(titlesOf(bigCourseJson.sources)).toEqual(["Big"]);
  const bigCourseText = lastUserText();
  expect(bigCourseText).toContain("[12] ");
  expect(bigCourseText).not.toContain("[13] ");
  const bigTopic = await summarise({ course: "Big", topic: "osmosis" });
  expect(bigTopic.status).toBe(200);
  const bigTopicJson = bigTopic.json as SummarisedJson;
  expect(bigTopicJson.status).toBe("summarised");
  expect(titlesOf(bigTopicJson.sources)).toEqual(["Big"]);
  const bigTopicText = lastUserText();
  expect(bigTopicText).toContain("[12] ");
  expect(bigTopicText).not.toContain("[13] ");

  // (3) twenty long parts: the character budget.
  const parts = Array.from({ length: 20 }, (_, index) => "## Part " + (index + 1) + "\n\n" + "w".repeat(1900)).join("\n\n");
  await seedNote({ title: "Huge", course: "Huge", text: parts });
  const huge = await summarise({ course: "Huge" });
  expect(huge.status).toBe(200);
  const hugeJson = huge.json as SummarisedJson;
  expect(hugeJson.status).toBe("summarised");
  expect(titlesOf(hugeJson.sources)).toEqual(["Huge"]);
  const hugeText = lastUserText();
  expect(hugeText).toContain("[8] ");
  expect(hugeText).not.toContain("[9] ");
});

test("E2E-13: the summary code keeps its shape, its limits and the older pins", () => {
  const store = read("src/lib/server/summaryStore.ts");
  const route = read("src/app/api/admin/study-notes/summary/route.ts");
  const answer = read("src/lib/server/answer.ts");
  const study = read("src/lib/server/studyStore.ts");
  const ask = read("src/lib/server/askStore.ts");

  // summaryStore.ts
  expect(store.startsWith('import "server-only";')).toBe(true);
  expect(countOf(store, 'await recordUse("study")')).toBe(1);
  for (const needed of [
    "readNoteSummaries(",
    "readNoteSearchStates(",
    "readNoteRecord(",
    "readNoteMatches(",
    "splitNote(",
    "embedQuestion(",
    "summaryFromParts(",
    "checkCourse(",
    "checkTopic(",
    "courseKey(",
  ]) {
    expect(store, `summaryStore.ts holds ${needed}`).toContain(needed);
  }
  for (const banned of [
    "fetch(",
    "process.env",
    "console.",
    "writeFile",
    "appendFile",
    "localStorage",
    "maxDuration",
    "readyPostSearch",
    "includePosts: true",
    "post_search_parts",
    "answerFromParts",
    "studyFromParts",
    "create table",
    "usage_counts",
  ]) {
    expect(store, `summaryStore.ts holds no ${banned}`).not.toContain(banned);
  }
  expect(store.toLowerCase()).not.toContain("anthropic");
  expect(store.toLowerCase()).not.toContain("deepinfra");

  // the route
  expect(route).toContain('export const dynamic = "force-dynamic"');
  expect(route).toContain("export async function POST");
  expect(route).toContain("no-store");
  const panelAt = route.indexOf("getPanelState(");
  const bodyAt = route.indexOf("request.json(");
  expect(panelAt, "the route calls getPanelState(").toBeGreaterThan(-1);
  expect(bodyAt, "the route calls request.json(").toBeGreaterThan(-1);
  expect(panelAt, "the owner check comes before the body is read").toBeLessThan(bodyAt);
  expect(route, "the route names no other method").not.toMatch(/\b(GET|PUT|PATCH|DELETE)\b/);
  for (const banned of ["maxDuration", "preferredRegion", "fetch(", "console.", "cookies(", "headers(", "usage_counts"]) {
    expect(route, `the route holds no ${banned}`).not.toContain(banned);
  }

  // answer.ts
  for (const literal of [
    "https://api.anthropic.com/v1/messages",
    "claude-haiku-5-5",
    "2026-10-21",
    "x-api-key",
    "end_turn",
    "NOT_COVERED",
    "output_config",
    "AbortSignal.timeout(",
    "no-store",
    "stand-in:",
    "ANSWER_MODEL",
    "NOT_COVERED_SENTINEL",
    "answerFromParts",
    "studyFromParts",
    "summaryFromParts",
  ]) {
    expect(answer, `answer.ts holds ${literal}`).toContain(literal);
  }
  expect(answer.startsWith('import "server-only";')).toBe(true);
  for (const banned of ["console.", "maxDuration", "localStorage", "usage_counts"]) {
    expect(answer, `answer.ts holds no ${banned}`).not.toContain(banned);
  }

  // the older stores
  expect(study).toContain("studyFromParts(");
  expect(countOf(study, 'await recordUse("study")')).toBe(1);
  expect(study).not.toContain("summaryFromParts");
  expect(countOf(ask, "await recordUse(")).toBe(1);
  expect(ask).not.toContain("summaryFromParts");
  expect(ask).not.toContain("studyFromParts");

  // where the names live
  expect(gitGrep(["-il", "anthropic", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(gitGrep(["-il", "deepinfra", "--", "src"])).toEqual(["src/lib/server/embedding.ts"]);
  expect(gitGrep(["-l", "ANTHROPIC_API_KEY", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(gitGrep(["-l", "summaryFromParts", "--", "src"])).toEqual(["src/lib/server/answer.ts", "src/lib/server/summaryStore.ts"]);
  expect(gitGrep(["-l", "studyFromParts", "--", "src"])).toEqual(["src/lib/server/answer.ts", "src/lib/server/studyStore.ts"]);
  expect(gitGrep(["-l", "usage_counts", "--", "src"])).toEqual(["src/lib/server/database.ts", "src/lib/server/usageSql.ts"]);
});

// ---------------------------------------------------------------------------------------------------------------
// Step 2: the browser store, the summary view and the Summarise button.
// ---------------------------------------------------------------------------------------------------------------

const PANEL = "/bright-warm-greenhouse/";
const POSTS_API = "/api/admin/blog-posts/";

const NEED = "Choose a course or type a topic.";
const TOO_LONG = "Keep the topic to 200 characters or fewer.";
const NOT_COVERED_MSG = "Your notes do not cover this.";
const NOT_SET_UP = "The summary could not be written. Summaries are not set up yet.";
const FAILED = "The summary could not be written. Try again in a moment.";

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const sectionsNav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const studyScreen = (page: Page): Locator => page.locator('section[aria-label="Study from your notes"]');
const summarySection = (page: Page): Locator => page.locator('section[aria-label="Summarise from your notes"]');
const notesSection = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"]');
const kindRadio = (page: Page, name: string): Locator =>
  studyScreen(page).getByRole("group", { name: "Kind", exact: true }).getByRole("radio", { name, exact: true });
const courseRadio = (page: Page, name: string): Locator =>
  studyScreen(page).getByRole("group", { name: "Course", exact: true }).getByRole("radio", { name, exact: true });
const topicBox = (page: Page): Locator => studyScreen(page).getByRole("textbox", { name: "Topic", exact: true });
const generateButton = (page: Page): Locator => button(studyScreen(page), "Generate");
const summariseButton = (page: Page): Locator => button(summarySection(page), "Summarise");
const itemList = (page: Page, label: string): Locator => studyScreen(page).getByRole("list", { name: label, exact: true });
const screenAlert = (page: Page): Locator => studyScreen(page).getByRole("alert");
const summaryStatus = (page: Page): Locator => summarySection(page).getByRole("status");
const summaryAlert = (page: Page): Locator => summarySection(page).getByRole("alert");
const summaryBox = (page: Page): Locator => summarySection(page).getByRole("article", { name: "Summary", exact: true });
const summaryText = (page: Page): Locator => summaryBox(page).locator("p");
const sourcesList = (page: Page): Locator => summaryBox(page).getByRole("list", { name: "Sources", exact: true });
const noteField = (page: Page, name: "Title" | "Text"): Locator => page.getByRole("textbox", { name, exact: true });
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

// Presses Study in the group of areas; nothing else (openKnowledgeBase ran before).
async function openStudy(page: Page): Promise<void> {
  await button(areasGroup(page), "Study").click();
  await expect(studyScreen(page)).toBeVisible();
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  if (theme === "dark") await expect(html).toHaveAttribute("data-theme", "dark");
  else await expect.poll(async () => (await html.getAttribute("data-theme")) ?? "light").toBe("light");
}

const themeOf = async (page: Page): Promise<string> => (await page.locator("html").getAttribute("data-theme")) ?? "light";

/** The owner `POST` of one blog post; the summary route must never send its text. */
async function seedPost(slug: string, draft: boolean, body: string): Promise<void> {
  const saved = await ownerSend("POST", POSTS_API, {
    content: {
      title: "Caching post",
      excerpt: "Excerpt",
      date: "2026-03-01",
      slug,
      tags: [],
      draft,
      featured: false,
      coverImage: "",
      coverAlt: "",
      body,
    },
  });
  expect(saved.status, "post save status").toBe(200);
}

/** Counts the requests the page sends to the summary route. */
function summaryRequestCounter(page: Page): () => number {
  let count = 0;
  page.on("request", (request) => {
    if (request.url().endsWith(SUMMARY_API)) count += 1;
  });
  return () => count;
}

test("E2E-14: a summary of the chosen notes appears with its sources as buttons that open the note, at 1280 px", async ({ browser }) => {
  test.setTimeout(90000);
  for (const example of ["a", "b"] as const) {
    freshState();
    setClock(T1);
    await seedNote(KEYS);
    await seedNote(NORM);
    await seedNote(PACK);
    clearReceived();
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await openStudy(page);
    if (example === "a") await courseRadio(page, "Databases").click();
    else await topicBox(page).fill("normal forms");

    await summariseButton(page).click();
    await expect(summaryBox(page), `the summary appears within 3 s (${example})`).toBeVisible({ timeout: 3000 });
    await expect(summaryBox(page).locator("p"), `one paragraph (${example})`).toHaveCount(1);
    await expect(summaryBox(page).getByRole("heading", { level: 4, name: "Sources", exact: true }), `heading (${example})`).toBeVisible();
    await expect(studyScreen(page).getByRole("list"), `no list in the first section (${example})`).toHaveCount(0);
    await expect(studyScreen(page).getByRole("article"), `no article in the first section (${example})`).toHaveCount(0);
    await expect(itemList(page, "Quiz questions"), `no quiz list (${example})`).toHaveCount(0);
    await expect(itemList(page, "Flashcards"), `no flashcards list (${example})`).toHaveCount(0);

    const items = sourcesList(page).getByRole("listitem");
    if (example === "a") {
      await expect(summaryText(page)).toContainText(KEYS.text);
      await expect(summaryText(page)).toContainText(NORM.text);
      await expect(summaryText(page)).not.toContainText(PACK.text);
      await expect(items).toHaveCount(2);
      expect((await sourcesList(page).getByRole("button").allTextContents()).map((text) => text.trim()).sort()).toEqual([
        "Week 1 - Keys",
        "Week 3 - Normal forms",
      ]);
      await expect(sourcesList(page)).not.toContainText("Week 1 - Packets");
    } else {
      await expect(summaryText(page)).toHaveText(NORM.text);
      await expect(items).toHaveCount(1);
      await expect(button(items.first(), "Week 3 - Normal forms")).toBeVisible();
    }
    const count = await items.count();
    for (let index = 0; index < count; index += 1) {
      await expect(items.nth(index), `the course of source ${index + 1} (${example})`).toContainText("Databases");
      await expect(items.nth(index).locator("span"), `the course span of source ${index + 1} (${example})`).toHaveText("Databases");
    }

    await button(sourcesList(page), "Week 3 - Normal forms").click();
    await expect(notesSection(page)).toBeVisible();
    await expect(studyScreen(page)).toHaveCount(0);
    await expect(summarySection(page)).toHaveCount(0);
    await expect(button(areasGroup(page), "Notes")).toHaveAttribute("aria-pressed", "true");
    await expect(noteField(page, "Title")).toHaveValue(NORM.title);
    await expect(noteField(page, "Text")).toHaveValue(NORM.text);

    if (example === "a") {
      await openStudy(page);
      await courseRadio(page, "Databases").click();
      await summariseButton(page).click();
      await expect(summaryBox(page)).toBeVisible({ timeout: 3000 });
      await button(sourcesList(page), "Week 1 - Keys").click();
      await expect(notesSection(page)).toBeVisible();
      await expect(studyScreen(page)).toHaveCount(0);
      await expect(summarySection(page)).toHaveCount(0);
      await expect(button(areasGroup(page), "Notes")).toHaveAttribute("aria-pressed", "true");
      await expect(noteField(page, "Title")).toHaveValue(KEYS.title);
      await expect(noteField(page, "Text")).toHaveValue(KEYS.text);
    }
    await context.close();
  }
});

test("E2E-15: nothing found is shown as not covered in the summary section, with no count and no post text sent", async ({ browser }) => {
  test.setTimeout(90000);
  for (const example of ["a", "b", "c"] as const) {
    freshState();
    setClock(T1);
    const seeded = [{ day: "2026-12-02", kind: "study", uses: 4 }];
    seedUsage(seeded);
    if (example !== "c") {
      await seedNote(KEYS);
      await seedPost("caching-post", example === "b", "Caching stores copies of results so that repeated reads are fast");
    }
    clearReceived();
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await openStudy(page);
    await topicBox(page).fill("caching");
    await summariseButton(page).click();

    await expect(summaryStatus(page), `one status line (${example})`).toHaveCount(1);
    await expect(summaryStatus(page), `not covered (${example})`).toHaveText(NOT_COVERED_MSG);
    await expect(summarySection(page).getByRole("article"), `no article (${example})`).toHaveCount(0);
    await expect(summarySection(page).getByRole("list", { name: "Sources", exact: true }), `no sources (${example})`).toHaveCount(0);
    await expect(summaryAlert(page), `no alert (${example})`).toHaveCount(0);
    await expect(studyScreen(page).getByText(NOT_COVERED_MSG), `first section holds no message (${example})`).toHaveCount(0);
    await expect(studyScreen(page).getByRole("list"), `first section holds no list (${example})`).toHaveCount(0);
    await expect(screenAlert(page), `first section holds no alert (${example})`).toHaveCount(0);
    await expect(figure(page, "Study requests today (UTC): 4"), `the figure (${example})`).toBeVisible();
    expect(usageRows(), `usage rows (${example})`).toEqual(seeded);
    expect(answerLines(), `no answer request (${example})`).toEqual([]);
    if (example === "c") expect(embedLines(), `no search (${example})`).toEqual([]);
    else expect(embedLines(), `one search of the topic (${example})`).toEqual([{ input: [QI + "caching"] }]);
    for (const line of embedLines()) expect(JSON.stringify(line), `no post text sent (${example})`).not.toContain("Caching stores");
    await context.close();
  }
});

test("E2E-16: a failure shows one plain message in the summary section and leaves the choices and the count alone, and a retry works", async ({ browser }) => {
  test.setTimeout(120000);
  type Example = { name: string; setup: () => void; clear: () => void; topic: string; message: string };
  const examples: Example[] = [
    { name: "a", setup: () => mark(ANSWER_DIR, "unset", "1"), clear: () => unmark(ANSWER_DIR, "unset"), topic: "", message: NOT_SET_UP },
    { name: "b", setup: () => mark(ANSWER_DIR, "down", "1"), clear: () => unmark(ANSWER_DIR, "down"), topic: "", message: FAILED },
    { name: "c", setup: () => mark(EMBED_DIR, "down", "1"), clear: () => unmark(EMBED_DIR, "down"), topic: "primary key", message: FAILED },
    { name: "d", setup: () => mark(EMBED_DIR, "unset", "1"), clear: () => unmark(EMBED_DIR, "unset"), topic: "primary key", message: NOT_SET_UP },
  ];
  for (const example of examples) {
    freshState();
    setClock(T1);
    await seedNote(KEYS);
    const seeded = [{ day: "2026-12-02", kind: "study", uses: 4 }];
    seedUsage(seeded);
    const { context, page } = await ownerPage(browser);
    example.setup();
    await openKnowledgeBase(page);
    await openStudy(page);
    await courseRadio(page, "Databases").click();
    if (example.topic !== "") await topicBox(page).fill(example.topic);
    await summariseButton(page).click();

    await expect(summaryAlert(page), `the message (${example.name})`).toHaveText(example.message);
    await expect(screenAlert(page), `first section holds no alert (${example.name})`).toHaveCount(0);
    await expect(summarySection(page).getByRole("article"), `no article (${example.name})`).toHaveCount(0);
    await expect(summarySection(page).getByRole("list"), `no list (${example.name})`).toHaveCount(0);
    await expect(summarySection(page).getByText("A primary key"), `no note text (${example.name})`).toHaveCount(0);
    await expect(topicBox(page), `the topic stays (${example.name})`).toHaveValue(example.topic);
    await expect(courseRadio(page, "Databases"), `the course stays (${example.name})`).toBeChecked();
    await expect(kindRadio(page, "Quiz questions"), `the kind stays (${example.name})`).toBeChecked();
    await expect(summariseButton(page), `the button is enabled (${example.name})`).toBeEnabled();
    expect(usageRows(), `no count (${example.name})`).toEqual(seeded);
    await expect(figure(page, "Study requests today (UTC): 4"), `the figure (${example.name})`).toBeVisible();

    example.clear();
    await summariseButton(page).click();
    await expect(summaryText(page), `the retry (${example.name})`).toHaveText(KEYS.text, { timeout: 5000 });
    await expect(summaryAlert(page), `the alert is gone (${example.name})`).toHaveCount(0);
    await expect(sourcesList(page).getByRole("listitem"), `one source (${example.name})`).toHaveCount(1);
    await expect(button(sourcesList(page), "Week 1 - Keys"), `the source button (${example.name})`).toBeVisible();
    expect(studyUses(), `the retry was counted (${example.name})`).toBe(5);

    await button(areasGroup(page), "Notes").click();
    await button(notesSection(page), "Week 1 - Keys").click();
    await expect(noteField(page, "Text"), `the note is unchanged (${example.name})`).toHaveValue(KEYS.text);
    await context.close();
  }
});

test("E2E-17: a double press sends one request, the figure moves once without a reload, and a summary is held in the page only", async ({ browser }) => {
  test.setTimeout(90000);
  freshState();
  setClock(T1);
  await seedNote(KEYS);
  await seedNote(NORM);
  seedUsage([
    { day: "2026-12-01", kind: "study", uses: 5 },
    { day: "2026-12-02", kind: "study", uses: 4 },
  ]);
  mark(ANSWER_DIR, "delay-ms", "1500");
  clearReceived();
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await expect(figure(page, "Study requests today (UTC): 4")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 9")).toBeVisible();
  await expect(figure(page, "Questions today (UTC): 0")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 0")).toBeVisible();

  await openStudy(page);
  await courseRadio(page, "Databases").click();
  await topicBox(page).fill("normal forms");
  await summariseButton(page).dblclick();
  const busy = button(summarySection(page), "Summarising");
  await expect(busy).toBeVisible();
  await expect(busy).toBeDisabled();
  await expect(summaryBox(page)).toBeVisible({ timeout: 10000 });
  unmark(ANSWER_DIR, "delay-ms");
  await expect(summaryText(page)).toHaveText(NORM.text);
  expect(answerLines()).toHaveLength(1);
  await expect(figure(page, "Study requests today (UTC): 5")).toBeVisible({ timeout: 5000 });
  await expect(figure(page, "Study requests this month (UTC): 10")).toBeVisible();
  await expect(figure(page, "Questions today (UTC): 0")).toBeVisible();
  expect((usageRows() as UsageRow[]).slice().sort((a, b) => a.day.localeCompare(b.day))).toEqual([
    { day: "2026-12-01", kind: "study", uses: 5 },
    { day: "2026-12-02", kind: "study", uses: 5 },
  ]);
  const usageText = fs.readFileSync(USAGE_FILE, "utf8");
  expect(usageText).not.toContain("normal forms");
  expect(usageText).not.toContain(NORM.text);

  await page.reload();
  await openKnowledgeBase(page);
  await expect(figure(page, "Study requests today (UTC): 5")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 10")).toBeVisible();
  await expect(figure(page, "Questions today (UTC): 0")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 0")).toBeVisible();
  await openStudy(page);
  await expect(summaryBox(page)).toHaveCount(0);
  await expect(studyScreen(page).getByRole("status")).toHaveCount(0);
  await expect(studyScreen(page).getByRole("alert")).toHaveCount(0);
  await expect(summarySection(page).getByRole("status")).toHaveCount(0);
  await expect(summarySection(page).getByRole("alert")).toHaveCount(0);
  await expect(courseRadio(page, "All courses")).toBeChecked();
  await expect(kindRadio(page, "Quiz questions")).toBeChecked();
  await expect(courseRadio(page, "Databases")).not.toBeChecked();
  await expect(topicBox(page)).toHaveValue("");
  const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  expect(stored).not.toContain("normal forms");
  expect(stored).not.toContain(NORM.text);
  await context.close();
});

test("E2E-18: leaving Study while a summary is written drops the summary, and the request is still finished and counted", async ({ browser }) => {
  test.setTimeout(90000);
  freshState();
  setClock(T1);
  await seedNote(KEYS);
  mark(ANSWER_DIR, "delay-ms", "1500");
  clearReceived();
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openStudy(page);
  await courseRadio(page, "Databases").click();
  await summariseButton(page).click();
  await button(areasGroup(page), "Notes").click();
  await expect(notesSection(page)).toBeVisible();
  await expect(studyScreen(page)).toHaveCount(0);
  await expect(summarySection(page)).toHaveCount(0);

  await button(areasGroup(page), "Study").click();
  await expect(studyScreen(page)).toBeVisible();
  await expect(summarySection(page)).toBeVisible();
  const clean = async (label: string): Promise<void> => {
    await expect(courseRadio(page, "All courses"), `${label}: course`).toBeChecked();
    await expect(topicBox(page), `${label}: topic`).toHaveValue("");
    await expect(summaryBox(page), `${label}: no summary`).toHaveCount(0);
    await expect(studyScreen(page).getByRole("status"), `${label}: no status in the first section`).toHaveCount(0);
    await expect(studyScreen(page).getByRole("alert"), `${label}: no alert in the first section`).toHaveCount(0);
    await expect(summarySection(page).getByRole("status"), `${label}: no status in the second section`).toHaveCount(0);
    await expect(summarySection(page).getByRole("alert"), `${label}: no alert in the second section`).toHaveCount(0);
  };
  await clean("on return");
  await page.waitForTimeout(2500);
  unmark(ANSWER_DIR, "delay-ms");
  await clean("after the wait");
  await expect(figure(page, "Study requests today (UTC): 1")).toBeVisible({ timeout: 5000 });
  expect(studyUses()).toBe(1);
  await context.close();
});

test("E2E-19: a missing input or a topic over 200 characters shows its message under the field and sends nothing", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(KEYS);
  const seeded = [{ day: "2026-12-02", kind: "study", uses: 4 }];
  seedUsage(seeded);
  clearReceived();
  const { context, page } = await ownerPage(browser);
  const requests = summaryRequestCounter(page);
  await openKnowledgeBase(page);
  await openStudy(page);

  const refused: { topic: string; message: string }[] = [
    { topic: "", message: NEED },
    { topic: "   ", message: NEED },
    { topic: "x".repeat(201), message: TOO_LONG },
  ];
  for (const one of refused) {
    await topicBox(page).fill(one.topic);
    await summariseButton(page).click();
    await expect(screenAlert(page), `message for ${one.topic.length} characters`).toHaveText(one.message);
    await expect(summarySection(page).getByRole("article")).toHaveCount(0);
    await expect(summaryStatus(page)).toHaveCount(0);
    await expect(summaryAlert(page)).toHaveCount(0);
    await expect(summarySection(page).getByText(NOT_COVERED_MSG)).toHaveCount(0);
    await expect(topicBox(page)).toHaveValue(one.topic);
    await expect(courseRadio(page, "All courses")).toBeChecked();
    await expect(kindRadio(page, "Quiz questions")).toBeChecked();
  }
  expect(requests(), "no request was sent").toBe(0);
  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([]);
  expect(usageRows()).toEqual(seeded);
  await expect(figure(page, "Study requests today (UTC): 4")).toBeVisible();

  await topicBox(page).fill("x".repeat(200));
  await summariseButton(page).click();
  await expect(summaryStatus(page)).toHaveCount(1);
  await expect(summaryStatus(page)).toHaveText(NOT_COVERED_MSG);
  await expect(screenAlert(page)).toHaveCount(0);
  expect(requests(), "one request was sent").toBe(1);
  await expect(studyScreen(page).getByText(NOT_COVERED_MSG)).toHaveCount(0);
  expect(usageRows()).toEqual(seeded);
  await context.close();
});

test("E2E-20: the Summarise button sits in its own section, ignores the Kind, and each section's button shows only its own request", async ({ browser }) => {
  test.setTimeout(120000);
  freshState();
  setClock(T1);
  await seedNote(KEYS);
  await seedNote(NORM);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openStudy(page);
  expect((await studyScreen(page).getByRole("button").allTextContents()).map((text) => text.trim())).toEqual(["Generate"]);
  expect((await summarySection(page).getByRole("button").allTextContents()).map((text) => text.trim())).toEqual(["Summarise"]);
  await expect(studyScreen(page).getByRole("group", { name: "Kind", exact: true }).getByRole("radio")).toHaveCount(2);

  await kindRadio(page, "Flashcards").click();
  await courseRadio(page, "Databases").click();
  await summariseButton(page).click();
  await expect(summaryBox(page)).toBeVisible({ timeout: 5000 });
  expect(lastUserText().startsWith("Task: summary")).toBe(true);
  await expect(itemList(page, "Flashcards")).toHaveCount(0);
  await expect(itemList(page, "Quiz questions")).toHaveCount(0);

  await generateButton(page).click();
  await expect(itemList(page, "Flashcards")).toBeVisible({ timeout: 5000 });
  await expect(itemList(page, "Flashcards").getByRole("listitem")).toHaveCount(2);
  await expect(summaryBox(page)).toHaveCount(0);

  await summariseButton(page).click();
  await expect(summaryBox(page)).toBeVisible({ timeout: 5000 });
  await expect(itemList(page, "Flashcards")).toHaveCount(0);

  mark(ANSWER_DIR, "delay-ms", "1500");
  await summariseButton(page).click();
  await expect(button(summarySection(page), "Summarising")).toBeVisible();
  await expect(button(summarySection(page), "Summarising")).toBeDisabled();
  await expect(generateButton(page)).toBeVisible();
  await expect(generateButton(page)).toBeDisabled();
  await expect(button(studyScreen(page), "Generating")).toHaveCount(0);
  await expect(button(summarySection(page), "Summarise")).toHaveCount(0);
  await expect(summaryBox(page)).toBeVisible({ timeout: 10000 });

  await generateButton(page).click();
  await expect(button(studyScreen(page), "Generating")).toBeVisible();
  await expect(button(studyScreen(page), "Generating")).toBeDisabled();
  await expect(summariseButton(page)).toBeVisible();
  await expect(summariseButton(page)).toBeDisabled();
  await expect(button(summarySection(page), "Summarising")).toHaveCount(0);
  await expect(button(studyScreen(page), "Generate")).toHaveCount(0);
  await expect(itemList(page, "Flashcards")).toBeVisible({ timeout: 10000 });
  unmark(ANSWER_DIR, "delay-ms");
  await context.close();
});

test("E2E-21: the summary fits 375 px, keeps targets at 44 px or more, and reads in both themes with a 98 character title and course", async ({ browser }) => {
  test.setTimeout(120000);
  for (const theme of ["light", "dark"] as const) {
    freshState();
    setClock(T1);
    await seedNote({ title: "LongTitle" + "x".repeat(89), course: "Advanced".repeat(12) + "ab", text: "A glossary entry for wrapping" });
    await seedNote({ title: "Wrap B", course: "Databases", text: "A glossary entry for wrapping short" });
    mark(ANSWER_DIR, "reply-text", JSON.stringify({ summary: "w".repeat(300) + " short words follow here", sources: [1, 2] }));
    const { context, page } = await ownerPage(browser, 375, { light: theme === "light" });
    await openKnowledgeBase(page);
    await setTheme(page, theme);
    await openStudy(page);
    await topicBox(page).fill("glossary");
    await summariseButton(page).click();
    await expect(summaryBox(page), `the summary appears (${theme})`).toBeVisible({ timeout: 5000 });
    await expect(sourcesList(page).getByRole("listitem"), `two sources (${theme})`).toHaveCount(2);

    expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width (${theme})`).toBeLessThanOrEqual(375);
    const measured = await page.evaluate(() => {
      const section = document.querySelector('section[aria-label="Summarise from your notes"]');
      const study = document.querySelector('section[aria-label="Study from your notes"]');
      if (section === null || study === null) return null;
      const box = section.querySelector('article[aria-label="Summary"]');
      if (box === null) return null;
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
      const backgroundOf = (el: Element): string => {
        for (let node: Element | null = el; node !== null; node = node.parentElement) {
          const value = getComputedStyle(node).backgroundColor;
          if (value !== "rgba(0, 0, 0, 0)" && value !== "transparent") return value;
        }
        return "rgb(255, 255, 255)";
      };
      const describe = (name: string, el: Element | null | undefined) => {
        if (el === null || el === undefined) return { name, found: false, x: 0, right: 0, height: 0, fontSize: 0, ratio: 0, whiteSpace: "" };
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const a = luminance(toRgb(style.color));
        const c = luminance(toRgb(backgroundOf(el)));
        return {
          name,
          found: true,
          x: rect.x,
          right: rect.x + rect.width,
          height: rect.height,
          fontSize: parseFloat(style.fontSize),
          ratio: (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05),
          whiteSpace: style.whiteSpace,
        };
      };
      const textOf = (el: Element): string => (el.textContent ?? "").trim();
      const list = box.querySelector('ul[aria-label="Sources"]');
      const buttons = list === null ? [] : Array.from(list.querySelectorAll("button"));
      const spans = list === null ? [] : Array.from(list.querySelectorAll("li span"));
      const summarise = Array.from(section.querySelectorAll("button")).find((one) => textOf(one) === "Summarise");
      return {
        docScroll: document.documentElement.scrollWidth,
        box: { scroll: box.scrollWidth, client: box.clientWidth },
        section: { scroll: section.scrollWidth, client: section.clientWidth },
        study: { scroll: study.scrollWidth, client: study.clientWidth },
        paragraph: describe("summary text", box.querySelector("p")),
        heading: describe("Sources heading", Array.from(box.querySelectorAll("h4")).find((one) => textOf(one) === "Sources")),
        buttons: buttons.map((one) => describe(textOf(one), one)),
        spans: spans.map((one) => describe(textOf(one), one)),
        summarise: describe("Summarise", summarise),
      };
    });
    expect(measured, `the summary exists (${theme})`).not.toBeNull();
    const m = measured as NonNullable<typeof measured>;
    expect(m.docScroll, `document width (${theme})`).toBeLessThanOrEqual(375);
    expect(m.box.scroll, `summary box width (${theme})`).toBeLessThanOrEqual(m.box.client);
    expect(m.section.scroll, `summary section width (${theme})`).toBeLessThanOrEqual(m.section.client);
    expect(m.study.scroll, `study section width (${theme})`).toBeLessThanOrEqual(m.study.client);
    expect(m.buttons.length, `source buttons (${theme})`).toBe(2);
    expect(m.spans.length, `course texts (${theme})`).toBe(2);
    for (const one of [m.paragraph, ...m.buttons, ...m.spans]) {
      expect(one.found, `${one.name} exists (${theme})`).toBe(true);
      expect(one.x, `${one.name} left edge (${theme})`).toBeGreaterThanOrEqual(0);
      expect(one.right, `${one.name} right edge (${theme})`).toBeLessThanOrEqual(375);
    }
    const longButton = m.buttons.find((one) => one.name.startsWith("LongTitle"));
    const shortButton = m.buttons.find((one) => one.name === "Wrap B");
    expect(longButton, `the long-titled button (${theme})`).toBeDefined();
    expect(shortButton, `the short-titled button (${theme})`).toBeDefined();
    expect((longButton?.height ?? 0) > (shortButton?.height ?? 0), `the long title wrapped (${theme})`).toBe(true);
    for (const one of [...m.buttons, m.summarise]) {
      expect(one.found, `${one.name} exists (${theme})`).toBe(true);
      expect(one.height, `${one.name} height (${theme})`).toBeGreaterThanOrEqual(44);
    }
    for (const one of [m.paragraph, ...m.buttons, m.summarise]) {
      expect(one.fontSize, `${one.name} font size (${theme})`).toBeGreaterThanOrEqual(14);
    }
    expect(m.paragraph.whiteSpace, `summary text white-space (${theme})`).toBe("pre-wrap");
    for (const one of [m.paragraph, m.heading, ...m.buttons, ...m.spans]) {
      expect(one.found, `${one.name} exists (${theme})`).toBe(true);
      expect(one.ratio, `${one.name} contrast (${theme})`).toBeGreaterThanOrEqual(4.5);
    }
    expect(await themeOf(page), `theme (${theme})`).toBe(theme);
    await context.close();
  }
});

test("E2E-22: the new browser files stay client-safe and token-styled, and the panel holds the wiring", () => {
  const files: Record<string, string> = {
    "summary.ts": read("src/lib/admin/summary.ts"),
    "summaryClient.ts": read("src/lib/admin/summaryClient.ts"),
    "SummaryView.tsx": read("src/app/components/admin/SummaryView.tsx"),
    "StudyPanel.tsx": read("src/app/components/admin/StudyPanel.tsx"),
  };
  const banned = [
    "lib/server",
    "server-only",
    "process.env",
    "console.",
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "document.cookie",
    "dangerouslySetInnerHTML",
    "https://",
    "dark:",
    "rgb(",
    "hsl(",
    "maxLength",
    "usage_counts",
    "lib/markdown",
    "rehype",
    "remark",
  ];
  for (const [name, text] of Object.entries(files)) {
    for (const one of banned) expect(text, `${name} holds no ${one}`).not.toContain(one);
    expect(text, `${name} holds no hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text.toLowerCase(), `${name} names no provider (anthropic)`).not.toContain("anthropic");
    expect(text.toLowerCase(), `${name} names no provider (deepinfra)`).not.toContain("deepinfra");
  }

  const summary = files["summary.ts"];
  for (const needed of [
    "Writing a summary from your notes…",
    "Your notes do not cover this.",
    "The summary could not be written. Summaries are not set up yet.",
    "The summary could not be written. Try again in a moment.",
    "SUMMARY_MAX_CODE_POINTS",
    "SUMMARY_MAX_SOURCES",
  ]) {
    expect(summary, `summary.ts holds ${needed}`).toContain(needed);
  }
  expect(summary).not.toContain("fetch(");

  const client = files["summaryClient.ts"];
  for (const needed of [
    "/api/admin/study-notes/summary/",
    'cache: "no-store"',
    "AbortSignal.timeout(12000)",
    "SummaryNotSetUpError",
    "fetch(",
  ]) {
    expect(client, `summaryClient.ts holds ${needed}`).toContain(needed);
  }

  const view = files["SummaryView.tsx"];
  expect(view.startsWith('"use client";')).toBe(true);
  for (const needed of ['aria-label="Summary"', 'aria-label="Sources"', "onOpenNote", 'whiteSpace: "pre-wrap"', "Sources"]) {
    expect(view, `SummaryView.tsx holds ${needed}`).toContain(needed);
  }
  expect(view).not.toContain("fetch(");
  expect(view).not.toContain("./StudyPanel");

  const panel = files["StudyPanel.tsx"];
  expect(panel.startsWith('"use client";')).toBe(true);
  for (const needed of [
    'aria-label="Study from your notes"',
    'type="radio"',
    "<fieldset",
    "<legend",
    "createHttpStudyStore",
    "createHttpNotesStore",
    "groupNotes",
    "aria-expanded",
    "Show answer",
    "Hide answer",
    "Generating",
    "onOpenNote",
    "onGenerated",
    'aria-label="Summarise from your notes"',
    "createHttpSummaryStore",
    "SummaryNotSetUpError",
    "SummaryView",
    "Summarise",
    "Summarising",
  ]) {
    expect(panel, `StudyPanel.tsx holds ${needed}`).toContain(needed);
  }
  for (const absent of ["fetch(", "<select"]) expect(panel, `StudyPanel.tsx holds no ${absent}`).not.toContain(absent);
});

test("E2E-23: the standing docs describe the summary route, the Summarise button and the summary count without a banned phrase or a setting value", async () => {
  const claude = read("CLAUDE.md");
  const reference = read("Reference.md");

  const summaryLines = claude
    .split("\n")
    .filter((line) => line.includes("/api/admin/study-notes/summary/") && line.includes("src/app/api/admin/study-notes/summary/route.ts"));
  expect(summaryLines.length, "CLAUDE.md holds a Routes line with the summary address and its route file").toBeGreaterThanOrEqual(1);
  expect(
    summaryLines.some((line) => line.includes("POST only") && line.includes("owner check")),
    "the summary Routes line holds POST only and owner check",
  ).toBe(true);

  const studyLines = claude
    .split("\n")
    .filter((line) => line.includes("/api/admin/study-notes/study/") && line.includes("src/app/api/admin/study-notes/study/route.ts"));
  expect(studyLines.length, "CLAUDE.md still holds the study Routes line").toBeGreaterThanOrEqual(1);

  const storageStart = claude.indexOf("**Content storage.**");
  expect(storageStart, "CLAUDE.md holds the Content storage paragraph").toBeGreaterThanOrEqual(0);
  const storageEnd = claude.indexOf("\n\n", storageStart);
  const storage = claude.slice(storageStart, storageEnd === -1 ? undefined : storageEnd);
  for (const needed of ["A summary request", "counted as a study request", "A study request (quiz questions or flashcards)"]) {
    expect(storage, `the Content storage paragraph holds ${needed}`).toContain(needed);
  }

  for (const needed of [
    "SummaryView",
    "summaryStore.ts",
    "summaryFromParts",
    "summaryClient",
    "/api/admin/study-notes/summary/",
    "Summarise",
    "The summary could not be written.",
    "StudyPanel",
    "studyFromParts",
    "UsageLine",
    "onGenerated",
    "onAnswered",
    "Your notes do not cover this.",
  ]) {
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
