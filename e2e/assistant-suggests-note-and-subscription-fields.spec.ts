import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { commonAssistantViolations } from "./support/assistantLayering";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SEARCH_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const NOTES = "/api/admin/study-notes/";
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
const turnPost = async (request: APIRequestContext, instruction: string, turns: { instruction: string; reply: string }[]): Promise<Reply> =>
  send(request, await cookieOf(OWNER), "POST", ROUTE, { instruction, turns });
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);

const RECEIVED = (): string => path.join(ANSWER_DIR, "received.jsonl");
function received(): { body: { messages: { content: string }[] } & Record<string, unknown> }[] {
  if (!fs.existsSync(RECEIVED())) return [];
  return fs
    .readFileSync(RECEIVED(), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { body: { messages: { content: string }[] } & Record<string, unknown> })
    .filter((entry) => entry.body?.model === "claude-sonnet-5-5");
}

type Note = { title: string; course: string; text: string };
const msg = (reason: string, text: string) => ({ kind: "message", reason, text });
async function seedNote(request: APIRequestContext, note: Note): Promise<void> {
  const r = await ownerSend(request, "POST", NOTES, { note });
  expect(r.status, "seed status").toBe(200);
}
async function listNotes(request: APIRequestContext): Promise<unknown[]> {
  const r = await ownerSend(request, "GET", NOTES);
  return (r.json as { notes: unknown[] }).notes;
}

const TEXT1 = "## Address counts\n\n- A /24 has 256 addresses, 254 usable\n- A /30 has 4 addresses, 2 usable";
const INS1 = "add a note under course Networking: a /24 has 256 addresses, 254 usable; a /30 has 4 addresses, 2 usable";
const REPLY1 = { kind: "note-add", title: "Subnet sizes", course: "Networking", text: TEXT1, leftOut: [] };
const OUTLINE = "## Overview\n\n## Key terms\n\n## Worked examples";
const INS2 = "add a note on subnetting under course Networking";
const REPLY2 = { kind: "note-add", title: "Subnetting overview", course: "Networking", text: OUTLINE, leftOut: [] };
const INS3 = "add a note on subnetting";
const REPLY3 = { ...REPLY2, course: null };
const COURSEQ = 'Which course does this note belong to (your notes use "Databases" and "Networking")?';
const COURSEQ0 = "Which course does this note belong to?";
const S1: Note = { title: "Subnetting basics", course: "Networking", text: "A /24 has 256 addresses, 254 of them usable" };
const S2: Note = { title: "Week 3", course: "Networking", text: "Routing basics for week three" };
const S3: Note = { ...S2, course: "Databases" };
const INS4 = "shorter, and call it Subnetting";
const REPLY4 = { kind: "note-add", title: "Subnetting", course: "Networking", text: "## Overview", leftOut: [] };
const UNCLEAR_N = "The assistant could not prepare a note change from that. Nothing was changed. Try rewording it.";

test.beforeEach(() => reset());

test("E2E-01: a new note's typed figures and suggested heading are proposed with the unsaid parts marked", async ({ request }) => {
  setReply(REPLY1);
  const r = await ownerPost(request, INS1);
  expect(r.status).toBe(200);
  expect(r.headers["x-assistant-turn"]).toBeTruthy();
  expect(r.json).toEqual({
    kind: "note-add",
    proposal: { content: { title: "Subnet sizes", course: "Networking", text: TEXT1 }, duplicate: false, note: null, suggested: ["title", "text"] },
  });
  expect(await listNotes(request)).toEqual([]);
  expect(fs.existsSync(path.join(SEARCH_DIR, "received.jsonl"))).toBe(false);
});

test("E2E-02: an outline with no figure is proposed and marked", async ({ request }) => {
  setReply(REPLY2);
  const r = await ownerPost(request, INS2);
  expect(r.json).toEqual({
    kind: "note-add",
    proposal: { content: { title: "Subnetting overview", course: "Networking", text: OUTLINE }, duplicate: false, note: null, suggested: ["title", "text"] },
  });
  expect((r.json as { proposal: { content: { text: string } } }).proposal.content.text).not.toMatch(/\d/);
  expect(await listNotes(request)).toEqual([]);
});

