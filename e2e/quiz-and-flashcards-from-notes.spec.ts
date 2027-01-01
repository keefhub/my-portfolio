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
import { toTheme as setTheme } from "./support/theme";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file, its sibling usage file, one stand-in search
// directory, one stand-in answer directory and one stand-in storage directory, so every test that uses them starts with
// freshState(). Never run this file in the same command as an older ask spec (e2e/ask-notes-with-sources.spec.ts,
// e2e/ask-within-one-course.spec.ts, e2e/ask-about-blog-posts.spec.ts) or the usage spec
// (e2e/question-usage-counts.spec.ts), which share the same stand-in state.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const STORE_DIR = afterPrefix(process.env.SUPABASE_URL ?? "");
const USAGE_FILE = DB_FILE + ".usage.json";

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const STUDY_API = "/api/admin/study-notes/study/";
const USAGE_API = "/api/admin/study-notes/usage/";

type NoteContent = { title: string; course: string; text: string };
type UsageRow = { day: string; kind: string; uses: number };

const T1 = "2026-12-02T12:00:00.000Z";
const BIO_OSM: NoteContent = {
  title: "Osmosis",
  course: "Biology",
  text: "Osmosis is the movement of water across a semipermeable membrane",
};
const BIO_MEM: NoteContent = {
  title: "Cell membranes, transport proteins and the fluid mosaic model of the plasma membrane",
  course: "Biology",
  text: "Aquaporins are transport proteins and osmosis moves water through them",
};
const CHEM_SOL: NoteContent = {
  title: "Solutions",
  course: "Chemistry",
  text: "A solute dissolves in a solvent and osmosis depends on the solute concentration",
};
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
type StudyReply = Reply & { headers: Record<string, string> };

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
async function usageGet(): Promise<Reply> {
  const res = await api.fetch(USAGE_API, { method: "GET", headers: { cookie: await ownerCookie() }, maxRedirects: 0 });
  const text = await res.text();
  return { status: res.status(), text, json: parseJson(text) };
}

/** One request to the study route with a raw body; `cookie` null sends none. */
async function studyPost(cookie: string | null, raw: string): Promise<StudyReply> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie !== null) headers.cookie = cookie;
  const res = await api.fetch(STUDY_API, { method: "POST", headers, data: raw, maxRedirects: 0 });
  const text = await res.text();
  return { status: res.status(), text, json: parseJson(text), headers: res.headers() };
}

const generate = async (body: unknown): Promise<StudyReply> => studyPost(await ownerCookie(), JSON.stringify(body));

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

function gitGrep(args: string[]): string[] {
  const result = spawnSync("git", ["grep", "--untracked", ...args], { cwd: process.cwd(), encoding: "utf8" });
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .sort();
}

const NOT_COVERED_JSON = { status: "not-covered" };
const INVALID_JSON = { error: "invalid" };
const UNAVAILABLE_JSON = { error: "unavailable" };
const NOT_SET_UP_JSON = { error: "not-set-up" };

test("E2E-02: only the chosen course's note text and the topic are sent, and each item names the note it came from", async () => {
  freshState();
  setClock(T1);
  const idOsm = await seedNote(BIO_OSM);
  const idMem = await seedNote(BIO_MEM);
  await seedNote(CHEM_SOL);
  clearReceived();

  // (1) a topic inside a course.
  const first = await generate({ kind: "flashcards", course: "Biology", topic: "osmosis" });
  expect(first.status).toBe(200);
  const firstJson = first.json as { status: string; kind: string; items: { prompt: string }[] };
  expect(Object.keys(firstJson).sort()).toEqual(["items", "kind", "status"]);
  expect(firstJson.status).toBe("generated");
  expect(firstJson.kind).toBe("flashcards");
  const sorted = [...firstJson.items].sort((a, b) => (a.prompt < b.prompt ? -1 : a.prompt > b.prompt ? 1 : 0));
  expect(sorted).toEqual([
    {
      prompt: "Card: Cell membranes, transport proteins and the fluid mosaic model of the plasma membrane",
      answer: BIO_MEM.text,
      source: { id: idMem, title: BIO_MEM.title, course: "Biology" },
    },
    {
      prompt: "Card: Osmosis",
      answer: BIO_OSM.text,
      source: { id: idOsm, title: "Osmosis", course: "Biology" },
    },
  ]);

  expect(embedLines()).toEqual([{ input: [QI + "osmosis"] }]);
  const afterFirst = answerLines();
  expect(afterFirst).toHaveLength(1);
  expect(Object.keys(afterFirst[0].body).sort()).toEqual(["max_tokens", "messages", "model", "output_config", "system"]);
  expect(afterFirst[0].body.model).toBe("claude-haiku-5-5");
  const firstText = userText(afterFirst[0]);
  expect(firstText.startsWith("Kind: flashcards\nTopic: osmosis\n\nNotes:\n\n[1] ")).toBe(true);
  expect(firstText).toContain(BIO_OSM.text);
  expect(firstText).toContain(BIO_MEM.text);
  expect(firstText).toContain("[2] ");
  const wholeLine = JSON.stringify(afterFirst[0]);
  for (const secret of ["Solutions", "solute", "Chemistry", "Biology", setting("ADMIN_EMAIL")]) {
    expect(firstText, `the user text holds no ${secret}`).not.toContain(secret);
    expect(wholeLine, `the recorded request holds no ${secret}`).not.toContain(secret);
  }

  // (2) a course and no topic: no search call at all.
  const second = await generate({ kind: "quiz", course: "Biology" });
  expect(second.status).toBe(200);
  const secondItems = (second.json as { items: { prompt: string }[] }).items;
  expect(secondItems).toHaveLength(2);
  for (const item of secondItems) expect(item.prompt.startsWith("Question about ")).toBe(true);
  expect(embedLines(), "no search call without a topic").toHaveLength(1);
  const afterSecond = answerLines();
  expect(afterSecond).toHaveLength(2);
  const secondText = userText(afterSecond[1]);
  expect(secondText.startsWith("Kind: quiz questions\n\nNotes:\n\n[1] ")).toBe(true);
  for (const absent of ["Topic:", "Solutions", "solute", "Biology"]) {
    expect(secondText, `the second user text holds no ${absent}`).not.toContain(absent);
  }
});

test("E2E-07: a request needs a valid kind, a valid course or topic, and a refused one reaches no service", async () => {
  freshState();
  setClock(T1);

  // (A) valid with no notes: not covered, nothing sent.
  const valid: unknown[] = [
    { kind: "quiz", topic: "😀".repeat(200) },
    { kind: "quiz", topic: "  " + "x".repeat(200) + "  " },
    { kind: "quiz", topic: "x".repeat(200), course: null },
    { kind: "flashcards", topic: "osmosis", course: " Biology " },
  ];
  for (const body of valid) {
    const reply = await generate(body);
    expect(reply.status, `valid ${JSON.stringify(body).slice(0, 60)}`).toBe(200);
    expect(reply.json).toEqual(NOT_COVERED_JSON);
  }
  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([]);
  expect(usageRows()).toEqual([]);

  // (B) invalid.
  const invalid: unknown[] = [
    { kind: "quiz", topic: "😀".repeat(201) },
    { kind: "quiz", topic: "x".repeat(201) },
    { kind: "quiz" },
    { kind: "quiz", topic: null },
    { kind: "quiz", topic: "   " },
    { kind: "summary", topic: "a" },
    { kind: 5, topic: "a" },
    { topic: "a" },
    { kind: "quiz", topic: 5 },
    { kind: "quiz", topic: "a\u0000b" },
    { kind: "quiz", course: "   " },
    { kind: "quiz", course: 5 },
    { kind: "quiz", course: "x".repeat(101) },
  ];
  for (const body of invalid) {
    const reply = await generate(body);
    expect(reply.status, `invalid ${JSON.stringify(body).slice(0, 60)}`).toBe(400);
    expect(reply.json).toEqual(INVALID_JSON);
  }
  const owner = await ownerCookie();
  for (const raw of ["not json", "[]", "null"]) {
    const reply = await studyPost(owner, raw);
    expect(reply.status, `raw body ${raw}`).toBe(400);
    expect(reply.json).toEqual(INVALID_JSON);
  }
  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([]);
  expect(usageRows()).toEqual([]);

  // (C) a blank topic with a course is a course-only request.
  await seedNote(BIO_OSM);
  clearReceived();
  const course = await generate({ kind: "quiz", course: "Biology", topic: "   " });
  expect(course.status).toBe(200);
  const json = course.json as { status: string; items: { prompt: string }[] };
  expect(json.status).toBe("generated");
  expect(json.items).toHaveLength(1);
  expect(json.items[0].prompt).toBe("Question about Osmosis?");
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toHaveLength(1);
});

