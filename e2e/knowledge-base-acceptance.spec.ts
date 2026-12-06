import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { askPanelFiles } from "./support/askPanelSource";
import * as cp from "./support/coursePicker";
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for the private study knowledge base (docs/requirements/knowledge-base-intent.md). Each test is one
// outcome of the intent's §6 definition of done, or one attempt at a §5 hard constraint, driven through the running app
// (the built site served by `next start`) with the stand-ins the slices already built into the product for tests. The
// tests share one stand-in database file, its sibling usage file and three stand-in directories, so every test starts
// with freshState(). Never run this file in the same command as another spec that uses the same stand-in state.

test.describe.configure({ mode: "default" });
test.use({ actionTimeout: 20_000 });
test.beforeEach(() => {
  test.setTimeout(180_000);
});

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const STORE_DIR = afterPrefix(process.env.SUPABASE_URL ?? "");
const USAGE_FILE = DB_FILE + ".usage.json";

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const ASK_API = "/api/admin/study-notes/ask/";
const STUDY_API = "/api/admin/study-notes/study/";
const SUMMARY_API = "/api/admin/study-notes/summary/";
const USAGE_API = "/api/admin/study-notes/usage/";
const HISTORY_API = "/api/admin/history/study-notes/";
const POSTS_API = "/api/admin/blog-posts/";
const PUBLISH_API = "/api/admin/publish/";

// ---- fixtures -----------------------------------------------------------------------------------------------------

type NoteContent = { title: string; course: string; text: string };
type PostContent = { slug: string; title: string; body: string; draft: boolean; excerpt: string; tags: string[]; coverAlt: string };
type PostInput = Partial<PostContent> & { slug: string; title: string; body: string };
type UsageRow = { day: string; kind: string; uses: number };

const T1 = "2026-12-02T12:00:00.000Z";
const NOTE_RR: NoteContent = { title: "Process scheduling", course: "Operating Systems", text: "Round robin gives each process a time slice of 10 ms" };
const NOTE_RR_NEW: NoteContent = { ...NOTE_RR, text: "Round robin gives each process a time slice of 20 ms" };
const NOTE_TRI: NoteContent = { title: "Triangles", course: "Maths", text: "A triangle has three sides" };
const NOTE_PHO: NoteContent = { title: "Photosynthesis", course: "Biology", text: "Plants turn light into sugar" };
const Q1 = "How long is a round robin time slice?";
const QCAP = "What is the capital of Australia?";
const BUILT_10 = "From your notes: Round robin gives each process a time slice of 10 ms";
const BUILT_20 = "From your notes: Round robin gives each process a time slice of 20 ms";

const N_PHY: NoteContent = { title: "Entropy basics", course: "Physics 101", text: "Entropy measures how spread out energy is" };
const N_CHE: NoteContent = { title: "Entropy in reactions", course: "Chemistry 201", text: "Entropy changes when a reaction releases heat" };
const Q_ENT = "What is entropy?";

const N_DB: NoteContent = { title: "Index types", course: "Databases", text: "A hash index only supports equality lookups" };
const P_PUB: PostInput = {
  slug: "notes-on-postgres-indexing",
  title: "Notes on Postgres indexing",
  body: "A B-tree index speeds up equality and range lookups",
  draft: false,
};
const P_DRAFT: PostInput = {
  slug: "draft-thoughts-on-caching",
  title: "Draft thoughts on caching",
  body: "Stale-while-revalidate serves the old copy while a new one builds",
  draft: true,
};
const P_FILL: PostInput = { slug: "index-fill-factor", title: "Index fill factor", body: "The default fill factor is 90", draft: false };
const Q_BTREE = "What does a B-tree index speed up?";
const Q_SWR = "What does stale-while-revalidate serve?";
const Q_FILL = "What is the default fill factor?";
const Q_BOTH = "Tell me about index and stale-while-revalidate";

const BIO_OSM: NoteContent = { title: "Osmosis", course: "Biology", text: "Osmosis is the movement of water across a semipermeable membrane" };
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

const A1: NoteContent = { title: "Binary trees", course: "COMP2521", text: "A binary tree has at most two children per node." };
const A2: NoteContent = {
  title: "Binary trees and heaps",
  course: "COMP2521",
  text: "A binary tree has at most two children per node. A heap keeps its smallest key at the root.",
};
const A3: NoteContent = {
  title: "Trees, heaps and graphs",
  course: "COMP2521",
  text: "A binary tree has at most two children per node. A heap keeps its smallest key at the root. A graph has vertices and edges.",
};
const Q_TREE = "How many children does a binary tree have per node?";

const QI = "Instruct: Given a question about the owner's study notes, retrieve the note passages that answer it\nQuery:";
const NOT_COVERED = "Your notes do not cover this question.";
const UNAVAILABLE = "Answers are not available right now. Your notes are saved.";
const UNFINISHED = "The answer could not be finished. Your notes are saved.";
const NO_KEY = "Searching is not set up yet. Your note is saved.";
const DOWN = "The search service could not be reached. Your note is saved.";
const SAVE_FAILED = "The note could not be saved. Try again, and check that you are signed in as the owner.";
const NOTE_GONE = "That note no longer exists.";
const ENTRY_GONE = "That entry could not be found.";
const STUDY_NOT_COVERED = "Your notes do not cover this.";
const STUDY_NOT_SET_UP = "Study material is not set up yet.";
const STUDY_FAILED = "Study material could not be generated. Try again in a moment.";
const SUMMARY_NOT_SET_UP = "The summary could not be written. Summaries are not set up yet.";
const SUMMARY_FAILED = "The summary could not be written. Try again in a moment.";

// ---- sign-in ------------------------------------------------------------------------------------------------------

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

async function cookieOf(claims: Claims, secret: string = setting("AUTH_SECRET")): Promise<string> {
  const token = await encode({ token: { ...claims }, secret, salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

// ---- state --------------------------------------------------------------------------------------------------------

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

const savedPosts = new Map<string, PostContent>();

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
  savedPosts.clear();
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

function usageRows(): UsageRow[] {
  if (!fs.existsSync(USAGE_FILE)) return [];
  const parsed = JSON.parse(fs.readFileSync(USAGE_FILE, "utf8")) as { usage_counts?: UsageRow[] };
  return parsed.usage_counts ?? [];
}

const usesOf = (kind: string): number =>
  usageRows()
    .filter((row) => row.kind === kind)
    .reduce((sum, row) => sum + row.uses, 0);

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

/** The user message of the last request that reached the answer service. */
function lastContent(): string {
  const lines = answerLines();
  expect(lines.length, "the answer service got a request").toBeGreaterThan(0);
  const messages = lines[lines.length - 1].body.messages as { content: string }[];
  return messages[messages.length - 1].content;
}

/** Everything that left the site in this test: every search input and every whole answer-service request. */
function wires(): string[] {
  const out: string[] = [];
  for (const line of embedLines()) out.push(...line.input);
  for (const line of answerLines()) out.push(JSON.stringify(line.body));
  return out;
}

// ---- requests -----------------------------------------------------------------------------------------------------

type Reply = { status: number; text: string; json: unknown };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function send(method: string, url: string, cookie: string | null, raw?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  if (raw !== undefined) headers["content-type"] = "application/json";
  const res = await api.fetch(url, { method, headers, data: raw, maxRedirects: 0 });
  const text = await res.text();
  return { status: res.status(), text, json: parseJson(text) };
}

async function ownerSend(method: string, url: string, data?: unknown): Promise<Reply> {
  return send(method, url, await ownerCookie(), data === undefined ? undefined : JSON.stringify(data));
}

async function publicGet(url: string): Promise<Reply> {
  const res = await api.fetch(url, { method: "GET", maxRedirects: 0 });
  const text = await res.text();
  return { status: res.status(), text, json: null };
}

/** Owner `POST` of one note with no set-up; returns its id. */
async function saveOnly(note: NoteContent): Promise<string> {
  const saved = await ownerSend("POST", API, { note });
  expect(saved.status, "note save status").toBe(200);
  const id = (saved.json as { id: string }).id;
  expect(id, "note id").toBeTruthy();
  return id;
}

/** The owner `POST` of one note, then its set-up for searching; returns the note id. */
async function seedNote(note: NoteContent): Promise<string> {
  const id = await saveOnly(note);
  const searching = await ownerSend("POST", SEARCH_API + "?id=" + id);
  expect(searching.status, "set-up status").toBe(200);
  expect(searching.json).toEqual(expect.objectContaining({ searchable: true }));
  return id;
}

async function setUp(id: string): Promise<Reply> {
  return ownerSend("POST", SEARCH_API + "?id=" + id);
}

const putNote = async (id: string, note: NoteContent): Promise<number> => (await ownerSend("PUT", API + "?id=" + id, { note })).status;

type NoteRead = { id: string; title: string; course: string; text: string };
async function readNote(id: string): Promise<NoteRead> {
  const res = await ownerSend("GET", API + "?id=" + id);
  expect(res.status, "read note status").toBe(200);
  return (res.json as { note: NoteRead }).note;
}

const askAll = async (question: string): Promise<Reply> => ownerSend("POST", ASK_API, { question });
const askAbout = async (question: string, course: string): Promise<Reply> => ownerSend("POST", ASK_API, { question, course });
const study = async (body: unknown): Promise<Reply> => ownerSend("POST", STUDY_API, body);
const summarise = async (body: unknown): Promise<Reply> => ownerSend("POST", SUMMARY_API, body);

type AnyAnswer = { status: string; answer: string; sources: { id: string; title: string; course?: string; status?: string }[] };
const titlesOf = (json: unknown): string[] => (json as AnyAnswer).sources.map((source) => source.title).sort();

function contentOf(post: PostInput): PostContent {
  return {
    title: post.title,
    excerpt: post.excerpt ?? "Excerpt",
    date: "2026-03-01",
    slug: post.slug,
    tags: post.tags ?? [],
    draft: post.draft ?? false,
    featured: false,
    coverImage: "",
    coverAlt: post.coverAlt ?? "",
    body: post.body,
  } as PostContent;
}

async function savePost(post: PostInput): Promise<void> {
  const content = contentOf(post);
  const saved = await ownerSend("POST", POSTS_API, { content });
  expect(saved.status, "post save status").toBe(200);
  savedPosts.set(post.slug, content);
}

async function editPost(slug: string, patch: Partial<PostContent>): Promise<void> {
  const base = savedPosts.get(slug);
  expect(base, "the post was saved by this test").toBeTruthy();
  const content = { ...(base as PostContent), ...patch };
  const edited = await ownerSend("PUT", POSTS_API + "?id=" + slug, { content });
  expect(edited.status, "post edit status").toBe(200);
  savedPosts.set(slug, content);
}

async function removePost(slug: string): Promise<void> {
  const removed = await ownerSend("DELETE", POSTS_API + "?id=" + slug);
  expect(removed.status, "post delete status").toBe(200);
  savedPosts.delete(slug);
}

const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");

function gitGrep(args: string[]): string[] {
  const result = spawnSync("git", ["grep", "--untracked", ...args], { cwd: process.cwd(), encoding: "utf8" });
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .sort();
}

function git(args: string[]): string {
  const result = spawnSync("git", args, { cwd: process.cwd(), encoding: "utf8" });
  expect(result.status, "git " + args.join(" ") + " succeeded").toBe(0);
  return result.stdout;
}

/** The commit just before the goal's first commit, found by its message. */
function baseCommit(): string {
  const found = git(["log", "--reverse", "--format=%H", "--grep=^docs(knowledge-base): add the intent"]).split("\n").filter((l) => l !== "");
  expect(found.length, "the goal's first commit is in the history").toBeGreaterThan(0);
  return git(["rev-parse", found[0] + "^"]).trim();
}

// ---- screens ------------------------------------------------------------------------------------------------------

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const h2 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 2, name, exact: true });
const h3 = (page: Page, name: string): Locator => page.getByRole("heading", { level: 3, name, exact: true });
const textOf = (page: Page, text: string): Locator => page.getByText(text, { exact: true });
const sectionsNav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const notesScreen = (page: Page): Locator => page.locator('section[aria-label="Knowledge base editor"]');
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');
const studyScreen = (page: Page): Locator => page.locator('section[aria-label="Study from your notes"]');
const summarySection = (page: Page): Locator => page.locator('section[aria-label="Summarise from your notes"]');
const regionOf = (page: Page, label: string): Locator => notesScreen(page).getByRole("region", { name: label, exact: true });
const rowOf = (page: Page, title: string): Locator =>
  notesScreen(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: title, exact: true }) });
const statusOf = (page: Page, title: string, status: string): Locator => rowOf(page, title).getByText(status, { exact: true });
const field = (page: Page, name: "Title" | "Course" | "Text"): Locator => page.getByRole("textbox", { name, exact: true });
const reEscape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alertOf = (page: Page, text: string): Locator => page.getByRole("alert").filter({ hasText: new RegExp("^" + reEscape(text) + "$") });

