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
const SEARCHING = "/api/admin/study-notes/searching/";

type NoteContent = { title: string; course: string; text: string };
const NETWORKING: NoteContent = { title: "Networking", course: "CS101", text: "Networks connect computers." };
const TCP: NoteContent = { title: "TCP", course: "CS101", text: "Segments carry ports." };
const DNS: NoteContent = { title: "DNS", course: "CS101", text: "Names map to addresses." };
const DATABASES: NoteContent = { title: "Databases", course: "DB201", text: "Databases store data." };
const INDEX: NoteContent = { title: "Index", course: "DB201", text: "An index speeds up lookups." };

const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const UNKNOWN_ID = "01234567-89ab-4cde-8f01-23456789abcd";

async function cookieFor(email: string, sub: string): Promise<string> {
  const token = await encode({
    token: { sub, email, name: "Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieFor(setting("ADMIN_EMAIL"), "owner-1");

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

type Sent = { status: number; json: unknown };

async function send(request: APIRequestContext, method: string, url: string, data?: unknown, cookie?: string | null): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie ?? (await ownerCookie());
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
  const res = await send(request, "POST", NOTES, parentId === undefined ? { note } : { note, parentId });
  expect(res.status, "create status").toBe(200);
  return (res.json as { id: string }).id;
}

type NoteRead = { id: string; title: string; course: string; text: string; parentId: string | null };
async function readNote(request: APIRequestContext, id: string): Promise<NoteRead> {
  const res = await send(request, "GET", NOTES + "?id=" + id);
  expect(res.status, "read status").toBe(200);
  return (res.json as { note: NoteRead }).note;
}

type Version = { id: string; title: string; current: boolean };
async function versionsOf(request: APIRequestContext, id: string): Promise<Version[]> {
  const res = await send(request, "GET", HISTORY + "?id=" + id);
  expect(res.status, "history status").toBe(200);
  return (res.json as { versions: Version[] }).versions;
}

const put = (request: APIRequestContext, id: string, note: NoteContent, extra: Record<string, unknown> = {}): Promise<Sent> =>
  send(request, "PUT", NOTES + "?id=" + id, { note, ...extra });

async function listOf(request: APIRequestContext): Promise<unknown> {
  const res = await send(request, "GET", NOTES);
  expect(res.status).toBe(200);
  return res.json;
}

test("E2E-02: a sub topic moves under another main topic, taking its course, with its versions and searching kept", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const stored: NoteContent = { ...TCP, text: "Segments carry ports and numbers." };
  expect((await put(request, tcp, stored)).status).toBe(200);
  const setUp = await send(request, "POST", SEARCHING + "?id=" + tcp);
  expect(setUp.status).toBe(200);
  const before = await versionsOf(request, tcp);
  expect(before).toHaveLength(2);

  const moved = await put(request, tcp, stored, { parentId: db });
  expect(moved.status).toBe(200);
  expect(moved.json).toEqual({ updated: true });
  expect(await readNote(request, tcp)).toEqual({ id: tcp, ...stored, course: "DB201", parentId: db });
  expect(await versionsOf(request, tcp)).toEqual(before);
  const states = await send(request, "GET", SEARCHING);
  expect((states.json as { states: { id: string; searchable: boolean }[] }).states.find((s) => s.id === tcp)?.searchable).toBe(true);
});

test("E2E-04: an absent parentId keeps the link and null makes a main topic that keeps its course", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const tcp = await create(request, TCP, net);
  const before = await versionsOf(request, tcp);

  expect((await put(request, tcp, TCP)).status).toBe(200);
  expect((await readNote(request, tcp)).parentId).toBe(net);

  expect((await put(request, tcp, TCP, { parentId: null })).status).toBe(200);
  const note = await readNote(request, tcp);
  expect(note.parentId).toBeNull();
  expect(note.course).toBe("CS101");
  expect(await versionsOf(request, tcp)).toEqual(before);
});

test("E2E-05: changing a main topic's course changes it on its sub topics without new versions for them", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const tcp = await create(request, TCP, net);
  const dns = await create(request, DNS, net);
  expect(await versionsOf(request, tcp)).toHaveLength(1);
  expect(await versionsOf(request, dns)).toHaveLength(1);
  const netBefore = await versionsOf(request, net);

  expect((await put(request, net, { ...NETWORKING, course: "CS202" })).status).toBe(200);
  for (const id of [net, tcp, dns]) expect((await readNote(request, id)).course).toBe("CS202");
  expect(await versionsOf(request, tcp)).toHaveLength(1);
  expect(await versionsOf(request, dns)).toHaveLength(1);
  expect(await versionsOf(request, net)).toHaveLength(netBefore.length + 1);
  const list = (await listOf(request)) as { notes: { id: string; course: string; parentId: string | null }[] };
  for (const id of [tcp, dns]) {
    const row = list.notes.find((n) => n.id === id);
    expect(row?.course).toBe("CS202");
    expect(row?.parentId).toBe(net);
  }
});

