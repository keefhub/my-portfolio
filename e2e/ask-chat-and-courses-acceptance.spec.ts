import fs from "node:fs";
import path from "node:path";
import { askPanelFiles } from "./support/askPanelSource";
import * as cp from "./support/coursePicker";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Acceptance of docs/requirements/ask-chat-and-courses-intent.md. The tests share one stand-in database file, one
// stand-in search directory and one stand-in answer directory, so every test starts with freshState() and leaves no
// marker or flag behind. Run this file in its own command, after a build.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const USAGE_FILE = DB_FILE + ".usage.json";

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const ASK_API = "/api/admin/study-notes/ask/";
const USAGE_API = "/api/admin/study-notes/usage/";
const POSTS_API = "/api/admin/blog-posts/";
const CHATS = "/api/admin/study-notes/chats/";
const PANEL = "/bright-warm-greenhouse/";

type NoteContent = { title: string; course: string; text: string };
const N_PHY: NoteContent = { title: "Entropy basics", course: "Physics 101", text: "Entropy measures how spread out energy is" };
const N_CHE: NoteContent = { title: "Entropy in reactions", course: "Chemistry 201", text: "Entropy changes when a reaction releases heat" };
const N_HIS: NoteContent = { title: "Entropy named", course: "History 301", text: "Entropy was named by Clausius in 1865" };
const N_KIN: NoteContent = { title: "Kinematics", course: "Physics 101", text: "Velocity is displacement divided by time" };
const N_TIT: NoteContent = { title: "Titration", course: "Chemistry 201", text: "A titration finds the concentration of an acid" };
const POST_SLUG = "entropy-in-engines";
const POST_TITLE = "Entropy in engines";
const POST_BODY = "Entropy limits how well an engine turns heat into work";
const BUILT_PHY = "From your notes: " + N_PHY.text;
const BUILT_TIT = "From your notes: " + N_TIT.text;
const BUILT_POST = "From your notes: " + POST_BODY;
const Q_ENT = "What is entropy?";
const Q_TIT = "What is a titration?";
const Q_ENG = "What limits how well an engine turns heat into work?";
const Q_SIMPLE = "Explain that more simply";
const Q_MORE = "Give me one more example";
const NOT_COVERED = "Your notes do not cover this question.";
const UNFINISHED = "The answer could not be finished. Your notes are saved.";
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
  if (DB_FILE !== "") fs.rmSync(DB_FILE, { force: true });
  if (DB_FILE !== "") fs.rmSync(USAGE_FILE, { force: true });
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
function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function dbUnset(key: string): void {
  const content = readDbFile();
  delete content[key];
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
// Leave no stand-in marker, flag or count behind for the next spec.
test.afterEach(() => {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) if (dir !== "") for (const name of MARKERS) unmark(dir, name);
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) for (const key of ["chatsUnreachable", "usageNow"]) dbUnset(key);
  if (DB_FILE !== "") fs.rmSync(USAGE_FILE, { force: true });
});

function linesOf(file: string): unknown[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
}
const embedLines = (): { input: string[] }[] => linesOf(path.join(EMBED_DIR, "received.jsonl")) as { input: string[] }[];
type AnswerBody = { messages: { role: string; content: string }[]; stream?: boolean } & Record<string, unknown>;
const answerLines = (): { body: AnswerBody }[] => linesOf(path.join(ANSWER_DIR, "received.jsonl")) as { body: AnswerBody }[];
function forget(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) fs.rmSync(path.join(dir, "received.jsonl"), { force: true });
}
const readLogs = (): string =>
  [EMBED_DIR, ANSWER_DIR]
    .map((dir) => path.join(dir, "received.jsonl"))
    .map((file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""))
    .join("\n");

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown, raw?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  if (data !== undefined || raw !== undefined) headers["content-type"] = "application/json";
  const body = raw !== undefined ? raw : data === undefined ? undefined : JSON.stringify(data);
  const res = await request.fetch(url, { method, headers, data: body, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json, headers: res.headers() };
}
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await ownerCookie(), method, url, data);
const ask = (request: APIRequestContext, body: Record<string, unknown>): Promise<Reply> => ownerSend(request, "POST", ASK_API, body);

