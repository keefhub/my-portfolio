import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { closeOpenTask } from "./taskModal";
import { toTheme } from "./support/theme";

const MOVED_BOARD_FILES = ["useTaskBoard.ts", "useBoardSprints.ts", "useTaskDetailData.ts", "useBoardFocus.ts", "useLockedAction.ts", "BoardColumn.tsx", "TaskPanel.tsx", "BoardConfirms.tsx", "NameForm.tsx", "boardTypes.ts", "bindNode.ts"].map((f) => "src/app/components/admin/" + f);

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

const PANEL = "/bright-warm-greenhouse/";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function newOwnerContext(
  browser: Browser,
  width: number,
  options: { light?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height: 800 },
    colorScheme: options.light ? "light" : undefined,
  });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  if (options.light) {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      try {
        localStorage.removeItem("theme");
      } catch {
        /* none */
      }
    });
  }
  return { context, page };
}

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Tasks board"]');
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const statusOf = (page: Page, text: string): Locator => screenOf(page).getByText(text, { exact: true });

async function openTasks(page: Page, width: number): Promise<void> {
  await page.goto(PANEL);
  if (width >= 1000) {
    await btn(adminMenu(page), "Tasks").click();
  } else {
    await btn(mainBar(page), "Menu").click();
    await btn(sheetOf(page), "Tasks").click();
  }
  await expect(screenOf(page)).toBeVisible();
}
// Works at 1000 px or wider only; at 375 px use openTasks(page, 375).
async function reopen(page: Page): Promise<void> {
  await page.reload();
  await btn(adminMenu(page), "Tasks").click();
  await expect(screenOf(page)).toBeVisible();
}

const TODO_COLUMN = "To do";
const columnsList = (page: Page): Locator => screenOf(page).getByRole("list", { name: "Columns" });
const itemOf = (page: Page, name: string): Locator =>
  columnsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const tasksIn = (page: Page, column: string): Locator => itemOf(page, column).getByRole("list", { name: `Tasks in ${column}` });
const cardButtons = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("button");
const cardsIn = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("listitem");
const cardOf = (page: Page, column: string, title: string): Locator => cardsIn(page, column).filter({ hasText: title });
const detailsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: "Task details" });
const openCard = async (page: Page, title: string, column: string = TODO_COLUMN): Promise<void> => {
  await closeOpenTask(page);
  await cardButtons(page, column).filter({ hasText: title }).click();
};
const moveGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move task", exact: true });
const columnGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move to column", exact: true });
async function moveVia(page: Page, column: string, title: string, target: string): Promise<void> {
  await openCard(page, title, column);
  await btn(moveGroupOf(page, column), "Move to").click();
  await btn(columnGroupOf(page, column), target).click();
}

const linksOf = (page: Page, column: string): Locator => detailsOf(page, column).getByRole("group", { name: "Links", exact: true });
const linkItems = (page: Page, column: string): Locator => linksOf(page, column).getByRole("list", { name: "Task links", exact: true }).getByRole("listitem");
const pickerOf = (page: Page, column: string): Locator => linksOf(page, column).getByRole("group", { name: "Link picker", exact: true });
const removeConfirmOf = (page: Page, column: string): Locator => linksOf(page, column).getByRole("group", { name: "Confirm remove link", exact: true });
const choiceOf = (picker: Locator, label: string): Locator => picker.getByRole("radio", { name: label, exact: true });
const searchOf = (picker: Locator): Locator => picker.getByRole("textbox", { name: "Search notes and posts", exact: true });
const titleField = (page: Page): Locator => page.getByLabel("Title", { exact: true });
async function addLinkVia(page: Page, column: string, label: string): Promise<void> {
  await btn(linksOf(page, column), "Add link").click();
  await choiceOf(pickerOf(page, column), label).check();
  await btn(pickerOf(page, column), "Save link").click();
}
const radioLabels = (picker: Locator): Promise<string[]> =>
  picker.getByRole("radio").evaluateAll((els) => els.map((el) => (el.closest("label")?.textContent ?? "").trim()));

