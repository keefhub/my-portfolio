import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { askPanelFiles, askPanelSource } from "./support/askPanelSource";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { courseGroup, courseOption, courseOptions, courseTrigger, openCourses, pickCourses, pickedList, pickedNames, unpickCourse } from "./support/coursePicker";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file, one stand-in search directory and one
// stand-in answer directory, so every test that uses them starts with freshState(). Never run this file in the same
// command as e2e/ask-notes-with-sources.spec.ts, which shares the same stand-in state.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const ASK_API = "/api/admin/study-notes/ask/";

type NoteContent = { title: string; course: string; text: string };
const Q_ENT = "What is entropy?";
const N_PHY: NoteContent = { title: "Entropy basics", course: "Physics 101", text: "Entropy measures how spread out energy is" };
const N_CHE: NoteContent = { title: "Entropy in reactions", course: "Chemistry 201", text: "Entropy changes when a reaction releases heat" };
const N_KIN: NoteContent = { title: "Kinematics", course: "Physics 101", text: "Velocity is displacement divided by time" };
const N_TIT: NoteContent = { title: "Titration", course: "Chemistry 201", text: "A titration finds the concentration of an acid" };
const BUILT_PHY = "From your notes: Entropy measures how spread out energy is";
const BUILT_CHE = "From your notes: Entropy changes when a reaction releases heat";
const INSTRUCTION = "Given a question about the owner's study notes, retrieve the note passages that answer it";
const PREFIXED = (q: string): string => "Instruct: " + INSTRUCTION + "\nQuery:" + q;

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

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
  if (DB_FILE !== "") fs.rmSync(DB_FILE + ".usage.json", { force: true });
}

// Empties and recreates the search and answer stand-in directories.
function resetDirs(): void {
  expect(EMBED_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}

function freshState(): void {
  dbReset();
  resetDirs();
}

function mark(dir: string, name: string, content = ""): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
}

function unmark(dir: string, name: string): void {
  fs.rmSync(path.join(dir, name), { force: true });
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

function forget(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) fs.rmSync(path.join(dir, "received.jsonl"), { force: true });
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

function searchDown(): void {
  writeDbFile({ ...readDbFile(), searchUnreachable: true });
}

function searchUp(): void {
  const { searchUnreachable: _searchUnreachable, ...rest } = readDbFile();
  void _searchUnreachable;
  writeDbFile(rest);
}

// Leave no switch behind: the markers of both stand-in directories and the two flags of the stand-in database.
test.afterEach(() => {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    if (dir === "") continue;
    for (const name of ["unset", "down", "delay-ms", "reply-text", "stop-reason"]) unmark(dir, name);
  }
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbFix();
    searchUp();
  }
});

type Reply = { status: number; text: string; json: unknown };

async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
  const res = await request.fetch(url, {
    method,
    headers: { cookie: await ownerCookie(), ...(data === undefined ? {} : { "content-type": "application/json" }) },
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  return { status: res.status(), json: await res.json().catch(() => null) };
}

/** Owner `POST` of one note with no set-up; returns its id. */
async function saveOnly(request: APIRequestContext, note: NoteContent): Promise<string> {
  const saved = await ownerSend(request, "POST", API, { note });
  expect(saved.status, "save status").toBe(200);
  const id = (saved.json as { id: string }).id;
  expect(id, "save id").toBeTruthy();
  return id;
}

/** The owner `POST` of one note, then its set-up for searching; returns the note id. */
async function seedNote(request: APIRequestContext, note: NoteContent): Promise<string> {
  const id = await saveOnly(request, note);
  const searching = await ownerSend(request, "POST", SEARCH_API + "?id=" + id);
  expect(searching.status, "set-up status").toBe(200);
  expect(searching.json).toEqual(expect.objectContaining({ searchable: true }));
  return id;
}

/** One request to the ask route with a raw body; `cookie` null sends none. */
async function rawAsk(request: APIRequestContext, cookie: string | null, raw: string): Promise<Reply> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie !== null) headers.cookie = cookie;
  const res = await request.fetch(ASK_API, { method: "POST", headers, data: raw, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

/** One question with an optional course; the key `course` is left out when `course` is undefined. */
async function askAbout(request: APIRequestContext, question: string, course: unknown, cookie?: string): Promise<Reply> {
  return rawAsk(request, cookie ?? (await ownerCookie()), JSON.stringify({ question, course }));
}

type AnsweredJson = { status: string; answer: string; sources: { id: string; title: string; course: string }[] };
const titlesOf = (json: unknown): string[] => (json as AnsweredJson).sources.map((source) => source.title).sort();

/** The user message content of the last request that reached the answer service. */
function lastContent(): string {
  const lines = answerLines();
  expect(lines.length, "the answer service got a request").toBeGreaterThan(0);
  const messages = lines[lines.length - 1].body.messages as { role: string; content: string }[];
  return messages[messages.length - 1].content;
}

test("E2E-01: a one-course question is answered from that course's notes alone, and nothing else reaches either service", async ({ request }) => {
  freshState();
  const idPhy = await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  await seedNote(request, N_KIN);
  await seedNote(request, N_TIT);
  forget();

  const reply = await askAbout(request, Q_ENT, "Physics 101");
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({
    status: "answered",
    answer: BUILT_PHY,
    sources: [{ id: idPhy, title: "Entropy basics", course: "Physics 101" }],
  });

  const embeds = embedLines();
  expect(embeds).toHaveLength(1);
  expect(embeds[0].input).toEqual([PREFIXED(Q_ENT)]);

  const answers = answerLines();
  expect(answers).toHaveLength(1);
  expect(lastContent()).toBe("Question: What is entropy?\n\nNotes:\n\n[1] Entropy basics\nEntropy measures how spread out energy is");
  for (const wire of [JSON.stringify(answers[0].body), JSON.stringify(embeds[0].input)]) {
    for (const forbidden of ["Physics 101", "Chemistry 201", "Entropy changes when a reaction releases heat", "Titration"]) {
      expect(wire, `no outside request holds ${forbidden}`).not.toContain(forbidden);
    }
  }
});

test("E2E-02: a course whose notes do not cover the question is not-covered, with no note of another course used or named", async ({ request }) => {
  freshState();
  await seedNote(request, N_CHE);
  await seedNote(request, N_KIN);
  forget();
  // The picked course has a searchable note but no match: that course's notes alone go to the answer service, which says not covered.
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");

  const reply = await askAbout(request, Q_ENT, "Physics 101");
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ status: "not-covered" });
  expect(reply.json as object).not.toHaveProperty("sources");
  expect(embedLines()).toHaveLength(1);
  expect(answerLines()).toHaveLength(1);
  expect(lastContent()).toContain("Velocity is displacement divided by time");
  expect(lastContent()).not.toContain("Entropy changes when a reaction releases heat");
  expect(JSON.stringify(answerLines()[0].body)).not.toContain("Chemistry");
  expect(reply.text).not.toContain("Entropy in reactions");
  expect(reply.text).not.toContain("Chemistry");
});

