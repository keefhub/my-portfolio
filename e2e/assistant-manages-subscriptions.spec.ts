import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SEARCH_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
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
  setClock("2026-12-12T02:00:00.000Z");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  if (SEARCH_DIR !== "") fs.mkdirSync(SEARCH_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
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

// ---- fixtures (Decision 20) ----
type Values = { name: string; price: number; currency: string; period: string; day: number; month: number | null };
const NET: Values = { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null };
const KIDS: Values = { name: "Netflix Kids", price: 9.9, currency: "SGD", period: "monthly", day: 20, month: null };
const OLDMAG: Values = { name: "Old Magazine", price: 24, currency: "USD", period: "yearly", day: 3, month: 5 };
const N1 = "Add Netflix, SGD 15.90 a month, renews on the 14th";
const ADDREPLY = { kind: "sub-add", name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null, leftOut: [] };
const N2 = "Netflix is now 18.50";
const EDITREPLY = { kind: "sub-edit", target: "Netflix", set: { price: 18.5 }, leftOut: [] };
const D1 = "I cancelled Old Magazine, delete it";
const DELREPLY = { kind: "sub-delete", target: "Old Magazine" };
const UNCLEAR = "The assistant could not prepare a subscription change from that. Nothing was changed. Try rewording it.";
const NOTHING = "That would not change the subscription. Nothing was changed.";
const CANNOT =
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, and add, change or delete a subscription.";
const MANY = "The assistant handles one subscription at a time. Ask for one, then ask for the next. Nothing was changed.";
const msg = (reason: string, text: string) => ({ kind: "message", reason, text });

async function seedSub(request: APIRequestContext, values: Values): Promise<string> {
  const r = await ownerSend(request, "POST", SUBS, values);
  expect(r.status, "seed status").toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
async function listSubs(request: APIRequestContext): Promise<unknown[]> {
  const r = await ownerSend(request, "GET", SUBS);
  return (r.json as { subscriptions: unknown[] }).subscriptions;
}
const kindOf = (r: Reply): string => (r.json as { kind: string }).kind;

test.beforeEach(() => reset());

test("E2E-01 [guard]: the subscription instruction is refused before anything is sent when not the owner", async ({ request }) => {
  setReply(ADDREPLY);
  const none = await send(request, null, "POST", ROUTE, { instruction: N1 });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: N1 });
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(received()).toHaveLength(0);
});

test("E2E-02: an add instruction gives a read-only sub-add proposal", async ({ request }) => {
  setReply(ADDREPLY);
  const r = await ownerPost(request, N1);
  expect(r.status).toBe(200);
  expect(r.headers["cache-control"]).toContain("no-store");
  expect(r.json).toEqual({
    kind: "sub-add",
    proposal: { content: { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null }, problems: {}, duplicate: false, note: null },
  });
  expect(await listSubs(request)).toHaveLength(0);
});

test("E2E-03: only the typed instruction and the date reach the answer service, never a stored subscription", async ({ request }) => {
  const idq = await seedSub(request, { name: "Quentin zeppelin plan", price: 77.77, currency: "EUR", period: "yearly", day: 9, month: 11 });
  setReply({ kind: "sub-edit", target: "zeppelin", set: { price: 80 }, leftOut: [] });
  const r = await ownerPost(request, "zeppelin is now 80");
  const got = received();
  expect(got).toHaveLength(1);
  const sent = JSON.stringify(got[0].body);
  expect(sent).toContain("zeppelin is now 80");
  expect(sent).toContain("2026-12-12");
  for (const bad of ["Quentin", "77.77", "EUR", idq]) expect(sent).not.toContain(bad);
  expect(kindOf(r)).toBe("sub-edit");
  expect((r.json as { edit: { entryId: string } }).edit.entryId).toBe(idq);
});

test("E2E-04: a value the section would refuse is marked on the proposal and nothing is saved", async ({ request }) => {
  const rows: { instruction: string; p: unknown; c: unknown; t: unknown; d: unknown; problems: Record<string, string> }[] = [
    { instruction: "Add Hulu, CHF 10 a month, renews on the 5th", p: 10, c: "CHF", t: "monthly", d: 5, problems: { currency: "Choose a currency from the list." } },
    { instruction: "Add Hulu, SGD 10 weekly, renews on the 5th", p: 10, c: "SGD", t: "weekly", d: 5, problems: { period: "Choose Monthly or Yearly." } },
    { instruction: "Add Hulu, SGD -10 a month, renews on the 5th", p: -10, c: "SGD", t: "monthly", d: 5, problems: { price: "The price cannot be negative." } },
    { instruction: "Add Hulu, SGD 10 a month, renews on the 40th", p: 10, c: "SGD", t: "monthly", d: 40, problems: { day: "The renewal day must be a whole number from 1 to 31." } },
  ];
  for (const row of rows) {
    setReply({ kind: "sub-add", name: "Hulu", price: row.p, currency: row.c, period: row.t, day: row.d, month: null, leftOut: [] });
    const r = await ownerPost(request, row.instruction);
    expect(r.status, row.instruction).toBe(200);
    expect(kindOf(r), row.instruction).toBe("sub-add");
    const proposal = (r.json as { proposal: { content: unknown; problems: unknown } }).proposal;
    expect(proposal.content, row.instruction).toEqual({ name: "Hulu", price: row.p, currency: row.c, period: row.t, day: row.d, month: null });
    expect(proposal.problems, row.instruction).toEqual(row.problems);
    expect(await listSubs(request)).toHaveLength(0);
  }
});