async function seedNote(request: APIRequestContext, note: NoteContent): Promise<string> {
  const saved = await ownerSend(request, "POST", API, { note });
  expect(saved.status, "note save status").toBe(200);
  const id = (saved.json as { id: string }).id;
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
async function saveChat(request: APIRequestContext, turn: unknown, chatId?: string): Promise<string> {
  const saved = await ownerSend(request, "POST", CHATS, chatId === undefined ? { turn } : { chatId, turn });
  expect(saved.status, "chat save status").toBe(200);
  return (saved.json as { id: string }).id;
}
type SavedTurn = { question: string; courses: string[]; status: string; answer?: string; sources?: Record<string, unknown>[] };
async function chatOf(request: APIRequestContext, id: string): Promise<{ id: string; title: string; turns: SavedTurn[] }> {
  const res = await ownerSend(request, "GET", CHATS + "?id=" + id);
  expect(res.status, "chat read status").toBe(200);
  return (res.json as { chat: { id: string; title: string; turns: SavedTurn[] } }).chat;
}
const listChats = async (request: APIRequestContext): Promise<{ id: string; title: string }[]> =>
  ((await ownerSend(request, "GET", CHATS)).json as { chats: { id: string; title: string }[] }).chats;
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

// ---- the screen ----------------------------------------------------------------------------------------------------
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const questionBox = (page: Page): Locator => askScreen(page).getByRole("textbox", { name: "Your question", exact: true });
const askButton = (page: Page): Locator => button(askScreen(page), "Ask");
const newChatButton = (page: Page): Locator => button(askScreen(page), "New chat");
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

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function contextWith(browser: Browser, cookie: string | null, width = 1280, light = false): Promise<BrowserContext> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 }, colorScheme: light ? "light" : undefined });
  if (cookie !== null) {
    const [name, ...rest] = cookie.split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
  }
  return context;
}
async function ownerPage(browser: Browser, width = 1280, light = false): Promise<{ context: BrowserContext; page: Page }> {
  const context = await contextWith(browser, await ownerCookie(), width, light);
  const page = await context.newPage();
  if (light) {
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
async function waitIdle(page: Page): Promise<void> {
  await expect(writingRegion(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(questionBox(page)).toBeEnabled({ timeout: 15_000 });
}
/** Ask one question and wait until the chat holds `count` turns and the screen is idle (the turn is then saved). */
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

const root = process.cwd();
const read = (file: string): string => fs.readFileSync(path.join(root, file), "utf8");
/** The commit before the first slice of this goal, so a diff shows what the whole goal changed. */
function goalBase(): string {
  const first = execFileSync("git", ["log", "--format=%H", "--grep=ask-several-courses", "--reverse"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .find((line) => line !== "");
  expect(first, "the first commit of the goal is in the history").toBeTruthy();
  return execFileSync("git", ["rev-parse", (first as string) + "^"], { cwd: root, encoding: "utf8" }).trim();
}
const git = (...args: string[]): string => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

// ======================================================================================================================
// Definition of done (§6)
// ======================================================================================================================

test("E2E-ACC-01: I type to filter the course list, pick two courses and ask; the answer and every source come from those courses only (§6.1)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  await seedNote(request, N_HIS);
  await seedPost(request);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await cp.openCourses(askScreen(page));
  await cp.courseFilter(askScreen(page)).fill("chem");
  await expect(cp.courseOptions(askScreen(page)).getByRole("option")).toHaveCount(1);
  await cp.courseOption(askScreen(page), "Chemistry 201").click();
  await cp.courseFilter(askScreen(page)).fill("PHYS");
  await expect(cp.courseOptions(askScreen(page)).getByRole("option")).toHaveCount(1);
  await cp.courseOption(askScreen(page), "Physics 101").click();
  await cp.courseFilter(askScreen(page)).fill("");
  await expect(cp.courseOptions(askScreen(page)).getByRole("option")).toHaveCount(3);
  await cp.closeCourses(askScreen(page));
  await expect(cp.pickedList(askScreen(page)).getByRole("listitem")).toHaveCount(2);

  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();
  await expect(answerRegion(chatItems(page).first())).toBeVisible({ timeout: 15_000 });
  await waitIdle(page);
  const item = chatItems(page).first();
  await expect(item).toContainText("Asked about: Chemistry 201, Physics 101");
  const sources = sourcesListIn(item).getByRole("listitem");
  await expect(sources).toHaveCount(2);
  await expect(button(sourcesListIn(item), "Entropy basics")).toBeVisible();
  await expect(button(sourcesListIn(item), "Entropy in reactions")).toBeVisible();
  for (const other of ["Entropy named", POST_TITLE, "Post: ", "Clausius"]) await expect(askScreen(page)).not.toContainText(other);
  await context.close();
});

test("E2E-ACC-02: with courses picked, a question only a blog post or an unpicked course can answer gets the not-covered reply (§6.2)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_KIN);
  await seedNote(request, N_TIT);
  await seedNote(request, N_HIS);
  await seedPost(request);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await cp.pickCourses(askScreen(page), "Physics 101", "Chemistry 201");
  // A pick whose notes the search finds nothing in goes to the answer service with that course's notes; it decides.
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  await questionBox(page).fill(Q_ENG);
  await askButton(page).click();
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(askScreen(page)).not.toContainText(POST_TITLE);
  await expect(askScreen(page)).not.toContainText("Entropy limits how well");

  await newChatButton(page).click();
  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(askScreen(page)).not.toContainText("Entropy named");
  await expect(askScreen(page)).not.toContainText("Clausius");
  await expect(sourcesListIn(askScreen(page))).toHaveCount(0);
  await context.close();
});

test("E2E-ACC-03: with no course picked, a question is still answered from any note or blog post (§6.3)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_KIN);
  await seedPost(request);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await expect(cp.courseTrigger(askScreen(page))).toHaveAccessibleName("Courses: All courses");
  await expect(cp.pickedList(askScreen(page))).toHaveCount(0);

  await askAndWait(page, Q_ENG, 1);
  const post = chatItems(page).nth(0);
  await expect(answerRegion(post)).toContainText(BUILT_POST);
  await expect(post).toContainText("Asked about: All courses");
  const postItem = sourcesListIn(post).getByRole("listitem").filter({ has: button(page, POST_TITLE) });
  await expect(postItem).toHaveCount(1);
  await expect(postItem).toContainText("Post: Published");

  await newChatButton(page).click();
  await askAndWait(page, "What is the definition of velocity?", 1);
  await expect(answerRegion(chatItems(page).nth(0))).toContainText("Velocity is displacement divided by time");
  await expect(button(sourcesListIn(chatItems(page).nth(0)), "Kinematics")).toBeVisible();
  await context.close();
});

test("E2E-ACC-04: a follow-up that does not restate the topic is answered in the same conversation, below the first (§6.4)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_TIT);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await askAndWait(page, Q_ENT, 1);
  forget();
  await askAndWait(page, Q_SIMPLE, 2);

  await expect(chatItems(page).nth(0)).toContainText(Q_ENT);
  await expect(chatItems(page).nth(1)).toContainText(Q_SIMPLE);
  // The vague follow-up found the right note because the earlier question travelled with it.
  await expect(answerRegion(chatItems(page).nth(1))).toContainText(BUILT_PHY);
  await expect(button(sourcesListIn(chatItems(page).nth(1)), "Entropy basics")).toBeVisible();
  await expect(chatItems(page).nth(1)).not.toContainText("Titration");
  const sent = answerLines();
  const messages = sent[sent.length - 1].body.messages;
  expect(messages[0]).toEqual({ role: "user", content: Q_ENT });
  expect(messages[1]).toEqual({ role: "assistant", content: BUILT_PHY });
  expect(embedLines()[0].input).toEqual([PREFIXED(Q_ENT + "\n" + Q_SIMPLE)]);
  await context.close();
});

test("E2E-ACC-05: an answer is typed out while it is written and its sources appear only when it finishes (§6.5)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  const FULL = "Entropy measures spread and always rises over time.";
  mark(ANSWER_DIR, "reply-text", FULL);
  mark(ANSWER_DIR, "chunk-ms", "250");
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();

  type Sample = { done: boolean; writing: string | null; sources: boolean };
  const samples: Sample[] = [];
  const deadline = Date.now() + 20_000;
  for (;;) {
    const sample = await page.evaluate((): Sample => {
      const screen = document.querySelector('section[aria-label="Ask your notes"]');
      const writing = screen?.querySelector('[role="region"][aria-label="Reply being written"]') ?? null;
      const done = screen?.querySelector('[role="region"][aria-label="Answer"]') != null;
      return { done, writing: writing ? (writing.textContent ?? "") : null, sources: screen?.querySelector('[aria-label="Sources"]') != null };
    });
    if (sample.done) break;
    samples.push(sample);
    expect(Date.now(), "the answer finished in time").toBeLessThan(deadline);
    await page.waitForTimeout(100);
  }
  const texts = samples.map((s) => s.writing).filter((t): t is string => t !== null && t.trim() !== "");
  expect(new Set(texts).size, "two or more different partial texts were seen").toBeGreaterThanOrEqual(2);
  for (const text of texts) {
    expect(FULL.startsWith(text), `"${text}" is the start of the answer`).toBe(true);
    expect(text.length).toBeLessThan(FULL.length);
  }
  for (const sample of samples) expect(sample.sources, "no sources while it is being written").toBe(false);
  await expect(answerRegion(chatItems(page).first())).toContainText(FULL);
  await expect(button(sourcesListIn(chatItems(page).first()), "Entropy basics")).toBeVisible({ timeout: 10_000 });
  await context.close();
});

test("E2E-ACC-06: a new conversation starts empty, and its first question carries nothing from the previous one (§6.6)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_TIT);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await askAndWait(page, Q_ENT, 1);
  await askAndWait(page, Q_SIMPLE, 2);
  forget();

  await newChatButton(page).click();
  await expect(chatItems(page)).toHaveCount(0);
  await askAndWait(page, Q_TIT, 1);
  await expect(chatItems(page).nth(0)).toContainText(BUILT_TIT);
  expect(embedLines().map((l) => l.input)).toEqual([[PREFIXED(Q_TIT)]]);
  const sent = answerLines();
  expect(sent).toHaveLength(1);
  expect(sent[0].body.messages).toHaveLength(1);
  expect(JSON.stringify(sent[0].body.messages).toLowerCase()).not.toContain("entropy");
  const chats = await listChats(request);
  expect(chats.map((c) => c.title).sort()).toEqual([Q_ENT, Q_TIT].sort());
  await context.close();
});

