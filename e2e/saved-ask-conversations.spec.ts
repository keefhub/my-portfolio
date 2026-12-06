import fs from "node:fs";
import path from "node:path";
import { askPanelFiles, askPanelSource } from "./support/askPanelSource";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { courseTrigger, pickCourses, pickedNames } from "./support/coursePicker";

test.describe.configure({ mode: "default" });

// The tests of this file share one stand-in database file, one stand-in search directory and one stand-in answer
// directory, so every test starts with freshState(). Run this file in its own command.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const ASK_API = "/api/admin/study-notes/ask/";
const USAGE_API = "/api/admin/study-notes/usage/";
const POSTS_API = "/api/admin/blog-posts/";
const CHATS = "/api/admin/study-notes/chats/";
const ASK = ASK_API;

type NoteContent = { title: string; course: string; text: string };
const NE: NoteContent = {
  title: "Entropy basics",
  course: "Physics 101",
  text: "Entropy measures how spread out energy is. Entropy always rises in an isolated system. Entropy is measured in joules per kelvin.",
};
const NR: NoteContent = { title: "Entropy in reactions", course: "Chemistry 201", text: "Entropy changes when a reaction releases heat." };
const NT: NoteContent = { title: "Titration", course: "Chemistry 201", text: "A titration finds the concentration of an acid." };
const POST_SLUG = "entropy-for-beginners";
const POST_TITLE = "Entropy for beginners";
const POST_BODY = "Entropy is a measure of disorder for beginners.";
const BUILT_E = "From your notes: " + NE.text;
const QE = "What is entropy?";
const QF = "Explain the second point more simply";
const QX = "Give me a second example";
const QT = "What is a titration?";
const QLAST = "Tell me more about that first topic";
const BUILT_T = "From your notes: " + NT.text;
const NOTES_E = "[1] Entropy basics\n" + NE.text;
const INSTRUCTION = "Given a question about the owner's study notes, retrieve the note passages that answer it";
const PREFIXED = (q: string): string => "Instruct: " + INSTRUCTION + "\nQuery:" + q;

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

function freshState(): void {
  expect(EMBED_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
  if (DB_FILE !== "") fs.rmSync(DB_FILE + ".usage.json", { force: true });
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}

function mark(dir: string, name: string, content = ""): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
}
function unmark(dir: string, name: string): void {
  fs.rmSync(path.join(dir, name), { force: true });
}
const MARKERS = ["unset", "down", "delay-ms", "reply-text", "stop-reason", "chunk-ms", "cut-after"];
function unmarkAll(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) for (const name of MARKERS) unmark(dir, name);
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
type AnswerBody = { messages: { role: string; content: string }[]; system: string; stream?: boolean } & Record<string, unknown>;
const answerLines = (): { body: AnswerBody }[] => linesOf(path.join(ANSWER_DIR, "received.jsonl")) as { body: AnswerBody }[];
function forget(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) fs.rmSync(path.join(dir, "received.jsonl"), { force: true });
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function dbSet(key: string, value: unknown): void {
  const content = readDbFile();
  content[key] = value;
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbUnset(key: string): void {
  const content = readDbFile();
  delete content[key];
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
const dbText = (): string => {
  const content = readDbFile();
  delete content.ask_chats;
  return JSON.stringify(content);
};

// Leave no switch behind: the markers of both stand-in directories and the flags of the stand-in database.
test.afterEach(() => {
  unmarkAll();
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    for (const key of ["chatsUnreachable", "usageNow"]) dbUnset(key);
  }
});

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };

async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, { method, headers, data: data === undefined ? undefined : JSON.stringify(data), maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json, headers: res.headers() };
}
async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  return send(request, await ownerCookie(), method, url, data);
}
const ask = (request: APIRequestContext, body: Record<string, unknown>): Promise<Reply> => ownerSend(request, "POST", ASK_API, body);

async function seedNote(request: APIRequestContext, note: NoteContent): Promise<string> {
  const saved = await ownerSend(request, "POST", API, { note });
  expect(saved.status, "note save status").toBe(200);
  const id = (saved.json as { id: string }).id;
  expect(id, "note id").toBeTruthy();
  const searching = await ownerSend(request, "POST", SEARCH_API + "?id=" + id);
  expect(searching.status, "set-up status").toBe(200);
  expect(searching.json).toEqual(expect.objectContaining({ searchable: true }));
  return id;
}

async function seedPost(request: APIRequestContext): Promise<void> {
  const content = {
    title: POST_TITLE,
    excerpt: "Excerpt",
    date: "2026-03-01",
    slug: POST_SLUG,
    tags: [],
    draft: false,
    featured: false,
    coverImage: "",
    coverAlt: "",
    body: POST_BODY,
  };
  const saved = await ownerSend(request, "POST", POSTS_API, { content });
  expect(saved.status, "post save status").toBe(200);
}

async function questionsToday(request: APIRequestContext): Promise<number> {
  const usage = await ownerSend(request, "GET", USAGE_API);
  expect(usage.status).toBe(200);
  return (usage.json as { questions: { today: number } }).questions.today;
}

const linesOfReply = (text: string): Record<string, unknown>[] => {
  expect(text.endsWith("\n"), "the streamed reply ends with a newline").toBe(true);
  return text
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
};

const sortedKeys = (value: Record<string, unknown>): string[] => Object.keys(value).sort();


const SRC_E = (id: string) => ({ id, title: "Entropy basics", course: "Physics 101" });
const SRC_T = (id: string) => ({ id, title: "Titration", course: "Chemistry 201" });
const UUID_X = "00000000-0000-4000-8000-000000000000";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function saveChat(request: APIRequestContext, turn: unknown, chatId?: string): Promise<string> {
  const body = chatId === undefined ? { turn } : { chatId, turn };
  const saved = await ownerSend(request, "POST", CHATS, body);
  expect(saved.status, "chat save status").toBe(200);
  const id = (saved.json as { id: string }).id;
  expect(id, "chat id").toBeTruthy();
  return id;
}

async function rawSend(request: APIRequestContext, cookie: string | null, method: string, url: string, raw: string): Promise<Reply> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie !== null) headers.cookie = cookie;
  const res = await request.fetch(url, { method, headers, data: raw, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json, headers: res.headers() };
}

test("E2E-41: chats are saved, listed newest first, opened with their turns and named from the first question", async ({ request }) => {
  freshState();
  const idE = await seedNote(request, NE);
  const idT = await seedNote(request, NT);
  forget();
  const TE = { question: QE, courses: [] as string[], status: "answered", answer: BUILT_E, sources: [SRC_E(idE)] };
  const TT = { question: QT, courses: [] as string[], status: "answered", answer: BUILT_T, sources: [SRC_T(idT)] };

  const empty = await ownerSend(request, "GET", CHATS);
  expect(empty.status).toBe(200);
  expect(empty.json).toEqual({ chats: [] });
  expect(empty.headers["cache-control"]).toBe("no-store");

  const A = await saveChat(request, { ...TE, question: "  What is entropy?  ", courses: ["Physics 101"] });
  const appended = await ownerSend(request, "POST", CHATS, {
    chatId: A,
    turn: { question: QF, courses: ["Physics 101"], status: "not-covered" },
  });
  expect(appended.status).toBe(200);
  expect(appended.json).toEqual({ id: A });
  const B = await saveChat(request, TT);
  const C = await saveChat(request, TE);
  for (const id of [A, B, C]) expect(id).toMatch(UUID_PATTERN);

  const list = await ownerSend(request, "GET", CHATS);
  expect(list.status).toBe(200);
  expect(list.json).toEqual({
    chats: [
      { id: C, title: QE },
      { id: B, title: QT },
      { id: A, title: QE },
    ],
  });
  const opened = await ownerSend(request, "GET", CHATS + "?id=" + A);
  expect(opened.status).toBe(200);
  expect(opened.json).toEqual({
    chat: {
      id: A,
      title: QE,
      turns: [
        { question: QE, courses: ["Physics 101"], status: "answered", answer: BUILT_E, sources: [{ ...SRC_E(idE), available: true }] },
        { question: QF, courses: ["Physics 101"], status: "not-covered" },
      ],
    },
  });

  const D = await saveChat(request, { ...TE, question: "a".repeat(60) });
  const F = await saveChat(request, { ...TE, question: "b".repeat(61) });
  const G = await saveChat(request, { ...TE, question: "c".repeat(1000) });
  const finalList = await ownerSend(request, "GET", CHATS);
  expect(finalList.json).toEqual({
    chats: [
      { id: G, title: "c".repeat(59) + "…" },
      { id: F, title: "b".repeat(59) + "…" },
      { id: D, title: "a".repeat(60) },
      { id: C, title: QE },
      { id: B, title: QT },
      { id: A, title: QE },
    ],
  });
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  expect(await questionsToday(request)).toBe(0);
});