test("E2E-09: a note that is not searchable, or not in the course, is never sent, and the topic still needs a match", async () => {
  freshState();
  setClock(T1);
  const id = await seedNote(BIO_OSM);
  const changed = await ownerSend("PUT", API + "?id=" + id, {
    note: { title: "Osmosis", course: "Biology", text: "Osmosis moves water by the new rule" },
  });
  expect(changed.status).toBe(200);
  clearReceived();

  const cases: unknown[] = [
    { kind: "quiz", course: "Biology", topic: "osmosis" },
    { kind: "quiz", course: "Biology" },
    { kind: "quiz", topic: "osmosis" },
    { kind: "quiz", course: "Physics", topic: "osmosis" },
  ];
  for (const body of cases) {
    const reply = await generate(body);
    expect(reply.status, JSON.stringify(body)).toBe(200);
    expect(reply.json, JSON.stringify(body)).toEqual(NOT_COVERED_JSON);
  }
  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([{ input: [QI + "osmosis"] }, { input: [QI + "osmosis"] }]);
  expect(usageRows()).toEqual([]);

  const searching = await ownerSend("POST", SEARCH_API + "?id=" + id);
  expect(searching.status).toBe(200);
  const last = await generate({ kind: "flashcards", course: "  BIOLOGY " });
  expect(last.status).toBe(200);
  expect(last.json).toEqual({
    status: "generated",
    kind: "flashcards",
    items: [
      {
        prompt: "Card: Osmosis",
        answer: "Osmosis moves water by the new rule",
        source: { id, title: "Osmosis", course: "Biology" },
      },
    ],
  });
});

