import { execFileSync } from "node:child_process";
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
  fs.rmSync(DB_FILE, { force: true });
  setClock("2026-12-11T02:00:00.000Z");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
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
const ownerPost = async (request: APIRequestContext, instruction: string): Promise<Reply> =>
  send(request, await cookieOf(OWNER), "POST", ROUTE, { instruction });
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);

type Cert = { name: string; icon: string; url: string };
async function seedCert(request: APIRequestContext, content: Cert, position: number): Promise<string> {
  const r = await ownerSend(request, "POST", CERTS, { position, content });
  expect(r.status).toBe(200);
  return String((r.json as { id: unknown }).id);
}
const CP: Cert = { name: "AWS Cloud Practitioner", icon: "/certs/aws-cp.png", url: "https://example.com/old" };
const SA: Cert = { name: "AWS Solutions Architect", icon: "/certs/aws.png", url: "https://example.com/aws-sa" };
const C1 = async (request: APIRequestContext): Promise<string> => seedCert(request, CP, 0);
const C2 = async (request: APIRequestContext): Promise<string> => {
  const id = await C1(request);
  await seedCert(request, SA, 1);
  return id;
};
const listOf = async (request: APIRequestContext): Promise<unknown> => (await ownerSend(request, "GET", CERTS)).json;

const ADD1 = "Add my AWS Solutions Architect cert, link https://example.com/aws-sa, badge /certs/aws.png";
const ADDREPLY = { kind: "cert-add", name: "AWS Solutions Architect", link: "https://example.com/aws-sa", badge: "/certs/aws.png", leftOut: [] };
const EDIT1 = "Change the link on my AWS Cloud Practitioner cert to https://example.com/new";
const EDITREPLY = { kind: "cert-edit", target: "AWS Cloud Practitioner", set: { link: "https://example.com/new" } };
const DEL1 = "Delete my AWS Cloud Practitioner cert";
const DELREPLY = { kind: "cert-delete", target: "AWS Cloud Practitioner" };
const UNCLEAR = "The assistant could not prepare a certification change from that. Nothing was changed. Try rewording it.";

test.beforeEach(() => reset());

test("E2E-01: [guard] a signed-out or non-owner request is refused before anything is read or sent", async ({ request }) => {
  await C1(request);
  setReply(ADDREPLY);
  const before = await listOf(request);
  const out = await send(request, null, "POST", ROUTE, { instruction: ADD1 });
  expect(out.status).toBe(401);
  expect(out.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: ADD1 });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(fs.existsSync(RECEIVED())).toBe(false);
  expect(await listOf(request)).toEqual(before);
});

test("E2E-02: an add instruction gives a checked cert-add proposal and writes nothing", async ({ request }) => {
  await C1(request);
  setReply(ADDREPLY);
  const r = await ownerPost(request, ADD1);
  expect(r.status).toBe(200);
  expect(r.headers["cache-control"]).toContain("no-store");
  expect(r.json).toEqual({
    kind: "list-add",
    section: "certifications",
    proposal: { content: { name: "AWS Solutions Architect", icon: "/certs/aws.png", url: "https://example.com/aws-sa" }, problems: {}, duplicates: [], note: null },
  });
  const list = JSON.stringify(await listOf(request));
  expect(list).toContain("AWS Cloud Practitioner");
  expect(list).not.toContain("AWS Solutions Architect");
});

test("E2E-03: [guard] only the instruction, the tag names and the date go to the answer service", async ({ request }) => {
  const cols = await ownerSend(request, "GET", "/api/admin/tasks/columns/");
  expect(cols.status).toBe(200);
  const tag = await ownerSend(request, "POST", "/api/admin/tasks/tags/", { name: "infra", colour: 1 });
  expect(tag.status).toBe(200);
  await seedCert(request, { name: "Secret Cert Name", icon: "/certs/secret.png", url: "https://example.com/secret-link" }, 0);
  setReply(ADDREPLY);
  const r = await ownerPost(request, ADD1);
  expect(r.status).toBe(200);
  const lines = received();
  expect(lines).toHaveLength(1);
  const body = lines[0].body as { model: string; stream?: unknown; messages: { content: string }[] };
  expect(body.model).toBe("claude-sonnet-5-5");
  expect(body.stream).toBeUndefined();
  expect(body.messages[0].content).toBe("Today (Singapore): Friday 2026-12-11\nBoard tags: infra\n\nInstruction: " + ADD1);
  const all = JSON.stringify(body);
  for (const secret of ["Secret Cert Name", "secret-link", "/certs/secret.png", setting("ANTHROPIC_API_KEY")]) {
    expect(all.includes(secret), "must not contain " + secret).toBe(false);
  }
});

test("E2E-04: a change instruction gives a cert-edit proposal and writes nothing", async ({ request }) => {
  const id = await C1(request);
  setReply(EDITREPLY);
  const r = await ownerPost(request, EDIT1);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "list-edit",
    section: "certifications",
    edit: {
      entryId: id,
      before: CP,
      after: { ...CP, url: "https://example.com/new" },
      problems: {},
      duplicates: [],
      note: null,
    },
  });
  expect(JSON.stringify(await listOf(request))).toContain("https://example.com/old");
  expect(JSON.stringify(await listOf(request))).not.toContain("https://example.com/new");
});

test("E2E-05: a delete instruction gives a cert-delete proposal and deletes nothing", async ({ request }) => {
  const id = await C1(request);
  setReply(DELREPLY);
  const before = await listOf(request);
  const r = await ownerPost(request, DEL1);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "list-delete", section: "certifications", deletion: { entryId: id, before: CP } });
  expect(await listOf(request)).toEqual(before);
});

