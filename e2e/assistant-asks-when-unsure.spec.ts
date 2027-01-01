import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const CERTS = "/api/admin/certifications/";
const PROJECTS = "/api/admin/projects/";
const TASKS = "/api/admin/tasks/";
const SUBS = "/api/admin/subscriptions/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER: Claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const OTHER: Claims = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function readDbFile(): Record<string, unknown> {
  if (!fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
const DEFAULT_CLOCK = "2026-12-11T02:00:00.000Z";
function setClock(iso: string): void {
  const content = readDbFile();
  content.taskTimeNow = iso;
  content.taskFinishNow = iso;
  writeDbFile(content);
}
function clearAnswerDir(): void {
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  setClock(DEFAULT_CLOCK);
  clearAnswerDir();
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}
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
async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  return send(request, await cookieOf(OWNER), method, url, data);
}
async function ownerPost(request: APIRequestContext, body: unknown): Promise<Reply> {
  return ownerSend(request, "POST", ROUTE, body);
}
const decode = (header: string): string => Buffer.from(header, "base64url").toString("utf8");
const TURN_HEADER = "x-assistant-turn";

type Cert = { name: string; icon: string; url: string };
async function seed(request: APIRequestContext, url: string, content: unknown, position: number): Promise<string> {
  const r = await ownerSend(request, "POST", url, { position, content });
  expect(r.status).toBe(200);
  return String((r.json as { id: unknown }).id);
}
const seedCert = (request: APIRequestContext, content: Cert, position: number): Promise<string> => seed(request, CERTS, content, position);
const CP: Cert = { name: "AWS Cloud Practitioner", icon: "/certs/aws-cp.png", url: "https://example.com/old" };
const SA: Cert = { name: "AWS Solutions Architect", icon: "/certs/aws.png", url: "https://example.com/aws-sa" };

const project = (title: string): unknown => ({
  title,
  shortDesc: "A Raspberry Pi that logs soil moisture.",
  description: ["Runs on a Pi."],
  tech: ["Python", "SQLite"],
  github: "",
  demo: "",
});

const STORY1 = "change the AWS certification to expire in 2028";
const R1 = { kind: "cert-edit", target: "AWS", set: {}, leftOut: ["expire in 2028"] };
const QTEXT = 'Which certification do you mean: "AWS Cloud Practitioner" or "AWS Solutions Architect"? Nothing was changed.';
const R2 = { kind: "cert-edit", target: "AWS", set: { url: "https://example.com/new" }, leftOut: [] };
const TURN2 = { instruction: STORY1, reply: JSON.stringify(R1) };
const UNCLEAR = "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.";

test.beforeEach(() => reset());

test("E2E-01: [guard] an ambiguous certification target is asked as a which-one question and nothing changes", async ({ request }) => {
  await seedCert(request, CP, 0);
  await seedCert(request, SA, 1);
  setReply(R1);
  const before = (await ownerSend(request, "GET", CERTS)).json;
  const r = await ownerPost(request, { instruction: STORY1 });
  const after = (await ownerSend(request, "GET", CERTS)).json;
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "ambiguous", text: QTEXT });
  expect(decode(r.headers[TURN_HEADER] ?? "")).toBe(JSON.stringify(R1));
  expect(after).toEqual(before);
  expect(JSON.stringify(after)).toContain("AWS Cloud Practitioner");
  expect(JSON.stringify(after)).toContain("AWS Solutions Architect");
});

test("E2E-02: [guard] an ambiguous project delete names both projects and deletes nothing", async ({ request }) => {
  await seed(request, PROJECTS, project("Portfolio site"), 0);
  await seed(request, PROJECTS, project("Portfolio site redesign"), 1);
  setReply({ kind: "list-delete", section: "projects", target: "portfolio" });
  const r = await ownerPost(request, { instruction: "delete the portfolio project" });
  expect(r.status).toBe(200);
  const body = r.json as { kind: string; reason: string; text: string };
  expect(body.kind).toBe("message");
  expect(body.reason).toBe("ambiguous");
  expect(body.text.startsWith("Which project do you mean: ")).toBe(true);
  expect(body.text).toContain('"Portfolio site"');
  expect(body.text).toContain('"Portfolio site redesign"');
  const list = JSON.stringify((await ownerSend(request, "GET", PROJECTS)).json);
  expect(list).toContain("Portfolio site redesign");
  expect(list.match(/"title":"Portfolio site"/g)?.length ?? 0).toBe(1);
});

