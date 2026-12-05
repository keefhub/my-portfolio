import fs from "node:fs";
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file, so every test starts by
// deleting it.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

const API = "/api/admin/study-notes/";
const MARK = "violet-heron-42";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GONE = "99999999-9999-4999-8999-999999999999";

type NoteContent = { title: string; course: string; text: string };
const NOTE_A: NoteContent = {
  title: "Week 1 - Big O",
  course: "COMP101",
  text: "Big O describes how running time grows with input size.",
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

function dbBreak(): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), unreachable: true }));
}

function dbFix(): void {
  const { unreachable: _unreachable, ...rest } = readDbFile();
  void _unreachable;
  fs.writeFileSync(DB_FILE, JSON.stringify(rest));
}

type Send = {
  cookie?: string;
  query?: string;
  body?: string;
};

function send(request: APIRequestContext, method: "GET" | "POST" | "PUT" | "DELETE", options: Send = {}): Promise<APIResponse> {
  const headers: Record<string, string> = {};
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return request.fetch(API + (options.query ?? ""), {
    method,
    headers,
    data: options.body,
    maxRedirects: 0,
  });
}

const noteBody = (note: unknown): string => JSON.stringify({ note });

// The owner `POST` of one note; returns its id. Seeds run one after another, so saved order is seeding order.
async function seed(request: APIRequestContext, note: NoteContent): Promise<string> {
  const res = await send(request, "POST", { cookie: await ownerCookie(), body: noteBody(note) });
  expect(res.status(), "seed status").toBe(200);
  const json = (await res.json()) as { id: string };
  return json.id;
}

async function ownerList(request: APIRequestContext): Promise<unknown> {
  const res = await send(request, "GET", { cookie: await ownerCookie() });
  expect(res.status(), "owner list status").toBe(200);
  return res.json();
}

test("E2E-01: the owner can add, list, open, change and delete a note through the route, text kept as typed", async ({
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const typedText = "  Big O describes how running time grows with input size.\n\n# Heading **bold**  ";

  // (1) POST
  const created = await send(request, "POST", {
    cookie: owner,
    body: JSON.stringify({
      note: { title: "  Week 1 - Big O  ", course: "  COMP101  ", text: typedText },
    }),
  });
  expect(created.status()).toBe(200);
  const createdJson = (await created.json()) as { id: string };
  expect(Object.keys(createdJson)).toEqual(["id"]);
  const id = createdJson.id;
  expect(id).toMatch(UUID);

  // (2) GET list
  const listed = await send(request, "GET", { cookie: owner });
  expect(listed.status()).toBe(200);
  expect(listed.headers()["cache-control"] ?? "").toContain("no-store");
  const listedText = await listed.text();
  expect(JSON.parse(listedText)).toEqual({ notes: [{ id, title: "Week 1 - Big O", course: "COMP101" }] });
  expect(listedText).not.toContain("Big O describes");

  // (3) GET one
  const opened = await send(request, "GET", { cookie: owner, query: "?id=" + id });
  expect(opened.status()).toBe(200);
  expect(await opened.json()).toEqual({
    note: { id, title: "Week 1 - Big O", course: "COMP101", text: typedText },
  });

  // (4) PUT
  const changed = await send(request, "PUT", {
    cookie: owner,
    query: "?id=" + id,
    body: noteBody({ title: "Week 1 - Big O", course: "COMP101", text: "New text." }),
  });
  expect(changed.status()).toBe(200);
  expect(await changed.json()).toEqual({ updated: true });
  const reopened = await send(request, "GET", { cookie: owner, query: "?id=" + id });
  expect(reopened.status()).toBe(200);
  const reopenedJson = (await reopened.json()) as { note: { text: string } };
  expect(reopenedJson.note.text).toBe("New text.");

  // (5) DELETE
  const removed = await send(request, "DELETE", { cookie: owner, query: "?id=" + id });
  expect(removed.status()).toBe(200);
  expect(await removed.json()).toEqual({ deleted: true });
  const finalList = await send(request, "GET", { cookie: owner });
  expect(finalList.status()).toBe(200);
  expect(await finalList.json()).toEqual({ notes: [] });
});

test("E2E-02: invalid input is refused with 400 or 404 and never adds or brings back a note", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const many = (ch: string, n: number): string => ch.repeat(n);
  const ok = { title: "T", course: "COMP101", text: "x" };

  const bodies: [string, string][] = [
    ["empty object", "{}"],
    ["empty title", noteBody({ ...ok, title: "" })],
    ["blank title", noteBody({ ...ok, title: "   " })],
    ["title of 201", noteBody({ ...ok, title: many("T", 201) })],
    ["empty course", noteBody({ ...ok, course: "" })],
    ["course of 101", noteBody({ ...ok, course: many("C", 101) })],
    ["empty text", noteBody({ ...ok, text: "" })],
    ["blank text", noteBody({ ...ok, text: "   \n\t " })],
    ["text of 100001", noteBody({ ...ok, text: many("x", 100001) })],
    ["NUL in title", noteBody({ ...ok, title: "bad\u0000title" })],
    ["NUL in course", noteBody({ ...ok, course: "bad\u0000course" })],
    ["NUL in text", noteBody({ ...ok, text: "bad\u0000text" })],
    ["title not a string", noteBody({ ...ok, title: 5 })],
    ["not json", "{not json"],
  ];
  for (const [label, body] of bodies) {
    const res = await send(request, "POST", { cookie: owner, body });
    expect(res.status(), "POST " + label + " status").toBe(400);
    expect(await res.json(), "POST " + label + " body").toEqual({ error: "invalid" });
    expect(await ownerList(request), "list after POST " + label).toEqual({ notes: [] });
  }

  const noteA = noteBody(NOTE_A);
  const putBadId = await send(request, "PUT", { cookie: owner, query: "?id=not-an-id", body: noteA });
  expect(putBadId.status()).toBe(400);
  expect(await putBadId.json()).toEqual({ error: "invalid" });
  const putNoId = await send(request, "PUT", { cookie: owner, body: noteA });
  expect(putNoId.status()).toBe(400);
  expect(await putNoId.json()).toEqual({ error: "invalid" });
  const putGone = await send(request, "PUT", { cookie: owner, query: "?id=" + GONE, body: noteA });
  expect(putGone.status()).toBe(404);
  expect(await putGone.json()).toEqual({ error: "not-found" });

  const delBadId = await send(request, "DELETE", { cookie: owner, query: "?id=not-an-id" });
  expect(delBadId.status()).toBe(400);
  expect(await delBadId.json()).toEqual({ error: "invalid" });
  const delGone = await send(request, "DELETE", { cookie: owner, query: "?id=" + GONE });
  expect(delGone.status()).toBe(404);
  expect(await delGone.json()).toEqual({ error: "not-found" });

  const getBadId = await send(request, "GET", { cookie: owner, query: "?id=not-an-id" });
  expect(getBadId.status()).toBe(400);
  expect(await getBadId.json()).toEqual({ error: "invalid" });
  const getGone = await send(request, "GET", { cookie: owner, query: "?id=" + GONE });
  expect(getGone.status()).toBe(404);
  expect(await getGone.json()).toEqual({ error: "not-found" });

  expect(await ownerList(request)).toEqual({ notes: [] });
});

