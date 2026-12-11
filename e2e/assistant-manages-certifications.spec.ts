import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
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
    kind: "cert-add",
    proposal: { content: { name: "AWS Solutions Architect", icon: "/certs/aws.png", url: "https://example.com/aws-sa" }, problems: {}, duplicate: false, note: null },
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
    kind: "cert-edit",
    edit: {
      entryId: id,
      before: CP,
      after: { ...CP, url: "https://example.com/new" },
      problems: {},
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
  expect(r.json).toEqual({ kind: "cert-delete", deletion: { entryId: id, before: CP } });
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
  expect(t1.json.kind).toBe("cert-delete");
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
  expect(t5.json.kind).toBe("cert-delete");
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
    kind: "cert-add",
    proposal: {
      content: { name: "AWS Solutions Architect", icon: "", url: "" },
      problems: { icon: "Enter a badge image path that starts with /", url: "Enter a link that starts with https://" },
      duplicate: false,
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
    expect(p.kind, JSON.stringify(row)).toBe("cert-add");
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
  expect(a.json).toMatchObject({ kind: "cert-add", proposal: { content: { name: "Microsoft® Azure Fundamentals" } } });
  setReply({ kind: "cert-add", name: "Azure Fundamentals™ and Office©", link: null, badge: null, leftOut: [] });
  const b = await ownerPost(request, "add Azure Fundamentals™ and Office©");
  expect(b.json).toMatchObject({ kind: "cert-add", proposal: { content: { name: "Azure Fundamentals™ and Office©" } } });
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
  expect(r.json).toMatchObject({ kind: "cert-edit", edit: { before: { name: "AWS Cloud Practitioner" }, after: { name: "aws cloud practitioner" } } });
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
  expect(board).toContain("readCertifications");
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
    text: "The assistant cannot do that yet. It can add, change or delete a task or a certification.",
  });
  setReply({ kind: "task", title: "Finish the SIT checks", description: null, priority: null, points: null, due: null, tags: [], checklist: [], more: false });
  const t = await ownerPost(request, "add a task to finish the SIT checks");
  expect(t.status).toBe(200);
  expect(t.json).toMatchObject({ kind: "proposal", proposal: { title: "Finish the SIT checks" } });
  expect(await status()).toEqual(before);
});