test("E2E-03: a question with no course, or a null course, is answered from every note as before", async ({ request }) => {
  freshState();
  const idPhy = await seedNote(request, N_PHY);
  const idChe = await seedNote(request, N_CHE);
  forget();

  for (const course of [undefined, null]) {
    const reply = await askAbout(request, Q_ENT, course);
    expect(reply.status, `status (course ${String(course)})`).toBe(200);
    const json = reply.json as AnsweredJson;
    expect(Object.keys(json).sort()).toEqual(["answer", "sources", "status"]);
    expect(json.status).toBe("answered");
    expect(titlesOf(json)).toEqual(["Entropy basics", "Entropy in reactions"]);
    expect(json.sources.map((source) => source.id).sort()).toEqual([idPhy, idChe].sort());
    expect([BUILT_PHY, BUILT_CHE]).toContain(json.answer);
    const content = lastContent();
    expect(content).toContain("Entropy measures how spread out energy is");
    expect(content).toContain("Entropy changes when a reaction releases heat");
  }
  expect(embedLines()).toHaveLength(2);
});

test("E2E-04: a note moved to another course is read under its current course only", async ({ request }) => {
  freshState();
  const idEnt = await seedNote(request, { title: "Entropy basics", course: "Chemistry 201", text: "Entropy measures how spread out energy is" });
  await seedNote(request, N_TIT);
  forget();

  const a = await askAbout(request, Q_ENT, "Chemistry 201");
  expect(a.status).toBe(200);
  expect(a.json).toEqual({
    status: "answered",
    answer: BUILT_PHY,
    sources: [{ id: idEnt, title: "Entropy basics", course: "Chemistry 201" }],
  });

  const moved = await ownerSend(request, "PUT", API + "?id=" + idEnt, {
    note: { title: "Entropy basics", course: "Physics 101", text: "Entropy measures how spread out energy is" },
  });
  expect(moved.status).toBe(200);
  forget();

  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  const b = await askAbout(request, Q_ENT, "Chemistry 201");
  expect(b.status).toBe(200);
  expect(b.json).toEqual({ status: "not-covered" });
  expect(answerLines()).toHaveLength(1);
  expect(lastContent()).toContain("Titration");
  expect(lastContent()).not.toContain("Entropy measures how spread out energy is");
  unmark(ANSWER_DIR, "reply-text");

  const c = await askAbout(request, Q_ENT, "Physics 101");
  expect(c.status).toBe(200);
  expect(c.json).toEqual({
    status: "answered",
    answer: BUILT_PHY,
    sources: [{ id: idEnt, title: "Entropy basics", course: "Physics 101" }],
  });
});

test("E2E-05: a course with no notes now is course-empty before any outside call", async ({ request }) => {
  freshState();
  const idPhy = await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  const removed = await ownerSend(request, "DELETE", API + "?id=" + idPhy);
  expect(removed.status).toBe(200);
  forget();

  for (const course of ["Physics 101", "Biology 100"]) {
    const reply = await askAbout(request, Q_ENT, course);
    expect(reply.status, course).toBe(200);
    expect(reply.json, course).toEqual({ status: "course-empty" });
    expect(reply.text, course).not.toContain("Entropy");
    expect(reply.text, course).not.toContain("Chemistry");
  }
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);
});

test("E2E-06: only the signed-in owner may ask a course question, and the check runs before the body is read", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  forget();
  const before = fs.readFileSync(DB_FILE, "utf8");
  const body = '{"question":"What is entropy?","course":"Physics 101"}';

  const a = await rawAsk(request, null, body);
  expect(a.status).toBe(401);
  expect(a.json).toEqual({ error: "not-signed-in" });
  const b = await rawAsk(request, await otherCookie(), body);
  expect(b.status).toBe(403);
  expect(b.json).toEqual({ error: "not-allowed" });
  const c = await rawAsk(request, null, "not json{");
  expect(c.status).toBe(401);
  expect(c.json).toEqual({ error: "not-signed-in" });

  for (const reply of [a, b, c]) {
    expect(reply.text).not.toContain("Entropy");
    expect(reply.text).not.toContain("Physics");
  }
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  const get = await request.fetch(ASK_API, { method: "GET", headers: { cookie: await ownerCookie() }, maxRedirects: 0 });
  expect(get.status()).toBe(405);
});