test("E2E-06: several matches or none give a plain message and nothing changes", async ({ request }) => {
  await C2(request);
  setReply({ kind: "cert-delete", target: "AWS" });
  const before = await listOf(request);
  const r = await ownerPost(request, "Delete my AWS cert");
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "message",
    reason: "ambiguous",
    text: 'Which certification do you mean: "AWS Cloud Practitioner" or "AWS Solutions Architect"? Nothing was changed.',
  });
  expect(await listOf(request)).toEqual(before);

  reset();
  setReply({ kind: "cert-delete", target: "Azure" });
  const empty = await listOf(request);
  const r2 = await ownerPost(request, "Delete my Azure cert");
  expect(r2.status).toBe(200);
  expect(r2.json).toEqual({ kind: "message", reason: "not-found", text: 'No certification matching "Azure" was found. Nothing was changed.' });
  expect(await listOf(request)).toEqual(empty);
});

test("E2E-07: a certification is found by name in code, never picked among several", async ({ request }) => {
  const entry = (name: string): Cert => ({ name, icon: "/c/a.png", url: "https://example.com/a" });
  await seedCert(request, entry("Microsoft® Azure Fundamentals"), 0);
  const dev = await seedCert(request, entry("Azure Developer"), 1);
  const ask = async (target: string): Promise<{ json: Record<string, unknown> }> => {
    setReply({ kind: "cert-delete", target });
    const r = await ownerPost(request, "delete my " + target + " cert");
    expect(r.status).toBe(200);
    return { json: r.json as Record<string, unknown> };
  };
  const t1 = await ask("Azure Developer");
  expect(t1.json.kind).toBe("list-delete");
  expect((t1.json.deletion as { entryId: string }).entryId).toBe(dev);
  const t2 = await ask("azure  FUNDAMENTALS");
  expect((t2.json.deletion as { before: Cert }).before.name).toBe("Microsoft® Azure Fundamentals");
  const t3 = await ask("Microsoft Azure Fundamentals");
  expect((t3.json.deletion as { before: Cert }).before.name).toBe("Microsoft® Azure Fundamentals");
  const t4 = await ask("Azure");
  expect(t4.json.reason).toBe("ambiguous");
  expect(t4.json.text).toBe('Which certification do you mean: "Microsoft® Azure Fundamentals" or "Azure Developer"? Nothing was changed.');
  const azure = await seedCert(request, entry("Azure"), 2);
  const t5 = await ask("Azure");
  expect(t5.json.kind).toBe("list-delete");
  expect((t5.json.deletion as { entryId: string }).entryId).toBe(azure);

  reset();
  await seedCert(request, entry("Dup"), 0);
  await seedCert(request, entry("Dup"), 1);
  expect((await ask("Dup")).json.text).toBe('Which certification do you mean: "Dup" or "Dup"? Nothing was changed.');

  reset();
  for (let i = 1; i <= 7; i++) await seedCert(request, entry("Cert " + i), i - 1);
  expect((await ask("Cert")).json.text).toBe(
    'Which certification do you mean: "Cert 1", "Cert 2", "Cert 3", "Cert 4", "Cert 5" and 2 more? Nothing was changed.',
  );
});

test("E2E-08: details a certification cannot hold are left out and named in a note", async ({ request }) => {
  setReply({ kind: "cert-add", name: "AWS Solutions Architect", link: null, badge: null, leftOut: ["March 2026"] });
  const r = await ownerPost(request, "Add my AWS Solutions Architect cert, issued March 2026");
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "list-add",
    section: "certifications",
    proposal: {
      content: { name: "AWS Solutions Architect", icon: "", url: "" },
      problems: { icon: "Enter a badge image path that starts with /", url: "Enter a link that starts with https://" },
      duplicates: [],
      note: 'A certification holds no issue date or other extra detail, so "March 2026" is left out.',
    },
  });
  setReply({ kind: "cert-add", name: "AWS Solutions Architect", link: null, badge: null, leftOut: ["March 2026", "Singapore"] });
  const r2 = await ownerPost(request, "Add my AWS Solutions Architect cert, issued March 2026 in Singapore");
  expect((r2.json as { proposal: { note: string } }).proposal.note).toBe(
    'A certification holds no issue date or other extra detail, so "March 2026" and "Singapore" are left out.',
  );
  expect(JSON.stringify(await listOf(request))).not.toContain("AWS Solutions Architect");
});