const questionBox = (page: Page): Locator => askScreen(page).getByRole("textbox", { name: "Your question", exact: true });
const askButton = (page: Page): Locator => button(askScreen(page), "Ask");
// The newest turn's answer, Sources heading and Sources list (the chat can hold several turns).
const answerRegion = (page: Page): Locator => askScreen(page).getByRole("region", { name: "Answer", exact: true }).last();
const sourcesHeading = (page: Page): Locator => askScreen(page).getByRole("heading", { level: 4, name: "Sources", exact: true }).last();
const sourcesList = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Sources", exact: true }).last();
const newChat = (page: Page): Promise<void> => button(askScreen(page), "New chat").click();
const askAlert = (page: Page): Locator => askScreen(page).getByRole("alert");

const kindRadio = (page: Page, name: string): Locator =>
  studyScreen(page).getByRole("group", { name: "Kind", exact: true }).getByRole("radio", { name, exact: true });
const studyCourseRadio = (page: Page, name: string): Locator =>
  studyScreen(page).getByRole("group", { name: "Course", exact: true }).getByRole("radio", { name, exact: true });
const topicBox = (page: Page): Locator => studyScreen(page).getByRole("textbox", { name: "Topic", exact: true });
const generateButton = (page: Page): Locator => button(studyScreen(page), "Generate");
const itemList = (page: Page, label: string): Locator => studyScreen(page).getByRole("list", { name: label, exact: true });
const studyAlert = (page: Page): Locator => studyScreen(page).getByRole("alert");
const summariseButton = (page: Page): Locator => button(summarySection(page), "Summarise");
const summaryBox = (page: Page): Locator => summarySection(page).getByRole("article", { name: "Summary", exact: true });
const summarySources = (page: Page): Locator => summaryBox(page).getByRole("list", { name: "Sources", exact: true });
const summaryAlert = (page: Page): Locator => summarySection(page).getByRole("alert");
const summaryStatus = (page: Page): Locator => summarySection(page).getByRole("status");

const usageRegion = (page: Page): Locator => page.getByRole("region", { name: "Usage", exact: true });
const figure = (page: Page, text: string): Locator => usageRegion(page).getByText(text, { exact: true });

const historyRegion = (page: Page): Locator => page.getByRole("region", { name: "Entry history", exact: true });
const savedList = (page: Page): Locator => historyRegion(page).getByRole("list", { name: "Saved versions", exact: true });
const savedItems = (page: Page): Locator => savedList(page).getByRole("listitem");
const savedItem = (page: Page, title: string): Locator => savedItems(page).filter({ has: page.getByText(title, { exact: true }) });
const historyButton = (page: Page): Locator => button(notesScreen(page), "History");
async function savedTitles(page: Page): Promise<string[]> {
  return savedItems(page).locator("time").evaluateAll((els) => els.map((el) => el.nextElementSibling?.textContent ?? ""));
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerPage(
  browser: Browser,
  width = 1280,
  options: { light?: boolean; cookie?: string } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height: 800 },
    colorScheme: options.light ? "light" : undefined,
  });
  const [name, ...rest] = (options.cookie ?? (await ownerCookie())).split("=");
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
  await expect(h2(page, "Overview")).toBeVisible();
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 768) {
    await button(sectionsNav(page), "Knowledge base").click();
  } else {
    await button(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
    await button(page.getByRole("dialog", { name: "All sections" }), "Knowledge base").click();
  }
  await expect(areasGroup(page)).toBeVisible();
  await expect(h3(page, "Notes").or(page.getByRole("alert").filter({ hasText: "The notes could not be loaded." }))).toBeVisible();
}

async function openAsk(page: Page): Promise<void> {
  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
}

async function openStudy(page: Page): Promise<void> {
  await button(areasGroup(page), "Study").click();
  await expect(studyScreen(page)).toBeVisible();
}

async function openNotesArea(page: Page): Promise<void> {
  await button(areasGroup(page), "Notes").click();
  await expect(h3(page, "Notes")).toBeVisible();
}

async function typeAndAsk(page: Page, question: string): Promise<void> {
  await questionBox(page).fill(question);
  await askButton(page).click();
}

async function fillNote(page: Page, note: NoteContent): Promise<void> {
  await field(page, "Title").fill(note.title);
  await field(page, "Course").fill(note.course);
  await field(page, "Text").fill(note.text);
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  if (theme === "dark") await expect(html).toHaveAttribute("data-theme", "dark");
  else await expect.poll(async () => (await html.getAttribute("data-theme")) ?? "light").toBe("light");
}

const themeOf = async (page: Page): Promise<string> => (await page.locator("html").getAttribute("data-theme")) ?? "light";

// Opens the note with this title from the list and waits for its form.
async function openNote(page: Page, title: string): Promise<void> {
  await button(notesScreen(page), title).click();
  await expect(h3(page, "Edit note")).toBeVisible();
  await expect(field(page, "Title")).toHaveValue(title);
}

async function leaveEditor(page: Page): Promise<void> {
  await button(notesScreen(page), "Cancel").click();
  const leave = button(page, "Leave without saving");
  await expect(h3(page, "Notes").or(leave)).toBeVisible();
  if (await leave.isVisible()) await leave.click();
  await expect(h3(page, "Notes")).toBeVisible();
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

// =====================================================================================================================
// Definition of done, §6
// =====================================================================================================================

test("E2E-ACC-01: signed in as the owner I create a note with a title, a course and text, see it in my list, edit it and delete it after confirming (§6.1)", async ({ browser }) => {
  freshState();
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await expect(textOf(page, "No notes yet.")).toBeVisible();

  // create
  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await fillNote(page, NOTE_RR);
  await button(page, "Save").click();
  await expect(textOf(page, "Note saved")).toBeVisible();
  await expect(h3(page, "Notes")).toBeVisible();
  await expect(button(regionOf(page, NOTE_RR.course), NOTE_RR.title)).toBeVisible();
  await expect(textOf(page, "No notes yet.")).toHaveCount(0);
  await expect(statusOf(page, NOTE_RR.title, "Searchable")).toBeVisible({ timeout: 60_000 });
  const listed = await ownerSend("GET", API);
  expect(listed.status).toBe(200);
  const entries = (listed.json as { notes: { id: string; title: string; course: string }[] }).notes;
  expect(entries.map((n) => [n.title, n.course])).toEqual([[NOTE_RR.title, NOTE_RR.course]]);
  const stored = await readNote(entries[0].id);
  expect([stored.title, stored.course, stored.text]).toEqual([NOTE_RR.title, NOTE_RR.course, NOTE_RR.text]);

  // edit
  await openNote(page, NOTE_RR.title);
  await field(page, "Text").fill(NOTE_RR_NEW.text);
  await button(page, "Save").click();
  await expect(h3(page, "Notes")).toBeVisible();
  await expect(statusOf(page, NOTE_RR.title, "Searchable")).toBeVisible({ timeout: 60_000 });
  await openNote(page, NOTE_RR.title);
  await expect(field(page, "Text")).toHaveValue(NOTE_RR_NEW.text);
  await expect(page.locator("body")).not.toContainText("time slice of 10 ms");
  await button(page, "Cancel").click();
  await expect(h3(page, "Notes")).toBeVisible();
  expect((await readNote(entries[0].id)).text).toBe(NOTE_RR_NEW.text);

  // delete: cancelling keeps the note, confirming removes it for good
  await button(rowOf(page, NOTE_RR.title), "Delete").click();
  const confirm = page.getByRole("group", { name: "Confirm delete", exact: true });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Delete "Process scheduling"? This cannot be undone.');
  await button(confirm, "Cancel").click();
  await expect(confirm).toHaveCount(0);
  await expect(button(regionOf(page, NOTE_RR.course), NOTE_RR.title)).toBeVisible();
  expect(((await ownerSend("GET", API)).json as { notes: unknown[] }).notes).toHaveLength(1);

  await button(rowOf(page, NOTE_RR.title), "Delete").click();
  await button(page.getByRole("group", { name: "Confirm delete", exact: true }), "Confirm delete").click();
  await expect(textOf(page, "Note deleted")).toBeVisible();
  await expect(textOf(page, "No notes yet.")).toBeVisible();
  await page.reload();
  await openKnowledgeBase(page);
  await expect(textOf(page, "No notes yet.")).toBeVisible();
  expect((await ownerSend("GET", API)).json).toEqual({ notes: [] });
  await context.close();
});

test("E2E-ACC-02: after I save a note a question it answers returns an answer that names that note, within a minute of saving (§6.2)", async ({ browser }) => {
  freshState();
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);

  await button(page, "Add note").click();
  await expect(h3(page, "Add note")).toBeVisible();
  await fillNote(page, NOTE_RR);
  const savedAt = Date.now();
  await button(page, "Save").click();
  await expect(statusOf(page, NOTE_RR.title, "Searchable")).toBeVisible({ timeout: 60_000 });

  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toContainText("time slice of 10 ms", { timeout: 10_000 });
  const elapsed = Date.now() - savedAt;
  expect(elapsed, "the answer came within a minute of saving").toBeLessThan(60_000);
  const items = sourcesList(page).getByRole("listitem");
  await expect(items).toHaveCount(1);
  await expect(button(items.first(), NOTE_RR.title)).toBeVisible();
  await expect(items.first()).toContainText(NOTE_RR.course);
  await context.close();
});

test("E2E-ACC-03: a question about a published post and one about a draft post each return an answer that names that post, the draft labelled as a draft (§6.3)", async ({ browser }) => {
  freshState();
  await savePost(P_PUB);
  await savePost(P_DRAFT);
  const passes = [
    { question: Q_BTREE, title: P_PUB.title, label: "Post: Published", other: "Post: Draft", text: "B-tree index speeds up" },
    { question: Q_SWR, title: P_DRAFT.title, label: "Post: Draft", other: "Post: Published", text: "Stale-while-revalidate serves" },
  ];
  for (const pass of passes) {
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await openAsk(page);
    await typeAndAsk(page, pass.question);
    await expect(answerRegion(page), pass.title).toContainText(pass.text, { timeout: 10_000 });
    const items = sourcesList(page).getByRole("listitem");
    await expect(items, pass.title).toHaveCount(1);
    await expect(button(items.first(), pass.title), pass.title).toBeVisible();
    await expect(items.first(), pass.title).toContainText(pass.label);
    await expect(items.first(), pass.title).not.toContainText(pass.other);
    await context.close();
  }
});

test("E2E-ACC-04: after I save, edit or delete a post in the Posts section the knowledge base reflects the change within a minute (§6.4)", async ({ browser }) => {
  freshState();
  const started = Date.now();
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openAsk(page);

  // save: the next question names the post
  await savePost(P_FILL);
  await typeAndAsk(page, Q_FILL);
  await expect(answerRegion(page)).toContainText("fill factor is 90", { timeout: 10_000 });
  await expect(button(sourcesList(page), P_FILL.title)).toBeVisible();

  // edit: the next question uses the new text and never the old
  await editPost(P_FILL.slug, { body: "The default fill factor is 100" });
  forget();
  await newChat(page);
  await typeAndAsk(page, Q_FILL);
  await expect(answerRegion(page)).toContainText("fill factor is 100", { timeout: 10_000 });
  await expect(answerRegion(page)).not.toContainText("fill factor is 90");
  await expect(askScreen(page)).not.toContainText("is 90");
  expect(lastContent()).toContain("100");
  expect(lastContent()).not.toContain("90");

  // delete: the post is gone from answers and from the source list
  await removePost(P_FILL.slug);
  forget();
  await newChat(page);
  await typeAndAsk(page, Q_FILL);
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(sourcesHeading(page)).toHaveCount(0);
  await expect(askScreen(page)).not.toContainText(P_FILL.title);
  expect(answerLines(), "no answer request after the delete").toHaveLength(0);
  expect(Date.now() - started, "all three changes were reflected within a minute").toBeLessThan(60_000);
  await context.close();
});