test("E2E-08: the owner links a task to a note and a post from the panel, and a link opens its original", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  await postNote(request, owner, "Binary trees");
  await postPost(request, owner, "notes-on-caching", "Notes on caching");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Write caching summary");
    await expect(linksOf(page, TODO_COLUMN)).toContainText("No links yet.");
    await btn(linksOf(page, TODO_COLUMN), "Add link").click();
    await expect(choiceOf(pickerOf(page, TODO_COLUMN), "Binary trees (Note)")).toBeVisible();
    await expect(choiceOf(pickerOf(page, TODO_COLUMN), "Notes on caching (Post)")).toBeVisible();
    await btn(pickerOf(page, TODO_COLUMN), "Cancel").click();
    await addLinkVia(page, TODO_COLUMN, "Binary trees (Note)");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(1);
    await addLinkVia(page, TODO_COLUMN, "Notes on caching (Post)");
    const items = linkItems(page, TODO_COLUMN);
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("Note");
    await expect(items.nth(0)).toContainText("Binary trees");
    await expect(items.nth(1)).toContainText("Post");
    await expect(items.nth(1)).toContainText("Notes on caching");
    await expect(linksOf(page, TODO_COLUMN).getByText("No links yet.")).toHaveCount(0);

    await reopen(page);
    await openCard(page, "Write caching summary");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(2);
    await expect(linkItems(page, TODO_COLUMN).nth(0)).toContainText("Binary trees");
    await expect(linkItems(page, TODO_COLUMN).nth(1)).toContainText("Notes on caching");

    await btn(linkItems(page, TODO_COLUMN), "Notes on caching").click();
    await expect(screenOf(page)).toHaveCount(0);
    await expect(titleField(page)).toHaveValue("Notes on caching");
    // The post opens in its window, which covers the menu; close it before going back to Tasks.
    await page.getByRole("dialog", { name: "Edit post" }).getByRole("button", { name: "Close", exact: true }).click();

    await btn(adminMenu(page), "Tasks").click();
    await openCard(page, "Write caching summary");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(2);
    await expect(linkItems(page, TODO_COLUMN).nth(0)).toContainText("Binary trees");
    await expect(linkItems(page, TODO_COLUMN).nth(1)).toContainText("Notes on caching");
    await btn(linksOf(page, TODO_COLUMN), "Add link").click();
    await choiceOf(pickerOf(page, TODO_COLUMN), "Binary trees (Note)").check();
    await btn(detailsOf(page, TODO_COLUMN), "Close").click();
    await openCard(page, "Write caching summary");
    await expect(pickerOf(page, TODO_COLUMN)).toHaveCount(0);
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(2);

    await btn(linkItems(page, TODO_COLUMN), "Binary trees").click();
    await expect(screenOf(page)).toHaveCount(0);
    await expect(titleField(page)).toHaveValue("Binary trees");

    const links = await getLinks(request, owner);
    expect(links.map((l) => [l.kind, l.title])).toEqual([["note", "Binary trees"], ["post", "Notes on caching"]]);
    const notes = await send(request, owner, "GET", NOTES_API);
    const posts = await send(request, owner, "GET", POSTS_API);
    expect(notes.text).toContain("Binary trees");
    expect(posts.text).toContain("Notes on caching");
  } finally {
    await context.close();
  }
});

test("E2E-09: a repeat or a 51st link is refused inside the picker, and same-title choices stay distinct", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const n = await postNote(request, owner, "Binary trees");
  await postNote(request, owner, "Shared title");
  await postPost(request, owner, "shared-title", "Shared title");
  expect((await postLink(request, owner, T.id, "note", n)).status).toBe(200);
  const U = await postTaskIn(request, owner, ids.TODO, "Many links");
  for (let i = 1; i <= 51; i++) {
    const id = await postNote(request, owner, "Note " + String(i).padStart(2, "0"));
    if (i <= 50) expect((await postLink(request, owner, U.id, "note", id)).status).toBe(200);
  }
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Write caching summary");
    await btn(linksOf(page, TODO_COLUMN), "Add link").click();
    const picker = pickerOf(page, TODO_COLUMN);
    await expect(choiceOf(picker, "Shared title (Note)")).toHaveCount(1);
    await expect(choiceOf(picker, "Shared title (Post)")).toHaveCount(1);
    await choiceOf(picker, "Binary trees (Note)").check();
    await btn(picker, "Save link").click();
    await expect(picker.getByRole("alert")).toHaveText("This task is already linked to Binary trees.");
    await expect(choiceOf(picker, "Binary trees (Note)")).toBeChecked();
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(1);

    await choiceOf(picker, "Shared title (Note)").check();
    await btn(picker, "Save link").click();
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(2);
    await addLinkVia(page, TODO_COLUMN, "Shared title (Post)");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(3);
    await expect(linkItems(page, TODO_COLUMN).nth(2)).toContainText("Post");
    await addLinkVia(page, TODO_COLUMN, "Shared title (Post)");
    await expect(pickerOf(page, TODO_COLUMN).getByRole("alert")).toHaveText("This task is already linked to Shared title.");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(3);

    await btn(detailsOf(page, TODO_COLUMN), "Close").click();
    await openCard(page, "Many links");
    await btn(linksOf(page, TODO_COLUMN), "Add link").click();
    const picker2 = pickerOf(page, TODO_COLUMN);
    await searchOf(picker2).fill("Note 51");
    await expect(picker2.getByRole("radio")).toHaveCount(1);
    await expect(choiceOf(picker2, "Note 51 (Note)")).toBeVisible();
    await choiceOf(picker2, "Note 51 (Note)").check();
    await btn(picker2, "Save link").click();
    await expect(picker2.getByRole("alert")).toHaveText("A task can hold at most 50 links.");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(50);
    expect(linksOfTask(await getLinks(request, owner), U.id)).toHaveLength(50);
  } finally {
    await context.close();
  }
});