test("E2E-42: a malformed save, an unknown chat and a wrong method are refused and store nothing", async ({ request }) => {
  freshState();
  const idE = await seedNote(request, NE);
  forget();
  const TE: Record<string, unknown> = { question: QE, courses: [], status: "answered", answer: BUILT_E, sources: [SRC_E(idE)] };
  const without = (key: string): Record<string, unknown> => {
    const copy = { ...TE };
    delete copy[key];
    return copy;
  };
  const postSource = { id: "entropy-for-beginners", title: POST_TITLE, status: "Published" };

  const rawBodies: string[] = ["{"];
  const jsonBodies: unknown[] = [
    [],
    {},
    { turn: TE, extra: 1 },
    { chatId: "x", turn: TE },
    { chatId: 5, turn: TE },
    { turn: without("status") },
    { turn: { ...TE, status: "failed" } },
    { turn: without("answer") },
    { turn: { ...TE, answer: "" } },
    { turn: { ...TE, answer: "   " } },
    { turn: { ...TE, answer: "a".repeat(10001) } },
    { turn: { ...TE, answer: "A\u0000" } },
    { turn: { question: QE, courses: [], status: "not-covered", answer: "A" } },
    { turn: { ...TE, question: "" } },
    { turn: { ...TE, question: "a".repeat(1001) } },
    { turn: { ...TE, courses: "Physics 101" } },
    { turn: { ...TE, courses: [""] } },
    { turn: { ...TE, sources: {} } },
    { turn: { ...TE, sources: Array.from({ length: 51 }, () => SRC_E(idE)) } },
    { turn: { ...TE, sources: [{ ...SRC_E(idE), extra: 1 }] } },
    { turn: { ...TE, sources: [{ ...SRC_E(idE), course: "" }] } },
    { turn: { ...TE, sources: [{ ...SRC_E(idE), title: "" }] } },
    { turn: { ...TE, sources: [{ ...SRC_E(idE), id: "" }] } },
    { turn: { ...TE, sources: [{ ...SRC_E(idE), id: "a".repeat(201) }] } },
    { turn: { ...TE, sources: [{ ...postSource, status: "Hidden" }] } },
  ];
  const cookie = await ownerCookie();
  for (const raw of rawBodies) {
    const reply = await rawSend(request, cookie, "POST", CHATS, raw);
    expect(reply.status, "raw body " + raw).toBe(400);
    expect(reply.json).toEqual({ error: "invalid" });
  }
  for (const body of jsonBodies) {
    const reply = await ownerSend(request, "POST", CHATS, body);
    expect(reply.status, "body " + JSON.stringify(body).slice(0, 120)).toBe(400);
    expect(reply.json).toEqual({ error: "invalid" });
  }

  const unknown = await ownerSend(request, "POST", CHATS, { chatId: UUID_X, turn: TE });
  expect(unknown.status).toBe(404);
  expect(unknown.json).toEqual({ error: "not-found" });

  expect((await ownerSend(request, "GET", CHATS + "?id=x")).status).toBe(400);
  expect((await ownerSend(request, "GET", CHATS + "?id=" + UUID_X)).status).toBe(404);
  expect((await ownerSend(request, "DELETE", CHATS)).status).toBe(400);
  expect((await ownerSend(request, "DELETE", CHATS + "?id=x")).status).toBe(400);
  expect((await ownerSend(request, "DELETE", CHATS + "?id=" + UUID_X)).status).toBe(404);
  expect((await ownerSend(request, "PUT", CHATS)).status).toBe(405);
  expect((await ownerSend(request, "PATCH", CHATS)).status).toBe(405);

  const list = await ownerSend(request, "GET", CHATS);
  expect(list.status).toBe(200);
  expect(list.json).toEqual({ chats: [] });
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
});

test("E2E-43: deleting a chat removes it and its turns and leaves the others", async ({ request }) => {
  freshState();
  const idE = await seedNote(request, NE);
  const idT = await seedNote(request, NT);
  const TE = { question: QE, courses: [] as string[], status: "answered", answer: BUILT_E, sources: [SRC_E(idE)] };
  const TT = { question: QT, courses: [] as string[], status: "answered", answer: BUILT_T, sources: [SRC_T(idT)] };
  const A = await saveChat(request, TE);
  await saveChat(request, { question: QF, courses: [], status: "not-covered" }, A);
  const B = await saveChat(request, TT);
  forget();

  const deleted = await ownerSend(request, "DELETE", CHATS + "?id=" + A);
  expect(deleted.status).toBe(200);
  expect(deleted.json).toEqual({ deleted: true });
  const gone = await ownerSend(request, "GET", CHATS + "?id=" + A);
  expect(gone.status).toBe(404);
  expect(gone.json).toEqual({ error: "not-found" });
  const list = await ownerSend(request, "GET", CHATS);
  expect(list.json).toEqual({ chats: [{ id: B, title: QT }] });
  const kept = await ownerSend(request, "GET", CHATS + "?id=" + B);
  expect(kept.status).toBe(200);
  expect(kept.json).toEqual({
    chat: { id: B, title: QT, turns: [{ ...TT, sources: [{ ...SRC_T(idT), available: true }] }] },
  });
  const again = await ownerSend(request, "DELETE", CHATS + "?id=" + A);
  expect(again.status).toBe(404);

  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as { ask_chats?: unknown[] };
  expect(file.ask_chats).toHaveLength(1);
  const text = JSON.stringify(file.ask_chats);
  expect(text).not.toContain("What is entropy?");
  expect(text).not.toContain("Explain the second point");
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  void dbText;
});