test("E2E-05: a missing value is marked, never guessed", async ({ request }) => {
  const hundred = "a".repeat(101);
  const rows: { instruction: string; reply: Record<string, unknown>; problems: Record<string, string>; content?: unknown }[] = [
    { instruction: "Add Hulu, SGD 10 a month", reply: { name: "Hulu", price: 10, currency: "SGD", period: "monthly", day: null, month: null }, problems: { day: "The renewal day must be a whole number from 1 to 31." } },
    { instruction: "Add Hulu, 10 a month, renews on the 5th", reply: { name: "Hulu", price: 10, currency: null, period: "monthly", day: 5, month: null }, problems: { currency: "Choose a currency from the list." } },
    { instruction: "Add Hulu, SGD 10, renews on the 5th", reply: { name: "Hulu", price: 10, currency: "SGD", period: null, day: 5, month: null }, problems: { period: "Choose Monthly or Yearly." } },
    { instruction: "Add Hulu, SGD 10 a year, renews on the 5th", reply: { name: "Hulu", price: 10, currency: "SGD", period: "yearly", day: 5, month: null }, problems: { month: "Choose the month of the renewal." } },
    { instruction: "Add Hulu, SGD 10 a month, renews on the 5th of March", reply: { name: "Hulu", price: 10, currency: "SGD", period: "monthly", day: 5, month: 3 }, problems: { month: "A monthly subscription has no renewal month." } },
    {
      instruction: "Add Hulu",
      reply: { name: "Hulu", price: null, currency: null, period: null, day: null, month: null },
      problems: {
        price: "Enter a price, for example 15.90.",
        currency: "Choose a currency from the list.",
        period: "Choose Monthly or Yearly.",
        day: "The renewal day must be a whole number from 1 to 31.",
      },
    },
    { instruction: "Add " + hundred + ", SGD 10 a month, renews on the 5th", reply: { name: hundred, price: 10, currency: "SGD", period: "monthly", day: 5, month: null }, problems: { name: "A name can have at most 100 characters." } },
    {
      instruction: "Add Hulu, SGD 120 a year, renews on 5 March",
      reply: { name: "Hulu", price: 120, currency: "SGD", period: "yearly", day: 5, month: 3 },
      problems: {},
      content: { name: "Hulu", price: 120, currency: "SGD", period: "yearly", day: 5, month: 3 },
    },
  ];
  for (const [i, row] of rows.entries()) {
    setReply({ kind: "sub-add", ...row.reply, leftOut: [] });
    const r = await ownerPost(request, row.instruction);
    expect(kindOf(r), "row " + (i + 1)).toBe("sub-add");
    const proposal = (r.json as { proposal: { content: unknown; problems: unknown } }).proposal;
    expect(proposal.problems, "row " + (i + 1)).toEqual(row.problems);
    if (row.content !== undefined) expect(proposal.content, "row " + (i + 1)).toEqual(row.content);
    expect(await listSubs(request), "row " + (i + 1)).toHaveLength(0);
  }
});

test("E2E-06: a reply that is not what the owner typed or is malformed is unclear", async ({ request }) => {
  await seedSub(request, NET);
  const rows: { instruction: string; reply: unknown }[] = [
    { instruction: N1, reply: { ...ADDREPLY, name: "Disney" } },
    { instruction: N1, reply: { ...ADDREPLY, price: 25 } },
    { instruction: N1, reply: { ...ADDREPLY, currency: "USD" } },
    { instruction: N1, reply: { ...ADDREPLY, period: "yearly" } },
    { instruction: N1, reply: { ...ADDREPLY, day: 15 } },
    { instruction: N1, reply: { ...ADDREPLY, month: 7 } },
    { instruction: N1, reply: { ...ADDREPLY, name: "Netflix \u{1F680}" } },
    { instruction: N1, reply: { ...ADDREPLY, price: "15.90" } },
    { instruction: N1, reply: { ...ADDREPLY, day: "14" } },
    { instruction: N1, reply: { ...ADDREPLY, name: null } },
    { instruction: N1, reply: { ...ADDREPLY, leftOut: ["a", "b", "c", "d", "e", "f"] } },
    { instruction: N1, reply: { ...ADDREPLY, leftOut: ["my phone number"] } },
    { instruction: N1, reply: '{"kind":"sub-add","name":"Netflix","pri' },
    { instruction: N2, reply: { kind: "sub-edit", target: "Netflix", set: { price: null }, leftOut: [] } },
    { instruction: N2, reply: { kind: "sub-edit", target: "Disney", set: { price: 18.5 }, leftOut: [] } },
  ];
  for (const [i, row] of rows.entries()) {
    setReply(row.reply);
    const r = await ownerPost(request, row.instruction);
    expect(r.json, "row " + i).toEqual(msg("unclear", UNCLEAR));
    expect(await listSubs(request), "row " + i).toHaveLength(1);
  }
  setReply({ ...ADDREPLY, id: "x", published: true });
  const extra = await ownerPost(request, N1);
  expect(kindOf(extra)).toBe("sub-add");
  expect((extra.json as { proposal: { content: unknown } }).proposal.content).toEqual(NET);
  setReply({ kind: "sub-add", name: "Café ™ Plus", price: 5, currency: "SGD", period: "monthly", day: 2, month: null, leftOut: [] });
  const cafe = await ownerPost(request, "Add Café ™ Plus, SGD 5 a month, renews on the 2nd");
  expect(kindOf(cafe)).toBe("sub-add");
  expect((cafe.json as { proposal: { content: { name: string } } }).proposal.content.name).toBe("Café ™ Plus");
});

