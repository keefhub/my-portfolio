import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// The tests of this file share one stand-in database file, one stand-in search directory and one stand-in answer
// directory, so every test starts with freshState(). Never run this file in the same command as another spec that
// shares the same stand-in state.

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
const Q_ENT = "What is entropy?";
const N_PHY: NoteContent = { title: "Entropy basics", course: "Physics 101", text: "Entropy measures how spread out energy is" };
const N_CHE: NoteContent = { title: "Entropy in reactions", course: "Chemistry 201", text: "Entropy changes when a reaction releases heat" };
const N_HIS: NoteContent = { title: "Entropy named", course: "History 301", text: "Entropy was named by Clausius in 1865" };
const N_KIN: NoteContent = { title: "Kinematics", course: "Physics 101", text: "Velocity is displacement divided by time" };
const N_TIT: NoteContent = { title: "Titration", course: "Chemistry 201", text: "A titration finds the concentration of an acid" };
const N_AST: NoteContent = { title: "Orbits", course: "Astronomy", text: "Orbits are ellipses" };
const N_GEO: NoteContent = { title: "Strata", course: "Geology", text: "Strata are layers of rock" };
const POST_SLUG = "entropy-in-engines";
const POST_TITLE = "Entropy in engines";
const POST_BODY = "Entropy limits how well an engine turns heat into work";
const BUILT_PHY = "From your notes: Entropy measures how spread out energy is";
const BUILT_POST = "From your notes: Entropy limits how well an engine turns heat into work";
const INSTRUCTION = "Given a question about the owner's study notes, retrieve the note passages that answer it";
const PREFIXED = (q: string): string => "Instruct: " + INSTRUCTION + "\nQuery:" + q;
const ZERO_USAGE = { questions: { today: 0, month: 0 }, study: { today: 0, month: 0 } };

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
const readDbText = (): string => (DB_FILE === "" || !fs.existsSync(DB_FILE) ? "" : fs.readFileSync(DB_FILE, "utf8"));

// Leave no switch behind.
test.afterEach(() => {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    if (dir === "") continue;
    for (const name of ["unset", "down", "delay-ms", "reply-text", "stop-reason"]) unmark(dir, name);
  }
});

type Reply = { status: number; text: string; json: unknown };

async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  const res = await request.fetch(url, {
    method,
    headers: { cookie: await ownerCookie(), ...(data === undefined ? {} : { "content-type": "application/json" }) },
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

/** The owner `POST` of one note, then its set-up for searching; returns the note id. */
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
  expect(saved.json).toEqual({ id: POST_SLUG });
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
const ask = async (request: APIRequestContext, body: Record<string, unknown>): Promise<Reply> =>
  rawAsk(request, await ownerCookie(), JSON.stringify(body));

type AnyAnswer = { status: string; answer: string; sources: { id: string; title: string; course?: string; status?: string }[] };
const titlesOf = (json: unknown): string[] => (json as AnyAnswer).sources.map((source) => source.title).sort();

function lastContent(): string {
  const lines = answerLines();
  expect(lines.length, "the answer service got a request").toBeGreaterThan(0);
  const messages = lines[lines.length - 1].body.messages as { role: string; content: string }[];
  return messages[0].content;
}

test("E2E-01: a two-course question is answered from those courses' notes alone, and no label reaches either service", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  await seedNote(request, N_HIS);
  await seedNote(request, N_KIN);
  await seedNote(request, N_TIT);
  await seedPost(request);
  forget();

  const reply = await ask(request, { question: Q_ENT, courses: ["Physics 101", "Chemistry 201"] });
  expect(reply.status).toBe(200);
  const json = reply.json as AnyAnswer;
  expect(Object.keys(json).sort()).toEqual(["answer", "sources", "status"]);
  expect(json.status).toBe("answered");
  expect(json.answer.startsWith("From your notes: ")).toBe(true);
  expect(titlesOf(json)).toEqual(["Entropy basics", "Entropy in reactions"]);
  for (const source of json.sources) expect(Object.keys(source).sort()).toEqual(["course", "id", "title"]);
  expect(json.sources.map((source) => source.course).sort()).toEqual(["Chemistry 201", "Physics 101"]);

  const embeds = embedLines();
  expect(embeds).toHaveLength(1);
  expect(embeds[0].input).toEqual([PREFIXED(Q_ENT)]);

  const answers = answerLines();
  expect(answers).toHaveLength(1);
  const messages = answers[0].body.messages as { role: string; content: string }[];
  expect(messages.filter((m) => m.role === "user")).toHaveLength(1);
  const content = lastContent();
  expect(content).toMatch(/^Question: What is entropy\?\n\nNotes:\n\n\[1\] [^\n]+\n[^\n]+\n\n\[2\] [^\n]+\n[^\n]+$/);
  expect(content).toContain("Entropy measures how spread out energy is");
  expect(content).toContain("Entropy changes when a reaction releases heat");
  expect(content).not.toContain("Entropy was named by Clausius");
  expect(content).not.toContain("Entropy limits how well an engine");
  for (const wire of [JSON.stringify(answers[0].body), JSON.stringify(embeds[0])]) {
    for (const forbidden of ["Physics 101", "Chemistry 201", "History 301", setting("ADMIN_EMAIL")]) {
      expect(wire, `no outside request holds ${forbidden}`).not.toContain(forbidden);
    }
  }
});

test("E2E-02: picked courses that do not cover the question give not-covered with no other note or post used", async ({ request }) => {
  freshState();
  await seedNote(request, N_KIN);
  await seedNote(request, N_TIT);
  await seedNote(request, N_HIS);
  await seedPost(request);
  forget();

  const reply = await ask(request, { question: Q_ENT, courses: ["Physics 101", "Chemistry 201"] });
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ status: "not-covered" });
  expect(reply.json as object).not.toHaveProperty("sources");
  expect(reply.text).not.toContain("Entropy named");
  expect(reply.text).not.toContain("Entropy in engines");
  expect(embedLines()).toHaveLength(1);
  expect(answerLines()).toHaveLength(0);

  const control = await ask(request, { question: Q_ENT });
  expect(control.status).toBe(200);
  const json = control.json as AnyAnswer;
  expect(json.status).toBe("answered");
  expect(titlesOf(json)).toEqual(["Entropy in engines", "Entropy named"]);
  const post = json.sources.find((source) => source.title === "Entropy in engines");
  expect(Object.keys(post ?? {}).sort()).toEqual(["id", "status", "title"]);
  expect(post?.status).toBe("Published");
});