test("E2E-46: every chat call is refused before anything is read, stored or sent", async ({ request }) => {
  freshState();
  const idE = await seedNote(request, NE);
  const TE = { question: QE, courses: [] as string[], status: "answered", answer: BUILT_E, sources: [SRC_E(idE)] };
  const TT = { question: QT, courses: [] as string[], status: "answered", answer: "From your notes: x", sources: [] as unknown[] };
  const A = await saveChat(request, TE);
  const before = fs.readFileSync(DB_FILE);
  forget();

  const cases: { cookie: string | null; status: number; error: string }[] = [
    { cookie: null, status: 401, error: "not-signed-in" },
    { cookie: await otherCookie(), status: 403, error: "not-allowed" },
  ];
  for (const { cookie, status, error } of cases) {
    const calls: Reply[] = [
      await send(request, cookie, "GET", CHATS),
      await send(request, cookie, "GET", CHATS + "?id=" + A),
      await send(request, cookie, "POST", CHATS, { turn: TT }),
      await send(request, cookie, "POST", CHATS, { chatId: A, turn: TT }),
      await rawSend(request, cookie, "POST", CHATS, "{"),
      await send(request, cookie, "DELETE", CHATS + "?id=" + A),
      await send(request, cookie, "POST", ASK, { question: QF, chatId: A }),
      await send(request, cookie, "POST", ASK, { question: QF, chatId: A, stream: true }),
    ];
    for (const reply of calls) {
      expect(reply.status).toBe(status);
      expect(reply.json).toEqual({ error });
      expect((reply.headers["content-type"] ?? "").startsWith("application/json")).toBe(true);
      const lower = reply.text.toLowerCase();
      for (const word of ["entropy", "what is", "titration"]) expect(lower).not.toContain(word);
    }
  }
  expect(fs.readFileSync(DB_FILE).equals(before)).toBe(true);
  expect(fs.existsSync(DB_FILE + ".usage.json")).toBe(false);
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  expect(await questionsToday(request)).toBe(0);
  const still = await ownerSend(request, "GET", CHATS + "?id=" + A);
  expect(still.status).toBe(200);
  expect((still.json as { chat: { turns: unknown[] } }).chat.turns).toHaveLength(1);
});

const NOT_COVERED_TEXT = "Your notes do not cover this question.";
const QS = "Explain that more simply";

test("E2E-44: a follow-up in a saved chat is answered from that chat's saved turns", async ({ request }) => {
  freshState();
  const idE = await seedNote(request, NE);
  const idT = await seedNote(request, NT);
  const TE = { question: QE, courses: [] as string[], status: "answered", answer: BUILT_E, sources: [SRC_E(idE)] };
  const TT = { question: QT, courses: [] as string[], status: "answered", answer: BUILT_T, sources: [SRC_T(idT)] };
  const A = await saveChat(request, TE);
  await saveChat(request, TT);
  const N = await saveChat(request, { question: "What is a buffer?", courses: [], status: "not-covered" });
  forget();

  // (a)
  const a = await ask(request, { question: QS, chatId: A });
  expect(a.status).toBe(200);
  expect(a.json).toEqual({ status: "answered", answer: BUILT_E, sources: [SRC_E(idE)] });
  const embedA = embedLines();
  expect(embedA).toHaveLength(1);
  expect(embedA[0].input).toEqual([PREFIXED("What is entropy?\nExplain that more simply")]);
  const logA = answerLines();
  expect(logA.length).toBeGreaterThan(0);
  const lastA = logA[logA.length - 1];
  expect(lastA.body.messages).toHaveLength(3);
  expect(lastA.body.messages[0]).toEqual({ role: "user", content: QE });
  expect(lastA.body.messages[1]).toEqual({ role: "assistant", content: BUILT_E });
  expect(JSON.stringify(lastA).toLowerCase()).not.toContain("titration");

  // (b)
  const b = await ask(request, { question: QS, chatId: A, stream: true });
  expect(b.status).toBe(200);
  const bLines = linesOfReply(b.text);
  expect(bLines[bLines.length - 1]).toEqual({ type: "done", status: "answered", answer: BUILT_E, sources: [SRC_E(idE)] });

  // (c)
  const before = answerLines().length;
  const c = await ask(request, { question: QE, chatId: N });
  expect(c.status).toBe(200);
  const linesC = answerLines();
  expect(linesC.length).toBeGreaterThan(before);
  const lastC = linesC[linesC.length - 1];
  expect(lastC.body.messages[1]).toEqual({ role: "assistant", content: NOT_COVERED_TEXT });
  expect(lastC.body.messages[0].content).toBe("What is a buffer?");

  // (d)
  forget();
  for (const extra of [{}, { stream: true }]) {
    const d = await ask(request, { question: QS, chatId: UUID_X, ...extra });
    expect(d.status).toBe(404);
    expect((d.headers["content-type"] ?? "").startsWith("application/json")).toBe(true);
    expect(d.json).toEqual({ error: "not-found" });
  }
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);

  // (e)
  for (const body of [
    { question: QS, chatId: "x" },
    { question: QS, chatId: A, turns: [{ question: "Q", answer: "A" }] },
  ]) {
    const e = await ask(request, body);
    expect(e.status).toBe(400);
    expect(e.json).toEqual({ error: "invalid" });
  }

  // (f)
  const logsBeforeF = answerLines().length;
  dbSet("chatsUnreachable", true);
  const f = await ask(request, { question: QS, chatId: A });
  dbUnset("chatsUnreachable");
  expect(f.status).toBe(503);
  expect(f.json).toEqual({ error: "unavailable" });
  expect(answerLines().length).toBe(logsBeforeF);

  // (g)
  const g = await ask(request, { question: QE, chatId: null });
  expect(g.status).toBe(200);
  expect((g.json as { status: string }).status).toBe("answered");

  expect(await questionsToday(request)).toBe(4);
  const chatA = await ownerSend(request, "GET", CHATS + "?id=" + A);
  expect((chatA.json as { chat: { turns: unknown[] } }).chat.turns).toHaveLength(1);
});

test("E2E-45: a follow-up sends only the newest 10 saved turns, oldest first", async ({ request }) => {
  freshState();
  await seedNote(request, NE);
  let A: string | undefined;
  for (let i = 1; i <= 12; i++) {
    const turn = { question: "Saved question " + i, courses: [] as string[], status: "answered", answer: "Saved answer " + i, sources: [] as unknown[] };
    const id = await saveChat(request, turn, A);
    if (A === undefined) A = id;
  }
  forget();
  const reply = await ask(request, { question: QE, chatId: A });
  expect(reply.status).toBe(200);
  expect((reply.json as { status: string }).status).toBe("answered");
  const lines = answerLines();
  const messages = lines[lines.length - 1].body.messages;
  expect(messages).toHaveLength(21);
  expect(messages[0]).toEqual({ role: "user", content: "Saved question 3" });
  expect(messages[1]).toEqual({ role: "assistant", content: "Saved answer 3" });
  expect(messages[18]).toEqual({ role: "user", content: "Saved question 12" });
  expect(messages[19]).toEqual({ role: "assistant", content: "Saved answer 12" });
  const embeds = embedLines();
  expect(embeds).toHaveLength(1);
  expect(embeds[0].input).toEqual([PREFIXED("Saved question 10\nSaved question 11\nSaved question 12\nWhat is entropy?")]);
  const chat = await ownerSend(request, "GET", CHATS + "?id=" + A);
  expect((chat.json as { chat: { turns: unknown[] } }).chat.turns).toHaveLength(12);
});

