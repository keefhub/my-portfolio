import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const CHECK = "/api/admin/tasks/checklist/";
const GONE = "99999999-9999-4999-8999-999999999999";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const cookieOf = async (claims: Claims): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(claims));
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
const fileText = (): string => (fs.existsSync(DB_FILE) ? fs.readFileSync(DB_FILE, "utf8") : "");
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  writeDbFile(content);
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}
const dbMark = (): void => dbSetFlag("tasksUnreachable");
const dbUnmark = (): void => dbUnsetFlag("tasksUnreachable");

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("tasksUnreachable");
    dbUnsetFlag("taskFinishNow");
  }
});

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };

async function send(
  request: APIRequestContext,
  cookie: string | null,
  method: string,
  url: string,
  data?: unknown,
  raw?: string,
): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (raw !== undefined) {
    body = raw;
    headers["content-type"] = "application/json";
  } else if (data !== undefined) {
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

const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");
const listOf = (key: string): unknown[] => (readDbFile()[key] as unknown[] | undefined) ?? [];

const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
const MOVE = "/api/admin/tasks/move/";
const DONE_API = "/api/admin/tasks/done-column/";

type Task = { id: string; columnId: string; title: string; description: string; priority: string; dueDate: string | null; points: number | null; finishedOn: string | null };
type Column = { id: string; name: string };
const taskOf = (reply: Reply): Task => (reply.json as { task: Task }).task;

type ColumnIds = { TODO: string; PROG: string; DONE: string };
async function columnIds(request: APIRequestContext, owner: string): Promise<ColumnIds> {
  const reply = await send(request, owner, "GET", COLUMNS);
  expect(reply.status).toBe(200);
  const columns = (reply.json as { columns: Column[] }).columns;
  const id = (name: string): string => {
    const found = columns.find((c) => c.name === name);
    expect(found, name).toBeDefined();
    return found!.id;
  };
  return { TODO: id("To do"), PROG: id("In progress"), DONE: id("Done") };
}
async function getDone(request: APIRequestContext, owner: string): Promise<string | null> {
  const reply = await send(request, owner, "GET", DONE_API);
  expect(reply.status).toBe(200);
  return (reply.json as { doneColumnId: string | null }).doneColumnId;
}
async function boardIds(request: APIRequestContext, owner: string): Promise<ColumnIds & { doneColumnId: string | null }> {
  const ids = await columnIds(request, owner);
  return { ...ids, doneColumnId: await getDone(request, owner) };
}
const taskBody = (columnId: string, title: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  columnId,
  title,
  description: "",
  priority: "medium",
  dueDate: null,
  ...extra,
});
async function postTaskIn(request: APIRequestContext, owner: string, columnId: string, title: string, extra: Record<string, unknown> = {}): Promise<Task> {
  const reply = await send(request, owner, "POST", API, taskBody(columnId, title, extra));
  expect(reply.status).toBe(200);
  return taskOf(reply);
}

const moveTo = (request: APIRequestContext, owner: string, id: string, columnId: string): Promise<Reply> =>
  send(request, owner, "POST", MOVE, { id, columnId, index: null });
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  writeDbFile(content);
}

const LINKS = "/api/admin/tasks/links/";
const NOTES_API = "/api/admin/study-notes/";
const POSTS_API = "/api/admin/blog-posts/";
type Link = { id: string; taskId: string; kind: "note" | "post"; targetId: string; title: string; available: boolean };
const LINK_KEYS = ["available", "id", "kind", "targetId", "taskId", "title"];
async function postNote(request: APIRequestContext, owner: string, title: string): Promise<string> {
  const reply = await send(request, owner, "POST", NOTES_API, { note: { title, course: "COMP101", text: "Body of " + title } });
  expect(reply.status).toBe(200);
  return (reply.json as { id: string }).id;
}
async function postPost(request: APIRequestContext, owner: string, slug: string, title: string): Promise<string> {
  const content = { title, excerpt: "Excerpt", date: "2026-12-01", slug, tags: [], coverImage: "", coverAlt: "", body: "Body of " + title, featured: false, draft: true };
  const reply = await send(request, owner, "POST", POSTS_API, { content });
  expect(reply.status).toBe(200);
  return slug;
}
const postLink = (request: APIRequestContext, owner: string, taskId: string, kind: "note" | "post", targetId: string): Promise<Reply> =>
  send(request, owner, "POST", LINKS, { taskId, kind, targetId });
