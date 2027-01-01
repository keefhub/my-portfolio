import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { WEB_PUSH_LOCK_KEYS } from "./support/dependencySet";
import { bearerOf, dueItemsOf, payloadOf, privateKeyOf, secretOf, shortTitle } from "../src/lib/admin/dailyReminder";
import type { Task } from "../src/lib/admin/tasks";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const PUSH_DIR = afterPrefix(process.env.VAPID_PRIVATE_KEY ?? "");
const SECRET = process.env.CRON_SECRET ?? "";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const ownerCookie = async (): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(OWNER()));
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
// "Now" for the whole stand-in: the finish clock and the time clock together.
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  content.taskTimeNow = iso;
  writeDbFile(content);
}

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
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
  return { status: res.status(), text, json, headers: res.headers() };
}

const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");
const gitShow = (spec: string): string => {
  const res = spawnSync("git", ["show", spec], { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  expect(res.status, res.stderr).toBe(0);
  return res.stdout;
};
const gitFiles = (args: string[]): string[] => {
  const res = spawnSync("git", ["grep", "--untracked", "-lF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
};

const DAILY = "/api/admin/reminders/daily/";
const REMINDERS = "/api/admin/reminders/";
const COLUMNS = "/api/admin/tasks/columns/";
const TASKS = "/api/admin/tasks/";
const DONE_API = "/api/admin/tasks/done-column/";
const SUB_A = { endpoint: "https://push.example.test/send/browser-a", expirationTime: null, keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) } };
const SUB_B = { endpoint: "https://push.example.test/send/browser-b", expirationTime: null, keys: { p256dh: "B" + "q".repeat(86), auth: "b".repeat(22) } };
const CLOCK_9_DEC_0800 = "2026-12-09T00:00:00.000Z"; // 08:00 on 9 Dec in Singapore
const SCHEDULER = (): Record<string, string> => ({ authorization: "Bearer " + SECRET });

// What the stand-in push service holds: one JSON line per message "sent", and the marker files that steer it.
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
const heldEndpoints = (): string[] => ((readDbFile().push_subscriptions ?? []) as Array<{ endpoint: string }>).map((e) => e.endpoint);
const lastSent = (): unknown => readDbFile().reminder_last_sent_on;

type Col = { id: string; name: string };
type Board = { TODO: string; DONE: string };
async function board(request: APIRequestContext, owner: Record<string, string>): Promise<Board> {
  const cols = (await send(request, owner, "GET", COLUMNS)).json as { columns: Col[] };
  const id = (name: string): string => cols.columns.find((c) => c.name === name)!.id;
  const done = await send(request, owner, "GET", DONE_API);
  expect((done.json as { doneColumnId: string | null }).doneColumnId).toBe(id("Done"));
  return { TODO: id("To do"), DONE: id("Done") };
}
async function addTask(request: APIRequestContext, owner: Record<string, string>, columnId: string, title: string, dueDate: string | null): Promise<void> {
  const reply = await send(request, owner, "POST", TASKS, { columnId, title, description: "", priority: "medium", dueDate });
  expect(reply.status).toBe(200);
}
async function subscribe(request: APIRequestContext, owner: Record<string, string>, ...subs: Array<typeof SUB_A>): Promise<void> {
  for (const sub of subs) expect((await send(request, owner, "PUT", REMINDERS, sub)).status).toBe(200);
}
const runDaily = (request: APIRequestContext): Promise<Reply> => send(request, SCHEDULER(), "GET", DAILY);

const PANEL = "/bright-warm-greenhouse/";
async function workerOf(page: Page): Promise<Worker> {
  await page.goto(PANEL);
  await page.evaluate(async (script: string) => {
    await navigator.serviceWorker.register(script, { scope: "/bright-warm-greenhouse/" });
    await navigator.serviceWorker.ready;
  }, "/reminder-worker.js");
  const context = page.context();
  return context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
}
async function ownerPage(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  return { context, page: await context.newPage() };
}

test.beforeEach(() => {
  dbReset();
  pushReset();
});
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    for (const k of ["taskFinishNow", "taskTimeNow", "unreachable", "tasksUnreachable", "remindersUnreachable", "dailyReminderUnreachable"]) dbUnsetFlag(k);
  }
});

type PackageJson = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
type LockJson = { packages: Record<string, { version?: string }> };

