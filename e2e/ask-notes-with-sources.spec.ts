import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file, one stand-in search directory and one
// stand-in answer directory, so every test that uses them starts with dbReset() and resetDirs(). Never run this file in
// parallel with e2e/study-notes-by-course.spec.ts or e2e/notes-searchable-by-meaning.spec.ts, which also reset the
// database file.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const ASK_API = "/api/admin/study-notes/ask/";
const PANEL = "/bright-warm-greenhouse/";

type NoteContent = { title: string; course: string; text: string };
const Q1 = "How long is a round robin time slice?";
const QCAP = "What is the capital of Australia?";
const NOTE_RR: NoteContent = { title: "Process scheduling", course: "Operating Systems", text: "Round robin gives each process a time slice of 10 ms" };
const NOTE_TRI: NoteContent = { title: "Triangles", course: "Maths", text: "A triangle has three sides" };
const NOTE_PHO: NoteContent = { title: "Photosynthesis", course: "Biology", text: "Plants turn light into sugar" };
const BUILT_10 = "From your notes: Round robin gives each process a time slice of 10 ms";
const BUILT_20 = "From your notes: Round robin gives each process a time slice of 20 ms";
const NOT_COVERED = "Your notes do not cover this question.";
const UNAVAILABLE = "Answers are not available right now. Your notes are saved.";
const TOO_LONG = "Enter a question of 1000 characters or fewer";
const INSTRUCTION = "Given a question about the owner's study notes, retrieve the note passages that answer it";
const PREFIXED = (q: string): string => "Instruct: " + INSTRUCTION + "\nQuery:" + q;

// Referenced by the rows of the later Steps of this feature, which share these fixtures.
void [SEARCH_API, ASK_API, PANEL, Q1, QCAP, NOTE_RR, NOTE_TRI, NOTE_PHO, BUILT_10, BUILT_20, NOT_COVERED, UNAVAILABLE, TOO_LONG, PREFIXED];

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

void [otherCookie, mark, unmark, embedLines, answerLines, forget];

// The owner `POST` of one note, then its set-up for searching; returns the note id.
async function seedNote(request: APIRequestContext, note: NoteContent): Promise<string> {
  const saved = await request.fetch(API, {
    method: "POST",
    headers: { cookie: await ownerCookie(), "content-type": "application/json" },
    data: JSON.stringify({ note }),
    maxRedirects: 0,
  });
  expect(saved.status(), "seed status").toBe(200);
  const id = ((await saved.json()) as { id: string }).id;
  expect(id, "seed id").toBeTruthy();
  const searching = await request.fetch(SEARCH_API + "?id=" + id, {
    method: "POST",
    headers: { cookie: await ownerCookie() },
    maxRedirects: 0,
  });
  expect(searching.status(), "set-up status").toBe(200);
  expect(await searching.json()).toEqual(expect.objectContaining({ searchable: true }));
  return id;
}

// One question to the ask route; the owner's cookie unless another is given.
async function ask(
  request: APIRequestContext,
  question: unknown,
  cookie?: string,
): Promise<{ status: number; json: unknown }> {
  const res = await request.fetch(ASK_API, {
    method: "POST",
    headers: { cookie: cookie ?? (await ownerCookie()), "content-type": "application/json" },
    data: JSON.stringify({ question }),
    maxRedirects: 0,
  });
  return { status: res.status(), json: await res.json().catch(() => null) };
}

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');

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
void [seedNote, ask, openAsk, dbReset];

/** The lines of one `## ` block of a document, up to the next `## ` heading. */
function blockUnder(lines: string[], heading: string): string[] {
  const start = lines.indexOf(heading);
  expect(start, `the document has ${heading}`).toBeGreaterThanOrEqual(0);
  const block: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    block.push(line);
  }
  return block;
}