test("E2E-47: the chat files keep the rules of the owner-only, storage-only design", async () => {
  const root = process.cwd();
  const read = (rel: string): string => fs.readFileSync(path.join(root, rel), "utf8");
  const none = (text: string, words: string[], label: string): void => {
    for (const w of words) expect(text.includes(w), label + " must not contain " + w).toBe(false);
  };
  const has = (text: string, words: string[], label: string): void => {
    for (const w of words) expect(text.includes(w), label + " must contain " + w).toBe(true);
  };
  const slice = (text: string, verb: string): string => {
    const start = text.indexOf("export async function " + verb);
    expect(start, "handler " + verb).toBeGreaterThanOrEqual(0);
    const rest = text.slice(start + 1);
    const next = rest.indexOf("export ");
    return next === -1 ? text.slice(start) : text.slice(start, start + 1 + next);
  };
  const guardFirst = (part: string, label: string): void => {
    const g = [part.indexOf("refusal("), part.indexOf("getPanelState(")].filter((i) => i >= 0);
    expect(g.length, label + " has a guard").toBeGreaterThan(0);
    const first = Math.min(...g);
    for (const w of ["request.json(", "readBody(", "idOf(", "searchParams"]) {
      const i = part.indexOf(w);
      if (i >= 0) expect(first, label + " guard before " + w).toBeLessThan(i);
    }
  };
  const gitFiles = (pattern: string): string[] =>
    execFileSync("git", ["grep", "--untracked", "-l", pattern, "--", "src"], { cwd: root, encoding: "utf8" })
      .split("\n")
      .filter((l) => l !== "")
      .sort();

  const route = read("src/app/api/admin/study-notes/chats/route.ts");
  has(route, ['export const dynamic = "force-dynamic"', "getPanelState", "no-store", "export async function GET", "export async function POST", "export async function DELETE"], "chats route");
  none(route, ["PUT", "PATCH", "fetch(", "console.", "process.env", "recordUse", "embedQuestion"], "chats route");
  for (const verb of ["GET", "POST", "DELETE"]) guardFirst(slice(route, verb), "chats " + verb);

  const store = read("src/lib/server/chatStore.ts");
  none(store, ["fetch(", "console.", "process.env", "recordUse", "embedQuestion", "answerFromParts", 'from "postgres"', "usage_counts", "localStorage"], "chatStore");

  const migrationName = "20261206030000_ask_chats.sql";
  const migration = read("supabase/migrations/" + migrationName);
  for (const [text, label] of [[read("src/lib/server/chatSql.ts"), "chatSql"], [migration, "migration"]] as const) {
    has(
      text,
      [
        "create table if not exists ask_chats",
        "create table if not exists ask_chat_turns",
        "references ask_chats (id) on delete cascade",
        "alter table ask_chats enable row level security",
        "alter table ask_chat_turns enable row level security",
      ],
      label,
    );
  }
  for (const m of migration.matchAll(/\bcreate\s+(?:table|index|unique index|extension)\s+(?!if not exists)/gi)) {
    throw new Error("migration has a create without if not exists: " + m[0]);
  }
  expect(fs.existsSync(path.join(root, "supabase/migrations", migrationName))).toBe(true);
  for (const name of fs.readdirSync(path.join(root, "supabase/migrations"))) expect(name).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);

  has(read("src/lib/server/database.ts"), ["export const runChats", "chatsUnreachable"], "database.ts");
  expect(gitFiles("ask_chats")).toEqual(["src/lib/server/chatSql.ts", "src/lib/server/chatStore.ts"]);
  expect(gitFiles("chatStore")).toEqual(["src/app/api/admin/study-notes/ask/route.ts", "src/app/api/admin/study-notes/chats/route.ts"]);

  const askRoute = read("src/app/api/admin/study-notes/ask/route.ts");
  has(askRoute, ["chatId", "recentTurns(", "not-found"], "ask route");
  none(askRoute, ["GET", "PUT", "PATCH", "DELETE", "maxDuration", "preferredRegion", "fetch(", "console.", "blog", "postSearch"], "ask route");
  const post = slice(askRoute, "POST");
  const refusalAt = post.indexOf("refusal(");
  expect(refusalAt, "ask POST has refusal(").toBeGreaterThanOrEqual(0);
  const jsonAt = post.indexOf("request.json(");
  if (jsonAt >= 0) expect(refusalAt).toBeLessThan(jsonAt);

  const adminChats = read("src/lib/admin/chats.ts");
  none(adminChats, ["fetch(", "console.", "process.env", "server-only", "lib/server"], "admin chats");
});

// ---------------------------------------------------------------------------------------------------------------------
// Phase B: the Ask screen saves finished turns and lists, reopens, continues and deletes chats (E2E-48 .. E2E-59).
// ---------------------------------------------------------------------------------------------------------------------

const PANEL = "/bright-warm-greenhouse/";
const UNFINISHED_TEXT = "The answer could not be finished. Your notes are saved.";
const WAITING_TEXT = "Looking through your notes…";
const USAGE_FILE = DB_FILE + ".usage.json";
const STORE_DIR = afterPrefix(process.env.SUPABASE_URL ?? "");

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const questionBox = (page: Page): Locator => askScreen(page).getByRole("textbox", { name: "Your question", exact: true });
const askButton = (page: Page): Locator => button(askScreen(page), "Ask");
const chatList = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Chat", exact: true });
const chatItems = (page: Page): Locator => chatList(page).locator(":scope > li");
const answerRegion = (scope: Locator): Locator => scope.getByRole("region", { name: "Answer", exact: true });
const writingRegion = (page: Page): Locator => askScreen(page).getByRole("region", { name: "Reply being written", exact: true });
const sourcesListIn = (scope: Locator): Locator => scope.getByRole("list", { name: "Sources", exact: true });
const screenAlert = (page: Page): Locator => askScreen(page).getByRole("alert");
const usageFigure = (page: Page, text: string): Locator =>
  page.getByRole("region", { name: "Usage", exact: true }).getByText(text, { exact: true });
const pastButton = (page: Page): Locator => button(askScreen(page), "Past chats");
const pastList = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Past chats", exact: true });
const pastRow = (page: Page, title: string): Locator => pastList(page).locator(":scope > li").filter({ has: button(page, title) });
const confirmGroup = (scope: Locator): Locator => scope.getByRole("group", { name: "Confirm delete", exact: true });
const noteTitleField = (page: Page): Locator => page.getByRole("textbox", { name: "Title", exact: true });

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerContext(browser: Browser, width = 1280, light = false): Promise<BrowserContext> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 }, colorScheme: light ? "light" : undefined });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  return context;
}

async function openPage(context: BrowserContext, light = false): Promise<Page> {
  const page = await context.newPage();
  if (light) {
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
  return page;
}

async function ownerPage(browser: Browser, width = 1280, light = false): Promise<{ context: BrowserContext; page: Page }> {
  const context = await ownerContext(browser, width, light);
  const page = await openPage(context, light);
  return { context, page };
}

async function openAsk(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 768) {
    await button(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  } else {
    await button(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
    await button(page.getByRole("dialog", { name: "All sections" }), "Knowledge base").click();
  }
  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
}

/** The panel unlocks only after the save attempt: idle means the box is enabled and, after a finished ask, emptied. */
async function waitIdle(page: Page): Promise<void> {
  await expect(writingRegion(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText(WAITING_TEXT, { exact: true })).toHaveCount(0, { timeout: 15_000 });
  await expect(questionBox(page)).toBeEnabled({ timeout: 15_000 });
}

async function askAndWait(page: Page, question: string, count: number): Promise<void> {
  await questionBox(page).fill(question);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(count, { timeout: 15_000 });
  await waitIdle(page);
  await expect(questionBox(page)).toHaveValue("", { timeout: 15_000 });
}

async function openChatByName(page: Page, title: string): Promise<void> {
  await pastButton(page).click();
  await button(pastList(page), title).click();
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  if (theme === "dark") await expect(html).toHaveAttribute("data-theme", "dark");
  else await expect.poll(async () => (await html.getAttribute("data-theme")) ?? "light").toBe("light");
}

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
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [number, number, number, number];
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
const fontSizeOf = async (locator: Locator): Promise<number> => locator.first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

function recordAsks(page: Page): () => (string | null)[] {
  const seen: (string | null)[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === ASK_API) seen.push(request.postData());
  });
  return () => seen;
}

function readLogs(): string {
  return [EMBED_DIR, ANSWER_DIR]
    .map((dir) => path.join(dir, "received.jsonl"))
    .map((file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""))
    .join("\n");
}

function seedUsage(rows: unknown[]): void {
  fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true });
  fs.writeFileSync(USAGE_FILE, JSON.stringify({ usage_counts: rows }));
}
const count5 = (): void => {
  dbSet("usageNow", "2026-12-02T12:00:00.000Z");
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 5 }]);
};