test("E2E-10: a link to a deleted post stays, reads No longer available, and can be removed", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const p = await postPost(request, owner, "notes-on-caching", "Notes on caching");
  expect((await postLink(request, owner, T.id, "post", p)).status).toBe(200);
  expect((await send(request, owner, "DELETE", POSTS_API + "?id=notes-on-caching")).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Write caching summary");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(1);
    await expect(linkItems(page, TODO_COLUMN).first()).toHaveText(/Notes on caching\s*No longer available/);
    await expect(linkItems(page, TODO_COLUMN).first().getByRole("button", { name: "Notes on caching", exact: true })).toHaveCount(0);

    await btn(linkItems(page, TODO_COLUMN).first(), "Remove link Notes on caching").click();
    await expect(removeConfirmOf(page, TODO_COLUMN)).toBeVisible();
    await btn(removeConfirmOf(page, TODO_COLUMN), "Confirm remove link").click();
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(0);
    await expect(linksOf(page, TODO_COLUMN).getByText("No links yet.")).toBeVisible();
    expect(await getLinks(request, owner)).toEqual([]);
    await reopen(page);
    await openCard(page, "Write caching summary");
    await expect(linksOf(page, TODO_COLUMN).getByText("No links yet.")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-11: a link is removed only after its confirmation, a failure keeps it open, and focus returns", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const n = await postNote(request, owner, "Binary trees");
  expect((await postLink(request, owner, T.id, "note", n)).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Write caching summary");
    await btn(linksOf(page, TODO_COLUMN), "Remove link Binary trees").click();
    await expect(removeConfirmOf(page, TODO_COLUMN).locator("p").first()).toHaveText('Remove the link "Binary trees"? Only the link is removed.');
    await btn(removeConfirmOf(page, TODO_COLUMN), "Cancel").click();
    await expect(removeConfirmOf(page, TODO_COLUMN)).toHaveCount(0);
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(1);

    await btn(linksOf(page, TODO_COLUMN), "Remove link Binary trees").click();
    await page.route(/\/api\/admin\/tasks\/links\/\?id=/, (route) => route.abort());
    await btn(removeConfirmOf(page, TODO_COLUMN), "Confirm remove link").click();
    await expect(removeConfirmOf(page, TODO_COLUMN)).toContainText("The link could not be removed. Try again.");
    await expect(removeConfirmOf(page, TODO_COLUMN)).toBeVisible();
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(1);
    await page.unroute(/\/api\/admin\/tasks\/links\/\?id=/);

    await btn(removeConfirmOf(page, TODO_COLUMN), "Confirm remove link").click();
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(0);
    await expect(linksOf(page, TODO_COLUMN).getByText("No links yet.")).toBeVisible();
    await expect(btn(linksOf(page, TODO_COLUMN), "Add link")).toBeFocused();
    expect(await getLinks(request, owner)).toEqual([]);
    const notes = await send(request, owner, "GET", NOTES_API);
    expect(notes.text).toContain("Binary trees");
  } finally {
    await context.close();
  }
});

test("E2E-12: a failed save keeps the pick and says so, and a double click saves once", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  await postNote(request, owner, "Binary trees");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Write caching summary");
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/admin/tasks/links/")) posts.push(r.url());
    });
    await btn(linksOf(page, TODO_COLUMN), "Add link").click();
    await choiceOf(pickerOf(page, TODO_COLUMN), "Binary trees (Note)").check();
    await page.route(/\/api\/admin\/tasks\/links\/$/, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
    await btn(pickerOf(page, TODO_COLUMN), "Save link").click();
    await expect(pickerOf(page, TODO_COLUMN)).toContainText("The link could not be saved. Try again.");
    await expect(choiceOf(pickerOf(page, TODO_COLUMN), "Binary trees (Note)")).toBeChecked();
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(0);
    await expect(linksOf(page, TODO_COLUMN).getByText("No links yet.")).toBeVisible();

    await page.unroute(/\/api\/admin\/tasks\/links\/$/);
    await page.route(/\/api\/admin\/tasks\/links\/$/, async (route) => {
      if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 700));
      await route.continue();
    });
    posts.length = 0;
    await btn(pickerOf(page, TODO_COLUMN), "Save link").dblclick();
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(1);
    expect(posts).toHaveLength(1);
    await expect(pickerOf(page, TODO_COLUMN)).toHaveCount(0);
    expect(linksOfTask(await getLinks(request, owner), T.id)).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test("E2E-13: the picker says when there is nothing to link, lists by title and filters by search", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  {
    const { context, page } = await newOwnerContext(browser, 1280, { light: true });
    try {
      await openTasks(page, 1280);
      await openCard(page, "Write caching summary");
      await btn(linksOf(page, TODO_COLUMN), "Add link").click();
      await expect(pickerOf(page, TODO_COLUMN)).toContainText("You have no notes or posts to link yet.");
      await expect(btn(pickerOf(page, TODO_COLUMN), "Save link")).toHaveCount(0);
      await expect(pickerOf(page, TODO_COLUMN).getByRole("radio")).toHaveCount(0);
      await expect(linkItems(page, TODO_COLUMN)).toHaveCount(0);
      expect(await getLinks(request, owner)).toEqual([]);
    } finally {
      await context.close();
    }
  }
  dbReset();
  const owner2 = await ownerCookie();
  const ids2 = await columnIds(request, owner2);
  await postTaskIn(request, owner2, ids2.TODO, "Write caching summary");
  await postNote(request, owner2, "Binary trees");
  await postNote(request, owner2, "Graph search");
  await postPost(request, owner2, "notes-on-caching", "Notes on caching");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Write caching summary");
    await btn(linksOf(page, TODO_COLUMN), "Add link").click();
    const picker = pickerOf(page, TODO_COLUMN);
    await expect(picker.getByRole("radio")).toHaveCount(3);
    expect(await radioLabels(picker)).toEqual(["Binary trees (Note)", "Graph search (Note)", "Notes on caching (Post)"]);
    await searchOf(picker).fill("TREES");
    await expect(picker.getByRole("radio")).toHaveCount(1);
    expect(await radioLabels(picker)).toEqual(["Binary trees (Note)"]);
    await searchOf(picker).fill("zzz");
    await expect(picker.getByRole("radio")).toHaveCount(0);
    await expect(picker.getByText("No notes or posts match.")).toBeVisible();
    await searchOf(picker).fill("");
    await expect(picker.getByRole("radio")).toHaveCount(3);
  } finally {
    await context.close();
  }
});

