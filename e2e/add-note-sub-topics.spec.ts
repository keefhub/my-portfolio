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
