import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Loaded by a computed path so the file type-checks before the exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => unknown);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SESSION_COOKIE = "authjs.session-token";
const ROUTE = "/api/admin/assistant/";
const SUBS = "/api/admin/subscriptions/";
const CARDS = "/api/admin/subscriptions/cards/";
const INCOME = "/api/admin/subscriptions/income/";
const SPENDING = "/api/admin/subscriptions/spending/";
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const TODAY = "2027-01-15";

// 15 January 2027, 10:00 in Singapore.
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.writeFileSync(DB_FILE, JSON.stringify({ taskTimeNow: "2027-01-15T02:00:00.000Z", taskFinishNow: "2027-01-15T02:00:00.000Z" }));
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}

async function cookie(): Promise<string> {
  const token = await encode({ token: { ...OWNER }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}

async function send(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { cookie: await cookie() };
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
  return { status: res.status(), json };
}

test("E2E-01: figures are read from words, ranges and vague amounts are told apart", async () => {
  const { readNumber, numberPhrases } = await load("assistantNumbers");
  const values: [string, number][] = [
    ["fifteen", 15],
    ["1.2k", 1200],
    ["5k", 5000],
    ["twenty-one", 21],
    ["5,000", 5000],
    ["S$15", 15],
    ["about fifteen", 15],
  ];
  for (const [words, value] of values) {
    expect(readNumber(words), words).toEqual({ kind: "value", value });
  }
  expect(readNumber("five or six thousand")).toEqual({ kind: "range" });
  expect(readNumber("a few bucks")).toEqual({ kind: "vague" });
  expect(readNumber("sometime")).toBeNull();
  const phrases = numberPhrases("led three people by half") as { text: string; value: number }[];
  expect(phrases.map((phrase) => phrase.value)).toEqual(expect.arrayContaining([3, 0.5]));
});

test("E2E-02: days are read from words, counting from today in Singapore", async () => {
  const { dayOfWords } = await load("assistantDay");
  const cases: [string, string | null][] = [
    ["tomorrow", "2027-01-16"],
    ["yesterday", "2027-01-14"],
    ["in 2 weeks", "2027-01-29"],
    ["friday", "2027-01-22"],
    ["next friday", "2027-01-22"],
    ["last friday", "2027-01-08"],
    ["3 February", "2027-02-03"],
    ["5 December", "2026-12-05"],
    ["30 February 2027", null],
    ["sometime soon", null],
  ];
  for (const [words, day] of cases) {
    expect(dayOfWords(words, TODAY), words).toBe(day);
  }
});

test("E2E-03: months are read from words", async () => {
  const { monthOfWords } = await load("assistantMonth");
  const cases: [string, string | null][] = [
    ["this month", "2027-01"],
    ["last month", "2026-12"],
    ["last March", "2026-03"],
    ["March last year", "2026-03"],
    ["Mar 25", "2025-03"],
    ["since March 2025", "2025-03"],
    ["the other week", null],
    ["March or April", null],
  ];
  for (const [words, month] of cases) {
    expect(monthOfWords(words, TODAY), words).toBe(month);
  }
});

test("E2E-04: short forms and near spellings back a name, other words do not", async () => {
  const { backsName, wordFit } = await load("assistantWordFit");
  const js = backsName("JavaScript", "add js to frontend");
  expect(js).not.toBeNull();
  expect(js).toContain("js");
  const saa = backsName("AWS Certified Solutions Architect - Associate", "passed my aws saa");
  expect(saa).not.toBeNull();
  expect(saa).toContain("saa");
  expect(backsName("Binary search trees", "Binary serch trees")).toBe("serch");
  expect(backsName("Acme Pte Ltd", "acme")).toBeNull();
  expect(backsName("Globex", "delete my Acme job")).toBeNull();
  expect(backsName("Other Name", "add a cert called Quarterly")).toBeNull();
  expect(wordFit("ab", "abc")).toBeNull();
});

test("E2E-06: a question about last month and this month is answered, changing nothing", async ({ request }) => {
  reset();
  const added = await send(request, "POST", CARDS, { name: "DBS Altitude", currency: "SGD" });
  expect(added.status).toBe(200);
  const card = (added.json as { card: { id: string } }).card.id;
  expect((await send(request, "PUT", SPENDING, { source: card, month: "2026-12", amount: 420 })).status).toBe(200);
  expect((await send(request, "PUT", SPENDING, { source: card, month: "2027-01", amount: 100 })).status).toBe(200);
  expect((await send(request, "PUT", INCOME, { amount: 3000, currency: "SGD" })).status).toBe(200);

  const stored = async (): Promise<unknown[]> => {
    const all: unknown[] = [];
    for (const url of [CARDS, `${SPENDING}?year=2026`, `${SPENDING}?year=2027`, INCOME, SUBS]) {
      const reply = await send(request, "GET", url);
      expect(reply.status, url).toBe(200);
      all.push(reply.json);
    }
    return all;
  };
  const before = await stored();

  const ask = async (instruction: string, question: string, source: string | null, month: string) => {
    fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), JSON.stringify({ kind: "sub-question", question, source, month }));
    const reply = await send(request, "POST", ROUTE, { instruction });
    expect(reply.status).toBe(200);
    return reply.json as { kind?: string; reason?: string; text?: string };
  };

  const last = await ask("what did I spend on dbs last month", "card-month", "dbs", "last month");
  expect(last).toMatchObject({ kind: "message", reason: "answer", text: "DBS Altitude, December 2026: SGD 420.00." });
  const left = await ask("what's left over this month", "left-over", null, "this month");
  expect(left).toMatchObject({ kind: "message", reason: "answer", text: "Left over in January 2027: SGD 2,900.00." });

  expect(await stored()).toEqual(before);
});