test("E2E-03: a blank course is asked about, naming the courses in use, and never guessed", async ({ request }) => {
  await seedNote(request, S2);
  await seedNote(request, S3);
  setReply(REPLY3);
  const a = await ownerPost(request, INS3);
  expect(a.json).toEqual(msg("ask", COURSEQ));
  expect(await listNotes(request)).toHaveLength(2);
  setReply(REPLY2);
  const b = await turnPost(request, "Networking", [{ instruction: INS3, reply: JSON.stringify(REPLY3) }]);
  expect(b.status).toBe(200);
  const json = b.json as { kind: string; proposal: { content: unknown; suggested: unknown } };
  expect(json.kind).toBe("note-add");
  expect(json.proposal.content).toEqual({ title: "Subnetting overview", course: "Networking", text: OUTLINE });
  expect(json.proposal.suggested).toEqual(["title", "text"]);
  const calls = received();
  const last = calls[calls.length - 1].body;
  expect(last.messages).toHaveLength(3);
  expect(last.messages[2].content.endsWith("Instruction: Networking")).toBe(true);
  expect(await listNotes(request)).toHaveLength(2);
  reset();
  setReply(REPLY3);
  const c = await ownerPost(request, INS3);
  expect(c.json).toEqual(msg("ask", COURSEQ0));
});

test("E2E-04: an adjusted note marks only what the owner did not say", async ({ request }) => {
  setReply(REPLY2);
  await ownerPost(request, INS2);
  setReply(REPLY4);
  const r = await turnPost(request, INS4, [{ instruction: INS2, reply: JSON.stringify(REPLY2) }]);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "note-add",
    proposal: { content: { title: "Subnetting", course: "Networking", text: "## Overview" }, duplicate: false, note: null, suggested: ["text"] },
  });
  expect(await listNotes(request)).toEqual([]);
});

test("E2E-05: figures, addresses, unsaid words, a wrong course or an emoji are refused", async ({ request }) => {
  const rows: Record<string, unknown>[] = [
    { title: "Subnetting in 5 steps" },
    { text: "## 10 rules" },
    { text: "## Overview\n\nSee https://example.com" },
    { text: "## Overview\n\nSubnets split a network" },
    { title: "Subnetting overview \u{1F680}" },
  ];
  for (const [i, o] of rows.entries()) {
    setReply({ ...REPLY2, ...o });
    const r = await ownerPost(request, INS2);
    expect(r.json, "row " + (i + 1)).toEqual(msg("unclear", UNCLEAR_N));
  }
  setReply({ ...REPLY2, course: "Physics" });
  const course = await ownerPost(request, INS2);
  expect(course.json).toEqual(msg("ask", COURSEQ0));
  setReply({ ...REPLY2, text: "## Why masks matter\n\n## Worked examples" });
  const ok = await ownerPost(request, INS2);
  const okJson = ok.json as { kind: string; proposal: { suggested: unknown } };
  expect(okJson.kind).toBe("note-add");
  expect(okJson.proposal.suggested).toEqual(["title", "text"]);

  await seedNote(request, S1);
  const edit = (title: string) => ({ kind: "note-edit", target: "Subnetting basics", targetCourse: null, set: { title }, append: null, leftOut: [] });
  const INSE = "rename Subnetting basics to Basics of subnetting";
  setReply(edit("A brand new name"));
  const bad = await ownerPost(request, INSE);
  expect(bad.json).toEqual(msg("ask", 'What is the title of the note "Subnetting basics"?'));
  setReply(edit("Basics of subnetting"));
  const good = await ownerPost(request, INSE);
  expect((good.json as { kind: string }).kind).toBe("note-edit");
  expect(good.text).not.toContain("suggested");
  expect(await listNotes(request)).toHaveLength(1);
});

test("E2E-06: a title over 200 characters is not a card; 200 is", async ({ request }) => {
  setReply({ ...REPLY2, title: "a".repeat(201) });
  const over = await ownerPost(request, INS2);
  expect(over.json).toEqual(msg("unclear", "The note cannot be saved: Enter a title of 200 characters or fewer. Nothing was saved."));
  setReply({ ...REPLY2, title: "a".repeat(200) });
  const ok = await ownerPost(request, INS2);
  const json = ok.json as { kind: string; proposal: { content: { title: string }; suggested: unknown } };
  expect(json.kind).toBe("note-add");
  expect(json.proposal.content.title).toHaveLength(200);
  expect(json.proposal.suggested).toEqual(["title", "text"]);
  expect(await listNotes(request)).toEqual([]);
});

