import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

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