type StoredImageFixture = { id: string; name: string; contentType: string; size: number };
function seedImages(records: StoredImageFixture[]): void {
  expect(STORE_DIR, "the test run sets SUPABASE_URL to a stand-in").not.toBe("");
  const base = readDbFile();
  const temp = DB_FILE + "." + process.pid + ".images.tmp";
  fs.writeFileSync(temp, JSON.stringify({ ...base, images: records }));
  fs.renameSync(temp, DB_FILE);
  fs.mkdirSync(STORE_DIR, { recursive: true });
  for (const record of records) {
    fs.writeFileSync(path.join(STORE_DIR, record.id), Buffer.alloc(record.size));
    fs.writeFileSync(path.join(STORE_DIR, record.id + ".type"), record.contentType);
  }
}

const TE = (id: string) => ({ question: QE, courses: [] as string[], status: "answered", answer: BUILT_E, sources: [SRC_E(id)] });
const TT = (id: string) => ({ question: QT, courses: [] as string[], status: "answered", answer: BUILT_T, sources: [SRC_T(id)] });
const SRC_PB = { id: POST_SLUG, title: POST_TITLE, status: "Published" };
const chatOf = async (request: APIRequestContext, id: string): Promise<{ turns: Record<string, unknown>[] }> => {
  const res = await ownerSend(request, "GET", CHATS + "?id=" + id);
  expect(res.status, "chat read status").toBe(200);
  return (res.json as { chat: { turns: Record<string, unknown>[] } }).chat;
};

test("E2E-48: a chat asked on one screen is listed and reopened on a fresh screen with its turns, course lines and sources", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, NE);
  const a = await ownerPage(browser);
  await openAsk(a.page);
  await pickCourses(askScreen(a.page), "Physics 101");
  await askAndWait(a.page, QE, 1);
  await askAndWait(a.page, QF, 2);
  const x1 = await answerRegion(chatItems(a.page).nth(0)).innerText();
  const x2 = await answerRegion(chatItems(a.page).nth(1)).innerText();
  await a.context.close();

  const b = await ownerPage(browser);
  await openAsk(b.page);
  await pastButton(b.page).click();
  await expect(button(pastList(b.page), QE)).toBeVisible();
  await expect(chatItems(b.page)).toHaveCount(0);
  await button(pastList(b.page), QE).click();
  await expect(pastList(b.page)).toHaveCount(0);
  await expect(chatItems(b.page)).toHaveCount(2);
  const item1 = chatItems(b.page).nth(0);
  const item2 = chatItems(b.page).nth(1);
  await expect(item1).toContainText(QE);
  await expect(item1).toContainText("Asked about: Physics 101");
  expect(await answerRegion(item1).innerText()).toBe(x1);
  await expect(button(sourcesListIn(item1), "Entropy basics")).toBeVisible();
  await expect(item2).toContainText(QF);
  await expect(item2).toContainText("Asked about: Physics 101");
  expect(await answerRegion(item2).innerText()).toBe(x2);
  await expect(sourcesListIn(item2)).toBeVisible();
  await expect(courseTrigger(askScreen(b.page))).toHaveAccessibleName("Courses: All courses");
  expect(await pickedNames(askScreen(b.page))).toEqual([]);
  await expect(questionBox(b.page)).toHaveValue("");
  await b.context.close();
});

test("E2E-49: a follow-up in a reopened chat is saved to that chat only, and the reload shows it", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const ne = await seedNote(request, NE);
  const nt = await seedNote(request, NT);
  const A = await saveChat(request, TE(ne));
  const B = await saveChat(request, TT(nt));
  count5();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await expect(usageFigure(page, "Questions today (UTC): 5")).toBeVisible();
  await openChatByName(page, QE);
  await expect(chatItems(page)).toHaveCount(1);
  await questionBox(page).fill(QS);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(2, { timeout: 15_000 });
  await waitIdle(page);
  await expect(questionBox(page)).toHaveValue("");
  const item2 = chatItems(page).nth(1);
  await expect(item2).toContainText(QS);
  await expect(item2).toContainText(BUILT_E);
  await expect(button(sourcesListIn(item2), "Entropy basics")).toBeVisible();
  expect((await item2.innerText()).toLowerCase()).not.toContain("titration");
  await expect(usageFigure(page, "Questions today (UTC): 6")).toBeVisible();

  await page.reload();
  await openAsk(page);
  await openChatByName(page, QE);
  await expect(chatItems(page)).toHaveCount(2);
  await expect(chatItems(page).nth(0)).toContainText(QE);
  await expect(chatItems(page).nth(1)).toContainText(QS);
  await openChatByName(page, QT);
  await expect(chatItems(page)).toHaveCount(1);
  await expect(chatItems(page).nth(0)).toContainText(QT);
  await expect(chatItems(page).nth(0)).not.toContainText(QS);
  await context.close();

  const chatA = await chatOf(request, A);
  expect(chatA.turns).toHaveLength(2);
  expect(chatA.turns[1]).toEqual({ question: QS, courses: [], status: "answered", answer: BUILT_E, sources: [{ ...SRC_E(ne), available: true }] });
  expect((await chatOf(request, B)).turns).toHaveLength(1);
});

test("E2E-50: a reply that is cut off is not saved, and the chat on disk stays as it was", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const ne = await seedNote(request, NE);
  const A = await saveChat(request, TE(ne));
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await openChatByName(page, QE);
  await expect(chatItems(page)).toHaveCount(1);
  mark(ANSWER_DIR, "reply-text", "One two three four five six");
  mark(ANSWER_DIR, "chunk-ms", "700");
  mark(ANSWER_DIR, "cut-after", "2");
  await questionBox(page).fill(QF);
  await askButton(page).click();
  await expect(screenAlert(page).first()).toHaveText(UNFINISHED_TEXT, { timeout: 20_000 });
  for (const name of ["reply-text", "chunk-ms", "cut-after"]) unmark(ANSWER_DIR, name);
  await expect(questionBox(page)).toHaveValue(QF);
  await expect(askButton(page)).toBeEnabled();
  await expect(chatItems(page)).toHaveCount(1);

  await page.reload();
  await openAsk(page);
  await openChatByName(page, QE);
  await expect(chatItems(page)).toHaveCount(1);
  await expect(chatItems(page).nth(0)).toContainText(QE);
  await expect(chatItems(page).nth(0)).toContainText(BUILT_E);
  await expect(askScreen(page)).not.toContainText("One t");
  await expect(askScreen(page)).not.toContainText(QF);
  expect((await chatOf(request, A)).turns).toHaveLength(1);
  await context.close();
});

