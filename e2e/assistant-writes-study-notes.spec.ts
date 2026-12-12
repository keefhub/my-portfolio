import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SEARCH_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const NOTES = "/api/admin/study-notes/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER: Claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const OTHER: Claims = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function readDbFile(): Record<string, unknown> {
  if (!fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function setClock(iso: string): void {
  const content = readDbFile();
  content.taskTimeNow = iso;
  content.taskFinishNow = iso;
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  expect(SEARCH_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  setClock("2026-12-11T02:00:00.000Z");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  fs.mkdirSync(SEARCH_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
  for (const name of ["down", "unset", "received.jsonl"]) fs.rmSync(path.join(SEARCH_DIR, name), { force: true });
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (data !== undefined) {
    body = JSON.stringify(data);
    headers["content-type"] = "application/json";
  }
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
const ownerPost = async (request: APIRequestContext, instruction: string): Promise<Reply> =>
  send(request, await cookieOf(OWNER), "POST", ROUTE, { instruction });
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);

const RECEIVED = (): string => path.join(ANSWER_DIR, "received.jsonl");
function received(): { body: Record<string, unknown> }[] {
  if (!fs.existsSync(RECEIVED())) return [];
  return fs
    .readFileSync(RECEIVED(), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { body: Record<string, unknown> })
    .filter((entry) => entry.body?.model === "claude-sonnet-5-5");
}

// ---- fixtures (Decision 25) ----
type Note = { title: string; course: string; text: string };
const S1: Note = { title: "Subnetting basics", course: "Networking", text: "A /24 has 256 addresses, 254 of them usable" };
const S2: Note = { title: "Week 3", course: "Networking", text: "Routing basics for week three" };
const S3: Note = { ...S2, course: "Databases" };
const N1 = "add a note called Subnetting basics under course Networking: a /24 has 256 addresses, 254 of them usable";
const ADDREPLY = { kind: "note-add", title: "Subnetting basics", course: "Networking", text: "A /24 has 256 addresses, 254 of them usable", leftOut: [] };
const N2 = "in Subnetting basics, add that a /30 has 4 addresses, 2 of them usable";
const EDITREPLY = { kind: "note-edit", target: "Subnetting basics", targetCourse: null, set: {}, append: "A /30 has 4 addresses, 2 of them usable", leftOut: [] };
const EDITAFTER: Note = { title: "Subnetting basics", course: "Networking", text: "A /24 has 256 addresses, 254 of them usable\n\nA /30 has 4 addresses, 2 of them usable" };
const D1 = "delete my note Subnetting basics";
const DELREPLY = { kind: "note-delete", target: "Subnetting basics", targetCourse: null };
const UNCLEAR = "The assistant could not prepare a note change from that. Nothing was changed. Try rewording it.";
const NOTHING = "That would not change the note. Nothing was changed.";
const CANNOT =
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, and add, change or delete a subscription.";
const msg = (reason: string, text: string) => ({ kind: "message", reason, text });

async function seedNote(request: APIRequestContext, note: Note): Promise<string> {
  const r = await ownerSend(request, "POST", NOTES, { note });
  expect(r.status, "seed status").toBe(200);
  return (r.json as { id: string }).id;
}
async function listNotes(request: APIRequestContext): Promise<unknown[]> {
  const r = await ownerSend(request, "GET", NOTES);
  return (r.json as { notes: unknown[] }).notes;
}
async function getNote(request: APIRequestContext, id: string): Promise<unknown> {
  const r = await ownerSend(request, "GET", NOTES + "?id=" + id);
  return (r.json as { note: unknown }).note;
}
const searchReceived = (): string => path.join(SEARCH_DIR, "received.jsonl");

test.beforeEach(() => reset());

test("E2E-01 [guard]: the note instruction is refused before anything is sent when not the owner", async ({ request }) => {
  setReply(ADDREPLY);
  const none = await send(request, null, "POST", ROUTE, { instruction: N1 });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: N1 });
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(received()).toHaveLength(0);
});

test("E2E-02: an add instruction gives a read-only note-add proposal", async ({ request }) => {
  setReply(ADDREPLY);
  const r = await ownerPost(request, N1);
  expect(r.status).toBe(200);
  expect(r.headers["cache-control"]).toContain("no-store");
  expect(r.json).toEqual({ kind: "note-add", proposal: { content: S1, duplicate: false, note: null } });
  expect(await listNotes(request)).toHaveLength(0);
  expect(fs.existsSync(searchReceived())).toBe(false);
});

test("E2E-03: only the typed instruction and the date reach the answer service, never a saved note", async ({ request }) => {
  const idq = await seedNote(request, { title: "Quentin zeppelin notes", course: "Hidden Course Name", text: "Hidden body words" });
  setReply({ kind: "note-edit", target: "Quentin zeppelin notes", targetCourse: null, set: {}, append: "Shorter notes", leftOut: [] });
  const r = await ownerPost(request, "in Quentin zeppelin notes add shorter notes");
  const got = received();
  expect(got).toHaveLength(1);
  const sent = JSON.stringify(got[0].body);
  expect(sent).toContain("in Quentin zeppelin notes add shorter notes");
  expect(sent).toContain("2026-12-11");
  for (const bad of ["Hidden body words", "Hidden Course Name", idq]) expect(sent).not.toContain(bad);
  expect((r.json as { kind: string }).kind).toBe("note-edit");
});

test("E2E-04: a missing title, course or text is named and nothing is saved", async ({ request }) => {
  const rows: { instruction: string; t: unknown; c: unknown; x: unknown; text: string }[] = [
    { instruction: "add a note called Subnetting basics: a /24 has 256 addresses", t: "Subnetting basics", c: null, x: "A /24 has 256 addresses", text: "To add a note I also need a course. Nothing was saved." },
    { instruction: "add a note under course Networking: a /24 has 256 addresses", t: "   ", c: "Networking", x: "A /24 has 256 addresses", text: "To add a note I also need a title. Nothing was saved." },
    { instruction: "add a note called Subnetting basics under course Networking", t: "Subnetting basics", c: "Networking", x: null, text: "To add a note I also need the note text. Nothing was saved." },
    { instruction: "add a note called Subnetting basics", t: "Subnetting basics", c: null, x: null, text: "To add a note I also need a course and the note text. Nothing was saved." },
  ];
  for (const row of rows) {
    setReply({ kind: "note-add", title: row.t, course: row.c, text: row.x, leftOut: [] });
    const r = await ownerPost(request, row.instruction);
    expect(r.json, row.instruction).toEqual(msg("unclear", row.text));
    expect(await listNotes(request)).toHaveLength(0);
  }
});

test("E2E-05: a reply that is not what the owner typed or is malformed is unclear", async ({ request }) => {
  await seedNote(request, S1);
  const before = await listNotes(request);
  const A = "add a note called Subnetting basics under course Networking: a /24 has 256 addresses";
  const add = (o: Record<string, unknown>) => ({ ...ADDREPLY, text: "A /24 has 256 addresses", ...o });
  const rows: { instruction: string; reply: unknown }[] = [
    { instruction: A, reply: add({ title: "Other title" }) },
    { instruction: A, reply: add({ course: "Physics" }) },
    { instruction: A, reply: add({ text: "A /24 has 512 addresses" }) },
    { instruction: A, reply: add({ text: "See https://example.com" }) },
    { instruction: A, reply: add({ text: "A /24 has 256 addresses and routers" }) },
    { instruction: A, reply: add({ text: "# Overview\nA /24 has 256 addresses" }) },
    { instruction: A, reply: add({ text: "A /24 has 256 addresses \u{1F680}" }) },
    { instruction: A, reply: add({ title: null }) },
    { instruction: A, reply: add({ course: 5 }) },
    { instruction: A, reply: add({ text: ["a"] }) },
    { instruction: "in Subnetting basics replace the text", reply: { kind: "note-edit", target: "Subnetting basics", targetCourse: null, set: { text: null }, append: null, leftOut: [] } },
    { instruction: "in Subnetting basics add five", reply: { kind: "note-edit", target: "Subnetting basics", targetCourse: null, set: {}, append: 5, leftOut: [] } },
    { instruction: A, reply: '{"kind":"note-add","title":"Subnetting basics","course":"Netw' },
    { instruction: A, reply: add({ leftOut: ["a", "b", "c", "d", "e", "f"] }) },
    { instruction: A, reply: add({ leftOut: ["my phone number"] }) },
  ];
  for (const [i, row] of rows.entries()) {
    setReply(row.reply);
    const r = await ownerPost(request, row.instruction);
    expect(r.json, "row " + i).toEqual(msg("unclear", UNCLEAR));
    expect(await listNotes(request), "row " + i).toEqual(before);
  }
  setReply({ ...ADDREPLY, id: "x", published: true, status: "Published" });
  const extra = await ownerPost(request, N1);
  expect((extra.json as { kind: string }).kind).toBe("note-add");
  expect((extra.json as { proposal: { content: Note } }).proposal.content).toEqual(S1);
  setReply({ ...ADDREPLY, title: "Café ™ notes", text: "A /24 has 256 addresses" });
  const cafe = await ownerPost(request, "add a note called Café ™ notes under course Networking: a /24 has 256 addresses");
  expect((cafe.json as { kind: string }).kind).toBe("note-add");
  expect((cafe.json as { proposal: { content: Note } }).proposal.content.title).toBe("Café ™ notes");
});

test("E2E-06: a title or course over its limit is a problem, not a card", async ({ request }) => {
  const a = "a".repeat(201);
  const b = "b".repeat(101);
  const text = "A /24 has 256 addresses";
  setReply({ ...ADDREPLY, title: a, text });
  const ra = await ownerPost(request, `add a note called ${a} under course Networking: a /24 has 256 addresses`);
  expect(ra.json).toEqual(msg("unclear", "The note cannot be saved: Enter a title of 200 characters or fewer. Nothing was saved."));
  setReply({ ...ADDREPLY, course: b, text });
  const rb = await ownerPost(request, `add a note called Subnetting basics under course ${b}: a /24 has 256 addresses`);
  expect(rb.json).toEqual(msg("unclear", "The note cannot be saved: Enter a course of 100 characters or fewer. Nothing was saved."));
  const c = "a".repeat(200);
  setReply({ ...ADDREPLY, title: c, text });
  const rc = await ownerPost(request, `add a note called ${c} under course Networking: a /24 has 256 addresses`);
  expect((rc.json as { kind: string }).kind).toBe("note-add");
  expect((rc.json as { proposal: { content: Note } }).proposal.content.title).toHaveLength(200);
  expect(await listNotes(request)).toHaveLength(0);
});

test("E2E-07: a same-named note in the same course is flagged as a duplicate", async ({ request }) => {
  await seedNote(request, S1);
  setReply({ ...ADDREPLY, title: "subnetting BASICS", course: "networking", text: "A /24 has 256 addresses" });
  const a = await ownerPost(request, "add a note called subnetting BASICS under course networking: a /24 has 256 addresses");
  const pa = (a.json as { proposal: { duplicate: boolean; content: Note } }).proposal;
  expect(pa.duplicate).toBe(true);
  expect(pa.content).toEqual({ title: "subnetting BASICS", course: "networking", text: "A /24 has 256 addresses" });
  expect(await listNotes(request)).toHaveLength(1);
  setReply({ ...ADDREPLY, course: "Databases", text: "A /24 has 256 addresses" });
  const b = await ownerPost(request, "add a note called Subnetting basics under course Databases: a /24 has 256 addresses");
  expect((b.json as { proposal: { duplicate: boolean } }).proposal.duplicate).toBe(false);
  expect(await listNotes(request)).toHaveLength(1);
});

test("E2E-08: an add-to-note instruction gives a note-edit proposal and changes nothing", async ({ request }) => {
  const id1 = await seedNote(request, S1);
  setReply(EDITREPLY);
  const r = await ownerPost(request, N2);
  expect(r.json).toEqual({ kind: "note-edit", edit: { entryId: id1, before: S1, after: EDITAFTER, note: null } });
  expect(await getNote(request, id1)).toEqual({ id: id1, ...S1 });
});

test("E2E-09: set, replace and append build the new note in code", async ({ request }) => {
  const id2 = await seedNote(request, S2);
  const edit = (set: Record<string, unknown>, append: string | null) => ({ kind: "note-edit", target: "Week 3", targetCourse: null, set, append, leftOut: [] });
  const afterOf = async (instruction: string, reply: unknown): Promise<Note> => {
    setReply(reply);
    const r = await ownerPost(request, instruction);
    const j = r.json as { kind: string; edit: { before: Note; after: Note } };
    expect(j.kind).toBe("note-edit");
    expect(j.edit.before).toEqual(S2);
    return j.edit.after;
  };
  expect(await afterOf("change the text of Week 3 to cover joins", edit({ text: "Cover joins" }, null))).toEqual({ title: "Week 3", course: "Networking", text: "Cover joins" });
  expect(await afterOf("rename Week 3 to Joins and move it to course Databases", edit({ title: "Joins", course: "Databases" }, null))).toEqual({ title: "Joins", course: "Databases", text: "Routing basics for week three" });
  const c = await afterOf("in Week 3 replace the text with cover joins and add that views are covered", edit({ text: "Cover joins" }, "Views are covered"));
  expect(c.text).toBe("Cover joins\n\nViews are covered");
  expect(await getNote(request, id2)).toEqual({ id: id2, ...S2 });
});

test("E2E-10: the named note is found by title and course, or a message says why not", async ({ request }) => {
  const edit = (target: string, targetCourse: string | null, set: Record<string, unknown> = { text: "Cover joins" }) => ({ kind: "note-edit", target, targetCourse, set, append: null, leftOut: [] });
  const ask = async (notes: Note[], reply: unknown, instruction: string): Promise<{ ids: string[]; json: unknown }> => {
    reset();
    const ids: string[] = [];
    for (const n of notes) ids.push(await seedNote(request, n));
    setReply(reply);
    const r = await ownerPost(request, instruction);
    return { ids, json: r.json };
  };
  const change = (n: string) => `change the text of ${n} to cover joins`;
  const a = await ask([S2, S3], edit("Zebra", null), change("Zebra"));
  expect(a.json).toEqual(msg("not-found", 'No note matching "Zebra" was found. Nothing was changed.'));
  const b = await ask([S2, S3], edit("Week 3", null), change("Week 3"));
  expect(b.json).toEqual(msg("ambiguous", 'Which note do you mean: "Week 3" (Databases) or "Week 3" (Networking)? Nothing was changed.'));
  const c = await ask([S2, S3], edit("Week 3", "Databases"), change("Week 3") + " in the course Databases");
  expect((c.json as { kind: string }).kind).toBe("note-edit");
  expect((c.json as { edit: { entryId: string } }).edit.entryId).toBe(c.ids[1]);
  const d = await ask([S2, S3], edit("Week 3", "Physics"), change("Week 3") + " in the course Physics");
  expect(d.json).toEqual(msg("not-found", 'No note matching "Week 3" in the course "Physics" was found. Nothing was changed.'));
  const e = await ask([S2, { ...S2, title: "Week 3 extra" }], edit("week 3", null), change("week 3"));
  expect((e.json as { kind: string }).kind).toBe("note-edit");
  expect((e.json as { edit: { entryId: string } }).edit.entryId).toBe(e.ids[0]);
  const f = await ask([S2], edit("Week 3", null, { title: "Week 3" }), "rename Week 3 to Week 3");
  expect(f.json).toEqual(msg("nothing", NOTHING));
  const g = await ask([S2], edit("Week 3", null, {}), change("Week 3"));
  expect(g.json).toEqual(msg("nothing", NOTHING));
  const h = await ask([], edit("Subnetting basics", null), change("Subnetting basics"));
  expect(h.json).toEqual(msg("not-found", 'No note matching "Subnetting basics" was found. Nothing was changed.'));
  expect(await listNotes(request)).toHaveLength(0);
});

test("E2E-11: a delete instruction gives a note-delete proposal and deletes nothing", async ({ request }) => {
  const id1 = await seedNote(request, S1);
  setReply(DELREPLY);
  const r = await ownerPost(request, D1);
  expect(r.json).toEqual({ kind: "note-delete", deletion: { entryId: id1, before: S1 } });
  expect(await listNotes(request)).toHaveLength(1);
});

test("E2E-12 [guard]: a failed or unconfigured answer service is unavailable and saves nothing", async ({ request }) => {
  setReply(ADDREPLY);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const a = await ownerPost(request, N1);
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "");
  const b = await ownerPost(request, N1);
  for (const r of [a, b]) {
    expect(r.status).toBe(503);
    expect(r.json).toEqual({ error: "unavailable" });
  }
  expect(await listNotes(request)).toHaveLength(0);
});

