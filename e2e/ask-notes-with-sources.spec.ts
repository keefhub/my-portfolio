import { spawnSync } from "node:child_process";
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

// ---------------------------------------------------------------------------------------------------------------
// Step 2: the question flow on the server (the ask route, the question embedding, the read, the answer request).
// ---------------------------------------------------------------------------------------------------------------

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

type Reply = { status: number; text: string; json: unknown };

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

/** One question to the ask route as the owner (or the cookie given), with the response text kept. */
async function askFull(request: APIRequestContext, question: unknown, cookie?: string): Promise<Reply> {
  return rawAsk(request, cookie ?? (await ownerCookie()), JSON.stringify({ question }));
}

async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
  const res = await request.fetch(url, {
    method,
    headers: { cookie: await ownerCookie(), ...(data === undefined ? {} : { "content-type": "application/json" }) },
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  return { status: res.status(), json: await res.json().catch(() => null) };
}

/** Owner `POST` of a note with no set-up; returns its id. */
async function saveOnly(request: APIRequestContext, note: NoteContent): Promise<string> {
  const saved = await ownerSend(request, "POST", API, { note });
  expect(saved.status, "save status").toBe(200);
  return (saved.json as { id: string }).id;
}

function freshState(): void {
  dbReset();
  resetDirs();
}

/** The user message content of the last request that reached the answer service. */
function lastContent(): string {
  const lines = answerLines();
  expect(lines.length, "the answer service got a request").toBeGreaterThan(0);
  const messages = lines[lines.length - 1].body.messages as { role: string; content: string }[];
  return messages[0].content;
}

test("E2E-03: a question is answered from the matching note alone, and only the question and that note's text reach the answer service", async ({ request }) => {
  freshState();
  const rrId = await seedNote(request, NOTE_RR);
  await seedNote(request, NOTE_TRI);
  forget();

  const reply = await askFull(request, Q1);
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({
    status: "answered",
    answer: BUILT_10,
    sources: [{ id: rrId, title: "Process scheduling", course: "Operating Systems" }],
  });

  const embeds = embedLines();
  expect(embeds).toHaveLength(1);
  expect(embeds[0].input).toEqual([PREFIXED(Q1)]);

  const answers = answerLines();
  expect(answers).toHaveLength(1);
  const body = answers[0].body as { model: string; messages: { role: string; content: string }[]; system: string };
  expect(body.model).toBe("claude-haiku-5-5");
  expect(body.messages).toHaveLength(1);
  expect(body.messages[0].role).toBe("user");
  expect(body.messages[0].content).toBe(
    "Question: How long is a round robin time slice?" +
      "\n\nNotes:\n\n" +
      "[1] Process scheduling\nRound robin gives each process a time slice of 10 ms",
  );
  const wire = JSON.stringify(answers[0].body);
  for (const secret of ["A triangle has three sides", "Operating Systems", "Maths", setting("ADMIN_EMAIL"), setting("ANTHROPIC_API_KEY"), setting("DEEPINFRA_API_KEY")]) {
    expect(secret, "a value to look for").not.toBe("");
    expect(wire, `the answer request does not hold ${secret}`).not.toContain(secret);
  }
  expect(body.system).toContain("NOT_COVERED");
});

test("E2E-08: a question the notes do not cover answers not-covered without calling the answer service", async ({ request }) => {
  for (const withNotes of [true, false]) {
    freshState();
    if (withNotes) {
      await seedNote(request, NOTE_TRI);
      await seedNote(request, NOTE_PHO);
    }
    forget();
    const reply = await askFull(request, QCAP);
    expect(reply.status, `status (notes: ${withNotes})`).toBe(200);
    expect(reply.json).toEqual({ status: "not-covered" });
    expect(reply.json as object).not.toHaveProperty("sources");
    expect(answerLines(), `no answer request (notes: ${withNotes})`).toHaveLength(0);
    expect(embedLines(), `one embedding (notes: ${withNotes})`).toHaveLength(1);
  }
});

test("E2E-09: only the model's exact NOT_COVERED reply (one final full stop allowed) is not-covered", async ({ request }) => {
  freshState();
  await seedNote(request, NOTE_RR);
  forget();

  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  const a = await askFull(request, Q1);
  expect(a.status).toBe(200);
  expect(a.json).toEqual({ status: "not-covered" });
  expect(answerLines()).toHaveLength(1);

  mark(ANSWER_DIR, "reply-text", "NOT_COVERED.\n");
  const b = await askFull(request, Q1);
  expect(b.status).toBe(200);
  expect(b.json).toEqual({ status: "not-covered" });
  expect(answerLines()).toHaveLength(2);

  mark(ANSWER_DIR, "reply-text", "The notes say NOT_COVERED maybe");
  const c = await askFull(request, Q1);
  expect(c.status).toBe(200);
  const cJson = c.json as { status: string; answer: string; sources: unknown[] };
  expect(cJson.status).toBe("answered");
  expect(cJson.answer).toBe("The notes say NOT_COVERED maybe");
  expect(cJson.sources).toHaveLength(1);
});

test("E2E-10: an edited and re-set-up note answers from its current text only", async ({ request }) => {
  freshState();
  const id = await seedNote(request, NOTE_RR);
  const first = await askFull(request, Q1);
  expect(first.status).toBe(200);
  expect((first.json as { answer: string }).answer).toBe(BUILT_10);

  const put = await ownerSend(request, "PUT", API + "?id=" + id, {
    note: { title: "Process scheduling", course: "Operating Systems", text: "Round robin gives each process a time slice of 20 ms" },
  });
  expect(put.status).toBe(200);
  const again = await ownerSend(request, "POST", SEARCH_API + "?id=" + id);
  expect(again.json).toEqual(expect.objectContaining({ searchable: true }));
  forget();

  const reply = await askFull(request, Q1);
  expect(reply.status).toBe(200);
  const json = reply.json as { answer: string; sources: { id: string }[] };
  expect(json.answer).toBe(BUILT_20);
  expect(json.answer).not.toContain("10 ms");
  expect(json.sources).toHaveLength(1);
  expect(json.sources[0].id).toBe(id);
  const content = lastContent();
  expect(content).toContain("20 ms");
  expect(content).not.toContain("10 ms");
});

test("E2E-11: a deleted note is never used or named in an answer", async ({ request }) => {
  freshState();
  const id = await seedNote(request, NOTE_RR);
  const first = await askFull(request, Q1);
  expect(first.status).toBe(200);
  const del = await ownerSend(request, "DELETE", API + "?id=" + id);
  expect(del.status).toBe(200);
  forget();

  const reply = await askFull(request, Q1);
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ status: "not-covered" });
  expect(reply.text).not.toContain("Process scheduling");
  expect(reply.text).not.toContain("10 ms");
  expect(answerLines()).toHaveLength(0);
});