test("E2E-11: a failure anywhere is a plain failure, never partial, never not covered, and never counted", async () => {
  freshState();
  setClock(T1);
  await seedNote(BIO_OSM);
  clearReceived();
  const BODY = { kind: "quiz", course: "Biology", topic: "osmosis" };
  const COURSE_ONLY = { kind: "quiz", course: "Biology" };
  const twoThenBad =
    '{"items":[{"prompt":"P1","answer":"A1","source":1},{"prompt":"P2","answer":"A2","source":1},{"prompt":"P3","answer":"A3","source":9}]}';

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
    { name: "c: search down, no topic", body: COURSE_ONLY, before: () => mark(EMBED_DIR, "down", "1"), after: () => unmark(EMBED_DIR, "down"), expectStatus: 200, expectJson: "generated" },
    { name: "d: not json", body: BODY, before: () => mark(ANSWER_DIR, "reply-text", "not json"), after: () => unmark(ANSWER_DIR, "reply-text"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "e: a bad source", body: BODY, before: () => mark(ANSWER_DIR, "reply-text", twoThenBad), after: () => unmark(ANSWER_DIR, "reply-text"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "f: unfinished reply", body: BODY, before: () => mark(ANSWER_DIR, "stop-reason", "max_tokens"), after: () => unmark(ANSWER_DIR, "stop-reason"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "g: empty reply", body: BODY, before: () => mark(ANSWER_DIR, "reply-text", ""), after: () => unmark(ANSWER_DIR, "reply-text"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
    { name: "h: database down", body: BODY, before: () => dbBreak(), after: () => dbFix(), expectStatus: 503, expectJson: UNAVAILABLE_JSON, noAnswer: true },
    { name: "i: search read down", body: BODY, before: () => dbSet("searchUnreachable", true), after: () => dbUnset("searchUnreachable"), expectStatus: 503, expectJson: UNAVAILABLE_JSON, noAnswer: true },
    { name: "j: answer unset", body: BODY, before: () => mark(ANSWER_DIR, "unset", "1"), after: () => unmark(ANSWER_DIR, "unset"), expectStatus: 503, expectJson: NOT_SET_UP_JSON },
    { name: "k: answer down", body: BODY, before: () => mark(ANSWER_DIR, "down", "1"), after: () => unmark(ANSWER_DIR, "down"), expectStatus: 503, expectJson: UNAVAILABLE_JSON },
  ];

  for (const one of cases) {
    one.before();
    const reply = await generate(one.body);
    const answersSeen = answerLines().length;
    const embedsSeen = embedLines().length;
    one.after();
    clearReceived();
    expect(reply.headers["cache-control"], `${one.name}: cache-control`).toBe("no-store");
    expect(reply.status, `${one.name}: status`).toBe(one.expectStatus);
    if (one.expectJson === "generated") {
      const json = reply.json as { status: string; items: unknown[] };
      expect(json.status, `${one.name}: generated`).toBe("generated");
      expect(json.items, `${one.name}: one item`).toHaveLength(1);
      expect(embedsSeen, `${one.name}: no search call without a topic`).toBe(0);
      expect(answersSeen, `${one.name}: one answer request`).toBe(1);
    } else {
      expect(reply.json, `${one.name}: body`).toEqual(one.expectJson);
      for (const leaked of ["P1", "A1", "Osmosis", "items", "not-covered"]) {
        expect(reply.text, `${one.name}: the failure holds no ${leaked}`).not.toContain(leaked);
      }
      if (one.noAnswer === true) expect(answersSeen, `${one.name}: nothing was sent to the answer service`).toBe(0);
    }
  }
  expect(studyUses(), "only the one success was counted").toBe(1);
  expect((usageRows() as UsageRow[]).filter((row) => row.kind === "study")).toEqual([
    { day: "2026-12-02", kind: "study", uses: 1 },
  ]);
});

test("E2E-12: the reply is read strictly, ten items at most, and anything else fails whole", async () => {
  freshState();
  setClock(T1);
  const id = await seedNote(BIO_OSM);
  const source = { id, title: "Osmosis", course: "Biology" };
  const ok = (prompt: string, answer: string): unknown => ({ prompt, answer, source });
  const run = async (text: string): Promise<StudyReply> => {
    mark(ANSWER_DIR, "reply-text", text);
    try {
      return await generate({ kind: "flashcards", course: "Biology" });
    } finally {
      unmark(ANSWER_DIR, "reply-text");
    }
  };
  const set = (items: unknown[]): string => JSON.stringify({ items });
  const one = set([{ prompt: "P1", answer: "A1", source: 1 }]);

  // (1) to (4): read sets.
  const readable: { name: string; text: string }[] = [
    { name: "(1) plain", text: one },
    { name: "(2) fenced", text: "```json\n" + one + "\n```" },
    { name: "(3) extra keys", text: '{"items":[{"prompt":"P1","answer":"A1","source":1,"extra":true}],"note":"x"}' },
    { name: "(4) trimmed", text: set([{ prompt: "  P1  ", answer: "\nA1\n", source: 1 }]) },
  ];
  for (const entry of readable) {
    const reply = await run(entry.text);
    expect(reply.status, entry.name).toBe(200);
    expect(reply.json, entry.name).toEqual({ status: "generated", kind: "flashcards", items: [ok("P1", "A1")] });
  }

  // (5) ten and eleven items.
  const many = (count: number): unknown[] =>
    Array.from({ length: count }, (_, index) => ({ prompt: "P" + (index + 1), answer: "A" + (index + 1), source: 1 }));
  const expectedTen = Array.from({ length: 10 }, (_, index) => ok("P" + (index + 1), "A" + (index + 1)));
  const ten = await run(set(many(10)));
  expect(ten.status).toBe(200);
  expect((ten.json as { items: unknown[] }).items).toEqual(expectedTen);
  const eleven = await run(set(many(11)));
  expect(eleven.status).toBe(200);
  expect((eleven.json as { items: unknown[] }).items).toEqual(expectedTen);
  expect(eleven.text).not.toContain("P11");

  // (6) the longest answer.
  const longest = await run(set([{ prompt: "P1", answer: "a".repeat(2000), source: 1 }]));
  expect(longest.status).toBe(200);
  expect((longest.json as { items: unknown[] }).items).toEqual([ok("P1", "a".repeat(2000))]);

  // (7) not covered.
  for (const text of [set([]), "NOT_COVERED", "NOT_COVERED."]) {
    const reply = await run(text);
    expect(reply.status, text).toBe(200);
    expect(reply.json, text).toEqual(NOT_COVERED_JSON);
  }

  // (8) failures.
  const failures: { name: string; text: string }[] = [
    { name: "text before the fence", text: "Here you go:\n```json\n" + one + "\n```" },
    { name: "no answer", text: '{"items":[{"prompt":"P1","source":1}]}' },
    { name: "blank answer", text: set([{ prompt: "P1", answer: "   ", source: 1 }]) },
    { name: "empty prompt", text: set([{ prompt: "", answer: "A1", source: 1 }]) },
    { name: "source 0", text: set([{ prompt: "P1", answer: "A1", source: 0 }]) },
    { name: "source 2", text: set([{ prompt: "P1", answer: "A1", source: 2 }]) },
    { name: "source 1.5", text: set([{ prompt: "P1", answer: "A1", source: 1.5 }]) },
    { name: "source text", text: set([{ prompt: "P1", answer: "A1", source: "1" }]) },
    { name: "source null", text: set([{ prompt: "P1", answer: "A1", source: null }]) },
    { name: "items is text", text: '{"items":"x"}' },
    { name: "an array", text: "[]" },
    { name: "a null item", text: '{"items":[null]}' },
    { name: "an empty object", text: "{}" },
    { name: "answer too long", text: set([{ prompt: "P1", answer: "a".repeat(2001), source: 1 }]) },
    { name: "an invalid eleventh item", text: set([...many(10), { prompt: "P11", answer: "A11", source: 5 }]) },
  ];
  for (const failure of failures) {
    const reply = await run(failure.text);
    expect(reply.status, failure.name).toBe(503);
    expect(reply.json, failure.name).toEqual(UNAVAILABLE_JSON);
    expect(reply.text, failure.name).not.toContain("P1");
    expect(reply.text, failure.name).not.toContain("A1");
  }
});

test("E2E-13: one count is saved for each reply of the answer service that was read, and nothing else is counted", async () => {
  freshState();
  setClock(T1);
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 7 }]);
  await seedNote(BIO_OSM);

  // (1) and (2): generated.
  const first = await generate({ kind: "quiz", course: "Biology" });
  expect(first.status).toBe(200);
  expect((first.json as { status: string }).status).toBe("generated");
  expect(studyUses()).toBe(1);
  const second = await generate({ kind: "flashcards", topic: "osmosis" });
  expect(second.status).toBe(200);
  expect((second.json as { status: string }).status).toBe("generated");
  expect(studyUses()).toBe(2);

  // (3) and (4): the answer service says not covered.
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  const third = await generate({ kind: "quiz", course: "Biology" });
  unmark(ANSWER_DIR, "reply-text");
  expect(third.status).toBe(200);
  expect(third.json).toEqual(NOT_COVERED_JSON);
  expect(studyUses()).toBe(3);
  mark(ANSWER_DIR, "reply-text", '{"items":[]}');
  const fourth = await generate({ kind: "quiz", course: "Biology" });
  unmark(ANSWER_DIR, "reply-text");
  expect(fourth.status).toBe(200);
  expect(fourth.json).toEqual(NOT_COVERED_JSON);
  expect(studyUses()).toBe(4);

  // (5) the search decides: no answer request, no count.
  const answersBefore = answerLines().length;
  const fifth = await generate({ kind: "quiz", topic: "Kerberos" });
  expect(fifth.status).toBe(200);
  expect(fifth.json).toEqual(NOT_COVERED_JSON);
  expect(answerLines().length).toBe(answersBefore);
  expect(studyUses()).toBe(4);

  // (6) no note of the course.
  const sixth = await generate({ kind: "quiz", course: "Physics" });
  expect(sixth.status).toBe(200);
  expect(sixth.json).toEqual(NOT_COVERED_JSON);
  expect(studyUses()).toBe(4);

  // (7) failures.
  const failing: { name: string; body: unknown; before: () => void; after: () => void }[] = [
    { name: "not json", body: { kind: "quiz", course: "Biology" }, before: () => mark(ANSWER_DIR, "reply-text", "not json"), after: () => unmark(ANSWER_DIR, "reply-text") },
    { name: "answer down", body: { kind: "quiz", course: "Biology" }, before: () => mark(ANSWER_DIR, "down", "1"), after: () => unmark(ANSWER_DIR, "down") },
    { name: "answer unset", body: { kind: "quiz", course: "Biology" }, before: () => mark(ANSWER_DIR, "unset", "1"), after: () => unmark(ANSWER_DIR, "unset") },
    { name: "search down", body: { kind: "quiz", topic: "osmosis" }, before: () => mark(EMBED_DIR, "down", "1"), after: () => unmark(EMBED_DIR, "down") },
    { name: "database down", body: { kind: "quiz", course: "Biology" }, before: () => dbBreak(), after: () => dbFix() },
  ];
  for (const one of failing) {
    one.before();
    const reply = await generate(one.body);
    one.after();
    expect(reply.status, one.name).toBe(503);
    expect(studyUses(), `${one.name}: not counted`).toBe(4);
  }

  // (8) invalid.
  expect((await generate({})).status).toBe(400);
  expect((await generate({ kind: "x", topic: "a" })).status).toBe(400);
  expect(studyUses()).toBe(4);

  // (9) refused.
  const body = JSON.stringify({ kind: "quiz", course: "Biology" });
  expect((await studyPost(null, body)).status).toBe(401);
  expect((await studyPost(await otherCookie(), body)).status).toBe(403);
  expect(studyUses()).toBe(4);

  // (10) the figures.
  const figures = await usageGet();
  expect(figures.status).toBe(200);
  expect(figures.json).toEqual({ questions: { today: 7, month: 7 }, study: { today: 4, month: 4 } });
  expect(questionUses()).toBe(7);

  // (11) five at once.
  const replies = await Promise.all(
    [1, 2, 3, 4, 5].map(() => generate({ kind: "quiz", course: "Biology" })),
  );
  for (const reply of replies) {
    expect(reply.status).toBe(200);
    expect((reply.json as { status: string }).status).toBe("generated");
  }
  expect(studyUses()).toBe(9);
  const afterFive = await usageGet();
  expect(afterFive.json).toEqual({ questions: { today: 7, month: 7 }, study: { today: 9, month: 9 } });
  expect(questionUses()).toBe(7);

  // (12) a count that fails does not change the reply.
  dbSet("usageUnreachable", true);
  const uncounted = await generate({ kind: "quiz", course: "Biology" });
  dbUnset("usageUnreachable");
  expect(uncounted.status).toBe(200);
  expect(uncounted.json).toEqual(replies[0].json);
  expect(studyUses()).toBe(9);
  const counted = await generate({ kind: "quiz", course: "Biology" });
  expect(counted.status).toBe(200);
  expect((counted.json as { status: string }).status).toBe("generated");
  expect(studyUses()).toBe(10);
});

test("E2E-16: only the owner can use the study route, whether or not the database is up, and it answers no other method", async () => {
  freshState();
  setClock(T1);
  await seedNote(BIO_OSM);
  seedUsage([{ day: "2026-12-02", kind: "study", uses: 3 }]);
  clearReceived();
  const raw = '{"kind":"flashcards","course":"Biology"}';
  const stranger = await otherCookie();

  for (const state of ["up", "down"]) {
    if (state === "down") dbBreak();
    const signedOut = await studyPost(null, raw);
    const other = await studyPost(stranger, raw);
    if (state === "down") dbFix();
    expect(signedOut.status, `signed out, database ${state}`).toBe(401);
    expect(signedOut.json).toEqual({ error: "not-signed-in" });
    expect(other.status, `another account, database ${state}`).toBe(403);
    expect(other.json).toEqual({ error: "not-allowed" });
    for (const reply of [signedOut, other]) {
      for (const leaked of ["Osmosis", "items", "today", "month", "3"]) {
        expect(reply.text, `${state}: no ${leaked}`).not.toContain(leaked);
      }
    }
  }
  const unreadable = await studyPost(null, "not json");
  expect(unreadable.status, "signed out with a body that is not json").toBe(401);

  for (const method of ["GET", "PUT", "PATCH", "DELETE"]) {
    const reply = await ownerSend(method, STUDY_API);
    expect(reply.status, `${method} of the study route`).toBe(405);
  }
  expect(answerLines()).toEqual([]);
  expect(embedLines()).toEqual([]);
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "study", uses: 3 }]);
});

