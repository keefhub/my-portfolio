import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Loaded by a computed path so the file type-checks before the exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.writeFileSync(DB_FILE, JSON.stringify({ taskTimeNow: "2026-12-12T02:00:00.000Z", taskFinishNow: "2026-12-12T02:00:00.000Z" }));
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}

test.beforeEach(() => reset());

test("E2E-01: a repayment with no month named gets the month marked, and the missing facts are the needed ones", async () => {
  const mod = (await load("assistantSuggest")) as unknown as {
    missingFacts(subject: string, values: unknown, among?: string[]): string[];
    suggestedKeys(subject: string, values: unknown, words: string): string[];
    isSuggestedKeys(keys: unknown): boolean;
  };
  expect(
    mod.suggestedKeys("spending-offsets", { note: "Alex", amount: 80, source: "Visa", month: "2026-12" }, "Alex paid me back 80 on Visa"),
  ).toEqual(["month"]);
  expect(
    mod.suggestedKeys("spending-offsets", { note: "Alex", amount: 80, source: "Visa", month: "November" }, "Alex paid me back 80 on Visa in November"),
  ).toEqual([]);
  expect(mod.missingFacts("spending-offsets", { note: "", amount: null, source: null, month: null }, ["note", "amount"])).toEqual([
    "note",
    "amount",
  ]);
  expect(mod.missingFacts("spending-offsets", { note: "Alex", amount: 80, source: null, month: null })).toEqual(["source"]);
  expect(mod.isSuggestedKeys(["month"])).toBe(true);
});

// ---- Step 2: repayments as a list section (browser rows) ----
const ROUTE = "/api/admin/assistant/";
const CARDS = "/api/admin/subscriptions/cards/";
const SUBS = "/api/admin/subscriptions/";
const OFFSETS = "/api/admin/subscriptions/spending-offsets/";
const INCOME = "/api/admin/subscriptions/income/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const AMOUNT_PROBLEM = "The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals.";
const NOTE_PROBLEM = "The note is required. Use 1 to 100 characters.";
const MONTH_PROBLEM = "Choose a month from January 2000 to December 2100.";