test("E2E-12: a note not set up for searching, or whose text changed since, is never read", async ({ request }) => {
  for (const variant of ["never set up", "changed after set-up", "set-up failed"]) {
    freshState();
    if (variant === "never set up") {
      await saveOnly(request, NOTE_RR);
    } else if (variant === "changed after set-up") {
      const id = await seedNote(request, NOTE_RR);
      const put = await ownerSend(request, "PUT", API + "?id=" + id, {
        note: { title: "Process scheduling", course: "Operating Systems", text: "Round robin gives each process a time slice of 20 ms" },
      });
      expect(put.status).toBe(200);
    } else {
      mark(EMBED_DIR, "down", "");
      const id = await saveOnly(request, NOTE_RR);
      const setUp = await ownerSend(request, "POST", SEARCH_API + "?id=" + id);
      expect(setUp.json).toEqual({ searchable: false, cause: "unreachable" });
      unmark(EMBED_DIR, "down");
    }
    forget();
    const reply = await askFull(request, Q1);
    expect(reply.status, variant).toBe(200);
    expect(reply.json, variant).toEqual({ status: "not-covered" });
    expect(reply.text, variant).not.toContain("10 ms");
    expect(reply.text, variant).not.toContain("20 ms");
    expect(answerLines(), variant).toHaveLength(0);
  }
});