test("E2E-07: the course is matched the way the notes list groups it, ignoring case and surrounding spaces and nothing else", async ({ request }) => {
  freshState();
  await seedNote(request, { title: "Entropy basics", course: "Physics 101", text: "Entropy measures how spread out energy is" });
  await seedNote(request, { title: "Entropy and the second law", course: "PHYSICS 101", text: "The second law says entropy never decreases" });
  await seedNote(request, { title: "Entropy of mixing", course: "Physics 102", text: "Entropy of mixing is positive" });
  await seedNote(request, { title: "Entropy of gases", course: "Physics", text: "Entropy of gases rises with volume" });
  forget();

  const spaced = await askAbout(request, Q_ENT, "  physics 101 ");
  expect(spaced.status).toBe(200);
  expect((spaced.json as AnsweredJson).status).toBe("answered");
  expect(titlesOf(spaced.json)).toEqual(["Entropy and the second law", "Entropy basics"]);

  const second = await askAbout(request, Q_ENT, "Physics 102");
  expect(second.status).toBe(200);
  expect((second.json as AnsweredJson).status).toBe("answered");
  expect(titlesOf(second.json)).toEqual(["Entropy of mixing"]);

  const bare = await askAbout(request, Q_ENT, "Physics");
  expect(bare.status).toBe(200);
  expect((bare.json as AnsweredJson).status).toBe("answered");
  expect(titlesOf(bare.json)).toEqual(["Entropy of gases"]);

  const partial = await askAbout(request, Q_ENT, "Physics 10");
  expect(partial.status).toBe(200);
  expect(partial.json).toEqual({ status: "course-empty" });
});

test("E2E-08: a course that is blank, not text, holds a null character or is over 100 characters is invalid and costs nothing", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  forget();

  const invalid: unknown[] = ["", "   ", 5, {}, ["Physics 101"], "a\u0000b", "x".repeat(101), "😀".repeat(101), true];
  for (const course of invalid) {
    const reply = await askAbout(request, Q_ENT, course);
    expect(reply.status, JSON.stringify(course)).toBe(400);
    expect(reply.json, JSON.stringify(course)).toEqual({ error: "invalid" });
  }
  expect(embedLines(), "no search request after the invalid asks").toHaveLength(0);
  expect(answerLines(), "no answer request after the invalid asks").toHaveLength(0);

  for (const course of ["x".repeat(100), "😀".repeat(100)]) {
    const reply = await askAbout(request, Q_ENT, course);
    expect(reply.status).toBe(200);
    expect(reply.json).toEqual({ status: "course-empty" });
  }

  const trimmed = await askAbout(request, Q_ENT, "  Physics 101  ");
  expect(trimmed.status).toBe(200);
  expect((trimmed.json as AnsweredJson).status).toBe("answered");
  expect((trimmed.json as AnsweredJson).sources).toHaveLength(1);
  expect((trimmed.json as AnsweredJson).sources[0].title).toBe("Entropy basics");

  await seedNote(request, { title: "Entropy long course", course: "c".repeat(100), text: "Entropy in a long course" });
  forget();
  const long = await askAbout(request, Q_ENT, "c".repeat(100));
  expect(long.status).toBe(200);
  expect((long.json as AnsweredJson).status).toBe("answered");
  expect((long.json as AnsweredJson).sources).toHaveLength(1);
  expect((long.json as AnsweredJson).sources[0].title).toBe("Entropy long course");
});

test("E2E-09: the course filter runs before the cap, so a small course is not crowded out by a large one", async ({ request }) => {
  test.setTimeout(90000);
  freshState();
  for (let i = 1; i <= 41; i++) {
    await seedNote(request, { title: "Crowd note " + i, course: "Crowd", text: "entropy heat energy work number " + i });
  }
  await seedNote(request, { title: "Quiet note", course: "Quiet", text: "Entropy is a measure of disorder" });
  forget();

  const all = await askAbout(request, "entropy heat energy work", undefined);
  expect(all.status).toBe(200);
  const allJson = all.json as AnsweredJson;
  expect(allJson.status).toBe("answered");
  expect(allJson.sources).toHaveLength(5);
  expect(allJson.sources.map((source) => source.title)).not.toContain("Quiet note");

  const quiet = await askAbout(request, "entropy heat energy work", "Quiet");
  expect(quiet.status).toBe(200);
  const quietJson = quiet.json as AnsweredJson;
  expect(quietJson.status).toBe("answered");
  expect(quietJson.answer).toBe("From your notes: Entropy is a measure of disorder");
  expect(quietJson.sources).toHaveLength(1);
  expect(quietJson.sources[0].title).toBe("Quiet note");
  expect(quietJson.sources[0].course).toBe("Quiet");
});

test("E2E-10: a course whose notes are not yet searchable is not-covered, and course-empty is never used for it", async ({ request }) => {
  freshState();
  const idPhy = await saveOnly(request, N_PHY);
  await seedNote(request, N_CHE);
  forget();

  const a = await askAbout(request, Q_ENT, "Physics 101");
  expect(a.status).toBe(200);
  expect(a.json).toEqual({ status: "not-covered" });
  expect(embedLines()).toHaveLength(1);
  expect(answerLines()).toHaveLength(0);

  const searching = await ownerSend(request, "POST", SEARCH_API + "?id=" + idPhy);
  expect(searching.status).toBe(200);
  expect(searching.json).toEqual(expect.objectContaining({ searchable: true }));
  forget();

  const b = await askAbout(request, Q_ENT, "Physics 101");
  expect(b.status).toBe(200);
  expect((b.json as AnsweredJson).status).toBe("answered");
  expect((b.json as AnsweredJson).sources).toHaveLength(1);
  expect((b.json as AnsweredJson).sources[0].title).toBe("Entropy basics");
});