const linkOf = (reply: Reply): Link => (reply.json as { link: Link }).link;
async function getLinks(request: APIRequestContext, owner: string): Promise<Link[]> {
  const reply = await send(request, owner, "GET", LINKS);
  expect(reply.status).toBe(200);
  return (reply.json as { links: Link[] }).links;
}
const linksOfTask = (links: Link[], taskId: string): Link[] => links.filter((l) => l.taskId === taskId);
const pair = (reply: Reply): [number, unknown] => [reply.status, reply.json];

test("E2E-01: only the owner uses the links route, the owner check comes first, and the list is read safely", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const n = await postNote(request, owner, "Binary trees");
  const A = await postLink(request, owner, T.id, "note", n);
  expect(A.status).toBe(200);

  // (1)
  const before = fileText();
  const probes: [string, string, unknown?][] = [
    ["GET", LINKS],
    ["GET", LINKS + "?choices=1"],
    ["POST", LINKS, { taskId: T.id, kind: "note", targetId: n }],
    ["DELETE", LINKS + "?id=" + linkOf(A).id],
  ];
  const texts: string[] = [];
  for (const [method, url, data] of probes) {
    const anon = await send(request, null, method, url, data);
    expect(pair(anon), method + " " + url).toEqual([401, { error: "not-signed-in" }]);
    texts.push(anon.text);
    const intruder = await send(request, other, method, url, data);
    expect(pair(intruder), method + " " + url).toEqual([403, { error: "not-allowed" }]);
    texts.push(intruder.text);
  }
  expect(texts).toHaveLength(8);
  for (const text of texts) {
    expect(text).not.toContain("Binary trees");
    expect(text).not.toContain("taskId");
  }
  const after = fileText();
  expect(after).toBe(before);

  // (2)
  const read = await send(request, owner, "GET", LINKS);
  expect(read.status).toBe(200);
  const links = (read.json as { links: Link[] }).links;
  expect(links).toHaveLength(1);
  expect(Object.keys(links[0]).sort()).toEqual(LINK_KEYS);
  expect(links[0].available).toBe(true);
  expect(links[0].title).toBe("Binary trees");
  expect(read.headers["cache-control"]).toContain("no-store");

  // (3)
  writeDbFile({
    ...readDbFile(),
    task_links: [
      { id: "11111111-1111-4111-8111-111111111111", taskId: T.id, kind: "note", targetId: n, title: "Binary trees" },
      "not an object",
      { id: 5, taskId: T.id, kind: "note", targetId: n, title: "Bad id" },
      { id: "33333333-3333-4333-8333-333333333333", taskId: T.id, kind: "file", targetId: "x", title: "Bad kind" },
      { id: "22222222-2222-4222-8222-222222222222", taskId: T.id, kind: "post", targetId: "no-such-post", title: "Gone post" },
    ],
  });
  const stored = await send(request, owner, "GET", LINKS);
  expect(stored.status).toBe(200);
  expect((stored.json as { links: unknown }).links).toEqual([
    { id: "11111111-1111-4111-8111-111111111111", taskId: T.id, kind: "note", targetId: n, title: "Binary trees", available: true },
    { id: "22222222-2222-4222-8222-222222222222", taskId: T.id, kind: "post", targetId: "no-such-post", title: "Gone post", available: false },
  ]);

  // (4)
  dbMark();
  const unavailable = [
    await send(request, owner, "GET", LINKS),
    await send(request, owner, "POST", LINKS, { taskId: T.id, kind: "note", targetId: n }),
    await send(request, owner, "DELETE", LINKS + "?id=" + GONE),
  ];
  for (const down of unavailable) {
    expect(pair(down)).toEqual([503, { error: "unavailable" }]);
    expect(down.text).not.toContain("ECONNREFUSED");
    expect(down.text).not.toContain("password");
  }
  const choices = await send(request, owner, "GET", LINKS + "?choices=1");
  expect(choices.status).toBe(200);
  expect(choices.text).toContain("Binary trees");
  const check = await send(request, owner, "GET", CHECK);
  expect(check.status).toBe(200);
  dbUnmark();
  const back = await send(request, owner, "GET", LINKS);
  expect(back.status).toBe(200);

  // (5)
  const source = readSource("src/app/api/admin/tasks/links/route.ts");
  const names = [...source.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((m) => m[1]).sort();
  expect(names).toEqual(["DELETE", "GET", "POST", "dynamic"]);
  expect(source.indexOf("refusal(")).not.toBe(-1);
  expect(source.indexOf("service.")).not.toBe(-1);
  expect(source.indexOf("refusal(")).toBeLessThan(source.indexOf("service."));
});