test("E2E-13: the cannot text names notes and the earlier kinds still work", async ({ request }) => {
  setReply({ kind: "cannot" });
  const a = await ownerPost(request, "publish the site");
  expect(a.json).toEqual(msg("cannot", CANNOT));
  setReply({ kind: "task", title: "Write notes", description: null, priority: null, points: null, due: null, tags: [], checklist: [], more: false });
  const b = await ownerPost(request, "add a task called Write notes");
  expect((b.json as { kind: string }).kind).toBe("proposal");
  setReply({ kind: "post-add", title: "SIT checks notes", address: null, excerpt: "What I verified before release", tags: ["infra"], date: null, body: "What I verified before release.", leftOut: [] });
  const c = await ownerPost(request, "write a post titled SIT checks notes about what I verified before release, tag infra");
  expect((c.json as { kind: string }).kind).toBe("post-add");
});

test("E2E-14: the note path is read-only and keeps its boundaries", async () => {
  const read = (p: string): string => fs.readFileSync(path.join(process.cwd(), p), "utf8");
  const route = read("src/app/api/admin/assistant/route.ts");
  const store = read("src/lib/server/assistantStore.ts");
  const board = read("src/lib/server/assistantBoard.ts");
  const answer = read("src/lib/server/answer.ts");
  expect(route).toContain("export async function POST");
  for (const verb of ["GET", "PUT", "PATCH", "DELETE"]) expect(route).not.toMatch(new RegExp("export (async )?function " + verb + "\\b"));
  expect(route.indexOf("refusal()")).toBeGreaterThanOrEqual(0);
  expect(route.indexOf("refusal()")).toBeLessThan(route.indexOf("readBody("));
  for (const [name, text] of [["route", route], ["store", store], ["board", board]] as const) {
    for (const bad of [".add(", ".change(", ".remove(", ".update(", ".insert", "setForTask", "revalidate", "publish", "fetch(", "console."]) {
      expect(text.includes(bad), `${name} has ${bad}`).toBe(false);
    }
  }
  expect(board.startsWith('import "server-only";')).toBe(true);
  for (const need of ["readNotesForAssistant", "readNoteForAssistant", "noteDatabase"]) expect(board).toContain(need);
  expect(board).not.toContain("noteStore");
  expect(store).toContain("noteKind");
  expect(answer).toContain('export const ANSWER_MODEL = "claude-haiku-5-5"');
  expect(answer.split("claude-sonnet-5-5")).toHaveLength(2);
  for (const k of ["note-add", "note-edit", "note-delete", "post-add", "profile-edit", "list-add", "cert-add", "delete"]) {
    expect(answer).toContain('\\"kind\\":\\"' + k + '\\"');
  }
});

