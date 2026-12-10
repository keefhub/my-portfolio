import fs from "node:fs";
import path from "node:path";
import { askPanelFiles, askPanelSource } from "./support/askPanelSource";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { courseTrigger, openCourses, closeCourses, pickCourses, pickedNames } from "./support/coursePicker";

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

test.afterEach(() => {
  unmarkAll();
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

test("E2E-01: earlier turns reach the search and the answer service, capped to three questions in the search", async ({ request }) => {
  freshState();
  const id = await seedNote(request, NE);
  forget();

  const a = await ask(request, { question: QF, turns: [{ question: QE, answer: BUILT_E }] });
  expect(a.status).toBe(200);
  expect(a.json).toEqual({ status: "answered", answer: BUILT_E, sources: [{ id, title: "Entropy basics", course: "Physics 101" }] });
  const embeds = embedLines();
  expect(embeds).toHaveLength(1);
  expect(embeds[0].input).toEqual([PREFIXED("What is entropy?\nExplain the second point more simply")]);
  const answers = answerLines();
  expect(answers).toHaveLength(1);
  const body = answers[0].body;
  expect(Object.keys(body).sort()).toEqual(["max_tokens", "messages", "model", "output_config", "system"]);
  expect(body.messages).toEqual([
    { role: "user", content: QE },
    { role: "assistant", content: BUILT_E },
    { role: "user", content: "Question: " + QF + "\n\nNotes:\n\n" + NOTES_E },
  ]);
  expect(body.system).toContain("Earlier messages, when present, are earlier questions and answers of the same conversation");
  expect(body.system).toContain("NOT_COVERED");

  forget();
  const b = await ask(request, {
    question: QF,
    turns: [
      { question: "Turn one about entropy", answer: "Answer one" },
      { question: "Turn two about entropy", answer: "Answer two" },
      { question: "Turn three about entropy", answer: "Answer three" },
      { question: "Turn four about entropy", answer: "Answer four" },
    ],
  });
  expect(b.status).toBe(200);
  expect((b.json as { status: string }).status).toBe("answered");
  const searches = embedLines();
  expect(searches).toHaveLength(1);
  expect(searches[0].input).toEqual([
    PREFIXED("Turn two about entropy\nTurn three about entropy\nTurn four about entropy\nExplain the second point more simply"),
  ]);
  expect(JSON.stringify(searches[0].input)).not.toContain("Turn one");
  expect(JSON.stringify(searches[0].input)).not.toContain("Answer");
  const messages = answerLines()[0].body.messages;
  expect(messages).toHaveLength(9);
  expect(messages[0]).toEqual({ role: "user", content: "Turn one about entropy" });
  expect(messages[1]).toEqual({ role: "assistant", content: "Answer one" });
  expect(messages[7]).toEqual({ role: "assistant", content: "Answer four" });
  expect(messages[8].role).toBe("user");
  expect(messages[8].content.startsWith("Question: Explain the second point more simply")).toBe(true);
});

test("E2E-02: a stream body gets newline-separated JSON lines, text pieces then one final line", async ({ request }) => {
  freshState();
  const id = await seedNote(request, NE);
  forget();
  const SRC = { id, title: "Entropy basics", course: "Physics 101" };

  const a = await ask(request, { question: QE, stream: true });
  expect(a.status).toBe(200);
  expect(a.headers["content-type"].startsWith("application/x-ndjson")).toBe(true);
  expect(a.headers["cache-control"]).toBe("no-store, no-transform");
  const linesA = linesOfReply(a.text);
  const textLines = linesA.slice(0, -1);
  expect(textLines.length).toBeGreaterThanOrEqual(5);
  for (const line of textLines) {
    expect(sortedKeys(line)).toEqual(["text", "type"]);
    expect(line.type).toBe("text");
  }
  expect(textLines.map((line) => line.text as string).join("").trim()).toBe(BUILT_E);
  expect(linesA[linesA.length - 1]).toEqual({ type: "done", status: "answered", answer: BUILT_E, sources: [SRC] });
  const logged = answerLines();
  expect(logged).toHaveLength(1);
  expect(Object.keys(logged[0].body).sort()).toEqual(["max_tokens", "messages", "model", "output_config", "stream", "system"]);
  expect(logged[0].body.stream).toBe(true);
  expect(logged[0].body.messages).toHaveLength(1);
  expect(await questionsToday(request)).toBe(1);

  const b = await ask(request, { question: QF, turns: [{ question: QE, answer: BUILT_E }], stream: true });
  expect(b.status).toBe(200);
  const linesB = linesOfReply(b.text);
  expect(linesB[linesB.length - 1]).toEqual({ type: "done", status: "answered", answer: BUILT_E, sources: [SRC] });
  const all = answerLines();
  expect(all[all.length - 1].body.messages).toHaveLength(3);
  expect(all[all.length - 1].body.stream).toBe(true);
  expect(await questionsToday(request)).toBe(2);
});

test("E2E-03: a not-covered answer is held back, never streamed as text", async ({ request }) => {
  freshState();
  const id = await seedNote(request, NE);
  forget();

  for (const value of ["NOT_COVERED", "NOT_COVERED.", "  NOT_COVERED  "]) {
    mark(ANSWER_DIR, "reply-text", value);
    const reply = await ask(request, { question: QE, stream: true });
    expect(reply.status).toBe(200);
    expect(linesOfReply(reply.text)).toEqual([{ type: "done", status: "not-covered" }]);
  }

  mark(ANSWER_DIR, "reply-text", "NOT_COVERED but more");
  const reply = await ask(request, { question: QE, stream: true });
  expect(reply.status).toBe(200);
  const lines = linesOfReply(reply.text);
  expect(lines.slice(0, -1).map((line) => line.text)).toEqual(["NOT_COVERED but", " more"]);
  expect(lines[lines.length - 1]).toEqual({
    type: "done",
    status: "answered",
    answer: "NOT_COVERED but more",
    sources: [{ id, title: "Entropy basics", course: "Physics 101" }],
  });
  expect(await questionsToday(request)).toBe(4);
});

test("E2E-04: a failed, unreadable or empty streamed request ends in an error line or a plain reply and counts nothing", async ({ request }) => {
  freshState();
  await seedNote(request, NE);
  forget();

  // (a) cut off after two pieces
  mark(ANSWER_DIR, "reply-text", "One two three four five six");
  mark(ANSWER_DIR, "cut-after", "2");
  const a = await ask(request, { question: QE, stream: true });
  expect(a.status).toBe(200);
  expect(linesOfReply(a.text)).toEqual([
    { type: "text", text: "One t" },
    { type: "text", text: "wo th" },
    { type: "error", error: "unavailable" },
  ]);
  unmarkAll();

  // (b) down
  mark(ANSWER_DIR, "down");
  const b = await ask(request, { question: QE, stream: true });
  expect(b.status).toBe(200);
  expect(linesOfReply(b.text)).toEqual([{ type: "error", error: "unavailable" }]);
  unmarkAll();

  // (c) not set up
  mark(ANSWER_DIR, "unset");
  const c = await ask(request, { question: QE, stream: true });
  expect(c.status).toBe(200);
  expect(linesOfReply(c.text)).toEqual([{ type: "error", error: "unavailable" }]);
  unmarkAll();

  // (d) stop reason other than end_turn
  mark(ANSWER_DIR, "stop-reason", "max_tokens");
  const d = await ask(request, { question: QE, stream: true });
  expect(d.status).toBe(200);
  const dLines = linesOfReply(d.text);
  expect(dLines.slice(0, -1).map((line) => line.text as string).join("").trim()).toBe(BUILT_E);
  expect(dLines.slice(0, -1).every((line) => line.type === "text")).toBe(true);
  expect(dLines[dLines.length - 1]).toEqual({ type: "error", error: "unavailable" });
  unmarkAll();

  // (e) a course with no notes
  forget();
  const e = await ask(request, { question: QE, courses: ["Nowhere 999"], stream: true });
  expect(e.status).toBe(200);
  expect(linesOfReply(e.text)).toEqual([{ type: "done", status: "course-empty" }]);
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);

  // (f) an invalid body is a plain JSON refusal
  const f = await ask(request, { question: "", stream: true });
  expect(f.status).toBe(400);
  expect(f.headers["content-type"].startsWith("application/json")).toBe(true);
  expect(f.json).toEqual({ error: "invalid" });

  expect(await questionsToday(request)).toBe(0);
});

test("E2E-05: invalid turns are refused before anything is sent, valid ones are accepted", async ({ request }) => {
  freshState();
  await seedNote(request, NE);
  forget();
  const TURN = { question: "Earlier question", answer: "Earlier answer" };
  const invalid: [string, unknown, boolean?][] = [
    ["a", "x"],
    ["b", {}],
    ["c", ["x"]],
    ["d", [{ question: "Q" }]],
    ["e", [{ question: "Q", answer: "A", extra: 1 }]],
    ["f", [{ question: "", answer: "A" }]],
    ["g", [{ question: "   ", answer: "A" }]],
    ["h", [{ question: "a".repeat(1001), answer: "A" }]],
    ["i", [{ question: "Q", answer: "" }]],
    ["j", [{ question: "Q", answer: "   " }]],
    ["k", [{ question: "Q", answer: "A\u0000" }]],
    ["l", [{ question: "Q", answer: "a".repeat(10001) }]],
    ["m", Array.from({ length: 11 }, () => TURN)],
    ["n", Array.from({ length: 11 }, () => TURN), true],
  ];
  for (const [label, turns, stream] of invalid) {
    const reply = await ask(request, { question: QE, turns, ...(stream ? { stream: true } : {}) });
    expect(reply.status, "case " + label).toBe(400);
    expect(reply.json, "case " + label).toEqual({ error: "invalid" });
  }
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  expect(await questionsToday(request)).toBe(0);

  for (const turns of [null, []]) {
    const reply = await ask(request, { question: QE, turns });
    expect(reply.status).toBe(200);
    expect((reply.json as { status: string }).status).toBe("answered");
  }

  forget();
  const q = await ask(request, { question: QE, turns: Array.from({ length: 10 }, () => TURN) });
  expect(q.status).toBe(200);
  expect((q.json as { status: string }).status).toBe("answered");
  const qMessages = answerLines()[0].body.messages;
  expect(qMessages).toHaveLength(21);
  expect(qMessages[0]).toEqual({ role: "user", content: "Earlier question" });

  forget();
  const r = await ask(request, { question: QE, turns: [{ question: "a".repeat(1000), answer: "a".repeat(10000) }] });
  expect(r.status).toBe(200);
  expect((r.json as { status: string }).status).toBe("answered");
  const rMessages = answerLines()[0].body.messages;
  expect(rMessages).toHaveLength(3);
  expect(rMessages[1].content).toHaveLength(10000);
});

test("E2E-06: both reply modes refuse a visitor without the owner's sign-in before anything is read or sent", async ({ request }) => {
  freshState();
  await seedNote(request, NE);
  forget();
  const BODY = { question: QF, turns: [{ question: QE, answer: BUILT_E }] };
  const other = await otherCookie();

  for (const body of [BODY, { ...BODY, stream: true }]) {
    const none = await send(request, null, "POST", ASK_API, body);
    expect(none.status).toBe(401);
    expect(none.headers["content-type"].startsWith("application/json")).toBe(true);
    expect(none.json).toEqual({ error: "not-signed-in" });
    expect(none.text).not.toContain("Entropy");

    const stranger = await send(request, other, "POST", ASK_API, body);
    expect(stranger.status).toBe(403);
    expect(stranger.json).toEqual({ error: "not-allowed" });
    expect(stranger.text).not.toContain("Entropy");
  }
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  expect(await questionsToday(request)).toBe(0);
});

test("E2E-07: the earlier question widens the search text but the course limit and the post search still apply", async ({ request }) => {
  freshState();
  const idE = await seedNote(request, NE);
  await seedNote(request, NR);
  await seedPost(request);
  const warm = await ask(request, { question: "What is a measure of disorder?" });
  expect(warm.status).toBe(200);
  forget();

  const a = await ask(request, { question: QX, courses: ["Physics 101"], turns: [{ question: QE, answer: BUILT_E }] });
  expect(a.status).toBe(200);
  const aJson = a.json as { status: string; sources: unknown[] };
  expect(aJson.status).toBe("answered");
  expect(aJson.sources).toEqual([{ id: idE, title: "Entropy basics", course: "Physics 101" }]);
  const searches = embedLines();
  expect(searches).toHaveLength(1);
  expect(searches[0].input).toEqual([PREFIXED("What is entropy?\nGive me a second example")]);

  const b = await ask(request, { question: QX, turns: [{ question: QE, answer: BUILT_E }] });
  expect(b.status).toBe(200);
  const bJson = b.json as { status: string; sources: { title: string }[] };
  expect(bJson.status).toBe("answered");
  const titles = bJson.sources.map((source) => source.title);
  expect(titles).toEqual(expect.arrayContaining(["Entropy basics", "Entropy in reactions", "Entropy for beginners"]));
});

function readSource(file: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), file), "utf8");
}
function gitGrep(args: string[]): string {
  try {
    return execFileSync("git", ["grep", "--untracked", ...args], { cwd: process.cwd(), encoding: "utf8" });
  } catch {
    return "";
  }
}