test("E2E-02: the owner links a task to a note and a post, and reads links and choices without writing", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const U = await postTaskIn(request, owner, ids.TODO, "Other task");
  const n = await postNote(request, owner, "Binary trees");
  const p = await postPost(request, owner, "notes-on-caching", "Notes on caching");
  const notesBefore = (await send(request, owner, "GET", NOTES_API)).text;
  const postsBefore = (await send(request, owner, "GET", POSTS_API)).text;

  // (1)
  const A = await postLink(request, owner, T.id, "note", n);
  const B = await postLink(request, owner, T.id, "post", p);
  const C = await postLink(request, owner, U.id, "note", n);
  for (const reply of [A, B, C]) {
    expect(reply.status).toBe(200);
    expect(Object.keys(linkOf(reply)).sort()).toEqual(LINK_KEYS);
  }
  expect(linkOf(A)).toMatchObject({ kind: "note", targetId: n, title: "Binary trees", available: true, taskId: T.id });
  expect(linkOf(A).id).toMatch(UUID);
  expect(linkOf(B)).toMatchObject({ kind: "post", targetId: "notes-on-caching", title: "Notes on caching", available: true });

  // (2)
  const list = await send(request, owner, "GET", LINKS);
  expect(list.status).toBe(200);
  const body = list.json as { links: Link[] };
  expect(Object.keys(body)).toEqual(["links"]);
  expect(body.links.map((l) => l.title)).toEqual(["Binary trees", "Notes on caching", "Binary trees"]);
  expect(body.links.map((l) => l.taskId)).toEqual([T.id, T.id, U.id]);

  // (3)
  const choices = await send(request, owner, "GET", LINKS + "?choices=1");
  expect(choices.status).toBe(200);
  expect(choices.json).toEqual({
    choices: [
      { kind: "note", targetId: n, title: "Binary trees" },
      { kind: "post", targetId: "notes-on-caching", title: "Notes on caching" },
    ],
  });
  expect(choices.headers["cache-control"]).toContain("no-store");

  // (4)
  const x = fileText();
  await send(request, owner, "GET", LINKS);
  await send(request, owner, "GET", LINKS + "?choices=1");
  const y = fileText();
  expect(y).toBe(x);
  expect((await send(request, owner, "GET", NOTES_API)).text).toBe(notesBefore);
  expect((await send(request, owner, "GET", POSTS_API)).text).toBe(postsBefore);
});