test("E2E-ACC-05: I can ask about one course only or about everything, and a one-course question uses only that course's notes (§6.5)", async ({ browser }) => {
  freshState();
  await seedNote(N_PHY);
  await seedNote(N_CHE);
  forget();
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openAsk(page);

  await expect(askScreen(page).getByRole("list", { name: "Picked courses", exact: true })).toHaveCount(0);
  await expect(cp.courseTrigger(askScreen(page))).toHaveAccessibleName("Courses: All courses");
  await cp.openCourses(askScreen(page));
  await expect(cp.courseOption(askScreen(page), "Physics 101")).toBeVisible();
  await cp.closeCourses(askScreen(page));
  await cp.pickCourses(askScreen(page), "Physics 101");
  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible({ timeout: 10_000 });
  // The "Asked about" line sits with the question, outside the Answer region.
  await expect(askScreen(page).getByRole("list", { name: "Chat", exact: true }).locator(":scope > li").last()).toContainText("Asked about: Physics 101");
  await expect(answerRegion(page)).toContainText("Entropy measures how spread out energy is");
  await expect(answerRegion(page)).not.toContainText("reaction releases heat");
  const scoped = sourcesList(page).getByRole("listitem");
  await expect(scoped).toHaveCount(1);
  await expect(button(scoped.first(), N_PHY.title)).toBeVisible();
  await expect(askScreen(page)).not.toContainText(N_CHE.title);
  expect(JSON.stringify(answerLines().map((line) => line.body)), "no other course reaches the answer service").not.toMatch(/Chemistry|reaction/);

  await cp.openCourses(askScreen(page));
  await cp.courseGroup(askScreen(page)).getByRole("button", { name: "Clear", exact: true }).click();
  await cp.closeCourses(askScreen(page));
  await newChat(page);
  await typeAndAsk(page, Q_ENT);
  await expect(answerRegion(page)).toBeVisible({ timeout: 10_000 });
  await expect(askScreen(page).getByRole("list", { name: "Chat", exact: true }).locator(":scope > li").last()).toContainText("Asked about: All courses");
  await expect(sourcesList(page).getByRole("listitem")).toHaveCount(2);
  await expect(button(sourcesList(page), N_PHY.title)).toBeVisible();
  await expect(button(sourcesList(page), N_CHE.title)).toBeVisible();
  await context.close();

  // a one-course question never reads or sets up a post, even when a post would match
  freshState();
  const idDb = await seedNote(N_DB);
  await savePost(P_PUB);
  const all = await askAll(Q_BTREE);
  expect(all.status).toBe(200);
  expect(titlesOf(all.json)).toEqual([N_DB.title, P_PUB.title]);
  forget();
  const one = await askAbout(Q_BTREE, N_DB.course);
  expect(one.status).toBe(200);
  expect((one.json as AnyAnswer).sources).toEqual([{ id: idDb, title: N_DB.title, course: N_DB.course }]);
  expect(lastContent()).not.toContain("B-tree index speeds up");
  expect(lastContent()).not.toContain(P_PUB.title);
  expect(embedLines(), "only the question was searched, no post was set up").toHaveLength(1);
});

test("E2E-ACC-06: every answer lists the notes and posts it used, and each listed source opens the original (§6.6)", async ({ browser }) => {
  freshState();
  const idNote = await seedNote(N_DB);
  await savePost(P_PUB);
  await savePost(P_DRAFT);

  const answered = await askAll(Q_BOTH);
  expect(answered.status).toBe(200);
  const json = answered.json as AnyAnswer;
  expect(json.status).toBe("answered");
  expect(json.sources.length, "the answer lists its sources").toBe(3);
  for (const source of json.sources) {
    if (source.status === undefined) {
      const original = await readNote(source.id);
      expect([original.title, original.course]).toEqual([source.title, source.course]);
    } else {
      const original = await ownerSend("GET", POSTS_API + "?slug=" + source.id);
      expect(original.status, "post source " + source.title).toBe(200);
      expect(original.text).toContain(source.title);
    }
  }
  expect(json.sources.find((s) => s.status === "Draft")?.title).toBe(P_DRAFT.title);

  const passes = [
    { title: N_DB.title, kind: "note" as const },
    { title: P_PUB.title, kind: "post" as const },
    { title: P_DRAFT.title, kind: "post" as const },
  ];
  for (const pass of passes) {
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await openAsk(page);
    await typeAndAsk(page, Q_BOTH);
    await expect(sourcesList(page).getByRole("listitem")).toHaveCount(3, { timeout: 10_000 });
    await button(sourcesList(page), pass.title).click();
    if (pass.kind === "note") {
      await expect(askScreen(page), pass.title).toHaveCount(0);
      await expect(h3(page, "Edit note"), pass.title).toBeVisible();
      await expect(field(page, "Title"), pass.title).toHaveValue(N_DB.title);
      await expect(field(page, "Course"), pass.title).toHaveValue(N_DB.course);
      await expect(field(page, "Text"), pass.title).toHaveValue(N_DB.text);
      expect((await readNote(idNote)).text).toBe(N_DB.text);
    } else {
      await expect(button(sectionsNav(page), "Posts"), pass.title).toHaveAttribute("aria-current", "page");
      await expect(h3(page, "Edit entry"), pass.title).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Title", exact: true }), pass.title).toHaveValue(pass.title);
      await expect(askScreen(page), pass.title).toBeHidden();
    }
    await context.close();
  }
});

test("E2E-ACC-07: a question my notes do not cover gets an answer that says so, with no sources listed and no made-up content (§6.7)", async ({ browser }) => {
  for (const withNotes of [true, false]) {
    freshState();
    if (withNotes) {
      await seedNote(NOTE_TRI);
      await seedNote(NOTE_PHO);
    }
    forget();
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await openAsk(page);
    await typeAndAsk(page, QCAP);
    await expect(askScreen(page).getByText(NOT_COVERED, { exact: true }), "notes: " + withNotes).toBeVisible({ timeout: 10_000 });
    await expect(sourcesHeading(page)).toHaveCount(0);
    await expect(answerRegion(page)).toHaveCount(0);
    await expect(askAlert(page)).toHaveCount(0);
    expect(answerLines(), "nothing was asked of the answer service").toHaveLength(0);
    const direct = await askAll(QCAP);
    expect(direct.json).toEqual({ status: "not-covered" });
    await context.close();
  }

  // the notes match, but the answer service itself says they do not cover it: the same plain answer, no sources
  for (const reply of ["NOT_COVERED", "NOT_COVERED."]) {
    freshState();
    await seedNote(NOTE_RR);
    mark(ANSWER_DIR, "reply-text", reply);
    forget();
    const { context, page } = await ownerPage(browser);
    await openKnowledgeBase(page);
    await openAsk(page);
    await typeAndAsk(page, Q1);
    await expect(askScreen(page).getByText(NOT_COVERED, { exact: true }), reply).toBeVisible({ timeout: 10_000 });
    await expect(sourcesHeading(page), reply).toHaveCount(0);
    await expect(answerRegion(page), reply).toHaveCount(0);
    await expect(askAlert(page), reply).toHaveCount(0);
    expect(answerLines().length, "the answer service was asked once").toBe(1);
    const direct = await askAll(Q1);
    expect(direct.json).toEqual({ status: "not-covered" });
    expect(direct.text).not.toContain("sources");
    await context.close();
  }
});

test("E2E-ACC-08: after I change a statement in a note asking about it uses the new text and never the old, and after I delete a note it appears in no answer or source (§6.8)", async ({ browser }) => {
  freshState();
  const id = await seedNote(NOTE_RR);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);

  await openNote(page, NOTE_RR.title);
  await field(page, "Text").fill(NOTE_RR_NEW.text);
  await button(page, "Save").click();
  await expect(h3(page, "Notes")).toBeVisible();
  await expect(statusOf(page, NOTE_RR.title, "Searchable")).toBeVisible({ timeout: 60_000 });
  forget();
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toContainText("time slice of 20 ms", { timeout: 10_000 });
  await expect(answerRegion(page)).not.toContainText("10 ms");
  await expect(askScreen(page)).not.toContainText("10 ms");
  expect(lastContent()).toContain("20 ms");
  expect(lastContent()).not.toContain("10 ms");
  const parts = ((readDbFile().study_note_parts ?? []) as { noteId: string; content: string }[]).filter((p) => p.noteId === id);
  expect(parts.length).toBeGreaterThan(0);
  expect(parts.some((p) => p.content.includes("10 ms")), "no stored piece holds the old text").toBe(false);

  await openNotesArea(page);
  await button(rowOf(page, NOTE_RR.title), "Delete").click();
  await button(page.getByRole("group", { name: "Confirm delete", exact: true }), "Confirm delete").click();
  await expect(textOf(page, "Note deleted")).toBeVisible();
  forget();
  expect(((readDbFile().study_note_parts ?? []) as { noteId: string }[]).filter((p) => p.noteId === id)).toHaveLength(0);

  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(sourcesHeading(page)).toHaveCount(0);
  await expect(askScreen(page)).not.toContainText(NOTE_RR.title);
  expect(answerLines()).toHaveLength(0);

  await openStudy(page);
  await studyCourseRadio(page, "All courses").click();
  await topicBox(page).fill("round robin");
  await generateButton(page).click();
  await expect(studyScreen(page).getByText(STUDY_NOT_COVERED, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(studyScreen(page).getByRole("list")).toHaveCount(0);
  await summariseButton(page).click();
  await expect(summaryStatus(page)).toHaveText(STUDY_NOT_COVERED, { timeout: 10_000 });
  expect(answerLines(), "the deleted note reached the answer service for no request").toHaveLength(0);
  await context.close();
});

test("E2E-ACC-09: I can generate quiz questions, flashcards and a summary for a course or topic, each drawn from my notes and citing them (§6.9)", async ({ browser }) => {
  freshState();
  setClock(T1);
  const idOsm = await seedNote(BIO_OSM);
  await seedNote(BIO_MEM);
  await seedNote(CHEM_SOL);
  await savePost({ slug: "osmosis-post", title: "Osmosis post", body: "Osmosis POSTMARK-9 appears in my blog", draft: false });
  forget();
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openStudy(page);

  // quiz questions for a topic within a course
  await studyCourseRadio(page, "Biology").click();
  await topicBox(page).fill("osmosis");
  await generateButton(page).click();
  const quiz = itemList(page, "Quiz questions");
  await expect(quiz).toBeVisible({ timeout: 10_000 });
  await expect(quiz.getByRole("listitem")).toHaveCount(2);
  await expect(studyScreen(page)).not.toContainText(BIO_OSM.text);
  const osm = quiz.getByRole("listitem").filter({ hasText: "Question about Osmosis?" });
  await button(osm, "Show answer").click();
  await expect(osm.getByText(BIO_OSM.text, { exact: true })).toBeVisible();
  expect((await quiz.getByRole("button").allTextContents()).map((t) => t.trim())).toEqual(
    expect.arrayContaining(["Osmosis", BIO_MEM.title]),
  );
  await expect(studyScreen(page).getByText("Solutions")).toHaveCount(0);

  // flashcards
  await kindRadio(page, "Flashcards").click();
  await generateButton(page).click();
  const cards = itemList(page, "Flashcards");
  await expect(cards).toBeVisible({ timeout: 10_000 });
  await expect(cards.getByRole("listitem")).toHaveCount(2);
  await expect(cards).toContainText("Card: Osmosis");

  // a summary of the course
  await topicBox(page).fill("");
  await summariseButton(page).click();
  await expect(summaryBox(page)).toBeVisible({ timeout: 10_000 });
  await expect(summaryBox(page)).toContainText(BIO_OSM.text);
  await expect(summaryBox(page)).toContainText(BIO_MEM.text);
  await expect(summaryBox(page)).not.toContainText("solute");
  const sources = summarySources(page).getByRole("listitem");
  await expect(sources).toHaveCount(2);
  await button(summarySources(page), "Osmosis").click();
  await expect(notesScreen(page)).toBeVisible();
  await expect(field(page, "Title")).toHaveValue("Osmosis");
  await expect(field(page, "Text")).toHaveValue(BIO_OSM.text);
  expect((await readNote(idOsm)).text).toBe(BIO_OSM.text);

  // only note text was sent: nothing of the other course, nothing of the post
  expect(answerLines().length).toBeGreaterThanOrEqual(3);
  for (const wire of wires()) {
    expect(wire).not.toContain("POSTMARK-9");
    expect(wire).not.toContain("Solutions");
    expect(wire).not.toContain("Chemistry");
    expect(wire).not.toContain("Biology");
  }
  await context.close();
});

test("E2E-ACC-10: after saving a note several times I can see its earlier versions, up to the last 20, and restore one (§6.10)", async ({ browser }) => {
  freshState();
  // 22 saves of one note: the list holds the newest 20
  const n = await saveOnly({ title: "Save 1", course: "COMP2521", text: "Text 1" });
  for (let i = 2; i <= 22; i++) expect(await putNote(n, { title: "Save " + i, course: "COMP2521", text: "Text " + i }), "save " + i).toBe(200);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openNote(page, "Save 22");
  await historyButton(page).click();
  await expect(savedItems(page)).toHaveCount(20);
  expect(await savedTitles(page)).toEqual(Array.from({ length: 20 }, (_, k) => "Save " + (22 - k)));
  await expect(savedItems(page).nth(0).getByText("Current", { exact: true })).toBeVisible();
  await expect(button(savedList(page), "Restore")).toHaveCount(19);
  await expect(savedItem(page, "Save 1")).toHaveCount(0);

  // restore the oldest listed save: the editor holds it and the list keeps 20
  await button(savedItem(page, "Save 3"), "Restore").click();
  await button(historyRegion(page), "Confirm restore").click();
  await expect(notesScreen(page).getByText("Save restored", { exact: true })).toBeVisible();
  await expect(field(page, "Title")).toHaveValue("Save 3");
  await expect(field(page, "Text")).toHaveValue("Text 3");
  await expect(savedItems(page)).toHaveCount(20);
  expect((await savedTitles(page))[0]).toBe("Save 3");
  const restored = await readNote(n);
  expect([restored.title, restored.text]).toEqual(["Save 3", "Text 3"]);
  await context.close();

  // a restored note is set up again and answers from the restored text only
  freshState();
  const t = await saveOnly(A1);
  expect(await putNote(t, A2)).toBe(200);
  expect(await putNote(t, A3)).toBe(200);
  expect((await setUp(t)).json).toEqual({ searchable: true });
  const second = await ownerPage(browser);
  await openKnowledgeBase(second.page);
  await openNote(second.page, A3.title);
  await historyButton(second.page).click();
  await expect(savedItems(second.page)).toHaveCount(3);
  await button(savedItem(second.page, "Binary trees"), "Restore").click();
  await button(historyRegion(second.page), "Confirm restore").click();
  await expect(notesScreen(second.page).getByText("Save restored", { exact: true })).toBeVisible();
  await leaveEditor(second.page);
  await expect(statusOf(second.page, "Binary trees", "Searchable")).toBeVisible({ timeout: 60_000 });
  forget();
  const answered = await askAll(Q_TREE);
  expect(answered.status).toBe(200);
  expect((answered.json as AnyAnswer).status).toBe("answered");
  expect((answered.json as AnyAnswer).answer).toBe("From your notes: " + A1.text);
  expect(lastContent()).not.toContain("heap");
  expect(lastContent()).not.toContain("graph");
  await second.context.close();
});

test("E2E-ACC-11: the panel shows how many questions I asked today and this month, and I am never refused a question (§6.11)", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  await seedNote(BIO_OSM);
  seedUsage([
    { day: "2026-11-30", kind: "question", uses: 4 },
    { day: "2026-12-01", kind: "question", uses: 3 },
  ]);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await expect(figure(page, "Questions today (UTC): 0")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 3")).toBeVisible();
  await expect(figure(page, "Study requests today (UTC): 0")).toBeVisible();

  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toBeVisible({ timeout: 10_000 });
  await expect(figure(page, "Questions today (UTC): 1")).toBeVisible({ timeout: 10_000 });
  await newChat(page);
  await typeAndAsk(page, QCAP);
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(figure(page, "Questions today (UTC): 2")).toBeVisible({ timeout: 10_000 });
  await expect(figure(page, "Questions this month (UTC): 5")).toBeVisible();
  await expect(figure(page, "Study requests today (UTC): 0")).toBeVisible();

  await openStudy(page);
  await studyCourseRadio(page, "Biology").click();
  await generateButton(page).click();
  await expect(itemList(page, "Quiz questions")).toBeVisible({ timeout: 10_000 });
  await expect(figure(page, "Study requests today (UTC): 1")).toBeVisible({ timeout: 10_000 });
  await expect(figure(page, "Study requests this month (UTC): 1")).toBeVisible();
  await expect(figure(page, "Questions today (UTC): 2")).toBeVisible();

  await page.reload();
  await openKnowledgeBase(page);
  await expect(figure(page, "Questions today (UTC): 2")).toBeVisible();
  await expect(figure(page, "Questions this month (UTC): 5")).toBeVisible();
  await expect(figure(page, "Study requests today (UTC): 1")).toBeVisible();
  await expect(figure(page, "Study requests this month (UTC): 1")).toBeVisible();

  // however large the count, the next question is still answered
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 12345678901 }]);
  await page.reload();
  await openKnowledgeBase(page);
  await expect(figure(page, "Questions today (UTC): 12345678901")).toBeVisible();
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toBeVisible({ timeout: 10_000 });
  await expect(figure(page, "Questions today (UTC): 12345678902")).toBeVisible({ timeout: 10_000 });
  await context.close();
});