test("E2E-09: the section's own field rules mark the problems", async ({ request }) => {
  const GOOD_L = "https://example.com/x";
  const GOOD_B = "/b.png";
  const rows: { l: string; b: string; problems: Record<string, string> }[] = [
    { l: GOOD_L, b: GOOD_B, problems: {} },
    { l: "http://example.com/x", b: GOOD_B, problems: { url: "Enter a link that starts with https://" } },
    { l: GOOD_L, b: "certs/b.png", problems: { icon: "Enter a badge image path that starts with /" } },
    { l: GOOD_L, b: "//evil.test/b.png", problems: { icon: "Enter a badge image path that starts with /" } },
    { l: GOOD_L, b: "ftp://example.com/b.png", problems: { icon: "Enter a badge image path that starts with /" } },
    { l: "HTTPS://example.com/x", b: GOOD_B, problems: {} },
    { l: GOOD_L, b: "https://example.com/b.png", problems: {} },
    { l: GOOD_L, b: "http://example.com/b.png", problems: {} },
    { l: "https://exa mple.com/x", b: GOOD_B, problems: { url: "Enter a link that starts with https://" } },
  ];
  for (const row of rows) {
    setReply({ kind: "cert-add", name: "Test Cert", link: row.l, badge: row.b, leftOut: [] });
    const r = await ownerPost(request, `add the cert Test Cert, link ${row.l}, badge ${row.b}`);
    expect(r.status).toBe(200);
    const p = (r.json as { kind: string; proposal: { problems: unknown; content: Cert } });
    expect(p.kind, JSON.stringify(row)).toBe("list-add");
    expect(p.proposal.problems, JSON.stringify(row)).toEqual(row.problems);
    expect(p.proposal.content).toEqual({ name: "Test Cert", icon: row.b, url: row.l });
  }
  setReply({ kind: "cert-add", name: "", link: GOOD_L, badge: GOOD_B, leftOut: [] });
  const r = await ownerPost(request, "add a cert, link https://example.com/x, badge /b.png");
  expect((r.json as { proposal: { problems: unknown } }).proposal.problems).toEqual({ name: "Enter a name" });
  expect(await listOf(request)).toEqual((await ownerSend(request, "GET", CERTS)).json);
  expect(JSON.stringify(await listOf(request))).not.toContain("Test Cert");
});

test("E2E-10: a value the owner never typed gives the unclear message", async ({ request }) => {
  await C1(request);
  const before = await listOf(request);
  const cases: [string, unknown][] = [
    ["add the cert Test Cert", { kind: "cert-add", name: "Test Cert", link: "https://invented.example/aws", badge: null, leftOut: [] }],
    ["add the cert Test Cert", { kind: "cert-add", name: "Test Cert", link: null, badge: "/certs/guess.png", leftOut: [] }],
    ["add a cert called Quarterly", { kind: "cert-add", name: "Other Name", link: null, badge: null, leftOut: [] }],
    [
      "change the link of AWS Cloud Practitioner to https://example.com/new",
      { kind: "cert-edit", target: "AWS Cloud Practitioner", set: { link: "https://example.com/other" } },
    ],
    ["delete my AWS cert", { kind: "cert-delete", target: "Azure" }],
    ["add the cert Test Cert", { kind: "cert-add", name: "Test Cert", link: null, badge: null, leftOut: ["issued 1999"] }],
  ];
  for (const [instruction, reply] of cases) {
    setReply(reply);
    const r = await ownerPost(request, instruction);
    expect(r.status).toBe(200);
    expect(r.json, JSON.stringify(reply)).toEqual({ kind: "message", reason: "unclear", text: UNCLEAR });
    expect(await listOf(request)).toEqual(before);
  }
});

test("E2E-11: a malformed reply gives unclear and the marks are not emoji", async ({ request }) => {
  await C1(request);
  const before = await listOf(request);
  const edit = "change the link of AWS Cloud Practitioner to https://example.com/new";
  const bad: [string, unknown][] = [
    [edit, { kind: "cert-edit", target: "AWS Cloud Practitioner", set: { notes: "x" } }],
    [edit, { kind: "cert-edit", target: "AWS Cloud Practitioner", set: { link: null } }],
    [edit, { kind: "cert-edit", target: "AWS Cloud Practitioner", set: [] }],
    [edit, { kind: "cert-edit", set: { link: "https://example.com/new" } }],
    [edit, { kind: "cert-delete" }],
    [edit, { kind: "cert-add" }],
    [edit, { kind: "cert-add", name: 5 }],
    ["add AWS Solutions Architect", { kind: "cert-add", name: "AWS Solutions Architect ✅", link: null, badge: null }],
    [edit, { kind: "cert-add", name: "AWS Solutions Architect", leftOut: "x" }],
    [edit, { kind: "cert-add", name: "AWS Solutions Architect", link: 5 }],
  ];
  for (const [instruction, reply] of bad) {
    setReply(reply);
    const r = await ownerPost(request, instruction);
    expect(r.status).toBe(200);
    expect(r.json, JSON.stringify(reply)).toEqual({ kind: "message", reason: "unclear", text: UNCLEAR });
  }
  setReply({ kind: "cert-add", name: "Microsoft® Azure Fundamentals", link: "https://example.com/ms", badge: "/ms.png", leftOut: [] });
  const a = await ownerPost(request, "add Microsoft Azure Fundamentals, link https://example.com/ms, badge /ms.png");
  expect(a.json).toMatchObject({ kind: "list-add", proposal: { content: { name: "Microsoft® Azure Fundamentals" } } });
  setReply({ kind: "cert-add", name: "Azure Fundamentals™ and Office©", link: null, badge: null, leftOut: [] });
  const b = await ownerPost(request, "add Azure Fundamentals™ and Office©");
  expect(b.json).toMatchObject({ kind: "list-add", proposal: { content: { name: "Azure Fundamentals™ and Office©" } } });
  expect(await listOf(request)).toEqual(before);
});

test("E2E-12: a change that changes nothing gives the nothing message", async ({ request }) => {
  await C1(request);
  const before = await listOf(request);
  const nothing = { kind: "message", reason: "nothing", text: "That would not change the certification. Nothing was changed." };
  const cases: [string, unknown][] = [
    ["set the link of AWS Cloud Practitioner to https://example.com/old", { kind: "cert-edit", target: "AWS Cloud Practitioner", set: { link: "https://example.com/old" } }],
    ["change AWS Cloud Practitioner", { kind: "cert-edit", target: "AWS Cloud Practitioner", set: {} }],
    ["set the link of AWS Cloud Practitioner to  https://example.com/old ", { kind: "cert-edit", target: "AWS Cloud Practitioner", set: { link: " https://example.com/old " } }],
  ];
  for (const [instruction, reply] of cases) {
    setReply(reply);
    const r = await ownerPost(request, instruction);
    expect(r.status).toBe(200);
    expect(r.json, instruction).toEqual(nothing);
  }
  setReply({ kind: "cert-edit", target: "AWS Cloud Practitioner", set: { name: "aws cloud practitioner" } });
  const r = await ownerPost(request, "rename AWS Cloud Practitioner to aws cloud practitioner");
  expect(r.json).toMatchObject({ kind: "list-edit", edit: { before: { name: "AWS Cloud Practitioner" }, after: { name: "aws cloud practitioner" } } });
  expect(await listOf(request)).toEqual(before);
});