test("E2E-03: [guard] an exact title match among similar titles proposes that entry's delete", async ({ request }) => {
  const exact = await seed(request, PROJECTS, project("Portfolio site"), 0);
  await seed(request, PROJECTS, project("Portfolio site redesign"), 1);
  setReply({ kind: "list-delete", section: "projects", target: "PORTFOLIO SITE" });
  const r = await ownerPost(request, { instruction: "delete Portfolio site" });
  expect(r.status).toBe(200);
  const body = r.json as { kind: string; deletion?: { entryId: unknown } };
  expect(body.kind).toBe("list-delete");
  expect(String(body.deletion?.entryId)).toBe(exact);
});

test("E2E-07: a which-section question is a message with reason ask and changes nothing", async ({ request }) => {
  const text = "Do you mean a task or a subscription?";
  const stand = { kind: "ask", text };
  setReply(stand);
  const r = await ownerPost(request, { instruction: "add Netflix" });
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "ask", text });
  expect(decode(r.headers[TURN_HEADER] ?? "")).toBe(JSON.stringify(stand));
  expect(JSON.stringify((await ownerSend(request, "GET", TASKS)).json)).not.toContain("Netflix");
  expect(JSON.stringify((await ownerSend(request, "GET", SUBS)).json)).not.toContain("Netflix");
  const reqs = received();
  expect(reqs.length).toBeGreaterThan(0);
  expect(JSON.stringify(reqs[0].body)).toContain("one short question of at most 200 characters");
});

test("E2E-08: an ask text that breaks a rule is the unclear message, a valid one is shown", async ({ request }) => {
  const bad = [
    "Task or subscription? 🙂",
    'Do you mean "Hulu" as a task or a subscription?',
    "Do you mean a task or a subscription",
    "A".repeat(200) + "?",
    "Task?\nor subscription?",
  ];
  for (const text of bad) {
    setReply({ kind: "ask", text });
    const r = await ownerPost(request, { instruction: "add Netflix" });
    expect(r.status, text).toBe(200);
    expect(r.json, text).toEqual({ kind: "message", reason: "unclear", text: UNCLEAR });
  }
  const good = 'Is "Netflix" a task or a subscription?';
  setReply({ kind: "ask", text: good });
  const r = await ownerPost(request, { instruction: "add Netflix" });
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "ask", text: good });
});

test("E2E-20: [guard] a signed-out or non-owner reply to a question is refused before anything is read or sent", async ({ request }) => {
  setReply(R2);
  const body = { instruction: "the second one", turns: [TURN2] };
  const none = await send(request, null, "POST", ROUTE, body);
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, body);
  expect(other.status).toBe(403);
  expect(received().length).toBe(0);
});

// ---- Step 2: readers pick, the store resolves a reply and gives up ----
const POSTS = "/api/admin/blog-posts/";
const NOTES = "/api/admin/study-notes/";
const EXP = "/api/admin/experience/";
const COLUMNS = "/api/admin/tasks/columns/";
const LINK_Q = "change the link of the AWS certification to https://example.com/aws-2028";
const R2L = { kind: "cert-edit", target: "AWS", set: { link: "https://example.com/aws-2028" }, leftOut: [] };
const TURN_L = { instruction: LINK_Q, reply: JSON.stringify(R2L) };
const TURN1 = { instruction: STORY1, reply: JSON.stringify(R1) };
const GIVEUP = "The assistant could not tell which one you mean. Type the full title and try again. Nothing was changed.";

type Edit = { kind: string; section?: string; edit?: { entryId: unknown; before: { name?: string }; after: { url?: string } } };
const requestBodies = (): string[] => received().map((r) => JSON.stringify(r.body));
const sentMessages = (i: number): { role: string; content: unknown }[] =>
  (received()[i].body as { messages: { role: string; content: unknown }[] }).messages;
const textOf = (content: unknown): string =>
  typeof content === "string" ? content : (content as { text?: string }[]).map((c) => c.text ?? "").join("");