test("E2E-ACC-12: after I ask questions and study, no question or answer text is stored anywhere but the saved Ask chat, only the counts (§6.12)", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  const QTOKEN = "quillfeather-7731";
  const question = Q1 + " " + QTOKEN;
  const ANSWER = "The slice is ANSWERTOKEN-4412 long";
  const ITEM_Q = "ITEMQTOKEN-5523";
  const ITEM_A = "ITEMATOKEN-6634";
  const SUMMARY = "SUMMARYTOKEN-7745";
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openAsk(page);

  mark(ANSWER_DIR, "reply-text", ANSWER);
  await typeAndAsk(page, question);
  await expect(answerRegion(page)).toContainText("ANSWERTOKEN-4412", { timeout: 10_000 });
  await expect(questionBox(page)).toBeEnabled();
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ items: [{ prompt: ITEM_Q, answer: ITEM_A, source: 1 }] }));
  await openStudy(page);
  await studyCourseRadio(page, "Operating Systems").click();
  await generateButton(page).click();
  await expect(itemList(page, "Quiz questions")).toContainText(ITEM_Q, { timeout: 10_000 });
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ summary: SUMMARY, sources: [1] }));
  await summariseButton(page).click();
  await expect(summaryBox(page)).toContainText(SUMMARY, { timeout: 10_000 });

  const needles = [question, QTOKEN, "ANSWERTOKEN-4412", ITEM_Q, ITEM_A, SUMMARY];
  const dbWithoutChats = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  delete dbWithoutChats.ask_chats;
  const files: { where: string; text: string }[] = [{ where: "the database file", text: JSON.stringify(dbWithoutChats) }];
  files.push({ where: "the usage file", text: fs.readFileSync(USAGE_FILE, "utf8") });
  const folder = path.dirname(DB_FILE);
  const prefix = path.basename(DB_FILE);
  for (const name of fs.readdirSync(folder)) {
    if (name.startsWith(prefix) && name !== prefix && name !== prefix + ".usage.json") {
      const full = path.join(folder, name);
      if (fs.statSync(full).isFile()) files.push({ where: name, text: fs.readFileSync(full, "utf8") });
    }
  }
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push({ where: full, text: fs.readFileSync(full, "utf8") });
    }
  };
  if (fs.existsSync(STORE_DIR)) walk(STORE_DIR);
  for (const file of files) {
    for (const needle of needles) expect(file.text, `${file.where} holds no ${needle}`).not.toContain(needle);
  }
  expect(usageRows(), "only counts: a day, a kind and a number").toEqual([
    { day: "2026-12-02", kind: "question", uses: 1 },
    { day: "2026-12-02", kind: "study", uses: 2 },
  ]);
  const browserStore = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }));
  for (const needle of needles) expect(browserStore, `the browser keeps no ${needle}`).not.toContain(needle);

  // a reload brings back empty screens
  await page.reload();
  await openKnowledgeBase(page);
  await openAsk(page);
  await expect(questionBox(page)).toHaveValue("");
  await expect(answerRegion(page)).toHaveCount(0);
  await openStudy(page);
  await expect(studyScreen(page).getByRole("list")).toHaveCount(0);
  await expect(summaryBox(page)).toHaveCount(0);
  await context.close();
});

test("E2E-ACC-13: with the outside services answering instantly in the test run an answer appears in under 3 seconds (§6.13)", async ({ browser }) => {
  freshState();
  await seedNote(NOTE_RR);
  await seedNote(BIO_OSM);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openAsk(page);
  await questionBox(page).fill(Q1);
  const started = Date.now();
  await askButton(page).click();
  await expect(answerRegion(page)).toContainText("time slice of 10 ms", { timeout: 3000 });
  const shown = Date.now() - started;
  expect(shown, "the answer is on the screen in under 3 seconds").toBeLessThan(3000);

  for (const [name, run] of [
    ["ask", () => askAll(Q1)],
    ["quiz", () => study({ kind: "quiz", course: "Biology" })],
    ["summary", () => summarise({ course: "Biology" })],
  ] as [string, () => Promise<Reply>][]) {
    const t0 = Date.now();
    const reply = await run();
    expect(reply.status, name).toBe(200);
    expect(Date.now() - t0, name + " in under 3 seconds").toBeLessThan(3000);
  }
  await context.close();
});

test("E2E-ACC-14: if an outside service is down or a key is missing I see a plain message, my notes are still saved, and no partial or garbled answer is shown (§6.14)", async ({ browser }) => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  seedUsage([{ day: "2026-12-02", kind: "question", uses: 2 }, { day: "2026-12-02", kind: "study", uses: 4 }]);
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);

  // saving a note while the search service is unreachable or unset: the note is kept and flagged
  mark(EMBED_DIR, "down", "");
  await button(page, "Add note").click();
  await fillNote(page, NOTE_TRI);
  await button(page, "Save").click();
  await expect(alertOf(page, DOWN)).toBeVisible();
  await expect(statusOf(page, NOTE_TRI.title, "Not yet searchable")).toBeVisible();
  unmark(EMBED_DIR, "down");
  mark(EMBED_DIR, "unset", "");
  await button(page, "Add note").click();
  await fillNote(page, NOTE_PHO);
  await button(page, "Save").click();
  await expect(alertOf(page, NO_KEY)).toBeVisible();
  await expect(statusOf(page, NOTE_PHO.title, "Not yet searchable")).toBeVisible();
  unmark(EMBED_DIR, "unset");
  const titles = ((await ownerSend("GET", API)).json as { notes: { title: string }[] }).notes.map((n) => n.title).sort();
  expect(titles).toEqual([NOTE_PHO.title, NOTE_RR.title, NOTE_TRI.title].sort());

  // an answer: each cause shows the plain message, no answer and no sources, keeps the question, and recovers
  await openAsk(page);
  const causes: { name: string; set: () => void; clear: () => void; alert?: string }[] = [
    { name: "answer service down", set: () => mark(ANSWER_DIR, "down"), clear: () => unmark(ANSWER_DIR, "down") },
    { name: "answer key missing", set: () => mark(ANSWER_DIR, "unset"), clear: () => unmark(ANSWER_DIR, "unset") },
    { name: "search service down", set: () => mark(EMBED_DIR, "down"), clear: () => unmark(EMBED_DIR, "down") },
    {
      name: "a reply that stopped part way",
      alert: UNFINISHED,
      set: () => {
        mark(ANSWER_DIR, "reply-text", "Round robin gives each pro");
        mark(ANSWER_DIR, "stop-reason", "max_tokens");
      },
      clear: () => {
        unmark(ANSWER_DIR, "reply-text");
        unmark(ANSWER_DIR, "stop-reason");
      },
    },
    { name: "an empty reply", set: () => mark(ANSWER_DIR, "reply-text", "   "), clear: () => unmark(ANSWER_DIR, "reply-text") },
  ];
  for (const cause of causes) {
    cause.set();
    await newChat(page);
    await typeAndAsk(page, Q1);
    await expect(askAlert(page), cause.name).toHaveText(cause.alert ?? UNAVAILABLE, { timeout: 10_000 });
    await expect(answerRegion(page), cause.name).toHaveCount(0);
    await expect(sourcesHeading(page), cause.name).toHaveCount(0);
    await expect(askScreen(page).getByText(NOT_COVERED, { exact: true }), cause.name).toHaveCount(0);
    await expect(askScreen(page), cause.name).not.toContainText("Round robin gives each pro");
    await expect(questionBox(page), cause.name).toHaveValue(Q1);
    await expect(askButton(page), cause.name).toBeEnabled();
    cause.clear();
    await askButton(page).click();
    await expect(answerRegion(page), cause.name).toContainText("time slice of 10 ms", { timeout: 10_000 });
  }

  // study material and a summary: the plain message, nothing partial, and no count
  await openStudy(page);
  await studyCourseRadio(page, "Operating Systems").click();
  const studyCauses: { name: string; set: () => void; clear: () => void; quiz: string; summary: string }[] = [
    { name: "answer down", set: () => mark(ANSWER_DIR, "down"), clear: () => unmark(ANSWER_DIR, "down"), quiz: STUDY_FAILED, summary: SUMMARY_FAILED },
    { name: "answer key missing", set: () => mark(ANSWER_DIR, "unset"), clear: () => unmark(ANSWER_DIR, "unset"), quiz: STUDY_NOT_SET_UP, summary: SUMMARY_NOT_SET_UP },
    {
      name: "a reply that stopped part way",
      set: () => {
        mark(ANSWER_DIR, "reply-text", '{"items":[{"prompt":"Half a ques');
        mark(ANSWER_DIR, "stop-reason", "max_tokens");
      },
      clear: () => {
        unmark(ANSWER_DIR, "reply-text");
        unmark(ANSWER_DIR, "stop-reason");
      },
      quiz: STUDY_FAILED,
      summary: SUMMARY_FAILED,
    },
  ];
  for (const cause of studyCauses) {
    cause.set();
    await generateButton(page).click();
    await expect(studyAlert(page), cause.name).toHaveText(cause.quiz, { timeout: 10_000 });
    await expect(studyScreen(page).getByRole("list"), cause.name).toHaveCount(0);
    await expect(studyScreen(page), cause.name).not.toContainText("Half a ques");
    await summariseButton(page).click();
    await expect(summaryAlert(page), cause.name).toHaveText(cause.summary, { timeout: 10_000 });
    await expect(summaryBox(page), cause.name).toHaveCount(0);
    cause.clear();
  }
  await expect(figure(page, "Study requests today (UTC): 4")).toBeVisible();
  expect(usesOf("study"), "failed study requests were not counted").toBe(4);

  // the notes are all still there, unchanged
  await openNotesArea(page);
  for (const note of [NOTE_RR, NOTE_TRI, NOTE_PHO]) await expect(button(regionOf(page, note.course), note.title)).toBeVisible();
  await context.close();
});