test("E2E-13: [guard] a failed or unset answer service gives 503 and nothing changes", async ({ request }) => {
  await C1(request);
  setReply(ADDREPLY);
  const before = await listOf(request);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  const r1 = await ownerPost(request, ADD1);
  expect(r1.status).toBe(503);
  expect(r1.json).toEqual({ error: "unavailable" });
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "1");
  const r2 = await ownerPost(request, ADD1);
  expect(r2.status).toBe(503);
  expect(r2.json).toEqual({ error: "unavailable" });
  expect(await listOf(request)).toEqual(before);
});

test("E2E-14: the route, the store and the board read never write, publish or fetch", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const route = read("src/app/api/admin/assistant/route.ts");
  expect(route).toContain("export async function POST");
  for (const verb of ["GET", "PUT", "PATCH", "DELETE"]) expect(route).not.toContain("export async function " + verb);
  expect(route.indexOf("refusal()")).toBeGreaterThanOrEqual(0);
  expect(route.indexOf("refusal()")).toBeLessThan(route.indexOf("readBody("));
  const board = read("src/lib/server/assistantBoard.ts");
  const store = read("src/lib/server/assistantStore.ts");
  for (const [name, text] of [["route", route], ["store", store], ["board", board]] as [string, string][]) {
    for (const banned of [".add(", ".change(", ".remove(", ".update(", ".insert", "setForTask", "revalidate", "publish", "fetch(", "console."]) {
      expect(text.includes(banned), name + " must not contain " + banned).toBe(false);
    }
  }
  expect(board.startsWith('import "server-only";')).toBe(true);
  expect(board).toContain("readListEntries");
  const answer = read("src/lib/server/answer.ts");
  expect(answer).toContain('export const ANSWER_MODEL = "claude-haiku-5-5"');
  expect(answer.split("claude-sonnet-5-5")).toHaveLength(2);
  for (const kind of ["cert-add", "cert-edit", "cert-delete", "delete"]) expect(answer).toContain('\\"kind\\":\\"' + kind + '\\"');
});

test("E2E-15: cannot has the new text and a task proposal still works, nothing is published", async ({ request }) => {
  const status = async (): Promise<unknown> => (await ownerSend(request, "GET", "/api/admin/publish/status/")).json;
  const before = await status();
  setReply({ kind: "cannot" });
  const r = await ownerPost(request, "publish the site");
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "message",
    reason: "cannot",
    text: "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, and add, change or delete a subscription.",
  });
  setReply({ kind: "task", title: "Finish the SIT checks", description: null, priority: null, points: null, due: null, tags: [], checklist: [], more: false });
  const t = await ownerPost(request, "add a task to finish the SIT checks");
  expect(t.status).toBe(200);
  expect(t.json).toMatchObject({ kind: "proposal", proposal: { title: "Finish the SIT checks" } });
  expect(await status()).toEqual(before);
});

// ---------------------------------------------------------------- Step 2: the cards and the saves behind their buttons

const PANEL = "/bright-warm-greenhouse/";
const PUBLISH = "/api/admin/publish/";
const STATUS = "/api/admin/publish/status/";
const MSG = {
  added: "Certification added.",
  saved: "Certification saved.",
  deleted: "Certification deleted.",
  rejected: "Nothing was changed.",
  cancelled: "Nothing was deleted.",
  changed: "The certification changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  gone: "The certification no longer exists. Nothing was saved.",
  changedDelete: "The certification changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.",
  goneDelete: "The certification no longer exists. Nothing was deleted.",
  notSaved: "The certification was not saved. Try again.",
  notDeleted: "The certification was not deleted. Try again.",
};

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
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname + u.search, body: r.postData() });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const addGroup = (page: Page): Locator => page.getByRole("group", { name: "Proposed certification", exact: true });
const editGroup = (page: Page): Locator => page.getByRole("group", { name: "Proposed certification change", exact: true });
const delGroup = (page: Page): Locator => page.getByRole("group", { name: "Proposed certification deletion", exact: true });
const sub = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path.split("?")[0]);
const writesFull = (requests: Recorded[]): string[] => requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path);
type Entry = { id: string; position: number; content: Cert };
const entriesOf = async (request: APIRequestContext): Promise<Entry[]> => ((await listOf(request)) as { entries: Entry[] }).entries;
function certVersions(id: string): { data: Record<string, unknown> }[] {
  const history = readDbFile().entryHistory as Record<string, Record<string, { data: Record<string, unknown> }[]>> | undefined;
  return history?.certifications?.[id] ?? [];
}
const visitorText = async (request: APIRequestContext): Promise<string> => (await request.get("/")).text();
const CERT_HEADING = /<h2[^>]*>Certifications<\/h2>/;