test("E2E-03: anyone but the owner is refused on every method and leaves the notes untouched", async ({ request }) => {
  dbReset();
  const id = await seed(request, { title: "Week 1 - Big O", course: "COMP101", text: "Secret " + MARK });

  const visitors: [string, string | undefined, number, unknown][] = [
    ["no cookie", undefined, 401, { error: "not-signed-in" }],
    ["other account", await otherCookie(), 403, { error: "not-allowed" }],
  ];
  for (const [who, cookie, status, expected] of visitors) {
    const calls: [string, APIResponse][] = [
      ["GET list", await send(request, "GET", { cookie })],
      ["GET one", await send(request, "GET", { cookie, query: "?id=" + id })],
      [
        "POST",
        await send(request, "POST", {
          cookie,
          body: noteBody({ title: "Intruder", course: "COMP101", text: "intruder text" }),
        }),
      ],
      [
        "PUT",
        await send(request, "PUT", {
          cookie,
          query: "?id=" + id,
          body: noteBody({ title: "Hacked", course: "COMP101", text: "hacked text" }),
        }),
      ],
      ["DELETE", await send(request, "DELETE", { cookie, query: "?id=" + id })],
    ];
    for (const [label, res] of calls) {
      expect(res.status(), who + " " + label + " status").toBe(status);
      const text = await res.text();
      expect(JSON.parse(text), who + " " + label + " body").toEqual(expected);
      expect(text, who + " " + label + " leaks the note").not.toContain(MARK);
    }
  }

  const owner = await ownerCookie();
  const list = await send(request, "GET", { cookie: owner });
  expect(list.status()).toBe(200);
  expect(await list.json()).toEqual({ notes: [{ id, title: "Week 1 - Big O", course: "COMP101" }] });
  const one = await send(request, "GET", { cookie: owner, query: "?id=" + id });
  expect(one.status()).toBe(200);
  const oneJson = (await one.json()) as { note: { text: string } };
  expect(oneJson.note.text).toBe("Secret " + MARK);
});

