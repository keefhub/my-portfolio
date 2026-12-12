import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";
import * as reminder from "../src/lib/admin/dailyReminder";
import type { DueItem, ReminderPayload } from "../src/lib/admin/dailyReminder";
import type { Subscription } from "../src/lib/admin/subscriptions";

type RenewalItem = { name: string; inDays: 0 | 3 };
// The two renewal exports do not exist before the Change; a namespace import keeps the file type-checking until they do.
const { payloadOf } = reminder;
const { renewalsDueOf, reminderPayloadOf } = reminder as unknown as {
  renewalsDueOf: (subscriptions: readonly Subscription[], today: string) => RenewalItem[];
  reminderPayloadOf: (items: readonly DueItem[], renewals: readonly RenewalItem[]) => ReminderPayload | null;
};

test.describe.configure({ mode: "default" });

const BOARD_URL = "/bright-warm-greenhouse/";

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const PUSH_DIR = afterPrefix(process.env.VAPID_PRIVATE_KEY ?? "");
const SECRET = process.env.CRON_SECRET ?? "";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
async function ownerCookie(): Promise<string> {
  const token = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerOf = async (): Promise<Record<string, string>> => ({ cookie: await ownerCookie() });
function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
const writeDbFile = (content: Record<string, unknown>): void => fs.writeFileSync(DB_FILE, JSON.stringify(content));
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
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  content.taskTimeNow = iso;
  writeDbFile(content);
}

type Reply = { status: number; text: string; json: unknown };
async function send(request: APIRequestContext, headers: Record<string, string>, method: string, url: string, data?: unknown): Promise<Reply> {
  const h = { ...headers };
  let body: string | undefined;
  if (data !== undefined) {
    body = JSON.stringify(data);
    h["content-type"] = "application/json";
  }
  const res = await request.fetch(url, { method, headers: h, data: body, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

const DAILY = "/api/admin/reminders/daily/";
const REMINDERS = "/api/admin/reminders/";
const COLUMNS = "/api/admin/tasks/columns/";
const TASKS = "/api/admin/tasks/";
const SUBS = "/api/admin/subscriptions/";
const SUB_A = { endpoint: "https://push.example.test/send/browser-a", expirationTime: null, keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) } };
const SCHEDULER = (): Record<string, string> => ({ authorization: "Bearer " + SECRET });
const CLOCK_12_MAR = "2026-03-12T00:00:00.000Z";

const receivedLines = (): Array<{ endpoint: string; status: number; payload: { title: string; body: string; url: string } }> => {
  const file = path.join(PUSH_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));
};
const pushReset = (): void => {
  fs.rmSync(PUSH_DIR, { recursive: true, force: true });
  fs.mkdirSync(PUSH_DIR, { recursive: true });
};
const marker = (name: string, text: string): void => fs.writeFileSync(path.join(PUSH_DIR, name), text);
const lastSent = (): unknown => readDbFile().reminder_last_sent_on;

async function subscribe(request: APIRequestContext, owner: Record<string, string>): Promise<void> {
  expect((await send(request, owner, "PUT", REMINDERS, SUB_A)).status).toBe(200);
}
async function addSub(request: APIRequestContext, owner: Record<string, string>, name: string, day: number, period: "monthly" | "yearly" = "monthly", month: number | null = null): Promise<string> {
  const reply = await send(request, owner, "POST", SUBS, { name, price: 15.99, currency: "SGD", period, day, month });
  expect(reply.status).toBe(200);
  return (reply.json as { subscription: { id: string } }).subscription.id;
}
async function addTask(request: APIRequestContext, owner: Record<string, string>, title: string, dueDate: string | null): Promise<void> {
  const cols = (await send(request, owner, "GET", COLUMNS)).json as { columns: Array<{ id: string; name: string }> };
  const columnId = cols.columns.find((c) => c.name === "To do")!.id;
  expect((await send(request, owner, "POST", TASKS, { columnId, title, description: "", priority: "medium", dueDate })).status).toBe(200);
}
const runDaily = (request: APIRequestContext): Promise<Reply> => send(request, SCHEDULER(), "GET", DAILY);