// ---- Step 2: the cards and the saves behind Approve and Delete ----
const PUBLISH = "/api/admin/publish/";
const HIST = "/api/admin/history/study-notes/";
const SEARCHING = "/api/admin/study-notes/searching/";
type Recorded = { method: string; path: string; body: string | null };
async function ownerPage(
  browser: Browser,
  viewport?: { width: number; height: number },
): Promise<{ page: Page; requests: Recorded[]; close: () => Promise<void> }> {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname + u.search, body: r.postData() });
  });
  await page.goto("/bright-warm-greenhouse/");
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const sub = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path.split("?")[0]);
async function waitSearchable(request: APIRequestContext, id: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const r = await ownerSend(request, "GET", SEARCHING);
        const states = (r.json as { states?: { id: string; searchable: boolean }[] } | null)?.states ?? [];
        return states.find((x) => x.id === id)?.searchable === true;
      },
      { timeout: 60000 },
    )
    .toBe(true);
}
function searchInputs(): string[] {
  if (!fs.existsSync(searchReceived())) return [];
  return fs
    .readFileSync(searchReceived(), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.stringify(JSON.parse(l)));
}
async function openKnowledge(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Knowledge base", exact: true }).click();
}
async function addCard(browser: Browser) {
  setReply(ADDREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, N1);
  const group = grp(o.page, "Proposed note");
  await expect(group).toBeVisible();
  return { ...o, mark, group };
}
async function editCard(browser: Browser, request: APIRequestContext) {
  const id1 = await seedNote(request, S1);
  setReply(EDITREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, N2);
  const group = grp(o.page, "Proposed note change");
  await expect(group).toBeVisible();
  return { ...o, mark, group, id1 };
}
async function deleteCard(browser: Browser, request: APIRequestContext) {
  const id1 = await seedNote(request, S1);
  setReply(DELREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, D1);
  const group = grp(o.page, "Proposed note deletion");
  await expect(group).toBeVisible();
  return { ...o, mark, group, id1 };
}