test("E2E-07: a change instruction gives a sub-edit proposal and changes nothing", async ({ request }) => {
  const id1 = await seedSub(request, NET);
  setReply(EDITREPLY);
  const r = await ownerPost(request, N2);
  expect(r.json).toEqual({
    kind: "sub-edit",
    edit: { entryId: id1, before: NET, after: { name: "Netflix", price: 18.5, currency: "SGD", period: "monthly", day: 14, month: null }, problems: {}, note: null },
  });
  expect(await listSubs(request)).toEqual([{ id: id1, ...NET }]);
});

test("E2E-08: set keys replace fields in code and the rest keeps its stored value", async ({ request }) => {
  const id1 = await seedSub(request, NET);
  const rows: { instruction: string; set: Record<string, unknown>; after: Values; problems: Record<string, string> }[] = [
    { instruction: "rename Netflix to Netflix Plus and make it USD 20", set: { name: "Netflix Plus", currency: "USD", price: 20 }, after: { ...NET, name: "Netflix Plus", currency: "USD", price: 20 }, problems: {} },
    { instruction: "Netflix renews on the 20th", set: { day: 20 }, after: { ...NET, day: 20 }, problems: {} },
    { instruction: "Netflix is now yearly, renews 14 March", set: { period: "yearly", month: 3 }, after: { ...NET, period: "yearly", month: 3 }, problems: {} },
    { instruction: "Netflix is now yearly", set: { period: "yearly" }, after: { ...NET, period: "yearly", month: null }, problems: { month: "Choose the month of the renewal." } },
    { instruction: "Netflix renews on the 40th", set: { day: 40 }, after: { ...NET, day: 40 }, problems: { day: "The renewal day must be a whole number from 1 to 31." } },
  ];
  for (const row of rows) {
    setReply({ kind: "sub-edit", target: "Netflix", set: row.set, leftOut: [] });
    const r = await ownerPost(request, row.instruction);
    expect(kindOf(r), row.instruction).toBe("sub-edit");
    const edit = (r.json as { edit: { entryId: string; before: unknown; after: unknown; problems: unknown } }).edit;
    expect(edit.entryId, row.instruction).toBe(id1);
    expect(edit.before, row.instruction).toEqual(NET);
    expect(edit.after, row.instruction).toEqual(row.after);
    expect(edit.problems, row.instruction).toEqual(row.problems);
    expect(await listSubs(request), row.instruction).toEqual([{ id: id1, ...NET }]);
  }
});

test("E2E-09: the named subscription is found, or the owner is asked, and nothing changes", async ({ request }) => {
  const entryOf = (r: Reply): string => {
    const j = r.json as { edit?: { entryId: string }; deletion?: { entryId: string } };
    return (j.edit ?? j.deletion)!.entryId;
  };
  // (a)
  const a1 = await seedSub(request, NET);
  const a2 = await seedSub(request, KIDS);
  const unchanged = await listSubs(request);
  setReply({ kind: "sub-delete", target: "Netflix" });
  expect((await ownerPost(request, "Delete my Netflix")).json).toEqual(
    msg("ambiguous", 'Which subscription do you mean: "Netflix" or "Netflix Kids"? Nothing was changed.'),
  );
  // (b) exact name wins for a change
  setReply(EDITREPLY);
  expect(entryOf(await ownerPost(request, N2))).toBe(a1);
  // (c)
  setReply({ kind: "sub-edit", target: "Netflix Kids", set: { price: 10 }, leftOut: [] });
  expect(entryOf(await ownerPost(request, "Netflix Kids is now 10"))).toBe(a2);
  expect(await listSubs(request)).toEqual(unchanged);

  // (d) capitals do not matter
  reset();
  const d1 = await seedSub(request, NET);
  setReply({ kind: "sub-delete", target: "NETFLIX" });
  const d = await ownerPost(request, "delete NETFLIX please");
  expect(kindOf(d)).toBe("sub-delete");
  expect(entryOf(d)).toBe(d1);
  // (e)
  setReply({ kind: "sub-delete", target: "Hulu" });
  expect((await ownerPost(request, "delete Hulu")).json).toEqual(msg("not-found", 'No subscription matching "Hulu" was found. Nothing was changed.'));
  // (g)
  setReply({ kind: "sub-edit", target: "Netflix", set: {}, leftOut: [] });
  expect((await ownerPost(request, "change Netflix")).json).toEqual(msg("nothing", NOTHING));
  // (h)
  setReply({ kind: "sub-edit", target: "Netflix", set: { price: 15.9 }, leftOut: [] });
  expect((await ownerPost(request, "Netflix is now 15.90")).json).toEqual(msg("nothing", NOTHING));
  expect(await listSubs(request)).toEqual([{ id: d1, ...NET }]);

  // (f)
  reset();
  setReply({ kind: "sub-delete", target: "Netflix" });
  expect((await ownerPost(request, "delete Netflix")).json).toEqual(msg("not-found", 'No subscription matching "Netflix" was found. Nothing was changed.'));
  expect(await listSubs(request)).toHaveLength(0);

  // (i) two of the same name
  reset();
  await seedSub(request, NET);
  await seedSub(request, { ...NET, price: 9, day: 3 });
  const before = await listSubs(request);
  setReply({ kind: "sub-delete", target: "Netflix" });
  expect((await ownerPost(request, "delete Netflix")).json).toEqual(
    msg("ambiguous", 'Which subscription do you mean: "Netflix (SGD 15.90, Monthly)" or "Netflix (SGD 9.00, Monthly)"? Nothing was changed.'),
  );
  expect(await listSubs(request)).toEqual(before);
});