test("E2E-ACC-07: after the panel is closed and reopened, my past conversations are listed, open with every turn and sources, and continue (§6.7)", async ({ browser, request }) => {
  test.setTimeout(120_000);
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_TIT);
  const first = await ownerPage(browser);
  await openAsk(first.page);
  await askAndWait(first.page, Q_ENT, 1);
  await askAndWait(first.page, Q_SIMPLE, 2);
  await newChatButton(first.page).click();
  await askAndWait(first.page, Q_TIT, 1);
  await first.context.close();

  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await expect(chatItems(page)).toHaveCount(0);
  await pastButton(page).click();
  await expect(pastList(page).getByRole("listitem")).toHaveCount(2);
  const names = await pastList(page).getByRole("listitem").getByRole("button").first().innerText();
  expect(names).toContain(Q_TIT);
  await button(pastList(page), Q_ENT).click();
  await expect(chatItems(page)).toHaveCount(2);
  await expect(chatItems(page).nth(0)).toContainText(Q_ENT);
  await expect(chatItems(page).nth(1)).toContainText(Q_SIMPLE);
  for (const i of [0, 1]) {
    await expect(answerRegion(chatItems(page).nth(i))).toContainText(BUILT_PHY);
    await expect(button(sourcesListIn(chatItems(page).nth(i)), "Entropy basics")).toBeVisible();
  }
  forget();
  await askAndWait(page, Q_MORE, 3);
  await expect(chatItems(page).nth(2)).toContainText(Q_MORE);
  const sent = answerLines();
  expect(sent[sent.length - 1].body.messages.slice(0, 4).map((m) => m.content)).toEqual([Q_ENT, BUILT_PHY, Q_SIMPLE, BUILT_PHY]);
  expect(JSON.stringify(sent)).not.toContain("titration");

  await page.reload();
  await openAsk(page);
  await openChatByName(page, Q_ENT);
  await expect(chatItems(page)).toHaveCount(3);
  await expect(chatItems(page).nth(2)).toContainText(Q_MORE);
  await context.close();
});

test("E2E-ACC-08: I delete a conversation after confirming, and it leaves the list and cannot be opened again (§6.8)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_TIT);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await askAndWait(page, Q_ENT, 1);
  await newChatButton(page).click();
  await askAndWait(page, Q_TIT, 1);
  const id = (await listChats(request)).find((c) => c.title === Q_ENT)?.id as string;
  expect(id).toBeTruthy();

  await pastButton(page).click();
  await button(pastRow(page, Q_ENT), "Delete").click();
  await expect(confirmGroup(pastRow(page, Q_ENT))).toContainText("This cannot be undone.");
  await button(confirmGroup(pastRow(page, Q_ENT)), "Cancel").click();
  await expect(pastRow(page, Q_ENT)).toHaveCount(1);
  expect((await ownerSend(request, "GET", CHATS + "?id=" + id)).status, "cancel deletes nothing").toBe(200);
  await button(pastRow(page, Q_ENT), "Delete").click();
  await button(confirmGroup(pastRow(page, Q_ENT)), "Confirm delete").click();
  await expect(button(pastList(page), Q_ENT)).toHaveCount(0);
  await expect(button(pastList(page), Q_TIT)).toBeVisible();

  expect((await ownerSend(request, "GET", CHATS + "?id=" + id)).status).toBe(404);
  await page.reload();
  await openAsk(page);
  await pastButton(page).click();
  await expect(button(pastList(page), Q_ENT)).toHaveCount(0);
  await expect(askScreen(page)).not.toContainText(Q_ENT);
  expect((await listChats(request)).map((c) => c.title)).toEqual([Q_TIT]);
  await context.close();
});

test("E2E-ACC-09: when the answer service fails partway I see a plain message, no partial answer is saved and the earlier turns stay (§6.9)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await askAndWait(page, Q_ENT, 1);
  const before = await listChats(request);
  expect(before).toHaveLength(1);

  mark(ANSWER_DIR, "reply-text", "One two three four five six");
  mark(ANSWER_DIR, "chunk-ms", "700");
  mark(ANSWER_DIR, "cut-after", "2");
  await questionBox(page).fill(Q_SIMPLE);
  await askButton(page).click();
  await expect(screenAlert(page).first()).toHaveText(UNFINISHED, { timeout: 20_000 });
  for (const name of ["reply-text", "chunk-ms", "cut-after"]) unmark(ANSWER_DIR, name);
  await expect(chatItems(page)).toHaveCount(1);
  await expect(chatItems(page).nth(0)).toContainText(BUILT_PHY);
  await expect(askScreen(page)).not.toContainText("One t");
  await expect(questionBox(page)).toHaveValue(Q_SIMPLE);

  const chat = await chatOf(request, before[0].id);
  expect(chat.turns).toHaveLength(1);
  expect(JSON.stringify(readDbFile())).not.toContain("One t");
  await page.reload();
  await openAsk(page);
  await openChatByName(page, Q_ENT);
  await expect(chatItems(page)).toHaveCount(1);
  await expect(askScreen(page)).not.toContainText("One t");

  // The question can be asked again and is then saved in full.
  await questionBox(page).fill(Q_SIMPLE);
  await askButton(page).click();
  await expect(chatItems(page)).toHaveCount(2, { timeout: 15_000 });
  await waitIdle(page);
  expect((await chatOf(request, before[0].id)).turns).toHaveLength(2);
  await context.close();
});

test("E2E-ACC-10: each answered question, follow-ups included, adds one to the day's question count, and a failed one adds none (§6.10)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_TIT);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await expect(usageFigure(page, "Questions today (UTC): 0")).toBeVisible();
  await askAndWait(page, Q_ENT, 1);
  await expect(usageFigure(page, "Questions today (UTC): 1")).toBeVisible({ timeout: 10_000 });
  await askAndWait(page, Q_SIMPLE, 2);
  await expect(usageFigure(page, "Questions today (UTC): 2")).toBeVisible({ timeout: 10_000 });
  await newChatButton(page).click();
  await askAndWait(page, Q_TIT, 1);
  await expect(usageFigure(page, "Questions today (UTC): 3")).toBeVisible({ timeout: 10_000 });
  expect(await questionsToday(request)).toBe(3);

  mark(ANSWER_DIR, "down", "1");
  await questionBox(page).fill(Q_ENT);
  await askButton(page).click();
  await expect(screenAlert(page).first()).toBeVisible({ timeout: 15_000 });
  unmark(ANSWER_DIR, "down");
  expect(await questionsToday(request)).toBe(3);
  await context.close();
});

