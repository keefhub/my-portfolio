import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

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
