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