test("E2E-ACC-15: signed out, or signed in with another Google account, every knowledge base request is refused and no note text appears (§6.15)", async ({ browser }) => {
  freshState();
  const id = await seedNote(NOTE_RR);
  expect(await putNote(id, NOTE_RR_NEW)).toBe(200);
  const versions = (await ownerSend("GET", HISTORY_API + "?id=" + id)).json as { versions: { id: string }[] };
  expect(versions.versions.length).toBe(2);
  const noteBody = JSON.stringify({ note: { title: "Intruder", course: "Intruder", text: "INTRUDER-TEXT" } });
  const requests: { name: string; method: string; url: string; body?: string }[] = [
    { name: "list notes", method: "GET", url: API },
    { name: "read a note", method: "GET", url: API + "?id=" + id },
    { name: "add a note", method: "POST", url: API, body: noteBody },
    { name: "change a note", method: "PUT", url: API + "?id=" + id, body: noteBody },
    { name: "delete a note", method: "DELETE", url: API + "?id=" + id },
    { name: "read the searching status", method: "GET", url: SEARCH_API },
    { name: "rebuild searching", method: "POST", url: SEARCH_API },
    { name: "set up one note", method: "POST", url: SEARCH_API + "?id=" + id },
    { name: "ask a question", method: "POST", url: ASK_API, body: JSON.stringify({ question: Q1 }) },
    { name: "ask about a course", method: "POST", url: ASK_API, body: JSON.stringify({ question: Q1, course: NOTE_RR.course }) },
    { name: "generate study material", method: "POST", url: STUDY_API, body: JSON.stringify({ kind: "quiz", course: NOTE_RR.course }) },
    { name: "write a summary", method: "POST", url: SUMMARY_API, body: JSON.stringify({ course: NOTE_RR.course }) },
    { name: "read the usage", method: "GET", url: USAGE_API },
    { name: "list a note's saves", method: "GET", url: HISTORY_API + "?id=" + id },
    { name: "restore a save", method: "POST", url: HISTORY_API, body: JSON.stringify({ id, versionId: versions.versions[1].id }) },
  ];
  forget();
  const before = fs.readFileSync(DB_FILE, "utf8");
  const usageBefore = fs.existsSync(USAGE_FILE) ? fs.readFileSync(USAGE_FILE, "utf8") : "";
  const secrets = ["Process scheduling", "Operating Systems", "time slice", "INTRUDER"];
  for (const [who, cookie, status, error] of [
    ["signed out", null, 401, "not-signed-in"],
    ["another account", await otherCookie(), 403, "not-allowed"],
  ] as [string, string | null, number, string][]) {
    for (const one of requests) {
      const reply = await send(one.method, one.url, cookie, one.body);
      expect([reply.status, reply.json], `${who}: ${one.name}`).toEqual([status, { error }]);
      for (const secret of secrets) expect(reply.text, `${who}: ${one.name} holds no ${secret}`).not.toContain(secret);
    }
  }
  expect(fs.readFileSync(DB_FILE, "utf8"), "nothing was stored or changed").toBe(before);
  expect(fs.existsSync(USAGE_FILE) ? fs.readFileSync(USAGE_FILE, "utf8") : "", "nothing was counted").toBe(usageBefore);
  expect(embedLines(), "nothing was sent to the search service").toHaveLength(0);
  expect(answerLines(), "nothing was sent to the answer service").toHaveLength(0);
  expect((await readNote(id)).text).toBe(NOTE_RR_NEW.text);

  // the panel itself shows no note text to either
  for (const cookie of [null, await otherCookie()]) {
    const page = await send("GET", PANEL, cookie);
    for (const secret of secrets) expect(page.text, "the panel page holds no " + secret).not.toContain(secret);
  }
  const stranger = await ownerPage(browser, 1280, { cookie: await otherCookie() });
  await expect(stranger.page.getByRole("button", { name: "Knowledge base", exact: true })).toHaveCount(0);
  for (const secret of secrets) expect(await stranger.page.content(), "the stranger's panel holds no " + secret).not.toContain(secret);
  await stranger.context.close();

  // the owner, with the same requests, is served
  const owner = await ownerSend("GET", API);
  expect(owner.status).toBe(200);
  expect(owner.text).toContain("Process scheduling");
});

test("E2E-ACC-16: the public site, the blog, the feeds and the sitemap behave exactly as before and none of them contains any note text (§6.16)", async ({ browser }) => {
  freshState();
  const urls = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
  const settle = async (url: string): Promise<Reply> => {
    let last = await publicGet(url);
    await expect
      .poll(async () => {
        const next = await publicGet(url);
        const same = next.status === last.status && next.text === last.text;
        last = next;
        return same;
      }, { timeout: 30_000 })
      .toBe(true);
    return last;
  };
  const baseline = new Map<string, Reply>();
  for (const url of urls) {
    const reply = await settle(url);
    expect(reply.status, url + " answers").toBe(200);
    baseline.set(url, reply);
  }

  // use the whole knowledge base
  const NOTE_TOKEN = "PUBLICNOTE-8821";
  const secretNote: NoteContent = { title: "Process scheduling " + NOTE_TOKEN, course: "Course " + NOTE_TOKEN, text: "Round robin gives each process a time slice of 10 ms " + NOTE_TOKEN };
  const id = await seedNote(secretNote);
  expect(await putNote(id, { ...secretNote, text: secretNote.text + " edited" })).toBe(200);
  await savePost(P_DRAFT);
  expect((await askAll(Q1)).status).toBe(200);
  expect((await askAll(Q_SWR)).status).toBe(200);
  expect((await study({ kind: "flashcards", course: secretNote.course })).status).toBe(200);
  expect((await summarise({ course: secretNote.course })).status).toBe(200);
  expect((await ownerSend("POST", SEARCH_API)).status).toBe(200);

  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toContainText(NOTE_TOKEN, { timeout: 10_000 });
  await context.close();

  for (const url of urls) {
    const after = await publicGet(url);
    const first = baseline.get(url) as Reply;
    expect(after.status, url + " still answers").toBe(first.status);
    expect(after.text, url + " is byte for byte the same").toBe(first.text);
    expect(after.text, url + " holds no note text").not.toContain(NOTE_TOKEN);
    expect(after.text, url + " holds no draft").not.toContain("Draft thoughts");
  }
  expect((await publicGet("/blog/draft-thoughts-on-caching/")).status, "a draft has no public address").toBe(404);
});

// =====================================================================================================================
// Hard constraints, §5
// =====================================================================================================================

test("E2E-ACC-17: a signed-out or other-account request is refused before anything is read, stored or sent, whatever its body and whether or not the database is up (§5.1)", async () => {
  freshState();
  const id = await seedNote(NOTE_RR);
  forget();
  dbBreak();
  const brokenDb = fs.readFileSync(DB_FILE, "utf8");
  const forged = await cookieOf(OWNER(), "not-the-real-secret-0123456789abcdef0123456789");
  const unverified = await cookieOf({ ...OWNER(), emailVerified: false });
  const lookalike = await cookieOf({ ...OWNER(), email: "x" + OWNER().email });
  const huge = JSON.stringify({ question: "q".repeat(300_000) });
  const attempts: { who: string; cookie: string | null; status: number; error: string }[] = [
    { who: "signed out", cookie: null, status: 401, error: "not-signed-in" },
    { who: "a session signed with another secret", cookie: forged, status: 401, error: "not-signed-in" },
    { who: "another account", cookie: await otherCookie(), status: 403, error: "not-allowed" },
    { who: "the owner's address, not verified", cookie: unverified, status: 403, error: "not-allowed" },
    { who: "an address that only looks like the owner's", cookie: lookalike, status: 403, error: "not-allowed" },
  ];
  const targets: { name: string; method: string; url: string; body: string }[] = [
    { name: "a broken body to the ask route", method: "POST", url: ASK_API, body: "not json{" },
    { name: "a huge body to the ask route", method: "POST", url: ASK_API, body: huge },
    { name: "a broken body to the note route", method: "POST", url: API, body: "{" },
    { name: "a broken body to the study route", method: "POST", url: STUDY_API, body: "{" },
    { name: "a broken body to the summary route", method: "POST", url: SUMMARY_API, body: "{" },
    { name: "a delete of a real note", method: "DELETE", url: API + "?id=" + id, body: "" },
    { name: "the usage", method: "GET", url: USAGE_API, body: "" },
    { name: "the note's saves", method: "GET", url: HISTORY_API + "?id=" + id, body: "" },
    { name: "a restore with a broken body", method: "POST", url: HISTORY_API, body: "{" },
  ];
  for (const attempt of attempts) {
    for (const target of targets) {
      const reply = await send(target.method, target.url, attempt.cookie, target.body === "" ? undefined : target.body);
      expect([reply.status, reply.json], `${attempt.who}: ${target.name}`).toEqual([attempt.status, { error: attempt.error }]);
    }
  }
  expect(fs.readFileSync(DB_FILE, "utf8"), "the database file is untouched").toBe(brokenDb);
  expect(embedLines(), "nothing went to the search service").toHaveLength(0);
  expect(answerLines(), "nothing went to the answer service").toHaveLength(0);
  expect(usageRows(), "nothing was counted").toEqual([]);

  // the same refusals with the database up, and the note is still there
  dbFix();
  for (const attempt of attempts) {
    const reply = await send("DELETE", API + "?id=" + id, attempt.cookie);
    expect([reply.status, reply.json], attempt.who).toEqual([attempt.status, { error: attempt.error }]);
  }
  expect((await readNote(id)).text).toBe(NOTE_RR.text);

  // and the owner, with the database down, is told it is unavailable, not refused
  dbBreak();
  const down = await ownerSend("GET", API);
  expect(down.status).toBe(503);
  dbFix();
  const up = await ownerSend("GET", API);
  expect(up.status).toBe(200);
});

test("E2E-ACC-18: no note text, piece, question or answer is reachable from any public page, address, feed or sitemap, even after the owner publishes (§5.2)", async ({ browser }) => {
  freshState();
  const NOTE_T = "SECRETNOTE-3318";
  const DRAFT_T = "SECRETDRAFT-4429";
  const note: NoteContent = {
    title: "Process scheduling " + NOTE_T,
    course: "Operating Systems " + NOTE_T,
    text: "Round robin gives each process a time slice of 10 ms " + NOTE_T,
  };
  await seedNote(note);
  await savePost(P_PUB);
  await savePost({ slug: "kb-draft-secret", title: "Hidden draft " + DRAFT_T, body: "Hidden draft body " + DRAFT_T, draft: true });
  const ANSWER = "The answer says ANSWERSECRET-5530";
  mark(ANSWER_DIR, "reply-text", ANSWER);
  const question = Q1 + " QUESTIONSECRET-6641";
  const asked = await askAll(question);
  expect(asked.status).toBe(200);
  expect(asked.text).toContain("ANSWERSECRET-5530");
  unmark(ANSWER_DIR, "reply-text");
  expect((await study({ kind: "quiz", course: note.course })).status).toBe(200);
  const published = await api.post(PUBLISH_API, { headers: { cookie: await ownerCookie() }, maxRedirects: 0 });
  expect(published.status()).toBe(200);
  expect(await published.json()).toEqual({ published: true });

  // once the renewal lands, the blog list shows the published post and still nothing else
  await expect
    .poll(async () => (await publicGet("/blog/")).text.includes(P_PUB.title), { timeout: 60_000, intervals: [500, 1000, 2000] })
    .toBe(true);
  const forbidden = [NOTE_T, DRAFT_T, "ANSWERSECRET", "QUESTIONSECRET", "Process scheduling", "Round robin", "Hidden draft", "kb-draft-secret"];
  const addresses = [
    "/",
    "/blog/",
    "/blog/" + P_PUB.slug + "/",
    "/rss.xml",
    "/sitemap.xml",
    "/robots.txt",
    "/api/admin/blog-posts/published/",
    "/api/admin/blog-posts/published/?slug=kb-draft-secret",
    "/api/auth/session",
    "/blog/kb-draft-secret/",
    "/study-notes/",
    "/notes/",
    "/ask/",
    "/knowledge-base/",
    "/api/admin/study-notes/",
    "/api/admin/study-notes/ask/",
    "/api/admin/study-notes/usage/",
    "/api/admin/study-notes/searching/",
  ];
  for (const url of addresses) {
    const reply = await publicGet(url);
    // an address that itself names a word may echo it back (the error page repeats the address asked for)
    for (const word of forbidden.filter((w) => !url.includes(w))) expect(reply.text, `${url} holds no ${word}`).not.toContain(word);
  }
  expect((await publicGet("/blog/kb-draft-secret/")).status, "a draft has no public address").toBe(404);
  expect((await publicGet("/blog/" + P_PUB.slug + "/")).status, "the published post is public").toBe(200);
  expect((await publicGet("/sitemap.xml")).text).toContain(P_PUB.slug);

  // the owner's panel markup (what a visitor who reaches the panel address is served) carries no note text either
  const panelHtml = await publicGet(PANEL);
  for (const word of forbidden) expect(panelHtml.text, `the panel address holds no ${word}`).not.toContain(word);

  // a browser that is not signed in sees none of it
  const visitor = await browser.newContext({ baseURL: baseUrlOf() });
  const visitorPage = await visitor.newPage();
  for (const url of ["/", "/blog/", PANEL]) {
    await visitorPage.goto(url);
    const content = await visitorPage.content();
    for (const word of forbidden) expect(content, `a visitor at ${url} sees no ${word}`).not.toContain(word);
  }
  await visitor.close();
});