test("E2E-14: a failed links read still opens the board, and a failed choices read says so", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const n = await postNote(request, owner, "Binary trees");
  expect((await postLink(request, owner, T.id, "note", n)).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await page.route(/\/api\/admin\/tasks\/links\/$/, (route) => route.abort());
    await openTasks(page, 1280);
    await expect(cardButtons(page, TODO_COLUMN)).toHaveText(/Write caching summary/);
    await openCard(page, "Write caching summary");
    await expect(linksOf(page, TODO_COLUMN)).toContainText("Links could not be loaded.");
    await expect(btn(linksOf(page, TODO_COLUMN), "Add link")).toHaveCount(0);
    await expect(cardOf(page, TODO_COLUMN, "Write caching summary")).not.toContainText(/^\d+ links?$/m);
    expect(await getLinks(request, owner)).toHaveLength(1);

    await page.unroute(/\/api\/admin\/tasks\/links\/$/);
    await reopen(page);
    await openCard(page, "Write caching summary");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(1);
    await expect(linkItems(page, TODO_COLUMN).first()).toContainText("Binary trees");
    await page.route(/\/api\/admin\/tasks\/links\/\?choices=1/, (route) => route.abort());
    await btn(linksOf(page, TODO_COLUMN), "Add link").click();
    await expect(pickerOf(page, TODO_COLUMN)).toContainText("The notes and posts could not be loaded.");
    await expect(pickerOf(page, TODO_COLUMN).getByRole("radio")).toHaveCount(0);
    await btn(pickerOf(page, TODO_COLUMN), "Cancel").click();
    await expect(pickerOf(page, TODO_COLUMN)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-15: a recurring copy shows its copied links on the board, and a task delete drops only its own", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const W = await postTaskIn(request, owner, ids.TODO, "Write caching summary", { dueDate: "2026-03-10", repeats: "weekly" });
  const U = await postTaskIn(request, owner, ids.TODO, "Plan reading");
  const n = await postNote(request, owner, "Binary trees");
  const p = await postPost(request, owner, "notes-on-caching", "Notes on caching");
  expect((await postLink(request, owner, W.id, "note", n)).status).toBe(200);
  expect((await postLink(request, owner, W.id, "post", p)).status).toBe(200);
  expect((await postLink(request, owner, U.id, "note", n)).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await moveVia(page, TODO_COLUMN, "Write caching summary", "Done");
    await expect(statusOf(page, "Task moved")).toBeVisible();

    await openCard(page, "Write caching summary");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(2);
    await expect(linkItems(page, TODO_COLUMN).nth(0)).toContainText("Note");
    await expect(linkItems(page, TODO_COLUMN).nth(0)).toContainText("Binary trees");
    await expect(linkItems(page, TODO_COLUMN).nth(1)).toContainText("Post");
    await expect(linkItems(page, TODO_COLUMN).nth(1)).toContainText("Notes on caching");
    await btn(detailsOf(page, TODO_COLUMN), "Close").click();
    await openCard(page, "Write caching summary", "Done");
    await expect(linkItems(page, "Done")).toHaveCount(2);
    await expect(linkItems(page, "Done").nth(0)).toContainText("Binary trees");
    await expect(linkItems(page, "Done").nth(1)).toContainText("Notes on caching");

    await reopen(page);
    await openCard(page, "Plan reading");
    await btn(detailsOf(page, TODO_COLUMN), "Delete").click();
    await btn(itemOf(page, TODO_COLUMN).getByRole("group", { name: "Confirm delete", exact: true }), "Confirm delete").click();
    await expect(statusOf(page, "Task deleted")).toBeVisible();

    await reopen(page);
    await expect(cardButtons(page, TODO_COLUMN).filter({ hasText: "Plan reading" })).toHaveCount(0);
    const links = await getLinks(request, owner);
    expect(links).toHaveLength(4);
    expect(linksOfTask(links, U.id)).toHaveLength(0);
    expect(linksOfTask(links, W.id)).toHaveLength(2);
    expect((await send(request, owner, "GET", NOTES_API)).text).toContain("Binary trees");
    expect((await send(request, owner, "GET", POSTS_API)).text).toContain("Notes on caching");
  } finally {
    await context.close();
  }
});

const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);
const rightEdge = (locator: Locator): Promise<number> => locator.first().evaluate((el) => el.getBoundingClientRect().right);