test("E2E-08: the source keeps its boundaries (one usage count, no stray calls, no new package)", () => {
  const store = readSource("src/lib/server/askStore.ts");
  expect(store.split("await recordUse(").length - 1, "one recordUse").toBe(1);
  for (const needle of ["checkTurns(", "streamAnswerFromParts(", "readyPostSearch(", "readNoteSummaries(", "embedQuestion("]) {
    expect(store, needle).toContain(needle);
  }
  expect(store.indexOf("readNoteSummaries(")).toBeLessThan(store.indexOf("embedQuestion("));
  for (const banned of ["fetch(", "process.env", "console.", "writeFile", "appendFile", "Anthropic", "studyFromParts"]) {
    expect(store, banned).not.toContain(banned);
  }

  const answer = readSource("src/lib/server/answer.ts");
  for (const needle of [
    "content_block_delta",
    "text_delta",
    "message_delta",
    "message_stop",
    "chunk-ms",
    "cut-after",
    "export async function streamAnswerFromParts",
  ]) {
    expect(answer, needle).toContain(needle);
  }
  for (const banned of ["console.", "maxDuration", "localStorage"]) expect(answer, banned).not.toContain(banned);

  const route = readSource("src/app/api/admin/study-notes/ask/route.ts");
  for (const needle of ["application/x-ndjson", "no-transform", 'export const dynamic = "force-dynamic"']) expect(route, needle).toContain(needle);
  expect(route.indexOf("getPanelState("), "owner check first").toBeGreaterThanOrEqual(0);
  expect(route.indexOf("getPanelState(")).toBeLessThan(route.indexOf("request.json("));
  for (const banned of ["GET", "PUT", "PATCH", "DELETE", "maxDuration", "preferredRegion", "fetch(", "console."]) {
    expect(route, banned).not.toContain(banned);
  }

  expect(gitGrep(["-il", "anthropic", "--", "src"]).trim().split("\n")).toEqual(["src/lib/server/answer.ts"]);
  expect(gitGrep(["-n", "maxDuration", "--", "src"]).trim()).toBe("");
  const cap = gitGrep(["-n", "ASK_TURN_CAP = ", "--", "src"]).trim().split("\n");
  expect(cap).toHaveLength(1);
  expect(cap[0].startsWith("src/lib/admin/ask.ts:")).toBe(true);
  expect(cap[0].endsWith("= 10;")).toBe(true);

  const before = JSON.parse(execFileSync("git", ["show", "3c8b8c7:package.json"], { cwd: process.cwd(), encoding: "utf8" })) as Record<string, unknown>;
  const now = JSON.parse(readSource("package.json")) as Record<string, unknown>;
  expect(now.dependencies).toEqual({
    ...(before.dependencies as Record<string, string>),
    "@dnd-kit/core": "^6.3.1",
    "@dnd-kit/sortable": "^10.0.0",
    "@dnd-kit/utilities": "^3.2.2",
    recharts: "3.11.3",
    "web-push": "4.0.0",
  });
  expect(now.devDependencies).toEqual(before.devDependencies);
});