test.beforeEach(() => {
  dbReset();
  pushReset();
});
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    for (const k of ["taskFinishNow", "taskTimeNow", "subscriptionsUnreachable", "dailyReminderUnreachable"]) dbUnsetFlag(k);
  }
});

function sub(id: string, name: string, period: "monthly" | "yearly", day: number, month: number | null = null): Subscription {
  return { id, name, price: 15.99, currency: "SGD", period, day, month };
}

test("E2E-12: the renewal rule and the combined notification text", () => {
  const netflix = [sub("s1", "Netflix", "monthly", 15)];
  expect(renewalsDueOf(netflix, "2026-03-12")).toEqual([{ name: "Netflix", inDays: 3 }]);
  expect(renewalsDueOf(netflix, "2026-03-15")).toEqual([{ name: "Netflix", inDays: 0 }]);
  expect(renewalsDueOf(netflix, "2026-03-13")).toEqual([]);
  expect(renewalsDueOf(netflix, "2026-03-16")).toEqual([]);

  expect(
    renewalsDueOf([sub("b", "Bravo", "monthly", 15), sub("a1", "Alpha", "monthly", 12), sub("a2", "Alpha", "monthly", 12)], "2026-03-12"),
  ).toEqual([
    { name: "Alpha", inDays: 0 },
    { name: "Alpha", inDays: 0 },
    { name: "Bravo", inDays: 3 },
  ]);

  expect(renewalsDueOf([sub("d", "Domain", "yearly", 29, 2)], "2027-02-25")).toEqual([{ name: "Domain", inDays: 3 }]);

  const payloads: Array<{ title: string; body: string; url: string } | null> = [];

  const none = reminderPayloadOf([], []);
  expect(none).toBeNull();
  payloads.push(none);

  const hosting = [{ title: "Pay hosting", dueDate: "2026-03-10" }];
  const tasksOnly = reminderPayloadOf(hosting, []);
  expect(tasksOnly).toEqual(payloadOf(hosting));
  expect(tasksOnly).toEqual({ title: "1 task overdue or due today", body: "Pay hosting (due 10 Mar 2026)", url: BOARD_URL });
  payloads.push(tasksOnly);

  const long = reminderPayloadOf([], [{ name: "x".repeat(70), inDays: 0 }]);
  expect(long?.body).toBe("x".repeat(59) + "… renews today");
  payloads.push(long);

  const seven = Array.from({ length: 7 }, (_, i) => ({ title: "T" + (i + 1), dueDate: "2026-03-10" }));
  const both = reminderPayloadOf(seven, [{ name: "Gym", inDays: 0 }]);
  expect(both).toEqual({
    title: "7 tasks overdue or due today and 1 subscription renewing",
    body: [
      "T1 (due 10 Mar 2026)",
      "T2 (due 10 Mar 2026)",
      "T3 (due 10 Mar 2026)",
      "T4 (due 10 Mar 2026)",
      "T5 (due 10 Mar 2026)",
      "and 2 more are due",
      "Gym renews today",
    ].join("\n"),
    url: BOARD_URL,
  });
  payloads.push(both);

  for (const p of payloads) {
    if (p !== null) expect(Object.keys(p)).toEqual(["title", "body", "url"]);
  }
});

test("E2E-01: a renewal in 3 days is sent with its name only", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addSub(request, owner, "Netflix", 15);
  dbSetClock("2026-03-11T16:30:00.000Z");
  const reply = await runDaily(request);
  expect(reply.status).toBe(200);
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].payload).toEqual({ title: "1 subscription renewing", body: "Netflix renews in 3 days", url: BOARD_URL });
  const json = JSON.stringify(lines[0].payload);
  expect(json).not.toContain("15.99");
  expect(json).not.toContain("SGD");
  expect(lastSent()).toBe("2026-03-12");
});

test("E2E-02: only the scheduler's secret runs it and the reply is one word", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addSub(request, owner, "Netflix", 15);
  dbSetClock(CLOCK_12_MAR);
  const scheduled = await runDaily(request);
  expect(scheduled.text).toBe('{"result":"sent"}');
  for (const headers of [{}, owner]) {
    const reply = await send(request, headers, "GET", DAILY);
    expect(reply.status).toBe(401);
    expect(reply.text).not.toContain("Netflix");
    expect(reply.text).not.toContain("15");
  }
  expect(receivedLines()).toHaveLength(1);
});