test("E2E-11: a failure while asking about a course is unavailable, never course-empty, not-covered or an answer", async ({ request }) => {
  const cases: { name: string; apply: () => void; undo: () => void; answerCalls: number; noEmbed: boolean }[] = [
    { name: "database unreachable", apply: dbBreak, undo: dbFix, answerCalls: 0, noEmbed: true },
    { name: "search unreachable", apply: searchDown, undo: searchUp, answerCalls: 0, noEmbed: false },
    { name: "search service down", apply: () => mark(EMBED_DIR, "down", ""), undo: () => unmark(EMBED_DIR, "down"), answerCalls: 0, noEmbed: false },
    { name: "answer service down", apply: () => mark(ANSWER_DIR, "down", ""), undo: () => unmark(ANSWER_DIR, "down"), answerCalls: 1, noEmbed: false },
  ];
  for (const c of cases) {
    freshState();
    await seedNote(request, N_PHY);
    await seedNote(request, N_CHE);
    forget();
    c.apply();
    let reply: Reply;
    try {
      reply = await askAbout(request, Q_ENT, "Physics 101");
    } finally {
      c.undo();
    }
    expect(reply.status, c.name).toBe(503);
    expect(reply.json, c.name).toEqual({ error: "unavailable" });
    for (const word of ["course-empty", "not-covered", "answered", "From your notes"]) {
      expect(reply.text, `${c.name} must not say ${word}`).not.toContain(word);
    }
    expect(answerLines(), `${c.name}: answer requests`).toHaveLength(c.answerCalls);
    if (c.noEmbed) expect(embedLines(), `${c.name}: search requests`).toHaveLength(0);
  }
});