async function contrastOf(locator: Locator): Promise<number> {
  return await locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): [number, number, number, number] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [
        number,
        number,
        number,
        number,
      ];
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg: [number, number, number, number] = [255, 255, 255, 1];
    for (const node of chain.reverse()) bg = over(rgba(getComputedStyle(node).backgroundColor), bg);
    const fg = over(rgba(getComputedStyle(el).color), bg);
    const lum = (c: number[]): number => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

test("E2E-16: a card shows its link count, and a recurring copy shows the same count", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
  const U = await postTaskIn(request, owner, ids.TODO, "Plan reading");
  const V = await postTaskIn(request, owner, ids.TODO, "Revise graphs", { dueDate: "2026-03-10", repeats: "weekly" });
  const n = await postNote(request, owner, "Binary trees");
  const n2 = await postNote(request, owner, "Graph search");
  expect((await postLink(request, owner, U.id, "note", n)).status).toBe(200);
  expect((await postLink(request, owner, V.id, "note", n)).status).toBe(200);
  expect((await postLink(request, owner, V.id, "note", n2)).status).toBe(200);
  const countLine = (page: Page, column: string, title: string): Locator => cardOf(page, column, title).getByText(/^\d+ links?$/);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);

    // (1)
    await expect(countLine(page, TODO_COLUMN, "Plan reading")).toHaveText("1 link");
    await expect(countLine(page, TODO_COLUMN, "Revise graphs")).toHaveText("2 links");
    // the links are in; only now is an absent count line a real absence, not a board that has not rendered yet
    await expect(countLine(page, TODO_COLUMN, "Write caching summary")).toHaveCount(0);

    // (2)
    await openCard(page, "Write caching summary");
    await addLinkVia(page, TODO_COLUMN, "Binary trees (Note)");
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(1);
    await expect(countLine(page, TODO_COLUMN, "Write caching summary")).toHaveText("1 link");

    // (3)
    await reopen(page);
    await expect(countLine(page, TODO_COLUMN, "Write caching summary")).toHaveText("1 link");

    // (4)
    await openCard(page, "Write caching summary");
    await btn(linksOf(page, TODO_COLUMN), "Remove link Binary trees").click();
    await btn(removeConfirmOf(page, TODO_COLUMN), "Confirm remove link").click();
    await expect(linkItems(page, TODO_COLUMN)).toHaveCount(0);
    await expect(countLine(page, TODO_COLUMN, "Write caching summary")).toHaveCount(0);

    // (5)
    await moveVia(page, TODO_COLUMN, "Revise graphs", "Done");
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await expect(countLine(page, TODO_COLUMN, "Revise graphs")).toHaveText("2 links");
    await expect(countLine(page, "Done", "Revise graphs")).toHaveText("2 links");
    void T;
  } finally {
    await context.close();
  }
});