test("E2E-03: no courses, an empty list or a null list is answered from every note and post as before", async ({ request }) => {
  freshState();
  await seedNote(request, N_KIN);
  await seedPost(request);
  forget();

  const question = "What limits how well an engine turns heat into work?";
  const bodies: Record<string, unknown>[] = [{ question }, { question, courses: [] }, { question, courses: null }];
  for (const body of bodies) {
    const reply = await ask(request, body);
    expect(reply.status, JSON.stringify(body)).toBe(200);
    const json = reply.json as AnyAnswer;
    expect(json.status).toBe("answered");
    expect(json.answer).toBe(BUILT_POST);
    expect(json.sources).toEqual([{ id: POST_SLUG, title: POST_TITLE, status: "Published" }]);
  }
  // The first no-course question also sets the post up for searching (one more request); the three questions are the three
  // requests that carry the prefixed question.
  expect(embedLines().filter((line) => line.input.length === 1 && line.input[0] === PREFIXED(question))).toHaveLength(3);
});

test("E2E-04: picked courses with no notes are course-empty before anything is sent, and one with notes still answers", async ({ request }) => {
  freshState();
  const idPhy = await seedNote(request, N_PHY);
  const idAst = await seedNote(request, N_AST);
  const idGeo = await seedNote(request, N_GEO);
  for (const id of [idAst, idGeo]) {
    const removed = await ownerSend(request, "DELETE", API + "?id=" + id);
    expect(removed.status, "note delete status").toBe(200);
  }
  forget();

  for (const courses of [["Astronomy", "Geology"], ["Astronomy"]]) {
    const reply = await ask(request, { question: Q_ENT, courses });
    expect(reply.status).toBe(200);
    expect(reply.json).toEqual({ status: "course-empty" });
  }
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);

  const third = await ask(request, { question: Q_ENT, courses: ["Astronomy", "Physics 101"] });
  expect(third.status).toBe(200);
  expect(third.json).toEqual({
    status: "answered",
    answer: BUILT_PHY,
    sources: [{ id: idPhy, title: "Entropy basics", course: "Physics 101" }],
  });
});

test("E2E-05: course labels match by trimmed, case-insensitive text and duplicates count once", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  forget();

  const first = await ask(request, { question: Q_ENT, courses: [" physics 101 ", "CHEMISTRY 201"] });
  expect(first.status).toBe(200);
  expect((first.json as AnyAnswer).status).toBe("answered");
  expect(titlesOf(first.json)).toEqual(["Entropy basics", "Entropy in reactions"]);

  const second = await ask(request, { question: Q_ENT, courses: ["Physics 101", "physics 101", " PHYSICS 101"] });
  expect(second.status).toBe(200);
  const json = second.json as AnyAnswer;
  expect(json.status).toBe("answered");
  expect(json.answer).toBe(BUILT_PHY);
  expect(json.sources).toHaveLength(1);
  expect(json.sources[0].title).toBe("Entropy basics");
  expect(lastContent()).not.toContain("Entropy changes when a reaction releases heat");
});