test("E2E-03: a renewal today is sent as renews today", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addSub(request, owner, "Netflix", 15);
  dbSetClock("2026-03-15T00:00:00.000Z");
  const reply = await runDaily(request);
  expect(reply.json).toEqual({ result: "sent" });
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].payload.title).toBe("1 subscription renewing");
  expect(lines[0].payload.body).toBe("Netflix renews today");
});

test("E2E-04 [guard]: no reminder on any other day", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addSub(request, owner, "Netflix", 15);
  for (const day of ["2026-03-07", "2026-03-11", "2026-03-13", "2026-03-14", "2026-03-16"]) {
    dbSetClock(day + "T00:00:00.000Z");
    const reply = await runDaily(request);
    expect(reply.json, day).toEqual({ result: "nothing-due" });
    expect(receivedLines(), day).toEqual([]);
    expect(lastSent(), day).toBeUndefined();
  }
});

test("E2E-05: renewals only means no task wording", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addTask(request, owner, "Read a book", null);
  await addTask(request, owner, "Plan trip", "2026-03-20");
  await addSub(request, owner, "Gym", 15);
  dbSetClock(CLOCK_12_MAR);
  await runDaily(request);
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].payload.title).toBe("1 subscription renewing");
  expect(lines[0].payload.body).toBe("Gym renews in 3 days");
  expect(JSON.stringify(lines[0].payload)).not.toMatch(/task/i);
});

test("E2E-06: tasks and renewals go out as one notification", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addTask(request, owner, "Pay hosting", "2026-03-10");
  await addSub(request, owner, "Gym", 12);
  await addSub(request, owner, "Netflix", 15);
  dbSetClock(CLOCK_12_MAR);
  await runDaily(request);
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].payload.title).toBe("1 task overdue or due today and 2 subscriptions renewing");
  expect(lines[0].payload.body).toBe("Pay hosting (due 10 Mar 2026)\nGym renews today\nNetflix renews in 3 days");
});

test("E2E-07: a renewals-only day is sent once", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addSub(request, owner, "Gym", 12);
  dbSetClock(CLOCK_12_MAR);
  expect((await runDaily(request)).json).toEqual({ result: "sent" });
  dbSetClock("2026-03-12T15:59:00.000Z");
  expect((await runDaily(request)).json).toEqual({ result: "already-sent" });
  expect(receivedLines()).toHaveLength(1);
  expect(lastSent()).toBe("2026-03-12");
});

test("E2E-08: month-end and yearly renewals are found", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addSub(request, owner, "Cloud storage", 31);
  dbSetClock("2026-04-27T00:00:00.000Z");
  await runDaily(request);
  expect(receivedLines().map((l) => l.payload.body)).toEqual(["Cloud storage renews in 3 days"]);
  dbSetClock("2026-04-30T00:00:00.000Z");
  await runDaily(request);
  expect(receivedLines().map((l) => l.payload.body)).toEqual(["Cloud storage renews in 3 days", "Cloud storage renews today"]);

  dbReset();
  pushReset();
  await subscribe(request, owner);
  await addSub(request, owner, "Domain", 29, "yearly", 2);
  dbSetClock("2027-02-25T00:00:00.000Z");
  await runDaily(request);
  const after = receivedLines();
  expect(after).toHaveLength(1);
  expect(after[0].payload.body).toBe("Domain renews in 3 days");
});

test("E2E-09 [guard]: an unreadable subscriptions list leaves the task part alone", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  await addSub(request, owner, "Gym", 15);
  dbSetFlag("subscriptionsUnreachable");
  dbSetClock(CLOCK_12_MAR);
  const first = await runDaily(request);
  expect(first.json).toEqual({ result: "nothing-due" });
  expect(receivedLines()).toEqual([]);
  expect(lastSent()).toBeUndefined();
  await addTask(request, owner, "Pay hosting", "2026-03-10");
  const second = await runDaily(request);
  expect(second.json).toEqual({ result: "sent" });
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].payload).toEqual({ title: "1 task overdue or due today", body: "Pay hosting (due 10 Mar 2026)", url: BOARD_URL });
  expect(JSON.stringify(lines[0].payload)).not.toContain("Gym");
});

