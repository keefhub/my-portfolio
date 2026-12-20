import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.use({ actionTimeout: 15_000 });

// Shares one stand-in database file with the older note specs: every test starts with dbReset(); never run in parallel with them.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

const NOTES = "/api/admin/study-notes/";
const HISTORY = "/api/admin/history/study-notes/";

type NoteContent = { title: string; course: string; text: string };
const MAIN: NoteContent = { title: "Operating systems", course: "CS2106", text: "An operating system manages hardware." };
const SCHED: NoteContent = { title: "Scheduling", course: "CS2106", text: "Round robin gives each process a time slice." };
const SCHED2: NoteContent = { title: "Scheduling policies", course: "CS2106", text: "Priority scheduling picks the highest priority." };

const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
async function otherCookie(): Promise<string> {
  const token = await encode({
    token: { sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}

async function ownerCookie(): Promise<string> {
  const token = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

type Sent = { status: number; json: unknown };

async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Sent> {
  const headers: Record<string, string> = { cookie: await ownerCookie() };
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, {
    method,
    headers,
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  let json: unknown = null;
  try {
    json = JSON.parse(await res.text());
  } catch {
    json = null;
  }
  return { status: res.status(), json };
}

async function create(request: APIRequestContext, note: NoteContent, parentId?: string | null): Promise<string> {
  const body = parentId === undefined ? { note } : { note, parentId };
  const res = await ownerSend(request, "POST", NOTES, body);
  expect(res.status, "create status").toBe(200);
  return (res.json as { id: string }).id;
}

type NoteRead = { id: string; title: string; course: string; text: string; parentId: string | null };
async function readNote(request: APIRequestContext, id: string): Promise<NoteRead> {
  const res = await ownerSend(request, "GET", NOTES + "?id=" + id);
  expect(res.status, "read status").toBe(200);
  return (res.json as { note: NoteRead }).note;
}

type Version = { id: string; title: string; current: boolean; savedAt: string };
async function versionsOf(request: APIRequestContext, id: string): Promise<Version[]> {
  const res = await ownerSend(request, "GET", HISTORY + "?id=" + id);
  expect(res.status, "history status").toBe(200);
  return (res.json as { versions: Version[] }).versions;
}

test("E2E-04: a sub topic takes its main topic's course", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, { title: "Scheduling", course: "Other", text: SCHED.text }, main);
  const note = await readNote(request, sub);
  expect(note.course).toBe("CS2106");
  expect(note.parentId).toBe(main);
});

test("E2E-05: notes saved before the change read as main topics and keep their saved versions", async ({ request }) => {
  dbReset();
  const id = await create(request, { title: "Networks", course: "CS2106", text: "Packets travel in layers." });
  const edited: NoteContent = { title: "Networks II", course: "CS2106", text: "Packets travel in layers. Routers forward them." };
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + id, { note: edited })).status).toBe(200);
  const before = await versionsOf(request, id);
  expect(before).toHaveLength(2);

  // Store the note as an older release did: no parentId key.
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  const stored = file.study_notes as Record<string, unknown>[];
  expect(stored).toHaveLength(1);
  file.study_notes = stored.map((n) => {
    const { parentId: _p, ...rest } = n;
    void _p;
    return rest;
  });
  fs.writeFileSync(DB_FILE, JSON.stringify(file));

  const list = await ownerSend(request, "GET", NOTES);
  expect(list.status).toBe(200);
  expect((list.json as { notes: unknown[] }).notes).toEqual([
    { id, title: edited.title, course: edited.course, parentId: null },
  ]);
  expect(await readNote(request, id)).toEqual({ id, ...edited, parentId: null });
  expect(await versionsOf(request, id)).toEqual(before);
});

test("E2E-15: restoring a version of a sub topic keeps its main topic and course", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + sub, { note: SCHED2 })).status).toBe(200);
  const versions = await versionsOf(request, sub);
  const older = versions.find((v) => v.title === SCHED.title);
  expect(older, "the older save is listed").toBeDefined();
  const restored = await ownerSend(request, "POST", HISTORY, { id: sub, versionId: (older as Version).id });
  expect(restored.status, "restore status").toBe(200);
  const note = await readNote(request, sub);
  expect(note.title).toBe(SCHED.title);
  expect(note.parentId).toBe(main);
  expect(note.course).toBe("CS2106");
});

test("E2E-08: the main topic choice never offers a sub topic", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  await create(request, { title: "Networks", course: "CS2106", text: "Packets." });
  const under = await ownerSend(request, "POST", NOTES, { note: SCHED2, parentId: sub });
  expect(under.status).toBe(409);
  expect(under.json).toEqual({ error: "parent-not-found" });
  const unknown = await ownerSend(request, "POST", NOTES, { note: SCHED2, parentId: "a1b2c3d4-e5f6-4a1b-8c3d-4e5f6a1b2c3d" });
  expect(unknown.status).toBe(409);
  expect(unknown.json).toEqual({ error: "parent-not-found" });
  const bad = await ownerSend(request, "POST", NOTES, { note: SCHED2, parentId: 5 });
  expect(bad.status).toBe(400);
  expect(bad.json).toEqual({ error: "invalid" });
  const list = await ownerSend(request, "GET", NOTES);
  expect((list.json as { notes: unknown[] }).notes).toHaveLength(3);
});