// ---------------------------------------------------------------------------------------------------------------
// The chat screen (Step 2)
// ---------------------------------------------------------------------------------------------------------------

const PANEL = "/bright-warm-greenhouse/";
const NOT_COVERED_TEXT = "Your notes do not cover this question.";
const UNAVAILABLE_TEXT = "Answers are not available right now. Your notes are saved.";
const UNFINISHED_TEXT = "The answer could not be finished. Your notes are saved.";
const WAITING_TEXT = "Looking through your notes…";

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const questionBox = (page: Page): Locator => askScreen(page).getByRole("textbox", { name: "Your question", exact: true });
const askButton = (page: Page): Locator => button(askScreen(page), "Ask");
const newChatButton = (page: Page): Locator => button(askScreen(page), "New chat");
const chatList = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Chat", exact: true });
const chatItems = (page: Page): Locator => chatList(page).locator(":scope > li");
const newestItem = (page: Page): Locator => chatItems(page).last();
const answerRegion = (scope: Locator): Locator => scope.getByRole("region", { name: "Answer", exact: true });
const writingRegion = (page: Page): Locator => askScreen(page).getByRole("region", { name: "Reply being written", exact: true });
const sourcesListIn = (scope: Locator): Locator => scope.getByRole("list", { name: "Sources", exact: true });
const sourcesHeadingIn = (scope: Locator): Locator => scope.getByRole("heading", { name: "Sources", exact: true });
const screenAlert = (page: Page): Locator => askScreen(page).getByRole("alert");
const usageFigure = (page: Page, text: string): Locator =>
  page.getByRole("region", { name: "Usage", exact: true }).getByText(text, { exact: true });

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

