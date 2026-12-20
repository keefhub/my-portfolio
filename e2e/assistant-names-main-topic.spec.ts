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

type Reply = { status: number; text: string; json: unknown };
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
  return { status: res.status(), text, json };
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

type Note = { title: string; course: string; text: string };
const note = (title: string, course: string, text?: string): Note => ({ title, course, text: text ?? title + " text" });
async function seed(request: APIRequestContext, n: Note, parentId?: string): Promise<string> {
  const r = await ownerSend(request, "POST", NOTES, parentId === undefined ? { note: n } : { note: n, parentId });
  expect(r.status, "seed " + n.title).toBe(200);
  return (r.json as { id: string }).id;
}
async function listNotes(request: APIRequestContext): Promise<{ id: string; title: string; parentId: string | null }[]> {
  const r = await ownerSend(request, "GET", NOTES);
  return (r.json as { notes: { id: string; title: string; parentId: string | null }[] }).notes;
}
async function getNote(request: APIRequestContext, id: string): Promise<{ parentId: string | null }> {
  const r = await ownerSend(request, "GET", NOTES + "?id=" + id);
  return (r.json as { note: { parentId: string | null } }).note;
}
async function seedA(request: APIRequestContext): Promise<{ net: string; db: string }> {
  const net = await seed(request, note("Networking", "CCNA"));
  const db = await seed(request, note("Databases", "DB101"));
  return { net, db };
}
const addReply = (o: Record<string, unknown>) => ({
  kind: "note-add",
  title: "Subnet masks",
  course: null,
  text: "Subnet masks",
  mainTopic: "Networking",
  leftOut: [],
  ...o,
});
const editReply = (target: string, set: Record<string, unknown>) => ({ kind: "note-edit", target, targetCourse: null, set, append: null, leftOut: [] });
const POST1 = "Add a note on subnet masks under the Networking main topic";
const UNCLEAR = "The assistant could not prepare a note change from that. Nothing was changed. Try rewording it.";
type J = { [k: string]: J };

test.beforeEach(() => reset());

test("E2E-01: a new note under a named main topic", async ({ request }) => {
  const { net } = await seedA(request);
  setReply(addReply({}));
  const r = await ownerPost(request, POST1);
  expect(r.status).toBe(200);
  const j = r.json as J;
  expect(j.kind).toBe("note-add");
  expect(j.proposal.content).toEqual({ title: "Subnet masks", course: "CCNA", text: "Subnet masks" });
  expect(j.proposal.mainTopic).toEqual({ id: net, title: "Networking", course: "CCNA" });
  expect("placement" in j.proposal).toBe(false);
  expect(await listNotes(request)).toHaveLength(2);
});

test("E2E-02: the main topic's course wins over a typed course", async ({ request }) => {
  const { net } = await seedA(request);
  setReply(addReply({ course: "Security" }));
  const r = await ownerPost(request, POST1 + " in course Security");
  const j = r.json as J;
  expect(j.kind).toBe("note-add");
  expect(j.proposal.content.course).toBe("CCNA");
  expect(j.proposal.mainTopic).toEqual({ id: net, title: "Networking", course: "CCNA" });
});

const ASK2 = 'Which main topic do you mean: "Databases" (DB101) or "Networking" (CCNA)? Nothing was changed.';
test("E2E-03: a main topic that matches none is one question", async ({ request }) => {
  await seedA(request);
  setReply(addReply({ title: "Routing", text: "Routing", mainTopic: "Netwerking" }));
  const r = await ownerPost(request, "Add a note on routing under the Netwerking main topic");
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "ask", text: ASK2 });
  expect(await listNotes(request)).toHaveLength(2);
});

test("E2E-04: a sub topic is not offered as a main topic", async ({ request }) => {
  const { net } = await seedA(request);
  await seed(request, note("Routing", "CCNA"), net);
  setReply(addReply({ title: "Ports", text: "Ports", mainTopic: "Routing" }));
  const r = await ownerPost(request, "Add a note on ports under Routing");
  expect(r.json).toEqual({ kind: "message", reason: "ask", text: ASK2 });
});

test("E2E-05: no main topic exists", async ({ request }) => {
  setReply(addReply({ title: "Ports", text: "Ports" }));
  const r = await ownerPost(request, "Add a note on ports under Networking");
  expect(r.json).toEqual({
    kind: "message",
    reason: "ask",
    text: "You have no main topic yet, so a note cannot be placed under one. Nothing was changed.",
  });
});