test("E2E-14: web-push 4.0.0 is the only dependency added, with its 15 lock keys", () => {
  const basePkg = JSON.parse(gitShow("4eaa656:package.json")) as PackageJson;
  const baseLock = JSON.parse(gitShow("4eaa656:package-lock.json")) as LockJson;
  const pkg = JSON.parse(readSource("package.json")) as PackageJson;
  const lock = JSON.parse(readSource("package-lock.json")) as LockJson;

  expect(pkg.dependencies).toEqual({ ...basePkg.dependencies, "web-push": "4.0.0" });
  expect(pkg.devDependencies).toEqual(basePkg.devDependencies);

  const baseKeys = Object.keys(baseLock.packages);
  const nowKeys = new Set(Object.keys(lock.packages));
  const added = Object.keys(lock.packages)
    .filter((k) => !baseKeys.includes(k))
    .sort();
  expect(added).toEqual([...WEB_PUSH_LOCK_KEYS].sort());
  expect(lock.packages["node_modules/web-push"]?.version).toBe("4.0.0");
  expect(baseKeys.filter((k) => !nowKeys.has(k))).toEqual([]);
});

test("E2E-08: the rules pick, shorten and check what the reminder needs", () => {
  const task = (title: string, columnId: string, dueDate: string | null, finishedOn: string | null = null): Task => ({
    id: "t",
    columnId,
    title,
    description: "",
    priority: "medium",
    dueDate,
    points: null,
    finishedOn,
  });
  const tasks: Task[] = [
    task("B", "c1", "2026-12-09"),
    task("A", "c1", "2026-12-08"),
    task("Later", "c1", "2026-12-10"),
    task("None", "c1", null),
    task("Done col", "d", "2026-12-01"),
    task("Fin", "c1", "2026-12-01", "2026-12-05"),
  ];
  expect(dueItemsOf(tasks, "d", "2026-12-09")).toEqual([
    { title: "A", dueDate: "2026-12-08" },
    { title: "B", dueDate: "2026-12-09" },
  ]);
  expect(payloadOf([])).toBeNull();

  expect(shortTitle("  a \n\t b  ")).toBe("a b");
  expect(shortTitle("x".repeat(60))).toBe("x".repeat(60));
  expect(shortTitle("x".repeat(61))).toBe("x".repeat(59) + "\u2026");
  expect(shortTitle("**bold** <b>x</b>")).toBe("**bold** <b>x</b>");

  expect(secretOf(undefined)).toBeNull();
  expect(secretOf("a".repeat(15))).toBeNull();
  expect(secretOf("  " + "a".repeat(16) + " ")).toBe("a".repeat(16));

  expect(bearerOf("Bearer abc")).toBe("abc");
  expect(bearerOf("Basic abc")).toBeNull();
  expect(bearerOf("Bearer ")).toBeNull();
  expect(bearerOf(null)).toBeNull();

  expect(privateKeyOf("a".repeat(43))).toBe("a".repeat(43));
  expect(privateKeyOf("a".repeat(42))).toBeNull();
  expect(privateKeyOf("a".repeat(42) + "=")).toBeNull();
});

const ownerOf = async (): Promise<Record<string, string>> => ({ cookie: await ownerCookie() });

test("E2E-01: the run sends one reminder with the due items and records the day", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  await addTask(request, owner, b.TODO, "Renew domain", "2026-12-08");
  await addTask(request, owner, b.TODO, "Pay hosting", "2026-12-09");
  await addTask(request, owner, b.TODO, "Plan trip", "2026-12-12");
  dbSetClock(CLOCK_9_DEC_0800);
  const reply = await runDaily(request);
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ result: "sent" });
  expect(reply.headers["cache-control"]).toContain("no-store");
  expect(reply.text).not.toContain("Renew");
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].endpoint).toBe(SUB_A.endpoint);
  expect(lines[0].payload).toEqual({
    title: "2 tasks overdue or due today",
    body: "Renew domain (due 8 Dec 2026)\nPay hosting (due 9 Dec 2026)",
    url: "/bright-warm-greenhouse/",
  });
  expect(JSON.stringify(lines[0])).not.toContain("Plan trip");
  expect(lastSent()).toBe("2026-12-09");
});