test("E2E-16: an add proposal shows a card and writes nothing", async ({ browser, request }) => {
  await C1(request);
  setReply(ADDREPLY);
  const before = await listOf(request);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, ADD1);
  const group = addGroup(page);
  await expect(group).toBeVisible();
  await expect(group).toContainText('Add the certification "AWS Solutions Architect"');
  await expect(sub(group, "Name")).toContainText("AWS Solutions Architect");
  await expect(sub(group, "Link")).toContainText("https://example.com/aws-sa");
  await expect(sub(group, "Badge")).toContainText("/certs/aws.png");
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  await expect(logOf(page)).toContainText(ADD1);
  expect(await listOf(request)).toEqual(before);
  expect((await entriesOf(request)).map((e) => e.content.name)).toEqual(["AWS Cloud Practitioner"]);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-17: Approve of an add saves one entry through the section's route", async ({ browser, request }) => {
  await C1(request);
  setReply(ADDREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, ADD1);
  const group = addGroup(page);
  await expect(group).toBeVisible();
  const mark = requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(MSG.added);
  await expect(group).toContainText("Saved");
  const entries = await entriesOf(request);
  expect(entries.map((e) => [e.position, e.content])).toEqual([
    [0, CP],
    [1, SA],
  ]);
  const after = requests.slice(mark).filter((r) => r.method !== "GET");
  expect(after.map((r) => r.method + " " + r.path)).toEqual(["POST " + CERTS]);
  expect(JSON.parse(after[0].body ?? "null")).toEqual({ content: SA, position: 1 });
  expect(requests.some((r) => r.path.includes(PUBLISH) && r.method !== "GET")).toBe(false);
  await close();
});

test("E2E-18: an approved add is Not live and the visitor page is unchanged", async ({ browser, request }) => {
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => CERT_HEADING.test(await visitorText(request)), { timeout: 60000 }).toBe(false);
  setReply(ADDREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, ADD1);
  const group = addGroup(page);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  expect(await visitorText(request)).not.toContain("AWS Solutions Architect");
  const id = (await entriesOf(request))[0].id;
  const status = (await ownerSend(request, "GET", STATUS)).json as { changes: unknown[] };
  expect(status.changes).toContainEqual({ section: "certifications", id, title: "AWS Solutions Architect" });
  await expect(page.getByRole("status").filter({ hasText: "1 change not live" }).first()).toBeVisible();
  const publishCalls = requests.filter((r) => r.path.includes(PUBLISH) && !(r.method === "GET" && r.path === STATUS));
  expect(publishCalls).toEqual([]);
  await close();
});

test("E2E-19: a change proposal shows before and after and writes nothing", async ({ browser, request }) => {
  await C1(request);
  setReply(EDITREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, EDIT1);
  const group = editGroup(page);
  await expect(group).toBeVisible();
  await expect(group).toContainText('Change to the certification "AWS Cloud Practitioner"');
  await expect(sub(group, "Link")).toContainText("Before: https://example.com/old");
  await expect(sub(group, "Link")).toContainText("After: https://example.com/new");
  await expect(sub(group, "Name")).toContainText("Unchanged: AWS Cloud Practitioner");
  await expect(sub(group, "Badge")).toContainText("Unchanged: /certs/aws-cp.png");
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  expect((await entriesOf(request))[0].content.url).toBe("https://example.com/old");
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-20: Approve of a change makes one PUT and one saved version", async ({ browser, request }) => {
  const id = await C2(request);
  setReply(EDITREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, EDIT1);
  const group = editGroup(page);
  await expect(group).toBeVisible();
  const mark = requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(MSG.saved);
  await expect(group).toContainText("Saved");
  const entries = await entriesOf(request);
  expect(entries[0].content).toEqual({ ...CP, url: "https://example.com/new" });
  expect(entries[1].content).toEqual(SA);
  expect(certVersions(id).map((v) => v.data.url)).toEqual(["https://example.com/old", "https://example.com/new"]);
  expect(writesFull(requests.slice(mark))).toEqual(["PUT " + CERTS + "?id=" + id]);
  expect(requests.some((r) => r.path.includes(PUBLISH) && r.method !== "GET")).toBe(false);
  await close();
});

test("E2E-21: Reject of an add and of a change writes nothing", async ({ browser, request }) => {
  await C1(request);
  const before = await listOf(request);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  setReply(ADDREPLY);
  await sendInstruction(page, ADD1);
  const add = addGroup(page);
  await btn(add, "Reject").click();
  await expect(add).toContainText("Rejected");
  await expect(btn(add, "Approve")).toBeDisabled();
  await expect(btn(add, "Reject")).toBeDisabled();
  setReply(EDITREPLY);
  await sendInstruction(page, EDIT1);
  const edit = editGroup(page);
  await btn(edit, "Reject").click();
  await expect(edit).toContainText("Rejected");
  await expect(btn(edit, "Approve")).toBeDisabled();
  await expect(btn(edit, "Reject")).toBeDisabled();
  await expect(logOf(page).getByText(MSG.rejected, { exact: true })).toHaveCount(2);
  expect(await listOf(request)).toEqual(before);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE, "POST " + ROUTE]);
  await close();
});

async function toConfirmation(page: Page): Promise<Locator> {
  await sendInstruction(page, DEL1);
  const group = delGroup(page);
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  await expect(sub(group, "Confirm deletion")).toBeVisible();
  return group;
}