async function seedTwoNetworking(request: APIRequestContext): Promise<void> {
  await seed(request, note("Networking basics", "Security"));
  await seed(request, note("Networking basics", "CCNA"));
}
const PORTS = "Add a note on ports under Networking basics";
const AMBIG = 'Which main topic do you mean: "Networking basics" (CCNA) or "Networking basics" (Security)? Nothing was changed.';
test("E2E-06: a main topic that fits two is the which-one question", async ({ request }) => {
  await seedTwoNetworking(request);
  setReply(addReply({ title: "Ports", text: "Ports", mainTopic: "Networking basics" }));
  const r = await ownerPost(request, PORTS);
  expect(r.json).toEqual({ kind: "message", reason: "ambiguous", text: AMBIG });
});

test("E2E-07: the owner's pick resolves the question without a model request", async ({ request }) => {
  await seedTwoNetworking(request);
  setReply(addReply({ title: "Ports", text: "Ports", mainTopic: "Networking basics" }));
  const first = await ownerPost(request, PORTS);
  expect((first.json as J).reason).toBe("ambiguous");
  const count = received().length;
  const r = await send(request, await cookieOf(OWNER), "POST", ROUTE, {
    instruction: "the Security one",
    turns: [{ instruction: PORTS, reply: JSON.stringify(addReply({ title: "Ports", text: "Ports", mainTopic: "Networking basics" })) }],
  });
  expect(r.status).toBe(200);
  const j = r.json as J;
  expect(j.kind).toBe("note-add");
  expect(j.proposal.mainTopic.course).toBe("Security");
  expect(j.proposal.content.course).toBe("Security");
  expect(received()).toHaveLength(count);
});

test("E2E-08: an existing note moved under a main topic", async ({ request }) => {
  const db = await seed(request, note("Databases", "DB101"));
  const net = await seed(request, note("Networking", "CCNA"));
  const idx = await seed(request, note("Indexes", "DB101", "Keys and pages"), db);
  setReply(editReply("Indexes", { mainTopic: "Networking" }));
  const r = await ownerPost(request, "Move the Indexes note under Networking");
  const j = r.json as J;
  expect(j.kind).toBe("note-edit");
  expect(j.edit.before).toMatchObject({ title: "Indexes", course: "DB101", text: "Keys and pages" });
  expect(j.edit.after).toMatchObject({ title: "Indexes", course: "CCNA", text: "Keys and pages" });
  expect(j.edit.move).toEqual({ before: { id: db, title: "Databases" }, after: { id: net, title: "Networking" } });
  expect("placement" in j.edit).toBe(false);
  expect((await getNote(request, idx)).parentId).toBe(db);
});

test("E2E-09: a main topic that holds sub topics cannot be moved under another", async ({ request }) => {
  const net = await seed(request, note("Networking", "CCNA"));
  const db = await seed(request, note("Databases", "DB101"));
  for (const t of ["Routing", "Switching", "Ports"]) await seed(request, note(t, "CCNA"), net);
  setReply(editReply("Networking", { mainTopic: "Databases" }));
  const r = await ownerPost(request, "Put the Networking note under Databases");
  const j = r.json as J;
  expect(j.kind).toBe("note-edit");
  expect(j.edit.placement).toBe("has-sub-topics");
  expect(j.edit.move.after).toEqual({ id: db, title: "Databases" });
  expect((await getNote(request, net)).parentId).toBeNull();
  expect((await listNotes(request)).filter((n) => n.parentId === net)).toHaveLength(3);
});

test("E2E-10: a main topic at the sub topic limit", async ({ request }) => {
  const { db } = await seedA(request);
  const subs: string[] = [];
  for (let i = 0; i < 50; i++) subs.push(await seed(request, note("Sub " + i, "DB101"), db));
  setReply(addReply({ title: "Views", text: "Views", mainTopic: "Databases" }));
  const r = await ownerPost(request, "Add a note on views under Databases");
  const j = r.json as J;
  expect(j.kind).toBe("note-add");
  expect(j.proposal.placement).toBe("sub-topic-limit");
  expect(j.proposal.mainTopic.title).toBe("Databases");
  const del = await ownerSend(request, "DELETE", NOTES + "?id=" + subs[0]);
  expect(del.status).toBe(200);
  const r2 = await ownerPost(request, "Add a note on views under Databases");
  const j2 = r2.json as J;
  expect(j2.kind).toBe("note-add");
  expect(j2.proposal.mainTopic.title).toBe("Databases");
  expect("placement" in j2.proposal).toBe(false);
});