/** Types a question, clicks Ask and waits until the chat holds `count` items and no answer is being written. */
async function askAndWait(page: Page, question: string, count: number): Promise<void> {
  await questionBox(page).fill(question);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(count, { timeout: 15_000 });
  await expect(writingRegion(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText(WAITING_TEXT, { exact: true })).toHaveCount(0, { timeout: 15_000 });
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

const fontSizeOf = async (locator: Locator): Promise<number> =>
  locator.first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

/** Records the body of every request the page sends to the ask route. */
function recordAsks(page: Page): () => (string | null)[] {
  const seen: (string | null)[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === ASK_API) seen.push(request.postData());
  });
  return () => seen;
}

const lastOf = <T>(items: T[]): T => {
  expect(items.length, "at least one line").toBeGreaterThan(0);
  return items[items.length - 1];
};

test("E2E-09: a follow-up is answered below the first answer, both with their sources, and the earlier turn reaches the answer service", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await questionBox(page).fill(QE);
  await askButton(page).click();
  await expect(button(sourcesListIn(newestItem(page)), "Entropy basics")).toBeVisible({ timeout: 15_000 });
  await questionBox(page).fill(QF);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(2, { timeout: 15_000 });
  await expect(sourcesListIn(newestItem(page))).toBeVisible({ timeout: 15_000 });

  await expect(chatItems(page)).toHaveCount(2);
  const first = chatItems(page).nth(0);
  const second = chatItems(page).nth(1);
  await expect(first).toContainText(QE);
  await expect(first).toContainText(BUILT_E);
  await expect(button(sourcesListIn(first), "Entropy basics")).toBeVisible();
  await expect(second).toContainText(QF);
  await expect(second).toContainText(BUILT_E);
  await expect(button(sourcesListIn(second), "Entropy basics")).toBeVisible();
  const order = await chatList(page).evaluate((list) => {
    const items = Array.from(list.querySelectorAll(":scope > li"));
    return items.map((item) => (item.textContent ?? "").includes("Explain the second point more simply"));
  });
  expect(order).toEqual([false, true]);
  await expect(questionBox(page)).toHaveValue("");
  await expect(usageFigure(page, "Questions today (UTC): 2")).toBeVisible({ timeout: 10_000 });

  const newest = lastOf(answerLines()).body;
  expect(newest.stream).toBe(true);
  expect(newest.messages).toEqual([
    { role: "user", content: QE },
    { role: "assistant", content: BUILT_E },
    { role: "user", content: "Question: " + QF + "\n\nNotes:\n\n" + NOTES_E },
  ]);
  await context.close();
});

test("E2E-10: the answer is typed out piece by piece in a busy region, and the sources appear only at the end", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  const FULL = "Entropy measures spread and always rises over time.";
  mark(ANSWER_DIR, "reply-text", FULL);
  mark(ANSWER_DIR, "chunk-ms", "250");
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await questionBox(page).fill(QE);
  await askButton(page).click();

  type Sample = { done: boolean; writing: string | null; busy: string | null; sourcesList: boolean; sourcesHeading: boolean };
  const samples: Sample[] = [];
  const deadline = Date.now() + 20_000;
  for (;;) {
    const sample = await page.evaluate((): Sample => {
      const screen = document.querySelector('section[aria-label="Ask your notes"]');
      const chat = screen?.querySelector('[aria-label="Chat"]') ?? null;
      const items = chat ? Array.from(chat.querySelectorAll(":scope > li")) : [];
      const newest = items.length > 0 ? items[items.length - 1] : null;
      const writing = screen?.querySelector('[role="region"][aria-label="Reply being written"]') ?? null;
      const done = chat?.querySelector('[role="region"][aria-label="Answer"]') != null;
      const headings = newest ? Array.from(newest.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')) : [];
      return {
        done,
        writing: writing ? (writing.textContent ?? "") : null,
        busy: writing ? writing.getAttribute("aria-busy") : null,
        sourcesList: newest ? newest.querySelector('[aria-label="Sources"]') != null : false,
        sourcesHeading: headings.some((heading) => (heading.textContent ?? "").trim() === "Sources"),
      };
    });
    if (sample.done) break;
    samples.push(sample);
    expect(Date.now(), "the answer finished in time").toBeLessThan(deadline);
    await page.waitForTimeout(100);
  }

  const texts = samples.map((sample) => sample.writing).filter((text): text is string => text !== null && text.trim() !== "");
  // The reply region stays up until the end of the reply arrives, so a sample can catch the whole answer just
  // before it is replaced; it may only be the last text seen. The typing-out is shown by the shorter ones.
  const partial = texts.filter((text) => text.length < FULL.length);
  expect(new Set(partial).size, "at least two distinct partial texts were seen while writing").toBeGreaterThanOrEqual(2);
  for (const text of texts) expect(FULL.startsWith(text), `"${text}" is a prefix of the answer`).toBe(true);
  const whole = texts.findIndex((text) => text.length >= FULL.length);
  if (whole >= 0) expect(texts.slice(whole).every((text) => text === FULL), "once the whole answer is shown nothing else follows").toBe(true);
  for (let i = 1; i < texts.length; i++) expect(texts[i].length).toBeGreaterThanOrEqual(texts[i - 1].length);
  for (const sample of samples.filter((entry) => entry.writing !== null)) {
    expect(sample.busy).toBe("true");
    expect(sample.sourcesList).toBe(false);
    expect(sample.sourcesHeading).toBe(false);
  }

  await expect(answerRegion(chatList(page))).toContainText(FULL);
  await expect(button(sourcesListIn(newestItem(page)), "Entropy basics")).toBeVisible({ timeout: 10_000 });
  await expect(writingRegion(page)).toHaveCount(0);
  await context.close();
});