test("E2E-17: links fit at 375 px with readable text in both themes", async ({ browser, request }) => {
  for (const theme of ["light", "dark"] as const) {
    dbReset();
    const owner = await ownerCookie();
    const ids = await columnIds(request, owner);
    const T = await postTaskIn(request, owner, ids.TODO, "Write caching summary");
    const long = "W".repeat(100);
    const ln = await postNote(request, owner, long);
    expect((await postLink(request, owner, T.id, "note", ln)).status).toBe(200);
    const p = await postPost(request, owner, "notes-on-caching", "Notes on caching");
    expect((await postLink(request, owner, T.id, "post", p)).status).toBe(200);
    expect((await send(request, owner, "DELETE", POSTS_API + "?id=notes-on-caching")).status).toBe(200);
    const { context, page } = await newOwnerContext(browser, 375, { light: true });
    try {
      await openTasks(page, 375);
      await toTheme(page, theme);

      // (0)
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      const line = cardOf(page, TODO_COLUMN, "Write caching summary").getByText("2 links", { exact: true });
      await expect(line).toHaveText("2 links");
      expect(await contrastOf(line), theme).toBeGreaterThanOrEqual(4.5);

      // (1)
      await openCard(page, "Write caching summary");
      await expect(linkItems(page, TODO_COLUMN)).toHaveCount(2);
      const first = linkItems(page, TODO_COLUMN).nth(0);
      const second = linkItems(page, TODO_COLUMN).nth(1);
      expect(await rightEdge(linksOf(page, TODO_COLUMN)), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(first), theme).toBeLessThanOrEqual(375);
      expect(await contrastOf(first.getByText("Note", { exact: true })), theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOf(btn(first, long)), theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOf(second.getByText("No longer available", { exact: true })), theme).toBeGreaterThanOrEqual(4.5);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);

      // (2)
      await btn(linksOf(page, TODO_COLUMN), "Add link").click();
      const label = choiceOf(pickerOf(page, TODO_COLUMN), `${long} (Note)`);
      await expect(label).toBeVisible();
      const labelText = pickerOf(page, TODO_COLUMN).locator("label").filter({ has: page.getByRole("radio", { name: `${long} (Note)`, exact: true }) });
      expect(await rightEdge(pickerOf(page, TODO_COLUMN)), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(labelText), theme).toBeLessThanOrEqual(375);
      expect(await contrastOf(labelText), theme).toBeGreaterThanOrEqual(4.5);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      await btn(pickerOf(page, TODO_COLUMN), "Cancel").click();

      // (3)
      await btn(linksOf(page, TODO_COLUMN), `Remove link ${long}`).click();
      const confirm = removeConfirmOf(page, TODO_COLUMN);
      await expect(confirm).toBeVisible();
      expect(await rightEdge(confirm), theme).toBeLessThanOrEqual(375);
      expect(await contrastOf(confirm.getByText(`Remove the link "${long}"? Only the link is removed.`, { exact: true })), theme).toBeGreaterThanOrEqual(4.5);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
    } finally {
      await context.close();
    }
}
});

// ---- Step 6: migration, isolation proofs and docs ----

function gitFiles(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "--untracked", "-lF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
}
function gitLines(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "--untracked", "-nF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "");
}
const collapse = (text: string): string => text.replace(/\s+/g, " ").toLowerCase();