test("E2E-51: leaving while an answer is still being written saves nothing", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const ne = await seedNote(request, NE);
  const A = await saveChat(request, TE(ne));
  mark(ANSWER_DIR, "reply-text", "One two three four five six");
  mark(ANSWER_DIR, "chunk-ms", "700");
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await openChatByName(page, QE);
  await expect(chatItems(page)).toHaveCount(1);
  const posts: string[] = [];
  let began = false;
  page.on("request", (req) => {
    if (began && req.method() === "POST" && new URL(req.url()).pathname === CHATS) posts.push(req.url());
  });
  await questionBox(page).fill(QF);
  began = true;
  await askButton(page).click();
  await expect(writingRegion(page)).toContainText("One t", { timeout: 15_000 });
  await page.reload();
  await openAsk(page);
  await openChatByName(page, QE);
  await expect(chatItems(page)).toHaveCount(1);
  await expect(chatItems(page).nth(0)).toContainText(QE);
  await expect(askScreen(page)).not.toContainText(QF);
  await page.waitForTimeout(6000);
  const chat = await chatOf(request, A);
  expect(chat.turns).toHaveLength(1);
  expect(chat.turns[0]).toEqual(expect.objectContaining({ question: QE }));
  expect(posts, "no save request after the ask began").toEqual([]);
  await context.close();
});

test("E2E-52: deleting a chat is confirmed, sent once, and a screen still holding the chat finds it gone", async ({ browser, request }) => {
  test.setTimeout(120_000);
  freshState();
  const ne = await seedNote(request, NE);
  const nt = await seedNote(request, NT);
  const A = await saveChat(request, TE(ne));
  await saveChat(request, TT(nt));
  const context = await ownerContext(browser);
  const p1 = await openPage(context);
  const p2 = await openPage(context);
  const p3 = await openPage(context);
  for (const p of [p1, p2, p3]) await openAsk(p);
  await pastButton(p2).click();
  await expect(button(pastList(p2), QE)).toBeVisible();
  await openChatByName(p3, QE);
  await expect(chatItems(p3)).toHaveCount(1);

  await pastButton(p1).click();
  await expect(button(pastList(p1), QE)).toBeVisible();
  await button(pastRow(p1, QE), "Delete").click();
  await expect(confirmGroup(pastRow(p1, QE))).toContainText('Delete "What is entropy?"? This cannot be undone.');
  await button(confirmGroup(pastRow(p1, QE)), "Cancel").click();
  await expect(pastRow(p1, QE)).toHaveCount(1);
  await expect(pastRow(p1, QT)).toHaveCount(1);
  await button(pastRow(p1, QE), "Delete").click();
  const deletes: string[] = [];
  p1.on("request", (req) => {
    if (req.method() === "DELETE" && new URL(req.url()).pathname === CHATS) deletes.push(req.url());
  });
  await button(confirmGroup(pastRow(p1, QE)), "Confirm delete").dblclick();
  await expect(button(pastList(p1), QE)).toHaveCount(0);
  await expect(button(pastList(p1), QT)).toBeVisible();
  expect(deletes).toHaveLength(1);
  await expect(askScreen(p1)).not.toContainText(QE);
  await expect(askScreen(p1)).not.toContainText(BUILT_E);

  forget();
  const used = await questionsToday(request);
  await button(pastList(p2), QE).click();
  await expect(screenAlert(p2).first()).toHaveText("This chat no longer exists.");
  await expect(chatItems(p2)).toHaveCount(0);
  await expect(askScreen(p2)).not.toContainText(BUILT_E);

  await questionBox(p3).fill(QS);
  await askButton(p3).click();
  await expect(screenAlert(p3).first()).toHaveText("This chat no longer exists.", { timeout: 15_000 });
  await expect(chatItems(p3)).toHaveCount(0);
  await expect(questionBox(p3)).toHaveValue(QS);
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  expect(await questionsToday(request)).toBe(used);

  await button(pastRow(p1, QT), "Delete").click();
  await button(confirmGroup(pastRow(p1, QT)), "Confirm delete").click();
  await expect(askScreen(p1).getByText("No past chats yet.", { exact: true })).toBeVisible();
  expect((await ownerSend(request, "GET", CHATS + "?id=" + A)).status).toBe(404);
  await context.close();
});

test("E2E-53: a source that no longer exists is shown as gone, and a live one still opens its note", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const ne = await seedNote(request, NE);
  const nt = await seedNote(request, NT);
  await seedPost(request);
  const A = await saveChat(request, { ...TE(ne), sources: [SRC_E(ne), SRC_PB] });
  await saveChat(request, TT(nt), A);
  expect((await ownerSend(request, "DELETE", API + "?id=" + ne)).status).toBe(200);
  expect((await ownerSend(request, "DELETE", POSTS_API + "?id=" + POST_SLUG)).status).toBe(200);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await openChatByName(page, QE);
  await expect(chatItems(page)).toHaveCount(2);
  const item1 = chatItems(page).nth(0);
  const item2 = chatItems(page).nth(1);
  await expect(answerRegion(item1)).toContainText(BUILT_E);
  const gone = sourcesListIn(item1).getByRole("listitem");
  await expect(gone).toHaveCount(2);
  await expect(sourcesListIn(item1).getByRole("button")).toHaveCount(0);
  await expect(gone.nth(0)).toContainText("Entropy basics");
  await expect(gone.nth(0)).toContainText("Physics 101");
  await expect(gone.nth(0)).toContainText("No longer available");
  await expect(gone.nth(1)).toContainText("Entropy for beginners");
  await expect(gone.nth(1)).toContainText("Post: Published");
  await expect(gone.nth(1)).toContainText("No longer available");
  await expect(button(sourcesListIn(item2), "Titration")).toBeVisible();
  await expect(sourcesListIn(item2)).not.toContainText("No longer available");
  await button(sourcesListIn(item2), "Titration").click();
  await expect(noteTitleField(page)).toHaveValue("Titration");
  await context.close();

  const chat = await chatOf(request, A);
  const flags = (turn: Record<string, unknown>): unknown[] => (turn.sources as { available: boolean }[]).map((s) => s.available);
  expect(flags(chat.turns[0])).toEqual([false, false]);
  expect(flags(chat.turns[1])).toEqual([true]);
});

test("E2E-54: saved chats are on no public page, and study results are stored nowhere", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const ne = await seedNote(request, NE);
  await seedPost(request);
  const A = await saveChat(request, TE(ne));
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await button(areasGroup(page), "Study").click();
  const studyScreen = page.locator('section[aria-label="Study from your notes"]');
  const summarySection = page.locator('section[aria-label="Summarise from your notes"]');
  await expect(studyScreen).toBeVisible();
  await studyScreen.getByRole("group", { name: "Course", exact: true }).getByRole("radio", { name: "Physics 101", exact: true }).click();
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ items: [{ prompt: "QUIZMARK-1", answer: "QUIZMARK-2", source: 1 }] }));
  await button(studyScreen, "Generate").click();
  await expect(studyScreen.getByRole("list", { name: "Quiz questions", exact: true })).toContainText("QUIZMARK-1", { timeout: 15_000 });
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ summary: "SUMMARYMARK-3", sources: [1] }));
  await button(summarySection, "Summarise").click();
  await expect(summarySection.getByRole("article", { name: "Summary", exact: true })).toContainText("SUMMARYMARK-3", { timeout: 15_000 });
  await context.close();

  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const res = await send(request, null, "GET", url);
    expect(res.status, url).toBe(200);
    for (const needle of [QE, "From your notes", "Past chats", CHATS, A]) expect(res.text, url + " holds no " + needle).not.toContain(needle);
  }
  for (const url of ["/chats/" + A + "/", "/ask/" + A + "/", "/blog/" + A + "/"]) {
    expect((await send(request, null, "GET", url)).status, url).toBe(404);
  }
  const listed = await ownerSend(request, "GET", CHATS);
  expect(listed.json).toEqual({ chats: [{ id: A, title: QE }] });
  const stored = fs.readFileSync(DB_FILE, "utf8");
  expect(stored).not.toContain("QUIZMARK");
  expect(stored).not.toContain("SUMMARYMARK");
});