test("E2E-04: the owner's reply to a which-one question proposes the picked entry with no model call", async ({ request }) => {
  const cpId = await seedCert(request, CP, 0);
  const saId = await seedCert(request, SA, 1);
  expect(cpId).not.toBe(saId);
  setReply(R2L);
  const before = (await ownerSend(request, "GET", CERTS)).json;
  const q = await ownerPost(request, { instruction: LINK_Q });
  expect((q.json as { reason: string }).reason).toBe("ambiguous");
  expect(received().length).toBe(1);
  const r = await ownerPost(request, { instruction: "the second one", turns: [TURN_L] });
  const body = r.json as Edit;
  expect(r.status).toBe(200);
  expect(body.kind).toBe("list-edit");
  expect(body.section).toBe("certifications");
  expect(String(body.edit?.entryId)).toBe(saId);
  expect(body.edit?.before.name).toBe("AWS Solutions Architect");
  expect(body.edit?.after.url).toBe("https://example.com/aws-2028");
  expect(received().length).toBe(1);
  expect(decode(r.headers[TURN_HEADER] ?? "")).toBe(JSON.stringify(R2L));
  expect((await ownerSend(request, "GET", CERTS)).json).toEqual(before);
});

test("E2E-05: a reply is read as a position or a title, an unreadable one asks again", async ({ request }) => {
  const cpId = await seedCert(request, CP, 0);
  const saId = await seedCert(request, SA, 1);
  setReply(R2L);
  const turns = [TURN_L];
  const picks: [string, string][] = [
    ["AWS Solutions Architect", saId],
    ["solutions", saId],
    ["cloud", cpId],
    ["the first one", cpId],
    ["2", saId],
    ["the last one", saId],
  ];
  for (const [text, id] of picks) {
    const r = await ownerPost(request, { instruction: text, turns });
    expect(r.status, text).toBe(200);
    expect(String((r.json as Edit).edit?.entryId), text).toBe(id);
  }
  expect(received().length).toBe(0);
  let count = 0;
  for (const text of ["aws", "whichever", "the fifth one"]) {
    const r = await ownerPost(request, { instruction: text, turns });
    count += 1;
    expect(r.json, text).toEqual({ kind: "message", reason: "ambiguous", text: QTEXT });
    expect(received().length, text).toBe(count);
  }
});

test("E2E-06: a pick on a delete question proposes that entry's delete and deletes nothing", async ({ request }) => {
  const a = await seed(request, PROJECTS, project("Portfolio site"), 0);
  const b = await seed(request, PROJECTS, project("Portfolio site redesign"), 1);
  expect(a).not.toBe(b);
  const D = { kind: "list-delete", section: "projects", target: "portfolio" };
  setReply(D);
  const r = await ownerPost(request, {
    instruction: "the second one",
    turns: [{ instruction: "delete the portfolio project", reply: JSON.stringify(D) }],
  });
  const body = r.json as { kind: string; deletion?: { entryId: unknown; before: { title: string } } };
  expect(body.kind).toBe("list-delete");
  expect(String(body.deletion?.entryId)).toBe(b);
  expect(body.deletion?.before.title).toBe("Portfolio site redesign");
  const list = JSON.stringify((await ownerSend(request, "GET", PROJECTS)).json);
  expect(list).toContain("Portfolio site redesign");
  expect(list.match(/"title":"Portfolio site"/g)?.length ?? 0).toBe(1);
  expect(received().length).toBe(0);
});