test("E2E-02: nothing due sends nothing and records nothing", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  await addTask(request, owner, b.TODO, "Plan trip", "2026-12-12");
  await addTask(request, owner, b.TODO, "Read a book", null);
  await addTask(request, owner, b.DONE, "Renew domain", "2026-12-08");
  dbSetClock(CLOCK_9_DEC_0800);
  const reply = await runDaily(request);
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ result: "nothing-due" });
  expect(receivedLines()).toEqual([]);
  expect(lastSent()).toBeUndefined();
});

test("E2E-03: one reminder a Singapore day, a new day sends again", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  await addTask(request, owner, b.TODO, "Renew domain", "2026-12-08");
  dbSetClock(CLOCK_9_DEC_0800);
  const first = await runDaily(request);
  dbSetClock("2026-12-09T15:59:00.000Z");
  const second = await runDaily(request);
  expect(receivedLines()).toHaveLength(1);
  dbSetClock("2026-12-10T00:00:00.000Z");
  const third = await runDaily(request);
  expect([first.json, second.json, third.json]).toEqual([{ result: "sent" }, { result: "already-sent" }, { result: "sent" }]);
  expect(receivedLines()).toHaveLength(2);
  expect(lastSent()).toBe("2026-12-10");
});

test("E2E-04: only the scheduler's secret opens the run", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  await addTask(request, owner, b.TODO, "Renew domain", "2026-12-08");
  dbSetClock(CLOCK_9_DEC_0800);
  const attempts: Array<Record<string, string>> = [
    {},
    { authorization: "Bearer " + "x".repeat(SECRET.length) },
    { cookie: await ownerCookie() },
    { "user-agent": "visitor" },
  ];
  for (const headers of attempts) {
    const reply = await send(request, headers, "GET", DAILY);
    expect(reply.status).toBe(401);
    expect(reply.json).toEqual({ error: "unauthorized" });
    expect(reply.text).not.toContain("Renew");
    expect(reply.text).not.toContain("2026");
    expect(reply.headers["cache-control"]).toContain("no-store");
  }
  expect(receivedLines()).toEqual([]);
  expect(lastSent()).toBeUndefined();
});

test("E2E-05: eight due tasks show five and say how many more", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  for (let i = 1; i <= 8; i++) await addTask(request, owner, b.TODO, "Task " + i, "2026-12-0" + i);
  dbSetClock("2026-12-09T00:00:00.000Z");
  const reply = await runDaily(request);
  expect(reply.json).toEqual({ result: "sent" });
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].payload.title).toBe("8 tasks overdue or due today");
  expect(lines[0].payload.body).toBe(
    "Task 1 (due 1 Dec 2026)\nTask 2 (due 2 Dec 2026)\nTask 3 (due 3 Dec 2026)\nTask 4 (due 4 Dec 2026)\nTask 5 (due 5 Dec 2026)\nand 3 more are due",
  );
});

test("E2E-06: a gone browser is removed and the other still gets the reminder", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A, SUB_B);
  await addTask(request, owner, b.TODO, "Renew domain", "2026-12-08");
  marker("answers", "410 " + SUB_B.endpoint + "\n");
  dbSetClock(CLOCK_9_DEC_0800);
  const reply = await runDaily(request);
  expect(reply.json).toEqual({ result: "sent" });
  const pairs = receivedLines().map((l) => [l.endpoint, l.status]).sort((x, y) => String(x[0]).localeCompare(String(y[0])));
  expect(pairs).toEqual([[SUB_A.endpoint, 201], [SUB_B.endpoint, 410]]);
  expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
});

test("E2E-07: a sender that is not set up answers not-set-up and changes nothing", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  await addTask(request, owner, b.TODO, "Renew domain", "2026-12-08");
  marker("unset", "");
  dbSetClock(CLOCK_9_DEC_0800);
  const reply = await runDaily(request);
  expect(reply.json).toEqual({ result: "not-set-up" });
  expect(receivedLines()).toEqual([]);
  expect(lastSent()).toBeUndefined();
  expect((await send(request, owner, "GET", TASKS)).status).toBe(200);
  expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
});

test("E2E-09: no browser records nothing, so the next run after a subscription sends", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await addTask(request, owner, b.TODO, "Renew domain", "2026-12-08");
  dbSetClock(CLOCK_9_DEC_0800);
  const first = await runDaily(request);
  expect(first.json).toEqual({ result: "no-browsers" });
  expect(lastSent()).toBeUndefined();
  await subscribe(request, owner, SUB_A);
  const second = await runDaily(request);
  expect(second.json).toEqual({ result: "sent" });
  expect(receivedLines()).toHaveLength(1);
});