async function cookie(): Promise<string> {
  const token = await encode({ token: { ...OWNER }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}
type Reply = { status: number; json: unknown };
async function send(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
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
type Stored = { id: string; note: string; amount: number; source: string; month: string };
const storedOffsets = async (request: APIRequestContext): Promise<Stored[]> =>
  ((await send(request, "GET", OFFSETS)).json as { offsets: Stored[] }).offsets;
const addCard = async (request: APIRequestContext, name: string, currency = "SGD"): Promise<string> => {
  const r = await send(request, "POST", CARDS, { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
};
const addOffset = async (request: APIRequestContext, note: string, amount: number, source: string, month: string): Promise<string> => {
  const r = await send(request, "POST", OFFSETS, { note, amount, source, month });
  expect(r.status).toBe(200);
  return (r.json as { offset: { id: string } }).offset.id;
};
async function sgMonth(request: APIRequestContext): Promise<string> {
  const now = (await send(request, "GET", "/api/admin/tasks/time/")).json as { now: string };
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit" }).formatToParts(new Date(now.now));
  return `${f.find((x) => x.type === "year")?.value}-${f.find((x) => x.type === "month")?.value}`;
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthText = (m: string): string => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

async function ownerPage(browser: Browser, width = 1280) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 900 } });
  const value = (await cookie()).slice((SESSION_COOKIE + "=").length);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  const page = await context.newPage();
  const requests: { method: string; path: string }[] = [];
  page.on("request", (r) => requests.push({ method: r.method(), path: new URL(r.url()).pathname }));
  await page.goto("/bright-warm-greenhouse/");
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const field = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const addGroup = (page: Page): Locator => grp(page, "Proposed repayment");
const editGroup = (page: Page): Locator => grp(page, "Proposed repayment change");
const delGroup = (page: Page): Locator => grp(page, "Proposed repayment deletion");
type Recorded = { method: string; path: string };
const offsetWrites = (requests: Recorded[]): Recorded[] => requests.filter((r) => r.path.startsWith(OFFSETS) && r.method !== "GET");
const ADD = (note: string | null, amount: number | null, source: string | null, month: string | null) => ({
  kind: "repay-add",
  note,
  amount,
  source,
  month,
  leftOut: [],
});
const EDIT = (target: string, set: Record<string, unknown>) => ({ kind: "repay-edit", target, set, leftOut: [] });
const DEL = (target: string) => ({ kind: "repay-delete", target });
const answerEntries = (): { body: Record<string, unknown> }[] => {
  const file = path.join(ANSWER_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as { body: Record<string, unknown> })
    .filter((e) => e.body?.model === "claude-sonnet-5-5");
};
async function openSubscriptions(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
}
async function chooseMonth(page: Page, month: string): Promise<void> {
  const trigger = page.locator("#spending-month");
  await expect(trigger).toBeVisible();
  // The picker names a month by its short name and year ("Nov 2026").
  const [name, year] = monthText(month).split(" ");
  const short = `${name.slice(0, 3)} ${year}`;
  if ((await trigger.innerText()).includes(short)) return;
  await trigger.click();
  await page.getByRole("dialog", { name: "Choose a spending month", exact: true }).getByRole("button", { name: short, exact: true }).click();
}
const repaymentList = (page: Page): Locator => page.getByRole("list", { name: "Repayments of the month", exact: true });

test.describe("assistant repayments browser flows", () => {
  test.describe.configure({ mode: "default" });

  test("E2E-02: a repayment with the month named saves only after Approve", async ({ browser, request }) => {
    const visa = await addCard(request, "Visa", "SGD");
    await addCard(request, "Amex", "USD");
    setReply(ADD("Alex", 80, "Visa", "November"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "Alex paid me back 80 on Visa in November");
    const g = addGroup(page);
    await expect(g).toBeVisible();
    await expect(g).toContainText('Add the repayment "Alex"');
    await expect(field(g, "Note")).toContainText("Alex");
    await expect(field(g, "Amount")).toContainText("SGD 80.00");
    await expect(field(g, "Source")).toContainText("Visa");
    await expect(field(g, "Month")).toContainText("November 2026");
    await expect(g).not.toContainText("Suggested");
    await expect(btn(g, "Approve")).toBeEnabled();
    expect(await storedOffsets(request)).toEqual([]);
    await btn(g, "Approve").click();
    await expect(logOf(page)).toContainText("Repayment added.");
    await page.reload();
    await openSubscriptions(page);
    await chooseMonth(page, "2026-11");
    await expect(repaymentList(page)).toContainText("Alex");
    await expect(repaymentList(page)).toContainText("80.00");
    const stored = await storedOffsets(request);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ note: "Alex", amount: 80, source: visa, month: "2026-11" });
    await close();
  });

  test("E2E-03: the typed month and the card's currency decide the rows", async ({ browser, request }) => {
    await addCard(request, "Visa", "SGD");
    await addCard(request, "Amex", "USD");
    expect((await send(request, "PUT", INCOME, { amount: 3000, currency: "USD" })).status).toBe(200);
    const { page, close } = await ownerPage(browser);
    const cases: [ReturnType<typeof ADD>, string, string, string, string][] = [
      [ADD("Bea", 12.5, "Amex", "2025-03"), "Bea paid me back 12.5 on Amex in 2025-03", "Bea", "USD 12.50", "March 2025"],
      [ADD("Cy", 7, "Cash", "March 2025"), "Cy paid me back 7 on Cash in March 2025", "Cy", "USD 7.00", "March 2025"],
      [ADD("Di", 9, "Visa", "Nov"), "Di paid me back 9 on Visa in Nov", "Di", "SGD 9.00", "November 2026"],
    ];
    let n = 0;
    for (const [reply, text, note, amount, month] of cases) {
      setReply(reply);
      await sendInstruction(page, text);
      n += 1;
      await expect(addGroup(page)).toHaveCount(n);
      const g = addGroup(page).last();
      await expect(g).toContainText(`Add the repayment "${note}"`);
      await expect(field(g, "Amount")).toContainText(amount);
      await expect(field(g, "Month")).toContainText(month);
      await expect(g).not.toContainText("Suggested");
    }
    await close();
  });

  test("E2E-04: no month named gives the marked Singapore month", async ({ browser, request }) => {
    const visa = await addCard(request, "Visa", "SGD");
    const month = await sgMonth(request);
    setReply(ADD("Alex", 80, "Visa", null));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "Alex paid me back 80 on Visa");
    const g = addGroup(page);
    await expect(g).toBeVisible();
    await expect(field(g, "Month")).toContainText(monthText(month));
    await expect(field(g, "Month")).toContainText("Suggested");
    for (const f of ["Note", "Amount", "Source"]) await expect(field(g, f)).not.toContainText("Suggested");
    await btn(g, "Approve").click();
    await expect(logOf(page)).toContainText("Repayment added.");
    await page.reload();
    await openSubscriptions(page);
    await chooseMonth(page, month);
    await expect(repaymentList(page)).toContainText("Alex");
    expect(await storedOffsets(request)).toMatchObject([{ note: "Alex", amount: 80, source: visa, month }]);
    await close();
  });

  test("E2E-05: an amount, note or month the section cannot hold is marked and cannot be approved", async ({ browser, request }) => {
    await addCard(request, "Visa", "SGD");
    const current = await sgMonth(request);
    const lastMonth = new Date(Date.UTC(Number(current.slice(0, 4)), Number(current.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    const long100 = "A".repeat(100);
    const long101 = "A".repeat(101);
    type Case = { reply: ReturnType<typeof ADD>; text: string; problem: string | null; row: string; shows: string };
    const cases: Case[] = [
      { reply: ADD("Alex", 0, "Visa", "November"), text: "Alex paid me back 0 on Visa in November", problem: AMOUNT_PROBLEM, row: "Amount", shows: "SGD 0.00" },
      { reply: ADD("Alex", 1000000000, "Visa", "November"), text: "Alex paid me back 1000000000 on Visa in November", problem: null, row: "Amount", shows: "SGD 1,000,000,000.00" },
      { reply: ADD("Alex", 1000000000.01, "Visa", "November"), text: "Alex paid me back 1000000000.01 on Visa in November", problem: AMOUNT_PROBLEM, row: "Amount", shows: "1,000,000,000.01" },
      { reply: ADD("Alex", 1.234, "Visa", "November"), text: "Alex paid me back 1.234 on Visa in November", problem: AMOUNT_PROBLEM, row: "Amount", shows: "1.23" },
      { reply: ADD(long100, 80, "Visa", "November"), text: `${long100} paid me back 80 on Visa in November`, problem: null, row: "Note", shows: long100 },
      { reply: ADD(long101, 80, "Visa", "November"), text: `${long101} paid me back 80 on Visa in November`, problem: NOTE_PROBLEM, row: "Note", shows: long101 },
      { reply: ADD("Alex", 80, "Visa", "last month"), text: "Alex paid me back 80 on Visa in last month", problem: null, row: "Month", shows: monthText(lastMonth) },
      { reply: ADD("Alex", 80, "Visa", "March 1999"), text: "Alex paid me back 80 on Visa in March 1999", problem: MONTH_PROBLEM, row: "Month", shows: "March 1999" },
    ];
    let n = 0;
    for (const c of cases) {
      setReply(c.reply);
      await sendInstruction(page, c.text);
      n += 1;
      await expect(addGroup(page)).toHaveCount(n);
      const g = addGroup(page).last();
      await expect(field(g, c.row)).toContainText(c.shows);
      if (c.problem === null) {
        await expect(field(g, c.row)).not.toContainText("Problem");
        await expect(btn(g, "Approve")).toBeEnabled();
      } else {
        await expect(field(g, c.row)).toContainText(c.problem);
        await expect(btn(g, "Approve")).toBeDisabled();
      }
    }
    expect(offsetWrites(requests.slice(mark))).toEqual([]);
    expect(await storedOffsets(request)).toEqual([]);
    await close();
  });

  test("E2E-06: a change shows old and new, keeps what was not mentioned and saves with one PUT", async ({ browser, request }) => {
    const visa = await addCard(request, "Visa", "SGD");
    const amex = await addCard(request, "Amex", "USD");
    const subRes = await send(request, "POST", SUBS, { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null });
    const subId = (subRes.json as { subscription: { id: string } }).subscription.id;
    expect((await send(request, "PUT", `${SUBS}payment/?subscriptionId=${subId}`, { payer: visa })).status).toBe(200);
    await addOffset(request, "Alex", 80, visa, "2026-11");
    const { page, requests, close } = await ownerPage(browser);

    setReply(EDIT("Alex", { amount: 90 }));
    await sendInstruction(page, "change Alex's repayment to 90");
    let g = editGroup(page);
    await expect(g).toBeVisible();
    await expect(g).toContainText('Change to the repayment "Alex"');
    await expect(field(g, "Amount")).toContainText("SGD 80.00");
    await expect(field(g, "Amount")).toContainText("SGD 90.00");
    for (const f of ["Note", "Source", "Month"]) await expect(field(g, f)).toContainText("Unchanged:");
    await expect(g).not.toContainText("Suggested");
    const mark = requests.length;
    await btn(g, "Approve").click();
    await expect(logOf(page)).toContainText("Repayment saved.");
    const writes = offsetWrites(requests.slice(mark));
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe("PUT");
    await page.reload();
    expect(await storedOffsets(request)).toMatchObject([{ note: "Alex", amount: 90, source: visa, month: "2026-11" }]);

    setReply(EDIT("Alex", { source: "Amex" }));
    await sendInstruction(page, "move Alex's repayment to Amex");
    await expect(editGroup(page)).toHaveCount(1);
    g = editGroup(page).last();
    await expect(field(g, "Source")).toContainText("Visa");
    await expect(field(g, "Source")).toContainText("Amex");
    await expect(field(g, "Amount")).toContainText("USD 90.00");
    await btn(g, "Approve").click();
    await expect(logOf(page)).toContainText("Repayment saved.");
    expect(await storedOffsets(request)).toMatchObject([{ note: "Alex", source: amex }]);

    setReply(EDIT("Alex", { note: "Alexa" }));
    await sendInstruction(page, "rename Alex's repayment to Alexa");
    await expect(editGroup(page)).toHaveCount(2);
    g = editGroup(page).last();
    await expect(field(g, "Note")).toContainText("Alex");
    await expect(field(g, "Note")).toContainText("Alexa");
    for (const f of ["Amount", "Source", "Month"]) await expect(field(g, f)).toContainText("Unchanged:");
    await close();
  });

  test("E2E-07: a delete needs a separate confirmation", async ({ browser, request }) => {
    const visa = await addCard(request, "Visa", "SGD");
    await addOffset(request, "Alex", 80, visa, "2026-11");
    setReply(DEL("Alex"));
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, "delete Alex's repayment");
    let g = delGroup(page);
    await expect(g).toBeVisible();
    await expect(g).toContainText('Delete the repayment "Alex"');
    for (const t of ["Note", "Alex", "Amount", "SGD 80.00", "Source", "Visa", "Month", "November 2026"]) await expect(g).toContainText(t);
    const mark = requests.length;
    await btn(g, "Approve").click();
    await expect(field(g, "Confirm deletion")).toContainText('Delete "Alex"? This cannot be undone.');
    expect(offsetWrites(requests.slice(mark))).toEqual([]);
    expect(await storedOffsets(request)).toHaveLength(1);
    await btn(field(g, "Confirm deletion"), "Confirm delete").click();
    await expect(logOf(page)).toContainText("Repayment deleted.");
    await page.reload();
    expect(await storedOffsets(request)).toEqual([]);

    await addOffset(request, "Alex", 80, visa, "2026-11");
    await sendInstruction(page, "delete Alex's repayment");
    g = delGroup(page).last();
    await expect(g).toBeVisible();
    await btn(g, "Approve").click();
    await btn(field(g, "Confirm deletion"), "Cancel").click();
    await expect(logOf(page)).toContainText("Nothing was deleted.");
    expect(await storedOffsets(request)).toHaveLength(1);
    await close();
  });

  test("E2E-08: wording that fits two repayments is asked about and the reply picks one", async ({ browser, request }) => {
    const visa = await addCard(request, "Visa", "SGD");
    const amex = await addCard(request, "Amex", "USD");
    await addOffset(request, "Alex", 80, visa, "2026-11");
    await addOffset(request, "Alex", 60, amex, "2026-10");
    setReply(DEL("Alex"));
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    await sendInstruction(page, "delete Alex's repayment");
    await expect(logOf(page)).toContainText(
      'Which repayment do you mean: "Alex (November 2026, SGD 80.00)" or "Alex (October 2026, USD 60.00)"? Nothing was changed.',
    );
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    expect(offsetWrites(requests.slice(mark))).toEqual([]);
    await sendInstruction(page, "November");
    await expect(delGroup(page)).toHaveCount(1);
    await expect(delGroup(page).last()).toContainText("November 2026");
    await expect(delGroup(page).last()).toContainText("SGD 80.00");
    expect(answerEntries()).toHaveLength(1);

    await sendInstruction(page, "delete Alex's repayment");
    await expect(logOf(page).getByText("Which repayment do you mean", { exact: false })).toHaveCount(2);
    await sendInstruction(page, "the second one");
    await expect(delGroup(page)).toHaveCount(2);
    await expect(delGroup(page).last()).toContainText("October 2026");
    await expect(delGroup(page).last()).toContainText("USD 60.00");
    expect(answerEntries()).toHaveLength(2);
    expect(offsetWrites(requests.slice(mark))).toEqual([]);
    expect(await storedOffsets(request)).toHaveLength(2);
    await close();
  });

  test("E2E-09: an amount of 0 shows the problem and Approve stays off", async ({ browser, request }) => {
    await addCard(request, "Visa", "SGD");
    setReply(ADD("Alex", 0, "Visa", "November"));
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    await sendInstruction(page, "Alex paid me back 0 on Visa in November");
    const g = addGroup(page);
    await expect(g).toBeVisible();
    await expect(field(g, "Amount")).toContainText("SGD 0.00");
    await expect(field(g, "Amount")).toContainText(AMOUNT_PROBLEM);
    await expect(btn(g, "Approve")).toBeDisabled();
    expect(offsetWrites(requests.slice(mark))).toEqual([]);
    await page.reload();
    expect(await storedOffsets(request)).toEqual([]);
    await close();
  });

  test("E2E-10: Reject and Cancel save nothing", async ({ browser, request }) => {
    const visa = await addCard(request, "Visa", "SGD");
    await addOffset(request, "Alex", 80, visa, "2026-11");
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    setReply(ADD("Bea", 5, "Visa", "November"));
    await sendInstruction(page, "Bea paid me back 5 on Visa in November");
    await expect(addGroup(page)).toBeVisible();
    await btn(addGroup(page), "Reject").click();
    await expect(logOf(page)).toContainText("Nothing was changed.");
    setReply(EDIT("Alex", { amount: 90 }));
    await sendInstruction(page, "change Alex's repayment to 90");
    await expect(editGroup(page)).toBeVisible();
    await btn(editGroup(page), "Reject").click();
    await expect(logOf(page).getByText("Nothing was changed.")).toHaveCount(2);
    setReply(DEL("Alex"));
    await sendInstruction(page, "delete Alex's repayment");
    const g = delGroup(page);
    await expect(g).toBeVisible();
    await btn(g, "Approve").click();
    await btn(field(g, "Confirm deletion"), "Cancel").click();
    await expect(logOf(page)).toContainText("Nothing was deleted.");
    expect(offsetWrites(requests.slice(mark))).toEqual([]);
    await page.reload();
    expect(await storedOffsets(request)).toMatchObject([{ note: "Alex", amount: 80, source: visa }]);
    expect(await storedOffsets(request)).toHaveLength(1);
    await close();
  });

  const HIDDEN = ["Zq-Repay-Note", "Zq-Card-Hidden"];
  async function seedHidden(request: APIRequestContext): Promise<void> {
    const hidden = await addCard(request, "Zq-Card-Hidden", "EUR");
    expect((await send(request, "POST", SUBS, { name: "Netflix Premium 4K", price: 17.35, currency: "EUR", period: "monthly", day: 14, month: null })).status).toBe(200);
    expect((await send(request, "PUT", INCOME, { amount: 5555, currency: "SGD" })).status).toBe(200);
    await addOffset(request, "Zq-Repay-Note", 41.23, hidden, "2026-06");
  }

  test("E2E-11: stored repayment details stay on the site, and only the owner can ask", async ({ browser, request }) => {
    await seedHidden(request);
    const body = JSON.stringify({ instruction: "delete the Zq-Repay-Note repayment" });
    const bare = await request.fetch(ROUTE, { method: "POST", data: body, headers: { "content-type": "application/json" }, maxRedirects: 0 });
    expect(bare.status()).toBe(401);
    const otherToken = await encode({
      token: { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true },
      secret: setting("AUTH_SECRET"),
      salt: SESSION_COOKIE,
      maxAge: 3600,
    });
    const other = await request.fetch(ROUTE, {
      method: "POST",
      data: body,
      headers: { "content-type": "application/json", cookie: SESSION_COOKIE + "=" + otherToken },
      maxRedirects: 0,
    });
    expect(other.status()).toBe(403);
    expect(answerEntries()).toHaveLength(0);

    const { page, close } = await ownerPage(browser);
    const replies = [DEL("Zq-Repay-Note"), ADD("Zq", 8, "Zq-Card-Hidden", null), EDIT("Zq-Repay-Note", { amount: 9 })];
    const typed = ["delete the Zq-Repay-Note repayment", "Zq paid me back 8 on Zq-Card-Hidden", "change the Zq-Repay-Note repayment to 9"];
    const groups = [delGroup, addGroup, editGroup];
    for (let i = 0; i < 3; i++) {
      setReply(replies[i]);
      await sendInstruction(page, typed[i]);
      await expect(groups[i](page).last()).toBeVisible();
    }
    await close();
    let text = JSON.stringify(answerEntries().map((e) => e.body));
    expect(answerEntries().length).toBeGreaterThanOrEqual(3);
    const strip: string[] = [...typed];
    for (const r of replies) {
      const raw = JSON.stringify(r);
      strip.push(raw, JSON.stringify(raw).slice(1, -1), JSON.stringify(JSON.stringify(raw)).slice(1, -1));
    }
    for (const s of strip.sort((a, b) => b.length - a.length)) text = text.split(s).join("");
    for (const h of ["41.23", "Netflix Premium 4K", "17.35", "5555", ...HIDDEN]) expect(text).not.toContain(h);
    const status = JSON.stringify((await send(request, "GET", "/api/admin/publish/status/")).json);
    expect(status).not.toContain("Zq-Repay-Note");
    expect(status.toLowerCase()).not.toContain("repayment");
    for (const p of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
      const t = await (await request.get(p)).text();
      expect(t).not.toContain("Zq-Repay-Note");
      expect(t.toLowerCase()).not.toContain("repayment");
    }
  });

  test("E2E-12: a failed, gone, changed or doubled save", async ({ browser, request }) => {
    // A: the first POST answers 500.
    let visa = await addCard(request, "Visa", "SGD");
    setReply(ADD("Alex", 80, "Visa", "November"));
    let ui = await ownerPage(browser);
    await sendInstruction(ui.page, "Alex paid me back 80 on Visa in November");
    await expect(addGroup(ui.page)).toBeVisible();
    let failed = false;
    await ui.page.route("**/api/admin/subscriptions/spending-offsets/**", async (route) => {
      if (route.request().method() === "POST" && !failed) {
        failed = true;
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
        return;
      }
      await route.continue();
    });
    await btn(addGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The repayment was not saved. Try again.");
    await expect(btn(addGroup(ui.page), "Approve")).toBeEnabled();
    await ui.page.reload();
    expect(await storedOffsets(request)).toEqual([]);
    await ui.close();

    // B: the repayment is deleted after the proposal.
    reset();
    visa = await addCard(request, "Visa", "SGD");
    let id = await addOffset(request, "Alex", 80, visa, "2026-11");
    setReply(EDIT("Alex", { amount: 90 }));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "change Alex's repayment to 90");
    await expect(editGroup(ui.page)).toBeVisible();
    expect((await send(request, "DELETE", `${OFFSETS}?id=${id}`)).status).toBe(200);
    await btn(editGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The repayment no longer exists. Nothing was saved.");
    await ui.close();

    // C: the repayment is changed after the proposal.
    reset();
    visa = await addCard(request, "Visa", "SGD");
    id = await addOffset(request, "Alex", 80, visa, "2026-11");
    setReply(EDIT("Alex", { amount: 90 }));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "change Alex's repayment to 90");
    await expect(editGroup(ui.page)).toBeVisible();
    expect((await send(request, "PUT", `${OFFSETS}?id=${id}`, { note: "Alex", amount: 70, source: visa, month: "2026-11" })).status).toBe(200);
    await btn(editGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The repayment changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.");
    expect(await storedOffsets(request)).toMatchObject([{ amount: 70 }]);
    await ui.close();

    // D: the card is deleted after the proposal.
    reset();
    visa = await addCard(request, "Visa", "SGD");
    await addOffset(request, "Alex", 80, visa, "2026-11");
    setReply(EDIT("Alex", { amount: 90 }));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "change Alex's repayment to 90");
    await expect(editGroup(ui.page)).toBeVisible();
    expect((await send(request, "DELETE", `${CARDS}?id=${visa}`)).status).toBe(200);
    await btn(editGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The repayment no longer exists. Nothing was saved.");
    await ui.close();

    // E: Approve pressed twice at once.
    reset();
    await addCard(request, "Visa", "SGD");
    setReply(ADD("Alex", 80, "Visa", "November"));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "Alex paid me back 80 on Visa in November");
    await expect(addGroup(ui.page)).toBeVisible();
    const approve = btn(addGroup(ui.page), "Approve");
    await Promise.all([approve.click({ timeout: 3000 }).catch(() => undefined), approve.click({ force: true, noWaitAfter: true }).catch(() => undefined)]);
    await expect(logOf(ui.page)).toContainText(/Repayment added\.|The repayment was not saved/);
    await ui.page.reload();
    expect(await storedOffsets(request)).toHaveLength(1);
    await ui.close();
  });

  test("E2E-13: empty, blank and unmatched wording", async ({ browser, request }) => {
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    const seen = new Map<string, number>();
    async function asks(reply: unknown, text: string, expected: string): Promise<void> {
      setReply(reply);
      await sendInstruction(page, text);
      const n = (seen.get(expected) ?? 0) + 1;
      seen.set(expected, n);
      await expect(logOf(page).getByText(expected, { exact: true })).toHaveCount(n);
      await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    }
    await asks(EDIT("Alex", { amount: 90 }), "change Alex's repayment to 90", 'No repayment matching "Alex" was found. Nothing was changed.');
    await asks(DEL("Alex"), "delete Alex's repayment", 'No repayment matching "Alex" was found. Nothing was changed.');
    await asks(DEL(" "), "delete the repayment", 'No repayment matching "" was found. Nothing was changed.');

    const visa = await addCard(request, "Visa", "SGD");
    await addCard(request, "Amex", "USD");
    await addOffset(request, "Alex", 80, visa, "2026-11");
    await asks(EDIT("Alex", { amount: 80 }), "change Alex's repayment to 80", "That would not change the repayment. Nothing was changed.");
    const sourceQ = 'What is the card (Visa, Amex or Cash) of the repayment "Alex"?';
    await asks(ADD("Alex", 80, null, null), "Alex paid me back 80", sourceQ);
    await asks(ADD("Alex", 80, "Zed", null), "Alex paid me back 80 on Zed", sourceQ);
    await asks(ADD(null, 80, "Visa", null), "I was paid back 80", "What are the note and amount of this repayment?");
    await asks(ADD("Alex", null, "Visa", null), "Alex paid me back", 'What is the amount of the repayment "Alex"?');

    setReply(ADD("Alex", 80, "Vis", null));
    await sendInstruction(page, "Alex paid me back 80 on Vis");
    await expect(addGroup(page)).toHaveCount(1);
    await expect(field(addGroup(page), "Source")).toContainText("Visa");
    expect(offsetWrites(requests.slice(mark))).toEqual([]);
    await close();
  });

  test("E2E-14: a value the owner did not type is the unclear reply", async ({ browser, request }) => {
    await addCard(request, "Visa", "SGD");
    const amex = await addCard(request, "Amex", "USD");
    await addOffset(request, "Alex", 80, amex, "2026-11");
    const month = await sgMonth(request);
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    // Each row starts a fresh chat, so no earlier message backs a later one.
    async function fresh(reply: unknown, text: string): Promise<void> {
      await page.reload();
      await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
      setReply(reply);
      await sendInstruction(page, text);
    }
    const asked: [unknown, string, string][] = [
      [ADD("Alex", 80, "Visa", null), "add a repayment of 80 on Visa", "What are the note and amount of this repayment?"],
      [ADD("Alex", 90, "Visa", null), "Alex paid me back 80 on Visa", 'What is the amount of the repayment "Alex"?'],
      [ADD("Alex", 80, "Visa", null), "Alex paid me back 80", 'What is the card (Visa, Amex or Cash) of the repayment "Alex"?'],
      [EDIT("Alex", { amount: 99 }), "change Alex's repayment to 90", 'What is the amount of the repayment "Alex"?'],
    ];
    for (const [reply, text, question] of asked) {
      await fresh(reply, text);
      await expect(logOf(page).getByText(question, { exact: true })).toHaveCount(1);
      await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    }
    await fresh(ADD("Alex", 80, "Visa", "November"), "Alex paid me back 80 on Visa");
    const g = addGroup(page);
    await expect(g).toBeVisible();
    await expect(field(g, "Month")).toContainText(monthText(month));
    await expect(field(g, "Month")).toContainText("Suggested");
    expect(offsetWrites(requests.slice(mark))).toEqual([]);
    expect(await storedOffsets(request)).toHaveLength(1);
    await close();
  });

  test("E2E-15: a failed read is the plain unavailable reply", async ({ browser, request }) => {
    await seedHidden(request);
    setReply(DEL("Zq-Repay-Note"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "delete the Zq-Repay-Note repayment");
    await expect(delGroup(page)).toHaveCount(1);
    const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
    file.spendingUnreachable = true;
    fs.writeFileSync(DB_FILE, JSON.stringify(file));
    await sendInstruction(page, "delete the Zq-Repay-Note repayment");
    await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
    await expect(delGroup(page)).toHaveCount(1);
    await close();
    delete file.spendingUnreachable;
    fs.writeFileSync(DB_FILE, JSON.stringify(file));
    expect((await storedOffsets(request)).map((o) => o.note)).toContain("Zq-Repay-Note");
  });

  test("E2E-16: the proposals fit 375 px in both themes", async ({ browser, request }) => {
    const visa = await addCard(request, "Visa", "SGD");
    const amex = await addCard(request, "Amex", "USD");
    await addOffset(request, "Alex", 80, visa, "2026-11");
    await addOffset(request, "Alex", 60, amex, "2026-10");
    const { page, close } = await ownerPage(browser, 375);
    const long = "A".repeat(100);
    setReply(ADD(long, 80, "Visa", null));
    await sendInstruction(page, `${long} paid me back 80 on Visa`);
    await expect(addGroup(page)).toHaveCount(1);
    setReply(DEL("Alex"));
    await sendInstruction(page, "delete Alex's repayment");
    await expect(logOf(page)).toContainText("Which repayment do you mean");
    setReply(ADD("Alex", 0, "Visa", "November"));
    await sendInstruction(page, "Alex paid me back 0 on Visa in November");
    await expect(addGroup(page)).toHaveCount(2);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      expect(await logOf(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(field(addGroup(page).first(), "Month")).toContainText("Suggested");
      await expect(field(addGroup(page).last(), "Amount")).toContainText(AMOUNT_PROBLEM);
      await expect(field(addGroup(page).first(), "Note")).toContainText(long);
    }
    await close();
  });

  test("E2E-17: the cannot sentence names friend repayments", async ({ browser }) => {
    const { page, close } = await ownerPage(browser);
    setReply({ kind: "cannot" });
    await sendInstruction(page, "play some music");
    await expect(logOf(page)).toContainText(
      "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, set the monthly income or record a card's or Cash's spending for a month, add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.",
    );
    await close();
  });

  test("E2E-18: the instruction text names the kinds", async ({ browser, request }) => {
    await seedHidden(request);
    const { page, close } = await ownerPage(browser);
    setReply({ kind: "cannot" });
    await sendInstruction(page, "play some music");
    await expect(logOf(page)).toContainText("The assistant cannot do that yet.");
    await close();
    const entries = answerEntries();
    expect(entries.length).toBeGreaterThanOrEqual(1);
    const text = JSON.stringify(entries.map((e) => e.body));
    for (const word of ["repay-add", "repay-edit", "repay-delete", "note", "amount", "source", "month"]) {
      expect(text).toContain(word);
    }
    for (const h of ["41.23", "Netflix Premium 4K", "17.35", "5555", ...HIDDEN]) expect(text).not.toContain(h);
  });
});