test("E2E-15: a new note shows as a card with title, course and text and saves nothing yet", async ({ browser, request }) => {
  const { requests, close, mark, group } = await addCard(browser);
  await expect(group).toContainText('Add the note "Subnetting basics" under "Networking"');
  await expect(sub(group, "Title")).toContainText("Subnetting basics");
  await expect(sub(group, "Course")).toContainText("Networking");
  await expect(sub(group, "Text")).toContainText("A /24 has 256 addresses, 254 of them usable");
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  expect(await listNotes(request)).toHaveLength(0);
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
  expect(searchInputs()).toEqual([]);
  await close();
});

test("E2E-16: Approve saves the note through the Knowledge base route and sets up searching", async ({ browser, request }) => {
  test.setTimeout(120000);
  const { page, requests, close, mark, group } = await addCard(browser);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Note saved.");
  const list = (await listNotes(request)) as { id: string; title: string; course: string }[];
  expect(list).toHaveLength(1);
  expect(list[0].title).toBe("Subnetting basics");
  expect(list[0].course).toBe("Networking");
  expect((await getNote(request, list[0].id)) as { text: string }).toMatchObject({ text: S1.text });
  await waitSearchable(request, list[0].id);
  await openKnowledge(page);
  await expect(page.getByRole("heading", { name: "Networking" }).first()).toBeVisible();
  const noteButton = page.getByRole("button", { name: "Subnetting basics", exact: true });
  await expect(noteButton.first()).toBeVisible();
  await expect(page.getByText("Searchable", { exact: true }).first()).toBeVisible();
  await noteButton.first().click();
  await expect(page.getByRole("textbox", { name: "Text" })).toHaveValue(S1.text);
  expect(writes(requests.slice(mark))).toEqual([
    "POST /api/admin/assistant/",
    "POST /api/admin/study-notes/",
    "POST /api/admin/study-notes/searching/",
  ]);
  const inputs = searchInputs();
  expect(inputs.length).toBeGreaterThanOrEqual(1);
  expect(inputs.some((i) => i.includes("add a note called"))).toBe(false);
  await close();
});