test("E2E-11: a delete proposal carries the sub topic count", async ({ request }) => {
  const net = await seed(request, note("Networking", "CCNA"));
  await seed(request, note("Databases", "DB101"));
  for (const t of ["Routing", "Switching", "Ports"]) await seed(request, note(t, "CCNA"), net);
  setReply({ kind: "note-delete", target: "Networking", targetCourse: null });
  const a = (await ownerPost(request, "Delete the Networking note")).json as J;
  expect(a.kind).toBe("note-delete");
  expect(a.deletion.subTopics).toBe(3);
  expect(a.deletion.entryId).toBe(net);
  setReply({ kind: "note-delete", target: "Databases", targetCourse: null });
  const b = (await ownerPost(request, "Delete the Databases note")).json as J;
  expect(b.kind).toBe("note-delete");
  expect("subTopics" in b.deletion).toBe(false);
});

test("E2E-12: a main topic the owner did not write is unclear", async ({ request }) => {
  await seedA(request);
  setReply(addReply({ title: "Ports", text: "Ports", mainTopic: "Quantum" }));
  const r = await ownerPost(request, "Add a note on ports under Networking");
  expect(r.json).toEqual({ kind: "message", reason: "unclear", text: UNCLEAR });
});

test("E2E-13: stored titles never reach the model", async ({ request }) => {
  const { db } = await seedA(request);
  await seed(request, note("Zebra cache", "DB101"), db);
  fs.rmSync(RECEIVED(), { force: true });
  const i1 = "Add a note on routing under Networking";
  const i2 = "Add a note on routing under the Netwerking main topic";
  setReply(addReply({ title: "Routing", text: "Routing" }));
  const r1 = (await ownerPost(request, i1)).json as J;
  expect(r1.kind).toBe("note-add");
  expect(r1.proposal.mainTopic.title).toBe("Networking");
  setReply(addReply({ title: "Routing", text: "Routing", mainTopic: "Netwerking" }));
  const r2 = (await ownerPost(request, i2)).json as J;
  expect(r2.reason).toBe("ask");
  const got = received();
  expect(got).toHaveLength(2);
  for (const [k, entry] of got.entries()) {
    let sent = JSON.stringify(entry.body);
    expect(sent, "the instruction names the mainTopic key").toContain("mainTopic");
    for (const bad of ["Databases", "Zebra", "CCNA", "DB101", "parentId", "parent_id"]) expect(sent, bad).not.toContain(bad);
    for (const ins of [i1, i2]) sent = sent.split(JSON.stringify(ins).slice(1, -1)).join("");
    expect(sent, "request " + k).not.toContain("Networking");
  }
});

test("E2E-14 [guard]: replies without a main topic keep their earlier shapes", async ({ request }) => {
  const { db } = await seedA(request);
  await seed(request, note("Indexes", "DB101", "Keys"), db);
  setReply(addReply({ title: "Subnet masks", course: "Security", mainTopic: null }));
  const add = (await ownerPost(request, "Add a note on subnet masks in course Security")).json as J;
  expect(add.kind).toBe("note-add");
  expect("mainTopic" in add.proposal).toBe(false);
  expect("placement" in add.proposal).toBe(false);
  setReply(editReply("Indexes", { title: "Indexing" }));
  const edit = (await ownerPost(request, "Rename the Indexes note to Indexing")).json as J;
  expect(edit.kind).toBe("note-edit");
  expect("move" in edit.edit).toBe(false);
  expect("placement" in edit.edit).toBe(false);
  setReply({ kind: "note-delete", target: "Networking", targetCourse: null });
  const del = (await ownerPost(request, "Delete the Networking note")).json as J;
  expect(del.kind).toBe("note-delete");
  expect("subTopics" in del.deletion).toBe(false);
});

test("E2E-15 [guard]: a signed-out or other account is refused before the model", async ({ request }) => {
  await seedA(request);
  setReply(addReply({}));
  const none = await send(request, null, "POST", ROUTE, { instruction: POST1 });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: POST1 });
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(received()).toHaveLength(0);
});
