import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext } from "@playwright/test";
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

type NoteContent = { title: string; course: string; text: string };
const NE: NoteContent = {
  title: "Entropy basics",
  course: "Physics 101",
  text: "Entropy measures how spread out energy is. Entropy always rises in an isolated system. Entropy is measured in joules per kelvin.",
};
const NR: NoteContent = { title: "Entropy in reactions", course: "Chemistry 201", text: "Entropy changes when a reaction releases heat." };
const POST_SLUG = "entropy-for-beginners";
const POST_TITLE = "Entropy for beginners";
const POST_BODY = "Entropy is a measure of disorder for beginners.";
const BUILT_E = "From your notes: " + NE.text;
const QE = "What is entropy?";
const QF = "Explain the second point more simply";
const QX = "Give me a second example";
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
  expect(now.dependencies).toEqual(before.dependencies);
  expect(now.devDependencies).toEqual(before.devDependencies);
});