test("E2E-10: a delete instruction gives a sub-delete proposal and deletes nothing", async ({ request }) => {
  const idold = await seedSub(request, OLDMAG);
  await seedSub(request, NET);
  setReply(DELREPLY);
  const r = await ownerPost(request, D1);
  expect(r.json).toEqual({ kind: "sub-delete", deletion: { entryId: idold, before: OLDMAG } });
  expect(await listSubs(request)).toHaveLength(2);
});

test("E2E-11 [guard]: a failed or unavailable answer service is a 503 and nothing is saved", async ({ request }) => {
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const a = await ownerPost(request, N1);
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "");
  const b = await ownerPost(request, N1);
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  expect(b.status).toBe(503);
  expect(b.json).toEqual({ error: "unavailable" });
  expect(await listSubs(request)).toHaveLength(0);
});

test("E2E-12: other instructions keep their answers and the cannot text names subscriptions", async ({ request }) => {
  setReply({ kind: "cannot" });
  expect((await ownerPost(request, "publish the site")).json).toEqual(msg("cannot", CANNOT));
  setReply({ kind: "sub-many" });
  expect((await ownerPost(request, "add Netflix and Hulu")).json).toEqual(msg("cannot", MANY));
  setReply({ kind: "task", title: "Write notes", description: null, priority: null, points: null, due: null, tags: [], checklist: [], more: false });
  expect(kindOf(await ownerPost(request, "add a task called Write notes"))).toBe("proposal");
  setReply({ kind: "note-add", title: "Subnetting basics", course: "Networking", text: "A /24 has 256 addresses", leftOut: [] });
  expect(kindOf(await ownerPost(request, "add a note called Subnetting basics under course Networking: a /24 has 256 addresses"))).toBe("note-add");
});

test("E2E-13: the route and store only read, the owner check comes first and the texts are in place", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const route = read("src/app/api/admin/assistant/route.ts");
  const store = read("src/lib/server/assistantStore.ts");
  const board = read("src/lib/server/assistantBoard.ts");
  const answer = read("src/lib/server/answer.ts");
  expect(route).toContain("export async function POST");
  for (const verb of ["GET", "PUT", "PATCH", "DELETE"]) expect(route, verb).not.toMatch(new RegExp("export (async )?(function|const) " + verb + "\\b"));
  expect(route.indexOf("refusal(")).toBeGreaterThanOrEqual(0);
  expect(route.indexOf("refusal(")).toBeLessThan(route.indexOf("readBody("));
  for (const [name, text] of [["route", route], ["store", store], ["board", board]] as const) {
    for (const bad of [".add(", ".change(", ".remove(", ".update(", ".insert", "setForTask", "revalidate", "publish", "fetch(", "console."]) {
      expect(text.includes(bad), `${name} contains ${bad}`).toBe(false);
    }
  }
  expect(board.startsWith('import "server-only";')).toBe(true);
  expect(board).toContain("readSubscriptionsForAssistant");
  expect(board).toContain("createSubscriptionService");
  expect(store).toContain("subscriptionKind");
  for (const [name, text] of [["route", route], ["answer", answer]] as const) {
    for (const bad of ["subscriptionStore", "subscriptionSql", "SubscriptionsSection", "subscriptionsClient", "@/lib/admin/subscriptions", "api/admin/subscriptions"]) {
      expect(text.includes(bad), `${name} contains ${bad}`).toBe(false);
    }
  }
  expect(answer).toContain('export const ANSWER_MODEL = "claude-haiku-5-5"');
  expect(answer.split("claude-sonnet-5-5")).toHaveLength(2);
  for (const kind of ["sub-add", "sub-edit", "sub-delete", "sub-many", "note-add", "post-add", "profile-edit", "list-add", "cert-add", "delete"]) {
    expect(answer, kind).toContain('\\"kind\\":\\"' + kind + '\\"');
  }
});

// ---- Step 2: the cards and the saves behind Approve and Confirm delete ----
const PUBLISH = "/api/admin/publish/";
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
  await page.goto("/bright-warm-greenhouse/");
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const sub = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path.split("?")[0]);
const publishes = (requests: Recorded[]): Recorded[] => requests.filter((r) => r.method === "POST" && r.path === PUBLISH);
async function openSubscriptions(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
}
const sectionItem = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: "Subscriptions", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });

async function addCard(browser: Browser) {
  setReply(ADDREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, N1);
  const group = grp(o.page, "Proposed subscription");
  await expect(group).toBeVisible();
  return { ...o, mark, group };
}
async function editCard(browser: Browser, request: APIRequestContext) {
  const id1 = await seedSub(request, NET);
  setReply(EDITREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, N2);
  const group = grp(o.page, "Proposed subscription change");
  await expect(group).toBeVisible();
  return { ...o, mark, group, id1 };
}
async function deleteCard(browser: Browser, request: APIRequestContext) {
  const idold = await seedSub(request, OLDMAG);
  setReply(DELREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, D1);
  const group = grp(o.page, "Proposed subscription deletion");
  await expect(group).toBeVisible();
  return { ...o, mark, group, idold };
}

test("E2E-14: a new subscription shows as a card with every value and saves nothing yet", async ({ browser, request }) => {
  const { requests, close, mark, group } = await addCard(browser);
  await expect(group).toContainText('Add the subscription "Netflix"');
  await expect(group).not.toContainText("Problem:");
  const expected: [string, string][] = [
    ["Name", "Netflix"],
    ["Price", "15.90"],
    ["Currency", "SGD"],
    ["Billing period", "Monthly"],
    ["Renewal day", "14"],
    ["Renewal month", "None"],
  ];
  for (const [name, value] of expected) await expect(sub(group, name)).toContainText(value);
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  expect(await listSubs(request)).toHaveLength(0);
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
  await close();
});