test("E2E-17: a request is cut off by its deadlines and a cut-off request is a failure that is not counted", async () => {
  test.setTimeout(60000);
  freshState();
  setClock(T1);
  await seedNote(BIO_OSM);

  // (a) a slow answer that still fits.
  mark(ANSWER_DIR, "delay-ms", "1500");
  const t0 = Date.now();
  const slow = await generate({ kind: "quiz", course: "Biology" });
  const elapsedA = Date.now() - t0;
  unmark(ANSWER_DIR, "delay-ms");
  expect(slow.status).toBe(200);
  expect((slow.json as { status: string }).status).toBe("generated");
  expect(elapsedA).toBeLessThan(4000);
  expect(studyUses()).toBe(1);

  // (b) a search that never comes back is cut at 2.5 s.
  mark(EMBED_DIR, "delay-ms", "60000");
  const t1 = Date.now();
  const noSearch = await generate({ kind: "quiz", course: "Biology", topic: "osmosis" });
  const elapsedB = Date.now() - t1;
  unmark(EMBED_DIR, "delay-ms");
  expect(noSearch.status).toBe(503);
  expect(noSearch.json).toEqual(UNAVAILABLE_JSON);
  expect(elapsedB).toBeGreaterThanOrEqual(2000);
  expect(elapsedB).toBeLessThan(5000);
  expect(studyUses()).toBe(1);

  // (c) an answer that never comes back is cut at 8 s.
  mark(ANSWER_DIR, "delay-ms", "60000");
  const t2 = Date.now();
  const noAnswer = await generate({ kind: "quiz", course: "Biology" });
  const elapsedC = Date.now() - t2;
  unmark(ANSWER_DIR, "delay-ms");
  expect(noAnswer.status).toBe(503);
  expect(noAnswer.json).toEqual(UNAVAILABLE_JSON);
  expect(elapsedC).toBeGreaterThanOrEqual(7000);
  expect(elapsedC).toBeLessThan(10500);
  expect(studyUses()).toBe(1);
});