test("E2E-09: a main topic holding 50 sub topics refuses a 51st, and a sub topic can still be changed", async ({ request }) => {
  test.setTimeout(120_000);
  dbReset();
  const main = await create(request, MAIN);
  let first = "";
  for (let i = 0; i < 50; i++) {
    const id = await create(request, { title: "Sub " + i, course: "CS2106", text: "Text " + i }, main);
    if (i === 0) first = id;
  }
  const over = await ownerSend(request, "POST", NOTES, { note: SCHED, parentId: main });
  expect(over.status).toBe(409);
  expect(over.json).toEqual({ error: "sub-topic-limit" });
  const list = await ownerSend(request, "GET", NOTES);
  expect((list.json as { notes: unknown[] }).notes).toHaveLength(51);
  const put = await ownerSend(request, "PUT", NOTES + "?id=" + first, { note: { title: "Sub zero", course: "CS2106", text: "Changed" } });
  expect(put.status).toBe(200);
});

test("E2E-18: a main topic that holds a sub topic cannot be deleted until the sub topic is", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  const first = await ownerSend(request, "DELETE", NOTES + "?id=" + main);
  expect(first.status).toBe(409);
  expect(first.json).toEqual({ error: "has-sub-topics" });
  expect(((await ownerSend(request, "GET", NOTES)).json as { notes: unknown[] }).notes).toHaveLength(2);
  expect((await ownerSend(request, "DELETE", NOTES + "?id=" + sub)).status).toBe(200);
  expect((await ownerSend(request, "DELETE", NOTES + "?id=" + main)).status).toBe(200);
});

test("E2E-12 [guard]: a question whose answer is in a sub topic is answered from it and lists it as a source", async ({ request }) => {
  dbReset();
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    expect(dir, "stand-in directory").not.toBe("");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
  const main = await create(request, MAIN);
  const sub = await create(request, { title: "Scheduling", course: "CS2106", text: "Round robin gives each process a time slice of 10 ms" }, main);
  expect((await readNote(request, sub)).parentId).toBe(main);
  const set = await ownerSend(request, "POST", NOTES + "searching/?id=" + sub);
  expect(set.status).toBe(200);
  const res = await ownerSend(request, "POST", NOTES + "ask/", { question: "How long is a round robin time slice?" });
  expect(res.status).toBe(200);
  const json = res.json as { status: string; answer: string; sources: { id: string; title: string }[] };
  expect(json.status).toBe("answered");
  expect(json.answer).toContain("Round robin gives each process a time slice of 10 ms");
  expect(json.sources.map((x) => x.title)).toEqual(["Scheduling"]);
});

test("E2E-13 [guard]: notes and sub topics stay private", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  const body = JSON.stringify({ note: SCHED2, parentId: main });
  const cookies: [string | null, number][] = [[null, 401], [await otherCookie(), 403]];
  for (const [cookie, status] of cookies) {
    const headers: Record<string, string> = cookie === null ? {} : { cookie };
    const calls: [string, string, string | undefined][] = [
      ["GET", NOTES, undefined],
      ["GET", NOTES + "?id=" + sub, undefined],
      ["POST", NOTES, body],
      ["PUT", NOTES + "?id=" + sub, JSON.stringify({ note: SCHED2 })],
      ["DELETE", NOTES + "?id=" + sub, undefined],
    ];
    for (const [method, url, data] of calls) {
      const res = await request.fetch(url, {
        method,
        headers: data === undefined ? headers : { ...headers, "content-type": "application/json" },
        data,
        maxRedirects: 0,
      });
      expect(res.status(), `${method} ${url} ${status}`).toBe(status);
      expect(await res.text()).not.toContain("Scheduling");
    }
  }
  for (const url of ["/sitemap.xml", "/rss.xml"]) {
    const res = await request.get(url);
    expect(await res.text()).not.toContain("Scheduling");
  }
  const status = await ownerSend(request, "GET", "/api/admin/publish/status/");
  expect(JSON.stringify(status.json)).not.toContain("Scheduling");
});

test("E2E-14 [guard]: a saved version of a sub topic holds only title, course and text", async ({ request }) => {
  dbReset();
  const main = await create(request, MAIN);
  const sub = await create(request, SCHED, main);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + sub, { note: SCHED2 })).status).toBe(200);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + sub, { note: { ...SCHED2, text: "Third text" } })).status).toBe(200);
  const res = await ownerSend(request, "GET", HISTORY + "?id=" + sub);
  expect(res.status).toBe(200);
  const versions = (res.json as { versions: unknown[] }).versions;
  expect(versions.length).toBeGreaterThanOrEqual(3);
  expect(JSON.stringify(versions)).not.toContain("parent");
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  const rows = (file.entry_versions ?? []) as { data?: Record<string, unknown> }[];
  for (const r of rows) if (r.data) expect(Object.keys(r.data).sort()).toEqual(["course", "text", "title"]);
});