test("E2E-09: [guard] a reply that is not a pick goes to the model with the turns and no stored title", async ({ request }) => {
  await seedCert(request, CP, 0);
  await seedCert(request, SA, 1);
  setReply(R1);
  await ownerPost(request, { instruction: STORY1 });
  await ownerPost(request, { instruction: "whichever", turns: [TURN1] });
  expect(received().length).toBe(2);
  for (const b of requestBodies()) {
    expect(b).not.toContain("AWS Cloud Practitioner");
    expect(b).not.toContain("AWS Solutions Architect");
    expect(b).not.toContain("Which certification");
  }
  const first = sentMessages(0);
  expect(first.length).toBe(1);
  expect(first[0].role).toBe("user");
  expect(textOf(first[0].content).endsWith("Instruction: " + STORY1)).toBe(true);
  const second = sentMessages(1);
  expect(second.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  expect(textOf(second[0].content)).toContain("Instruction: " + STORY1);
  expect(textOf(second[1].content)).toBe(JSON.stringify(R1));
  expect(textOf(second[2].content)).toContain("Instruction: whichever");
});

test("E2E-10: the same question is asked at most three times in a row, then the owner is asked for the full title", async ({ request }) => {
  await seedCert(request, CP, 0);
  await seedCert(request, SA, 1);
  setReply(R1);
  const before = (await ownerSend(request, "GET", CERTS)).json;
  const one = await ownerPost(request, { instruction: "whichever", turns: [TURN1] });
  expect(one.json).toEqual({ kind: "message", reason: "ambiguous", text: QTEXT });
  expect(received().length).toBe(1);
  const two = await ownerPost(request, { instruction: "whichever", turns: [TURN1, TURN1] });
  expect(two.json).toEqual({ kind: "message", reason: "ambiguous", text: QTEXT });
  expect(received().length).toBe(2);
  const three = await ownerPost(request, { instruction: "whichever", turns: [TURN1, TURN1, TURN1] });
  expect(three.json).toEqual({ kind: "message", reason: "unclear", text: GIVEUP });
  expect(received().length).toBe(2);
  expect((await ownerSend(request, "GET", CERTS)).json).toEqual(before);
});

test("E2E-11: [guard] a reply that names no entry gets the not-found message", async ({ request }) => {
  await seedCert(request, CP, 0);
  await seedCert(request, SA, 1);
  setReply({ kind: "cert-edit", target: "Azure", set: {}, leftOut: [] });
  const r = await ownerPost(request, { instruction: "Azure", turns: [TURN1] });
  expect(r.json).toEqual({ kind: "message", reason: "not-found", text: 'No certification matching "Azure" was found. Nothing was changed.' });
});

test("E2E-12: [guard] an entry removed after the question is never proposed", async ({ request }) => {
  const cpId = await seedCert(request, CP, 0);
  const saId = await seedCert(request, SA, 1);
  setReply(R2L);
  expect((await ownerSend(request, "DELETE", CERTS + "?id=" + saId)).status).toBe(200);
  const r = await ownerPost(request, { instruction: "the second one", turns: [TURN_L] });
  expect(r.status).toBe(200);
  expect(r.text).not.toContain(saId);
  expect(r.text).not.toContain("AWS Solutions Architect");
  const body = r.json as Edit;
  expect(body.kind).toBe("list-edit");
  expect(String(body.edit?.entryId)).toBe(cpId);
});

test("E2E-13: [guard] an unavailable answer service on the question or the reply is a plain 503", async ({ request }) => {
  await seedCert(request, CP, 0);
  await seedCert(request, SA, 1);
  const before = (await ownerSend(request, "GET", CERTS)).json;
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const a = await ownerPost(request, { instruction: STORY1 });
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  expect(a.headers[TURN_HEADER]).toBeUndefined();
  const b = await ownerPost(request, { instruction: "whichever", turns: [TURN1] });
  expect(b.status).toBe(503);
  expect(b.json).toEqual({ error: "unavailable" });
  expect(b.headers[TURN_HEADER]).toBeUndefined();
  expect((await ownerSend(request, "GET", CERTS)).json).toEqual(before);
});

test("E2E-19: more than five candidates keep the count wording and any one can be picked; equal titles go by position", async ({ request }) => {
  const RC = { kind: "cert-edit", target: "Cert", set: { link: "https://example.com/x" }, leftOut: [] };
  const Q = "change the Cert link to https://example.com/x";
  for (let i = 1; i <= 7; i++) await seedCert(request, { name: "Cert " + i, icon: "/certs/c.png", url: "https://example.com/c" + i }, i - 1);
  setReply(RC);
  const q = await ownerPost(request, { instruction: Q });
  expect((q.json as { text: string }).text).toBe(
    'Which certification do you mean: "Cert 1", "Cert 2", "Cert 3", "Cert 4", "Cert 5" and 2 more? Nothing was changed.',
  );
  const turns = [{ instruction: Q, reply: JSON.stringify(RC) }];
  const seven = (await ownerPost(request, { instruction: "Cert 7", turns })).json as Edit;
  expect(seven.edit?.before.name).toBe("Cert 7");
  const six = (await ownerPost(request, { instruction: "the sixth one", turns })).json as Edit;
  expect(six.edit?.before.name).toBe("Cert 6");

  reset();
  const d1 = await seedCert(request, { name: "Dup", icon: "/certs/c.png", url: "https://example.com/d1" }, 0);
  const d2 = await seedCert(request, { name: "Dup", icon: "/certs/c.png", url: "https://example.com/d2" }, 1);
  expect(d1).not.toBe(d2);
  const DQ = "change the Dup link to https://example.com/x";
  const RD = { kind: "cert-edit", target: "Dup", set: { link: "https://example.com/x" }, leftOut: [] };
  setReply(RD);
  const dq = await ownerPost(request, { instruction: DQ });
  expect((dq.json as { text: string }).text).toBe('Which certification do you mean: "Dup" or "Dup"? Nothing was changed.');
  const pick = (await ownerPost(request, { instruction: "the second one", turns: [{ instruction: DQ, reply: JSON.stringify(RD) }] })).json as Edit;
  expect(String(pick.edit?.entryId)).toBe(d2);
});

test("E2E-21: every reader that finds a target resolves a pick of the second entry", async ({ request }) => {
  const ask = (instruction: string, reply: unknown): Promise<Reply> => {
    setReply(reply);
    return ownerPost(request, { instruction: "the second one", turns: [{ instruction, reply: JSON.stringify(reply) }] });
  };

  const col = ((await ownerSend(request, "GET", COLUMNS)).json as { columns: { id: string }[] }).columns[0].id;
  const taskIds: string[] = [];
  for (const title of ["Report A", "Report B"]) {
    const t = await ownerSend(request, "POST", TASKS, { columnId: col, title, description: "", priority: "medium", dueDate: null });
    expect(t.status).toBe(200);
    taskIds.push((t.json as { task: { id: string } }).task.id);
  }
  let r = await ask("make the report high priority", { kind: "edit", name: "report", set: { priority: "high" } });
  expect((r.json as { kind: string }).kind).toBe("edit");
  expect(r.text).toContain(taskIds[1]);
  expect(r.text).not.toContain(taskIds[0]);

  const post = (title: string, slug: string): Record<string, unknown> => ({
    title, excerpt: "x", date: "2026-12-01", slug, tags: ["infra"], coverImage: "", coverAlt: "", body: "Body.", featured: false, draft: true,
  });
  const posts: [string, string][] = [["Hello one", "hello-one"], ["Hello two", "hello-two"]];
  for (let i = 0; i < posts.length; i++) {
    const p = await ownerSend(request, "POST", POSTS, { content: post(posts[i][0], posts[i][1]), position: i });
    expect(p.status, p.text).toBe(200);
  }
  r = await ask("retitle the hello post to Hello three", { kind: "post-edit", target: "hello", set: { title: "Hello three" }, leftOut: [] });
  expect((r.json as { kind: string }).kind).toBe("post-edit");
  expect(r.text).toContain("Hello two");
  expect(r.text).not.toContain("Hello one");

  const noteIds: string[] = [];
  for (const title of ["Notes one", "Notes two"]) {
    const n = await ownerSend(request, "POST", NOTES, { note: { title, course: "Networking", text: "Some text" } });
    expect(n.status).toBe(200);
    noteIds.push((n.json as { id: string }).id);
  }
  r = await ask("delete my notes note", { kind: "note-delete", target: "notes", targetCourse: null });
  expect((r.json as { kind: string }).kind).toBe("note-delete");
  expect(r.text).toContain(noteIds[1]);
  expect(r.text).not.toContain(noteIds[0]);

  const subIds: string[] = [];
  for (const name of ["Hulu Basic", "Hulu Plus"]) {
    const s = await ownerSend(request, "POST", SUBS, { name, price: 9.9, currency: "SGD", period: "monthly", day: 14, month: null });
    expect(s.status).toBe(200);
    subIds.push((s.json as { subscription: { id: string } }).subscription.id);
  }
  r = await ask("delete my hulu subscription", { kind: "sub-delete", target: "hulu" });
  expect(r.json).toMatchObject({ kind: "list-delete", section: "subscriptions" });
  expect(r.text).toContain(subIds[1]);
  expect(r.text).not.toContain(subIds[0]);

  const xp = (company: string): Record<string, unknown> => ({
    year: "2024", title: "Cloud Engineer", company, duration: "Mar 2024 – present", description: "I run the CI pipeline",
    details: [], startMonth: "2024-03", endMonth: "", current: true,
  });
  const expIds: string[] = [];
  const companies = ["Acme Pte Ltd", "Globex Pte Ltd"];
  for (let i = 0; i < companies.length; i++) expIds.push(await seed(request, EXP, xp(companies[i]), i));
  r = await ask("delete the cloud engineer job", { kind: "list-delete", section: "experience", target: "Cloud Engineer" });
  expect(r.json).toMatchObject({ kind: "list-delete", section: "experience" });
  expect(r.text).toContain(expIds[1]);
  expect(r.text).not.toContain(expIds[0]);

  expect(received().length).toBe(0);
});

const PANEL = "/bright-warm-greenhouse/";
const UNAVAILABLE_MSG = "The assistant is not available right now. Nothing was changed.";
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
    requests.push({ method: r.method(), path: new URL(r.url()).pathname, body: r.postData() });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const btnOf = (page: Page, name: string): Locator => page.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writesOutsideRoute = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET" && r.path !== ROUTE).map((r) => r.method + " " + r.path);
const routePosts = (requests: Recorded[]): Recorded[] => requests.filter((r) => r.method === "POST" && r.path === ROUTE);
const turnsOf = (r: Recorded): unknown => (JSON.parse(r.body ?? "{}") as { turns?: unknown }).turns;

test("E2E-14: the owner's pick in the chat gives a card that saves only after Approve", async ({ browser, request }) => {
  const cpId = await seedCert(request, CP, 0);
  const saId = await seedCert(request, SA, 1);
  setReply(R2L);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, LINK_Q);
  await expect(logOf(page)).toContainText(QTEXT);
  await expect(btnOf(page, "Approve")).toHaveCount(0);
  await expect(btnOf(page, "Reject")).toHaveCount(0);
  await sendInstruction(page, "the second one");
  await expect(btnOf(page, "Approve")).toBeVisible();
  const list = async (): Promise<{ entries: { id: string; content: Cert }[] }> =>
    (await ownerSend(request, "GET", CERTS)).json as { entries: { id: string; content: Cert }[] };
  const before = (await list()).entries;
  expect(before.find((e) => e.id === saId)?.content.url).toBe(SA.url);
  expect(writesOutsideRoute(requests)).toEqual([]);
  await btnOf(page, "Approve").click();
  await expect.poll(async () => (await list()).entries.find((e) => e.id === saId)?.content.url).toBe("https://example.com/aws-2028");
  expect((await list()).entries.find((e) => e.id === cpId)?.content.url).toBe(CP.url);
  await close();
});