test("E2E-03: a link is added once, up to 50, and only for a real task and a real note or post", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const n = await postNote(request, owner, "Binary trees");
  const n2 = await postNote(request, owner, "Shared title");
  const p2 = await postPost(request, owner, "shared-title", "Shared title");

  // (1)
  const first = await postLink(request, owner, T.id, "note", n);
  expect(first.status).toBe(200);
  expect(pair(await postLink(request, owner, T.id, "note", n))).toEqual([409, { error: "duplicate" }]);

  // (2)
  expect((await postLink(request, owner, T.id, "note", n2)).status).toBe(200);
  expect((await postLink(request, owner, T.id, "post", p2)).status).toBe(200);
  expect(pair(await postLink(request, owner, T.id, "post", p2))).toEqual([409, { error: "duplicate" }]);

  // (3)
  const U = await postTaskIn(request, owner, ids.TODO, "Many links");
  const ns: string[] = [];
  for (let i = 1; i <= 51; i += 1) ns.push(await postNote(request, owner, "Note " + String(i).padStart(2, "0")));
  const accepted: Reply[] = [];
  for (let i = 0; i < 50; i += 1) accepted.push(await postLink(request, owner, U.id, "note", ns[i]));
  for (const reply of accepted) expect(reply.status).toBe(200);
  expect(linksOfTask(await getLinks(request, owner), U.id)).toHaveLength(50);
  expect(pair(await postLink(request, owner, U.id, "note", ns[50]))).toEqual([409, { error: "too-many" }]);
  expect(pair(await postLink(request, owner, U.id, "note", ns[0]))).toEqual([409, { error: "duplicate" }]);
  const del = await send(request, owner, "DELETE", LINKS + "?id=" + linkOf(accepted[49]).id);
  expect(del.status).toBe(200);
  expect(linksOfTask(await getLinks(request, owner), U.id)).toHaveLength(49);
  expect((await postLink(request, owner, U.id, "note", ns[50])).status).toBe(200);
  expect(linksOfTask(await getLinks(request, owner), U.id)).toHaveLength(50);

  // (4)
  const bad: [unknown?, string?][] = [
    [{}],
    [{ taskId: T.id, kind: "note" }],
    [{ taskId: T.id, kind: "file", targetId: n }],
    [{ taskId: 5, kind: "note", targetId: n }],
    [{ taskId: "not-an-id", kind: "note", targetId: n }],
    [{ taskId: T.id, kind: "note", targetId: "not-an-id" }],
    [{ taskId: T.id, kind: "post", targetId: "Not A Slug" }],
    [{ taskId: T.id, kind: "note", targetId: n, title: "x" }],
    [["x"]],
    [undefined, "not json"],
  ];
  for (const [data, raw] of bad) {
    const reply = await send(request, owner, "POST", LINKS, data, raw);
    expect(pair(reply), JSON.stringify(data ?? raw)).toEqual([400, { error: "invalid" }]);
  }

  // (5)
  expect(pair(await postLink(request, owner, GONE, "note", n))).toEqual([404, { error: "task-not-found" }]);
  expect(pair(await postLink(request, owner, T.id, "note", GONE))).toEqual([404, { error: "target-not-found" }]);
  expect(pair(await postLink(request, owner, T.id, "post", "no-such-post"))).toEqual([404, { error: "target-not-found" }]);

  // (6)
  const all = await getLinks(request, owner);
  const ofT = linksOfTask(all, T.id);
  expect(ofT.map((l) => l.targetId)).toEqual([n, n2, p2]);
  expect(ofT.map((l) => l.title)).toEqual(["Binary trees", "Shared title", "Shared title"]);
  expect(ofT.map((l) => l.kind)).toEqual(["note", "note", "post"]);
  expect(all).toHaveLength(3 + 50);
});

test("E2E-04: the owner removes a link and the note or post is untouched", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const n = await postNote(request, owner, "Binary trees");
  const p = await postPost(request, owner, "notes-on-caching", "Notes on caching");
  const notesBefore = (await send(request, owner, "GET", NOTES_API)).text;
  const postsBefore = (await send(request, owner, "GET", POSTS_API)).text;
  const A = await postLink(request, owner, T.id, "note", n);
  const B = await postLink(request, owner, T.id, "post", p);
  expect(A.status).toBe(200);
  expect(B.status).toBe(200);

  // (1)
  const removed = await send(request, owner, "DELETE", LINKS + "?id=" + linkOf(A).id);
  expect(pair(removed)).toEqual([200, { deleted: true }]);
  expect(await getLinks(request, owner)).toEqual([linkOf(B)]);

  // (2)
  const again = await send(request, owner, "DELETE", LINKS + "?id=" + linkOf(A).id);
  expect(pair(again)).toEqual([404, { error: "not-found" }]);

  // (3)
  expect(pair(await send(request, owner, "DELETE", LINKS))).toEqual([400, { error: "invalid" }]);
  expect(pair(await send(request, owner, "DELETE", LINKS + "?id=not-an-id"))).toEqual([400, { error: "invalid" }]);
  expect(pair(await send(request, owner, "DELETE", LINKS + "?id=" + GONE))).toEqual([404, { error: "not-found" }]);
  expect(await getLinks(request, owner)).toEqual([linkOf(B)]);

  // (4)
  expect((await postLink(request, owner, T.id, "note", n)).status).toBe(200);

  // (5)
  expect((await send(request, owner, "GET", NOTES_API)).text).toBe(notesBefore);
  expect((await send(request, owner, "GET", POSTS_API)).text).toBe(postsBefore);
});