test("E2E-16: the sent-day record is one small table with a conditional claim", () => {
  const file = "supabase/migrations/20261209020000_reminder_runs.sql";
  const migration = readSource(file).toLowerCase();
  const sql = readSource("src/lib/server/reminderSql.ts").toLowerCase();
  for (const text of [migration, sql]) {
    for (const needle of [
      "create table if not exists reminder_runs",
      "id text primary key",
      "last_sent_on date not null",
      "alter table reminder_runs enable row level security",
    ]) {
      expect(text).toContain(needle);
    }
    for (const bad of ["references", "foreign key", "create policy", "drop"]) expect(text).not.toContain(bad);
  }
  expect(sql).toContain(
    "on conflict (id) do update set last_sent_on = excluded.last_sent_on where reminder_runs.last_sent_on < excluded.last_sent_on returning 1 as claimed",
  );
  const name = path.basename(file);
  expect(name).toMatch(/^\d{14}_[a-z_]+\.sql$/);
  const names = fs.readdirSync(path.join(REPO, "supabase/migrations")).sort();
  expect(names).toContain(name);
  expect(name > "20261209010000_push_subscriptions.sql").toBe(true);
});

test("E2E-18: an unreachable database answers 503 and sends nothing, then the run recovers", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  await addTask(request, owner, b.TODO, "Renew domain", "2026-12-08");
  dbSetClock(CLOCK_9_DEC_0800);
  for (const flag of ["unreachable", "tasksUnreachable", "remindersUnreachable", "dailyReminderUnreachable"]) {
    dbSetFlag(flag);
    const reply = await runDaily(request);
    dbUnsetFlag(flag);
    expect(reply.status, flag).toBe(503);
    expect(reply.json, flag).toEqual({ error: "unavailable" });
    expect(reply.text, flag).not.toContain("Renew");
    expect(receivedLines(), flag).toEqual([]);
    expect(lastSent(), flag).toBeUndefined();
  }
  const last = await runDaily(request);
  expect(last.json).toEqual({ result: "sent" });
});

test("E2E-19: a failed send is not retried the same day and keeps the browser", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  await addTask(request, owner, b.TODO, "Renew domain", "2026-12-08");
  marker("answers", "500 " + SUB_A.endpoint + "\n");
  dbSetClock(CLOCK_9_DEC_0800);
  const first = await runDaily(request);
  const second = await runDaily(request);
  expect([first.json, second.json]).toEqual([{ result: "sent" }, { result: "already-sent" }]);
  expect(receivedLines()).toHaveLength(1);
  expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
});

test("E2E-20: the day is the Singapore day, not the UTC day", async ({ request }) => {
  const owner = await ownerOf();
  const b = await board(request, owner);
  await subscribe(request, owner, SUB_A);
  await addTask(request, owner, b.TODO, "Pay hosting", "2026-12-09");
  dbSetClock("2026-12-08T23:30:00.000Z");
  const reply = await runDaily(request);
  expect(reply.json).toEqual({ result: "sent" });
  expect(lastSent()).toBe("2026-12-09");
  const lines = receivedLines();
  expect(lines).toHaveLength(1);
  expect(lines[0].payload.title).toBe("1 task overdue or due today");
  expect(lines[0].payload.body).toBe("Pay hosting (due 9 Dec 2026)");
});

test("E2E-21: only GET is answered and the reply is one word", async ({ request }) => {
  const statuses: number[] = [];
  for (const method of ["POST", "PUT", "PATCH"]) statuses.push((await send(request, SCHEDULER(), method, DAILY, {})).status);
  statuses.push((await send(request, SCHEDULER(), "DELETE", DAILY)).status);
  expect(statuses).toEqual([405, 405, 405, 405]);
  const last = await runDaily(request);
  expect(Object.keys(last.json as Record<string, unknown>)).toEqual(["result"]);
});