test("E2E-08: a refused placement or a bad body answers its code and writes nothing", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const index = await create(request, INDEX, db);
  const before = await listOf(request);

  const a = await put(request, net, NETWORKING, { parentId: db });
  expect([a.status, a.json]).toEqual([409, { error: "has-sub-topics" }]);
  const b = await put(request, tcp, TCP, { parentId: index });
  expect([b.status, b.json]).toEqual([409, { error: "parent-not-found" }]);
  const c = await put(request, tcp, TCP, { parentId: tcp });
  expect([c.status, c.json]).toEqual([409, { error: "parent-not-found" }]);
  const d = await put(request, tcp, TCP, { parentId: UNKNOWN_ID });
  expect([d.status, d.json]).toEqual([409, { error: "parent-not-found" }]);
  const e = await put(request, tcp, TCP, { parentId: 5 });
  expect([e.status, e.json]).toEqual([400, { error: "invalid" }]);
  const f = await put(request, UNKNOWN_ID, TCP, { parentId: 5 });
  expect([f.status, f.json]).toEqual([404, { error: "not-found" }]);
  expect(await listOf(request)).toEqual(before);
});

test("E2E-09: a main topic at 50 sub topics refuses another but not a save of one already under it", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const index = await create(request, INDEX, db);
  const subs: string[] = [];
  for (let i = 0; i < 50; i += 1) subs.push(await create(request, { title: "Sub " + i, course: "CS101", text: "Text " + i }, net));

  const refused = await put(request, index, INDEX, { parentId: net });
  expect([refused.status, refused.json]).toEqual([409, { error: "sub-topic-limit" }]);
  expect((await readNote(request, index)).parentId).toBe(db);
  const list = (await listOf(request)) as { notes: { parentId: string | null }[] };
  expect(list.notes.filter((n) => n.parentId === net)).toHaveLength(50);

  const ok = await put(request, subs[0], { title: "Sub zero", course: "CS101", text: "Text 0" }, { parentId: net });
  expect(ok.status).toBe(200);
});

test("E2E-13: restoring an older version of a moved sub topic keeps its new main topic and course", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const edited: NoteContent = { ...TCP, text: "Segments carry ports and numbers." };
  expect((await put(request, tcp, edited)).status).toBe(200);
  expect((await put(request, tcp, edited, { parentId: db })).status).toBe(200);
  const versions = await versionsOf(request, tcp);
  expect(versions).toHaveLength(2);
  const older = versions.find((v) => !v.current) as Version;
  const restored = await send(request, "POST", HISTORY, { id: tcp, versionId: older.id });
  expect(restored.status, "restore status").toBe(200);
  const note = await readNote(request, tcp);
  expect(note.parentId).toBe(db);
  expect(note.course).toBe("DB201");
});

test("E2E-14: a move that also changes the text adds one version holding only title, course and text", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  expect((await put(request, tcp, { ...TCP, text: "Segments carry ports and numbers." })).status).toBe(200);
  const before = await versionsOf(request, tcp);

  const text = "Segments carry ports and flags.";
  expect((await put(request, tcp, { ...TCP, text }, { parentId: db })).status).toBe(200);
  const after = await versionsOf(request, tcp);
  expect(after).toHaveLength(before.length + 1);
  const afterIds = after.map((v) => v.id);
  for (const v of before) expect(afterIds).toContain(v.id);

  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as {
    entryHistory?: Record<string, Record<string, { id: string; data: Record<string, unknown> }[]>>;
  };
  const table = Object.values(file.entryHistory ?? {}).find((t) => t[tcp] !== undefined) ?? {};
  const stored = table[tcp] ?? [];
  expect(stored.length).toBeGreaterThan(0);
  const newest = stored[stored.length - 1];
  expect(Object.keys(newest.data).sort()).toEqual(["course", "text", "title"]);
  expect(newest.data.text).toBe(text);
});

test("E2E-16 [guard]: a signed-out or other-account move is refused and changes nothing", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const db = await create(request, DATABASES);
  const tcp = await create(request, TCP, net);
  const out = await send(request, "PUT", NOTES + "?id=" + tcp, { note: TCP, parentId: db }, null);
  expect(out.status).toBe(401);
  const other = await send(request, "PUT", NOTES + "?id=" + tcp, { note: TCP, parentId: db }, await cookieFor("mallory@example.test", "other-1"));
  expect(other.status).toBe(403);
  expect((await readNote(request, tcp)).parentId).toBe(net);
});

test("E2E-18: restoring a main topic's older version carries its course to its sub topics without versions for them", async ({ request }) => {
  dbReset();
  const net = await create(request, NETWORKING);
  const tcp = await create(request, TCP, net);
  expect((await put(request, net, { ...NETWORKING, course: "CS202" })).status).toBe(200);
  expect((await readNote(request, tcp)).course).toBe("CS202");
  const versions = await versionsOf(request, net);
  expect(versions).toHaveLength(2);
  const tcpVersions = await versionsOf(request, tcp);

  const older = versions.find((v) => !v.current) as Version;
  const restored = await send(request, "POST", HISTORY, { id: net, versionId: older.id });
  expect(restored.status, "restore status").toBe(200);
  expect((await readNote(request, net)).course).toBe("CS101");
  expect((await readNote(request, tcp)).course).toBe("CS101");
  expect(await versionsOf(request, tcp)).toEqual(tcpVersions);
});
