import fs from "node:fs";
import path from "node:path";
import { askPanelFiles, askPanelSource } from "./support/askPanelSource";
import {
  closeCourses,
  courseFilter,
  courseGroup,
  courseOption,
  courseOptions,
  courseTrigger,
  openCourses,
  pickCourses,
  pickedList,
  pickedNames,
  unpickCourse,
} from "./support/coursePicker";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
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
const QENG = "What limits how well an engine turns heat into work?";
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
  return messages[messages.length - 1].content;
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

  // The search finds no match in the picked courses, so their own searchable notes (and only those) go to the answer
  // service, which says the question is not covered.
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  const reply = await ask(request, { question: Q_ENT, courses: ["Physics 101", "Chemistry 201"] });
  unmark(ANSWER_DIR, "reply-text");
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ status: "not-covered" });
  expect(reply.json as object).not.toHaveProperty("sources");
  expect(reply.text).not.toContain("Entropy named");
  expect(reply.text).not.toContain("Entropy in engines");
  expect(embedLines()).toHaveLength(1);
  expect(answerLines()).toHaveLength(1);
  const sent = lastContent();
  expect(sent).toContain("Velocity is displacement divided by time");
  expect(sent).toContain("A titration finds the concentration of an acid");
  expect(sent).not.toContain("Entropy was named by Clausius");
  expect(sent).not.toContain("Entropy limits how well an engine");
  forget();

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

// ---------------------------------------------------------------------------------------------------------------
// Step 2: the Ask screen picks several courses from a searchable list.
// ---------------------------------------------------------------------------------------------------------------

const PANEL = "/bright-warm-greenhouse/";
const NOT_COVERED = "Your notes do not cover this question.";
const UNAVAILABLE = "Answers are not available right now. Your notes are saved.";
const LONG = "Introduction to Computational Neuroscience and Cognitive Modelling";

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
// The newest turn of the chat: its question, the "Asked about" line and (inside the Answer region) the answer.
const lastTurn = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Chat", exact: true }).locator("> li").last();
const triggerName = (count: number): string => "Courses: " + (count === 0 ? "All courses" : "Courses (" + count + ")");

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerPage(browser: Browser, width = 1280, options: { light?: boolean } = {}): Promise<{ context: BrowserContext; page: Page }> {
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

async function openAsk(page: Page, width = 1280): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  if (width >= 768) {
    await button(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  } else {
    await button(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
    await button(page.getByRole("dialog", { name: "All sections" }), "Knowledge base").click();
  }
  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
}

async function openKnowledge(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  await button(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  await expect(notesSection(page)).toBeVisible();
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

function recordAsks(page: Page): () => { url: string; body: string | null }[] {
  const seen: { url: string; body: string | null }[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith(ASK_API)) seen.push({ url: request.url(), body: request.postData() });
  });
  return () => seen;
}

test("E2E-09: two picked courses are asked about in the order picked, from those courses' notes alone", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  await seedNote(request, N_HIS);
  await seedPost(request);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);

  await pickCourses(page, "Physics 101", "Chemistry 201");
  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible({ timeout: 5000 });
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101, Chemistry 201");
  const items = sourcesList(page).getByRole("listitem");
  await expect(items).toHaveCount(2);
  await expect(button(sourcesList(page), "Entropy basics")).toBeVisible();
  await expect(button(sourcesList(page), "Entropy in reactions")).toBeVisible();
  for (const text of ["Entropy named", "Entropy in engines", "Post: "]) await expect(askScreen(page)).not.toContainText(text);
  expect(asks()).toHaveLength(1);
  expect(asks()[0].body).toBe('{"question":"What is entropy?","courses":["Physics 101","Chemistry 201"],"stream":true}');

  await unpickCourse(askScreen(page), "Physics 101");
  await unpickCourse(askScreen(page), "Chemistry 201");
  await expect(pickedList(askScreen(page))).toHaveCount(0);
  await pickCourses(page, "Chemistry 201", "Physics 101");
  await button(askScreen(page), "New chat").click();
  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();
  await expect(lastTurn(page)).toContainText("Asked about: Chemistry 201, Physics 101");
  await expect.poll(() => asks().length).toBe(2);
  expect(asks()[1].body).toMatch(/"courses":\["Chemistry 201","Physics 101"\],"stream":true\}$/);
  await context.close();
});