test("E2E-13: an unreachable or unconfigured service is a plain unavailable and never loses a note", async ({ request }) => {
  const cases: { name: string; apply: () => void; calls: number }[] = [
    { name: "answer service down", apply: () => mark(ANSWER_DIR, "down", ""), calls: 1 },
    { name: "answer key unset", apply: () => mark(ANSWER_DIR, "unset", ""), calls: 0 },
    { name: "search service down", apply: () => mark(EMBED_DIR, "down", ""), calls: 0 },
  ];
  for (const c of cases) {
    freshState();
    const id = await seedNote(request, NOTE_RR);
    forget();
    c.apply();
    const reply = await askFull(request, Q1);
    expect(reply.status, c.name).toBe(503);
    expect(reply.json, c.name).toEqual({ error: "unavailable" });
    expect(reply.text, c.name).not.toContain("Round robin");
    expect(reply.text, c.name).not.toContain("sources");
    expect(answerLines(), c.name).toHaveLength(c.calls);

    const list = await ownerSend(request, "GET", API);
    expect(list.status).toBe(200);
    const notes = (list.json as { notes: { id: string; title: string }[] }).notes;
    expect(notes.map((note) => note.id)).toContain(id);
    const one = await ownerSend(request, "GET", API + "?id=" + id);
    expect((one.json as { note: { text: string } }).note.text).toBe("Round robin gives each process a time slice of 10 ms");
  }
});

test("E2E-14: a failed read, search, or unusable answer is unavailable, never not-covered or an answer", async ({ request }) => {
  const cases: { name: string; apply: () => void; undo: () => void; noAnswerCall: boolean }[] = [
    { name: "database unreachable", apply: dbBreak, undo: dbFix, noAnswerCall: true },
    { name: "search unreachable", apply: searchDown, undo: searchUp, noAnswerCall: true },
    { name: "stop reason max_tokens", apply: () => mark(ANSWER_DIR, "stop-reason", "max_tokens"), undo: () => unmark(ANSWER_DIR, "stop-reason"), noAnswerCall: false },
    { name: "empty reply", apply: () => mark(ANSWER_DIR, "reply-text", ""), undo: () => unmark(ANSWER_DIR, "reply-text"), noAnswerCall: false },
  ];
  for (const c of cases) {
    freshState();
    await seedNote(request, NOTE_RR);
    forget();
    c.apply();
    const reply = await askFull(request, Q1);
    c.undo();
    expect(reply.status, c.name).toBe(503);
    expect(reply.json, c.name).toEqual({ error: "unavailable" });
    for (const word of ["not-covered", "answered", "From your notes"]) expect(reply.text, c.name).not.toContain(word);
    if (c.noAnswerCall) expect(answerLines(), c.name).toHaveLength(0);
  }
});

test("E2E-15: only the signed-in owner may ask, and the check runs before the body is read", async ({ request }) => {
  freshState();
  await seedNote(request, NOTE_RR);
  forget();
  const before = fs.readFileSync(DB_FILE, "utf8");
  const body = JSON.stringify({ question: Q1 });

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
    expect(reply.text).not.toContain("Round robin");
    expect(reply.text).not.toContain("Process scheduling");
  }
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  const get = await request.fetch(ASK_API, { method: "GET", headers: { cookie: await ownerCookie() }, maxRedirects: 0 });
  expect(get.status()).toBe(405);
});