test("E2E-ACC-19: an answer is written only from the owner's notes and posts: a question they do not cover is not answered from anywhere else (§5.3)", async () => {
  freshState();
  await seedNote(NOTE_RR);
  await seedNote(NOTE_TRI);
  await savePost(P_PUB);

  // general knowledge is not an answer: nothing matches, so the answer service is never even asked
  forget();
  const general = await askAll(QCAP);
  expect(general.json).toEqual({ status: "not-covered" });
  expect(answerLines(), "no model was asked a general question").toHaveLength(0);

  // a covered question: the only material the answer service gets is the matching note passage, under a rule to use only it
  forget();
  const covered = await askAll(Q1);
  expect((covered.json as AnyAnswer).status).toBe("answered");
  expect(titlesOf(covered.json)).toEqual([NOTE_RR.title]);
  const request = answerLines()[0].body as { system: string; messages: { content: string }[] };
  expect(request.system).toMatch(/using only/i);
  expect(request.system).toMatch(/no general knowledge/i);
  expect(request.system).toContain("NOT_COVERED");
  expect(request.messages).toHaveLength(1);
  expect(request.messages[0].content).toBe("Question: " + Q1 + "\n\nNotes:\n\n[1] " + NOTE_RR.title + "\n" + NOTE_RR.text);
  expect(request.messages[0].content).not.toContain("triangle");
  expect(request.messages[0].content).not.toContain("B-tree");

  // a model that says the notes do not cover it is believed, whatever else it wrote
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  const refused = await askAll(Q1);
  expect(refused.json).toEqual({ status: "not-covered" });
  mark(ANSWER_DIR, "reply-text", "Not_Covered");
  const odd = await askAll(Q1);
  expect((odd.json as AnyAnswer).status, "only the exact sentinel means not covered; anything else is shown with its sources").toBe("answered");
  expect((odd.json as AnyAnswer).sources.length).toBeGreaterThan(0);

  // study material and summaries follow the same rule
  unmark(ANSWER_DIR, "reply-text");
  forget();
  const none = await study({ kind: "quiz", topic: "kerberos tickets" });
  expect(none.json).toEqual({ status: "not-covered" });
  const noSummary = await summarise({ topic: "kerberos tickets" });
  expect(noSummary.json).toEqual({ status: "not-covered" });
  expect(answerLines()).toHaveLength(0);
});

test("E2E-ACC-20: a source that cannot be opened is never shown as one: a malformed source is refused, and a source whose original was deleted says so (§5.4)", async ({ browser }) => {
  freshState();
  // the screen takes only a note source or a post source of the exact shape
  const answerWith = (source: Record<string, unknown>): string => JSON.stringify({ status: "answered", answer: "From the note", sources: [source] });
  const cases: { name: string; source: Record<string, unknown>; ok: boolean }[] = [
    { name: "a note source", source: { id: "n1", title: "A note", course: "Physics 101" }, ok: true },
    { name: "a source with neither course nor status", source: { id: "n1", title: "A note" }, ok: false },
    { name: "a source with an extra field", source: { id: "n1", title: "A note", course: "Physics 101", url: "https://example.test" }, ok: false },
    { name: "a post with an unknown status", source: { id: "p1", title: "A post", status: "Archived" }, ok: false },
    { name: "a source with no id", source: { title: "A note", course: "Physics 101" }, ok: false },
  ];
  for (const one of cases) {
    const { context, page } = await ownerPage(browser);
    await page.route("**/api/admin/study-notes/ask/", async (route: Route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: answerWith(one.source) });
    });
    await openKnowledgeBase(page);
    await openAsk(page);
    await typeAndAsk(page, "A question");
    if (one.ok) {
      await expect(button(sourcesList(page), "A note"), one.name).toBeVisible({ timeout: 10_000 });
    } else {
      await expect(askAlert(page), one.name).toHaveText(UNAVAILABLE, { timeout: 10_000 });
      await expect(answerRegion(page), one.name).toHaveCount(0);
      await expect(sourcesHeading(page), one.name).toHaveCount(0);
    }
    await context.close();
  }

  // a note deleted after the answer: its source opens nothing and says so
  freshState();
  const id = await seedNote(NOTE_RR);
  const first = await ownerPage(browser);
  await openKnowledgeBase(first.page);
  await openAsk(first.page);
  await typeAndAsk(first.page, Q1);
  await expect(sourcesList(first.page)).toBeVisible({ timeout: 10_000 });
  expect((await ownerSend("DELETE", API + "?id=" + id)).status).toBe(200);
  await button(sourcesList(first.page), NOTE_RR.title).click();
  await expect(askScreen(first.page)).toHaveCount(0);
  await expect(notesScreen(first.page).getByRole("alert").filter({ hasText: NOTE_GONE })).toBeVisible();
  await expect(h3(first.page, "Edit note")).toHaveCount(0);
  await first.context.close();

  // and a post deleted after the answer
  freshState();
  await savePost(P_PUB);
  const second = await ownerPage(browser);
  await openKnowledgeBase(second.page);
  await openAsk(second.page);
  await typeAndAsk(second.page, Q_BTREE);
  await expect(sourcesList(second.page)).toBeVisible({ timeout: 10_000 });
  await removePost(P_PUB.slug);
  await button(sourcesList(second.page), P_PUB.title).click();
  await expect(second.page.getByRole("alert").filter({ hasText: ENTRY_GONE })).toHaveCount(1);
  await expect(h3(second.page, "Edit entry")).toHaveCount(0);
  await second.context.close();
});

test("E2E-ACC-21: an edited note whose new text cannot be set up is never answered from its old text, and a deleted note or post is never in an answer or source list (§5.5)", async ({ browser }) => {
  freshState();
  const id = await seedNote(NOTE_RR);
  expect(((await askAll(Q1)).json as AnyAnswer).answer).toBe(BUILT_10);

  // the new text is refused by the search service at set-up: the note is saved, flagged, and answers nothing from the old text
  mark(EMBED_DIR, "refuse-text", "20 ms");
  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);
  await openNote(page, NOTE_RR.title);
  await field(page, "Text").fill(NOTE_RR_NEW.text);
  await button(page, "Save").click();
  await expect(h3(page, "Notes")).toBeVisible();
  await expect(statusOf(page, NOTE_RR.title, "Not yet searchable")).toBeVisible({ timeout: 30_000 });
  await expect(statusOf(page, NOTE_RR.title, "Searchable")).toHaveCount(0);
  expect((await readNote(id)).text, "the new text is saved").toBe(NOTE_RR_NEW.text);
  forget();
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(askScreen(page).getByText(NOT_COVERED, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(askScreen(page)).not.toContainText("10 ms");
  await expect(sourcesHeading(page)).toHaveCount(0);
  expect(answerLines(), "the old text reached no answer request").toHaveLength(0);

  // once searching is set up again the new text, and only it, answers
  unmark(EMBED_DIR, "refuse-text");
  await openNotesArea(page);
  await button(page, "Rebuild searching").click();
  await expect(statusOf(page, NOTE_RR.title, "Searchable")).toBeVisible({ timeout: 60_000 });
  forget();
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toContainText("time slice of 20 ms", { timeout: 10_000 });
  await expect(answerRegion(page)).not.toContainText("10 ms");
  expect(lastContent()).not.toContain("10 ms");
  await context.close();

  // deleted notes and posts leave answers and source lists at once
  freshState();
  const idDb = await seedNote(N_DB);
  await seedNote(NOTE_RR);
  await savePost(P_PUB);
  const both = await askAll(Q_BTREE);
  expect(titlesOf(both.json)).toEqual([N_DB.title, P_PUB.title]);
  expect((await ownerSend("DELETE", API + "?id=" + idDb)).status).toBe(200);
  await removePost(P_PUB.slug);
  forget();
  const gone = await askAll(Q_BTREE);
  expect(gone.json).toEqual({ status: "not-covered" });
  expect(gone.text).not.toContain(N_DB.title);
  expect(gone.text).not.toContain(P_PUB.title);
  expect(answerLines()).toHaveLength(0);
  expect(((readDbFile().study_note_parts ?? []) as { noteId: string }[]).some((p) => p.noteId === idDb)).toBe(false);
  expect(((readDbFile().post_search_parts ?? []) as { postSlug: string }[]).some((p) => p.postSlug === P_PUB.slug)).toBe(false);
  const other = await askAll(Q1);
  expect(titlesOf(other.json)).toEqual([NOTE_RR.title]);
});

test("E2E-ACC-22: saving a note never loses or overwrites other content, and if searching cannot be set up the note is still saved and flagged not yet searchable (§5.6)", async ({ browser }) => {
  freshState();
  const idA = await seedNote(NOTE_TRI);
  await savePost(P_PUB);
  const profile = await ownerSend("PUT", "/api/admin/profile/", {
    name: "Keep Me",
    headline: "Keep headline",
    about: ["Keep about"],
    photo: "",
    email: "keep@example.test",
    resumeLink: "",
    socialLinks: [],
  });
  expect(profile.status).toBe(200);
  const skip = ["study_notes", "study_note_parts", "entryHistory", "usageNow"];
  const rest = (): string => {
    const db = readDbFile();
    for (const key of skip) delete db[key];
    return JSON.stringify(db);
  };
  const recordOf = (id: string): string => JSON.stringify(((readDbFile().study_notes ?? []) as { id: string }[]).find((n) => n.id === id));
  const otherBefore = rest();
  const noteABefore = recordOf(idA);
  expect(noteABefore).not.toBe("undefined");

  const { context, page } = await ownerPage(browser);
  await openKnowledgeBase(page);

  // search service down at save
  mark(EMBED_DIR, "down");
  await button(page, "Add note").click();
  await fillNote(page, NOTE_RR);
  await button(page, "Save").click();
  await expect(alertOf(page, DOWN)).toBeVisible();
  await expect(statusOf(page, NOTE_RR.title, "Not yet searchable")).toBeVisible();
  await expect(button(regionOf(page, NOTE_RR.course), NOTE_RR.title)).toBeVisible();
  unmark(EMBED_DIR, "down");

  // key missing at save, on an edit of the same note
  mark(EMBED_DIR, "unset");
  await openNote(page, NOTE_RR.title);
  await field(page, "Text").fill(NOTE_RR_NEW.text);
  await button(page, "Save").click();
  await expect(alertOf(page, NO_KEY)).toBeVisible();
  await expect(statusOf(page, NOTE_RR.title, "Not yet searchable")).toBeVisible();
  unmark(EMBED_DIR, "unset");

  // the notes are intact after a reload, other content is untouched, and the note before it was never changed
  await page.reload();
  await openKnowledgeBase(page);
  await expect(button(regionOf(page, NOTE_RR.course), NOTE_RR.title)).toBeVisible();
  await expect(button(regionOf(page, NOTE_TRI.course), NOTE_TRI.title)).toBeVisible();
  const list = ((await ownerSend("GET", API)).json as { notes: { id: string; title: string }[] }).notes;
  const saved = list.find((n) => n.title === NOTE_RR.title);
  expect(saved, "the note is stored").toBeDefined();
  expect((await readNote((saved as { id: string }).id)).text).toBe(NOTE_RR_NEW.text);
  expect(rest(), "no other content changed").toBe(otherBefore);
  expect(recordOf(idA), "the other note is byte for byte the same").toBe(noteABefore);

  // a save that cannot reach the database keeps what was typed, and loses nothing already stored
  await button(page, "Add note").click();
  await fillNote(page, NOTE_PHO);
  dbBreak();
  await button(page, "Save").click();
  await expect(notesScreen(page).getByRole("alert").filter({ hasText: SAVE_FAILED })).toBeVisible();
  await expect(field(page, "Title")).toHaveValue(NOTE_PHO.title);
  await expect(field(page, "Text")).toHaveValue(NOTE_PHO.text);
  dbFix();
  await button(page, "Save").click();
  await expect(textOf(page, "Note saved")).toBeVisible();
  expect(((await ownerSend("GET", API)).json as { notes: unknown[] }).notes).toHaveLength(3);
  expect(recordOf(idA)).toBe(noteABefore);

  // the owner can rebuild searching and every note becomes searchable
  await button(page, "Rebuild searching").click();
  await expect(statusOf(page, NOTE_RR.title, "Searchable")).toBeVisible({ timeout: 60_000 });
  await expect(textOf(page, "3 of 3 notes searchable")).toBeVisible({ timeout: 60_000 });
  await context.close();
});

test("E2E-ACC-23: a note keeps its last 20 saves, a restore writes back through the normal save, and a save that is gone or belongs to another note cannot be restored (§5.7)", async () => {
  freshState();
  const other = await saveOnly({ title: "Other 1", course: "COMP2521", text: "Other text 1" });
  expect(await putNote(other, { title: "Other 2", course: "COMP2521", text: "Other text 2" })).toBe(200);
  const n = await saveOnly({ title: "Save 1", course: "COMP2521", text: "Text 1" });
  for (let i = 2; i <= 21; i++) expect(await putNote(n, { title: "Save " + i, course: "COMP2521", text: "Text " + i })).toBe(200);
  type Version = { id: string; title: string; current: boolean };
  const listOf = async (id: string): Promise<Version[]> =>
    ((await ownerSend("GET", HISTORY_API + "?id=" + id)).json as { versions: Version[] }).versions;
  const at21 = await listOf(n);
  expect(at21).toHaveLength(20);
  expect(at21[0].title).toBe("Save 21");
  expect(at21[19].title).toBe("Save 2");
  const oldest = at21[19].id;
  const newest = at21[0].id;

  expect(await putNote(n, { title: "Save 22", course: "COMP2521", text: "Text 22" })).toBe(200);
  const at22 = await listOf(n);
  expect(at22).toHaveLength(20);
  expect(at22.map((v) => v.title)).not.toContain("Save 2");
  const dropped = await ownerSend("POST", HISTORY_API, { id: n, versionId: oldest });
  expect(dropped.status, "a save past the last 20 cannot be restored").toBe(404);
  const current = await ownerSend("POST", HISTORY_API, { id: n, versionId: at22[0].id });
  expect(current.status, "the current save is not a restore").toBe(400);
  const strangerVersion = (await listOf(other))[1].id;
  const mixed = await ownerSend("POST", HISTORY_API, { id: n, versionId: strangerVersion });
  expect(mixed.status, "another note's save cannot be restored into this one").toBeGreaterThanOrEqual(400);
  expect(mixed.status).toBeLessThan(500);
  expect(newest).not.toBe(at22[0].id);
  const afterRefusals = await readNote(n);
  expect([afterRefusals.title, afterRefusals.text], "the refusals changed nothing").toEqual(["Save 22", "Text 22"]);
  expect(await listOf(n)).toHaveLength(20);
  expect((await readNote(other)).title).toBe("Other 2");

  // a real restore goes through the normal save: it is a new top save, the note holds the old content, and searching is set up again
  const target = at22[at22.length - 1];
  const restored = await ownerSend("POST", HISTORY_API, { id: n, versionId: target.id });
  expect(restored.status).toBe(200);
  expect(restored.json).toEqual({ restored: true });
  const after = await listOf(n);
  expect(after).toHaveLength(20);
  expect(after[0].title).toBe(target.title);
  expect(after[0].current).toBe(true);
  expect(after[1].title).toBe("Save 22");
  const restoredNote = await readNote(n);
  expect([restoredNote.title, restoredNote.text]).toEqual([target.title, "Text " + target.title.slice(5)]);
  expect((await setUp(n)).json).toEqual({ searchable: true });
});

test("E2E-ACC-24: a question and its answer are never stored or logged, whether it is answered, not covered, failed or refused, and only a count of use is kept (§5.8)", async () => {
  freshState();
  setClock(T1);
  await seedNote(NOTE_RR);
  const stamp = "zorblatquux-9921";
  const marks = { answer: "ANSWERMARK-1123", study: "STUDYMARK-2234", summary: "SUMMARYMARK-3345" };
  mark(ANSWER_DIR, "reply-text", "The " + marks.answer + " says ten");
  const answered = await askAll(Q1 + " " + stamp + " answered");
  expect((answered.json as AnyAnswer).status).toBe("answered");
  unmark(ANSWER_DIR, "reply-text");
  expect((await askAll(QCAP + " " + stamp + " notcovered")).json).toEqual({ status: "not-covered" });
  mark(ANSWER_DIR, "down");
  expect((await askAll(Q1 + " " + stamp + " failed")).status).toBe(503);
  unmark(ANSWER_DIR, "down");
  const refusedBody = await askAll(Q1.repeat(100) + stamp);
  expect(refusedBody.status).toBe(400);
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ items: [{ prompt: marks.study, answer: marks.study + "A", source: 1 }] }));
  expect((await study({ kind: "quiz", course: NOTE_RR.course, topic: stamp + " round robin" })).status).toBe(200);
  mark(ANSWER_DIR, "reply-text", JSON.stringify({ summary: marks.summary, sources: [1] }));
  expect((await summarise({ course: NOTE_RR.course, topic: stamp + " round robin" })).status).toBe(200);

  const everything: { where: string; text: string }[] = [
    { where: "the database file", text: fs.readFileSync(DB_FILE, "utf8") },
    { where: "the usage file", text: fs.readFileSync(USAGE_FILE, "utf8") },
  ];
  const folder = path.dirname(DB_FILE);
  const prefix = path.basename(DB_FILE);
  for (const name of fs.readdirSync(folder)) {
    if (name.startsWith(prefix) && name !== prefix && name !== prefix + ".usage.json") {
      everything.push({ where: name, text: fs.readFileSync(path.join(folder, name), "utf8") });
    }
  }
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else everything.push({ where: full, text: fs.readFileSync(full, "utf8") });
    }
  };
  if (fs.existsSync(STORE_DIR)) walk(STORE_DIR);
  for (const file of everything) {
    for (const needle of [stamp, ...Object.values(marks)]) expect(file.text, `${file.where} holds no ${needle}`).not.toContain(needle);
  }
  const rows = usageRows();
  for (const row of rows) expect(Object.keys(row).sort(), "a count row holds a day, a kind and a number only").toEqual(["day", "kind", "uses"]);
  expect(rows).toEqual([
    { day: "2026-12-02", kind: "question", uses: 2 },
    { day: "2026-12-02", kind: "study", uses: 2 },
  ]);
  const usage = await ownerSend("GET", USAGE_API);
  expect(usage.json).toEqual({ questions: { today: 2, month: 2 }, study: { today: 2, month: 2 } });
  expect(usage.text).not.toContain(stamp);

  // the server's own route code writes nothing and logs nothing
  for (const file of [
    "src/lib/server/askStore.ts",
    "src/lib/server/studyStore.ts",
    "src/lib/server/summaryStore.ts",
    "src/lib/server/usageStore.ts",
    "src/lib/server/answer.ts",
    "src/lib/server/embedding.ts",
    "src/app/api/admin/study-notes/ask/route.ts",
    "src/app/api/admin/study-notes/study/route.ts",
    "src/app/api/admin/study-notes/summary/route.ts",
    "src/app/api/admin/study-notes/usage/route.ts",
  ]) {
    const text = read(file);
    expect(text, `${file} logs nothing`).not.toContain("console.");
  }
  for (const file of ["src/lib/server/askStore.ts", "src/lib/server/studyStore.ts", "src/lib/server/summaryStore.ts"]) {
    for (const forbidden of ["writeFile", "appendFile", "localStorage"]) expect(read(file), `${file} holds no ${forbidden}`).not.toContain(forbidden);
  }
});