test("E2E-15: Approve saves the subscription through the section's route, once, and never publishes", async ({ browser, request }) => {
  const { page, requests, close, mark, group } = await addCard(browser);
  await btn(group, "Approve").dblclick();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Subscription added.");
  expect(await listSubs(request)).toEqual([{ id: expect.any(String), ...NET }]);
  await openSubscriptions(page);
  const item = sectionItem(page, "Netflix");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("SGD 15.90");
  await expect(item).toContainText("Monthly");
  await expect(item).toContainText("Renews on day 14");
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/", "POST /api/admin/subscriptions/"]);
  expect(publishes(requests.slice(mark))).toEqual([]);
  await close();
});

test("E2E-16: a change shows before and after, Approve saves it and never publishes", async ({ browser, request }) => {
  const { page, requests, close, mark, group, id1 } = await editCard(browser, request);
  await expect(group).toContainText('Change to the subscription "Netflix"');
  await expect(sub(group, "Price")).toContainText("Before: 15.90");
  await expect(sub(group, "Price")).toContainText("After: 18.50");
  await expect(sub(group, "Name")).toContainText("Unchanged: Netflix");
  await expect(sub(group, "Currency")).toContainText("Unchanged: SGD");
  await expect(sub(group, "Billing period")).toContainText("Unchanged: Monthly");
  await expect(sub(group, "Renewal day")).toContainText("Unchanged: 14");
  expect(((await listSubs(request)) as { price: number }[])[0].price).toBe(15.9);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Subscription saved.");
  expect(await listSubs(request)).toEqual([{ id: id1, ...NET, price: 18.5 }]);
  await openSubscriptions(page);
  const item = sectionItem(page, "Netflix");
  await expect(item).toContainText("SGD 18.50");
  await expect(item).toContainText("Monthly");
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/", "PUT /api/admin/subscriptions/"]);
  expect(publishes(requests.slice(mark))).toEqual([]);
  await close();
});

test("E2E-17: Reject changes nothing", async ({ browser, request }) => {
  type Card = { page: Page; requests: Recorded[]; close: () => Promise<void>; mark: number; group: Locator };
  const rows: { name: string; card: () => Promise<Card>; text: string }[] = [
    { name: "add", card: () => addCard(browser), text: "Nothing was saved." },
    { name: "edit", card: () => editCard(browser, request), text: "Nothing was saved." },
    { name: "delete", card: () => deleteCard(browser, request), text: "Nothing was deleted." },
  ];
  for (const row of rows) {
    reset();
    const { page, requests, close, mark, group } = await row.card();
    const before = await listSubs(request);
    await btn(group, "Reject").click();
    await expect(group, row.name).toContainText("Rejected");
    await expect(logOf(page), row.name).toContainText(row.text);
    await expect(btn(group, "Approve"), row.name).toBeDisabled();
    await expect(btn(group, "Reject"), row.name).toBeDisabled();
    expect(await listSubs(request), row.name).toEqual(before);
    expect(writes(requests.slice(mark)), row.name).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
});

test("E2E-18: Delete asks to confirm, a double click deletes once", async ({ browser, request }) => {
  await seedSub(request, NET);
  const { page, requests, close, mark, group } = await deleteCard(browser, request);
  await expect(group).toContainText('Delete the subscription "Old Magazine"');
  for (const v of ["24.00", "USD", "Yearly", "3", "May"]) await expect(group).toContainText(v);
  await btn(group, "Approve").click();
  const confirm = grp(page, "Confirm deletion");
  await expect(confirm).toContainText('Delete "Old Magazine"? This cannot be undone.');
  expect(await listSubs(request)).toHaveLength(2);
  await btn(confirm, "Confirm delete").dblclick();
  await expect(group).toContainText("Deleted");
  await expect(logOf(page)).toContainText("Subscription deleted.");
  const left = (await listSubs(request)) as { name: string }[];
  expect(left).toHaveLength(1);
  expect(left[0].name).toBe("Netflix");
  await openSubscriptions(page);
  await expect(sectionItem(page, "Netflix")).toHaveCount(1);
  await expect(sectionItem(page, "Old Magazine")).toHaveCount(0);
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/", "DELETE /api/admin/subscriptions/"]);
  await close();
});

test("E2E-19: Cancel after Approve deletes nothing", async ({ browser, request }) => {
  await seedSub(request, NET);
  const { page, requests, close, mark, group } = await deleteCard(browser, request);
  await btn(group, "Approve").click();
  await btn(grp(page, "Confirm deletion"), "Cancel").click();
  await expect(group).toContainText("Cancelled");
  await expect(logOf(page)).toContainText("Nothing was deleted.");
  expect(await listSubs(request)).toHaveLength(2);
  const sent = writes(requests.slice(mark));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await openSubscriptions(page);
  await expect(sectionItem(page, "Old Magazine")).toHaveCount(1);
  await expect(sectionItem(page, "Netflix")).toHaveCount(1);
  expect(sent).toEqual(["POST /api/admin/assistant/"]);
  await close();
});

test("E2E-20: two matching subscriptions ask which one and show no card", async ({ browser, request }) => {
  await seedSub(request, NET);
  await seedSub(request, KIDS);
  setReply({ kind: "sub-delete", target: "Netflix" });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "Delete my Netflix");
  await expect(logOf(page)).toContainText('Which subscription do you mean: "Netflix" or "Netflix Kids"? Nothing was changed.');
  await expect(grp(page, "Proposed subscription deletion")).toHaveCount(0);
  expect(await listSubs(request)).toHaveLength(2);
  await close();
});