test("E2E-07: [guard] a signed-out or other caller is refused before anything is sent", async ({ request }) => {
  setReply(REPLY1);
  const none = await send(request, null, "POST", ROUTE, { instruction: INS1 });
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: INS1 });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(fs.existsSync(RECEIVED())).toBe(false);
});

// ---- Step 3: subscriptions ----
type Sub = { name: string; price: number; currency: string; period: string; day: number; month: number | null };
async function seedSub(request: APIRequestContext, values: Sub): Promise<void> {
  const r = await ownerSend(request, "POST", SUBS, values);
  expect(r.status, "seed status").toBe(200);
}
async function listSubs(request: APIRequestContext): Promise<unknown[]> {
  const r = await ownerSend(request, "GET", SUBS);
  return (r.json as { subscriptions: unknown[] }).subscriptions;
}
const subReply = (o: Record<string, unknown>) => ({ kind: "sub-add", name: "Netflix", price: null, currency: null, period: null, day: null, month: null, leftOut: [], ...o });
const subAdd = (content: unknown, suggested?: string[]) => ({
  kind: "list-add",
  section: "subscriptions",
  proposal: { content, problems: {}, duplicates: [], note: null, ...(suggested ? { suggested } : {}) },
});
const SU1 = "add netflix, SGD, monthly, renews on the 14th";
const RS1 = subReply({ currency: "SGD", period: "monthly", day: 14 });
const RS1B = { ...RS1, price: 15.9 };
const NETC = { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null };
const DB1 = "add dropbox, 120 SGD, renews on 3 March";
const RS3 = subReply({ name: "Dropbox", price: 120, currency: "SGD", period: "monthly", day: 3 });
const DB2 = "make it yearly";
const RS3B = { ...RS3, period: "yearly", month: 3 };
const SP1 = "add spotify";
const RS2 = subReply({ name: "Spotify" });
const SP2 = "9.99 SGD, renews on the 5th";
const RS2B = subReply({ name: "Spotify", price: 9.99, currency: "SGD", period: "monthly", day: 5 });
const RS2C = { ...RS2B, period: null };
const SPOTC = { name: "Spotify", price: 9.99, currency: "SGD", period: "monthly", day: 5, month: null };

test("E2E-08: a missing price is asked and the answer gives a marked name", async ({ request }) => {
  setReply(RS1);
  const a = await ownerPost(request, SU1);
  expect(a.json).toEqual(msg("ask", 'What is the price of the subscription "Netflix"?'));
  expect(await listSubs(request)).toEqual([]);
  setReply(RS1B);
  const b = await turnPost(request, "15.90", [{ instruction: SU1, reply: JSON.stringify(RS1) }]);
  expect(b.status).toBe(200);
  expect(b.json).toEqual(subAdd(NETC, ["name"]));
  const calls = received();
  const last = calls[calls.length - 1].body;
  expect(last.messages).toHaveLength(3);
  expect(last.messages[2].content.endsWith("Instruction: 15.90")).toBe(true);
  expect(await listSubs(request)).toEqual([]);
});

test("E2E-09: price, currency and day are asked together; the monthly default is marked", async ({ request }) => {
  setReply(RS2);
  const a = await ownerPost(request, SP1);
  expect(a.json).toEqual(msg("ask", 'What are the price and renewal day of the subscription "Spotify"?'));
  const turns = [{ instruction: SP1, reply: JSON.stringify(RS2) }];
  setReply(RS2B);
  const b = await turnPost(request, SP2, turns);
  expect(b.json).toEqual(subAdd(SPOTC, ["name", "period"]));
  setReply(RS2C);
  const c = await turnPost(request, SP2, turns);
  expect(c.json).toEqual(subAdd(SPOTC, ["name", "period"]));
  expect(await listSubs(request)).toEqual([]);
});