test("E2E-22: a deletion card only asks for a confirmation on Approve", async ({ browser, request }) => {
  await C1(request);
  setReply(DELREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, DEL1);
  const group = delGroup(page);
  await expect(group).toBeVisible();
  await expect(group).toContainText('Delete the certification "AWS Cloud Practitioner"');
  for (const t of ["Link", "https://example.com/old", "Badge", "/certs/aws-cp.png"]) await expect(group).toContainText(t);
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  await expect(btn(page.locator("body"), "Confirm delete")).toHaveCount(0);
  await expect(sub(group, "Confirm deletion")).toHaveCount(0);
  expect((await entriesOf(request)).length).toBe(1);
  await btn(group, "Approve").click();
  const confirm = sub(group, "Confirm deletion");
  await expect(confirm).toContainText('Delete "AWS Cloud Practitioner"? This cannot be undone.');
  await expect(btn(confirm, "Confirm delete")).toBeVisible();
  await expect(btn(confirm, "Cancel")).toBeVisible();
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeDisabled();
  expect((await entriesOf(request)).length).toBe(1);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-23: Confirm delete deletes one entry and the visitor page is unchanged", async ({ browser, request }) => {
  const id = await C1(request);
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(() => visitorText(request), { timeout: 60000 }).toContain("AWS Cloud Practitioner");
  setReply(DELREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  const group = await toConfirmation(page);
  await btn(sub(group, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(page)).toContainText(MSG.deleted);
  await expect(group).toContainText("Deleted");
  expect(await listOf(request)).toEqual({ entries: [] });
  expect(writesFull(requests.slice(mark))).toEqual(["POST " + ROUTE, "DELETE " + CERTS + "?id=" + id]);
  expect(await visitorText(request)).toContain("AWS Cloud Practitioner");
  await close();
});

test("E2E-24: Cancel in the confirmation deletes nothing", async ({ browser, request }) => {
  const id = await C1(request);
  expect((await ownerSend(request, "PUT", CERTS + "?id=" + id, { content: { ...CP, url: "https://example.com/second" } })).status).toBe(200);
  const before = await listOf(request);
  const count = certVersions(id).length;
  setReply(DELREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  const group = await toConfirmation(page);
  await btn(sub(group, "Confirm deletion"), "Cancel").click();
  await expect(logOf(page)).toContainText(MSG.cancelled);
  await expect(group).toContainText("Cancelled");
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeDisabled();
  expect(await listOf(request)).toEqual(before);
  expect(certVersions(id).length).toBe(count);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

const LEFT_OUT_REPLY = { kind: "cert-add", name: "AWS Solutions Architect", link: null, badge: null, leftOut: ["March 2026"] };
const LEFT_OUT_TEXT = "Add my AWS Solutions Architect cert, issued March 2026";

test("E2E-25: a card with problems marks the fields and cannot be approved", async ({ browser, request }) => {
  setReply(LEFT_OUT_REPLY);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, LEFT_OUT_TEXT);
  const group = addGroup(page);
  await expect(group).toBeVisible();
  await expect(sub(group, "Link")).toContainText("none");
  await expect(sub(group, "Link")).toContainText("Problem: Enter a link that starts with https://");
  await expect(sub(group, "Badge")).toContainText("none");
  await expect(sub(group, "Badge")).toContainText("Problem: Enter a badge image path that starts with /");
  await expect(sub(group, "Name")).not.toContainText("Problem:");
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  await btn(group, "Reject").click();
  await expect(group).toContainText("Rejected");
  expect(await listOf(request)).toEqual({ entries: [] });
  setReply(ADDREPLY);
  await sendInstruction(page, ADD1);
  const fresh = addGroup(page).last();
  await expect(fresh).toContainText("AWS Solutions Architect");
  await expect(btn(fresh, "Approve")).toBeEnabled();
  await expect(fresh).not.toContainText("Problem:");
  await close();
});

test("E2E-26: left-out details are named in a line after the card, not in a field", async ({ browser }) => {
  setReply(LEFT_OUT_REPLY);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, LEFT_OUT_TEXT);
  const group = addGroup(page);
  await expect(group).toBeVisible();
  const note = 'A certification holds no issue date or other extra detail, so "March 2026" is left out.';
  await expect(logOf(page)).toContainText(note);
  await expect(group).not.toContainText("March 2026");
  const text = (await logOf(page).innerText()).replace(/\s+/g, " ");
  expect(text.indexOf(note)).toBeGreaterThan(text.indexOf("Add the certification"));
  await close();
});

test("E2E-27: Approve of a change is refused when the entry changed or is gone", async ({ browser, request }) => {
  const id = await C1(request);
  setReply(EDITREPLY);
  let ui = await ownerPage(browser);
  await sendInstruction(ui.page, EDIT1);
  let group = editGroup(ui.page);
  await expect(group).toBeVisible();
  expect((await ownerSend(request, "PUT", CERTS + "?id=" + id, { content: { ...CP, url: "https://example.com/other" } })).status).toBe(200);
  let mark = ui.requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(ui.page)).toContainText(MSG.changed);
  await expect(group).toContainText("Out of date");
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeDisabled();
  expect((await entriesOf(request))[0].content.url).toBe("https://example.com/other");
  expect(writes(ui.requests.slice(mark))).toEqual([]);
  await ui.close();

  reset();
  const id2 = await C1(request);
  setReply(EDITREPLY);
  ui = await ownerPage(browser);
  await sendInstruction(ui.page, EDIT1);
  group = editGroup(ui.page);
  await expect(group).toBeVisible();
  expect((await ownerSend(request, "DELETE", CERTS + "?id=" + id2)).status).toBe(200);
  mark = ui.requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(ui.page)).toContainText(MSG.gone);
  expect(await listOf(request)).toEqual({ entries: [] });
  expect(ui.requests.slice(mark).some((r) => r.method === "POST" && r.path.startsWith(CERTS))).toBe(false);
  await ui.close();
});

test("E2E-28: Confirm delete is refused when the entry changed or is gone", async ({ browser, request }) => {
  const id = await C1(request);
  setReply(DELREPLY);
  let ui = await ownerPage(browser);
  let group = await toConfirmation(ui.page);
  expect((await ownerSend(request, "PUT", CERTS + "?id=" + id, { content: { ...CP, url: "https://example.com/other" } })).status).toBe(200);
  let mark = ui.requests.length;
  await btn(sub(group, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(ui.page)).toContainText(MSG.changedDelete);
  await expect(group).toContainText("Out of date");
  const entries = await entriesOf(request);
  expect(entries.length).toBe(1);
  expect(entries[0].content.url).toBe("https://example.com/other");
  expect(ui.requests.slice(mark).some((r) => r.method === "DELETE")).toBe(false);
  await ui.close();

  reset();
  const id2 = await C1(request);
  setReply(DELREPLY);
  ui = await ownerPage(browser);
  group = await toConfirmation(ui.page);
  expect((await ownerSend(request, "DELETE", CERTS + "?id=" + id2)).status).toBe(200);
  mark = ui.requests.length;
  await btn(sub(group, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(ui.page)).toContainText(MSG.goneDelete);
  expect(ui.requests.slice(mark).some((r) => r.method === "DELETE")).toBe(false);
  await ui.close();
});

test("E2E-29: a failed save or delete leaves the card pending and a retry works", async ({ browser, request }) => {
  await C1(request);
  const down = { status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) };
  const { page, close } = await ownerPage(browser);
  const failing = (method: string) => async (route: import("@playwright/test").Route) => {
    if (route.request().method() === method) await route.fulfill(down);
    else await route.continue();
  };

  setReply(ADDREPLY);
  await sendInstruction(page, ADD1);
  const add = addGroup(page);
  await expect(add).toBeVisible();
  await page.route("**/api/admin/certifications/**", failing("POST"));
  await btn(add, "Approve").click();
  await expect(logOf(page)).toContainText(MSG.notSaved);
  expect((await entriesOf(request)).length).toBe(1);
  await expect(btn(add, "Approve")).toBeEnabled();
  await page.unrouteAll();
  await btn(add, "Approve").click();
  await expect(logOf(page)).toContainText(MSG.added);
  expect((await entriesOf(request)).length).toBe(2);

  setReply(EDITREPLY);
  await sendInstruction(page, EDIT1);
  const edit = editGroup(page);
  await expect(edit).toBeVisible();
  await page.route("**/api/admin/certifications/**", failing("PUT"));
  await btn(edit, "Approve").click();
  await expect(logOf(page)).toContainText(MSG.notSaved);
  await expect(btn(edit, "Approve")).toBeEnabled();
  expect((await entriesOf(request))[0].content.url).toBe("https://example.com/old");
  await page.unrouteAll();
  await btn(edit, "Approve").click();
  await expect(logOf(page)).toContainText(MSG.saved);
  expect((await entriesOf(request))[0].content.url).toBe("https://example.com/new");

  setReply({ kind: "cert-delete", target: "AWS Solutions Architect" });
  await sendInstruction(page, "Delete my AWS Solutions Architect cert");
  const del = delGroup(page);
  await expect(del).toBeVisible();
  await btn(del, "Approve").click();
  const confirm = sub(del, "Confirm deletion");
  await page.route("**/api/admin/certifications/**", failing("DELETE"));
  await btn(confirm, "Confirm delete").click();
  await expect(logOf(page)).toContainText(MSG.notDeleted);
  expect((await entriesOf(request)).length).toBe(2);
  await expect(btn(confirm, "Confirm delete")).toBeEnabled();
  await page.unrouteAll();
  await btn(confirm, "Confirm delete").click();
  await expect(logOf(page)).toContainText(MSG.deleted);
  expect((await entriesOf(request)).length).toBe(1);
  await close();
});

test("E2E-30: a double press of Approve saves once", async ({ browser, request }) => {
  await C1(request);
  setReply(ADDREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, ADD1);
  const group = addGroup(page);
  await expect(group).toBeVisible();
  await page.route("**/api/admin/certifications/", async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await btn(group, "Approve").dblclick();
  await expect(group).toContainText("Saved");
  expect(requests.filter((r) => r.method === "POST" && r.path === CERTS).length).toBe(1);
  await expect(logOf(page).getByText(MSG.added, { exact: true })).toHaveCount(1);
  expect((await entriesOf(request)).length).toBe(2);
  await close();
});

test("E2E-31: the chat and its cards are not stored in the browser", async ({ browser, request }) => {
  await C1(request);
  setReply(ADDREPLY);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, ADD1);
  await expect(addGroup(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(addGroup(page)).toHaveCount(0);
  await expect(page.getByText(ADD1)).toHaveCount(0);
  const stored = await page.evaluate(() => {
    const all: string[] = [];
    for (const s of [window.localStorage, window.sessionStorage]) {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i) ?? "";
        all.push(k, s.getItem(k) ?? "");
      }
    }
    return all;
  });
  for (const v of stored) {
    expect(v.toLowerCase()).not.toContain("assistant");
    expect(v).not.toContain("AWS Solutions Architect");
  }
  expect((await entriesOf(request)).map((e) => e.content.name)).toEqual(["AWS Cloud Practitioner"]);
  await close();
});

test("E2E-32: the cards fit a 375 px screen", async ({ browser, request }) => {
  const a = "a".repeat(60);
  await seedCert(request, { name: a, icon: "/" + "b".repeat(80), url: "https://example.com/" + "c".repeat(80) }, 0);
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  const fits = async (scope: Locator, names: string[]): Promise<void> => {
    for (const n of names) {
      const box = await btn(scope, n).boundingBox();
      expect(box, n).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  };
  const newLink = "https://example.com/" + "d".repeat(80);
  setReply({ kind: "cert-edit", target: a, set: { link: newLink } });
  await sendInstruction(page, "change the link of " + a + " to " + newLink);
  const edit = editGroup(page);
  await expect(edit).toBeVisible();
  await edit.scrollIntoViewIfNeeded();
  await fits(edit, ["Approve", "Reject"]);
  setReply({ kind: "cert-delete", target: a });
  await sendInstruction(page, "delete " + a);
  const del = delGroup(page);
  await expect(del).toBeVisible();
  await fits(del, ["Approve", "Reject"]);
  await btn(del, "Approve").click();
  const confirm = sub(del, "Confirm deletion");
  await expect(confirm).toBeVisible();
  await confirm.scrollIntoViewIfNeeded();
  await fits(confirm, ["Confirm delete", "Cancel"]);
  setReply({ kind: "cert-add", name: a, link: null, badge: null, leftOut: [] });
  await sendInstruction(page, "add " + a);
  const add = addGroup(page);
  await expect(add).toBeVisible();
  await add.scrollIntoViewIfNeeded();
  await fits(add, ["Approve", "Reject"]);
  await close();
});

test("E2E-33: a duplicate name is shown and does not block Approve", async ({ browser, request }) => {
  await C1(request);
  setReply({ kind: "cert-add", name: "aws cloud practitioner", link: "https://example.com/x", badge: "/x.png", leftOut: [] });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "add aws cloud practitioner, link https://example.com/x, badge /x.png");
  const group = addGroup(page);
  await expect(group).toBeVisible();
  await expect(group).toContainText('A certification named "aws cloud practitioner" is already in the list.');
  await expect(btn(group, "Approve")).toBeEnabled();
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(MSG.added);
  expect((await entriesOf(request)).map((e) => e.content.name)).toEqual(["AWS Cloud Practitioner", "aws cloud practitioner"]);
  await close();
});

test("E2E-34: the standing documents name the certification kinds", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  const row = claude.split("\n").find((l) => l.startsWith("| `/api/admin/assistant/`")) ?? "";
  expect(row).not.toBe("");
  for (const phrase of ["change one named task", "delete one named task", "add, change or delete one named certification"]) expect(row).toContain(phrase);
  const para = claude.split("\n").find((l) => l.startsWith("The Overview assistant")) ?? "";
  expect(para).not.toBe("");
  expect(para).toContain("to find the task by its title");
  expect(para).toContain("no task, column or note");
  expect(para).toContain("Certifications list");
  expect(claude).toContain("claude-sonnet-5-5");
  expect(claude).toContain("claude-haiku-5-5");
  expect(read("Reference.md").split("\n").some((l) => l.includes("AssistantListCards"))).toBe(true);
});

test("E2E-35: [guard] the certification assistant files stay isolated", async () => {
  const root = process.cwd();
  const tracked = execFileSync("git", ["ls-files", "src"], { cwd: root, encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f));
  const files = new Set(tracked);
  const NEW = [
    "src/lib/admin/assistantLists.ts",
    "src/lib/admin/assistantListSections.ts",
    "src/lib/admin/assistantListApprove.ts",
    "src/app/components/admin/AssistantListCards.tsx",
  ];
  for (const f of NEW) files.add(f);
  const text = new Map<string, string>();
  for (const f of files) if (fs.existsSync(path.join(root, f))) text.set(f, fs.readFileSync(path.join(root, f), "utf8"));
  const having = (needle: string): string[] => [...text.entries()].filter(([, t]) => t.includes(needle)).map(([f]) => f).sort();
  for (const gone of ["src/lib/admin/assistantCert.ts", "src/lib/admin/assistantCertApprove.ts", "src/app/components/admin/AssistantCertCards.tsx"]) {
    expect(fs.existsSync(path.join(root, gone)), gone + " is gone").toBe(false);
  }
  expect(having('@/lib/admin/assistantCert"')).toEqual([]);
  expect(having('@/lib/admin/assistantCertApprove"')).toEqual([]);
  expect(having('./AssistantCertCards"')).toEqual([]);
  for (const f of NEW) {
    const t = text.get(f) ?? "";
    expect(t, f + " exists").not.toBe("");
    expect(/anthropic/i.test(t), f + " anthropic").toBe(false);
    for (const banned of ["ANTHROPIC_API_KEY", "claude-sonnet-5-5", "console."]) expect(t.includes(banned), f + " " + banned).toBe(false);
  }
  for (const f of ["src/lib/admin/assistantLists.ts", "src/lib/admin/assistantListSections.ts"]) {
    for (const i of (text.get(f) ?? "").match(/from\s+"[^"]+"/g) ?? []) {
      expect(i).not.toContain("lib/server");
      expect(i).not.toContain('lib/admin/assistant"');
      expect(i).not.toContain('lib/admin/assistantEdit"');
    }
  }
  const outside = [...text.entries()]
    .filter(([f, t]) => f.startsWith("src/app/") && !f.startsWith("src/app/api/admin/") && !f.startsWith("src/app/bright-warm-greenhouse/") && !f.startsWith("src/app/components/admin/") && (t.includes("assistantList") || t.includes("assistantText")))
    .map(([f]) => f);
  expect(outside).toEqual([]);
  expect(having("claude-sonnet-5-5")).toEqual(["src/lib/server/answer.ts"]);
});