test("E2E-ACC-11: signed out, or signed in with another Google account, the panel shows no conversation and every conversation request is refused (§6.11)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const id = await seedNote(request, N_PHY);
  const A = await saveChat(request, { question: Q_ENT, courses: [], status: "answered", answer: BUILT_PHY, sources: [{ id, title: "Entropy basics", course: "Physics 101" }] });
  forget();

  for (const cookie of [null, await otherCookie()]) {
    const context = await contextWith(browser, cookie);
    const page = await context.newPage();
    const answers: { url: string; status: number }[] = [];
    page.on("response", (res) => {
      if (new URL(res.url()).pathname.startsWith("/api/admin/")) answers.push({ url: res.url(), status: res.status() });
    });
    await page.goto(PANEL);
    await page.waitForLoadState("networkidle");
    const body = (await page.locator("body").innerText()).toLowerCase();
    for (const needle of [Q_ENT.toLowerCase(), "from your notes", "past chats", "ask your notes"]) expect(body).not.toContain(needle);
    for (const a of answers) expect(a.status, a.url).not.toBe(200);
    // The same account calls the routes from the page's own origin.
    for (const [method, url] of [["GET", CHATS], ["GET", CHATS + "?id=" + A], ["DELETE", CHATS + "?id=" + A]] as const) {
      const res = await send(request, cookie, method, url);
      expect([401, 403], method + " " + url).toContain(res.status);
      expect(res.text.toLowerCase()).not.toContain("entropy");
    }
    await context.close();
  }
  expect((await chatOf(request, A)).turns).toHaveLength(1);
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
});

test("E2E-ACC-12: the Study area still offers one course choice and stores nothing, and the public site, blog, feeds and sitemap still load as before (§6.12)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_TIT);
  await seedPost(request);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await button(areasGroup(page), "Study").click();
  const study = page.locator('section[aria-label="Study from your notes"]');
  const summary = page.locator('section[aria-label="Summarise from your notes"]');
  await expect(study).toBeVisible();
  const group = study.getByRole("group", { name: "Course", exact: true });
  await expect(group.getByRole("radio")).toHaveCount(3);
  await expect(group.getByRole("radio", { name: "All courses", exact: true })).toBeChecked();
  await expect(study.getByRole("checkbox")).toHaveCount(0);
  await expect(study.getByRole("textbox", { name: "Filter courses", exact: true })).toHaveCount(0);
  await group.getByRole("radio", { name: "Physics 101", exact: true }).click();
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ items: [{ prompt: "QUIZMARK-1", answer: "QUIZMARK-2", source: 1 }] }));
  await button(study, "Generate").click();
  await expect(study.getByRole("list", { name: "Quiz questions", exact: true })).toContainText("QUIZMARK-1", { timeout: 15_000 });
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ summary: "SUMMARYMARK-3", sources: [1] }));
  await button(summary, "Summarise").click();
  await expect(summary.getByRole("article", { name: "Summary", exact: true })).toContainText("SUMMARYMARK-3", { timeout: 15_000 });
  await context.close();

  const stored = JSON.stringify(readDbFile()) + (fs.existsSync(USAGE_FILE) ? fs.readFileSync(USAGE_FILE, "utf8") : "");
  expect(stored).not.toContain("QUIZMARK");
  expect(stored).not.toContain("SUMMARYMARK");
  expect(await listChats(request)).toEqual([]);

  for (const url of ["/", "/blog/", "/blog/" + POST_SLUG + "/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const res = await send(request, null, "GET", url);
    expect(res.status, url).toBe(200);
  }
  expect((await send(request, null, "GET", "/blog/no-such-post/")).status).toBe(404);
  expect((await send(request, null, "GET", "/rss.xml")).text).toContain("<rss");
  expect((await send(request, null, "GET", "/sitemap.xml")).text).toContain("<urlset");
});

// ======================================================================================================================
// Hard constraints (§5)
// ======================================================================================================================

test("E2E-ACC-13: a signed-out request or another account's is refused before anything is read, stored or sent, for every chat and ask call (§5.1)", async ({ request }) => {
  freshState();
  const id = await seedNote(request, N_PHY);
  const A = await saveChat(request, { question: Q_ENT, courses: [], status: "answered", answer: BUILT_PHY, sources: [{ id, title: "Entropy basics", course: "Physics 101" }] });
  const dbBefore = fs.readFileSync(DB_FILE);
  forget();
  const turn = { question: "Intruder question", courses: [], status: "not-covered" };

  for (const [cookie, status, error] of [[null, 401, "not-signed-in"], [await otherCookie(), 403, "not-allowed"]] as const) {
    const calls: Reply[] = [
      await send(request, cookie, "GET", CHATS),
      await send(request, cookie, "GET", CHATS + "?id=" + A),
      await send(request, cookie, "POST", CHATS, { turn }),
      await send(request, cookie, "POST", CHATS, { chatId: A, turn }),
      await send(request, cookie, "POST", CHATS, undefined, "{"),
      await send(request, cookie, "DELETE", CHATS + "?id=" + A),
      await send(request, cookie, "POST", ASK_API, { question: Q_SIMPLE, chatId: A }),
      await send(request, cookie, "POST", ASK_API, { question: Q_SIMPLE, chatId: A, stream: true }),
      await send(request, cookie, "POST", ASK_API, { question: Q_ENT, courses: ["Physics 101"], stream: true }),
    ];
    for (const reply of calls) {
      expect(reply.status).toBe(status);
      expect(reply.json).toEqual({ error });
      expect((reply.headers["content-type"] ?? "").startsWith("application/json")).toBe(true);
      const lower = reply.text.toLowerCase();
      for (const word of ["entropy", "what is", "from your notes", "intruder"]) expect(lower).not.toContain(word);
    }
  }
  expect(fs.readFileSync(DB_FILE).equals(dbBefore), "the database is untouched").toBe(true);
  expect(fs.existsSync(USAGE_FILE), "nothing was counted").toBe(false);
  expect(embedLines(), "nothing went to the search service").toEqual([]);
  expect(answerLines(), "nothing went to the answer service").toEqual([]);
  expect((await chatOf(request, A)).turns).toHaveLength(1);
});

