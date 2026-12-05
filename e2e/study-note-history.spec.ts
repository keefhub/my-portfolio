import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file with the two older note specs
// (e2e/study-notes-by-course.spec.ts, e2e/notes-searchable-by-meaning.spec.ts), so every test starts with dbReset()
// and this file must never run in parallel with them.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

const NOTES = "/api/admin/study-notes/";
const ROUTE = "/api/admin/history/study-notes/";
const GONE = "99999999-9999-4999-8999-999999999999";

type NoteContent = { title: string; course: string; text: string };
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
const SORT: NoteContent = {
  title: "Sorting",
  course: "COMP2521",
  text: "Merge sort splits the list in half and merges the sorted halves.",
};

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({
  sub: "other-1",
  email: "mallory@example.test",
  name: "Mallory Intruder",
  emailVerified: true,
});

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

type Sent = { status: number; text: string; json: unknown };

/** One request with `maxRedirects: 0`; `cookie` undefined sends none. */
async function send(
  request: APIRequestContext,
  method: string,
  url: string,
  cookie?: string,
  extra: { data?: string; contentType?: string } = {},
): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  if (extra.contentType !== undefined) headers["content-type"] = extra.contentType;
  const res = await request.fetch(url, { method, headers, data: extra.data, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

async function ownerSend(
  request: APIRequestContext,
  method: string,
  url: string,
  data?: unknown,
): Promise<Sent> {
  return send(request, method, url, await ownerCookie(), {
    data: data === undefined ? undefined : JSON.stringify(data),
    contentType: data === undefined ? undefined : "application/json",
  });
}

/** The owner `POST` of one note; returns its id. */
async function create(request: APIRequestContext, note: NoteContent): Promise<string> {
  const res = await ownerSend(request, "POST", NOTES, { note });
  expect(res.status, "create status").toBe(200);
  return (res.json as { id: string }).id;
}

/** The owner `PUT` of one note; returns the status. */
async function save(request: APIRequestContext, id: string, note: NoteContent): Promise<number> {
  const res = await ownerSend(request, "PUT", NOTES + "?id=" + id, { note });
  return res.status;
}

type NoteRead = { id: string; title: string; course: string; text: string };

async function readNote(request: APIRequestContext, id: string): Promise<NoteRead> {
  const res = await ownerSend(request, "GET", NOTES + "?id=" + id);
  expect(res.status, "read note status").toBe(200);
  return (res.json as { note: NoteRead }).note;
}

/** The note reads exactly this content. */
function expectNote(note: NoteRead, id: string, expected: NoteContent): void {
  expect(note.id).toBe(id);
  expect(note.title).toBe(expected.title);
  expect(note.course).toBe(expected.course);
  expect(note.text).toBe(expected.text);
}

type Version = { id: string; savedAt: string; title: string; status: string | null; current: boolean };

/** The owner `GET ROUTE?id=<id>`. */
async function historyOf(request: APIRequestContext, id: string): Promise<Sent & { versions: Version[] }> {
  const res = await ownerSend(request, "GET", ROUTE + "?id=" + id);
  const versions = ((res.json as { versions?: Version[] } | null)?.versions ?? []) as Version[];
  return { ...res, versions };
}

/** The `POST ROUTE` with `{ id, versionId }`, as the owner unless a cookie is given. */
async function restoreOf(request: APIRequestContext, id: string, versionId: string, cookie?: string): Promise<Sent> {
  if (cookie === undefined) return ownerSend(request, "POST", ROUTE, { id, versionId });
  return send(request, "POST", ROUTE, cookie, {
    data: JSON.stringify({ id, versionId }),
    contentType: "application/json",
  });
}

/** The id of the listed save with this title. */
function versionIdOf(versions: Version[], title: string): string {
  const found = versions.find((v) => v.title === title);
  expect(found, `a listed save titled ${title}`).toBeDefined();
  return (found as Version).id;
}

const titlesOf = (versions: Version[]): string[] => versions.map((v) => v.title);

/** SORT, then A1 (id n), then A2 and A3 as saves of n. */
async function threeSaves(request: APIRequestContext): Promise<{ n: string; sorting: string }> {
  const sorting = await create(request, SORT);
  const n = await create(request, A1);
  expect(await save(request, n, A2), "save A2").toBe(200);
  expect(await save(request, n, A3), "save A3").toBe(200);
  return { n, sorting };
}

test("E2E-01: every changed save of a note records one version, an unchanged or refused save records none, a note stored before saves were kept has none, and a delete removes the note's saves", async ({ request }) => {
  dbReset();

  // (1) the first save
  const n = await create(request, A1);
  const first = await historyOf(request, n);
  expect(first.status).toBe(200);
  expect(first.versions).toHaveLength(1);
  expect(first.versions[0].title).toBe("Binary trees");
  expect(first.versions[0].current).toBe(true);
  expect(first.versions[0].status).toBeNull();
  expect(new Date(first.versions[0].savedAt).toISOString()).toBe(first.versions[0].savedAt);
  expect(Object.keys(first.versions[0]).sort()).toEqual(["current", "id", "savedAt", "status", "title"]);
  expect(first.text).not.toContain("A binary tree has at most");
  expect(first.text).not.toContain("COMP2521");

  // (2) a changed save
  expect(await save(request, n, A2)).toBe(200);
  const second = await historyOf(request, n);
  expect(second.versions).toHaveLength(2);
  expect(titlesOf(second.versions)).toEqual(["Binary trees and heaps", "Binary trees"]);
  expect(second.versions.map((v) => v.current)).toEqual([true, false]);

  // (3) the same content again
  expect(await save(request, n, A2)).toBe(200);
  expect((await historyOf(request, n)).versions, "an unchanged save records nothing").toHaveLength(2);

  // (4) the same content with untrimmed course
  expect(await save(request, n, { ...A2, course: "  COMP2521  " })).toBe(200);
  expect((await historyOf(request, n)).versions, "a course that trims to the stored one records nothing").toHaveLength(2);

  // (5) a changed text
  const longer = A2.text + " Heaps are complete trees.";
  expect(await save(request, n, { ...A2, text: longer })).toBe(200);
  expect((await historyOf(request, n)).versions).toHaveLength(3);

  // (6) a changed course and text
  expect(await save(request, n, { ...A2, text: longer, course: "COMP2522" })).toBe(200);
  const sixth = await historyOf(request, n);
  expect(sixth.versions).toHaveLength(4);
  expect(sixth.versions[0].title).toBe("Binary trees and heaps");

  // (7) a refused save
  expect(await save(request, n, { ...A2, title: "" }), "an empty title is refused").toBe(400);
  expect((await historyOf(request, n)).versions).toHaveLength(4);

  // (8) a note stored before saves were kept
  const p = await create(request, { title: "Old note", course: "COMP2521", text: "Stored before saves were kept." });
  const { entryHistory: _entryHistory, ...withoutHistory } = readDbFile();
  void _entryHistory;
  writeDbFile(withoutHistory);
  const old = await historyOf(request, p);
  expect(old.status).toBe(200);
  expect(old.json).toEqual({ versions: [] });
  expect(await save(request, p, { title: "Old note", course: "COMP2521", text: "Stored before saves were kept." })).toBe(200);
  expect((await historyOf(request, p)).json).toEqual({ versions: [] });
  expect(await save(request, p, { title: "Old note renamed", course: "COMP2521", text: "Stored before saves were kept." })).toBe(200);
  const renamed = await historyOf(request, p);
  expect(renamed.versions).toHaveLength(1);
  expect(renamed.versions[0].title).toBe("Old note renamed");
  expect(renamed.versions[0].current).toBe(true);

  // (9) a delete
  const deleted = await ownerSend(request, "DELETE", NOTES + "?id=" + n);
  expect(deleted.status).toBe(200);
  expect(deleted.json).toEqual({ deleted: true });
  const gone = await historyOf(request, n);
  expect(gone.status).toBe(200);
  expect(gone.json).toEqual({ versions: [] });
  expect((await historyOf(request, p)).versions).toHaveLength(1);
});

test("E2E-02: a note keeps its last 20 saves, one note's saves never touch another's, and a restore counts as a save", async ({ request }) => {
  dbReset();

  const m = await create(request, { title: "Other 1", course: "COMP2521", text: "Other text 1" });
  for (const i of [2, 3]) {
    expect(await save(request, m, { title: "Other " + i, course: "COMP2521", text: "Other text " + i })).toBe(200);
  }
  const n = await create(request, { title: "Save 1", course: "COMP2521", text: "Text 1" });
  for (let i = 2; i <= 22; i++) {
    expect(await save(request, n, { title: "Save " + i, course: "COMP2521", text: "Text " + i }), "save " + i).toBe(200);
  }

  const afterTwentyTwo = await historyOf(request, n);
  expect(afterTwentyTwo.versions).toHaveLength(20);
  expect(titlesOf(afterTwentyTwo.versions)).toEqual(Array.from({ length: 20 }, (_, k) => "Save " + (22 - k)));
  expect(afterTwentyTwo.versions.map((v) => v.current)).toEqual([true, ...Array.from({ length: 19 }, () => false)]);
  expect(titlesOf(afterTwentyTwo.versions)).not.toContain("Save 1");
  expect(titlesOf(afterTwentyTwo.versions)).not.toContain("Save 2");
  expect(titlesOf((await historyOf(request, m)).versions)).toEqual(["Other 3", "Other 2", "Other 1"]);

  expect(await save(request, n, { title: "Save 23", course: "COMP2521", text: "Text 23" })).toBe(200);
  const afterTwentyThree = await historyOf(request, n);
  expect(afterTwentyThree.versions).toHaveLength(20);
  expect(afterTwentyThree.versions[0].title).toBe("Save 23");
  expect(afterTwentyThree.versions[19].title).toBe("Save 4");
  expect((await historyOf(request, m)).versions).toHaveLength(3);

  const restored = await restoreOf(request, n, versionIdOf(afterTwentyThree.versions, "Save 4"));
  expect(restored.status).toBe(200);
  expect(restored.json).toEqual({ restored: true });
  const afterRestore = await historyOf(request, n);
  expect(afterRestore.versions).toHaveLength(20);
  expect(afterRestore.versions[0].title).toBe("Save 4");
  expect(afterRestore.versions[0].current).toBe(true);
  expect(afterRestore.versions[1].title).toBe("Save 23");
  expect(afterRestore.versions[19].title).toBe("Save 5");
  expect((await historyOf(request, m)).versions).toHaveLength(3);
});

test("E2E-03: the route refuses a malformed, newest, unknown or wrongly-methoded request and changes nothing", async ({ request }) => {
  dbReset();
  const { n } = await threeSaves(request);
  const versions = (await historyOf(request, n)).versions;
  const cookie = await ownerCookie();
  const json = { contentType: "application/json" };
  const body = (value: unknown) => ({ ...json, data: JSON.stringify(value) });

  const invalid = { error: "invalid" };
  const notFound = { error: "not-found" };

  const bareGet = await send(request, "GET", ROUTE + "?id=not-an-id", cookie);
  expect([bareGet.status, bareGet.json]).toEqual([400, invalid]);

  const noId = await send(request, "GET", ROUTE, cookie);
  expect([noId.status, noId.json]).toEqual([400, invalid]);

  const unknownNote = await send(request, "GET", ROUTE + "?id=" + GONE, cookie);
  expect([unknownNote.status, unknownNote.json]).toEqual([200, { versions: [] }]);

  const brokenBody = await send(request, "POST", ROUTE, cookie, { data: "{", contentType: "application/json" });
  expect([brokenBody.status, brokenBody.json]).toEqual([400, invalid]);

  expect((await send(request, "POST", ROUTE, cookie, body({ id: "bad", versionId: "1" }))).status).toBe(400);
  expect((await send(request, "POST", ROUTE, cookie, body({ id: n, versionId: "abc" }))).status).toBe(400);
  expect((await send(request, "POST", ROUTE, cookie, body({ versionId: "1" }))).status).toBe(400);

  const unknownSave = await send(request, "POST", ROUTE, cookie, body({ id: n, versionId: "999999" }));
  expect([unknownSave.status, unknownSave.json]).toEqual([404, notFound]);

  const newest = await send(request, "POST", ROUTE, cookie, body({ id: n, versionId: versions[0].id }));
  expect([newest.status, newest.json], "the newest save cannot be restored").toEqual([400, invalid]);

  const unknownNoteRestore = await send(request, "POST", ROUTE, cookie, body({ id: GONE, versionId: "1" }));
  expect([unknownNoteRestore.status, unknownNoteRestore.json]).toEqual([404, notFound]);

  expect((await send(request, "PUT", ROUTE, cookie)).status).toBe(405);
  expect((await send(request, "DELETE", ROUTE, cookie)).status).toBe(405);

  expectNote(await readNote(request, n), n, A3);
  expect(titlesOf((await historyOf(request, n)).versions)).toEqual([
    "Trees, heaps and graphs",
    "Binary trees and heaps",
    "Binary trees",
  ]);
});

test("E2E-04: a restore writes the saved title, course and text back, records one new save, leaves other notes alone and records nothing for identical content", async ({ request }) => {
  dbReset();
  const { n, sorting } = await threeSaves(request);
  const before = (await historyOf(request, n)).versions;
  const olderIds = ["Binary trees", "Binary trees and heaps", "Trees, heaps and graphs"].map((t) => versionIdOf(before, t));

  // the first restore
  const first = await restoreOf(request, n, versionIdOf(before, "Binary trees"));
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ restored: true });
  expectNote(await readNote(request, n), n, A1);
  const afterFirst = (await historyOf(request, n)).versions;
  expect(afterFirst).toHaveLength(4);
  expect(titlesOf(afterFirst)).toEqual(["Binary trees", "Trees, heaps and graphs", "Binary trees and heaps", "Binary trees"]);
  expect(afterFirst.map((v) => v.current)).toEqual([true, false, false, false]);
  expect(afterFirst.slice(1).map((v) => v.id)).toEqual([olderIds[2], olderIds[1], olderIds[0]]);

  // the other note
  expectNote(await readNote(request, sorting), sorting, SORT);
  expect((await historyOf(request, sorting)).versions).toHaveLength(1);

  // a different save, then the same save again
  const heapsId = versionIdOf(afterFirst, "Binary trees and heaps");
  const second = await restoreOf(request, n, heapsId);
  expect(second.status).toBe(200);
  const afterSecond = (await historyOf(request, n)).versions;
  expect(afterSecond).toHaveLength(5);
  expect(afterSecond[0].title).toBe("Binary trees and heaps");

  const repeated = await restoreOf(request, n, heapsId);
  expect(repeated.status).toBe(200);
  expect((await historyOf(request, n)).versions, "identical content records nothing").toHaveLength(5);

  // a note whose course changed
  const c = await create(request, { title: "Graphs", course: "COMP2521", text: "Edges join vertices." });
  expect(await save(request, c, { title: "Graphs", course: "COMP2522", text: "Edges join vertices." })).toBe(200);
  const cVersions = (await historyOf(request, c)).versions;
  expect(cVersions).toHaveLength(2);
  const restoredC = await restoreOf(request, c, cVersions[1].id);
  expect(restoredC.status).toBe(200);
  expect((await readNote(request, c)).course).toBe("COMP2521");
  const list = await ownerSend(request, "GET", NOTES);
  expect(list.status).toBe(200);
  const notes = (list.json as { notes: { id: string; course: string }[] }).notes;
  expect(notes[0].id).toBe(c);
  expect(notes[0].course).toBe("COMP2521");
});