test("E2E-12: the source files hold the course rules, the route keeps its order, and the course stays inside the site", () => {
  const read = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const grepList = (args: string[]): string[] => {
    const result = spawnSync("git", ["grep", ...args], { encoding: "utf8" });
    return result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .sort();
  };

  const ask = read("src/lib/admin/ask.ts");
  for (const text of [
    "export function checkCourse",
    "export function courseEmptyMessage",
    "export function askedAboutLine",
    "course-empty",
    "All courses",
    "Asked about: ",
    " has no notes now. Choose another course.",
  ]) {
    expect(ask, `ask.ts contains ${text}`).toContain(text);
  }
  for (const text of ["fetch(", "console.", "process.env", "server-only"]) {
    expect(ask, `ask.ts does not contain ${text}`).not.toContain(text);
  }

  const store = read("src/lib/server/askStore.ts");
  expect(store.startsWith('import "server-only";'), "askStore.ts starts with the server-only import").toBe(true);
  for (const text of ["courseKey(", "checkCourse(", "noteIds", "course-empty"]) {
    expect(store, `askStore.ts contains ${text}`).toContain(text);
  }
  const summaries = store.indexOf("await readNoteSummaries(");
  const embedding = store.indexOf("await embedQuestion(");
  expect(summaries, "askStore.ts reads the notes list").toBeGreaterThanOrEqual(0);
  expect(embedding, "askStore.ts embeds the question").toBeGreaterThanOrEqual(0);
  expect(summaries, "the notes list is read before the question is embedded").toBeLessThan(embedding);
  for (const text of ["fetch(", "process.env", "console.", "writeFile", "appendFile", "Anthropic"]) {
    expect(store, `askStore.ts does not contain ${text}`).not.toContain(text);
  }

  const route = read("src/app/api/admin/study-notes/ask/route.ts");
  for (const text of ['export const dynamic = "force-dynamic"', "getPanelState(", "course-empty"]) {
    expect(route, `route.ts contains ${text}`).toContain(text);
  }
  expect(route, "route.ts exports POST").toMatch(/export\s+(?:async\s+)?function\s+POST\b/);
  for (const text of ["GET", "PUT", "PATCH", "DELETE", "maxDuration", "preferredRegion", "fetch(", "console."]) {
    expect(route, `route.ts does not contain ${text}`).not.toContain(text);
  }
  expect(route.indexOf("getPanelState("), "the owner check comes before the body is read").toBeLessThan(route.indexOf("request.json("));

  const sql = read("src/lib/server/noteSearchSql.ts");
  const condition = "$7::text is null or n.id in (select jsonb_array_elements_text($7::text::jsonb))";
  expect(sql, "the statement holds the course condition").toContain(condition);
  expect(sql.indexOf(condition), "the condition sits before the note hash check").toBeLessThan(sql.indexOf("p.note_hash = encode("));
  expect(sql, "the statement still ends with its limit").toContain("limit $6");

  expect(read("src/lib/server/database.ts"), "database.ts holds noteIds").toContain("noteIds");

  expect(grepList(["--untracked", "-il", "anthropic", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(grepList(["--untracked", "-l", "ANTHROPIC_API_KEY", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(grepList(["--untracked", "-il", "deepinfra", "--", "src"])).toEqual(["src/lib/server/embedding.ts"]);
  expect(grepList(["--untracked", "-n", "maxDuration", "--", "src"])).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------
// Step 2: the browser store and the Ask screen with the course choice.
// ---------------------------------------------------------------------------------------------------------------

const PANEL = "/bright-warm-greenhouse/";
const NOT_COVERED = "Your notes do not cover this question.";
const UNAVAILABLE = "Answers are not available right now. Your notes are saved.";
const LONG = "Introduction to Computational Methods in Applied Physics 101";

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');
const notesSection = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"]');
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const questionBox = (page: Page): Locator => askScreen(page).getByRole("textbox", { name: "Your question", exact: true });
const askButton = (page: Page): Locator => button(askScreen(page), "Ask");
// The newest turn's answer, Sources heading and Sources list (the chat can hold several turns).
const answerRegion = (page: Page): Locator => askScreen(page).getByRole("region", { name: "Answer", exact: true }).last();
const sourcesHeading = (page: Page): Locator => askScreen(page).getByRole("heading", { level: 4, name: "Sources", exact: true }).last();
const sourcesList = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Sources", exact: true }).last();
const screenAlert = (page: Page): Locator => askScreen(page).getByRole("alert");
// The newest turn: the question, its "Asked about" line and, when answered, the Answer region (the line sits outside the region).
const lastTurn = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Chat", exact: true }).locator("> li").last();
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

// From the loaded panel open "Knowledge base" (the side menu on a desktop, the Menu sheet on a phone), then "Ask".
async function openAsk(page: Page, width = 1280): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  if (width >= 768) {
    await button(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  } else {
    await button(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
    await button(page.getByRole("dialog", { name: "All sections" }), "Knowledge base").click();
  }
  await button(page.getByRole("group", { name: "Knowledge base areas" }), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
}

// From the loaded panel open "Knowledge base" only; the Notes area shows.
async function openKnowledge(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  await button(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  await expect(notesSection(page)).toBeVisible();
}

async function typeAndAsk(page: Page, question: string): Promise<void> {
  await questionBox(page).fill(question);
  await askButton(page).click();
}

// Opens the course dropdown, picks the course and closes the list.
async function pickCourse(page: Page, name: string): Promise<void> {
  await pickCourses(askScreen(page), name);
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  if (theme === "dark") await expect(html).toHaveAttribute("data-theme", "dark");
  else await expect.poll(async () => (await html.getAttribute("data-theme")) ?? "light").toBe("light");
}

/** Records every request to the ask route, with its body text. */
function recordAsks(page: Page): () => { url: string; body: string | null }[] {
  const seen: { url: string; body: string | null }[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith(ASK_API)) seen.push({ url: request.url(), body: request.postData() });
  });
  return () => seen;
}

test("E2E-13: choosing one course answers from that course's notes alone and says which course was asked about", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await pickCourse(page, "Physics 101");
  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible({ timeout: 3000 });
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101");
  await expect(answerRegion(page)).toContainText("Entropy measures how spread out energy is");
  await expect(answerRegion(page)).not.toContainText("Entropy changes when a reaction releases heat");
  await expect(lastTurn(page)).not.toContainText("Asked about: All courses");
  const items = sourcesList(page).getByRole("listitem");
  await expect(items).toHaveCount(1);
  await expect(button(items.first(), "Entropy basics")).toBeVisible();
  await expect(items.first()).toContainText("Physics 101");
  await expect(askScreen(page)).not.toContainText("Entropy in reactions");
  const sent = answerLines();
  expect(sent).toHaveLength(1);
  expect(JSON.stringify(sent[0].body)).not.toContain("Chemistry");
  await context.close();
});

test("E2E-14: a course whose notes do not cover the question says so plainly, with no answer, sources or alert", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_CHE);
  await seedNote(request, N_KIN);
  forget();
  // The answer service is asked with that course's notes alone and says they do not cover the question.
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await pickCourse(page, "Physics 101");
  await typeAndAsk(page, Q_ENT);
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 3000 });
  await expect(sourcesHeading(page)).toHaveCount(0);
  await expect(answerRegion(page)).toHaveCount(0);
  await expect(screenAlert(page)).toHaveCount(0);
  expect(await pickedNames(askScreen(page))).toEqual(["Physics 101"]);
  expect(answerLines()).toHaveLength(1);
  expect(JSON.stringify(answerLines()[0].body)).not.toContain("Chemistry");
  await context.close();
});

test("E2E-15: with the choice left on All courses every note is used and the answer says All courses", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await expect(courseGroup(askScreen(page))).toBeVisible();
  await expect(courseTrigger(askScreen(page))).toHaveAccessibleName("Courses: All courses");
  await openCourses(askScreen(page));
  await expect(courseOption(askScreen(page), "Physics 101")).toBeVisible();
  await expect(courseOptions(askScreen(page)).getByRole("option", { selected: true })).toHaveCount(0);
  await expect(pickedList(askScreen(page))).toHaveCount(0);

  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible({ timeout: 3000 });
  await expect(lastTurn(page)).toContainText("Asked about: All courses");
  await expect(sourcesList(page).getByRole("listitem")).toHaveCount(2);
  await expect(button(sourcesList(page), "Entropy basics")).toHaveCount(1);
  await expect(button(sourcesList(page), "Entropy in reactions")).toHaveCount(1);
  await context.close();
});

test("E2E-16: a course that lost its notes after the screen opened says it has none, before any outside call", async ({ browser, request }) => {
  freshState();
  const idPhy = await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await pickCourse(page, "Physics 101");
  const removed = await ownerSend(request, "DELETE", API + "?id=" + idPhy);
  expect(removed.status).toBe(200);
  forget();
  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();

  await expect(askScreen(page).getByText("Physics 101 has no notes now. Choose another course.", { exact: true })).toBeVisible({ timeout: 3000 });
  await expect(answerRegion(page)).toHaveCount(0);
  await expect(sourcesHeading(page)).toHaveCount(0);
  await expect(screenAlert(page)).toHaveCount(0);
  expect(await pickedNames(askScreen(page))).toEqual(["Physics 101"]);
  await expect(questionBox(page)).toHaveValue(Q_ENT);
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);
  await context.close();
});

for (const theme of ["light", "dark"] as const) {
  test(`E2E-17: a long course name wraps in full, readable and inside a 375 px screen (${theme})`, async ({ browser, request }) => {
    freshState();
    await seedNote(request, { title: "Entropy basics", course: LONG, text: "Entropy measures how spread out energy is" });
    const { context, page } = await ownerPage(browser, 375, { light: true });
    await openAsk(page, 375);
    await setTheme(page, theme);

    await openCourses(askScreen(page));
    const label = courseOption(askScreen(page), LONG);
    const span = label.locator("span").last();
    await expect(label).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "page width").toBeLessThanOrEqual(375);
    for (const [name, locator] of [
      ["course group", courseGroup(askScreen(page))],
      ["label", label],
    ] as [string, Locator][]) {
      const box = await locator.boundingBox();
      expect(box, `${name} has a box`).not.toBeNull();
      const b = box as { x: number; width: number };
      expect(b.x, `${name} left edge`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${name} right edge`).toBeLessThanOrEqual(375);
    }

    const widths = await label.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(widths.scroll, "the label does not overflow its box").toBeLessThanOrEqual(widths.client);

    const measured = await span.evaluate((el) => {
      const style = getComputedStyle(el);
      const fontSize = parseFloat(style.fontSize);
      const lineHeight = style.lineHeight === "normal" ? fontSize * 1.5 : parseFloat(style.lineHeight);
      const rect = el.getBoundingClientRect();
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
      let background = "rgb(255, 255, 255)";
      for (let node: Element | null = el.parentElement; node !== null; node = node.parentElement) {
        const value = getComputedStyle(node).backgroundColor;
        if (value !== "rgba(0, 0, 0, 0)") {
          background = value;
          break;
        }
      }
      const a = luminance(toRgb(style.color));
      const b = luminance(toRgb(background));
      return {
        rects: el.getClientRects().length,
        height: rect.height,
        lineHeight,
        fontSize,
        ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      };
    });
    expect(measured.rects >= 2 || measured.height > 1.8 * measured.lineHeight, "the name wraps over at least two lines").toBe(true);
    expect(measured.fontSize, "font size").toBeGreaterThanOrEqual(14);
    expect(measured.ratio, "contrast ratio").toBeGreaterThanOrEqual(4.5);
    expect((await page.locator("html").getAttribute("data-theme")) ?? "light").toBe(theme);

    // Picked and closed with the keyboard: at 375 px the list's "Done" button sits under the fixed bottom bar.
    await courseOption(askScreen(page), LONG).click();
    await page.keyboard.press("Escape");
    await expect(courseOptions(askScreen(page))).toHaveCount(0);
    const chip = pickedList(askScreen(page)).getByRole("listitem");
    await expect(chip).toContainText(LONG);
    const chipBox = (await chip.boundingBox()) as { x: number; width: number };
    expect(chipBox.x, "chip left edge").toBeGreaterThanOrEqual(0);
    expect(chipBox.x + chipBox.width, "chip right edge").toBeLessThanOrEqual(375);
    await typeAndAsk(page, Q_ENT);
    await expect(answerRegion(page)).toBeVisible();
    await expect(lastTurn(page)).toContainText("Asked about: " + LONG);
    const region = await answerRegion(page).boundingBox();
    expect(region, "answer region has a box").not.toBeNull();
    const r = region as { x: number; width: number };
    expect(r.x, "answer region left edge").toBeGreaterThanOrEqual(0);
    expect(r.x + r.width, "answer region right edge").toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "page width after asking").toBeLessThanOrEqual(375);
    await context.close();
  });
}

test("E2E-18: the choice lists each used course once, in the order of the notes list, with no All courses item", async ({ browser, request }) => {
  freshState();
  const courses = [
    "Course 12",
    "Course 11",
    "Course 10",
    "Course 09",
    "Course 08",
    "Course 07",
    "Course 06",
    "Course 05",
    "Course 04",
    "COURSE 03",
    "Course 03",
    "Course 02",
    "Course 01",
  ];
  for (let i = 0; i < courses.length; i++) await saveOnly(request, { title: "Note " + (i + 1), course: courses[i], text: "x" });
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  const expected = [
    "Course 01",
    "Course 02",
    "Course 03",
    "Course 04",
    "Course 05",
    "Course 06",
    "Course 07",
    "Course 08",
    "Course 09",
    "Course 10",
    "Course 11",
    "Course 12",
  ];
  await openCourses(askScreen(page));
  const options = courseOptions(askScreen(page)).getByRole("option");
  await expect(options).toHaveCount(12);
  for (let i = 0; i < expected.length; i++) await expect(options.nth(i), "option " + i).toHaveAccessibleName(expected[i]);
  await expect(courseOption(askScreen(page), "COURSE 03")).toHaveCount(0);
  await expect(courseOption(askScreen(page), "All courses")).toHaveCount(0);
  await expect(courseOptions(askScreen(page)).getByRole("option", { selected: true })).toHaveCount(0);
  await context.close();
});

test("E2E-19: with no notes no course is offered, the choice stays on All courses, and asking works as before", async ({ browser }) => {
  freshState();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await questionBox(page).fill(Q_ENT);
  await expect(courseTrigger(askScreen(page))).toHaveAccessibleName("Courses: All courses");
  await expect(courseTrigger(askScreen(page))).toBeDisabled();
  await expect(courseOptions(askScreen(page))).toHaveCount(0);
  await expect(pickedList(askScreen(page))).toHaveCount(0);
  await expect(askButton(page)).toBeEnabled();

  await askButton(page).click();
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 3000 });
  await expect(screenAlert(page)).toHaveCount(0);
  expect(embedLines()).toHaveLength(1);
  expect(answerLines()).toHaveLength(0);
  await context.close();
});

test("E2E-20: when the notes list cannot be read the choice is replaced by a plain alert and nothing is sent, and reopening reads it again", async ({
  browser,
  request,
}) => {
  freshState();
  await seedNote(request, N_PHY);
  forget();
  const { context, page } = await ownerPage(browser);
  await openKnowledge(page);

  const matchApi = (url: URL) => url.pathname === API;
  const failList = async (route: Route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
    } else {
      await route.fallback();
    }
  };
  await page.route(matchApi, failList);
  const asks = recordAsks(page);

  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
  await questionBox(page).fill(Q_ENT);
  await expect(screenAlert(page)).toHaveText("The notes could not be loaded.");
  await expect(courseGroup(askScreen(page))).toHaveCount(0);
  await expect(askButton(page)).toBeDisabled();
  expect(asks()).toHaveLength(0);
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);

  await page.unroute(matchApi, failList);
  await button(areasGroup(page), "Notes").click();
  await button(areasGroup(page), "Ask").click();
  await expect(courseGroup(askScreen(page))).toBeVisible();
  await expect(screenAlert(page)).toHaveCount(0);
  await openCourses(askScreen(page));
  await expect(courseOption(askScreen(page), "Physics 101")).toBeVisible();
  await context.close();
});

test("E2E-21: changing the choice after an answer leaves the answer alone, and asking again uses the new choice", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await pickCourse(page, "Physics 101");
  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible();
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101");

  await unpickCourse(askScreen(page), "Physics 101");
  await pickCourse(page, "Chemistry 201");
  expect(await pickedNames(askScreen(page))).toEqual(["Chemistry 201"]);
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101");
  await expect(answerRegion(page)).toContainText("Entropy measures how spread out energy is");
  await expect(sourcesList(page).getByRole("listitem")).toHaveCount(1);
  await expect(button(sourcesList(page), "Entropy basics")).toBeVisible();

  await button(askScreen(page), "New chat").click();
  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();
  await expect(lastTurn(page)).toContainText("Asked about: Chemistry 201");
  await expect(answerRegion(page)).toContainText("Entropy changes when a reaction releases heat");
  await expect(answerRegion(page)).not.toContainText("Entropy measures how spread out energy is");
  await expect(sourcesList(page).getByRole("listitem")).toHaveCount(1);
  await expect(button(sourcesList(page), "Entropy in reactions")).toBeVisible();
  await context.close();
});

test("E2E-22: the choice is kept nowhere, so a new visit starts with nothing picked and nothing is stored in the browser", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await pickCourse(page, "Physics 101");
  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible();
  const lengths = await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }));

  await button(areasGroup(page), "Notes").click();
  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
  await expect(courseTrigger(askScreen(page))).toHaveAccessibleName("Courses: All courses");
  await expect(pickedList(askScreen(page))).toHaveCount(0);
  await openCourses(askScreen(page));
  await expect(courseOption(askScreen(page), "Physics 101")).toHaveAttribute("aria-selected", "false");
  await expect(courseOptions(askScreen(page)).getByRole("option", { selected: true })).toHaveCount(0);
  await expect(answerRegion(page)).toHaveCount(0);
  await expect(questionBox(page)).toHaveValue("");

  await courseOption(askScreen(page), "Chemistry 201").click();
  await expect(courseOption(askScreen(page), "Chemistry 201")).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await openAsk(page);
  await expect(courseTrigger(askScreen(page))).toHaveAccessibleName("Courses: All courses");
  await expect(pickedList(askScreen(page))).toHaveCount(0);
  await openCourses(askScreen(page));
  await expect(courseOption(askScreen(page), "Chemistry 201")).toBeVisible();
  await expect(courseOptions(askScreen(page)).getByRole("option", { selected: true })).toHaveCount(0);
  const after = await page.evaluate(() => ({
    local: localStorage.length,
    session: sessionStorage.length,
    text: JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }),
  }));
  expect({ local: after.local, session: after.session }).toEqual(lengths);
  expect(after.text).not.toContain("Physics 101");
  expect(after.text).not.toContain("Chemistry 201");
  await context.close();
});

test("E2E-23: the course dropdown is a named group that opens, moves, toggles and closes from the keyboard", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  const scope = askScreen(page);
  await expect(courseGroup(scope)).toBeVisible();
  await expect(scope.getByRole("checkbox")).toHaveCount(0);
  await expect(courseGroup(scope).getByRole("radio")).toHaveCount(0);
  await expect(courseTrigger(scope)).toHaveAttribute("aria-haspopup", "listbox");
  await expect(courseTrigger(scope)).toHaveAttribute("aria-expanded", "false");

  await courseTrigger(scope).focus();
  await page.keyboard.press("Enter");
  await expect(courseTrigger(scope)).toHaveAttribute("aria-expanded", "true");
  const options = courseOptions(scope).getByRole("option");
  await expect(options).toHaveCount(2);
  const names = ["Chemistry 201", "Physics 101"];
  for (let i = 0; i < names.length; i++) await expect(options.nth(i), "option " + i).toHaveAccessibleName(names[i]);
  await expect(courseOptions(scope)).toHaveAttribute("aria-multiselectable", "true");
  await expect(courseGroup(scope).getByRole("combobox", { name: "Filter courses", exact: true })).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(courseOption(scope, "Physics 101")).toHaveAttribute("aria-selected", "true");
  await expect(courseOption(scope, "Chemistry 201")).toHaveAttribute("aria-selected", "false");
  // Enter toggles the active option and never submits the question form.
  await expect(answerRegion(page)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(courseOptions(scope)).toHaveCount(0);
  await expect(courseTrigger(scope)).toBeFocused();
  expect(await pickedNames(scope)).toEqual(["Physics 101"]);

  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible();
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101");
  await context.close();
});

test("E2E-24: the request carries the course only when one is chosen, as exact text", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  const { context, page } = await ownerPage(browser);
  const asks = recordAsks(page);
  await openAsk(page);

  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible();
  await pickCourse(page, "Physics 101");
  await button(askScreen(page), "New chat").click();
  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101");

  const seen = asks();
  expect(seen).toHaveLength(2);
  expect(seen[0].body).toBe('{"question":"What is entropy?","stream":true}');
  expect(seen[1].body).toBe('{"question":"What is entropy?","courses":["Physics 101"],"stream":true}');
  await context.close();
});

for (const failure of ["the answer service is down", "the browser is offline"] as const) {
  test(`E2E-25: a failed course question shows only the plain unavailable alert and keeps the box and the choice (${failure})`, async ({ browser, request }) => {
    freshState();
    await seedNote(request, N_PHY);
    forget();
    const { context, page } = await ownerPage(browser);
    await openAsk(page);

    try {
      await pickCourse(page, "Physics 101");
      await questionBox(page).fill(Q_ENT);
      if (failure === "the answer service is down") mark(ANSWER_DIR, "down", "");
      else await context.setOffline(true);
      await askButton(page).click();

      await expect(screenAlert(page)).toHaveText(UNAVAILABLE, { timeout: 5000 });
      await expect(answerRegion(page)).toHaveCount(0);
      await expect(sourcesHeading(page)).toHaveCount(0);
      await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toHaveCount(0);
      await expect(askScreen(page).getByText("Physics 101 has no notes now. Choose another course.", { exact: true })).toHaveCount(0);
      await expect(questionBox(page)).toHaveValue(Q_ENT);
      expect(await pickedNames(askScreen(page))).toEqual(["Physics 101"]);
      await expect(askButton(page)).toBeEnabled();
    } finally {
      unmark(ANSWER_DIR, "down");
      await context.setOffline(false);
    }

    await askButton(page).click();
    await expect(lastTurn(page)).toContainText("Asked about: Physics 101");
    await expect(answerRegion(page)).toContainText("Entropy measures how spread out energy is");
    await context.close();
  });
}

test("E2E-26: the browser store and the screen hold the course rules, with no storage, no outside name and no key in the build", () => {
  const read = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const client = read("src/lib/admin/askClient.ts");
  const panel = askPanelSource();

  for (const text of ["fetch(", "/api/admin/study-notes/ask/", "course"]) {
    expect(client, `askClient.ts contains ${text}`).toContain(text);
  }
  for (const text of [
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
  ]) {
    expect(panel, `the Ask screen contains ${text}`).toContain(text);
  }
  for (const text of ["<fieldset", "<legend", 'type="checkbox"', 'type="radio"']) {
    expect(panel, `the Ask screen does not contain ${text}`).not.toContain(text);
  }
  const forbidden = [
    "<select",
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "document.cookie",
    "console.",
    "lib/server",
    "server-only",
    "https://",
    "rgb(",
    "hsl(",
    "dark:",
    "maxLength",
    "dangerouslySetInnerHTML",
  ];
  for (const [name, source] of [
    ["askClient.ts", client],
    ...askPanelFiles().map((part) => [part.file, part.text] as const),
  ] as const) {
    for (const text of forbidden) expect(source, `${name} does not contain ${text}`).not.toContain(text);
    expect(source, `${name} holds no hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source.toLowerCase(), `${name} does not name the answer service`).not.toContain("anthropic");
    expect(source.toLowerCase(), `${name} does not name the search service`).not.toContain("deepinfra");
  }
  for (const part of askPanelFiles()) expect(part.text, `${part.file} does not call fetch`).not.toContain("fetch(");

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
  expect(fs.existsSync(".next/static"), "the build exists").toBe(true);
  const files = walk(".next/static");
  expect(files.length, "the build holds files").toBeGreaterThan(0);
  for (const file of files) {
    const content = fs.readFileSync(file, "latin1");
    for (const needle of ["ANTHROPIC_API_KEY", "api.anthropic.com", "claude-haiku", "x-api-key"]) {
      expect(content.includes(needle), `${file} does not contain ${needle}`).toBe(false);
    }
  }

  const pkg = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  for (const name of names) {
    for (const pattern of [/anthropic/i, /^@ai-sdk/, /openai/i, /deepinfra/i]) {
      expect(pattern.test(name), `${name} does not match ${pattern}`).toBe(false);
    }
  }
});

test("E2E-27: the standing docs describe the optional course and keep their rules", () => {
  const read = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const claude = read("CLAUDE.md");
  const reference = read("Reference.md");

  const askRow = claude.split("\n").filter((line) => line.includes("/api/admin/study-notes/ask/") && line.includes("src/app/api/admin/study-notes/ask/route.ts"));
  expect(askRow.length, "CLAUDE.md has a line holding the ask address and its route file").toBeGreaterThan(0);
  expect(
    askRow.some((line) => line.includes("optional course") && line.includes("never stored")),
    "that line contains optional course and never stored",
  ).toBe(true);
  expect(claude).toContain("The site reads twelve settings by name");

  for (const text of ["course-empty", "noteIds", "Asked about"]) {
    expect(reference, `Reference.md contains ${text}`).toContain(text);
  }

  const banned = ["prerendered", "at build time", "build-time", "content/blog", "only API route", "five settings", "four settings"];
  const settingValue = /(AUTH_SECRET|AUTH_GOOGLE_ID|AUTH_GOOGLE_SECRET|ADMIN_EMAIL|POSTGRES_URL|SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|DEEPINFRA_API_KEY|ANTHROPIC_API_KEY)=\S/;
  for (const [name, text] of [
    ["CLAUDE.md", claude],
    ["Reference.md", reference],
  ] as const) {
    for (const phrase of banned) expect(text, `${name} does not contain ${phrase}`).not.toContain(phrase);
    for (const line of text.split("\n")) expect(settingValue.test(line), `${name} has no setting valued on the line: ${line.slice(0, 80)}`).toBe(false);
  }
});