test("E2E-20: the study code sits in the named files, with the owner check first and no provider named outside its module", async () => {
  const store = read("src/lib/server/studyStore.ts");
  expect(store.trimStart().startsWith('import "server-only";')).toBe(true);
  expect(store.split('await recordUse("study")').length - 1, "studyStore.ts counts in one place").toBe(1);
  for (const needed of [
    "readNoteSummaries(",
    "readNoteSearchStates(",
    "readNoteRecord(",
    "readNoteMatches(",
    "splitNote(",
    "embedQuestion(",
    "studyFromParts(",
    "checkCourse(",
    "courseKey(",
  ]) {
    expect(store, `studyStore.ts holds ${needed}`).toContain(needed);
  }
  for (const forbidden of [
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
    "create table",
    "usage_counts",
  ]) {
    expect(store, `studyStore.ts holds no ${forbidden}`).not.toContain(forbidden);
  }
  for (const forbidden of ["anthropic", "deepinfra"]) {
    expect(store.toLowerCase(), `studyStore.ts names no ${forbidden}`).not.toContain(forbidden);
  }

  const route = read("src/app/api/admin/study-notes/study/route.ts");
  expect(route).toContain('export const dynamic = "force-dynamic"');
  expect(route).toMatch(/export\s+async\s+function\s+POST\b/);
  expect(route).toContain("no-store");
  expect(route.indexOf("getPanelState(")).toBeGreaterThan(-1);
  expect(route.indexOf("request.json(")).toBeGreaterThan(-1);
  expect(route.indexOf("getPanelState(")).toBeLessThan(route.indexOf("request.json("));
  for (const forbidden of ["GET", "PUT", "PATCH", "DELETE", "maxDuration", "preferredRegion", "fetch(", "console.", "cookies(", "headers(", "usage_counts"]) {
    expect(route, `the study route holds no ${forbidden}`).not.toContain(forbidden);
  }

  const answer = read("src/lib/server/answer.ts");
  expect(answer.trimStart().startsWith('import "server-only";')).toBe(true);
  for (const needed of [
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
  ]) {
    expect(answer, `answer.ts holds ${needed}`).toContain(needed);
  }
  expect(answer).toMatch(/export\s+(?:async\s+)?function\s+studyFromParts\b/);
  for (const forbidden of ["console.", "maxDuration", "localStorage", "usage_counts"]) {
    expect(answer, `answer.ts holds no ${forbidden}`).not.toContain(forbidden);
  }

  const ask = read("src/lib/server/askStore.ts");
  expect(ask.split("await recordUse(").length - 1, "askStore.ts still counts in one place").toBe(1);
  expect(ask).not.toContain("studyFromParts");

  expect(gitGrep(["-il", "anthropic", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(gitGrep(["-il", "deepinfra", "--", "src"])).toEqual(["src/lib/server/embedding.ts"]);
  expect(gitGrep(["-l", "ANTHROPIC_API_KEY", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(gitGrep(["-l", "studyFromParts", "--", "src"])).toEqual(["src/lib/server/answer.ts", "src/lib/server/studyStore.ts"]);
  expect(gitGrep(["-l", "usage_counts", "--", "src"])).toEqual(["src/lib/server/database.ts", "src/lib/server/usageSql.ts"]);
});

test("E2E-23: the passages sent are the five newest notes, twelve passages at most and sixteen thousand characters at most", async () => {
  test.setTimeout(90000);
  freshState();
  setClock(T1);

  // (1) seven notes: the five newest.
  for (let i = 1; i <= 7; i += 1) await seedNote({ title: "N" + i, course: "Many", text: "alpha beta N" + i });
  const many = await generate({ kind: "quiz", course: "Many" });
  expect(many.status).toBe(200);
  expect((many.json as { items: unknown[] }).items).toHaveLength(5);
  const manyText = lastUserText();
  for (const present of ["N7", "N6", "N5", "N4", "N3"]) expect(manyText, `the text holds ${present}`).toContain(present);
  for (const absent of ["N2", "N1"]) expect(manyText, `the text holds no ${absent}`).not.toContain(absent);

  // (2) fifteen sections: twelve passages.
  const sections = Array.from({ length: 15 }, (_, index) => `## Section ${index + 1}\n\nosmosis fact ${index + 1}`).join("\n\n");
  await seedNote({ title: "Big", course: "Big", text: sections });
  const byCourse = await generate({ kind: "quiz", course: "Big" });
  expect(byCourse.status).toBe(200);
  expect((byCourse.json as { items: unknown[] }).items).toHaveLength(10);
  const bigText = lastUserText();
  expect(bigText).toContain("[12] ");
  expect(bigText).not.toContain("[13] ");
  const byTopic = await generate({ kind: "quiz", course: "Big", topic: "osmosis" });
  expect(byTopic.status).toBe(200);
  expect((byTopic.json as { items: unknown[] }).items).toHaveLength(10);
  const topicText = lastUserText();
  expect(topicText).toContain("[12] ");
  expect(topicText).not.toContain("[13] ");

  // (3) twenty long parts: the character budget.
  const parts = Array.from({ length: 20 }, (_, index) => `## Part ${index + 1}\n\n${"w".repeat(1900)}`).join("\n\n");
  await seedNote({ title: "Huge", course: "Huge", text: parts });
  const huge = await generate({ kind: "quiz", course: "Huge" });
  expect(huge.status).toBe(200);
  expect((huge.json as { items: unknown[] }).items).toHaveLength(8);
  const hugeText = lastUserText();
  expect(hugeText).toContain("[8] ");
  expect(hugeText).not.toContain("[9] ");
});

// ---------------------------------------------------------------------------------------------------------------
// Step 2: the browser store, the Study screen and the third area.
// ---------------------------------------------------------------------------------------------------------------

const PANEL = "/bright-warm-greenhouse/";
const POSTS_API = "/api/admin/blog-posts/";

const NEED = "Choose a course or type a topic.";
const TOO_LONG = "Keep the topic to 200 characters or fewer.";
const NOT_COVERED = "Your notes do not cover this.";
const NOT_SET_UP = "Study material is not set up yet.";
const FAILED = "Study material could not be generated. Try again in a moment.";

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const sectionsNav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const studyScreen = (page: Page): Locator => page.locator('section[aria-label="Study from your notes"]');
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');
const notesSection = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"]');
const kindRadio = (page: Page, name: string): Locator =>
  studyScreen(page).getByRole("group", { name: "Kind", exact: true }).getByRole("radio", { name, exact: true });
const courseRadio = (page: Page, name: string): Locator =>
  studyScreen(page).getByRole("group", { name: "Course", exact: true }).getByRole("radio", { name, exact: true });
const topicBox = (page: Page): Locator => studyScreen(page).getByRole("textbox", { name: "Topic", exact: true });
const generateButton = (page: Page): Locator => button(studyScreen(page), "Generate");
const itemList = (page: Page, label: string): Locator => studyScreen(page).getByRole("list", { name: label, exact: true });
const screenAlert = (page: Page): Locator => studyScreen(page).getByRole("alert");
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


const themeOf = async (page: Page): Promise<string> => (await page.locator("html").getAttribute("data-theme")) ?? "light";

/** The owner `POST` of one blog post; the study route must never send its text. */
async function seedPost(slug: string, draft: boolean, body: string): Promise<void> {
  const saved = await ownerSend("POST", POSTS_API, {
    content: {
      title: "Kerberos post",
      excerpt: "Excerpt",
      date: "2026-03-01",
      slug,
      tags: draft ? [] : ["notes"],
      draft,
      featured: false,
      coverImage: "",
      coverAlt: "",
      body,
    },
  });
  expect(saved.status, "post save status").toBe(200);
}

/** Counts the requests the page sends to the study route. */
function studyRequestCounter(page: Page): () => number {
  let count = 0;
  page.on("request", (request) => {
    if (request.url().endsWith(STUDY_API)) count += 1;
  });
  return () => count;
}

/** The text of the first paragraph of each item of a set, in order. */
const promptsOf = (list: Locator): Promise<string[]> =>
  list.getByRole("listitem").evaluateAll((items) => items.map((item) => (item.querySelector("p")?.textContent ?? "").trim()));

const sortedStrings = (values: string[]): string[] => [...values].sort();

test("E2E-01: a quiz or flashcards set of the course's matching notes appears with each answer hidden and each source named, at 1280 and 375 px", async ({ browser }) => {
  test.setTimeout(90000);
  const examples = [
    { label: "Quiz questions", width: 1280, theme: "light" as const, promptOf: (heading: string) => `Question about ${heading}?` },
    { label: "Flashcards", width: 375, theme: "dark" as const, promptOf: (heading: string) => `Card: ${heading}` },
  ];
  for (const example of examples) {
    const where = `${example.label} at ${example.width}`;
    freshState();
    setClock(T1);
    await seedNote(BIO_OSM);
    await seedNote(BIO_MEM);
    await seedNote(CHEM_SOL);
    clearReceived();
    const { context, page } = await ownerPage(browser, example.width, { light: example.theme === "light" });
    await openKnowledgeBase(page);
    await setTheme(page, example.theme);
    await openStudy(page);
    await kindRadio(page, example.label).click();
    await courseRadio(page, "Biology").click();
    await topicBox(page).fill("osmosis");
    await generateButton(page).click();
    const list = itemList(page, example.label);
    await expect(list, `the list appears (${where})`).toBeVisible({ timeout: 3000 });

    const items = list.getByRole("listitem");
    await expect(items, `two items (${where})`).toHaveCount(2);
    expect(sortedStrings(await promptsOf(list)), `prompts (${where})`).toEqual(
      sortedStrings([example.promptOf("Osmosis"), example.promptOf(BIO_MEM.title)]),
    );
    for (let index = 0; index < 2; index += 1) {
      await expect(button(items.nth(index), "Show answer"), `Show answer of item ${index} (${where})`).toHaveCount(1);
    }
    await expect(studyScreen(page), `no answer text (${where})`).not.toContainText(BIO_OSM.text);
    await expect(studyScreen(page), `no answer text (${where})`).not.toContainText(BIO_MEM.text);
    await expect(studyScreen(page).getByText("Solutions"), `no text of the other course (${where})`).toHaveCount(0);

    const sources = await list.evaluate((element) =>
      Array.from(element.querySelectorAll("button"))
        .filter((one) => !["Show answer", "Hide answer"].includes((one.textContent ?? "").trim()))
        .map((one) => {
          const rect = one.getBoundingClientRect();
          const item = one.closest("li");
          let after = "";
          if (item !== null) {
            const range = document.createRange();
            range.selectNodeContents(item);
            range.setStartAfter(one);
            after = range.toString();
          }
          return { name: (one.textContent ?? "").trim(), x: rect.x, right: rect.x + rect.width, height: rect.height, after };
        }),
    );
    expect(sortedStrings(sources.map((one) => one.name)), `source buttons (${where})`).toEqual(sortedStrings(["Osmosis", BIO_MEM.title]));
    for (const source of sources) {
      expect(source.after, `${source.name} is followed by its course (${where})`).toContain("Biology");
      expect(source.x, `${source.name} left edge (${where})`).toBeGreaterThanOrEqual(0);
      expect(source.right, `${source.name} right edge (${where})`).toBeLessThanOrEqual(example.width);
    }

    expect(await themeOf(page), `theme (${where})`).toBe(example.theme);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width (${where})`).toBeLessThanOrEqual(example.width);
    const screen = await studyScreen(page).evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }));
    expect(screen.scroll, `screen width (${where})`).toBeLessThanOrEqual(screen.client);
    if (example.width === 375) {
      const long = sources.find((one) => one.name === BIO_MEM.title);
      const short = sources.find((one) => one.name === "Osmosis");
      expect(long, "the long-titled button").toBeDefined();
      expect(short, "the Osmosis button").toBeDefined();
      expect((long as { height: number }).height, "the long title wrapped").toBeGreaterThan((short as { height: number }).height);
    }
    await context.close();
  }
});

test("E2E-03: an answer is hidden until its own button is pressed, shows for that item only, and hides again", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(BIO_OSM);
  await seedNote(BIO_MEM);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openStudy(page);
  await courseRadio(page, "Biology").click();
  await generateButton(page).click();
  const list = itemList(page, "Quiz questions");
  await expect(list).toBeVisible({ timeout: 5000 });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  const osm = list.getByRole("listitem").filter({ hasText: "Question about Osmosis?" });
  const mem = list.getByRole("listitem").filter({ hasNotText: "Question about Osmosis?" });
  await expect(osm).toHaveCount(1);
  await expect(mem).toHaveCount(1);

  await expect(studyScreen(page)).not.toContainText(BIO_OSM.text);
  await expect(studyScreen(page)).not.toContainText(BIO_MEM.text);

  await button(osm, "Show answer").click();
  await expect(osm.getByText(BIO_OSM.text, { exact: true })).toBeVisible();
  await expect(button(osm, "Hide answer")).toHaveAttribute("aria-expanded", "true");
  await expect(button(mem, "Show answer")).toHaveAttribute("aria-expanded", "false");
  await expect(studyScreen(page)).not.toContainText(BIO_MEM.text);

  await button(osm, "Hide answer").click();
  await expect(studyScreen(page)).not.toContainText(BIO_OSM.text);
  await expect(button(osm, "Show answer")).toHaveAttribute("aria-expanded", "false");
  await expect(studyScreen(page)).not.toContainText(BIO_MEM.text);
  await context.close();
});

test("E2E-04: the source button of an item opens that note in the Notes area", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(BIO_OSM);
  await seedNote(BIO_MEM);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openStudy(page);
  await courseRadio(page, "Biology").click();
  await generateButton(page).click();
  const list = itemList(page, "Quiz questions");
  await expect(list).toBeVisible({ timeout: 5000 });
  await expect(list.getByRole("listitem")).toHaveCount(2);

  await button(list, "Osmosis").click();
  await expect(notesSection(page)).toBeVisible();
  await expect(studyScreen(page)).toHaveCount(0);
  await expect(noteField(page, "Title")).toHaveValue("Osmosis");
  await expect(noteField(page, "Text")).toHaveValue(BIO_OSM.text);
  await expect(button(areasGroup(page), "Notes")).toHaveAttribute("aria-pressed", "true");

  // The note opens in a window over the areas; close it (no changes, so no prompt) before going back to Study.
  await page.getByRole("dialog", { name: "Edit note" }).getByRole("button", { name: "Close", exact: true }).click();
  await expect(noteField(page, "Title")).toHaveCount(0);
  await openStudy(page);
  await courseRadio(page, "Biology").click();
  await generateButton(page).click();
  const second = itemList(page, "Quiz questions");
  await expect(second).toBeVisible({ timeout: 5000 });
  await expect(second.getByRole("listitem")).toHaveCount(2);
  await button(second, BIO_MEM.title).click();
  await expect(noteField(page, "Title")).toHaveValue(BIO_MEM.title);
  await context.close();
});

test("E2E-05: nothing found is shown as not covered, with no list, no alert, no count and no post text sent", async ({ browser }) => {
  test.setTimeout(90000);
  const examples = ["no notes at all", "two notes in two courses", "a published post", "a draft post"];
  for (let index = 0; index < examples.length; index += 1) {
    const where = examples[index];
    freshState();
    setClock(T1);
    seedUsage([{ day: "2026-12-02", kind: "study", uses: 4 }]);
    if (index >= 1) await seedNote(BIO_OSM);
    if (index === 1) await seedNote(CHEM_SOL);
    if (index >= 2) await seedPost("kerberos-post", index === 3, "Kerberos is a ticket based authentication protocol");
    clearReceived();
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await openStudy(page);
    await kindRadio(page, "Flashcards").click();
    await topicBox(page).fill("Kerberos");
    await generateButton(page).click();

    await expect(studyScreen(page).getByText(NOT_COVERED, { exact: true }), `not covered (${where})`).toBeVisible({ timeout: 5000 });
    await expect(studyScreen(page).getByRole("status").filter({ hasText: NOT_COVERED }), `a status line (${where})`).toHaveCount(1);
    await expect(studyScreen(page).getByRole("list"), `no list (${where})`).toHaveCount(0);
    await expect(studyScreen(page).getByRole("listitem"), `no item (${where})`).toHaveCount(0);
    await expect(screenAlert(page), `no alert (${where})`).toHaveCount(0);
    await expect(studyScreen(page).getByRole("button"), `only the Generate button (${where})`).toHaveCount(1);
    await expect(generateButton(page), `the Generate button (${where})`).toBeVisible();
    await expect(figure(page, "Study requests today (UTC): 4"), `the figure (${where})`).toBeVisible();
    expect(usageRows(), `usage rows (${where})`).toEqual([{ day: "2026-12-02", kind: "study", uses: 4 }]);
    expect(answerLines(), `no answer request (${where})`).toEqual([]);
    if (index === 0) {
      expect(embedLines(), `no search (${where})`).toEqual([]);
    } else {
      expect(embedLines(), `one search of the topic (${where})`).toEqual([{ input: [QI + "Kerberos"] }]);
    }
    for (const line of embedLines()) expect(JSON.stringify(line), `no post text sent (${where})`).not.toContain("ticket based");
    await context.close();
  }
});

test("E2E-06: a missing input or a topic over 200 characters shows its message under the field and sends nothing", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(BIO_OSM);
  seedUsage([{ day: "2026-12-02", kind: "study", uses: 4 }]);
  clearReceived();
  const { context, page } = await ownerPage(browser);
  const requests = studyRequestCounter(page);
  await openKnowledgeBase(page);
  await openStudy(page);
  await kindRadio(page, "Flashcards").click();

  const refused: [string, string][] = [
    ["", NEED],
    ["   ", NEED],
    ["x".repeat(201), TOO_LONG],
  ];
  for (const [typed, message] of refused) {
    const where = `topic of ${typed.length} characters`;
    await topicBox(page).fill(typed);
    await generateButton(page).click();
    await expect(screenAlert(page), `the message (${where})`).toHaveText(message);
    await expect(studyScreen(page).getByRole("list"), `no list (${where})`).toHaveCount(0);
    await expect(studyScreen(page).getByText(NOT_COVERED), `no not covered (${where})`).toHaveCount(0);
    await expect(topicBox(page), `the typed value stays (${where})`).toHaveValue(typed);
    await expect(kindRadio(page, "Flashcards"), `Flashcards stays (${where})`).toBeChecked();
    await expect(courseRadio(page, "All courses"), `All courses stays (${where})`).toBeChecked();
    expect(requests(), `no request (${where})`).toBe(0);
    expect(answerLines(), `no answer request (${where})`).toEqual([]);
    expect(embedLines(), `no search (${where})`).toEqual([]);
    expect(usageRows(), `usage rows (${where})`).toEqual([{ day: "2026-12-02", kind: "study", uses: 4 }]);
    await expect(figure(page, "Study requests today (UTC): 4"), `the figure (${where})`).toBeVisible();
  }

  await topicBox(page).fill("x".repeat(200));
  await generateButton(page).click();
  await expect(studyScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(screenAlert(page)).toHaveCount(0);
  expect(requests()).toBe(1);
  expect((await studyScreen(page).innerText()).trim().endsWith(NOT_COVERED)).toBe(true);
  expect(usageRows()).toEqual([{ day: "2026-12-02", kind: "study", uses: 4 }]);
  await context.close();
});

test("E2E-08: a set holds the current text of a note and nothing of a deleted one", async ({ browser }) => {
  freshState();
  setClock(T1);
  const cell = await seedNote({ title: "Cell walls", course: "Biology", text: "plant cell walls are made of chitin" });
  const edited = await ownerSend("PUT", API + "?id=" + cell, {
    note: { title: "Cell walls", course: "Biology", text: "plant cell walls are made of cellulose" },
  });
  expect(edited.status, "edit status").toBe(200);
  const searching = await ownerSend("POST", SEARCH_API + "?id=" + cell);
  expect(searching.status, "set-up status").toBe(200);
  const yeast = await seedNote({ title: "Yeast", course: "Biology", text: "Yeast cell walls contain chitin" });
  const deleted = await ownerSend("DELETE", API + "?id=" + yeast);
  expect(deleted.status, "delete status").toBe(200);
  clearReceived();

  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openStudy(page);
  await kindRadio(page, "Flashcards").click();
  await courseRadio(page, "Biology").click();
  await topicBox(page).fill("cell walls");
  await generateButton(page).click();
  const list = itemList(page, "Flashcards");
  await expect(list).toBeVisible({ timeout: 5000 });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(await promptsOf(list)).toEqual(["Card: Cell walls"]);
  await expect(button(list, "Cell walls")).toHaveCount(1);
  await expect(button(studyScreen(page), "Yeast")).toHaveCount(0);
  await button(list, "Show answer").click();
  await expect(list.getByText("plant cell walls are made of cellulose", { exact: true })).toBeVisible();
  await expect(studyScreen(page).getByText("chitin")).toHaveCount(0);
  await expect(studyScreen(page).getByText("Yeast")).toHaveCount(0);

  const lines = answerLines();
  expect(lines).toHaveLength(1);
  const sent = userText(lines[0]);
  expect(sent).toContain("cellulose");
  expect(sent).not.toContain("chitin");
  expect(sent).not.toContain("Yeast");
  await context.close();
});

test("E2E-10: a failure shows one plain message and leaves the choices, the set and the count alone, and a retry works", async ({ browser }) => {
  test.setTimeout(90000);
  const examples = [
    { name: "answer service not set up", marker: "unset", topic: "", message: NOT_SET_UP },
    { name: "answer service down, no topic", marker: "down", topic: "", message: FAILED },
    { name: "answer service down, a topic", marker: "down", topic: "osmosis", message: FAILED },
  ];
  for (const example of examples) {
    const where = example.name;
    freshState();
    setClock(T1);
    await seedNote(BIO_OSM);
    seedUsage([{ day: "2026-12-02", kind: "study", uses: 4 }]);
    mark(ANSWER_DIR, example.marker, "1");
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await openStudy(page);
    await courseRadio(page, "Biology").click();
    if (example.topic !== "") await topicBox(page).fill(example.topic);
    await generateButton(page).click();

    await expect(screenAlert(page), `the failure (${where})`).toHaveText(example.message, { timeout: 5000 });
    await expect(studyScreen(page).getByRole("list"), `no list (${where})`).toHaveCount(0);
    await expect(studyScreen(page).getByRole("listitem"), `no item (${where})`).toHaveCount(0);
    await expect(studyScreen(page).getByText("Question about"), `no question text (${where})`).toHaveCount(0);
    await expect(topicBox(page), `the topic stays (${where})`).toHaveValue(example.topic);
    await expect(courseRadio(page, "Biology"), `Biology stays (${where})`).toBeChecked();
    await expect(kindRadio(page, "Quiz questions"), `Quiz questions stays (${where})`).toBeChecked();
    await expect(generateButton(page), `Generate is enabled (${where})`).toBeEnabled();
    expect(usageRows(), `usage rows (${where})`).toEqual([{ day: "2026-12-02", kind: "study", uses: 4 }]);
    await expect(figure(page, "Study requests today (UTC): 4"), `the figure (${where})`).toBeVisible();

    unmark(ANSWER_DIR, example.marker);
    await generateButton(page).click();
    const list = itemList(page, "Quiz questions");
    await expect(list, `the retry gives a set (${where})`).toBeVisible({ timeout: 5000 });
    await expect(screenAlert(page), `no alert after the retry (${where})`).toHaveCount(0);
    await expect(list.getByRole("listitem"), `one item (${where})`).toHaveCount(1);
    expect(await promptsOf(list), `the prompt (${where})`).toEqual(["Question about Osmosis?"]);
    await expect.poll(() => studyUses(), { message: `study count (${where})`, timeout: 5000 }).toBe(5);

    await button(areasGroup(page), "Notes").click();
    await button(page, "Osmosis").click();
    await expect(noteField(page, "Text"), `the note is unchanged (${where})`).toHaveValue(BIO_OSM.text);
    await context.close();
  }
});

test("E2E-14: a double press sends one request, the figure moves once without a reload, and a set is held in the page only", async ({ browser }) => {
  test.setTimeout(90000);
  freshState();
  setClock(T1);
  await seedNote(BIO_OSM);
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
  await courseRadio(page, "Biology").click();
  await generateButton(page).dblclick();
  const busy = button(studyScreen(page), "Generating");
  await expect(busy).toBeVisible();
  await expect(busy).toBeDisabled();
  const list = itemList(page, "Quiz questions");
  await expect(list).toBeVisible({ timeout: 10000 });
  unmark(ANSWER_DIR, "delay-ms");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(answerLines()).toHaveLength(1);
  await expect(figure(page, "Study requests today (UTC): 5")).toBeVisible({ timeout: 5000 });
  await expect(figure(page, "Study requests this month (UTC): 10")).toBeVisible();
  await expect(figure(page, "Questions today (UTC): 0")).toBeVisible();
  expect((usageRows() as UsageRow[]).slice().sort((a, b) => a.day.localeCompare(b.day))).toEqual([
    { day: "2026-12-01", kind: "study", uses: 5 },
    { day: "2026-12-02", kind: "study", uses: 5 },
  ]);

  await page.reload();
  await openKnowledgeBase(page);
  await expect(figure(page, "Study requests today (UTC): 5")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 10")).toBeVisible();
  await expect(figure(page, "Questions today (UTC): 0")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 0")).toBeVisible();
  await openStudy(page);
  await expect(studyScreen(page).getByRole("list")).toHaveCount(0);
  await expect(studyScreen(page).getByText(NOT_COVERED)).toHaveCount(0);
  await expect(screenAlert(page)).toHaveCount(0);

  await courseRadio(page, "Biology").click();
  await generateButton(page).click();
  await expect(itemList(page, "Quiz questions")).toBeVisible({ timeout: 5000 });
  await button(areasGroup(page), "Notes").click();
  await openStudy(page);
  await expect(studyScreen(page).getByRole("list")).toHaveCount(0);
  await expect(kindRadio(page, "Quiz questions")).toBeChecked();
  await expect(courseRadio(page, "All courses")).toBeChecked();
  await expect(topicBox(page)).toHaveValue("");
  await context.close();
});

test("E2E-15: a new request replaces the set, one request is sent for each press, and one count is saved for each", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(BIO_OSM);
  await seedNote(BIO_MEM);
  await seedNote(CHEM_SOL);
  const { context, page } = await ownerPage(browser);
  const requests = studyRequestCounter(page);
  await openKnowledgeBase(page);
  await openStudy(page);
  await courseRadio(page, "Biology").click();
  await generateButton(page).click();
  const list = itemList(page, "Quiz questions");
  await expect(list).toBeVisible({ timeout: 5000 });
  await expect(list.getByRole("listitem")).toHaveCount(2);

  await courseRadio(page, "Chemistry").click();
  await generateButton(page).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(await promptsOf(list)).toEqual(["Question about Solutions?"]);
  await expect(button(list, "Solutions")).toHaveCount(1);
  await expect(studyScreen(page).getByText("Question about Osmosis?")).toHaveCount(0);
  expect(requests()).toBe(2);
  await expect.poll(() => studyUses(), { timeout: 5000 }).toBe(2);
  await context.close();
});

test("E2E-18: the Study screen fits 375 px, keeps targets at 44 px or more, and reads in both themes with a 98 character course", async ({ browser }) => {
  freshState();
  await seedNote(BIO_OSM);
  await seedNote({ title: "Long course note", course: "Advanced".repeat(12) + "ab", text: "Some text" });
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await ownerPage(browser, 375, { light: theme === "light" });
    await openKnowledgeBase(page);
    await setTheme(page, theme);
    await openStudy(page);
    await expect(courseRadio(page, "Biology"), `the courses are listed (${theme})`).toBeVisible();
    await expect(courseRadio(page, "Advanced".repeat(12) + "ab"), `the long course is listed (${theme})`).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width (${theme})`).toBeLessThanOrEqual(375);
    const measured = await page.evaluate(() => {
      const screen = document.querySelector('section[aria-label="Study from your notes"]');
      if (screen === null) return null;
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
        if (el === null || el === undefined) return { name, found: false, x: 0, right: 0, height: 0, fontSize: 0, ratio: 0 };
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
        };
      };
      const textOf = (el: Element): string => (el.textContent ?? "").trim();
      const radioLabels = Array.from(screen.querySelectorAll('input[type="radio"]'))
        .map((input) => input.closest("label"))
        .filter((label): label is HTMLLabelElement => label !== null);
      return {
        screenScroll: screen.scrollWidth,
        screenClient: screen.clientWidth,
        radioLabels: radioLabels.map((label) => describe(textOf(label), label)),
        topicInput: describe("topic input", screen.querySelector('input[type="text"]')),
        generate: describe("Generate", Array.from(screen.querySelectorAll("button")).find((one) => textOf(one) === "Generate")),
        legend: describe("legend Course", Array.from(screen.querySelectorAll("legend")).find((one) => textOf(one) === "Course")),
        topicLabel: describe("label Topic", Array.from(screen.querySelectorAll("label")).find((one) => textOf(one) === "Topic")),
      };
    });
    expect(measured, `the Study screen exists (${theme})`).not.toBeNull();
    const m = measured as NonNullable<typeof measured>;
    expect(m.screenScroll, `screen width (${theme})`).toBeLessThanOrEqual(m.screenClient);
    expect(m.radioLabels.length, `radio labels (${theme})`).toBe(5);
    const boxes = [...m.radioLabels, m.topicInput, m.generate];
    for (const box of boxes) {
      expect(box.found, `${box.name} exists (${theme})`).toBe(true);
      expect(box.x, `${box.name} left edge (${theme})`).toBeGreaterThanOrEqual(0);
      expect(box.right, `${box.name} right edge (${theme})`).toBeLessThanOrEqual(375);
      expect(box.height, `${box.name} height (${theme})`).toBeGreaterThanOrEqual(44);
    }
    for (const box of [m.topicLabel, m.generate]) {
      expect(box.found, `${box.name} exists (${theme})`).toBe(true);
      expect(box.fontSize, `${box.name} font size (${theme})`).toBeGreaterThanOrEqual(14);
    }
    for (const box of [m.legend, m.topicLabel, m.generate]) {
      expect(box.found, `${box.name} exists (${theme})`).toBe(true);
      expect(box.ratio, `${box.name} contrast (${theme})`).toBeGreaterThanOrEqual(4.5);
    }
    expect(await themeOf(page), `theme (${theme})`).toBe(theme);
    await context.close();
  }
});

test("E2E-19: Study is the third area with its defaults, below the usage line, and it is behind the leave guard", async ({ browser }) => {
  freshState();
  await seedNote(BIO_OSM);
  await seedNote(CHEM_SOL);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);

  const group = areasGroup(page);
  await expect(group.getByRole("button")).toHaveText(["Notes", "Ask", "Study"]);
  await expect(button(group, "Notes")).toHaveAttribute("aria-pressed", "true");
  await expect(button(group, "Ask")).toHaveAttribute("aria-pressed", "false");
  await expect(button(group, "Study")).toHaveAttribute("aria-pressed", "false");

  const defaults = async (where: string): Promise<void> => {
    await expect(kindRadio(page, "Quiz questions"), `Quiz questions (${where})`).toBeChecked();
    await expect(kindRadio(page, "Flashcards"), `Flashcards (${where})`).not.toBeChecked();
    await expect(studyScreen(page).getByRole("group", { name: "Kind", exact: true }).getByRole("radio"), `kind radios (${where})`).toHaveCount(2);
    const courses = studyScreen(page).getByRole("group", { name: "Course", exact: true }).getByRole("radio");
    await expect(courseRadio(page, "Chemistry"), `Chemistry listed (${where})`).toBeVisible();
    await expect(courses, `course radios (${where})`).toHaveCount(3);
    const names = ["All courses", "Biology", "Chemistry"];
    for (let index = 0; index < names.length; index += 1) {
      await expect(courses.nth(index), `course radio ${index} (${where})`).toHaveAccessibleName(names[index], { timeout: 5000 });
    }
    await expect(courseRadio(page, "All courses"), `All courses (${where})`).toBeChecked();
    await expect(topicBox(page), `topic (${where})`).toHaveValue("");
    expect(await topicBox(page).getAttribute("maxlength"), `no maxlength (${where})`).toBeNull();
    await expect(generateButton(page), `Generate (${where})`).toBeEnabled();
  };

  await openStudy(page);
  await expect(button(group, "Study")).toHaveAttribute("aria-pressed", "true");
  await expect(button(group, "Notes")).toHaveAttribute("aria-pressed", "false");
  await expect(button(group, "Ask")).toHaveAttribute("aria-pressed", "false");
  await expect(group.getByRole("button")).toHaveText(["Notes", "Ask", "Study"]);
  const headings = page.locator("main").getByRole("heading", { level: 2 });
  await expect(headings).toHaveCount(1);
  await expect(headings).toHaveText("Knowledge base");
  await defaults("first open");
  await expect(notesSection(page)).toHaveCount(0);
  await expect(askScreen(page)).toHaveCount(0);
  const usageBox = await usageRegion(page).boundingBox();
  const groupBox = await group.boundingBox();
  expect(usageBox, "the usage region has a box").not.toBeNull();
  expect(groupBox, "the group has a box").not.toBeNull();
  expect((usageBox as { y: number }).y, "the usage line is above the areas").toBeLessThan((groupBox as { y: number }).y);

  await button(group, "Ask").click();
  await expect(askScreen(page)).toBeVisible();
  await openStudy(page);
  await defaults("after Ask");

  await button(group, "Notes").click();
  await button(page, "Add note").click();
  await noteField(page, "Title").fill("Draft");
  // The note form opens in a window that covers the areas, so the form is left through its Close button.
  await page.getByRole("dialog", { name: "Add note" }).getByRole("button", { name: "Close", exact: true }).click();
  await expect(button(page, "Stay")).toBeVisible();
  await expect(button(page, "Leave without saving")).toBeVisible();
  await button(page, "Stay").click();
  await expect(noteField(page, "Title")).toHaveValue("Draft");
  await expect(studyScreen(page)).toHaveCount(0);

  await page.getByRole("dialog", { name: "Add note" }).getByRole("button", { name: "Close", exact: true }).click();
  await button(page, "Leave without saving").click();
  await expect(noteField(page, "Title")).toHaveCount(0);
  await button(group, "Study").click();
  await expect(studyScreen(page)).toBeVisible();
  await context.close();
});

test("E2E-21: the new browser files stay client-safe and token-styled, and the section holds the wiring", async () => {
  const files = [
    "src/lib/admin/study.ts",
    "src/lib/admin/studyClient.ts",
    "src/app/components/admin/StudyPanel.tsx",
    "src/app/components/admin/KnowledgeBase.tsx",
  ];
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
  ];
  const texts: Record<string, string> = {};
  for (const file of files) {
    expect(fs.existsSync(path.join(process.cwd(), file)), `${file} exists`).toBe(true);
    const text = read(file);
    texts[file] = text;
    for (const word of banned) expect(text, `${file} holds no ${word}`).not.toContain(word);
    expect(text, `${file} holds no hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    const lower = text.toLowerCase();
    expect(lower, `${file} names no provider`).not.toContain("anthropic");
    expect(lower, `${file} names no provider`).not.toContain("deepinfra");
  }

  const study = texts["src/lib/admin/study.ts"];
  for (const message of [NEED, TOO_LONG, NOT_COVERED, NOT_SET_UP, FAILED, "Generating from your notes…"]) {
    expect(study, `study.ts holds ${message}`).toContain(message);
  }
  expect(study).toContain("STUDY_TOPIC_LIMIT");
  expect(study).not.toContain("fetch(");

  const client = texts["src/lib/admin/studyClient.ts"];
  for (const needed of ["/api/admin/study-notes/study/", 'cache: "no-store"', "AbortSignal.timeout(12000)", "StudyNotSetUpError", "fetch("]) {
    expect(client, `studyClient.ts holds ${needed}`).toContain(needed);
  }

  const panel = texts["src/app/components/admin/StudyPanel.tsx"];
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
  ]) {
    expect(panel, `StudyPanel.tsx holds ${needed}`).toContain(needed);
  }
  expect(panel).not.toContain("fetch(");
  expect(panel).not.toContain("<select");

  const section = texts["src/app/components/admin/KnowledgeBase.tsx"];
  for (const needed of ["<StudyPanel", "onGenerated", "<UsageLine", "<AskPanel", "onOpenPost"]) {
    expect(section, `KnowledgeBase.tsx holds ${needed}`).toContain(needed);
  }
  expect(section).not.toContain("fetch(");
  expect(section.indexOf("<UsageLine")).toBeGreaterThanOrEqual(0);
  expect(section.indexOf("<UsageLine")).toBeLessThan(section.indexOf('aria-label="Knowledge base areas"'));
});

test("E2E-22: the standing docs describe the study route, the Study area and the study count without a banned phrase or a setting value", async () => {
  const claude = read("CLAUDE.md");
  const reference = read("Reference.md");

  const routeLines = claude
    .split("\n")
    .filter((line) => line.includes("/api/admin/study-notes/study/") && line.includes("src/app/api/admin/study-notes/study/route.ts"));
  expect(routeLines.length, "CLAUDE.md holds a Routes line with the study address and its route file").toBeGreaterThanOrEqual(1);
  expect(
    routeLines.some((line) => line.includes("POST only") && line.includes("owner check")),
    "the study Routes line holds POST only and owner check",
  ).toBe(true);

  const storageStart = claude.indexOf("**Content storage.**");
  expect(storageStart, "CLAUDE.md holds the Content storage paragraph").toBeGreaterThanOrEqual(0);
  const storageEnd = claude.indexOf("\n\n", storageStart);
  const storage = claude.slice(storageStart, storageEnd === -1 ? undefined : storageEnd);
  for (const needed of ["A study request (quiz questions or flashcards)", "counted as a study request"]) {
    expect(storage, `the Content storage paragraph holds ${needed}`).toContain(needed);
  }

  for (const needed of [
    "StudyPanel",
    "studyStore.ts",
    "studyFromParts",
    "studyClient",
    "onGenerated",
    "/api/admin/study-notes/study/",
    "Your notes do not cover this.",
    "Study material is not set up yet.",
    "UsageLine",
    "usage_counts",
    "onAnswered",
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