test("E2E-11: New chat empties the chat without sending anything, keeps the typed text and the picked course, and the next question starts alone", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  await seedNote(request, NT);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);

  await askAndWait(page, QE, 1);
  await askAndWait(page, QF, 2);
  await questionBox(page).fill("Unsent words");
  forget();
  const before = asks().length;
  await newChatButton(page).click();

  await expect(chatList(page)).toHaveCount(0);
  await expect(askScreen(page)).not.toContainText(QE);
  await expect(askScreen(page)).not.toContainText(BUILT_E);
  await expect(questionBox(page)).toHaveValue("Unsent words");
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  expect(asks().length, "no request reached the ask route on New chat").toBe(before);

  await questionBox(page).fill(QF);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(chatItems(page).nth(0)).toContainText(QF);
  await expect(chatItems(page).nth(0).getByText(NOT_COVERED_TEXT, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(askScreen(page).getByRole("list", { name: "Sources", exact: true })).toHaveCount(0);
  const searches = embedLines();
  expect(searches).toHaveLength(1);
  expect(searches[0].input).toEqual([PREFIXED(QF)]);
  expect(answerLines()).toEqual([]);

  await pickCourses(askScreen(page), "Physics 101");
  await newChatButton(page).click();
  await expect(courseTrigger(askScreen(page))).toHaveAccessibleName("Courses: Courses (1)");
  expect(await pickedNames(askScreen(page))).toEqual(["Physics 101"]);
  await context.close();
});

test("E2E-12: a reply cut off while it is written leaves the earlier chat, shows the unfinished alert and keeps the question", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await askAndWait(page, QE, 1);

  mark(ANSWER_DIR, "reply-text", "One two three four five six");
  mark(ANSWER_DIR, "chunk-ms", "700");
  mark(ANSWER_DIR, "cut-after", "2");
  await questionBox(page).fill(QF);
  await askButton(page).click();
  await expect(writingRegion(page)).toContainText("One t", { timeout: 15_000 });
  await expect(screenAlert(page)).toBeVisible({ timeout: 15_000 });

  await expect(screenAlert(page)).toHaveText(UNFINISHED_TEXT);
  await expect(writingRegion(page)).toHaveCount(0);
  await expect(askScreen(page)).not.toContainText("One t");
  await expect(chatItems(page)).toHaveCount(1);
  await expect(chatItems(page).nth(0)).toContainText(QE);
  await expect(chatItems(page).nth(0)).toContainText(BUILT_E);
  await expect(button(sourcesListIn(chatItems(page).nth(0)), "Entropy basics")).toBeVisible();
  await expect(questionBox(page)).toHaveValue(QF);
  await expect(usageFigure(page, "Questions today (UTC): 1")).toBeVisible({ timeout: 10_000 });

  for (const name of ["reply-text", "chunk-ms", "cut-after"]) unmark(ANSWER_DIR, name);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(2, { timeout: 15_000 });
  await expect(sourcesListIn(chatItems(page).nth(1))).toBeVisible({ timeout: 15_000 });
  await expect(chatItems(page).nth(1)).toContainText(QF);
  await expect(chatItems(page).nth(1)).toContainText(BUILT_E);
  await expect(screenAlert(page)).toHaveCount(0);
  await expect(usageFigure(page, "Questions today (UTC): 2")).toBeVisible({ timeout: 10_000 });
  await context.close();
});

test("E2E-13: only the newest ten saved turns of the chat are sent, so the oldest falls out of the answer service's messages", async ({ browser, request }) => {
  test.setTimeout(120_000);
  freshState();
  await seedNote(request, NE);
  await seedNote(request, NT);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);

  await askAndWait(page, QT, 1);
  await expect(chatItems(page).nth(0)).toContainText(BUILT_T);
  mark(ANSWER_DIR, "reply-text", "Entropy answer.");
  for (let n = 1; n <= 10; n++) await askAndWait(page, "What is entropy, part " + n + "?", n + 1);
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  await askAndWait(page, QLAST, 12);

  await expect(chatItems(page)).toHaveCount(12);
  const lines = answerLines();
  const part10 = lines.filter((line) => lastOf(line.body.messages).content.startsWith("Question: What is entropy, part 10?"));
  expect(part10).toHaveLength(1);
  expect(part10[0].body.messages).toHaveLength(21);
  expect(part10[0].body.messages[0]).toEqual({ role: "user", content: "What is a titration?" });

  const last = lastOf(lines).body.messages;
  expect(last).toHaveLength(21);
  expect(last[0]).toEqual({ role: "user", content: "What is entropy, part 1?" });
  expect(JSON.stringify(last).toLowerCase()).not.toContain("titration");
  expect(lastOf(last).content.startsWith("Question: Tell me more about that first topic\n\nNotes:\n\n")).toBe(true);

  expect(lastOf(embedLines()).input).toEqual([
    PREFIXED("What is entropy, part 8?\nWhat is entropy, part 9?\nWhat is entropy, part 10?\nTell me more about that first topic"),
  ]);
  const lastBody = JSON.parse(lastOf(asks()) ?? "{}") as { chatId: string };
  expect(Object.keys(lastBody)).toEqual(["question", "chatId", "stream"]);
  const listed = await ownerSend(request, "GET", "/api/admin/study-notes/chats/");
  const titration = (listed.json as { chats: { id: string; title: string }[] }).chats.find((chat) => chat.title === QT);
  expect(titration, "the chat titled What is a titration?").toBeDefined();
  expect(lastBody.chatId).toBe((titration as { id: string }).id);

  await expect(newestItem(page).getByText(NOT_COVERED_TEXT, { exact: true })).toBeVisible();
  await expect(sourcesListIn(newestItem(page))).toHaveCount(0);
  await context.close();
});
type AskTurnShape = { question: string; answer: string };