test("E2E-10: the filter narrows the options by trimmed, case-insensitive text and leaves the picked list alone", async ({ browser, request }) => {
  freshState();
  await seedNote(request, { title: "Waves", course: "Physics", text: "Light is a wave" });
  await seedNote(request, { title: "Optics", course: "Physics", text: "Light is a wave" });
  await seedNote(request, { title: "Bonds", course: "Chemistry", text: "Atoms share electrons" });
  await seedNote(request, { title: "Fitness", course: "Physical Education", text: "Stamina grows with training" });
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await openCourses(page);
  const boxes = courseOptions(page).getByRole("option");
  await expect(boxes).toHaveCount(3);
  const names = ["Chemistry", "Physical Education", "Physics"];
  for (let i = 0; i < names.length; i++) await expect(boxes.nth(i), "option " + i).toHaveAccessibleName(names[i]);
  await expect(courseOption(page, "Physics")).toHaveCount(1);

  for (const typed of ["phys", " PHYS "]) {
    await courseFilter(page).fill(typed);
    await expect(boxes).toHaveCount(2);
    await expect(boxes.nth(0)).toHaveAccessibleName("Physical Education");
    await expect(boxes.nth(1)).toHaveAccessibleName("Physics");
    await expect(courseOption(page, "Chemistry")).toHaveCount(0);
  }

  await courseOption(page, "Physics").click();
  await expect(courseOption(page, "Physics")).toHaveAttribute("aria-selected", "true");
  await expect(courseOption(page, "Physical Education")).toHaveAttribute("aria-selected", "false");
  const rows = pickedList(page).getByRole("listitem");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Physics");
  await expect(button(pickedList(page), "Remove Physics")).toBeVisible();

  await courseFilter(page).fill("zzz");
  await expect(askScreen(page).getByText("No course matches", { exact: true })).toBeVisible();
  await expect(boxes).toHaveCount(0);
  await expect(pickedList(page).getByRole("listitem")).toHaveCount(1);
  await expect(button(pickedList(page), "Remove Physics")).toBeVisible();

  await courseFilter(page).fill("");
  await expect(boxes).toHaveCount(3);
  await expect(courseOption(page, "Physics")).toHaveAttribute("aria-selected", "true");
  await context.close();
});

test("E2E-11: courses are picked, unpicked, removed and cleared, and a cleared pick asks about everything", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  await seedPost(request);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);

  await openCourses(page);
  await courseOption(page, "Physics 101").click();
  await courseOption(page, "Chemistry 201").click();
  await courseOption(page, "Physics 101").click();
  await expect(courseOption(page, "Physics 101")).toHaveAttribute("aria-selected", "false");
  await expect(pickedList(page).getByRole("listitem")).toHaveCount(1);
  await expect(pickedList(page)).toContainText("Chemistry 201");
  await expect(pickedList(page)).not.toContainText("Physics 101");
  await closeCourses(page);

  await button(askScreen(page), "Remove Chemistry 201").click();
  await expect(pickedList(page)).toHaveCount(0);
  await expect(courseTrigger(page)).toHaveAccessibleName(triggerName(0));
  await openCourses(page);
  await expect(courseOption(page, "Physics 101")).toHaveAttribute("aria-selected", "false");
  await expect(courseOption(page, "Chemistry 201")).toHaveAttribute("aria-selected", "false");
  await closeCourses(page);

  await pickCourses(page, "Physics 101", "Chemistry 201");
  await expect(courseTrigger(page)).toHaveAccessibleName(triggerName(2));
  await openCourses(page);
  await button(askScreen(page), "Clear").click();
  await expect(pickedList(page)).toHaveCount(0);
  await expect(courseOption(page, "Physics 101")).toHaveAttribute("aria-selected", "false");
  await expect(courseOption(page, "Chemistry 201")).toHaveAttribute("aria-selected", "false");
  await closeCourses(page);
  await expect(courseTrigger(page)).toHaveAccessibleName(triggerName(0));

  await pickCourses(page, "Physics 101");
  await typeAndAsk(page, Q_ENT);
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101");
  await expect(sourcesList(page).getByRole("listitem")).toHaveCount(1);
  await expect(button(sourcesList(page), "Entropy basics")).toBeVisible();

  await openCourses(page);
  await button(askScreen(page), "Clear").click();
  await closeCourses(page);
  await button(askScreen(page), "New chat").click();
  await questionBox(page).fill(QENG);
  await askButton(page).click();
  await expect(lastTurn(page)).toContainText("Asked about: All courses");
  const postItem = sourcesList(page).getByRole("listitem").filter({ has: page.getByRole("button", { name: POST_TITLE, exact: true }) });
  await expect(postItem).toHaveCount(1);
  await expect(postItem).toContainText("Post: Published");
  await expect.poll(() => asks().length).toBe(2);
  expect(JSON.parse(asks()[1].body ?? "{}")).not.toHaveProperty("courses");
  await context.close();
});