test("E2E-10: a changed period drops the period mark", async ({ request }) => {
  const DB1 = "add dropbox, 120 SGD, renews on 3 March";
  const RS3 = subReply({ name: "Dropbox", price: 120, currency: "SGD", period: "monthly", day: 3 });
  setReply(RS3);
  const a = await ownerPost(request, DB1);
  expect(a.json).toEqual(subAdd({ name: "Dropbox", price: 120, currency: "SGD", period: "monthly", day: 3, month: null }, ["name", "period"]));
  setReply({ ...RS3, period: "yearly", month: 3 });
  const b = await turnPost(request, "make it yearly", [{ instruction: DB1, reply: JSON.stringify(RS3) }]);
  expect(b.json).toEqual(subAdd({ name: "Dropbox", price: 120, currency: "SGD", period: "yearly", day: 3, month: 3 }, ["name"]));
  expect(await listSubs(request)).toEqual([]);
});

test("E2E-11: a yearly plan with no month is asked about the month", async ({ request }) => {
  setReply(subReply({ name: "Hulu", price: 120, currency: "SGD", period: "yearly", day: 5 }));
  const a = await ownerPost(request, "add Hulu, SGD 120 a year, renews on the 5th");
  expect(a.json).toEqual(msg("ask", 'What is the renewal month of the subscription "Hulu"?'));
  setReply(subReply({ name: "Hulu", price: 10, currency: "SGD", period: "monthly", day: 5 }));
  const b = await ownerPost(request, "add Hulu, SGD 10 a month, renews on the 5th");
  expect((b.json as { kind: string }).kind).toBe("list-add");
  expect(b.text).not.toContain("suggested");
  expect(b.text).not.toContain('"ask"');
  expect(await listSubs(request)).toEqual([]);
});

test("E2E-12: the name and period marks follow exact capitals and stated words", async ({ request }) => {
  const net = subReply({ price: 15.9, currency: "SGD", period: "monthly", day: 14 });
  const kids = subReply({ name: "Netflix Kids", price: 9.9, currency: "SGD", period: "monthly", day: 20 });
  const rows: { ins: string; reply: Record<string, unknown>; suggested?: string[] }[] = [
    { ins: "add Netflix, SGD 15.90 a month, renews on the 14th", reply: net },
    { ins: "add netflix, SGD 15.90 a month, renews on the 14th", reply: net, suggested: ["name"] },
    { ins: "add Netflix, SGD 15.90, renews on the 14th", reply: { ...net, period: null }, suggested: ["period"] },
    { ins: "add Netflix, SGD 15.90 per month, renews on the 14th", reply: net },
    { ins: "add Netflix, SGD 120 annually, renews on 14 June", reply: subReply({ price: 120, currency: "SGD", period: "yearly", day: 14, month: 6 }) },
    { ins: "add netflix  kids, SGD 9.90 a month, renews on the 20th", reply: kids, suggested: ["name"] },
    { ins: "add Netflix Kids, SGD 9.90 a month, renews on the 20th", reply: kids },
  ];
  for (const [i, row] of rows.entries()) {
    setReply(row.reply);
    const r = await ownerPost(request, row.ins);
    const j = r.json as { kind: string; proposal: { suggested?: unknown; content: { period: string }; problems: unknown } };
    expect(j.kind, "row " + i + " " + r.text).toBe("list-add");
    if (row.suggested) {
      expect(j.proposal.suggested, "row " + i).toEqual(row.suggested);
      if (i === 2) expect(j.proposal.content.period).toBe("monthly");
    } else {
      expect(r.text, "row " + i).not.toContain("suggested");
    }
    if (i === 4) expect(j.proposal.problems).toEqual({});
  }
  expect(await listSubs(request)).toEqual([]);
});