test("E2E-29: the standing documents say nine settings and name the answer key without a value, and the profile is left for the owner", () => {
  const readDoc = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const claude = readDoc("CLAUDE.md");
  for (const text of ["The site reads nine settings by name", "ANTHROPIC_API_KEY", "src/lib/server/answer.ts"]) {
    expect(claude, `CLAUDE.md contains ${text}`).toContain(text);
  }
  expect(claude, "CLAUDE.md no longer says eight settings").not.toContain("The site reads eight settings by name");

  const readme = readDoc("README.md");
  for (const text of ["The site reads nine settings by name", "ANTHROPIC_API_KEY"]) {
    expect(readme, `README.md contains ${text}`).toContain(text);
  }
  expect(readme, "README.md no longer says eight settings").not.toContain("eight settings");

  const reference = readDoc("Reference.md");
  const overview = readDoc("docs/features/OVERVIEW.md");
  const template = readDoc(".github/pull_request_template.md");
  const profile = readDoc(".claude/repo-profile.md");

  const block = blockUnder(template.split("\n"), "## Settings to set in Vercel");
  const names = [
    "AUTH_SECRET",
    "AUTH_GOOGLE_ID",
    "AUTH_GOOGLE_SECRET",
    "ADMIN_EMAIL",
    "POSTGRES_URL",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "DEEPINFRA_API_KEY",
    "ANTHROPIC_API_KEY",
  ];
  expect(block.filter((line) => line.startsWith("- "))).toEqual(names.map((name) => `- \`${name}\``));
  for (const line of block) expect(line, "no line of the settings block holds =").not.toContain("=");

  const assignment =
    /(AUTH_SECRET|AUTH_GOOGLE_ID|AUTH_GOOGLE_SECRET|ADMIN_EMAIL|POSTGRES_URL|SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|DEEPINFRA_API_KEY|ANTHROPIC_API_KEY)=\S/;
  const spec = readDoc("docs/features/ask-notes-with-sources/spec.md");
  const impact = readDoc("docs/features/ask-notes-with-sources/impact.md");
  for (const [name, content] of [
    ["CLAUDE.md", claude],
    ["README.md", readme],
    ["Reference.md", reference],
    ["OVERVIEW.md", overview],
    ["pull_request_template.md", template],
    ["repo-profile.md", profile],
    ["spec.md", spec],
    ["impact.md", impact],
  ] as const) {
    const bad = content.split("\n").filter((line) => assignment.test(line));
    expect(bad, `${name} has no setting set to a value`).toEqual([]);
  }

  expect(profile, "the profile still says seven settings").toContain("The site reads seven settings by name");
  expect(profile, "the profile is left for the owner").not.toContain("ANTHROPIC_API_KEY");
});

test("E2E-30: the answer service module holds the request contract, and the test run sets its key to a stand-in", () => {
  const ANSWER = "src/lib/server/answer.ts";
  expect(fs.existsSync(ANSWER), `${ANSWER} exists`).toBe(true);
  const source = fs.readFileSync(ANSWER, "utf8");
  for (const literal of [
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
  ]) {
    expect(source, `answer.ts contains ${literal}`).toContain(literal);
  }
  for (const name of ["ANSWER_MODEL", "NOT_COVERED_SENTINEL", "answerFromParts"]) {
    expect(source, `answer.ts exports ${name}`).toMatch(new RegExp(`export\\s+(?:async\\s+)?(?:function|const)\\s+${name}\\b`));
  }

  const config = fs.readFileSync("playwright.config.ts", "utf8");
  const lines = config.split("\n");
  const guard = lines.findIndex((line) => line.includes("if (process.env.TEST_WORKER_INDEX === undefined)"));
  const jsonReport = lines.findIndex((line) => line.includes("const jsonReport"));
  const settingLine = lines.findIndex((line) => line.includes("process.env.ANTHROPIC_API_KEY = "));
  expect(guard, "the guarded block exists").toBeGreaterThanOrEqual(0);
  expect(jsonReport, "const jsonReport exists").toBeGreaterThan(guard);
  expect(settingLine, "the ANTHROPIC_API_KEY line exists").toBeGreaterThan(guard);
  expect(settingLine, "the ANTHROPIC_API_KEY line sits before const jsonReport").toBeLessThan(jsonReport);
  expect(lines[settingLine]).toContain("stand-in:");

  const key = process.env.ANTHROPIC_API_KEY ?? "";
  expect(key, "the test run sets ANTHROPIC_API_KEY to a stand-in").toMatch(/^stand-in:/);
  expect(key, "the answer key differs from the search key").not.toBe(process.env.DEEPINFRA_API_KEY ?? "");
});