test("E2E-17: a question of 1000 characters is accepted, a longer, blank or malformed one is invalid and costs nothing", async ({ request }) => {
  freshState();
  await seedNote(request, NOTE_RR);
  const q1000 = Q1 + " " + "a".repeat(1000 - Q1.length - 1);
  expect(Array.from(q1000)).toHaveLength(1000);
  const q1001 = q1000 + "a";
  forget();

  const exact = await askFull(request, q1000);
  expect(exact.status).toBe(200);
  expect((exact.json as { status: string }).status).toBe("answered");
  const padded = await askFull(request, " " + q1000 + " ");
  expect(padded.status).toBe(200);
  expect((padded.json as { status: string }).status).toBe("answered");
  const emoji = await askFull(request, "😀".repeat(1000));
  expect(emoji.status).toBe(200);
  expect(["answered", "not-covered"]).toContain((emoji.json as { status: string }).status);

  const embedsBefore = embedLines().length;
  const answersBefore = answerLines().length;
  const invalid: Reply[] = [
    await askFull(request, q1001),
    await askFull(request, "   "),
    await askFull(request, 5),
    await rawAsk(request, await ownerCookie(), "{}"),
    await askFull(request, "a\u0000b"),
    await askFull(request, "😀".repeat(1001)),
  ];
  for (const reply of invalid) {
    expect(reply.status, reply.text).toBe(400);
    expect(reply.json).toEqual({ error: "invalid" });
  }
  expect(embedLines().length, "no embedding for an invalid question").toBe(embedsBefore);
  expect(answerLines().length, "no answer request for an invalid question").toBe(answersBefore);
});

test("E2E-22: at most five notes and every matching piece of a note are sent, most relevant first", async ({ request }) => {
  freshState();
  const words = "alpha beta gamma delta epsilon zeta eta".split(" ");
  for (let i = 1; i <= 7; i += 1) {
    await seedNote(request, { title: "Cap note " + i, course: "Cap", text: words.slice(0, i).join(" ") });
  }
  forget();
  const capped = await askFull(request, words.join(" "));
  expect(capped.status).toBe(200);
  const sources = (capped.json as { sources: { title: string }[] }).sources;
  expect(sources.map((s) => s.title)).toEqual(["Cap note 7", "Cap note 6", "Cap note 5", "Cap note 4", "Cap note 3"]);
  const content = lastContent();
  for (const n of [3, 4, 5, 6, 7]) expect(content).toContain("Cap note " + n);
  expect(content).not.toContain("Cap note 2");
  expect(content).not.toContain("Cap note 1");

  freshState();
  await seedNote(request, {
    title: "Scheduling overview",
    course: "Operating Systems",
    text: "# Overview\nScheduling decides which process runs.\n# Policies\nRound robin scheduling uses time slices.\n# Metrics\nScheduling latency is measured in ms.",
  });
  forget();
  const multi = await askFull(request, "What is scheduling?");
  expect(multi.status).toBe(200);
  const multiSources = (multi.json as { sources: { title: string }[] }).sources;
  expect(multiSources).toHaveLength(1);
  expect(multiSources[0].title).toBe("Scheduling overview");
  const multiContent = lastContent();
  expect(multiContent).toContain("Scheduling decides which process runs.");
  expect(multiContent).toContain("Round robin scheduling uses time slices.");
  expect(multiContent).toContain("Scheduling latency is measured in ms.");
});

test("E2E-23: the search instruction goes in front of the question only, never a note or the answer request", async ({ request }) => {
  freshState();
  await seedNote(request, NOTE_RR);
  const setup = embedLines();
  expect(setup).toHaveLength(1);
  expect(setup[0].input).toEqual(["Process scheduling\n\nRound robin gives each process a time slice of 10 ms"]);
  for (const line of setup) for (const input of line.input) expect(input.startsWith("Instruct:")).toBe(false);
  forget();

  const reply = await askFull(request, Q1);
  expect(reply.status).toBe(200);
  const after = embedLines();
  expect(after).toHaveLength(1);
  expect(after[0].input).toEqual([
    "Instruct: Given a question about the owner's study notes, retrieve the note passages that answer it\nQuery:How long is a round robin time slice?",
  ]);
  const answers = answerLines();
  expect(answers).toHaveLength(1);
  expect(JSON.stringify(answers[0].body)).not.toContain("Instruct:");
});