test("E2E-13: a price, currency, day or month the owner did not type is refused", async ({ request }) => {
  const ofSpotify = (verb: string, facts: string): string => "What " + verb + " the " + facts + ' of the subscription "Spotify"?';
  const rows: { ins: string; reply: Record<string, unknown>; ask?: string }[] = [
    { ins: "add spotify", reply: subReply({ name: "Spotify", price: 9.99 }), ask: ofSpotify("are", "price and renewal day") },
    { ins: "add spotify, 9.99, renews on the 5th", reply: subReply({ name: "Spotify", price: 9.99, currency: "SGD", day: 5 }) },
    { ins: "add spotify, SGD 9.99", reply: subReply({ name: "Spotify", price: 9.99, currency: "SGD", day: 5 }), ask: ofSpotify("is", "renewal day") },
    { ins: "add spotify, SGD 9.99, renews on the 5th", reply: subReply({ name: "Spotify", price: 9.99, currency: "SGD", period: "yearly", day: 5, month: 3 }), ask: ofSpotify("are", "billing period and renewal month") },
    { ins: "add spotify, SGD 9.99 a month, renews on the 5th", reply: subReply({ name: "Disney", price: 9.99, currency: "SGD", period: "monthly", day: 5 }), ask: "What is the name of this subscription?" },
  ];
  for (const [i, row] of rows.entries()) {
    setReply(row.reply);
    const r = await ownerPost(request, row.ins);
    if (row.ask !== undefined) {
      expect(r.json, "row " + (i + 1)).toEqual(msg("ask", row.ask));
    } else {
      expect(r.json, "row " + (i + 1)).toEqual(
        subAdd({ name: "Spotify", price: 9.99, currency: "SGD", period: "monthly", day: 5, month: null }, ["name", "currency", "period"]),
      );
    }
  }
  setReply(subReply({ name: "Spotify", price: 9.99, currency: "SGD", period: "monthly", day: 5 }));
  const ok = await ownerPost(request, "add spotify, SGD 9.99, renews on the 5th");
  const j = ok.json as { kind: string; proposal: { suggested: unknown; content: { period: string } } };
  expect(j.kind).toBe("list-add");
  expect(j.proposal.suggested).toEqual(["name", "period"]);
  expect(j.proposal.content.period).toBe("monthly");
  expect(await listSubs(request)).toEqual([]);
});

test("E2E-14 [guard]: a note or subscription change or delete carries no mark", async ({ request }) => {
  await seedNote(request, S1);
  await seedSub(request, NETC);
  const steps: [string, unknown, string][] = [
    ["in Subnetting basics, add that a /30 has 4 addresses, 2 of them usable", { kind: "note-edit", target: "Subnetting basics", targetCourse: null, set: {}, append: "A /30 has 4 addresses, 2 of them usable", leftOut: [] }, "note-edit"],
    ["delete my note Subnetting basics", { kind: "note-delete", target: "Subnetting basics", targetCourse: null }, "note-delete"],
    ["Netflix is now 18.50", { kind: "sub-edit", target: "Netflix", set: { price: 18.5 }, leftOut: [] }, "list-edit"],
    ["delete Netflix", { kind: "sub-delete", target: "Netflix" }, "list-delete"],
  ];
  for (const [ins, reply, kind] of steps) {
    setReply(reply);
    const r = await ownerPost(request, ins);
    expect((r.json as { kind: string }).kind).toBe(kind);
    expect(r.text).not.toContain("suggested");
  }
  expect(await listNotes(request)).toHaveLength(1);
  expect(await listSubs(request)).toHaveLength(1);
});

test("E2E-15: no stored value, and no Netflix, reaches the model", async ({ request }) => {
  await ownerSend(request, "GET", "/api/admin/tasks/columns/");
  await seedNote(request, { title: "Routing notes", course: "Networking", text: "OSPF uses cost" });
  await seedSub(request, NETC);
  setReply(REPLY2);
  await ownerPost(request, INS2);
  setReply(subReply({ name: "Spotify", price: 9.9, currency: "SGD", period: "monthly", day: 3 }));
  await ownerPost(request, "add spotify, SGD 9.90, monthly, renews on the 3rd");
  setReply(REPLY3);
  const third = await ownerPost(request, INS3);
  const calls = received();
  expect(calls).toHaveLength(3);
  expect(calls[0].body.messages[0].content).toBe(
    "Today (Singapore): Friday 2026-12-11\nBoard tags: none\nColumns: To do, In progress, Done\nSprints: none\nRecent tasks: none\n\nInstruction: add a note on subnetting under course Networking",
  );
  for (const [i, c] of calls.entries()) {
    const text = JSON.stringify(c.body);
    for (const bad of ["Routing notes", "OSPF uses cost", "Netflix", "15.9"]) expect(text, "call " + i + " " + bad).not.toContain(bad);
  }
  expect(JSON.stringify(calls[2].body)).not.toContain("Networking");
  expect(third.json).toEqual(msg("ask", 'Which course does this note belong to (your notes use "Networking")?'));
});