test("E2E-14: each turn keeps its own course line and sources while the course choice changes between turns", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  await seedNote(request, NR);
  await seedPost(request);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);

  await pickCourses(askScreen(page), "Physics 101");
  await askAndWait(page, QE, 1);
  await askAndWait(page, QX, 2);
  const item1 = chatItems(page).nth(0);
  const item2 = chatItems(page).nth(1);
  await expect(item1).toContainText("Asked about: Physics 101");
  await expect(sourcesListIn(item1).getByRole("button")).toHaveText(["Entropy basics"]);
  await expect(item2).toContainText("Asked about: Physics 101");
  await expect(sourcesListIn(item2).getByRole("listitem")).toHaveCount(1);
  await expect(button(sourcesListIn(item2), "Entropy basics")).toBeVisible();
  await expect(sourcesListIn(item2).getByRole("listitem").nth(0)).toContainText("Physics 101");
  await expect(item2).not.toContainText("Entropy in reactions");
  await expect(item2).not.toContainText("Entropy for beginners");
  await expect.poll(() => asks().length).toBe(2);
  expect(asks()[1]).toBe(
    JSON.stringify({ question: QX, courses: ["Physics 101"], chatId: ((await ownerSend(request, "GET", "/api/admin/study-notes/chats/")).json as { chats: { id: string }[] }).chats[0].id, stream: true }),
  );

  await openCourses(askScreen(page));
  await button(askScreen(page), "Clear").click();
  await closeCourses(askScreen(page));
  await askAndWait(page, QX, 3);
  const item3 = chatItems(page).nth(2);
  await expect(item3).toContainText("Asked about: All courses");
  await expect(button(sourcesListIn(item3), "Entropy in reactions")).toBeVisible();
  await expect(button(sourcesListIn(item3), "Entropy for beginners")).toBeVisible();
  await expect(sourcesListIn(item2).getByRole("listitem")).toHaveCount(1);
  await expect(item2).toContainText("Asked about: Physics 101");
  await context.close();
});

test("E2E-15: a follow-up sends only its own chat's turns and note text, nothing of another tab's chat or the site's other content", async ({ browser, request }) => {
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
  expect(profile.status, "profile save").toBe(200);
  for (const [url, content] of [
    ["/api/admin/experience/", { year: "2022", title: "MARK-exp", company: "MARK-expco", duration: "2 years", description: "MARK-expdesc", details: [] }],
    ["/api/admin/projects/", { title: "MARK-proj", shortDesc: "MARK-short", description: [], tech: [], github: "", demo: "" }],
    ["/api/admin/certifications/", { name: "MARK-cert", icon: "/badges/a.png", url: "https://example.com/MARK-cert" }],
    ["/api/admin/tech-stack/", { category: "MARK-stack", tools: [{ name: "MARK-tool", icon: "/icons/t.svg" }] }],
  ] as [string, unknown][]) {
    const saved = await ownerSend(request, "POST", url, { position: 0, content });
    expect(saved.status, url).toBe(200);
  }
  seedImages([{ id: "12121212-1212-4121-8121-121212121212.png", name: "MARK-image.png", contentType: "image/png", size: 2048 }]);
  await seedNote(request, NE);
  await seedNote(request, NT);

  const context = await ownerContext(browser);
  const pageA = await openPage(context);
  const pageB = await openPage(context);
  await openAsk(pageA);
  await openAsk(pageB);
  await askAndWait(pageB, QT, 1);
  await askAndWait(pageA, QE, 1);
  const logsBefore = readLogs();
  forget();
  await askAndWait(pageA, QF, 2);

  const searches = embedLines();
  expect(searches).toHaveLength(1);
  expect(searches[0].input).toEqual([PREFIXED("What is entropy?\nExplain the second point more simply")]);
  const answers = answerLines();
  expect(answers).toHaveLength(1);
  expect(answers[0].body.messages).toEqual([
    { role: "user", content: QE },
    { role: "assistant", content: BUILT_E },
    { role: "user", content: "Question: " + QF + "\n\nNotes:\n\n" + NOTES_E },
  ]);
  const logsAfter = readLogs();
  for (const forbidden of ["MARK-", "mark@example.com", adminEmail, "@"]) {
    expect(logsBefore + logsAfter, `no stand-in log holds ${forbidden}`).not.toContain(forbidden);
  }
  expect(logsAfter).not.toContain("titration");
  expect(logsAfter).not.toContain("Titration");
  await context.close();
});

function readLogs(): string {
  return [EMBED_DIR, ANSWER_DIR]
    .map((dir) => path.join(dir, "received.jsonl"))
    .map((file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""))
    .join("\n");
}

const STORE_DIR = afterPrefix(process.env.SUPABASE_URL ?? "");
type StoredImageFixture = { id: string; name: string; contentType: string; size: number };
function seedImages(records: StoredImageFixture[]): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(STORE_DIR, "the test run sets SUPABASE_URL to a stand-in").not.toBe("");
  const base = fs.existsSync(DB_FILE) ? (JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>) : {};
  const temp = DB_FILE + "." + process.pid + ".images.tmp";
  fs.writeFileSync(temp, JSON.stringify({ ...base, images: records }));
  fs.renameSync(temp, DB_FILE);
  fs.mkdirSync(STORE_DIR, { recursive: true });
  for (const record of records) {
    fs.writeFileSync(path.join(STORE_DIR, record.id), Buffer.alloc(record.size));
    fs.writeFileSync(path.join(STORE_DIR, record.id + ".type"), record.contentType);
  }
}