test("E2E-05: only the owner can list or restore a note's saves, and nothing leaks or changes when the database is unreachable", async ({ request }) => {
  dbReset();
  const { n } = await threeSaves(request);
  const versions = (await historyOf(request, n)).versions;
  expect(versions).toHaveLength(3);
  const restoreBody = JSON.stringify({ id: n, versionId: versions[2].id });

  const callers: { cookie: string | undefined; status: number; body: unknown }[] = [
    { cookie: undefined, status: 401, body: { error: "not-signed-in" } },
    { cookie: await otherCookie(), status: 403, body: { error: "not-allowed" } },
  ];

  async function refusals(): Promise<Sent[]> {
    const sent: Sent[] = [];
    for (const caller of callers) {
      sent.push(await send(request, "GET", ROUTE + "?id=" + n, caller.cookie));
      sent.push(await send(request, "POST", ROUTE, caller.cookie, { data: restoreBody, contentType: "application/json" }));
    }
    return sent;
  }

  function expectRefused(sent: Sent[]): void {
    expect(sent).toHaveLength(4);
    sent.forEach((reply, index) => {
      const caller = callers[Math.floor(index / 2)];
      expect(reply.status).toBe(caller.status);
      expect(reply.json).toEqual(caller.body);
      for (const word of ["Binary trees", "heaps", "graph", "COMP2521"]) expect(reply.text).not.toContain(word);
    });
  }

  expectRefused(await refusals());
  expectNote(await readNote(request, n), n, A3);
  expect((await historyOf(request, n)).versions).toHaveLength(3);

  dbBreak();
  try {
    expectRefused(await refusals());
    const owner = await ownerSend(request, "GET", ROUTE + "?id=" + n);
    expect([owner.status, owner.json]).toEqual([503, { error: "unavailable" }]);
  } finally {
    dbFix();
  }
  expect((await historyOf(request, n)).versions).toHaveLength(3);
});