test("E2E-21: a refused value is marked on its field and Approve is disabled", async ({ browser, request }) => {
  const rows: { instruction: string; p: number; c: string; t: string; d: number; field: string; message: string }[] = [
    { instruction: "Add Hulu, CHF 10 a month, renews on the 5th", p: 10, c: "CHF", t: "monthly", d: 5, field: "Currency", message: "Choose a currency from the list." },
    { instruction: "Add Hulu, SGD 10 weekly, renews on the 5th", p: 10, c: "SGD", t: "weekly", d: 5, field: "Billing period", message: "Choose Monthly or Yearly." },
    { instruction: "Add Hulu, SGD -10 a month, renews on the 5th", p: -10, c: "SGD", t: "monthly", d: 5, field: "Price", message: "The price cannot be negative." },
    { instruction: "Add Hulu, SGD 10 a month, renews on the 40th", p: 10, c: "SGD", t: "monthly", d: 40, field: "Renewal day", message: "The renewal day must be a whole number from 1 to 31." },
  ];
  const fields = ["Name", "Price", "Currency", "Billing period", "Renewal day", "Renewal month"];
  for (const row of rows) {
    reset();
    setReply({ kind: "sub-add", name: "Hulu", price: row.p, currency: row.c, period: row.t, day: row.d, month: null, leftOut: [] });
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    await sendInstruction(page, row.instruction);
    const group = grp(page, "Proposed subscription");
    await expect(group, row.instruction).toBeVisible();
    for (const f of fields) {
      if (f === row.field) await expect(sub(group, f), row.instruction).toContainText("Problem: " + row.message);
      else await expect(sub(group, f), row.instruction).not.toContainText("Problem:");
    }
    await expect(btn(group, "Approve"), row.instruction).toBeDisabled();
    await expect(btn(group, "Reject"), row.instruction).toBeEnabled();
    expect(await listSubs(request)).toHaveLength(0);
    expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
});

test("E2E-22: a subscription that changed or vanished since the proposal is refused", async ({ browser, request }) => {
  const NETPUT = { name: "Netflix", price: 20, currency: "SGD", period: "monthly", day: 14, month: null };
  {
    const { page, requests, close, mark, group, id1 } = await editCard(browser, request);
    expect((await ownerSend(request, "PUT", SUBS + "?id=" + id1, NETPUT)).status).toBe(200);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("The subscription changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.");
    await expect(group).toContainText("Out of date");
    expect(((await listSubs(request)) as { price: number }[])[0].price).toBe(20);
    expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
  reset();
  {
    const { page, requests, close, mark, group, idold } = await deleteCard(browser, request);
    await btn(group, "Approve").click();
    expect((await ownerSend(request, "DELETE", SUBS + "?id=" + idold)).status).toBe(200);
    await btn(grp(page, "Confirm deletion"), "Confirm delete").click();
    await expect(logOf(page)).toContainText('"Old Magazine" no longer exists. Nothing was deleted.');
    await expect(group).toContainText("Out of date");
    expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
    await close();
  }
  reset();
  {
    const { page, close, group, id1 } = await editCard(browser, request);
    expect((await ownerSend(request, "DELETE", SUBS + "?id=" + id1)).status).toBe(200);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText('"Netflix" no longer exists. The change could not be saved and nothing was changed.');
    await expect(group).toContainText("Out of date");
    await close();
  }
  reset();
  {
    const { page, close, group, idold } = await deleteCard(browser, request);
    await btn(group, "Approve").click();
    expect((await ownerSend(request, "PUT", SUBS + "?id=" + idold, { ...OLDMAG, day: 4 })).status).toBe(200);
    await btn(grp(page, "Confirm deletion"), "Confirm delete").click();
    await expect(logOf(page)).toContainText("The subscription changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.");
    await expect(group).toContainText("Out of date");
    const left = (await listSubs(request)) as { name: string; day: number }[];
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ name: "Old Magazine", day: 4 });
    await close();
  }
});