test("E2E-05: a renamed original shows its new title, a deleted one keeps its link with the stored title", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const n = await postNote(request, owner, "Binary trees");
  const p = await postPost(request, owner, "notes-on-caching", "Notes on caching");
  const A = await postLink(request, owner, T.id, "note", n);
  const B = await postLink(request, owner, T.id, "post", p);
  expect(A.status).toBe(200);
  expect(B.status).toBe(200);

  // (1)
  const renamed = await send(request, owner, "PUT", NOTES_API + "?id=" + n, { note: { title: "Binary trees II", course: "COMP101", text: "Body" } });
  expect(renamed.status).toBe(200);
  const afterRename = await getLinks(request, owner);
  const a1 = afterRename.find((l) => l.id === linkOf(A).id)!;
  expect(a1.title).toBe("Binary trees II");
  expect(a1.available).toBe(true);

  // (2)
  const x = JSON.stringify(listOf("task_links"));
  const deletedPost = await send(request, owner, "DELETE", POSTS_API + "?id=notes-on-caching");
  expect(deletedPost.status).toBe(200);
  const afterPost = await getLinks(request, owner);
  const y = JSON.stringify(listOf("task_links"));
  expect(afterPost).toHaveLength(2);
  const b2 = afterPost.find((l) => l.id === linkOf(B).id)!;
  expect(b2.title).toBe("Notes on caching");
  expect(b2.available).toBe(false);
  const a2 = afterPost.find((l) => l.id === linkOf(A).id)!;
  expect(a2).toEqual(a1);
  expect(y).toBe(x);

  // (3)
  const deletedNote = await send(request, owner, "DELETE", NOTES_API + "?id=" + n);
  expect(deletedNote.status).toBe(200);
  const afterNote = await getLinks(request, owner);
  expect(afterNote).toHaveLength(2);
  expect(afterNote.map((l) => l.available)).toEqual([false, false]);
  expect(afterNote.find((l) => l.id === linkOf(A).id)!.title).toBe("Binary trees");

  // (4)
  const removed = await send(request, owner, "DELETE", LINKS + "?id=" + linkOf(B).id);
  expect(pair(removed)).toEqual([200, { deleted: true }]);
  const rest = await getLinks(request, owner);
  expect(rest.map((l) => l.id)).toEqual([linkOf(A).id]);

  // (5)
  expect(pair(await postLink(request, owner, T.id, "post", "notes-on-caching"))).toEqual([404, { error: "target-not-found" }]);
});

test("E2E-06: a task delete removes only its own links and leaves the notes and posts", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const U = await postTaskIn(request, owner, ids.TODO, "Plan reading");
  const n = await postNote(request, owner, "Binary trees");
  const p = await postPost(request, owner, "notes-on-caching", "Notes on caching");
  expect((await postLink(request, owner, T.id, "note", n)).status).toBe(200);
  expect((await postLink(request, owner, T.id, "post", p)).status).toBe(200);
  expect((await postLink(request, owner, U.id, "note", n)).status).toBe(200);
  const notesBefore = (await send(request, owner, "GET", NOTES_API)).text;
  const postsBefore = (await send(request, owner, "GET", POSTS_API)).text;

  // (1)
  const removed = await send(request, owner, "DELETE", API + "?id=" + T.id);
  expect(removed.status).toBe(200);

  // (2)
  const links = await getLinks(request, owner);
  expect(links).toHaveLength(1);
  expect(links[0]).toMatchObject({ taskId: U.id, kind: "note", targetId: n });
  const stored = listOf("task_links") as Array<{ taskId?: unknown }>;
  expect(stored.filter((l) => l.taskId === T.id)).toHaveLength(0);
  expect(stored.filter((l) => l.taskId === U.id)).toHaveLength(1);

  // (3)
  expect((await send(request, owner, "GET", NOTES_API)).text).toBe(notesBefore);
  expect((await send(request, owner, "GET", POSTS_API)).text).toBe(postsBefore);
});