test("E2E-16: while an answer is on its way the controls are locked and a double click asks once", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  mark(ANSWER_DIR, "delay-ms", "1500");
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);

  await questionBox(page).fill(QE);
  await askButton(page).dblclick();
  await expect(askScreen(page).getByText(WAITING_TEXT, { exact: true })).toBeVisible();
  await expect(questionBox(page)).toBeDisabled();
  await expect(askButton(page)).toBeDisabled();
  await expect(newChatButton(page)).toBeDisabled();
  await expect(courseTrigger(askScreen(page))).toBeDisabled();

  await expect(answerRegion(chatList(page))).toBeVisible({ timeout: 15_000 });
  await expect(writingRegion(page)).toHaveCount(0);
  expect(asks()).toHaveLength(1);
  expect(answerLines()).toHaveLength(1);
  await expect(chatItems(page)).toHaveCount(1);
  await expect(newChatButton(page)).toBeEnabled();
  await context.close();
});

test("E2E-17: a reply that fails before any text leaves the chat as it was and shows the plain alert", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await askAndWait(page, QE, 1);

  const causes: [string, () => Promise<void>, () => Promise<void>][] = [
    ["down", async () => mark(ANSWER_DIR, "down"), async () => unmark(ANSWER_DIR, "down")],
    ["unset", async () => mark(ANSWER_DIR, "unset"), async () => unmark(ANSWER_DIR, "unset")],
    ["offline", () => context.setOffline(true), () => context.setOffline(false)],
  ];
  for (const [name, start, undo] of causes) {
    await start();
    try {
      await questionBox(page).fill(QF);
      await askButton(page).click();
      await expect(screenAlert(page), name).toHaveText(UNAVAILABLE_TEXT, { timeout: 15_000 });
      await expect(chatItems(page), name).toHaveCount(1);
      await expect(chatItems(page).nth(0), name).toContainText(QE);
      await expect(chatItems(page).nth(0), name).toContainText(BUILT_E);
      await expect(writingRegion(page), name).toHaveCount(0);
      await expect(questionBox(page), name).toHaveValue(QF);
      await expect(usageFigure(page, "Questions today (UTC): 1"), name).toBeVisible();
    } finally {
      await undo();
    }
  }
  await context.close();
});

test("E2E-18: the chat is kept only as its saved chat: not in the browser, nowhere else in the database files, and the Ask area opens empty after leaving it or reloading", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await askAndWait(page, QE, 1);
  await askAndWait(page, QF, 2);
  await expect(questionBox(page)).toBeEnabled();

  const stored = await page.evaluate(async () => {
    const dump = (s: Storage): string => {
      const out: string[] = [];
      for (let i = 0; i < s.length; i++) {
        const key = s.key(i) ?? "";
        out.push(key + "=" + (s.getItem(key) ?? ""));
      }
      return out.join("\n");
    };
    const databases = typeof indexedDB.databases === "function" ? await indexedDB.databases() : [];
    return { text: dump(localStorage) + "\n" + dump(sessionStorage), databases: databases.length };
  });
  expect(stored.text.toLowerCase()).not.toContain("entropy");
  expect(stored.text.toLowerCase()).not.toContain("explain the second point");
  expect(stored.databases).toBe(0);

  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  const folder = path.dirname(DB_FILE);
  const base = path.basename(DB_FILE);
  const files = fs.readdirSync(folder).filter((name) => name.startsWith(base)).map((name) => path.join(folder, name));
  expect(files).toContain(DB_FILE);
  expect(files).toContain(DB_FILE + ".usage.json");
  for (const file of files) {
    if (!fs.statSync(file).isFile()) continue;
    let text = fs.readFileSync(file, "utf8");
    if (file === DB_FILE) {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      delete parsed.ask_chats;
      text = JSON.stringify(parsed);
    }
    for (const needle of ["Explain the second point", "What is entropy?", "From your notes"]) {
      expect(text, `${file} holds no ${needle}`).not.toContain(needle);
    }
  }

  await button(areasGroup(page), "Notes").click();
  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
  await expect(chatList(page)).toHaveCount(0);
  await expect(askScreen(page)).not.toContainText(QF);

  await page.reload();
  await openAsk(page);
  await expect(chatList(page)).toHaveCount(0);
  await expect(askScreen(page)).not.toContainText(QF);
  await context.close();
});

test("E2E-19: a blank or too-long follow-up is refused on the screen with nothing sent and the chat unchanged", async ({ browser, request }) => {
  freshState();
  await seedNote(request, NE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);
  await askAndWait(page, QE, 1);
  expect(asks()).toHaveLength(1);

  await questionBox(page).fill("   ");
  await expect(askButton(page)).toBeDisabled();
  await questionBox(page).fill("a".repeat(1001));
  await askButton(page).click();
  await expect(askScreen(page).getByText("Enter a question of 1000 characters or fewer", { exact: true })).toBeVisible();
  expect(asks(), "the ask route got one POST in all").toHaveLength(1);
  await expect(chatItems(page)).toHaveCount(1);
  await expect(chatItems(page).nth(0)).toContainText(QE);
  await expect(chatItems(page).nth(0)).toContainText(BUILT_E);
  await expect(button(sourcesListIn(chatItems(page).nth(0)), "Entropy basics")).toBeVisible();
  await context.close();
});