test("E2E-ACC-14: no saved question, answer or title is reachable from any public page, address, feed or sitemap (§5.2)", async ({ request }) => {
  freshState();
  const id = await seedNote(request, N_PHY);
  await seedPost(request);
  const TITLE = "SECRETCHAT What is entropy for my exam?";
  const A = await saveChat(request, { question: TITLE, courses: ["Physics 101"], status: "answered", answer: "SECRETANSWER " + BUILT_PHY, sources: [{ id, title: "Entropy basics", course: "Physics 101" }] });
  for (const url of ["/", "/blog/", "/blog/" + POST_SLUG + "/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const res = await send(request, null, "GET", url);
    expect(res.status, url).toBe(200);
    for (const needle of ["SECRETCHAT", "SECRETANSWER", A, "ask_chats", "Past chats", CHATS]) expect(res.text, url + " holds no " + needle).not.toContain(needle);
  }
  for (const url of ["/chats/", "/chats/" + A + "/", "/ask/" + A + "/", "/conversations/" + A + "/", "/blog/" + A + "/", "/api/chats/", "/api/chats/" + A + "/"]) {
    const res = await send(request, null, "GET", url);
    expect(res.status, url).toBe(404);
    expect(res.text, url).not.toContain("SECRETCHAT");
  }
  // The two routes a visitor could reach under the admin tree answer the signed-out visitor with a refusal or the published posts only.
  const published = await send(request, null, "GET", "/api/admin/blog-posts/published/");
  expect(published.text).not.toContain("SECRETCHAT");
  const signedOut = await send(request, null, "GET", CHATS + "?id=" + A);
  expect(signedOut.status).toBe(401);
  expect(signedOut.text).not.toContain("SECRETCHAT");
});

test("E2E-ACC-15: a question and answer that finished on screen are saved in full and in order, and reopening shows exactly them with their sources (§5.3)", async ({ browser, request }) => {
  test.setTimeout(120_000);
  freshState();
  const idP = await seedNote(request, N_PHY);
  const idC = await seedNote(request, N_CHE);
  const first = await ownerPage(browser);
  await openAsk(first.page);
  const scope = askScreen(first.page);
  await cp.pickCourses(scope, "Physics 101");
  await askAndWait(first.page, Q_ENT, 1);
  await cp.unpickCourse(scope, "Physics 101");
  await cp.pickCourses(scope, "Chemistry 201");
  await askAndWait(first.page, "What happens to entropy in a reaction?", 2);
  await cp.unpickCourse(scope, "Chemistry 201");
  await askAndWait(first.page, Q_SIMPLE, 3);
  const onScreen = [] as string[];
  for (const i of [0, 1, 2]) onScreen.push(await chatItems(first.page).nth(i).innerText());
  await first.context.close();

  const [saved] = await listChats(request);
  const chat = await chatOf(request, saved.id);
  expect(chat.turns.map((t) => t.question)).toEqual([Q_ENT, "What happens to entropy in a reaction?", Q_SIMPLE]);
  expect(chat.turns.map((t) => t.status)).toEqual(["answered", "answered", "answered"]);
  expect(chat.turns[0].courses).toEqual(["Physics 101"]);
  expect(chat.turns[1].courses).toEqual(["Chemistry 201"]);
  expect(chat.turns[2].courses).toEqual([]);
  expect(chat.turns[0].answer).toBe(BUILT_PHY);
  expect(chat.turns[0].sources).toEqual([{ id: idP, title: "Entropy basics", course: "Physics 101", available: true }]);
  expect(chat.turns[1].answer).toBe("From your notes: " + N_CHE.text);
  expect(chat.turns[1].sources).toEqual([{ id: idC, title: "Entropy in reactions", course: "Chemistry 201", available: true }]);
  expect(chat.turns[2].answer).toContain("From your notes: ");
  expect((chat.turns[2].sources ?? []).length).toBeGreaterThan(0);

  const second = await ownerPage(browser);
  await openAsk(second.page);
  await openChatByName(second.page, Q_ENT);
  await expect(chatItems(second.page)).toHaveCount(3);
  for (const i of [0, 1, 2]) expect(await chatItems(second.page).nth(i).innerText(), "turn " + (i + 1)).toBe(onScreen[i]);
  await second.context.close();
});

test("E2E-ACC-16: an answer cut off or failed partway is never saved or counted as finished, and the question can be asked again (§5.4)", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  forget();
  mark(ANSWER_DIR, "reply-text", "One two three four five six");
  mark(ANSWER_DIR, "cut-after", "2");
  const cut = await ask(request, { question: Q_ENT, stream: true });
  expect(cut.status).toBe(200);
  const lines = linesOfReply(cut.text);
  expect(lines[lines.length - 1]).toEqual({ type: "error", error: "unavailable" });
  expect(lines.some((line) => line.type === "done")).toBe(false);
  unmark(ANSWER_DIR, "cut-after");
  unmark(ANSWER_DIR, "reply-text");

  mark(ANSWER_DIR, "stop-reason", "max_tokens");
  const truncated = await ask(request, { question: Q_ENT, stream: true });
  expect(linesOfReply(truncated.text).some((line) => line.type === "done")).toBe(false);
  unmark(ANSWER_DIR, "stop-reason");

  mark(ANSWER_DIR, "down", "1");
  const down = await ask(request, { question: Q_ENT, stream: true });
  expect(linesOfReply(down.text)).toEqual([{ type: "error", error: "unavailable" }]);
  const plain = await ask(request, { question: Q_ENT });
  expect(plain.status).toBeGreaterThanOrEqual(500);
  unmark(ANSWER_DIR, "down");

  expect(await listChats(request), "no conversation was saved by a failed answer").toEqual([]);
  expect(JSON.stringify(readDbFile())).not.toContain("One t");
  expect(await questionsToday(request), "no failed answer was counted").toBe(0);
  const again = await ask(request, { question: Q_ENT, stream: true });
  const againLines = linesOfReply(again.text);
  expect(againLines[againLines.length - 1]).toEqual(expect.objectContaining({ type: "done", status: "answered" }));
  expect(await questionsToday(request)).toBe(1);
});

test("E2E-ACC-17: with courses picked, an answer uses only notes of those courses and no blog post, and every source it lists belongs to a picked course (§5.5)", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  await seedNote(request, N_CHE);
  await seedNote(request, N_HIS);
  await seedPost(request);
  forget();

  const one = await ask(request, { question: Q_ENT, courses: ["Chemistry 201"] });
  const oneJson = one.json as { status: string; answer: string; sources: Record<string, unknown>[] };
  expect(oneJson.status).toBe("answered");
  expect(oneJson.sources.map((s) => s.title)).toEqual(["Entropy in reactions"]);
  for (const source of oneJson.sources) expect(source.course).toBe("Chemistry 201");
  for (const word of ["Clausius", "spread out", POST_TITLE, "engine"]) expect(one.text).not.toContain(word);

  for (const body of [
    { question: Q_ENT, courses: ["Physics 101", "Chemistry 201"] },
    { question: Q_ENT, courses: ["Physics 101", "Chemistry 201"], stream: true },
    { question: Q_ENG, courses: ["Physics 101", "Chemistry 201"], stream: true },
  ]) {
    const reply = await ask(request, body);
    expect(reply.status).toBe(200);
    const done = (body as { stream?: boolean }).stream === true ? linesOfReply(reply.text).pop() : reply.json;
    const result = done as { status: string; sources?: { course?: string; title: string; status?: string }[] };
    if (result.status === "answered") {
      expect((result.sources ?? []).length).toBeGreaterThan(0);
      for (const source of result.sources ?? []) {
        expect(["Physics 101", "Chemistry 201"], source.title).toContain(source.course);
        expect(source.status, "no blog post source").toBeUndefined();
      }
      expect(reply.text).not.toContain("Clausius");
      expect(reply.text).not.toContain(POST_TITLE);
    } else {
      expect(result.status).toBe("not-covered");
    }
  }
  // The answer service saw no text of an unpicked course or of a post.
  const sentToAnswer = JSON.stringify(answerLines());
  expect(sentToAnswer).not.toContain("Clausius");
  expect(sentToAnswer).not.toContain("Entropy limits how well");

  // A follow-up in a conversation that started with no course keeps the limit of its own picked courses.
  const A = await saveChat(request, { question: Q_ENT, courses: [], status: "answered", answer: "From your notes: x", sources: [] });
  forget();
  const follow = await ask(request, { question: Q_SIMPLE, chatId: A, courses: ["History 301"] });
  const followJson = follow.json as { status: string; sources: { course: string }[] };
  expect(followJson.status).toBe("answered");
  for (const source of followJson.sources) expect(source.course).toBe("History 301");
  expect(follow.text).not.toContain("spread out");
  expect(follow.text).not.toContain(POST_TITLE);
});