test("E2E-16 [guard]: with the answer service down, nothing is saved", async ({ request }) => {
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const r = await ownerPost(request, INS2);
  expect(r.status).toBe(503);
  expect(r.json).toEqual({ error: "unavailable" });
  expect(await listNotes(request)).toEqual([]);
  expect(await listSubs(request)).toEqual([]);
});

// ---- Step 4: the model is asked, the note card shows the mark, the documents ----
const PANEL = "/bright-warm-greenhouse/";
async function ownerPage(browser: Browser, viewport?: { width: number; height: number }): Promise<{ page: Page; close: () => Promise<void> }> {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const sub = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const marks = (scope: Locator): Locator => scope.getByText("Suggested", { exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const lastSystem = (): string => {
  const calls = received();
  return JSON.stringify(calls[calls.length - 1].body.system);
};
const PROMPT_SUB = ["give the billing period monthly when the owner stated none", "put null for a price, a currency or a renewal day the owner did not give"];

test("E2E-17: a new note card marks the title and text, not the course, and Approve saves it", async ({ browser, request }) => {
  setReply(REPLY1);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, INS1);
  const group = grp(page, "Proposed note");
  await expect(group).toBeVisible();
  await expect(sub(group, "Title")).toContainText("Subnet sizes");
  await expect(sub(group, "Title")).toContainText("Suggested");
  await expect(sub(group, "Text")).toContainText("A /24 has 256 addresses, 254 usable");
  await expect(sub(group, "Text")).toContainText("Suggested");
  await expect(sub(group, "Course")).toContainText("Networking");
  await expect(sub(group, "Course")).not.toContainText("Suggested");
  await expect(marks(group)).toHaveCount(2);
  expect(await listNotes(request)).toEqual([]);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Note saved.");
  const notes = (await listNotes(request)) as { id: string; title: string; course: string }[];
  expect(notes).toHaveLength(1);
  expect(notes[0].title).toBe("Subnet sizes");
  expect(notes[0].course).toBe("Networking");
  const one = await ownerSend(request, "GET", NOTES + "?id=" + encodeURIComponent(notes[0].id));
  expect((one.json as { note: { text: string } }).note.text).toBe(TEXT1);
  await close();
});

test("E2E-18: a blank course is asked about and the answer gives a marked note", async ({ browser, request }) => {
  await seedNote(request, S2);
  await seedNote(request, S3);
  setReply(REPLY3);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, INS3);
  await expect(logOf(page)).toContainText(COURSEQ);
  await expect(grp(page, "Proposed note")).toHaveCount(0);
  setReply(REPLY2);
  await sendInstruction(page, "Networking");
  const group = grp(page, "Proposed note");
  await expect(group).toBeVisible();
  await expect(sub(group, "Course")).toContainText("Networking");
  await expect(sub(group, "Course")).not.toContainText("Suggested");
  await expect(sub(group, "Title")).toContainText("Suggested");
  await expect(sub(group, "Text")).toContainText("Suggested");
  await expect(marks(group)).toHaveCount(2);
  expect(await listNotes(request)).toHaveLength(2);
  await close();
});

test("E2E-19: a missing price is asked, then the card marks only the name", async ({ browser, request }) => {
  setReply(RS1);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, SU1);
  await expect(logOf(page)).toContainText('What is the price of the subscription "Netflix"?');
  await expect(grp(page, "Proposed subscription")).toHaveCount(0);
  setReply(RS1B);
  await sendInstruction(page, "15.90");
  const group = grp(page, "Proposed subscription");
  await expect(group).toBeVisible();
  await expect(sub(group, "Name")).toContainText("Netflix");
  await expect(sub(group, "Name")).toContainText("Suggested");
  for (const [row, value] of [["Price", "15.90"], ["Currency", "SGD"], ["Billing period", "Monthly"], ["Renewal day", "14"]]) {
    await expect(sub(group, row)).toContainText(value);
    await expect(sub(group, row)).not.toContainText("Suggested");
  }
  await expect(marks(group)).toHaveCount(1);
  expect(await listSubs(request)).toEqual([]);
  for (const t of PROMPT_SUB) expect(lastSystem()).toContain(t);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const subs = (await listSubs(request)) as { name: string; price: number; currency: string; period: string; day: number }[];
  expect(subs).toHaveLength(1);
  expect([subs[0].name, subs[0].price, subs[0].currency, subs[0].period, subs[0].day]).toEqual(["Netflix", 15.9, "SGD", "monthly", 14]);
  await close();
});