test("E2E-15: a pick on a delete question needs the owner's confirmation before anything is deleted", async ({ browser, request }) => {
  await seed(request, PROJECTS, project("Portfolio site"), 0);
  await seed(request, PROJECTS, project("Portfolio site redesign"), 1);
  setReply({ kind: "list-delete", section: "projects", target: "portfolio" });
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, "delete the portfolio project");
  await expect(logOf(page)).toContainText("Which project do you mean");
  await sendInstruction(page, "the second one");
  await expect(btnOf(page, "Approve")).toBeVisible();
  expect(requests.filter((r) => r.method === "DELETE")).toEqual([]);
  const titles = async (): Promise<string> => JSON.stringify((await ownerSend(request, "GET", PROJECTS)).json);
  expect(await titles()).toContain("Portfolio site redesign");
  await btnOf(page, "Approve").click();
  await expect(btnOf(page, "Confirm delete")).toBeVisible();
  expect(requests.filter((r) => r.method === "DELETE")).toEqual([]);
  expect(await titles()).toContain("Portfolio site redesign");
  await btnOf(page, "Confirm delete").click();
  await expect.poll(titles).not.toContain("Portfolio site redesign");
  expect(await titles()).toContain('"title":"Portfolio site"');
  await close();
});

test("E2E-16: a which-section question is kept open and the next message carries it", async ({ browser, request }) => {
  const ASK = { kind: "ask", text: "Do you mean a task or a subscription?" };
  setReply(ASK);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, "add Netflix");
  await expect(logOf(page)).toContainText(ASK.text);
  await expect(btnOf(page, "Approve")).toHaveCount(0);
  expect(writesOutsideRoute(requests)).toEqual([]);
  setReply({ kind: "sub-add", name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null, leftOut: [] });
  await sendInstruction(page, "a subscription, SGD 15.90 a month, renews on the 14th");
  await expect(btnOf(page, "Approve")).toBeVisible();
  const posts = routePosts(requests);
  expect(posts).toHaveLength(2);
  const turns = turnsOf(posts[1]) as { instruction: string; reply: string }[];
  expect(turns).toHaveLength(1);
  expect(turns[0].reply).toBe(JSON.stringify(ASK));
  await expect(page.getByText("Netflix").first()).toBeVisible();
  expect(((await ownerSend(request, "GET", TASKS)).json as { tasks: unknown[] }).tasks).toEqual([]);
  expect(((await ownerSend(request, "GET", SUBS)).json as { subscriptions: unknown[] }).subscriptions).toEqual([]);
  await close();
});