test("E2E-10 [guard]: a changed or deleted subscription is no longer named", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  const gym = await addSub(request, owner, "Gym", 15);
  const spotify = await addSub(request, owner, "Spotify", 15);
  const put = await send(request, owner, "PUT", SUBS + "?id=" + gym, { name: "Gym", price: 15.99, currency: "SGD", period: "monthly", day: 20, month: null });
  expect(put.status).toBe(200);
  expect((await send(request, owner, "DELETE", SUBS + "?id=" + spotify)).status).toBe(200);
  dbSetClock(CLOCK_12_MAR);
  const reply = await runDaily(request);
  expect(reply.json).toEqual({ result: "nothing-due" });
  expect(receivedLines()).toEqual([]);
  expect(lastSent()).toBeUndefined();
});

test("E2E-11: every renewal is named, uncapped, in order, and others are left out", async ({ request }) => {
  const owner = await ownerOf();
  await subscribe(request, owner);
  for (const n of ["Alpha", "Fit & <b>Gym</b>"]) await addSub(request, owner, n, 12);
  for (const n of ["Bravo", "Charlie", "Delta", "Echo", "Foxtrot"]) await addSub(request, owner, n, 15);
  await addSub(request, owner, "Hotel", 13);
  await addSub(request, owner, "Zed", 16);
  dbSetClock(CLOCK_12_MAR);
  await runDaily(request);
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].payload.title).toBe("7 subscriptions renewing");
  expect(lines[0].payload.body).toBe(
    [
      "Alpha renews today",
      "Fit & <b>Gym</b> renews today",
      "Bravo renews in 3 days",
      "Charlie renews in 3 days",
      "Delta renews in 3 days",
      "Echo renews in 3 days",
      "Foxtrot renews in 3 days",
    ].join("\n"),
  );
  const json = JSON.stringify(lines[0].payload);
  for (const w of ["Hotel", "Zed", "more"]) expect(json).not.toContain(w);
});

test("E2E-13: no browser or no sender is answered before anything is recorded", async ({ request }) => {
  const owner = await ownerOf();
  await addSub(request, owner, "Gym", 12);
  dbSetClock(CLOCK_12_MAR);
  const a = await runDaily(request);
  expect(a.json).toEqual({ result: "no-browsers" });
  expect(receivedLines()).toEqual([]);
  expect(lastSent()).toBeUndefined();
  await subscribe(request, owner);
  marker("unset", "");
  const b = await runDaily(request);
  expect(b.json).toEqual({ result: "not-set-up" });
  expect(receivedLines()).toEqual([]);
  expect(lastSent()).toBeUndefined();
});

test("E2E-14: the boundaries hold and the standing docs are amended", async () => {
  const repo = process.cwd();
  const read = (file: string): string => fs.readFileSync(path.join(repo, file), "utf8");
  const res = spawnSync("git", ["grep", "--untracked", "-lF", '@/lib/server/subscriptionStore"', "--", "src"], { cwd: repo, encoding: "utf8" });
  const importers = res.stdout.split("\n").filter((line) => line !== "").sort();
  expect(importers).toEqual(["src/app/api/admin/subscriptions/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/dailyReminderStore.ts"]);
  const vercel = JSON.parse(read("vercel.json")) as { crons?: unknown };
  expect(vercel.crons).toEqual([{ path: "/api/admin/reminders/daily/", schedule: "0 0 * * *" }]);
  expect(read("src/app/api/admin/reminders/daily/route.ts")).not.toContain("subscription");
  expect(fs.readdirSync(path.join(repo, "src/app/api/admin/reminders")).sort()).toEqual(["daily", "route.ts"]);
  expect(fs.readdirSync(path.join(repo, "supabase/migrations")).filter((f) => f.includes("renewal"))).toEqual([]);
  const claude = read("CLAUDE.md");
  expect(claude).toContain("renew in 3 days or today");
  expect(claude).toContain("renewalsDueOf");
  expect(claude).not.toContain("not in global search, Ask, the menu counts, the Overview or a reminder");
  expect(claude).not.toContain("not sent to any outside service and on no public page, feed or sitemap. A change or a delete of a subscription");
  expect(read("Reference.md")).toContain("renewalsDueOf");
});