test("E2E-17: Reject and Cancel change nothing", async ({ browser, request }) => {
  {
    const { page, requests, close, mark, group } = await addCard(browser);
    await btn(group, "Reject").click();
    await expect(group).toContainText("Rejected");
    await expect(logOf(page)).toContainText("Nothing was saved.");
    await expect(btn(group, "Approve")).toBeDisabled();
    await expect(btn(group, "Reject")).toBeDisabled();
    expect(await listNotes(request)).toHaveLength(0);
    expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
  reset();
  {
    const { page, requests, close, mark, group, id1 } = await editCard(browser, request);
    const before = await getNote(request, id1);
    await btn(group, "Reject").click();
    await expect(group).toContainText("Rejected");
    await expect(logOf(page)).toContainText("Nothing was saved.");
    await expect(btn(group, "Approve")).toBeDisabled();
    await expect(btn(group, "Reject")).toBeDisabled();
    expect(await getNote(request, id1)).toEqual(before);
    expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
  reset();
  {
    const { page, requests, close, mark, group, id1 } = await deleteCard(browser, request);
    const before = await getNote(request, id1);
    await btn(group, "Cancel").click();
    await expect(group).toContainText("Cancelled");
    await expect(logOf(page)).toContainText("Nothing was saved. The note was not deleted.");
    await expect(btn(group, "Delete")).toBeDisabled();
    await expect(btn(group, "Cancel")).toBeDisabled();
    expect(await getNote(request, id1)).toEqual(before);
    expect(await listNotes(request)).toHaveLength(1);
    expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
});

test("E2E-18: a change shows before and after, Approve saves it as a new version, never publishes", async ({ browser, request }) => {
  test.setTimeout(120000);
  const { page, requests, close, mark, group, id1 } = await editCard(browser, request);
  await expect(group).toContainText('Change to the note "Subnetting basics" under "Networking"');
  await expect(sub(group, "Title")).toContainText("Unchanged: Subnetting basics");
  await expect(sub(group, "Course")).toContainText("Unchanged: Networking");
  await expect(sub(group, "Text")).toContainText("Before: " + S1.text);
  await expect(sub(group, "Text")).toContainText("After: " + S1.text);
  await expect(sub(group, "Text")).toContainText("A /30 has 4 addresses, 2 of them usable");
  expect(((await getNote(request, id1)) as { text: string }).text).toBe(S1.text);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Note saved.");
  expect(((await getNote(request, id1)) as { text: string }).text).toBe(EDITAFTER.text);
  await expect.poll(() => writes(requests.slice(mark)).length).toBe(3);
  expect(writes(requests.slice(mark))).toEqual([
    "POST /api/admin/assistant/",
    "PUT /api/admin/study-notes/",
    "POST /api/admin/study-notes/searching/",
  ]);
  expect(requests.slice(mark).filter((r) => r.method === "POST" && r.path === PUBLISH)).toEqual([]);
  const hist = await ownerSend(request, "GET", HIST + "?id=" + id1);
  const versions = (hist.json as { versions: { id: string; current: boolean }[] }).versions;
  expect(versions).toHaveLength(2);
  expect(versions[0].current).toBe(true);
  const old = versions.find((v) => !v.current)!;
  const restore = await ownerSend(request, "POST", HIST, { id: id1, versionId: old.id });
  expect(restore.status).toBe(200);
  expect(((await getNote(request, id1)) as { text: string }).text).toBe(S1.text);
  await close();
});

test("E2E-19: a note saved while searching is down says it is not yet searchable", async ({ browser, request }) => {
  fs.writeFileSync(path.join(SEARCH_DIR, "down"), "");
  const { page, close, group } = await addCard(browser);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const log = logOf(page);
  await expect(log).toContainText("Note saved.");
  await expect(log).toContainText("The note is saved but is not yet searchable.");
  const text = (await log.textContent()) ?? "";
  expect(text.indexOf("Note saved.")).toBeLessThan(text.indexOf("The note is saved but is not yet searchable."));
  const list = (await listNotes(request)) as { title: string; course: string }[];
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ title: "Subnetting basics", course: "Networking" });
  await openKnowledge(page);
  await expect(page.getByText("Not yet searchable").first()).toBeVisible();
  await expect(page.getByText("Searchable", { exact: true })).toHaveCount(0);
  await close();
});

test("E2E-20: Delete asks to confirm, a double click deletes once", async ({ browser, request }) => {
  const { page, requests, close, mark, group } = await deleteCard(browser, request);
  await expect(group).toContainText('Delete the note "Subnetting basics" under "Networking"');
  await expect(group).toContainText("Subnetting basics");
  await expect(group).toContainText("Networking");
  await expect(group).toContainText('Delete "Subnetting basics"? This cannot be undone.');
  expect(await listNotes(request)).toHaveLength(1);
  await btn(group, "Delete").dblclick();
  await expect(group).toContainText("Deleted");
  await expect(logOf(page)).toContainText("Note deleted.");
  expect(await listNotes(request)).toHaveLength(0);
  await openKnowledge(page);
  await expect(page.getByRole("button", { name: "Subnetting basics", exact: true })).toHaveCount(0);
  expect(requests.slice(mark).filter((r) => r.method === "DELETE" && r.path.split("?")[0] === NOTES)).toHaveLength(1);
  await close();
});

test("E2E-21: two notes with the same title ask which one and show no card", async ({ browser, request }) => {
  const a = await seedNote(request, S2);
  const b = await seedNote(request, S3);
  setReply({ kind: "note-edit", target: "Week 3", targetCourse: null, set: { text: "Cover joins" }, append: null, leftOut: [] });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "change the text of Week 3 to cover joins");
  await expect(logOf(page)).toContainText('Which note do you mean: "Week 3" (Databases) or "Week 3" (Networking)? Nothing was changed.');
  await expect(grp(page, "Proposed note change")).toHaveCount(0);
  expect(((await getNote(request, a)) as { text: string }).text).toBe(S2.text);
  expect(((await getNote(request, b)) as { text: string }).text).toBe(S3.text);
  await close();
});