test("E2E-17: a failed send after a question keeps the question and its turn", async ({ browser, request }) => {
  await seedCert(request, CP, 0);
  await seedCert(request, SA, 1);
  setReply(R1);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, STORY1);
  await expect(logOf(page)).toContainText(QTEXT);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  await sendInstruction(page, "whichever");
  await expect(logOf(page)).toContainText(UNAVAILABLE_MSG);
  await expect(logOf(page)).toContainText(QTEXT);
  await expect(btnOf(page, "Approve")).toHaveCount(0);
  const entries = ((await ownerSend(request, "GET", CERTS)).json as { entries: { content: Cert }[] }).entries;
  expect(entries.map((e) => e.content.url)).toEqual([CP.url, SA.url]);
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  setReply(R1);
  const mark = routePosts(requests).length;
  await sendInstruction(page, "whichever");
  await expect.poll(() => routePosts(requests).length).toBe(mark + 1);
  const turns = turnsOf(routePosts(requests)[mark]) as unknown[];
  expect(turns).toHaveLength(1);
  await close();
});

test("E2E-18: [guard] after a reload the question is gone and nothing is carried", async ({ browser, request }) => {
  await seedCert(request, CP, 0);
  await seedCert(request, SA, 1);
  setReply(R1);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, STORY1);
  await expect(logOf(page)).toContainText(QTEXT);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(logOf(page)).not.toContainText("Which certification");
  const mark = routePosts(requests).length;
  await sendInstruction(page, "the second one");
  await expect.poll(() => routePosts(requests).length).toBe(mark + 1);
  expect(turnsOf(routePosts(requests)[mark])).toEqual([]);
  const entries = ((await ownerSend(request, "GET", CERTS)).json as { entries: { content: Cert }[] }).entries;
  expect(entries.map((e) => e.content.url)).toEqual([CP.url, SA.url]);
  await close();
});