test("E2E-ACC-18: after a confirmed delete the conversation is not listed and cannot be opened, continued or added to (§5.6)", async ({ request }) => {
  freshState();
  const id = await seedNote(request, N_PHY);
  const idT = await seedNote(request, N_TIT);
  const turn = { question: Q_ENT, courses: [] as string[], status: "answered", answer: BUILT_PHY, sources: [{ id, title: "Entropy basics", course: "Physics 101" }] };
  const A = await saveChat(request, turn);
  await saveChat(request, { question: Q_SIMPLE, courses: [], status: "not-covered" }, A);
  const B = await saveChat(request, { question: Q_TIT, courses: [], status: "answered", answer: BUILT_TIT, sources: [{ id: idT, title: "Titration", course: "Chemistry 201" }] });

  expect((await ownerSend(request, "DELETE", CHATS + "?id=" + A)).json).toEqual({ deleted: true });
  forget();
  const gone = await ownerSend(request, "GET", CHATS + "?id=" + A);
  expect(gone.status).toBe(404);
  expect(gone.text).not.toContain("entropy");
  expect((await listChats(request)).map((c) => c.id)).toEqual([B]);
  expect((await ownerSend(request, "DELETE", CHATS + "?id=" + A)).status).toBe(404);
  expect((await ownerSend(request, "POST", CHATS, { chatId: A, turn })).status, "no turn can be added").toBe(404);
  const continued = await ask(request, { question: Q_SIMPLE, chatId: A });
  expect(continued.status).toBe(404);
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);
  const stored = JSON.stringify(readDbFile());
  expect(stored).not.toContain(Q_ENT);
  expect(stored).not.toContain(Q_SIMPLE);
  expect((await listChats(request)).map((c) => c.id)).toEqual([B]);
  expect((await chatOf(request, B)).turns).toHaveLength(1);
});

test("E2E-ACC-19: a follow-up sends no more than the newest 10 earlier turns of its own conversation and none of another one (§5.7)", async ({ request }) => {
  freshState();
  await seedNote(request, N_PHY);
  let A: string | undefined;
  for (let i = 1; i <= 12; i++) {
    A = await saveChat(request, { question: "Saved question " + i, courses: [], status: "answered", answer: "Saved answer " + i, sources: [] }, A);
  }
  const B = await saveChat(request, { question: "OTHERCHAT question", courses: [], status: "answered", answer: "OTHERCHAT answer", sources: [] });
  forget();

  const reply = await ask(request, { question: Q_ENT, chatId: A });
  expect(reply.status).toBe(200);
  const sent = answerLines();
  const messages = sent[sent.length - 1].body.messages;
  expect(messages).toHaveLength(21);
  expect(messages[0]).toEqual({ role: "user", content: "Saved question 3" });
  expect(messages[19]).toEqual({ role: "assistant", content: "Saved answer 12" });
  const everything = readLogs();
  expect(everything).not.toContain("OTHERCHAT");
  expect(everything).not.toContain("Saved question 1\"");
  expect(everything).not.toContain("Saved question 2\"");
  expect(embedLines()[0].input).toEqual([PREFIXED("Saved question 10\nSaved question 11\nSaved question 12\n" + Q_ENT)]);

  // The browser's own way of continuing a chat that is still open carries the same cap.
  forget();
  const turns = Array.from({ length: 13 }, (_, i) => ({ question: "Open question " + (i + 1), answer: "Open answer " + (i + 1) }));
  const open = await ask(request, { question: Q_ENT, turns, stream: true });
  expect([200, 400]).toContain(open.status);
  if (open.status === 200) {
    const sentOpen = answerLines();
    if (sentOpen.length > 0) expect(sentOpen[sentOpen.length - 1].body.messages.length).toBeLessThanOrEqual(21);
  }
  expect((await chatOf(request, B)).turns).toHaveLength(1);
});

test("E2E-ACC-20: only note text, post text, the owner's questions and the same conversation's earlier turns are sent out; nothing else and no email (§5.8)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  const adminEmail = setting("ADMIN_EMAIL");
  expect(adminEmail, "the test run sets ADMIN_EMAIL").not.toBe("");
  const seeds: [string, string, unknown][] = [
    ["PUT", "/api/admin/profile/", { name: "MARK-name", headline: "MARK-headline", about: ["MARK-about"], photo: "MARK-photo.png", email: "mark@example.com", resumeLink: "https://example.com/MARK-resume", socialLinks: [] }],
    ["POST", "/api/admin/experience/", { position: 0, content: { year: "2022", title: "MARK-exp", company: "MARK-expco", duration: "2 years", description: "MARK-did", details: [] } }],
    ["POST", "/api/admin/projects/", { position: 0, content: { title: "MARK-proj", shortDesc: "MARK-x", description: [], tech: [], github: "", demo: "" } }],
    ["POST", "/api/admin/certifications/", { position: 0, content: { name: "MARK-cert", icon: "/badges/a.png", url: "https://example.test/a" } }],
    ["POST", "/api/admin/tech-stack/", { position: 0, content: { category: "MARK-stack", tools: [{ name: "MARK-tool", icon: "/icons/t.svg" }] } }],
  ];
  for (const [method, url, body] of seeds) expect((await ownerSend(request, method, url, body)).status, url).toBe(200);
  await seedNote(request, N_PHY);
  await seedNote(request, N_TIT);
  await seedPost(request);
  forget();

  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await cp.pickCourses(askScreen(page), "Physics 101");
  await askAndWait(page, Q_ENT, 1);
  await askAndWait(page, Q_SIMPLE, 2);
  await context.close();

  const embeds = embedLines();
  expect(embeds.map((e) => e.input)).toEqual([[PREFIXED(Q_ENT)], [PREFIXED(Q_ENT + "\n" + Q_SIMPLE)]]);
  const answers = answerLines();
  expect(answers).toHaveLength(2);
  const lastMessages = answers[1].body.messages;
  expect(lastMessages).toHaveLength(3);
  expect(lastMessages[0]).toEqual({ role: "user", content: Q_ENT });
  expect(lastMessages[1]).toEqual({ role: "assistant", content: BUILT_PHY });
  const logs = readLogs().toLowerCase();
  for (const needle of ["mark-", "mark@example.com", adminEmail, "physics 101", "titration", "chemistry", "entropy in engines"]) {
    expect(logs, "the outgoing text holds no " + needle).not.toContain(needle.toLowerCase());
  }
  expect(JSON.stringify(answers.map((a) => Object.keys(a.body).sort()))).toBe(JSON.stringify([answers[0], answers[1]].map((a) => Object.keys(a.body).sort())));
});