test("E2E-22: a note that changed or vanished since the proposal is refused", async ({ browser, request }) => {
  {
    const { page, requests, close, mark, group, id1 } = await editCard(browser, request);
    const put = await ownerSend(request, "PUT", NOTES + "?id=" + id1, { note: { ...S1, text: "Newer text" } });
    expect(put.status).toBe(200);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText(
      "The note changed since the proposal was made. The change could not be saved and nothing was changed. Ask again for a fresh proposal.",
    );
    await expect(group).toContainText("Out of date");
    expect(((await getNote(request, id1)) as { text: string }).text).toBe("Newer text");
    expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
  reset();
  {
    const { page, requests, close, mark, group, id1 } = await deleteCard(browser, request);
    const del = await ownerSend(request, "DELETE", NOTES + "?id=" + id1);
    expect(del.status).toBe(200);
    await btn(group, "Delete").click();
    await expect(logOf(page)).toContainText("The note no longer exists. Nothing was deleted.");
    await expect(group).toContainText("Out of date");
    expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
  reset();
  {
    const { page, close, group, id1 } = await editCard(browser, request);
    const del = await ownerSend(request, "DELETE", NOTES + "?id=" + id1);
    expect(del.status).toBe(200);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("The note no longer exists. The change could not be saved and nothing was changed.");
    await expect(group).toContainText("Out of date");
    await close();
  }
});

test("E2E-23: approveNoteAdd, approveNoteEdit and confirmNoteDelete decide from a fresh read", async () => {
  type Mod = {
    approveNoteAdd: (c: unknown, s?: unknown) => Promise<unknown>;
    approveNoteEdit: (e: unknown, s?: unknown) => Promise<unknown>;
    confirmNoteDelete: (d: unknown, s?: unknown) => Promise<unknown>;
  };
  const APPROVE_MODULE = "../src/lib/admin/assistantNoteApprove";
  const mod = (await import(APPROVE_MODULE)) as Mod;
  const ID = "11111111-1111-4111-8111-111111111111";
  const edit = { entryId: ID, before: S1, after: EDITAFTER, note: null };
  const deletion = { entryId: ID, before: S1 };
  const gone = (): Error => Object.assign(new Error("gone"), { name: "NoteGoneError" });
  const fake = (get: () => Promise<unknown>, fail: "add" | "update" | "remove" | null = null) => {
    const calls = { add: [] as unknown[][], update: [] as unknown[][], remove: [] as unknown[][] };
    const store = {
      get,
      add: async (...a: unknown[]) => {
        calls.add.push(a);
        if (fail === "add") throw new Error("x");
        return "abc";
      },
      update: async (...a: unknown[]) => {
        calls.update.push(a);
        if (fail === "update") throw new Error("x");
      },
      remove: async (...a: unknown[]) => {
        calls.remove.push(a);
        if (fail === "remove") throw new Error("x");
      },
    };
    return { store, calls };
  };
  const ok = (n: Note) => async () => ({ id: ID, ...n });
  let f = fake(ok(S1));
  expect(await mod.approveNoteEdit(edit, f.store)).toEqual({ ok: true });
  expect(f.calls.update).toEqual([[ID, EDITAFTER]]);
  f = fake(async () => Promise.reject(gone()));
  expect(await mod.approveNoteEdit(edit, f.store)).toEqual({ ok: false, kind: "gone" });
  expect(f.calls.update).toHaveLength(0);
  f = fake(ok({ ...S1, text: "Other" }));
  expect(await mod.approveNoteEdit(edit, f.store)).toEqual({ ok: false, kind: "changed" });
  expect(f.calls.update).toHaveLength(0);
  f = fake(async () => Promise.reject(new Error("plain")));
  expect(await mod.approveNoteEdit(edit, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.update).toHaveLength(0);
  f = fake(ok(S1), "update");
  expect(await mod.approveNoteEdit(edit, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.update).toHaveLength(1);
  f = fake(ok(S1));
  expect(await mod.approveNoteAdd(S1, f.store)).toEqual({ ok: true, id: "abc" });
  expect(f.calls.add).toEqual([[S1]]);
  f = fake(ok(S1), "add");
  expect(await mod.approveNoteAdd(S1, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.add).toHaveLength(1);
  f = fake(ok(S1));
  expect(await mod.confirmNoteDelete(deletion, f.store)).toEqual({ ok: true });
  expect(f.calls.remove).toEqual([[ID]]);
  f = fake(ok({ ...S1, title: "Other" }));
  expect(await mod.confirmNoteDelete(deletion, f.store)).toEqual({ ok: false, kind: "changed" });
  expect(f.calls.remove).toHaveLength(0);
  f = fake(async () => Promise.reject(gone()));
  expect(await mod.confirmNoteDelete(deletion, f.store)).toEqual({ ok: false, kind: "gone" });
  expect(f.calls.remove).toHaveLength(0);
  f = fake(ok(S1), "remove");
  expect(await mod.confirmNoteDelete(deletion, f.store)).toEqual({ ok: false, kind: "not-deleted" });
  expect(f.calls.remove).toHaveLength(1);
});

test("E2E-24: a failed save or delete leaves the card pending and can be tried again", async ({ browser, request }) => {
  {
    const { page, close, group } = await addCard(browser);
    let failed = false;
    await page.route("**/api/admin/study-notes/", async (route) => {
      if (route.request().method() === "POST" && !failed) {
        failed = true;
        await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
      } else await route.continue();
    });
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("The note was not saved. Try again.");
    await expect(btn(group, "Approve")).toBeEnabled();
    await expect(group).not.toContainText("Saved");
    expect(await listNotes(request)).toHaveLength(0);
    await btn(group, "Approve").click();
    await expect(group).toContainText("Saved");
    expect(await listNotes(request)).toHaveLength(1);
    await close();
  }
  reset();
  {
    const { page, close, group } = await deleteCard(browser, request);
    let failed = false;
    await page.route("**/api/admin/study-notes/**", async (route) => {
      if (route.request().method() === "DELETE" && !failed) {
        failed = true;
        await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
      } else await route.continue();
    });
    await btn(group, "Delete").click();
    await expect(logOf(page)).toContainText("The note was not deleted. Try again.");
    await expect(btn(group, "Delete")).toBeEnabled();
    expect(await listNotes(request)).toHaveLength(1);
    await btn(group, "Delete").click();
    await expect(group).toContainText("Deleted");
    expect(await listNotes(request)).toHaveLength(0);
    await close();
  }
});

test("E2E-25: a malformed proposal is unavailable and nothing is stored in the browser", async ({ browser }) => {
  {
    const { page, close } = await ownerPage(browser);
    await page.route("**/api/admin/assistant/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ kind: "note-add", proposal: { content: { title: "", course: "Networking", text: "T" }, duplicate: false, note: null } }),
      }),
    );
    await sendInstruction(page, N1);
    await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
    await expect(grp(page, "Proposed note")).toHaveCount(0);
    await close();
  }
  {
    setReply(ADDREPLY);
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, N1);
    await expect(grp(page, "Proposed note")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
    await expect(grp(page, "Proposed note")).toHaveCount(0);
    const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
    expect(stored).not.toContain("Subnetting basics");
    await close();
  }
});

test("E2E-26: a very long change fits a 375 px screen and its text scrolls", async ({ browser, request }) => {
  await seedNote(request, { title: "Subnetting basics", course: "Networking", text: "y".repeat(400) });
  const long = "z".repeat(1900);
  setReply({ kind: "note-edit", target: "Subnetting basics", targetCourse: null, set: {}, append: long, leftOut: [] });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, "in Subnetting basics add " + long);
  const group = grp(page, "Proposed note change");
  await expect(group).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await group.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  const scrolls = await sub(group, "Text")
    .locator("*")
    .evaluateAll((els) =>
      els.some((e) => (e.textContent ?? "").includes("zzzz") && (e.scrollHeight > e.clientHeight || getComputedStyle(e).overflowY === "auto")),
    );
  expect(scrolls).toBe(true);
  await close();
});

test("E2E-27: a duplicate is flagged on the card and a second note is added", async ({ browser, request }) => {
  await seedNote(request, S1);
  setReply(ADDREPLY);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, N1);
  const group = grp(page, "Proposed note");
  await expect(group).toContainText('A note titled "Subnetting basics" already exists in the course "Networking". A second note will be added.');
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const list = (await listNotes(request)) as { title: string }[];
  expect(list).toHaveLength(2);
  expect(list.every((n) => n.title === "Subnetting basics")).toBe(true);
  await openKnowledge(page);
  await expect(page.getByRole("button", { name: "Subnetting basics", exact: true })).toHaveCount(2);
  await close();
});

test("E2E-30: searching is set up only when the title or text changed", async ({ browser, request }) => {
  test.setTimeout(120000);
  const NOTES_MODULE = "../src/lib/admin/assistantNotes";
  const APPROVE_MODULE = "../src/lib/admin/assistantNoteApprove";
  const { needsSearchSetUp } = (await import(NOTES_MODULE)) as {
    needsSearchSetUp: (a: Note, b: Note) => boolean;
  };
  expect(needsSearchSetUp(S1, { ...S1, text: "New" })).toBe(true);
  expect(needsSearchSetUp(S1, { ...S1, title: "New" })).toBe(true);
  expect(needsSearchSetUp(S1, { ...S1, course: "Databases" })).toBe(false);
  const { setUpNoteSearching } = (await import(APPROVE_MODULE)) as {
    setUpNoteSearching: (id: string, s?: unknown) => Promise<string>;
  };
  const seen: string[] = [];
  expect(
    await setUpNoteSearching("abc", {
      setUp: async (id: string) => {
        seen.push(id);
        return { searchable: true };
      },
    }),
  ).toBe("searchable");
  expect(seen).toEqual(["abc"]);
  expect(await setUpNoteSearching("abc", { setUp: async () => ({ searchable: false, cause: "unreachable" }) })).toBe("not-yet");
  expect(await setUpNoteSearching("abc", { setUp: async () => Promise.reject(new Error("x")) })).toBe("not-yet");

  const id1 = await seedNote(request, S1);
  await ownerSend(request, "POST", SEARCHING + "?id=" + id1);
  await waitSearchable(request, id1);
  setReply({ kind: "note-edit", target: "Subnetting basics", targetCourse: null, set: { course: "Databases" }, append: null, leftOut: [] });
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, "move Subnetting basics to course Databases");
  const group = grp(page, "Proposed note change");
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  expect(((await getNote(request, id1)) as { course: string }).course).toBe("Databases");
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/", "PUT /api/admin/study-notes/"]);
  await close();
});