test("E2E-22: [guard] a which-one question with seven long titles fits at 375 px", async ({ browser, request }) => {
  for (let i = 1; i <= 7; i++) {
    const name = `Cert ${i} `.padEnd(60, "x");
    await seedCert(request, { name, icon: "/certs/aws.png", url: "https://example.com/c" + i }, i - 1);
  }
  setReply({ kind: "cert-edit", target: "Cert", set: {}, leftOut: [] });
  const { page, close } = await ownerPage(browser, { width: 375, height: 800 });
  await sendInstruction(page, "change the Cert link to https://example.com/x");
  await expect(logOf(page)).toContainText("Which certification do you mean:");
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  await expect(page.getByRole("log", { name: "Assistant chat" })).toHaveCount(1);
  await close();
});

test("E2E-23: the standing documents describe the question turn", () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  expect(claude).toContain("a question turn");
  expect(claude).toContain("asks one short question");
  expect(claude).toContain("no stored title");
  expect(claude).toContain("the 10 most recent earlier turns of the open chat");
  expect(claude).toContain("the model's own earlier reply texts");
  const ref = read("Reference.md");
  expect(ref).toContain("assistantQuestion");
  expect(ref).toContain("QUESTION_REASONS");
  expect(ref).toContain("resolvePick");
});
