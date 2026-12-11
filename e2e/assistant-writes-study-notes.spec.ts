import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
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
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, and add, change or delete a study note.";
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