// ---- Step 3: the standing documents and the isolation ----
test("E2E-28: the standing documents name the study note change", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  expect(claude).toContain("study note");
  expect(claude).toContain("assistantNotes");
  expect(claude).toContain("none of the note text is sent to Anthropic");
  const row = claude.split("\n").find((l) => l.startsWith("| `/api/admin/assistant/`")) ?? "";
  expect(row).not.toBe("");
  expect(row).toContain("study note");
  const line = read("Reference.md").split("\n").find((l) => l.includes("AssistantChat")) ?? "";
  expect(line).not.toBe("");
  for (const name of ["AssistantNoteCards.tsx", "assistantNotes.ts", "assistantNoteApprove.ts"]) expect(line, name).toContain(name);
});

test("E2E-29: the study note assistant files stay isolated", async () => {
  const root = process.cwd();
  const text = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir + "/" + entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name)) text.set(rel, fs.readFileSync(path.join(root, rel), "utf8"));
    }
  };
  walk("src");
  const NEW = [
    "src/lib/admin/assistantNotes.ts",
    "src/lib/admin/assistantNoteApprove.ts",
    "src/app/components/admin/AssistantNoteCards.tsx",
  ];
  const importing = (mod: string): string[] => {
    const re = new RegExp("from\\s+[\"'](?:@/lib/admin/|\\./)" + mod + "[\"']");
    return [...text.entries()].filter(([, t]) => re.test(t)).map(([f]) => f).sort();
  };
  expect(importing("assistantNotes")).toEqual([
    "src/app/components/admin/AssistantChat.tsx",
    "src/app/components/admin/AssistantNoteCards.tsx",
    "src/lib/admin/assistantClient.ts",
    "src/lib/admin/assistantNoteApprove.ts",
    "src/lib/server/assistantStore.ts",
  ]);
  expect(importing("assistantNoteApprove")).toEqual(["src/app/components/admin/AssistantNoteCards.tsx"]);
  expect(importing("AssistantNoteCards")).toEqual(["src/app/components/admin/AssistantChat.tsx"]);
  const moduleNames = (f: string): string[] =>
    [
      ...new Set(
        [...(text.get(f) ?? "").matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1].replace(/^(?:@\/lib\/admin\/|\.\/)/, "")),
      ),
    ].sort();
  expect(moduleNames("src/lib/admin/assistantNotes.ts")).toEqual(["assistantText", "notes", "wire"]);
  expect(moduleNames("src/lib/admin/assistantNoteApprove.ts")).toEqual(["assistantNotes", "notes", "notesClient"]);
  const storeRe = /from\s+["']@\/lib\/server\/noteStore["']/;
  expect([...text.entries()].filter(([, t]) => storeRe.test(t)).map(([f]) => f).sort()).toEqual([
    "src/app/api/admin/study-notes/route.ts",
    "src/lib/server/taskLinkStore.ts",
  ]);
  for (const f of NEW) {
    const t = text.get(f) ?? "";
    expect(t, f + " exists").not.toBe("");
    expect(/anthropic/i.test(t), f + " provider name").toBe(false);
    expect(t.includes("console."), f + " console").toBe(false);
    expect(t.includes("/api/admin/publish/"), f + " publish").toBe(false);
  }
  const outside = [...text.entries()]
    .filter(
      ([f, t]) =>
        f.startsWith("src/app/") &&
        !f.startsWith("src/app/components/admin/") &&
        !f.startsWith("src/app/api/admin/assistant/") &&
        /assistantNotes|assistantNoteApprove|AssistantNoteCards|assistantText/.test(t),
    )
    .map(([f]) => f);
  expect(outside).toEqual([]);
});