test("E2E-23: approveSubscriptionAdd, approveSubscriptionEdit and confirmSubscriptionDelete decide from a fresh read", async () => {
  type Mod = {
    approveSubscriptionAdd: (c: unknown, s?: unknown) => Promise<unknown>;
    approveSubscriptionEdit: (e: unknown, s?: unknown) => Promise<unknown>;
    confirmSubscriptionDelete: (d: unknown, s?: unknown) => Promise<unknown>;
  };
  const APPROVE_MODULE = "../src/lib/admin/assistantSubscriptionApprove";
  const mod = (await import(APPROVE_MODULE)) as Mod;
  const ID = "11111111-1111-4111-8111-111111111111";
  const edit = { entryId: ID, before: NET, after: { ...NET, price: 18.5 }, problems: {}, note: null };
  const deletion = { entryId: ID, before: NET };
  const gone = (): Error => Object.assign(new Error("gone"), { name: "SubscriptionGone" });
  type Fail = "add" | "change" | "remove" | null;
  const fake = (list: () => Promise<unknown>, fail: Fail = null, failWith: () => Error = () => new Error("x")) => {
    const calls = { list: 0, add: [] as unknown[][], change: [] as unknown[][], remove: [] as unknown[][] };
    const store = {
      list: async () => {
        calls.list += 1;
        return list();
      },
      add: async (...a: unknown[]) => {
        calls.add.push(a);
        if (fail === "add") throw failWith();
        return { id: "abc", ...(a[0] as object) };
      },
      change: async (...a: unknown[]) => {
        calls.change.push(a);
        if (fail === "change") throw failWith();
        return { id: ID, ...(a[1] as object) };
      },
      remove: async (...a: unknown[]) => {
        calls.remove.push(a);
        if (fail === "remove") throw failWith();
      },
    };
    return { store, calls };
  };
  const rec = (v: Partial<Values> = {}) => async () => [{ id: ID, ...NET, ...v }];
  const none = async () => [];
  const AFTER = { name: "Netflix", price: 18.5, currency: "SGD", period: "monthly", day: 14, month: null };

  let f = fake(rec());
  expect(await mod.approveSubscriptionEdit(edit, f.store)).toEqual({ ok: true });
  expect(f.calls.change).toEqual([[ID, AFTER]]);
  f = fake(none);
  expect(await mod.approveSubscriptionEdit(edit, f.store)).toEqual({ ok: false, kind: "gone" });
  expect(f.calls.change).toHaveLength(0);
  f = fake(rec({ price: 20 }));
  expect(await mod.approveSubscriptionEdit(edit, f.store)).toEqual({ ok: false, kind: "changed" });
  expect(f.calls.change).toHaveLength(0);
  f = fake(async () => Promise.reject(new Error("x")));
  expect(await mod.approveSubscriptionEdit(edit, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.change).toHaveLength(0);
  f = fake(rec(), "change", gone);
  expect(await mod.approveSubscriptionEdit(edit, f.store)).toEqual({ ok: false, kind: "gone" });
  expect(f.calls.change).toHaveLength(1);
  f = fake(rec(), "change");
  expect(await mod.approveSubscriptionEdit(edit, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.change).toHaveLength(1);
  f = fake(rec());
  expect(await mod.approveSubscriptionEdit({ ...edit, after: { ...NET, price: -1 } }, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.list).toBe(0);
  expect(f.calls.change).toHaveLength(0);
  f = fake(rec());
  expect(await mod.approveSubscriptionAdd(NET, f.store)).toEqual({ ok: true, id: "abc" });
  expect(f.calls.add).toEqual([[NET]]);
  f = fake(rec());
  expect(await mod.approveSubscriptionAdd({ ...NET, currency: "CHF" }, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.add).toHaveLength(0);
  f = fake(rec(), "add");
  expect(await mod.approveSubscriptionAdd(NET, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.add).toHaveLength(1);
  f = fake(rec());
  expect(await mod.confirmSubscriptionDelete(deletion, f.store)).toEqual({ ok: true });
  expect(f.calls.remove).toEqual([[ID]]);
  f = fake(rec({ day: 15 }));
  expect(await mod.confirmSubscriptionDelete(deletion, f.store)).toEqual({ ok: false, kind: "changed" });
  expect(f.calls.remove).toHaveLength(0);
  f = fake(none);
  expect(await mod.confirmSubscriptionDelete(deletion, f.store)).toEqual({ ok: false, kind: "gone" });
  expect(f.calls.remove).toHaveLength(0);
  f = fake(rec(), "remove");
  expect(await mod.confirmSubscriptionDelete(deletion, f.store)).toEqual({ ok: false, kind: "not-deleted" });
  expect(f.calls.remove).toHaveLength(1);
});

test("E2E-24: a failed save or delete leaves the card pending and can be tried again", async ({ browser, request }) => {
  {
    const { page, close, group } = await addCard(browser);
    let failed = false;
    await page.route("**/api/admin/subscriptions/", async (route) => {
      if (route.request().method() === "POST" && !failed) {
        failed = true;
        await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
      } else await route.continue();
    });
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("The subscription was not saved. Try again.");
    await expect(btn(group, "Approve")).toBeEnabled();
    await expect(group).not.toContainText("Saved");
    expect(await listSubs(request)).toHaveLength(0);
    await btn(group, "Approve").click();
    await expect(group).toContainText("Saved");
    expect(await listSubs(request)).toHaveLength(1);
    await close();
  }
  reset();
  {
    const { page, close, group } = await deleteCard(browser, request);
    await btn(group, "Approve").click();
    const confirm = grp(page, "Confirm deletion");
    let failed = false;
    await page.route("**/api/admin/subscriptions/**", async (route) => {
      if (route.request().method() === "DELETE" && !failed) {
        failed = true;
        await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
      } else await route.continue();
    });
    await btn(confirm, "Confirm delete").click();
    await expect(logOf(page)).toContainText("The subscription was not deleted. Try again.");
    await expect(btn(confirm, "Confirm delete")).toBeEnabled();
    expect(await listSubs(request)).toHaveLength(1);
    await btn(confirm, "Confirm delete").click();
    await expect(group).toContainText("Deleted");
    expect(await listSubs(request)).toHaveLength(0);
    await close();
  }
});

test("E2E-25: a malformed proposal is unavailable and nothing is stored in the browser", async ({ browser, request }) => {
  {
    const { page, close } = await ownerPage(browser);
    await page.route("**/api/admin/assistant/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          kind: "sub-add",
          proposal: { content: { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null }, problems: { price: "x" }, duplicate: false, note: null },
        }),
      }),
    );
    await sendInstruction(page, N1);
    await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
    await expect(grp(page, "Proposed subscription")).toHaveCount(0);
    await close();
  }
  {
    setReply(ADDREPLY);
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, N1);
    await expect(grp(page, "Proposed subscription")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
    await expect(grp(page, "Proposed subscription")).toHaveCount(0);
    const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
    expect(stored).not.toContain("Netflix");
    expect(await listSubs(request)).toHaveLength(0);
    await close();
  }
});

test("E2E-26: a very long change fits a 375 px screen in both themes", async ({ browser, request }) => {
  await seedSub(request, NET);
  const long = "z".repeat(90);
  setReply({ kind: "sub-edit", target: "Netflix", set: { name: long }, leftOut: [] });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, "rename Netflix to " + long);
  const group = grp(page, "Proposed subscription change");
  await expect(group).toBeVisible();
  const check = async (): Promise<void> => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = await group.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    for (const name of ["Approve", "Reject"]) {
      const b = await btn(group, name).boundingBox();
      expect(b!.x + b!.width, name).toBeLessThanOrEqual(375);
    }
  };
  await check();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await check();
  await close();
});