test("E2E-55: asking in a reopened chat sends only that chat's turns and the question, and counts one question", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const adminEmail = setting("ADMIN_EMAIL");
  expect(adminEmail, "the test run sets ADMIN_EMAIL").not.toBe("");
  const profile = await ownerSend(request, "PUT", "/api/admin/profile/", {
    name: "MARK-name",
    headline: "MARK-headline",
    about: ["MARK-about"],
    photo: "MARK-photo.png",
    email: "mark@example.com",
    resumeLink: "https://example.com/MARK-resume",
    socialLinks: [],
  });
  expect(profile.status, "profile seed").toBe(200);
  for (const [url, content] of [
    ["/api/admin/experience/", { year: "2022", title: "MARK-exp", company: "MARK-expco", duration: "2 years", description: "MARK-did", details: [] }],
    ["/api/admin/projects/", { title: "MARK-proj", shortDesc: "MARK-x", description: [], tech: [], github: "", demo: "" }],
    ["/api/admin/certifications/", { name: "MARK-cert", icon: "/badges/a.png", url: "https://example.test/a" }],
    ["/api/admin/tech-stack/", { category: "MARK-stack", tools: [{ name: "MARK-tool", icon: "/icons/t.svg" }] }],
  ] as [string, unknown][]) {
    const saved = await ownerSend(request, "POST", url, { position: 0, content });
    expect(saved.status, url).toBe(200);
  }
  seedImages([{ id: "11111111-1111-4111-8111-111111111111", name: "MARK-image.png", contentType: "image/png", size: 12 }]);
  const ne = await seedNote(request, NE);
  const nt = await seedNote(request, NT);
  await saveChat(request, { ...TE(ne), courses: ["Physics 101"] });
  await saveChat(request, TT(nt));
  count5();
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await openChatByName(page, QE);
  await expect(chatItems(page)).toHaveCount(1);
  await pastButton(page).click();
  await button(pastRow(page, QT), "Delete").click();
  await button(confirmGroup(pastRow(page, QT)), "Confirm delete").click();
  await expect(pastRow(page, QT)).toHaveCount(0);
  await pickCourses(askScreen(page), "Physics 101");
  await expect(usageFigure(page, "Questions today (UTC): 5")).toBeVisible();
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  await questionBox(page).fill(QS);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(2, { timeout: 15_000 });
  await waitIdle(page);
  await expect(questionBox(page)).toHaveValue("");
  await expect(usageFigure(page, "Questions today (UTC): 6")).toBeVisible();

  const embeds = embedLines();
  expect(embeds).toHaveLength(1);
  expect(embeds[0].input).toEqual([PREFIXED(QE + "\n" + QS)]);
  const answers = answerLines();
  expect(answers).toHaveLength(1);
  const sent = JSON.stringify(answers[0].body.messages);
  for (const needle of [QE, BUILT_E, QS]) expect(sent).toContain(needle);
  const logs = readLogs().toLowerCase();
  for (const needle of ["MARK-", "mark@example.com", adminEmail, "Physics 101", "titration", "What is a titration"]) {
    expect(logs, "logs hold no " + needle).not.toContain(needle.toLowerCase());
  }
  expect(JSON.parse(fs.readFileSync(USAGE_FILE, "utf8"))).toEqual({ usage_counts: [{ day: "2026-12-02", kind: "question", uses: 6 }] });
  await context.close();
});

test("E2E-56: the list, the confirm and a chat with long words fit a 375 px screen and stay readable in both themes", async ({ browser, request }) => {
  test.setTimeout(120_000);
  freshState();
  const WORD = "Supercalifragilisticexpialidocious";
  const QLONG = "Why does " + WORD.repeat(5) + " entropy always rise?";
  const title = "Entropy " + WORD.repeat(3) + " notes";
  const id = await seedNote(request, { title, course: "Physics 101", text: NE.text });
  const turn = { question: QLONG, courses: ["Physics 101"], status: "answered", answer: "Entropy rises. ".repeat(40).trim(), sources: [{ id, title, course: "Physics 101" }] };
  const A = await saveChat(request, turn);
  await saveChat(request, { ...turn, question: QF }, A);
  const shortName = Array.from(QLONG).slice(0, 59).join("") + "…";

  const inside = async (locator: Locator, label: string): Promise<void> => {
    await locator.first().scrollIntoViewIfNeeded();
    const box = await locator.first().boundingBox();
    expect(box, label + " has a box").not.toBeNull();
    const b = box as { x: number; width: number };
    expect(b.x, label + " left edge").toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, label + " right edge").toBeLessThanOrEqual(375);
  };
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await ownerPage(browser, 375, true);
    await openAsk(page);
    await setTheme(page, theme);
    await pastButton(page).click();
    const name = pastList(page).getByRole("listitem").first().getByRole("button").first();
    await expect(name).toHaveText(shortName);
    const row = pastList(page).getByRole("listitem").first();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme + " list width").toBeLessThanOrEqual(375);
    await button(row, "Delete").click();
    const group = confirmGroup(row);
    await expect(group).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme + " confirm width").toBeLessThanOrEqual(375);
    const confirmText = group.getByText("This cannot be undone.").first();
    await inside(name, theme + " name button");
    await inside(button(row, "Delete"), theme + " Delete");
    await inside(group, theme + " confirm group");
    for (const [label, loc] of [["name button", name], ["confirm text", confirmText]] as [string, Locator][]) {
      expect(await fontSizeOf(loc), theme + " " + label + " font size").toBeGreaterThanOrEqual(14);
      expect(await contrastOf(loc), theme + " " + label + " contrast").toBeGreaterThanOrEqual(4.5);
    }
    await button(group, "Cancel").click();
    await name.click();
    await expect(chatItems(page)).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme + " chat width").toBeLessThanOrEqual(375);
    await expect(chatItems(page).nth(0)).toContainText(QLONG);
    for (let i = 0; i < 2; i++) {
      const item = chatItems(page).nth(i);
      await inside(item.getByText(i === 0 ? QLONG : QF, { exact: true }), theme + " question " + (i + 1));
      await inside(answerRegion(item), theme + " answer " + (i + 1));
      await inside(button(sourcesListIn(item), title), theme + " source " + (i + 1));
      expect(await fontSizeOf(answerRegion(item)), theme + " answer font").toBeGreaterThanOrEqual(14);
      expect(await contrastOf(answerRegion(item)), theme + " answer contrast").toBeGreaterThanOrEqual(4.5);
    }
    await context.close();
  }
});

test("E2E-57: a turn whose save fails stays on screen, the next ask sends the screen's turns, and the next save creates the chat", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, NE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);
  dbSet("chatsUnreachable", true);
  await questionBox(page).fill(QE);
  await askButton(page).click();
  await expect(screenAlert(page).first()).toHaveText("The chat could not be saved.", { timeout: 15_000 });
  await waitIdle(page);
  await expect(chatItems(page)).toHaveCount(1);
  await expect(chatItems(page).nth(0)).toContainText(QE);
  await expect(chatItems(page).nth(0)).toContainText(BUILT_E);
  await expect(questionBox(page)).toHaveValue("");
  await expect(usageFigure(page, "Questions today (UTC): 1")).toBeVisible();
  dbUnset("chatsUnreachable");
  await questionBox(page).fill(QF);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(2, { timeout: 15_000 });
  await waitIdle(page);
  await expect(questionBox(page)).toHaveValue("");
  await expect(screenAlert(page)).toHaveCount(0);
  expect(asks()).toHaveLength(2);
  expect(asks()[1]).toBe(JSON.stringify({ question: QF, turns: [{ question: QE, answer: BUILT_E }], stream: true }));
  const listed = (await ownerSend(request, "GET", CHATS)).json as { chats: { id: string; title: string }[] };
  expect(listed.chats).toHaveLength(1);
  expect(listed.chats[0].title).toBe(QF);
  const chat = await chatOf(request, listed.chats[0].id);
  expect(chat.turns).toHaveLength(1);
  expect(chat.turns[0]).toEqual(expect.objectContaining({ question: QF }));
  await context.close();
});