test("E2E-20: price, currency and day are asked together; the monthly default is marked", async ({ browser, request }) => {
  setReply(RS2);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, SP1);
  await expect(logOf(page)).toContainText('What are the price and renewal day of the subscription "Spotify"?');
  await expect(grp(page, "Proposed subscription")).toHaveCount(0);
  setReply(RS2B);
  await sendInstruction(page, SP2);
  const group = grp(page, "Proposed subscription");
  await expect(group).toBeVisible();
  await expect(sub(group, "Name")).toContainText("Suggested");
  await expect(sub(group, "Billing period")).toContainText("Suggested");
  for (const [row, value] of [["Price", "9.99"], ["Currency", "SGD"], ["Renewal day", "5"]]) {
    await expect(sub(group, row)).toContainText(value);
    await expect(sub(group, row)).not.toContainText("Suggested");
  }
  await expect(marks(group)).toHaveCount(2);
  await expect(btn(group, "Approve")).toBeEnabled();
  expect(await listSubs(request)).toEqual([]);
  for (const t of PROMPT_SUB) expect(lastSystem()).toContain(t);
  await close();
});

test("E2E-21: a monthly default carries no month, and a yearly follow-up drops the period mark", async ({ browser, request }) => {
  setReply(RS3);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, DB1);
  const first = grp(page, "Proposed subscription");
  await expect(first).toHaveCount(1);
  await expect(sub(first, "Billing period")).toContainText("Monthly");
  await expect(sub(first, "Billing period")).toContainText("Suggested");
  await expect(marks(first)).toHaveCount(2);
  await expect(sub(first, "Renewal month")).toContainText("None");
  await expect(sub(first, "Renewal month")).not.toContainText("Problem");
  setReply(RS3B);
  await sendInstruction(page, DB2);
  const all = grp(page, "Proposed subscription");
  await expect(all).toHaveCount(2);
  await expect(all.first()).toContainText("Replaced");
  const last = all.last();
  await expect(sub(last, "Billing period")).toContainText("Yearly");
  await expect(sub(last, "Billing period")).not.toContainText("Suggested");
  await expect(sub(last, "Renewal month")).toContainText("Mar");
  await expect(marks(last)).toHaveCount(1);
  expect(await listSubs(request)).toEqual([]);
  for (const t of PROMPT_SUB) expect(lastSystem()).toContain(t);
  await close();
});

test("E2E-22: marks stay inside a 375 px screen on both cards", async ({ browser }) => {
  setReply({ ...REPLY1, title: "Subnet sizes " + "x".repeat(120) });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, INS1);
  const note = grp(page, "Proposed note");
  await expect(note).toBeVisible();
  setReply({ ...RS3, name: "Dropbox " + "y".repeat(80) });
  await sendInstruction(page, "add dropbox " + "y".repeat(80) + ", 120 SGD, renews on 3 March");
  const subscription = grp(page, "Proposed subscription");
  await expect(subscription).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const card of [note, subscription]) {
    const m = marks(card);
    expect(await m.count()).toBeGreaterThan(0);
    for (const el of await m.all()) {
      const box = await el.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    }
  }
  await close();
});

test("E2E-23: [guard] with the service down nothing is proposed, and a reload shows no card", async ({ browser, request }) => {
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, INS2);
  await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
  await expect(grp(page, "Proposed note")).toHaveCount(0);
  expect(await listNotes(request)).toEqual([]);
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  setReply(REPLY1);
  await sendInstruction(page, INS1);
  await expect(grp(page, "Proposed note")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(grp(page, "Proposed note")).toHaveCount(0);
  expect(await listNotes(request)).toEqual([]);
  await close();
});

test("E2E-24: the model is told what it may write and what to leave null", async ({ request }) => {
  setReply(REPLY1);
  await ownerPost(request, INS1);
  const calls = received();
  expect(calls).toHaveLength(1);
  const system = JSON.stringify(calls[0].body.system);
  for (const t of [
    "write a short title yourself and give the text a simple structure",
    "make the text an outline of headings only",
    "put null for the course and never guess one",
    ...PROMPT_SUB,
    "Never ask about a missing detail",
  ]) {
    expect(system).toContain(t);
  }
  expect(system).not.toContain("with no summary, heading, extra fact");
  expect(calls[0].body.max_tokens).toBe(1536);
});