test("E2E-27: a duplicate is flagged on the card and a second subscription is added", async ({ browser, request }) => {
  await seedSub(request, NET);
  setReply(ADDREPLY);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, N1);
  const group = grp(page, "Proposed subscription");
  await expect(group).toContainText('A subscription named "Netflix" already exists. A second one will be added.');
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const list = (await listSubs(request)) as { name: string }[];
  expect(list).toHaveLength(2);
  expect(list.every((s) => s.name === "Netflix")).toBe(true);
  await openSubscriptions(page);
  await expect(sectionItem(page, "Netflix")).toHaveCount(2);
  await close();
});

// ---- Step 3: the standing documents and the isolation ----
test("E2E-28: the standing documents name the subscription change", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  expect(claude).toContain("subscription");
  expect(claude).toContain("assistantSubscriptions");
  expect(claude).toContain("no stored subscription name, price or id is sent to Anthropic");
  const row = claude.split("\n").find((l) => l.startsWith("| `/api/admin/assistant/`")) ?? "";
  expect(row).not.toBe("");
  expect(row).toContain("subscription");
  const line = read("Reference.md").split("\n").find((l) => l.includes("AssistantChat")) ?? "";
  expect(line).not.toBe("");
  for (const name of ["AssistantSubscriptionCards.tsx", "assistantSubscriptions.ts", "assistantSubscriptionApprove.ts"]) {
    expect(line, name).toContain(name);
  }
});

test("E2E-29: [guard] the subscription assistant files stay isolated", async () => {
  const root = process.cwd();
  const text = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir + "/" + entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name)) text.set(rel, fs.readFileSync(path.join(root, rel), "utf8"));
    }
  };
  walk("src");
  const NEW = [
    "src/lib/admin/assistantSubscriptions.ts",
    "src/lib/admin/assistantSubscriptionApprove.ts",
    "src/app/components/admin/AssistantSubscriptionCards.tsx",
  ];
  const importing = (mod: string): string[] => {
    const re = new RegExp("from\\s+[\"'](?:@/lib/admin/|\\./)" + mod + "[\"']");
    return [...text.entries()].filter(([, t]) => re.test(t)).map(([f]) => f).sort();
  };
  expect(importing("assistantSubscriptions")).toEqual([
    "src/app/components/admin/AssistantChat.tsx",
    "src/app/components/admin/AssistantSubscriptionCards.tsx",
    "src/lib/admin/assistantClient.ts",
    "src/lib/admin/assistantSubscriptionApprove.ts",
    "src/lib/server/assistantStore.ts",
  ]);
  expect(importing("assistantSubscriptionApprove")).toEqual(["src/app/components/admin/AssistantSubscriptionCards.tsx"]);
  expect(importing("AssistantSubscriptionCards")).toEqual(["src/app/components/admin/AssistantChat.tsx"]);
  const moduleNames = (f: string): string[] =>
    [
      ...new Set(
        [...(text.get(f) ?? "").matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1].replace(/^(?:@\/lib\/admin\/|\.\/)/, "")),
      ),
    ].sort();
  expect(moduleNames("src/lib/admin/assistantSubscriptions.ts")).toEqual(["assistantText", "subscriptions", "wire"]);
  expect(moduleNames("src/lib/admin/assistantSubscriptionApprove.ts")).toEqual([
    "assistantSubscriptions",
    "subscriptions",
    "subscriptionsClient",
  ]);
  const storeRe = /from\s+["']@\/lib\/server\/subscriptionStore["']/;
  expect([...text.entries()].filter(([, t]) => storeRe.test(t)).map(([f]) => f).sort()).toEqual([
    "src/app/api/admin/subscriptions/route.ts",
    "src/lib/server/assistantBoard.ts",
    "src/lib/server/dailyReminderStore.ts",
  ]);
  for (const f of NEW) {
    const t = text.get(f) ?? "";
    expect(t, f + " exists").not.toBe("");
    expect(/anthropic/i.test(t), f + " provider name").toBe(false);
    expect(t.includes("console."), f + " console").toBe(false);
    expect(t.includes("/api/admin/publish/"), f + " publish").toBe(false);
  }
  const outside = [...text.entries()]
    .filter(
      ([f, t]) =>
        f.startsWith("src/app/") &&
        !f.startsWith("src/app/components/admin/") &&
        !f.startsWith("src/app/api/admin/assistant/") &&
        /assistantSubscriptions|assistantSubscriptionApprove|AssistantSubscriptionCards/.test(t),
    )
    .map(([f]) => f);
  expect(outside).toEqual([]);
});