test("E2E-07: the recurring copy copies the links once, and a plain finish copies nothing", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const DONE = ids.DONE;
  const TODO = ids.TODO;
  dbSetClock("2026-03-10T04:00:00.000Z");
  const W = await postTaskIn(request, owner, TODO, "Write caching summary", { dueDate: "2026-03-10", repeats: "weekly" });
  const X = await postTaskIn(request, owner, TODO, "Plain task");
  const n = await postNote(request, owner, "Binary trees");
  const p = await postPost(request, owner, "notes-on-caching", "Notes on caching");
  const A = linkOf(await postLink(request, owner, W.id, "note", n));
  const B = linkOf(await postLink(request, owner, W.id, "post", p));
  const Z = linkOf(await postLink(request, owner, X.id, "note", n));
  expect((await send(request, owner, "DELETE", POSTS_API + "?id=notes-on-caching")).status).toBe(200);

  // (1)
  const M = await moveTo(request, owner, W.id, DONE);
  expect(M.status).toBe(200);
  const tasks1 = (M.json as { tasks: Task[] }).tasks;
  expect(tasks1).toHaveLength(3);
  const copy = tasks1[tasks1.length - 1];
  expect(copy.title).toBe("Write caching summary");
  expect(copy.columnId).toBe(TODO);
  expect(copy.id).not.toBe(W.id);
  const board1 = await send(request, owner, "GET", API);
  expect(board1.status).toBe(200);
  const links1 = await getLinks(request, owner);
  expect(links1).toHaveLength(5);
  expect(links1.find((l) => l.id === A.id)).toBeDefined();
  expect(links1.find((l) => l.id === B.id)).toBeDefined();
  expect(links1.find((l) => l.id === Z.id)).toBeDefined();
  const copyLinks = linksOfTask(links1, copy.id);
  expect(copyLinks).toHaveLength(2);
  expect(copyLinks[0]).toMatchObject({ kind: "note", targetId: n, title: "Binary trees", available: true });
  expect(copyLinks[1]).toMatchObject({ kind: "post", targetId: "notes-on-caching", title: "Notes on caching", available: false });
  for (const l of copyLinks) {
    expect(l.id).toMatch(UUID);
    expect([A.id, B.id]).not.toContain(l.id);
  }

  // (2)
  const del = await send(request, owner, "DELETE", LINKS + "?id=" + copyLinks[0].id);
  expect(pair(del)).toEqual([200, { deleted: true }]);
  const links2 = await getLinks(request, owner);
  expect(linksOfTask(links2, W.id).map((l) => l.id).sort()).toEqual([A.id, B.id].sort());
  const copy2 = linksOfTask(links2, copy.id);
  expect(copy2).toHaveLength(1);
  expect(copy2[0].kind).toBe("post");

  // (3)
  expect((await moveTo(request, owner, W.id, TODO)).status).toBe(200);
  expect((await moveTo(request, owner, W.id, DONE)).status).toBe(200);
  const board3 = (await send(request, owner, "GET", API)).json as { tasks: Task[] };
  expect(board3.tasks.filter((t) => t.title === "Write caching summary")).toHaveLength(2);
  expect(await getLinks(request, owner)).toHaveLength(4);

  // (4)
  expect((await moveTo(request, owner, X.id, DONE)).status).toBe(200);
  const board4 = (await send(request, owner, "GET", API)).json as { tasks: Task[] };
  expect(board4.tasks).toHaveLength(3);
  const links4 = await getLinks(request, owner);
  expect(links4).toHaveLength(4);
  expect(linksOfTask(links4, X.id).map((l) => l.id)).toEqual([Z.id]);
});