test("E2E-04: refusals do not depend on the database, and an unreachable database gives the owner a fixed 503", async ({
  request,
}) => {
  dbReset();
  const id = await seed(request, NOTE_A);
  dbBreak();

  const notSignedIn = { error: "not-signed-in" };
  const notAllowed = { error: "not-allowed" };
  const other = await otherCookie();

  const noCookieGet = await send(request, "GET");
  expect(noCookieGet.status()).toBe(401);
  expect(await noCookieGet.json()).toEqual(notSignedIn);

  const noCookiePost = await send(request, "POST", { body: "{not json" });
  expect(noCookiePost.status()).toBe(401);
  expect(await noCookiePost.json()).toEqual(notSignedIn);

  const noCookieDelete = await send(request, "DELETE", { query: "?id=not-an-id" });
  expect(noCookieDelete.status()).toBe(401);
  expect(await noCookieDelete.json()).toEqual(notSignedIn);

  const otherPut = await send(request, "PUT", { cookie: other, query: "?id=not-an-id", body: "{not json" });
  expect(otherPut.status()).toBe(403);
  expect(await otherPut.json()).toEqual(notAllowed);

  const otherGet = await send(request, "GET", { cookie: other, query: "?id=" + id });
  expect(otherGet.status()).toBe(403);
  expect(await otherGet.json()).toEqual(notAllowed);

  const owner = await ownerCookie();
  const broken = await send(request, "GET", { cookie: owner });
  expect(broken.status()).toBe(503);
  const brokenText = await broken.text();
  expect(JSON.parse(brokenText)).toEqual({ error: "unavailable" });
  for (const leak of ["ECONNREFUSED", "10.1.2.3", "password-marker-standin"]) {
    expect(brokenText, "503 body leaks " + leak).not.toContain(leak);
  }

  dbFix();
  const fixed = await send(request, "GET", { cookie: owner });
  expect(fixed.status()).toBe(200);
  const fixedJson = (await fixed.json()) as { notes: unknown[] };
  expect(fixedJson.notes).toHaveLength(1);
});

test("E2E-05: the table is made by one new migration that matches the first-use statement and touches no other list", async () => {
  const names = fs.readdirSync("supabase/migrations").filter((name) => name.endsWith("_study_notes.sql"));
  expect(names).toHaveLength(1);
  const name = names[0];
  expect(name).toMatch(/^[0-9]{14}_[a-z0-9_]+\.sql$/);
  expect(name > "20261202020000_merge_site_content.sql").toBe(true);

  const migration = fs.readFileSync("supabase/migrations/" + name, "utf8");
  const lower = migration.toLowerCase();
  for (const needle of [
    "create table if not exists study_notes",
    "alter table study_notes enable row level security",
    "id text primary key",
    "title text not null",
    "course text not null",
    "body text not null",
    "saved_at timestamptz not null default now()",
  ]) {
    expect(lower, "migration contains " + needle).toContain(needle);
  }
  for (const banned of ["drop ", "truncate", "delete from", "create extension"]) {
    expect(lower, "migration contains " + banned).not.toContain(banned);
  }

  const sqlText = fs.readFileSync("src/lib/server/noteSql.ts", "utf8");
  const marker = "create table if not exists study_notes (";
  const statementOf = (text: string, endMark: string): string => {
    const start = text.toLowerCase().indexOf(marker);
    expect(start, "table statement found").toBeGreaterThanOrEqual(0);
    const end = text.indexOf(endMark, start);
    const raw = text.slice(start, end === -1 ? text.length : end);
    return raw.slice(0, raw.lastIndexOf(")") + 1).replace(/\s+/g, " ");
  };
  expect(statementOf(sqlText, "`")).toBe(statementOf(migration, ";"));

  const firstLine = sqlText.split("\n").find((line) => line.trim() !== "");
  expect((firstLine ?? "").trim()).toBe('import "server-only";');

  const listSql = fs.readFileSync("src/lib/server/listSql.ts", "utf8");
  expect(listSql.split("\n")).toContain(
    'export const LIST_TABLES: readonly ListTable[] = ["experience", "projects", "certifications", "tech_categories"];',
  );
  expect(listSql).not.toContain("study_notes");
});

test("E2E-06: the newest save comes first, an edit counts as a save, and a new note with a used title is a new note", async ({
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const titlesOf = async (): Promise<string[]> => {
    const res = await send(request, "GET", { cookie: owner });
    expect(res.status()).toBe(200);
    const json = (await res.json()) as { notes: { title: string }[] };
    return json.notes.map((n) => n.title);
  };

  const firstId = await seed(request, { title: "First", course: "COMP101", text: "t1" });
  await seed(request, { title: "Second", course: "MATH201", text: "t2" });
  await seed(request, { title: "Third", course: "COMP101", text: "t3" });
  expect(await titlesOf()).toEqual(["Third", "Second", "First"]);

  const edited = await send(request, "PUT", {
    cookie: owner,
    query: "?id=" + firstId,
    body: noteBody({ title: "First", course: "COMP101", text: "t1 edited" }),
  });
  expect(edited.status()).toBe(200);
  expect(await titlesOf()).toEqual(["First", "Third", "Second"]);

  await seed(request, { title: "Third", course: "COMP101", text: "t3 again" });
  const res = await send(request, "GET", { cookie: owner });
  const list = ((await res.json()) as { notes: { id: string; title: string }[] }).notes;
  expect(list.map((n) => n.title)).toEqual(["Third", "First", "Third", "Second"]);

  const [newerThird, olderThird] = [list[0], list[2]];
  expect(newerThird.id).not.toBe(olderThird.id);
  const textOf = async (id: string): Promise<string> => {
    const one = await send(request, "GET", { cookie: owner, query: "?id=" + id });
    expect(one.status()).toBe(200);
    return ((await one.json()) as { note: { text: string } }).note.text;
  };
  expect(await textOf(newerThird.id)).toBe("t3 again");
  expect(await textOf(olderThird.id)).toBe("t3");
});