test("E2E-20: a follow-up limited to a course that lost its notes shows the course-empty status and leaves the chat as it was", async ({ browser, request }) => {
  freshState();
  const id = await seedNote(request, NE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await askAndWait(page, QE, 1);
  await pickCourses(askScreen(page), "Physics 101");
  const deleted = await ownerSend(request, "DELETE", API + "?id=" + id);
  expect(deleted.status, "note delete").toBe(200);
  forget();

  await questionBox(page).fill(QF);
  await askButton(page).click();
  await expect(askScreen(page).getByText("Physics 101 has no notes now. Choose another course.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(chatItems(page)).toHaveCount(1);
  await expect(chatItems(page).nth(0)).toContainText(QE);
  await expect(chatItems(page).nth(0)).toContainText(BUILT_E);
  await expect(questionBox(page)).toHaveValue(QF);
  await expect(usageFigure(page, "Questions today (UTC): 1")).toBeVisible();
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  await context.close();
});

test("E2E-21: a long chat fits a 375 px screen and its text stays readable in both themes", async ({ browser, request }) => {
  test.setTimeout(120_000);
  freshState();
  const LONG_TITLE = "Entropy " + "Supercalifragilisticexpialidocious".repeat(3) + " notes";
  await seedNote(request, { title: LONG_TITLE, course: "Physics 101", text: NE.text });
  const REPLY = "Entropy rises. ".repeat(40).trim();
  mark(ANSWER_DIR, "reply-text", REPLY);

  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await ownerPage(browser, 375, true);
    await openAsk(page);
    await setTheme(page, theme);
    const questions = [QE, QF, QX];
    for (let i = 0; i < questions.length; i++) await askAndWait(page, questions[i], i + 1);

    expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width (${theme})`).toBeLessThanOrEqual(375);
    for (let i = 0; i < questions.length; i++) {
      const item = chatItems(page).nth(i);
      const region = answerRegion(item);
      for (const [name, locator] of [
        ["question", item.getByText(questions[i], { exact: true })],
        ["answer region", region],
        ["source button", button(sourcesListIn(item), LONG_TITLE)],
      ] as [string, Locator][]) {
        await locator.first().scrollIntoViewIfNeeded();
        const box = await locator.first().boundingBox();
        expect(box, `${name} ${i + 1} has a box (${theme})`).not.toBeNull();
        const b = box as { x: number; width: number };
        expect(b.x, `${name} ${i + 1} left edge (${theme})`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, `${name} ${i + 1} right edge (${theme})`).toBeLessThanOrEqual(375);
      }
    }
    await newChatButton(page).scrollIntoViewIfNeeded();
    await expect(newChatButton(page)).toBeInViewport();

    const newest = newestItem(page);
    const readable: [string, Locator][] = [
      ["question text", newest.getByText(QX, { exact: true })],
      ["answer text", answerRegion(newest).getByText(REPLY, { exact: true })],
      ["source button", button(sourcesListIn(newest), LONG_TITLE)],
      ["New chat", newChatButton(page)],
    ];
    for (const [name, locator] of readable) {
      expect(await fontSizeOf(locator), `${name} font size (${theme})`).toBeGreaterThanOrEqual(14);
      expect(await contrastOf(locator), `${name} contrast (${theme})`).toBeGreaterThanOrEqual(4.5);
    }
    expect((await page.locator("html").getAttribute("data-theme")) ?? "light").toBe(theme);
    await context.close();
  }
});

test("E2E-22: the browser store and the chat screen keep their boundaries (stream reading, turn cap, no storage, no raw colour)", () => {
  const client = readSource("src/lib/admin/askClient.ts");
  for (const needle of ["application/x-ndjson", "getReader(", "TextDecoder", "ASK_TURN_CAP", "stream: true"]) {
    expect(client, needle).toContain(needle);
  }
  for (const banned of ["localStorage", "sessionStorage", "indexedDB", "document.cookie", "console.", "lib/server", "server-only", "https://"]) {
    expect(client, banned).not.toContain(banned);
  }
  expect(client.toLowerCase(), "anthropic").not.toContain("anthropic");
  expect(client.toLowerCase(), "deepinfra").not.toContain("deepinfra");

  const panel = askPanelSource();
  for (const needle of [
    "New chat",
    'aria-label="Chat"',
    "Reply being written",
    "aria-busy",
    "scrollIntoView",
    "ASK_MESSAGES.unfinished",
    'role="listbox"',
    'role="option"',
    "aria-multiselectable",
    "Filter courses",
    "Picked courses",
    "Clear",
    "createHttpNotesStore",
    "groupNotes",
    "askedAboutLine",
    "courseEmptyMessage",
    "onOpenPost",
    "onAnswered",
    "Post: ",
  ]) {
    expect(panel, needle).toContain(needle);
  }
  for (const banned of [
    "fetch(",
    "<fieldset",
    "<legend",
    'type="checkbox"',
    "<select",
    "maxLength",
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "document.cookie",
    "console.",
    "dangerouslySetInnerHTML",
    "rgb(",
    "hsl(",
    "dark:",
  ]) {
    for (const part of askPanelFiles()) expect(part.text, `${part.file}: ${banned}`).not.toContain(banned);
  }
  for (const part of askPanelFiles()) expect(part.text, part.file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
});

test("E2E-24: the standing docs say what a follow-up sends", () => {
  const PHRASE = "the 10 most recent earlier turns of the same chat";
  const claude = readSource("CLAUDE.md").split("\n");
  const askRow = claude.find((line) => line.includes("/api/admin/study-notes/ask/") && line.includes("src/app/api/admin/study-notes/ask/route.ts")) ?? "";
  for (const needle of [PHRASE, "word by word", "optional courses", "never stored", "no blog post"]) {
    expect(askRow, needle).toContain(needle);
  }
  const storage = claude.find((line) => line.startsWith("**Content storage.**")) ?? "";
  expect(storage, PHRASE).toContain(PHRASE);

  const reference = readSource("Reference.md");
  for (const needle of ["New chat", PHRASE, "application/x-ndjson", "ASK_TURN_CAP"]) {
    expect(reference, needle).toContain(needle);
  }

  const overview = readSource("docs/features/OVERVIEW.md").split("\n");
  const item14 = overview.find((line) => line.startsWith("14.")) ?? "";
  for (const needle of ["ANTHROPIC_API_KEY", "Haiku", "[human: intent §4]", PHRASE]) {
    expect(item14, needle).toContain(needle);
  }
  const item12 = overview.find((line) => line.startsWith("12.")) ?? "";
  for (const needle of ["never from the earlier turns", "never stored"]) {
    expect(item12, needle).toContain(needle);
  }
});