test("E2E-ACC-25: only note text, post text and the owner's question are sent to the two services: nothing of the profile, images, experience, projects, certifications, tech stack or posts' other fields, and no email address (§5.9)", async () => {
  freshState();
  setClock(T1);
  const adminEmail = setting("ADMIN_EMAIL");
  expect(adminEmail, "the test run sets ADMIN_EMAIL").not.toBe("");
  const profile = await ownerSend("PUT", "/api/admin/profile/", {
    name: "MARK-NAME-7f3a",
    headline: "MARK-HEADLINE-7f3a",
    about: ["MARK-ABOUT-7f3a"],
    photo: "",
    email: "mark-email-7f3a@example.test",
    resumeLink: "",
    socialLinks: [],
  });
  expect(profile.status).toBe(200);
  for (const [url, content] of [
    ["/api/admin/experience/", { year: "2022", title: "MARK-EXP-7f3a", company: "MARK-EXPCO-7f3a", duration: "2 years", description: "Did the work", details: [] }],
    ["/api/admin/projects/", { title: "MARK-PROJ-7f3a", shortDesc: "x", description: [], tech: [], github: "", demo: "" }],
    ["/api/admin/certifications/", { name: "MARK-CERT-7f3a", icon: "/badges/a.png", url: "https://example.test/a" }],
    ["/api/admin/tech-stack/", { category: "MARK-STACK-7f3a", tools: [{ name: "Tool", icon: "/icons/t.svg" }] }],
  ] as [string, unknown][]) {
    const saved = await ownerSend("POST", url, { position: 0, content });
    expect(saved.status, url).toBe(200);
  }
  await savePost({ ...P_PUB, excerpt: "MARK-EXCERPT-7f3a", tags: ["MARK-TAG-7f3a"], coverAlt: "MARK-ALT-7f3a" });
  const bio: NoteContent = { ...BIO_OSM, course: "MARKCOURSE-bio" };
  await seedNote(bio);
  await seedNote({ ...BIO_MEM, course: "MARKCOURSE-bio" });
  const rr: NoteContent = { ...NOTE_RR, course: "MARKCOURSE-os" };
  await seedNote(rr);

  const ran: Reply[] = [
    await askAll(Q1),
    await askAbout(Q1, "MARKCOURSE-os"),
    await askAll(Q_BTREE),
    await study({ kind: "quiz", course: "MARKCOURSE-bio", topic: "osmosis" }),
    await study({ kind: "flashcards", course: "MARKCOURSE-bio" }),
    await summarise({ course: "MARKCOURSE-bio", topic: "osmosis" }),
    await ownerSend("POST", SEARCH_API),
  ];
  for (const reply of ran) expect(reply.status).toBe(200);
  expect((ran[0].json as AnyAnswer).status).toBe("answered");
  expect((ran[2].json as AnyAnswer).status, "the post question was answered, so the post text did go out").toBe("answered");
  const all = wires();
  expect(all.length).toBeGreaterThan(10);
  for (const wire of all) {
    for (const forbidden of ["MARK-", "MARKCOURSE", "Excerpt", "2026-03-01", P_PUB.slug, adminEmail, "mallory", "@", "example.test"]) {
      expect(wire, `no outside request holds ${forbidden}`).not.toContain(forbidden);
    }
  }
  // what did go out is exactly note text, post text and the question
  const sentTexts = embedLines().flatMap((line) => line.input);
  expect(sentTexts).toContain(QI + Q1);
  expect(sentTexts).toContain(rr.title + "\n\n" + rr.text);
  expect(sentTexts).toContain(P_PUB.title + "\n\n" + P_PUB.body);
});

test("E2E-ACC-26: no API key or other secret reaches the repo, the browser, a page or a log, and the test run uses stand-ins and no real key (§5.10)", async ({ browser }) => {
  freshState();
  await seedNote(NOTE_RR);
  expect(setting("ANTHROPIC_API_KEY").startsWith(STAND_IN_PREFIX), "the answer key is a stand-in").toBe(true);
  expect(setting("DEEPINFRA_API_KEY").startsWith(STAND_IN_PREFIX), "the search key is a stand-in").toBe(true);
  expect(setting("POSTGRES_URL").startsWith(STAND_IN_PREFIX), "the database setting is a stand-in").toBe(true);
  expect(setting("SUPABASE_URL").startsWith(STAND_IN_PREFIX), "the storage setting is a stand-in").toBe(true);

  // the repo: no committed environment file, no key-shaped text, each key read in one file
  expect(git(["ls-files"]).split("\n").filter((f) => /(^|\/)\.env/.test(f)), "no environment file is committed").toEqual([]);
  expect(gitGrep(["-lE", "sk-ant-[A-Za-z0-9_-]{8,}|Bearer [A-Za-z0-9._-]{24,}|-----BEGIN [A-Z ]*PRIVATE KEY-----", "--", "src", "supabase", ".github", "playwright.config.ts", "CLAUDE.md", "Reference.md", "docs"])).toEqual([]);
  expect(gitGrep(["-l", "ANTHROPIC_API_KEY", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(gitGrep(["-l", "DEEPINFRA_API_KEY", "--", "src"])).toEqual(["src/lib/server/embedding.ts"]);
  for (const file of ["CLAUDE.md", "Reference.md"]) {
    for (const line of read(file).split("\n")) {
      expect(line, `${file} names no setting with a value`).not.toMatch(/(ANTHROPIC_API_KEY|DEEPINFRA_API_KEY|SUPABASE_SERVICE_ROLE_KEY|AUTH_SECRET|POSTGRES_URL)=\S/);
    }
  }

  // the browser: every page, script and response of a working session holds no key, no key directory and no provider address
  const { context, page } = await ownerPage(browser);
  const seen: { url: string; text: string }[] = [];
  page.on("response", (response) => {
    const type = response.request().resourceType();
    if (["script", "document", "fetch", "xhr", "stylesheet"].includes(type)) {
      void response.text().then(
        (text) => seen.push({ url: response.url(), text }),
        () => undefined,
      );
    }
  });
  await page.reload();
  await openKnowledgeBase(page);
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toBeVisible({ timeout: 10_000 });
  mark(ANSWER_DIR, "down");
  await typeAndAsk(page, Q1);
  await expect(askAlert(page)).toHaveText(UNAVAILABLE, { timeout: 10_000 });
  unmark(ANSWER_DIR, "down");
  await openStudy(page);
  await studyCourseRadio(page, "Operating Systems").click();
  await generateButton(page).click();
  await expect(itemList(page, "Quiz questions")).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(500);
  const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }));
  seen.push({ url: "the page", text: await page.content() }, { url: "the browser storage", text: storage });
  expect(seen.filter((one) => one.url.includes("/_next/static/")).length, "the panel's scripts were read").toBeGreaterThan(0);
  const needles = [
    setting("ANTHROPIC_API_KEY"),
    setting("DEEPINFRA_API_KEY"),
    ANSWER_DIR,
    EMBED_DIR,
    "ANTHROPIC_API_KEY",
    "DEEPINFRA_API_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "x-api-key",
    "sk-ant",
    "api.anthropic.com",
    "api.deepinfra.com",
    "AUTH_SECRET",
    setting("AUTH_SECRET"),
  ];
  for (const needle of needles) expect(needle, "a value to look for").not.toBe("");
  for (const one of seen) {
    for (const needle of needles) expect(one.text, `${one.url} holds no ${needle}`).not.toContain(needle);
  }
  await context.close();

  // the logs: no knowledge base server file writes to the console, and the one database log line is built from a stage and an error type
  const touched = git(["diff", "--name-only", baseCommit(), "HEAD", "--", "src/lib/server", "src/app/api"]).split("\n").filter((f) => f.endsWith(".ts"));
  expect(touched.length).toBeGreaterThan(10);
  for (const file of touched) {
    if (file === "src/lib/server/database.ts") continue;
    expect(read(file), `${file} writes nothing to the console`).not.toContain("console.");
  }
  const logLines = read("src/lib/server/database.ts").split("\n").filter((line) => line.includes("console."));
  expect(logLines.map((l) => l.trim())).toEqual(["console.error(line);"]);
});