test("E2E-12: picked courses that lost their notes are course-empty before any call, and a covering course still answers", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  const idAst = await seedNote(request, N_AST);
  const idGeo = await seedNote(request, N_GEO);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  for (const id of [idAst, idGeo]) expect((await ownerSend(request, "DELETE", API + "?id=" + id)).status).toBe(200);
  forget();
  const usage = async (): Promise<unknown> => (await ownerSend(request, "GET", USAGE_API)).json;

  await pickCourses(page, "Astronomy");
  await typeAndAsk(page, Q_ENT);
  await expect(askScreen(page).getByText("Astronomy has no notes now. Choose another course.", { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(answerRegion(page)).toHaveCount(0);
  await expect(sourcesHeading(page)).toHaveCount(0);
  await expect(screenAlert(page)).toHaveCount(0);

  await pickCourses(page, "Geology");
  await askButton(page).click();
  await expect(askScreen(page).getByText("Astronomy, Geology have no notes now. Choose other courses.", { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(answerRegion(page)).toHaveCount(0);
  await expect(sourcesHeading(page)).toHaveCount(0);
  await expect(screenAlert(page)).toHaveCount(0);
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);
  expect(await usage()).toEqual(ZERO_USAGE);

  await pickCourses(page, "Physics 101");
  await askButton(page).click();
  await expect(answerRegion(page)).toBeVisible({ timeout: 5000 });
  await expect(lastTurn(page)).toContainText("Asked about: Astronomy, Geology, Physics 101");
  await expect(answerRegion(page)).toContainText("Entropy measures how spread out energy is");
  const items = sourcesList(page).getByRole("listitem");
  await expect(items).toHaveCount(1);
  await expect(button(items.first(), "Entropy basics")).toBeVisible();
  await expect.poll(usage).toEqual({ ...ZERO_USAGE, questions: { today: 1, month: 1 } });
  await context.close();
});

test("E2E-13: a failed multi-course question shows only the plain alert and keeps the box and the picks (service down, then offline)", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const usage = async (): Promise<unknown> => (await ownerSend(request, "GET", USAGE_API)).json;

  await pickCourses(page, "Physics 101", "Chemistry 201");
  await questionBox(page).fill(Q_ENT);
  const expectKept = async (): Promise<void> => {
    await expect(screenAlert(page)).toHaveText(UNAVAILABLE, { timeout: 5000 });
    await expect(questionBox(page)).toHaveValue(Q_ENT);
    await expect(courseTrigger(page)).toHaveAccessibleName(triggerName(2));
    expect(await pickedNames(page)).toEqual(["Physics 101", "Chemistry 201"]);
    await expect(answerRegion(page)).toHaveCount(0);
    expect(await usage()).toEqual(ZERO_USAGE);
  };

  mark(ANSWER_DIR, "down", "1");
  try {
    await askButton(page).click();
    await expectKept();
  } finally {
    unmark(ANSWER_DIR, "down");
  }

  await context.setOffline(true);
  try {
    await askButton(page).click();
    await expectKept();
  } finally {
    await context.setOffline(false);
  }

  await askButton(page).click();
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101, Chemistry 201");
  await expect.poll(usage).toEqual({ ...ZERO_USAGE, questions: { today: 1, month: 1 } });
  await context.close();
});

test("E2E-14: the Study area keeps its single Course choice and the Ask pick is not carried over", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  await seedNote(request, N_HIS);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await pickCourses(page, "Physics 101", "Chemistry 201");
  await button(areasGroup(page), "Study").click();
  const study = page.locator('section[aria-label="Study from your notes"]');
  await expect(study).toBeVisible();
  const group = study.getByRole("group", { name: "Course", exact: true });
  const radios = group.getByRole("radio");
  await expect(radios).toHaveCount(4);
  const names = ["All courses", "Chemistry 201", "History 301", "Physics 101"];
  for (let i = 0; i < names.length; i++) await expect(radios.nth(i), "radio " + i).toHaveAccessibleName(names[i]);
  await expect(group.getByRole("radio", { name: "All courses", exact: true })).toBeChecked();
  await expect(study.getByRole("checkbox")).toHaveCount(0);

  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
  await expect(courseTrigger(page)).toHaveAccessibleName(triggerName(0));
  await expect(pickedList(page)).toHaveCount(0);
  await context.close();
});

test("E2E-15: a long course name wraps inside a 375 px screen in the picker and the picked list, in both themes", async ({ browser, request }) => {
  freshState();
  await seedNote(request, { title: "Neurons", course: LONG, text: "Neurons fire" });
  await seedNote(request, N_PHY);
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await ownerPage(browser, 375, { light: true });
    await openAsk(page, 375);
    await setTheme(page, theme);

    await openCourses(page);
    await courseOption(page, LONG).click();
    await expect(courseOption(page, LONG)).toHaveAttribute("aria-selected", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "page width").toBeLessThanOrEqual(375);

    const optionRow = courseOption(page, LONG);
    const row = pickedList(page).getByRole("listitem").filter({ hasText: LONG });
    await expect(row).toHaveCount(1);
    for (const [name, locator] of [
      ["option", optionRow],
      ["trigger", courseTrigger(page)],
      ["picked row", row],
    ] as [string, Locator][]) {
      const box = await locator.boundingBox();
      expect(box, `${name} has a box`).not.toBeNull();
      const b = box as { x: number; width: number };
      expect(b.x, `${name} left edge`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${name} right edge`).toBeLessThanOrEqual(375);
      const widths = await locator.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
      expect(widths.scroll, `${name} does not overflow`).toBeLessThanOrEqual(widths.client);
    }
    await expect(courseOption(page, "Physics 101")).toHaveAttribute("aria-selected", "false");
    // At 375 px the list opens under the fixed bottom bar, which covers its Done button, so the list is closed by key.
    await page.keyboard.press("Escape");
    await expect(courseOptions(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "page width").toBeLessThanOrEqual(375);
    await expect(row).toContainText(LONG);
    await expect(button(pickedList(page), "Remove " + LONG)).toBeVisible();
    await expect(courseTrigger(page)).toHaveAccessibleName(triggerName(1));
    await expect(pickedList(page)).not.toContainText("Physics 101");
    expect((await page.locator("html").getAttribute("data-theme")) ?? "light").toBe(theme);
    await context.close();
  }
});

test("E2E-16: changing the pick after an answer changes nothing shown, and the pick is kept nowhere", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await pickCourses(page, "Physics 101");
  await typeAndAsk(page, Q_ENT);
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101");
  const before = await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }));

  await pickCourses(page, "Chemistry 201");
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101");
  await expect(answerRegion(page)).toContainText("Entropy measures how spread out energy is");
  await expect(sourcesList(page).getByRole("listitem")).toHaveCount(1);

  await button(askScreen(page), "New chat").click();
  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();
  await expect(lastTurn(page)).toContainText("Asked about: Physics 101, Chemistry 201");
  await expect(sourcesList(page).getByRole("listitem")).toHaveCount(2);

  await button(areasGroup(page), "Notes").click();
  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
  const clean = async (): Promise<void> => {
    await expect(courseTrigger(page)).toBeEnabled();
    await expect(courseTrigger(page)).toHaveAccessibleName(triggerName(0));
    await expect(pickedList(page)).toHaveCount(0);
    await expect(questionBox(page)).toHaveValue("");
    await expect(answerRegion(page)).toHaveCount(0);
  };
  await clean();
  await page.reload();
  await openAsk(page);
  await clean();
  const after = await page.evaluate(() => ({
    local: localStorage.length,
    session: sessionStorage.length,
    text: JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }),
  }));
  expect({ local: after.local, session: after.session }).toEqual(before);
  expect(after.text).not.toContain("Physics 101");
  expect(after.text).not.toContain("Chemistry 201");
  await context.close();
});

test("E2E-17: Enter in the filter never asks, and the dropdown is opened, moved through and set by keyboard with named roles", async ({ browser, request }) => {
  freshState();
  await seedNote(request, N_CHE);
  await seedNote(request, N_PHY);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  const asks = recordAsks(page);

  await expect(courseGroup(page)).toBeVisible();
  await questionBox(page).fill(Q_ENT);
  await courseTrigger(page).focus();
  await page.keyboard.press("Enter");
  await expect(courseOptions(page)).toBeVisible();
  await expect(courseFilter(page)).toBeFocused();
  await courseFilter(page).fill("chem");
  await expect(courseOptions(page).getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  expect(asks()).toHaveLength(0);
  await expect(lastTurn(page)).toHaveCount(0);
  await expect(courseOption(page, "Chemistry 201")).toHaveAttribute("aria-selected", "true");
  await expect(pickedList(page)).toContainText("Chemistry 201");

  await courseFilter(page).fill("");
  await expect(courseOptions(page).getByRole("option")).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(asks()).toHaveLength(0);
  await expect(courseOption(page, "Physics 101")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(courseOption(page, "Physics 101")).toHaveAttribute("aria-selected", "false");

  await page.keyboard.press("Escape");
  await expect(courseOptions(page)).toHaveCount(0);
  await expect(courseTrigger(page)).toBeFocused();
  expect(await pickedNames(page)).toEqual(["Chemistry 201"]);
  expect(asks()).toHaveLength(0);
  await context.close();
});

test("E2E-18: when the notes list cannot be read there is a plain alert and no picker, and reopening reads it again", async ({ browser, request }) => {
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
  await expect(courseGroup(page)).toHaveCount(0);
  await expect(askButton(page)).toBeDisabled();
  expect(asks()).toHaveLength(0);
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);

  await page.unroute(matchApi, failList);
  await button(areasGroup(page), "Notes").click();
  await button(areasGroup(page), "Ask").click();
  await expect(courseGroup(page)).toBeVisible();
  await openCourses(page);
  await expect(courseOption(page, "Physics 101")).toBeVisible();
  await closeCourses(page);
  await expect(screenAlert(page)).toHaveCount(0);
  await context.close();
});

test("E2E-19: with no notes the course button is disabled with no filter and no option, and asking still works", async ({ browser }) => {
  freshState();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await questionBox(page).fill(Q_ENT);
  await expect(courseTrigger(page)).toHaveAccessibleName(triggerName(0));
  await expect(courseTrigger(page)).toBeDisabled();
  await expect(pickedList(page)).toHaveCount(0);
  await expect(courseFilter(page)).toHaveCount(0);
  await expect(courseOptions(page)).toHaveCount(0);
  await expect(askButton(page)).toBeEnabled();

  await askButton(page).click();
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(screenAlert(page)).toHaveCount(0);
  expect(embedLines()).toHaveLength(1);
  expect(answerLines()).toHaveLength(0);
  await context.close();
});

test("E2E-20: the rules, the browser store and the screen hold the several-course shape, with no storage, no outside name and no key in the build", () => {
  const read = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const rules = read("src/lib/admin/ask.ts");
  const client = read("src/lib/admin/askClient.ts");
  const store = read("src/lib/server/askStore.ts");
  const panel = askPanelSource();

  for (const text of [
    "export function checkCourses",
    "export function checkCourse",
    "export function askedAboutLine",
    "export function courseEmptyMessage",
    " has no notes now. Choose another course.",
    " have no notes now. Choose other courses.",
    "Asked about: ",
  ]) {
    expect(rules, `ask.ts contains ${text}`).toContain(text);
  }
  for (const text of ["fetch(", "console.", "process.env", "server-only"]) {
    expect(rules, `ask.ts does not contain ${text}`).not.toContain(text);
  }

  for (const text of ["courses", "fetch(", "/api/admin/study-notes/ask/"]) {
    expect(client, `askClient.ts contains ${text}`).toContain(text);
  }

  expect(store.startsWith('import "server-only";'), "askStore.ts starts with the server-only import").toBe(true);
  for (const text of ["checkCourses(", "checkCourse(", "courseKey(", "noteIds", "course-empty"]) {
    expect(store, `askStore.ts contains ${text}`).toContain(text);
  }
  const readAt = store.indexOf("await readNoteSummaries(");
  const embedAt = store.indexOf("await embedQuestion(");
  expect(readAt, "askStore.ts reads the note summaries").toBeGreaterThanOrEqual(0);
  expect(embedAt, "askStore.ts embeds the question").toBeGreaterThanOrEqual(0);
  expect(readAt, "the note summaries are read before the question is embedded").toBeLessThan(embedAt);
  expect(store.split("await recordUse(").length - 1, "askStore.ts has exactly one await recordUse(").toBe(1);

  for (const text of [
    'role="listbox"',
    'role="option"',
    "aria-multiselectable",
    "createHttpNotesStore",
    "groupNotes",
    "askedAboutLine",
    "courseEmptyMessage",
    "onOpenPost",
    "Filter courses",
    "Picked courses",
    "Clear",
  ]) {
    expect(panel, `AskPanel.tsx contains ${text}`).toContain(text);
  }
  for (const text of [
    "<select",
    "<fieldset",
    "<legend",
    'type="checkbox"',
    'type="radio"',
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "document.cookie",
    "console.",
    "lib/server",
    "fetch(",
    "maxLength",
    "dangerouslySetInnerHTML",
    "rgb(",
    "hsl(",
    "dark:",
  ]) {
    for (const part of askPanelFiles()) expect(part.text, `${part.file} does not contain ${text}`).not.toContain(text);
  }
  for (const part of askPanelFiles()) expect(part.text, `${part.file} holds no hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);

  const pkg = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  for (const name of names) {
    expect(/combobox|downshift|headlessui|radix|react-aria|react-select|cmdk|autocomplete/i.test(name), `${name} is not a picker package`).toBe(false);
  }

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
    for (const needle of ["ANTHROPIC_API_KEY", "api.anthropic.com"]) {
      expect(content.includes(needle), `${file} does not contain ${needle}`).toBe(false);
    }
  }
});

test("E2E-21: the standing docs describe the optional courses and keep their rules", () => {
  const read = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const claude = read("CLAUDE.md");
  const reference = read("Reference.md");

  const askRow = claude.split("\n").filter((line) => line.includes("/api/admin/study-notes/ask/") && line.includes("src/app/api/admin/study-notes/ask/route.ts"));
  expect(askRow.length, "CLAUDE.md has a line holding the ask address and its route file").toBeGreaterThan(0);
  expect(
    askRow.some((line) => line.includes("optional courses") && line.includes("never stored") && line.includes("no blog post")),
    "that line contains optional courses, never stored and no blog post",
  ).toBe(true);
  expect(claude).toContain("The site reads twelve settings by name");

  for (const text of ["courses", "course-empty", "noteIds", "Asked about"]) {
    expect(reference, `Reference.md contains ${text}`).toContain(text);
  }
  expect(reference, "the radio-button description is gone").not.toContain("Course choice above the question box (radio buttons");

  const banned = ["prerendered", "at build time", "five settings", "four settings"];
  const settingValue = /(AUTH_SECRET|AUTH_GOOGLE_ID|AUTH_GOOGLE_SECRET|ADMIN_EMAIL|POSTGRES_URL|SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|DEEPINFRA_API_KEY|ANTHROPIC_API_KEY)=\S/;
  for (const [name, text] of [
    ["CLAUDE.md", claude],
    ["Reference.md", reference],
  ] as const) {
    for (const phrase of banned) expect(text, `${name} does not contain ${phrase}`).not.toContain(phrase);
    for (const line of text.split("\n")) expect(settingValue.test(line), `${name} has no setting valued on the line: ${line.slice(0, 80)}`).toBe(false);
  }
});