test("E2E-ACC-21: quiz, flashcard and summary results are never stored, and the usage count keeps no wording (§5.9)", async ({ browser, request }) => {
  test.setTimeout(90_000);
  freshState();
  await seedNote(request, N_PHY);
  const WORDING = "ZEBRAWORDING why is entropy a measure";
  const ans = await ask(request, { question: WORDING });
  expect(ans.status).toBe(200);
  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await button(areasGroup(page), "Study").click();
  const study = page.locator('section[aria-label="Study from your notes"]');
  const summary = page.locator('section[aria-label="Summarise from your notes"]');
  await study.getByRole("group", { name: "Course", exact: true }).getByRole("radio", { name: "Physics 101", exact: true }).click();
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ items: [{ prompt: "QUIZMARK-1", answer: "QUIZMARK-2", source: 1 }] }));
  await button(study, "Generate").click();
  await expect(study.getByRole("list", { name: "Quiz questions", exact: true })).toContainText("QUIZMARK-1", { timeout: 15_000 });
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ summary: "SUMMARYMARK-3", sources: [1] }));
  await button(summary, "Summarise").click();
  await expect(summary.getByRole("article", { name: "Summary", exact: true })).toContainText("SUMMARYMARK-3", { timeout: 15_000 });
  await context.close();

  const db = fs.readFileSync(DB_FILE, "utf8");
  const usage = fs.readFileSync(USAGE_FILE, "utf8");
  for (const [label, text] of [["database", db], ["usage", usage]] as const) {
    for (const needle of ["QUIZMARK", "SUMMARYMARK", "ZEBRAWORDING"]) expect(text, label + " holds no " + needle).not.toContain(needle);
  }
  const rows = (JSON.parse(usage) as { usage_counts: Record<string, unknown>[] }).usage_counts;
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(Object.keys(row).sort()).toEqual(["day", "kind", "uses"]);
  expect(await listChats(request), "the one-off question was not stored as a chat").toEqual([]);
});