test("E2E-ACC-27: no new package is added and no other outside service is called (§5.11)", async ({ browser }) => {
  const base = baseCommit();
  const changed = git(["diff", "--name-only", base, "--", "package.json", "package-lock.json"]).split("\n").filter((l) => l !== "");
  expect(changed, "the dependency files are unchanged since before the goal").toEqual([]);
  const pkg = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  for (const name of names) expect(name, `${name} is no provider client`).not.toMatch(/anthropic|deepinfra|openai|voyage|pgvector|langchain|ollama|cohere|ai$/i);

  // the server reaches out from three files only, and the hosts written in the server code are the two providers and the storage stand-in
  expect(gitGrep(["-l", "fetch(", "--", "src/lib/server", "src/app/api", "src/lib/auth.ts"])).toEqual([
    "src/lib/server/answer.ts",
    "src/lib/server/embedding.ts",
    "src/lib/server/storage.ts",
  ]);
  const hosts = new Set<string>();
  for (const line of gitGrep(["-hoE", "https?://[A-Za-z0-9.-]+", "--", "src/lib/server", "src/app/api"])) hosts.add(line.replace(/^https?:\/\//, ""));
  expect([...hosts].sort()).toEqual(["api.anthropic.com", "api.deepinfra.com", "stand-in.invalid"]);
  expect(gitGrep(["-l", "api.anthropic.com", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(gitGrep(["-l", "api.deepinfra.com", "--", "src"])).toEqual(["src/lib/server/embedding.ts"]);

  // the browser, using the whole knowledge base, talks to this site only
  freshState();
  await seedNote(NOTE_RR);
  await savePost(P_PUB);
  const { context, page } = await ownerPage(browser);
  const outside: string[] = [];
  const origin = new URL(baseUrlOf()).origin;
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith(origin) && !url.startsWith("data:") && !url.startsWith("blob:") && !url.startsWith("about:")) outside.push(url);
  });
  await page.reload();
  await openKnowledgeBase(page);
  await openAsk(page);
  await typeAndAsk(page, Q1);
  await expect(answerRegion(page)).toBeVisible({ timeout: 10_000 });
  await openStudy(page);
  await studyCourseRadio(page, "Operating Systems").click();
  await generateButton(page).click();
  await expect(itemList(page, "Quiz questions")).toBeVisible({ timeout: 10_000 });
  await summariseButton(page).click();
  await expect(summaryBox(page)).toBeVisible({ timeout: 10_000 });
  const fonts = outside.filter((url) => !/fonts\.(googleapis|gstatic)\.com/.test(url));
  expect(fonts, "the knowledge base makes no request to another site").toEqual([]);
  await context.close();
});

test("E2E-ACC-28: the public site is unchanged: no public file differs from before the goal, none imports knowledge base or admin code, and no public page loads any of it (§5.12)", async ({ browser }) => {
  const base = baseCommit();
  const changed = [
    ...git(["diff", "--name-only", base]).split("\n"),
    ...git(["ls-files", "--others", "--exclude-standard"]).split("\n"),
  ].filter((f) => f !== "");
  expect(changed.length, "the goal changed files").toBeGreaterThan(20);
  const publicFile = [
    /^src\/app\/(page|layout|not-found)\.tsx$/,
    /^src\/app\/(globals\.css|robots\.ts|sitemap\.ts|favicon\.ico)$/,
    /^src\/app\/(blog|rss\.xml)\//,
    /^src\/app\/components\/(?!admin\/)/,
    /^src\/lib\/(site|markdown|public[A-Za-z]+)\.ts$/,
    /^src\/lib\/blog\//,
    /^src\/lib\/server\/(public[A-Za-z]+|keptRead)\.ts$/,
    /^src\/app\/api\/admin\/publish\//,
    /^(next\.config\.ts|vercel\.json|package\.json|package-lock\.json)$/,
    /^public\//,
  ];
  const touchedPublic = changed.filter((file) => publicFile.some((pattern) => pattern.test(file)));
  expect(touchedPublic, "no public file was changed by the goal").toEqual([]);

  // nothing public imports the knowledge base, the admin code, or the sign-in code
  const kbModules = /study-notes|study_notes|noteStore|noteSearch|askStore|studyStore|summaryStore|usageStore|postSearchStore|answer"|embedding"|lib\/admin|lib\/auth|NotesEditor|AskPanel|StudyPanel|KnowledgeBase|UsageLine|SummaryView/;
  const publicSources = git(["ls-files", "src/app", "src/lib"])
    .split("\n")
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .filter((f) => publicFile.some((pattern) => pattern.test(f)))
    // the Publish route is an owner-only admin route: it is checked for change above, and it signs the owner in by design
    .filter((f) => !/^src\/app\/api\/admin\//.test(f));
  expect(publicSources.length).toBeGreaterThan(20);
  for (const file of publicSources) {
    for (const line of read(file).split("\n")) {
      if (/^\s*(import|export)\b.*\bfrom\b|^\s*import\s+["']/.test(line)) {
        expect(line, `${file} imports no knowledge base, admin or sign-in code`).not.toMatch(kbModules);
      }
    }
  }
  for (const file of ["src/app/page.tsx", "src/app/blog/page.tsx", "src/app/blog/[slug]/page.tsx", "src/app/rss.xml/route.ts", "src/app/sitemap.ts"]) {
    expect(read(file), `${file} reads no cookie and calls no sign-in`).not.toMatch(/\bcookies\(|\bheaders\(|\bauth\(/);
  }

  // what the public pages send to a browser holds no knowledge base code: not their markup, not any script they load
  freshState();
  await savePost(P_PUB);
  const context = await browser.newContext({ baseURL: baseUrlOf() });
  const page = await context.newPage();
  const bundles: { url: string; text: string }[] = [];
  page.on("response", (response) => {
    if (["script", "document"].includes(response.request().resourceType())) {
      void response.text().then(
        (text) => bundles.push({ url: response.url(), text }),
        () => undefined,
      );
    }
  });
  for (const url of ["/", "/blog/", "/blog/" + P_PUB.slug + "/"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    bundles.push({ url: "markup of " + url, text: await page.content() });
  }
  expect(bundles.filter((b) => b.url.includes("/_next/static/")).length, "the public scripts were read").toBeGreaterThan(0);
  const markers = [
    "Ask your notes",
    "Study from your notes",
    "Summarise from your notes",
    "Knowledge base",
    "study-notes",
    "Rebuild searching",
    "Entry history",
    "/api/admin/",
    "Questions today",
  ];
  for (const one of bundles) {
    for (const marker of markers) expect(one.text, `${one.url} holds no ${marker}`).not.toContain(marker);
  }
  await context.close();
});

test("E2E-ACC-29: every knowledge base screen fits 375 pixels with no sideways scrolling and reads in the light and dark themes using only the stylesheet's tokens (§5.13)", async ({ browser }) => {
  freshState();
  setClock(T1);
  const long: NoteContent = {
    title: "Supercalifragilistic".repeat(5),
    course: "Interdisciplinary".repeat(4),
    text: "Round robin gives each process a time slice of 10 ms " + "w".repeat(220),
  };
  const idLong = await seedNote(long);
  await seedNote(BIO_OSM);
  await seedNote(BIO_MEM);
  await savePost(P_PUB);
  expect(await putNote(idLong, { ...long, text: long.text + " edited" })).toBe(200);
  expect(await setUp(idLong)).toEqual(expect.objectContaining({ status: 200 }));
  for (const theme of ["light", "dark"] as const) {
    // each theme starts from the same figures, because the steps below ask and study
    seedUsage([{ day: "2026-12-02", kind: "question", uses: 2 }, { day: "2026-12-02", kind: "study", uses: 12345678901 }]);
    const { context, page } = await ownerPage(browser, 375, { light: true });
    await openKnowledgeBase(page);
    await setTheme(page, theme);
    const fits = async (screen: string): Promise<void> => {
      expect(await themeOf(page), `${screen}: theme`).toBe(theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${screen} (${theme}): the page does not scroll sideways`).toBeLessThanOrEqual(375);
      const wide = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of Array.from(document.querySelectorAll("main *"))) {
          const box = el.getBoundingClientRect();
          if (box.width > 0 && box.height > 0 && (box.right > 375.5 || box.left < -0.5)) out.push(el.tagName + ":" + (el.textContent ?? "").slice(0, 30));
        }
        return out;
      });
      expect(wide, `${screen} (${theme}): nothing sticks out of the screen`).toEqual([]);
    };

    // the list, with the usage line, the long title and the status
    await expect(figure(page, "Study requests today (UTC): 12345678901")).toBeVisible();
    await expect(statusOf(page, long.title, "Searchable")).toBeVisible({ timeout: 60_000 });
    await fits("notes list");
    expect(await contrastOf(figure(page, "Questions today (UTC): 2")), `usage contrast (${theme})`).toBeGreaterThanOrEqual(4.5);
    expect(await contrastOf(statusOf(page, long.title, "Searchable")), `status contrast (${theme})`).toBeGreaterThanOrEqual(4.5);

    // the form and the saved versions of a note with two saves
    await openNote(page, long.title);
    await fits("note form");
    await historyButton(page).click();
    await expect(savedItems(page)).toHaveCount(2);
    await fits("saved versions");
    expect(await contrastOf(savedItems(page).nth(1).locator("time")), `history contrast (${theme})`).toBeGreaterThanOrEqual(4.5);
    await leaveEditor(page);

    // an answer with note and post sources
    await openAsk(page);
    await typeAndAsk(page, Q1 + " " + Q_BTREE);
    await expect(answerRegion(page)).toBeVisible({ timeout: 10_000 });
    await expect(sourcesList(page)).toBeVisible();
    await fits("answer");
    expect(await contrastOf(answerRegion(page)), `answer contrast (${theme})`).toBeGreaterThanOrEqual(4.5);

    // study items, then a summary
    await openStudy(page);
    await studyCourseRadio(page, "Biology").click();
    await generateButton(page).click();
    await expect(itemList(page, "Quiz questions")).toBeVisible({ timeout: 10_000 });
    await button(itemList(page, "Quiz questions").getByRole("listitem").first(), "Show answer").click();
    await fits("quiz");
    await summariseButton(page).click();
    await expect(summaryBox(page)).toBeVisible({ timeout: 10_000 });
    await fits("summary");
    expect(await contrastOf(summaryBox(page).locator("p").first()), `summary contrast (${theme})`).toBeGreaterThanOrEqual(4.5);
    await context.close();
  }

  // only the stylesheet's tokens: no colour value, no dark: variant, no local storage of anything in the screens' own files
  const files = [
    "src/app/components/admin/notes.module.css",
    "src/app/components/admin/KnowledgeBase.tsx",
    "src/app/components/admin/NotesEditor.tsx",
    ...askPanelFiles().map((part) => part.file),
    "src/app/components/admin/StudyPanel.tsx",
    "src/app/components/admin/SummaryView.tsx",
    "src/app/components/admin/UsageLine.tsx",
  ];
  for (const file of files) {
    const text = read(file);
    expect(text, `${file} holds no hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    for (const forbidden of ["rgb(", "rgba(", "hsl(", "hsla(", "dark:", "oklch(", "lab("]) expect(text, `${file} holds no ${forbidden}`).not.toContain(forbidden);
  }
  expect(read("src/app/components/admin/notes.module.css")).toContain("var(--");
});

// =====================================================================================================================
// Publish: the sharpest public case is covered above in E2E-ACC-18. Everything in §7 and the real-service outcomes are
// manual and are listed in docs/requirements/knowledge-base-acceptance.md.
// =====================================================================================================================