test("E2E-06: a malformed courses list or both keys is invalid before anything is read or sent, and the limits hold", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  forget();

  const q = Q_ENT;
  const invalid: [string, Record<string, unknown>][] = [
    ["a", { question: q, courses: "Physics 101" }],
    ["b", { question: q, courses: {} }],
    ["c", { question: q, courses: [""] }],
    ["d", { question: q, courses: ["   "] }],
    ["e", { question: q, courses: [null] }],
    ["f", { question: q, courses: [5] }],
    ["g", { question: q, courses: ["Phy\u0000sics"] }],
    ["h", { question: q, courses: ["Physics 101", ""] }],
    ["i", { question: q, courses: ["C".repeat(101)] }],
    ["j", { question: q, course: "Physics 101", courses: ["Physics 101"] }],
  ];
  for (const [name, body] of invalid) {
    const reply = await ask(request, body);
    expect(reply.status, `reply (${name})`).toBe(400);
    expect(reply.json, `reply (${name})`).toEqual({ error: "invalid" });
  }
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);

  const k = await ask(request, { question: q, courses: ["C".repeat(100)] });
  expect(k.status).toBe(200);
  expect(k.json).toEqual({ status: "course-empty" });

  for (const [name, body] of [
    ["l", { question: q, course: "Physics 101" }],
    ["m", { question: q, course: null, courses: ["Physics 101"] }],
  ] as [string, Record<string, unknown>][]) {
    const reply = await ask(request, body);
    expect(reply.status, `reply (${name})`).toBe(200);
    const json = reply.json as AnyAnswer;
    expect(json.status).toBe("answered");
    expect(json.sources).toHaveLength(1);
    expect(json.sources[0].title).toBe("Entropy basics");
  }
});

test("E2E-07: a list of courses is refused for a visitor with no cookie or another account, and a GET, with nothing read or sent", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  forget();
  const before = readDbText();
  const body = JSON.stringify({ question: Q_ENT, courses: ["Physics 101"] });

  const anonymous = await rawAsk(request, null, body);
  const stranger = await rawAsk(request, await otherCookie(), body);
  const garbage = await rawAsk(request, null, "not json{");
  const got = await request.fetch(ASK_API, { method: "GET", headers: { cookie: await ownerCookie() }, maxRedirects: 0 });

  expect(anonymous.status).toBe(401);
  expect(anonymous.json).toEqual({ error: "not-signed-in" });
  expect(stranger.status).toBe(403);
  expect(stranger.json).toEqual({ error: "not-allowed" });
  expect(garbage.status).toBe(401);
  expect(garbage.json).toEqual({ error: "not-signed-in" });
  expect(got.status()).toBe(405);
  for (const text of [anonymous.text, stranger.text, garbage.text, await got.text()]) {
    expect(text).not.toContain("Entropy");
    expect(text).not.toContain("Physics");
  }
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);
  expect(readDbText()).toBe(before);
});

test("E2E-08: a multi-course question is counted once when answered, and not when course-empty or unavailable", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  const usage = async (): Promise<unknown> => (await ownerSend(request, "GET", USAGE_API)).json;

  expect(await usage()).toEqual(ZERO_USAGE);

  const answered = await ask(request, { question: Q_ENT, courses: ["Physics 101", "Chemistry 201"] });
  expect((answered.json as AnyAnswer).status).toBe("answered");
  expect(await usage()).toEqual({ ...ZERO_USAGE, questions: { today: 1, month: 1 } });

  const empty = await ask(request, { question: Q_ENT, courses: ["Astronomy"] });
  expect(empty.json).toEqual({ status: "course-empty" });
  expect(await usage()).toEqual({ ...ZERO_USAGE, questions: { today: 1, month: 1 } });

  mark(ANSWER_DIR, "down", "1");
  const down = await ask(request, { question: Q_ENT, courses: ["Physics 101"] });
  unmark(ANSWER_DIR, "down");
  expect(down.status).toBe(503);
  expect(down.json).toEqual({ error: "unavailable" });
  expect(await usage()).toEqual({ ...ZERO_USAGE, questions: { today: 1, month: 1 } });
});