test("E2E-ACC-22: no package is added, no other outside service is called, and no key or secret is in the repo, the browser or a page (§5.10)", async ({ request }) => {
  const base = goalBase();
  expect(git("diff", base, "HEAD", "--name-only", "--", "package.json", "package-lock.json").trim(), "package files unchanged by the goal").toBe("");
  const added = git("diff", base, "HEAD", "-U0", "--", "src", "supabase")
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .join("\n");
  expect(added.match(/https?:\/\/[^\s"'`)]+/g) ?? [], "no new outside address").toEqual([]);
  const withFetch = git("diff", base, "HEAD", "-U0", "--", "src")
    .split(/^diff --git /m)
    .filter((part) => /^\+.*\bfetch\(/m.test(part))
    .map((part) => part.split("\n")[0].split(" b/")[1]);
  expect(withFetch.sort(), "new fetch calls only where the service calls live").toEqual(["src/lib/admin/chatsClient.ts", "src/lib/server/answer.ts"]);
  expect(added, "no new setting is read").not.toMatch(/process\.env\.(?!ANTHROPIC_API_KEY\b)[A-Z_]+/);
  for (const pattern of [/sk-ant-[A-Za-z0-9_-]{8,}/, /AKIA[0-9A-Z]{12,}/, /eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/]) {
    expect(added, String(pattern)).not.toMatch(pattern);
  }
  const tracked = git("diff", base, "HEAD", "--name-only", "--", ".").split("\n").filter((f) => f !== "");
  expect(tracked.filter((f) => /(^|\/)\.env/.test(f)), "no environment file").toEqual([]);

  // The stand-in key and directories never reach a page the browser loads.
  const panel = await send(request, await ownerCookie(), "GET", PANEL);
  for (const secret of [ANSWER_DIR, EMBED_DIR, DB_FILE, setting("AUTH_SECRET")]) {
    if (secret !== "") expect(panel.text, "the panel page holds no setting value").not.toContain(secret);
  }
  const chunks = (panel.text.match(/\/_next\/static\/[^"'\\ ]+\.js/g) ?? []).slice(0, 60);
  for (const chunk of new Set(chunks)) {
    const res = await send(request, null, "GET", chunk);
    for (const secret of [ANSWER_DIR, EMBED_DIR, setting("AUTH_SECRET")]) if (secret !== "") expect(res.text, chunk).not.toContain(secret);
    expect(res.text, chunk).not.toContain("api.anthropic.com");
    expect(res.text, chunk).not.toContain("api.deepinfra.com");
  }
  // A failing answer service shows no setting value in the reply.
  mark(ANSWER_DIR, "down", "1");
  const failed = await ask(request, { question: Q_ENT });
  unmark(ANSWER_DIR, "down");
  for (const secret of [ANSWER_DIR, EMBED_DIR, setting("AUTH_SECRET")]) if (secret !== "") expect(failed.text).not.toContain(secret);
});

test("E2E-ACC-23: the public site is unchanged: its pages, feeds and sitemap load no knowledge base or chat code and read no chat data (§5.11)", async ({ request }) => {
  freshState();
  const id = await seedNote(request, N_PHY);
  await seedPost(request);
  await saveChat(request, { question: "PUBLICLEAK " + Q_ENT, courses: [], status: "answered", answer: BUILT_PHY, sources: [{ id, title: "Entropy basics", course: "Physics 101" }] });
  const base = goalBase();
  const changed = git("diff", base, "HEAD", "--name-only", "--", "src", "next.config.ts", "vercel.json")
    .split("\n")
    .filter((f) => f !== "");
  const publicPattern = /^src\/app\/(page\.tsx|layout\.tsx|blog\/|rss\.xml\/|sitemap\.ts|robots\.ts|components\/(blog|public)\/)|^src\/lib\/(blog|markdown)|^src\/lib\/server\/public|^src\/lib\/site\.ts|^next\.config\.ts|^vercel\.json/;
  expect(changed.filter((f) => publicPattern.test(f)), "no public file was changed by the goal").toEqual([]);
  const chatFiles = ["AskPanel", "ChatList", "askClient", "chatsClient", "chatStore", "chatSql", "lib/admin/chats", "lib/admin/ask"];
  const publicFiles = git("ls-files", "src/app/page.tsx", "src/app/layout.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts", "src/lib/blog", "src/lib/server/publicPosts.ts", "src/lib/server/publicProfile.ts")
    .split("\n")
    .filter((f) => f !== "");
  expect(publicFiles.length).toBeGreaterThan(5);
  for (const file of publicFiles) {
    const text = read(file);
    for (const name of chatFiles) expect(text, file + " does not use " + name).not.toContain(name);
    expect(text, file).not.toContain("ask_chats");
  }
  for (const url of ["/", "/blog/", "/blog/" + POST_SLUG + "/", "/rss.xml", "/sitemap.xml"]) {
    const res = await send(request, null, "GET", url);
    expect(res.status, url).toBe(200);
    for (const needle of ["PUBLICLEAK", "Ask your notes", "Past chats", "study-notes", "bright-warm-greenhouse"]) {
      if (needle === "bright-warm-greenhouse" && url === "/") continue;
      expect(res.text, url + " holds no " + needle).not.toContain(needle);
    }
  }
});

test("E2E-ACC-24: the course list, the chat, the past-chats list and the delete confirm fit 375 px with no sideways scrolling and read correctly in both themes (§5.12)", async ({ browser, request }) => {
  test.setTimeout(150_000);
  freshState();
  const LONG = "Supercalifragilisticexpialidocious-Course-Of-Thermodynamics-And-Statistical-Mechanics";
  const idL = await seedNote(request, { title: "Entropy in " + LONG, course: LONG, text: N_PHY.text });
  await seedNote(request, N_CHE);
  const long = "Why does entropy " + "Supercalifragilisticexpialidocious".repeat(3) + " always rise?";
  await saveChat(request, { question: long, courses: [LONG], status: "answered", answer: "Entropy rises. ".repeat(30).trim(), sources: [{ id: idL, title: "Entropy in " + LONG, course: LONG }] });

  const inside = async (locator: Locator, label: string): Promise<void> => {
    await locator.first().scrollIntoViewIfNeeded();
    const box = await locator.first().boundingBox();
    expect(box, label + " has a box").not.toBeNull();
    const b = box as { x: number; width: number };
    expect(b.x, label + " left edge").toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, label + " right edge").toBeLessThanOrEqual(375);
  };
  const noSideways = async (page: Page, label: string): Promise<void> => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBeLessThanOrEqual(375);
  };
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await ownerPage(browser, 375, true);
    await openAsk(page);
    await setTheme(page, theme);
    await noSideways(page, theme + " Ask screen");
    const scope = askScreen(page);
    await cp.openCourses(scope);
    await noSideways(page, theme + " course list open");
    await cp.courseOption(scope, LONG).click();
    await cp.courseOption(scope, "Chemistry 201").click();
    await cp.courseFilter(scope).fill("chem");
    await noSideways(page, theme + " course filter");
    await cp.courseFilter(scope).fill("");
    console.log("DBG", JSON.stringify(await page.evaluate(() => ({ sy: scrollY, vh: innerHeight, sh: document.documentElement.scrollHeight, done: [...document.querySelectorAll("button")].filter((b) => b.textContent === "Done").map((b) => b.getBoundingClientRect().toJSON()), hit: (() => { const d = [...document.querySelectorAll("button")].find((b) => b.textContent === "Done")!.getBoundingClientRect(); const e = document.elementFromPoint(d.x + d.width / 2, d.y + d.height / 2); return e ? e.outerHTML.slice(0, 120) : null; })(), bar: document.querySelector('nav[aria-label="Main sections"]')?.getBoundingClientRect().toJSON() }))));
    await cp.courseGroup(scope).getByRole("button", { name: "Done", exact: true }).scrollIntoViewIfNeeded();
    console.log("DBG2", JSON.stringify(await page.evaluate(() => ({ sy: scrollY, done: [...document.querySelectorAll("button")].filter((b) => b.textContent === "Done").map((b) => b.getBoundingClientRect().y), vv: window.visualViewport?.height, fy: document.querySelector('nav[aria-label="Main sections"]')?.getBoundingClientRect().y }))));
    const dn = await cp.courseGroup(scope).getByRole("button", { name: "Done", exact: true }).boundingBox();
    await page.mouse.move(dn!.x + dn!.width / 2, dn!.y + dn!.height / 2);
    console.log("DBG3", JSON.stringify(await page.evaluate(() => ({ sy: scrollY, done: [...document.querySelectorAll("button")].filter((b) => b.textContent === "Done").map((b) => b.getBoundingClientRect().y), el: document.elementFromPoint(309, 626)?.outerHTML.slice(0, 80) }))), JSON.stringify(dn));
    await cp.courseGroup(scope).getByRole("button", { name: "Done", exact: true }).click({ timeout: 4000 }).catch(async (e) => { console.log("DBG4", String(e).slice(0, 900), JSON.stringify(await page.evaluate(() => ({ sy: scrollY, done: [...document.querySelectorAll("button")].filter((b) => b.textContent === "Done").map((b) => b.getBoundingClientRect().y), bar: document.querySelector('nav[aria-label="Main sections"]')?.getBoundingClientRect().y })))); });
    await cp.closeCourses(scope);
    await inside(cp.pickedList(scope), theme + " picked list");
    await inside(cp.courseGroup(scope), theme + " course group");
    await noSideways(page, theme + " picked courses");
    await questionBox(page).fill(Q_ENT);
    await askButton(page).click();
    await expect(answerRegion(chatItems(page).first())).toBeVisible({ timeout: 15_000 });
    await waitIdle(page);
    await noSideways(page, theme + " new answer");
    await inside(answerRegion(chatItems(page).first()), theme + " answer");
    expect(await fontSizeOf(answerRegion(chatItems(page).first())), theme + " answer font").toBeGreaterThanOrEqual(14);
    expect(await contrastOf(answerRegion(chatItems(page).first())), theme + " answer contrast").toBeGreaterThanOrEqual(4.5);

    await pastButton(page).click();
    const row = pastList(page).getByRole("listitem").first();
    const name = row.getByRole("button").first();
    await noSideways(page, theme + " past chats");
    await inside(name, theme + " chat name");
    await button(row, "Delete").click();
    const group = confirmGroup(row);
    await expect(group).toBeVisible();
    await noSideways(page, theme + " confirm");
    await inside(group, theme + " confirm group");
    const confirmText = group.getByText("This cannot be undone.").first();
    for (const [label, loc] of [["chat name", name], ["confirm text", confirmText]] as [string, Locator][]) {
      expect(await fontSizeOf(loc), theme + " " + label + " font").toBeGreaterThanOrEqual(14);
      expect(await contrastOf(loc), theme + " " + label + " contrast").toBeGreaterThanOrEqual(4.5);
    }
    await button(group, "Cancel").click();
    await name.click();
    await expect(chatItems(page)).toHaveCount(1);
    await expect(sourcesListIn(chatItems(page).first())).toBeVisible();
    await page.waitForTimeout(500);
    await noSideways(page, theme + " reopened chat");
    await inside(sourcesListIn(chatItems(page).first()), theme + " sources");
    await context.close();
  }
  const css = read("src/app/globals.css");
  expect(css).toContain("--background");
  for (const file of [...askPanelFiles().map((part) => part.file), "src/app/components/admin/ChatList.tsx"]) {
    const text = read(file);
    expect(text, file + " has no hex colour").not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    for (const banned of ["rgb(", "hsl(", "dark:"]) expect(text, file + " " + banned).not.toContain(banned);
  }
});