test("E2E-10: the worker shows the pushed title and body and always opens the fixed board address", async ({ page }) => {
  const sw = await workerOf(page);
  const records = await sw.evaluate(async () => {
    const out: Array<[string, unknown]> = [];
    const scope = globalThis as unknown as { registration: { showNotification: (t: string, o: unknown) => Promise<void> }; PushEvent: new (type: string, init: { data: string }) => Event };
    const reg = scope.registration;
    reg.showNotification = async (title: string, options: unknown) => {
      out.push([title, options]);
    };
    const send = (data: string): void => {
      self.dispatchEvent(new scope.PushEvent("push", { data }));
    };
    send(JSON.stringify({ title: "2 tasks overdue or due today", body: "Renew domain (due 8 Dec 2026)\nPay hosting (due 9 Dec 2026)", url: "https://elsewhere.example.test/" }));
    send("not json");
    send(JSON.stringify({ title: "t".repeat(300), body: "b".repeat(900) }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    return out;
  });
  const data = { url: "/bright-warm-greenhouse/" };
  expect(records).toEqual([
    ["2 tasks overdue or due today", { body: "Renew domain (due 8 Dec 2026)\nPay hosting (due 9 Dec 2026)", tag: "daily-task-reminder", data }],
    ["Tasks are due", { body: "", tag: "daily-task-reminder", data }],
    ["t".repeat(120), { body: "b".repeat(600), tag: "daily-task-reminder", data }],
  ]);
});

test("E2E-11: a click closes the notification and focuses the panel window or opens the fixed address", async ({ page }) => {
  const sw = await workerOf(page);
  const out = await sw.evaluate(async () => {
    const scope = globalThis as unknown as { ExtendableEvent: new (type: string) => Event };
    const log: unknown[] = [];
    let windows: unknown[] = [];
    Object.defineProperty(self, "clients", {
      configurable: true,
      value: {
        matchAll: async () => windows,
        openWindow: async (u: string) => (log.push(["open", u]), null),
      },
    });
    const click = async (): Promise<void> => {
      const ev = new scope.ExtendableEvent("notificationclick");
      Object.defineProperty(ev, "notification", { value: { close: () => log.push("closed"), data: { url: "https://elsewhere.example.test/" } } });
      self.dispatchEvent(ev);
      await new Promise((resolve) => setTimeout(resolve, 50));
    };
    await click();
    windows = [
      { url: "https://x.test/other/", focus: async () => log.push("focus-other") },
      { url: "https://x.test/bright-warm-greenhouse/", focus: async () => log.push("focus-panel") },
    ];
    await click();
    return log;
  });
  expect(out).toEqual(["closed", ["open", "/bright-warm-greenhouse/"], "closed", "focus-panel"]);
});

test("E2E-12: opening the Tasks board sends no reminder and calls no daily route", async ({ browser }) => {
  const { context, page } = await ownerPage(browser);
  const paths: string[] = [];
  page.on("request", (req) => paths.push(new URL(req.url()).pathname));
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Tasks", exact: true }).click();
  await page.locator('section[aria-label="Tasks board"]').waitFor();
  await page.waitForTimeout(800);
  expect(paths.filter((p) => p.includes("/reminders/daily"))).toEqual([]);
  expect(lastSent()).toBeUndefined();
  expect(fs.existsSync(path.join(PUSH_DIR, "received.jsonl"))).toBe(false);
  await context.close();
});

test("E2E-13: the secrets, the sender and the run each have one reader and the files stay clean", () => {
  expect(gitFiles(["VAPID_PRIVATE_KEY", "--", "src", "playwright.config.ts"])).toEqual(["playwright.config.ts", "src/lib/server/pushSender.ts"]);
  expect(gitFiles(["CRON_SECRET", "--", "src", "playwright.config.ts"])).toEqual(["playwright.config.ts", "src/lib/server/cronAuth.ts"]);
  expect(gitFiles(['from "web-push"', "--", "src"])).toEqual(["src/lib/server/pushSender.ts"]);
  expect(gitFiles(['@/lib/server/cronAuth"', "--", "src"])).toEqual(["src/app/api/admin/reminders/daily/route.ts"]);
  expect(gitFiles(['@/lib/server/pushSender"', "--", "src"])).toEqual(["src/lib/server/dailyReminderStore.ts"]);
  expect(gitFiles(['@/lib/server/dailyReminderStore"', "--", "src"])).toEqual(["src/app/api/admin/reminders/daily/route.ts"]);
  expect(gitFiles(['@/lib/admin/dailyReminder"', "--", "src"])).toEqual([
    "src/lib/server/cronAuth.ts",
    "src/lib/server/dailyReminderStore.ts",
    "src/lib/server/pushSender.ts",
  ]);
  expect(gitFiles(['from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);

  const route = readSource("src/app/api/admin/reminders/daily/route.ts");
  expect(route).toContain('export const dynamic = "force-dynamic"');
  expect(route.indexOf("isScheduler(")).toBeGreaterThanOrEqual(0);
  expect(route.indexOf("isScheduler(")).toBeLessThan(route.indexOf("service.run("));
  for (const word of ["getPanelState", "@/lib/auth", "cookies(", "POST", "PUT", "DELETE", "console."]) expect(route).not.toContain(word);

  for (const file of ["src/lib/server/cronAuth.ts", "src/lib/server/pushSender.ts", "src/lib/server/dailyReminderStore.ts"]) {
    expect(readSource(file).startsWith('import "server-only";'), file).toBe(true);
  }
  const files = [
    "src/lib/admin/dailyReminder.ts",
    "src/lib/server/cronAuth.ts",
    "src/lib/server/pushSender.ts",
    "src/lib/server/dailyReminderStore.ts",
    "src/app/api/admin/reminders/daily/route.ts",
    "public/reminder-worker.js",
  ];
  for (const file of files) {
    const text = readSource(file);
    for (const word of ["console.", "dark:", "rgb(", "localStorage"]) expect(text, file + " " + word).not.toContain(word);
    const modules = [...text.matchAll(/^import[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(new Set(modules).size, file + " one import per module").toBe(modules.length);
  }
  const worker = readSource("public/reminder-worker.js");
  for (const word of ["fetch", "caches", "importScripts", "http", "://", "VAPID"]) expect(worker).not.toContain(word);
});

test("E2E-15: vercel.json gains only the daily cron", () => {
  const current = JSON.parse(readSource("vercel.json")) as Record<string, unknown>;
  const base = JSON.parse(gitShow("4eaa656:vercel.json")) as Record<string, unknown>;
  // The security headers of every route came later (e2e/repo-policy.spec.ts E2E-08 checks the ones the site depends on).
  current.headers = (current.headers as { source: string }[]).filter((rule) => rule.source !== "/(.*)");
  expect(current).toEqual({ ...base, crons: [{ path: "/api/admin/reminders/daily/", schedule: "0 0 * * *" }] });
  expect(fs.existsSync(path.join(REPO, "src/app/api/admin/reminders/daily/route.ts"))).toBe(true);
});

test("E2E-17: the standing documents carry the route row, twelve settings and the three names", () => {
  const claude = readSource("CLAUDE.md");
  const lines = claude.split("\n");
  const settings = lines.filter((l) => l.startsWith("**Settings.**"));
  expect(settings).toHaveLength(1);
  expect(settings[0]).toContain("The site reads twelve settings by name");
  expect(claude).not.toContain("The site reads nine settings by name");

  const rows = lines.filter((l) => l.startsWith("| `/api/admin/reminders/daily/` "));
  expect(rows).toHaveLength(1);
  for (const word of ["src/app/api/admin/reminders/daily/route.ts", "00:00 UTC", "CRON_SECRET", "never the owner"]) expect(rows[0], word).toContain(word);

  const three = lines.filter((l) => l.startsWith("The three reminder settings"));
  expect(three).toHaveLength(1);
  for (const word of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET", "src/lib/server/reminderStore.ts", "src/lib/server/pushSender.ts", "src/lib/server/cronAuth.ts", "optional"]) {
    expect(three[0], word).toContain(word);
  }
  expect(three[0]).not.toContain("=");

  const names = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"];
  const readme = readSource("README.md");
  expect(readme).toContain("The site reads twelve settings by name");
  for (const file of ["README.md", ".github/pull_request_template.md"]) {
    const fileLines = readSource(file).split("\n");
    for (const name of names) expect(fileLines.filter((l) => l === "- `" + name + "`"), file + " " + name).toHaveLength(1);
  }

  const reference = readSource("Reference.md").split("\n");
  expect(reference.filter((l) => l.includes("├── ") && l.includes("src/") && l.includes("/dailyReminder.ts)"))).toHaveLength(1);
  expect(reference.filter((l) => l.startsWith("- `VAPID_PRIVATE_KEY`"))).toHaveLength(1);

  expect(readSource(".claude/repo-profile.md")).toContain("The site reads seven settings by name");
});