test("E2E-18: the migration holds exactly the two statements of the first-use list, after the sprints migration", async () => {
  const dir = path.join(REPO, "supabase/migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_links\.sql$/.test(name));
  expect(files.length, "exactly one task_links migration").toBe(1);
  expect(files[0] > "20261208100000_task_sprints.sql", "sorts after the sprints migration").toBe(true);
  expect(files[0]).toBe("20261208110000_task_links.sql");

  const raw = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const statements = collapse(
    raw
      .split("\n")
      .filter((line) => !line.startsWith("--"))
      .join("\n"),
  )
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const create =
    "create table if not exists task_links (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, kind text not null check (kind in ('note','post')), target_id text not null, title text not null, created_at timestamptz not null default now(), unique (task_id, kind, target_id))";
  const rls = "alter table task_links enable row level security";
  expect(statements).toEqual([create, rls]);

  const sql = collapse(readSource("src/lib/server/taskSql.ts")).replace(/\\"/g, '"');
  const sprintsRls = sql.indexOf("alter table task_sprint_links enable row level security");
  expect(sprintsRls, "the sprints statements are in the first-use list").toBeGreaterThanOrEqual(0);
  const createAt = sql.indexOf(create);
  expect(createAt, "the create statement is in taskSql.ts").toBeGreaterThan(sprintsRls);
  const rlsAt = sql.indexOf(rls);
  expect(rlsAt, "the row level security statement follows it").toBeGreaterThan(createAt);

  const body = statements.join(";");
  for (const banned of ["drop ", "truncate", "insert ", "update ", "delete from", "time zone"]) {
    expect(body.includes(banned), banned).toBe(false);
  }
});

test("E2E-19: no link data reaches a public page, a feed, Publish or an outside service, and the importers are fenced", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const n = await postNote(request, owner, "Secret Note Omega");
  const p = await postPost(request, owner, "secret-post-sigma", "Secret Post Sigma");
  const task = await postTaskIn(request, owner, ids.TODO, "Secret Task Tau");
  // Taken after the post exists (a saved post is itself a not-live change); only the links must add nothing.
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(statusA.status).toBe(200);
  expect((await postLink(request, owner, task.id, "note", n)).status).toBe(200);
  expect((await postLink(request, owner, task.id, "post", p)).status).toBe(200);
  expect((await getLinks(request, owner)).length, "the links exist, so the scans below can fail").toBe(2);
  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(statusB.status).toBe(200);
  expect(JSON.stringify(statusB.json)).toBe(JSON.stringify(statusA.json));

  const forbidden = ["Secret Note Omega", "Secret Post Sigma", "Secret Task Tau", "Task links", "Add link"];
  const bodies: Record<string, string> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const reply = await send(request, null, "GET", url);
    expect(reply.status, url).toBe(200);
    const text = reply.text;
    expect(text.length, url + " has a body").toBeGreaterThan(0);
    bodies[url] = text;
  }
  const scripts = new Set<string>();
  for (const url of ["/", "/blog/"]) {
    for (const m of bodies[url].matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) scripts.add(m[1]);
  }
  expect(scripts.size, "the public pages load scripts").toBeGreaterThan(0);
  for (const src of scripts) {
    const reply = await send(request, null, "GET", src);
    expect(reply.status, src).toBe(200);
    const text = reply.text;
    expect(text.length, src).toBeGreaterThan(0);
    bodies[src] = text;
  }
  for (const [url, text] of Object.entries(bodies)) {
    for (const word of forbidden) expect(text.includes(word), `${url} holds ${word}`).toBe(false);
  }

  const importers = (pattern: string): string[] => gitFiles([pattern, "--", "src"]);
  expect(importers('@/lib/server/taskLinkStore"')).toEqual(["src/app/api/admin/tasks/links/route.ts", "src/lib/server/assistantBoard.ts"]);
  expect(importers('@/lib/admin/taskLinksClient"')).toEqual(["src/app/components/admin/useTaskDetailData.ts", "src/lib/admin/taskStores.ts"]);
  expect(importers('./TaskLinks"')).toEqual(["src/app/components/admin/TaskDetails.tsx"]);
  const rulesImporters = importers('@/lib/admin/taskLinks"');
  expect(rulesImporters.length).toBeGreaterThan(0);
  for (const file of rulesImporters) {
    expect(/^src\/(lib\/admin|lib\/server|app\/components\/admin)\//.test(file), file).toBe(true);
  }
  expect(importers('@/lib/server/noteStore"')).toEqual(["src/app/api/admin/study-notes/route.ts", "src/lib/server/taskLinkStore.ts"]);
  expect(importers('@/lib/server/postStore"')).toEqual([
    "src/app/api/admin/blog-posts/published/route.ts",
    "src/app/api/admin/blog-posts/route.ts",
    "src/lib/server/taskLinkStore.ts",
  ]);
  expect(importers('@/lib/server/taskStore"')).toEqual(["src/app/api/admin/tasks/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/assistantTaskSummary.ts", "src/lib/server/dailyReminderStore.ts"]);
  expect(importers('@/lib/server/taskRepeatStore"')).toEqual([
    "src/app/api/admin/tasks/repeats/route.ts",
    "src/lib/server/assistantBoard.ts",
    "src/lib/server/taskMoveStore.ts",
    "src/lib/server/taskStore.ts",
  ]);

  // Control: the scan does see the link code, so an empty public result is not a blind scan.
  expect(gitFiles(["task_links", "--", "src/lib/server/taskSql.ts"])).toEqual(["src/lib/server/taskSql.ts"]);
  const publicPaths = [
    "src/app/page.tsx",
    "src/app/blog",
    "src/app/rss.xml",
    "src/app/sitemap.ts",
    "src/app/robots.ts",
    "src/lib/server/keptRead.ts",
    "src/app/api/admin/publish",
    "src/lib/server/embedding.ts",
    "src/lib/server/answer.ts",
    "src/lib/server/noteDatabase.ts",
    "src/lib/server/noteParts.ts",
  ];
  for (const needle of ["task_links", "taskLink", "TaskLink", "tasks/links", "TASKS_LINK_", "TASKS_COPY_LINKS_SQL", "TaskLinks"]) {
    expect(gitFiles([needle, "--", ...publicPaths]), needle).toEqual([]);
  }

  const read = (file: string): string => readSource(file);
  const admin = (name: string): string => "src/app/components/admin/" + name;
  const files = [
    "src/lib/admin/taskLinks.ts",
    "src/lib/admin/taskLinksClient.ts",
    "src/lib/server/taskLinkStore.ts",
    "src/app/api/admin/tasks/links/route.ts",
    "src/lib/server/taskSql.ts",
    "src/lib/server/taskStore.ts",
    "src/lib/server/taskRepeatStore.ts",
    admin("TaskLinks.tsx"),
    admin("TaskDetails.tsx"),
    admin("TaskBoard.tsx"),
    ...MOVED_BOARD_FILES.map((f) => f.slice("src/app/components/admin/".length)).map(admin),
    admin("BoardDnd.tsx"),
    admin("AdminPanel.tsx"),
    admin("KnowledgeBase.tsx"),
  ];
  const texts: Record<string, string> = {};
  for (const file of files) {
    texts[file] = read(file);
    expect(texts[file].length, file).toBeGreaterThan(0);
    for (const bad of ["console.", "process.env", "dark:", "rgb(", "hsl(", "oklch(", "lab(", "lch(", "Asia/Singapore", "at time zone", "toLocaleDateString", "Intl.DateTimeFormat"]) {
      expect(texts[file].includes(bad), `${file} holds ${bad}`).toBe(false);
    }
    expect(/#[0-9a-fA-F]{3,8}\b/.test(texts[file]), `${file} holds a hex colour`).toBe(false);
  }
  for (const file of ["src/lib/admin/taskLinks.ts", "src/lib/admin/taskLinksClient.ts"]) {
    for (const bad of ["new Date(", "Date.UTC", "Date.now"]) expect(texts[file].includes(bad), `${file} holds ${bad}`).toBe(false);
  }
  const store = texts["src/lib/server/taskLinkStore.ts"];
  expect(store.includes("singaporeDay")).toBe(false);
  expect(store.includes("taskFinish")).toBe(false);
  expect(store.includes('from "postgres"')).toBe(false);
  expect(store.includes("createNoteService")).toBe(true);
  expect(store.includes("createPostService")).toBe(true);
  for (const bad of ["noteService.add", "noteService.update", "noteService.remove", "postService.add", "postService.update", "postService.remove"]) {
    expect(store.includes(bad), bad).toBe(false);
  }
  const repeat = texts["src/lib/server/taskRepeatStore.ts"];
  expect(repeat.includes("taskFinish")).toBe(false);
  expect(repeat.includes("singaporeDay")).toBe(false);

  const eight = gitLines(["8 * 3600", "--", "src"]);
  expect(eight.length, eight.join("\n")).toBe(1);
  expect(eight[0].startsWith("src/lib/admin/singaporeDay.ts:")).toBe(true);
  expect(gitFiles(['from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);

  const database = read("src/lib/server/taskRunners.ts");
  const start = database.indexOf("export const runTasks");
  expect(start).toBeGreaterThanOrEqual(0);
  const next = database.indexOf("\nexport ", start + 1);
  const runTasks = next === -1 ? database.slice(start) : database.slice(start, next);
  expect(runTasks.length).toBeGreaterThan(0);
  expect(runTasks.includes("task_links")).toBe(false);
  expect(runTasks.includes("link")).toBe(false);

  const route = texts["src/app/api/admin/tasks/links/route.ts"];
  const refusalAt = route.indexOf("refusal(");
  const serviceAt = route.indexOf("service.");
  expect(refusalAt, "the route checks the owner").toBeGreaterThanOrEqual(0);
  expect(serviceAt, "the route calls the service").toBeGreaterThanOrEqual(0);
  expect(refusalAt).toBeLessThan(serviceAt);
  const exported = [...route.matchAll(/export\s+(?:async\s+)?(?:const|function|let|var)\s+(\w+)/g)].map((m) => m[1]).sort();
  expect(exported).toEqual(["DELETE", "GET", "POST", "dynamic"]);
});

test("E2E-20: CLAUDE.md and Reference.md name the links route, table and component", async () => {
  const claude = readSource("CLAUDE.md");
  const reference = readSource("Reference.md");
  const claudeLines = claude.split("\n");
  const holding = (lines: string[], a: string, b: string): string[] => lines.filter((line) => line.includes(a) && line.includes(b));

  const links = holding(claudeLines, "`/api/admin/tasks/links/`", "src/app/api/admin/tasks/links/route.ts");
  expect(links.length, "one links row").toBe(1);
  for (const word of ["GET", "POST", "DELETE?id="]) expect(links[0].includes(word), word).toBe(true);
  expect(holding(claudeLines, "`/api/admin/tasks/`", "src/app/api/admin/tasks/route.ts").length).toBe(1);
  expect(holding(claudeLines, "`/api/admin/tasks/done-column/`", "src/app/api/admin/tasks/done-column/route.ts").length).toBe(1);
  expect(holding(claudeLines, "`/api/admin/tasks/repeats/`", "src/app/api/admin/tasks/repeats/route.ts").length).toBe(1);
  expect(holding(claudeLines, "`/api/admin/tasks/sprints/`", "src/app/api/admin/tasks/sprints/route.ts").length).toBe(1);

  expect(claude.includes("the `task_links` table")).toBe(true);
  const storage = claudeLines.filter((line) => line.includes("the `task_links` table"));
  expect(storage.length).toBe(1);
  const sprintsSentence = storage[0].indexOf("`task_sprints` and `task_sprint_links`");
  expect(sprintsSentence, "the new sentence sits in the paragraph that holds the sprints sentence").toBeGreaterThanOrEqual(0);
  expect(storage[0].indexOf("the `task_links` table")).toBeGreaterThan(sprintsSentence);

  const refLines = reference.split("\n");
  const taskLinks = refLines.filter((line) => line.startsWith("Task links: "));
  expect(taskLinks.length, "one Task links line").toBe(1);
  for (const word of ["TaskLinks", "taskLinkStore", "taskLinksClient", "`taskLinks`", "task_links", "onOpenNote", "createNoteService"]) {
    expect(taskLinks[0].includes(word), word).toBe(true);
  }
  const treeAt = refLines.findIndex((line) => line.includes("TaskLinks (src/app/components/admin/TaskLinks.tsx): "));
  const burndownAt = refLines.findIndex((line) => line.includes("BurndownChart (src/app/components/admin/BurndownChart.tsx)"));
  expect(burndownAt).toBeGreaterThanOrEqual(0);
  expect(treeAt, "the component tree names TaskLinks").toBeGreaterThan(burndownAt);
  for (const word of ["Task sprints: ", "Sprint burndown: ", "Task repeats: ", "TaskDetails", "TaskBoard", "BoardDnd"]) {
    expect(reference.includes(word), word).toBe(true);
  }
});