test("E2E-25: CLAUDE.md and Reference.md describe the suggestions", async () => {
  const claude = fs.readFileSync("CLAUDE.md", "utf8");
  for (const t of [
    "adding a study note (a note's title and the structure of its text",
    "a subscription (the tidied wording of its name and a monthly billing period when none was given)",
    "nothing from a stored note or subscription is sent for these suggestions",
  ]) {
    expect(claude).toContain(t);
  }
  const lines = fs.readFileSync("Reference.md", "utf8").split("\n");
  expect(lines.some((l) => ["AssistantChat", "note", "subscription", "suggested", "suggestDefaults"].every((w) => l.includes(w)))).toBe(true);
});

test("E2E-26: [guard] the word Suggested stays in the card parts and the policy blocks hold", async () => {
  expect(commonAssistantViolations()).toEqual({});
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const holders = walk("src/app/components")
    .filter((f) => /\.(tsx?|css)$/.test(f))
    .filter((f) => fs.readFileSync(f, "utf8").includes("Suggested"))
    .map((f) => f.split(path.sep).join("/"))
    .sort();
  expect(holders).toEqual(["src/app/components/admin/AssistantCardParts.tsx", "src/app/components/admin/panel.module.css"]);
  const suggest = fs.readFileSync("src/lib/admin/assistantSuggest.ts", "utf8");
  expect(suggest).not.toContain("server-only");
  expect(suggest).not.toContain("@/lib/server");
  const blockOf = (name: string): string => {
    const start = suggest.indexOf("  " + name + ": {");
    expect(start, name + " block").toBeGreaterThan(-1);
    const end = suggest.indexOf("\n  },", start);
    return suggest.slice(start, end === -1 ? undefined : end);
  };
  const note = blockOf("note");
  for (const t of ['course: "needed-fact"', 'title: "judgement"', 'text: "judgement"']) expect(note).toContain(t);
  const subs = blockOf("subscriptions");
  for (const t of ['name: "worded"', 'period: "judgement"']) expect(subs).toContain(t);
  for (const k of ["price", "day", "month"]) expect(subs).toContain(k + ': "needed-fact"');
  expect(subs).toContain('currency: "default"');
});

// ---- Step 5: the monthly default applies to an add only ----
const YEARC = { name: "Netflix", price: 120, currency: "SGD", period: "yearly", day: 14, month: 3 };
const HU1 = "add Hulu, SGD 120 a year, renews on the 5th";
const HU2 = "add Hulu, SGD 10 a month, renews on the 5th";
const RS4B = { kind: "sub-add", name: "Hulu", price: 10, currency: "SGD", period: "monthly", day: 5, month: null, leftOut: [] };
const RS4M = { ...RS4B, price: 120 };

test("E2E-27: a change to monthly the owner did not say is refused", async ({ request }) => {
  await seedSub(request, YEARC);
  setReply({ kind: "sub-edit", target: "Netflix", set: { price: 18.5, period: "monthly" }, leftOut: [] });
  const first = await ownerPost(request, "Netflix is now 18.50");
  expect(first.json).toEqual(msg("ask", 'What is the billing period of the subscription "Netflix"?'));
  expect(await listSubs(request)).toEqual([expect.objectContaining(YEARC)]);
  const control = await ownerPost(request, "Netflix is now 18.50 a month");
  const body = control.json as { kind: string; edit: { after: { period: string } } };
  expect(body.kind).toBe("list-edit");
  expect(body.edit.after.period).toBe("monthly");
});

test("E2E-28: an add where the owner said yearly refuses a monthly answer", async ({ request }) => {
  setReply(RS4M);
  const first = await ownerPost(request, HU1);
  expect(first.json).toEqual(msg("ask", 'What is the billing period of the subscription "Hulu"?'));
  expect(await listSubs(request)).toEqual([]);
  setReply(RS4B);
  const control = await ownerPost(request, HU2);
  const body = control.json as { kind: string; proposal: { content: { period: string }; suggested?: string[] } };
  expect(body.kind).toBe("list-add");
  expect(body.proposal.content.period).toBe("monthly");
  expect(body.proposal.suggested ?? []).not.toContain("period");
  expect(await listSubs(request)).toEqual([]);
});