test("E2E-24: a slow answer service ends in unavailable within about ten seconds", async ({ request }) => {
  test.setTimeout(20000);
  freshState();
  await seedNote(request, NOTE_RR);
  mark(ANSWER_DIR, "delay-ms", "30000");
  const started = Date.now();
  const reply = await askFull(request, Q1);
  const elapsed = Date.now() - started;
  expect(reply.status).toBe(503);
  expect(reply.json).toEqual({ error: "unavailable" });
  expect(elapsed, "waited for the answer service").toBeGreaterThanOrEqual(6000);
  expect(elapsed, "gave up in time").toBeLessThan(10000);
});

test("E2E-27: the answer key and provider names stay in their one file each, and the new files obey the source rules", () => {
  const grepFiles = (pattern: string, flags: string[]): string[] => {
    const r = spawnSync("git", ["grep", "--untracked", "-l", ...flags, "-e", pattern, "--", "src"], { encoding: "utf8" });
    if (r.status !== 0 && r.status !== 1) throw new Error(`git grep failed with status ${r.status}: ${r.stderr}`);
    return r.stdout.split("\n").filter((line) => line !== "").sort();
  };
  const read = (file: string): string => {
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    return fs.readFileSync(file, "utf8");
  };
  const none = (source: string, name: string, needles: string[]): void => {
    for (const needle of needles) expect(source, `${name} does not contain ${needle}`).not.toContain(needle);
  };

  expect(grepFiles("anthropic", ["-i"])).toEqual(["src/lib/server/answer.ts"]);
  expect(grepFiles("ANTHROPIC_API_KEY", [])).toEqual(["src/lib/server/answer.ts"]);
  expect(grepFiles("deepinfra", ["-i"])).toEqual(["src/lib/server/embedding.ts"]);

  const answer = read("src/lib/server/answer.ts");
  expect(answer.startsWith('import "server-only";')).toBe(true);
  for (const needle of ["process.env.ANTHROPIC_API_KEY", "fetch("]) expect(answer).toContain(needle);
  none(answer, "answer.ts", ["console.", "maxDuration", "localStorage"]);

  const store = read("src/lib/server/askStore.ts");
  expect(store.startsWith('import "server-only";')).toBe(true);
  none(store, "askStore.ts", ["fetch(", "process.env", "console.", "writeFile", "appendFile", "Anthropic"]);

  const route = read("src/app/api/admin/study-notes/ask/route.ts");
  for (const needle of ['export const dynamic = "force-dynamic"', "getPanelState("]) expect(route).toContain(needle);
  expect(route).toMatch(/export\s+(?:async\s+)?function\s+POST\b/);
  none(route, "route.ts", ["GET", "PUT", "PATCH", "DELETE", "maxDuration", "preferredRegion", "fetch(", "console."]);
  expect(route.indexOf("getPanelState("), "the owner check comes before the body is read").toBeLessThan(route.indexOf("request.json("));
  expect(route.indexOf("request.json("), "the route reads the body").toBeGreaterThan(-1);

  const askSource = read("src/lib/admin/ask.ts");
  none(askSource, "ask.ts", ["fetch(", "console.", "process.env", "server-only"]);

  const embedding = read("src/lib/server/embedding.ts");
  for (const needle of ["QUESTION_INSTRUCTION", "Instruct: "]) expect(embedding).toContain(needle);
  none(embedding, "embedding.ts", ["console."]);

  const maxDuration = spawnSync("git", ["grep", "--untracked", "-n", "maxDuration", "--", "src"], { encoding: "utf8" });
  expect(maxDuration.stdout.trim()).toBe("");
});