test("E2E-58: a list that cannot be read, a chat that cannot be opened and a chat that cannot be deleted each show their own alert", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const ne = await seedNote(request, NE);
  const nt = await seedNote(request, NT);
  const A = await saveChat(request, TE(ne));
  await saveChat(request, TT(nt));
  const { context, page } = await openOwner(browser);
  const alertWith = (text: string): Locator => screenAlert(page).filter({ hasText: text }).first();

  dbSet("chatsUnreachable", true);
  await pastButton(page).click();
  await expect(alertWith("The chats could not be loaded.")).toBeVisible();
  await expect(askScreen(page).getByText("No past chats yet.", { exact: true })).toHaveCount(0);
  await expect(pastList(page).getByRole("listitem")).toHaveCount(0);

  dbUnset("chatsUnreachable");
  await pastButton(page).click();
  await pastButton(page).click();
  await expect(pastList(page).getByRole("listitem")).toHaveCount(2);
  dbSet("chatsUnreachable", true);
  await button(pastList(page), QE).click();
  await expect(alertWith("The chats could not be loaded.")).toBeVisible();
  await expect(chatItems(page)).toHaveCount(0);

  dbUnset("chatsUnreachable");
  await pastButton(page).click();
  await expect(pastRow(page, QE)).toHaveCount(1);
  await button(pastRow(page, QE), "Delete").click();
  dbSet("chatsUnreachable", true);
  await button(confirmGroup(pastRow(page, QE)), "Confirm delete").click();
  await expect(alertWith("The chat could not be deleted.")).toBeVisible();
  await expect(pastRow(page, QE)).toHaveCount(1);
  dbUnset("chatsUnreachable");
  expect((await ownerSend(request, "GET", CHATS + "?id=" + A)).status).toBe(200);
  await context.close();
});

async function openOwner(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const made = await ownerPage(browser);
  await openAsk(made.page);
  return made;
}

test("E2E-59: the Ask screen's files keep the browser store, the list and the panel inside their boundaries", async () => {
  const root = process.cwd();
  const read = (rel: string): string => fs.readFileSync(path.join(root, rel), "utf8");
  const has = (text: string, words: string[], label: string): void => {
    for (const w of words) expect(text.includes(w), label + " must contain " + w).toBe(true);
  };
  const none = (text: string, words: string[], label: string): void => {
    for (const w of words) expect(text.includes(w), label + " must not contain " + w).toBe(false);
  };
  const chatsClient = read("src/lib/admin/chatsClient.ts");
  has(chatsClient, ["/api/admin/study-notes/chats/", "fetch(", "no-store", "ChatNotFoundError"], "chatsClient");
  none(chatsClient, ["localStorage", "sessionStorage", "indexedDB", "document.cookie", "console.", "lib/server", "server-only"], "chatsClient");
  const askClient = read("src/lib/admin/askClient.ts");
  has(askClient, ["chatId", "ChatNotFoundError", "application/x-ndjson", "getReader(", "TextDecoder", "ASK_TURN_CAP", "stream: true"], "askClient");
  const list = read("src/app/components/admin/ChatList.tsx");
  has(list, ["aria-expanded", "deleteQuestion(", "LIST_MESSAGES.confirmDelete", "CHAT_MESSAGES.empty"], "ChatList");
  none(list, ["fetch(", "localStorage", "sessionStorage", "console.", "dangerouslySetInnerHTML", "rgb(", "hsl(", "dark:"], "ChatList");
  expect(/#[0-9a-fA-F]{3,8}\b/.test(list), "ChatList has no hex colour").toBe(false);
  const panel = askPanelSource();
  has(panel, ["ChatList", "createHttpChatsStore", "CHAT_MESSAGES.sourceGone", "CHAT_MESSAGES.saveFailed", "CHAT_MESSAGES.notFound"], "AskPanel");
  for (const part of askPanelFiles()) none(part.text, ["fetch(", "localStorage", "sessionStorage", "indexedDB"], part.file);
  const found = execFileSync("git", ["grep", "--untracked", "-lE", "lib/admin/chats|chatsClient|chatStore|ChatList", "--", "src/app"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((l) => l !== "");
  for (const file of found) {
    const ok = file.startsWith("src/app/components/admin/") || file.startsWith("src/app/api/admin/");
    expect(ok, file + " must not import the chat files from outside the admin folders").toBe(true);
  }
});

test("E2E-60: the standing docs say that Ask chats are kept until the owner deletes them", async () => {
  const root = process.cwd();
  const read = (rel: string): string => fs.readFileSync(path.join(root, rel), "utf8");
  const lineStarting = (text: string, start: string, label: string): string => {
    const found = text.split("\n").find((l) => l.startsWith(start));
    expect(found, label + " must have a line starting " + start).toBeTruthy();
    return found ?? "";
  };
  const has = (line: string, words: string[], label: string): void => {
    for (const w of words) expect(line.includes(w), label + " must contain " + w).toBe(true);
  };
  const none = (line: string, words: string[], label: string): void => {
    for (const w of words) expect(line.includes(w), label + " must not contain " + w).toBe(false);
  };
  const claude = read("CLAUDE.md");
  const chatsRow = claude.split("\n").find((l) => l.includes("/api/admin/study-notes/chats/") && l.includes("src/app/api/admin/study-notes/chats/route.ts")) ?? "";
  expect(chatsRow, "CLAUDE.md must have a line naming the chats route and its file").not.toBe("");
  has(chatsRow, ["owner check runs first", "dynamic"], "CLAUDE.md chats row");
  const askRow = claude.split("\n").find((l) => l.includes("/api/admin/study-notes/ask/") && l.includes("src/app/api/admin/study-notes/ask/route.ts")) ?? "";
  expect(askRow, "CLAUDE.md must have a line naming the ask route and its file").not.toBe("");
  has(askRow, ["chatId", "the 10 most recent earlier turns of the same chat", "word by word", "optional courses", "never stored", "no blog post", "drafts"], "CLAUDE.md ask row");
  const storage = lineStarting(claude, "**Content storage.**", "CLAUDE.md");
  has(storage, ["ask_chats", "ask_chat_turns", "kept until the owner deletes them", "the 10 most recent earlier turns of the same chat", "usage_counts"], "Content storage");
  none(storage, ["questions and answers are never stored or logged and are held in the page only"], "Content storage");
  const reference = read("Reference.md");
  has(reference, ["ChatList", "chatStore.ts", "chatsClient", "/api/admin/study-notes/chats/", "ask_chats", "Past chats", "No longer available", "chatId"], "Reference.md");
  const overview = read("docs/features/OVERVIEW.md");
  const item12 = lineStarting(overview, "12.", "OVERVIEW.md");
  has(item12, ["kept until the owner deletes them", "never from the earlier turns", "never stored"], "OVERVIEW item 12");
  none(item12, ["questions and answers are never stored"], "OVERVIEW item 12");
  const item14 = lineStarting(overview, "14.", "OVERVIEW.md");
  has(item14, ["ANTHROPIC_API_KEY", "Haiku", "[human: intent §4]", "the 10 most recent earlier turns of the same chat"], "OVERVIEW item 14");
  none(item14, ["questions and answers are never stored"], "OVERVIEW item 14");
});
