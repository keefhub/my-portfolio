import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

type Loose = Record<string, (...args: unknown[]) => unknown>;
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const TODAY = "2026-12-12";

// The stand-in reply file is shared, so every test of this file runs in one worker, one after another.
test.describe.configure({ mode: "default" });

test("E2E-01: monthOfWords, wordTyped and monthText read and show months", async () => {
  const m = await load("assistantMonth");
  const of = (value: string, today = TODAY) => m.monthOfWords(value, today);
  expect(of("November")).toBe("2026-11");
  expect(of("nov")).toBe("2026-11");
  expect(of("december")).toBe("2026-12");
  expect(of("January")).toBe("2026-01");
  expect(of("11")).toBe("2026-11");
  expect(of("2026-03")).toBe("2026-03");
  expect(of("March 2025")).toBe("2025-03");
  expect(of("November 1999")).toBe("1999-11");
  expect(of("Smarch")).toBeNull();
  expect(of("13")).toBeNull();
  expect(of("")).toBeNull();
  expect(of("December", "2026-01-05")).toBe("2025-12");
  expect(m.monthText("2026-11")).toBe("November 2026");
  expect(m.monthText("1999-12")).toBe("December 1999");
  const text = await load("assistantText");
  expect(text.wordTyped("November", "Visa spent 420 in November")).toBe(true);
  expect(text.wordTyped("November", "Visa spent 420")).toBe(false);
  expect(text.wordTyped("nov", "spent in Nov")).toBe(true);
});

test("E2E-02: matchSource finds a card or Cash and sourceQuestion names them", async () => {
  const s = await load("assistantMoneySource");
  const cards = [
    { id: "c1", name: "Visa", currency: "SGD" },
    { id: "c2", name: "Amex", currency: "USD" },
    { id: "c3", name: "Visa Debit", currency: "SGD" },
  ];
  const match = (typed: string) => s.matchSource(typed, cards) as { kind: string; item?: unknown; labels?: string[] };
  expect(match("amex")).toMatchObject({ kind: "one", item: { source: "c2", label: "Amex", currency: "USD" } });
  expect(match("Visa")).toMatchObject({ kind: "one", item: { source: "c1", label: "Visa", currency: "SGD" } });
  expect(match("debit")).toMatchObject({ kind: "one", item: { source: "c3" } });
  expect(match("cash")).toMatchObject({ kind: "one", item: { source: "cash", label: "Cash", currency: null } });
  expect(match("Mastercard").kind).toBe("none");
  expect(match("").kind).toBe("none");
  const many = match("a");
  expect(many.kind).toBe("many");
  expect(many.labels).toEqual(["Visa", "Amex", "Visa Debit", "Cash"]);
  expect(s.sourceQuestion("spending amount", null, cards)).toBe("What is the card (Visa, Amex, Visa Debit or Cash) of this spending amount?");
  expect(s.sourceQuestion("spending amount", null, [])).toBe("What is the card (Cash) of this spending amount?");
});

test("E2E-03: suggestedKeys and missingFacts know the income and spending subjects", async () => {
  const s = (await load("assistantSuggest")) as unknown as {
    suggestedKeys: (subject: string, values: unknown, words: string) => string[];
    missingFacts: (subject: string, values: unknown) => string[];
    isSuggestedKeys: (value: unknown) => boolean;
  };
  expect(s.suggestedKeys("income", { amount: 5000, currency: "SGD" }, "set the monthly income to 5000")).toEqual(["currency"]);
  expect(s.suggestedKeys("income", { amount: 5000, currency: "SGD" }, "set the monthly income to 5000 sgd")).toEqual([]);
  expect(s.suggestedKeys("spending", { month: "2026-12", amount: 420 }, "Visa spent 420")).toEqual(["month"]);
  expect(s.suggestedKeys("spending", { month: "November", amount: 420 }, "Visa spent 420 in November")).toEqual([]);
  expect(s.missingFacts("spending", { source: null, month: null, amount: null })).toEqual(["source", "amount"]);
  expect(s.missingFacts("income", { amount: null, currency: null })).toEqual(["amount"]);
  expect(s.isSuggestedKeys(["month"])).toBe(true);
  expect(s.isSuggestedKeys(["amount"])).toBe(false);
  expect(s.isSuggestedKeys(["source"])).toBe(false);
});

type Result = { ok: boolean; kind?: string };

test("E2E-04: approveIncome and approveSpending compare, check and write once", async () => {
  const a = (await load("assistantMoneyApprove")) as unknown as {
    approveIncome: (edit: unknown, store: unknown) => Promise<Result>;
    approveSpending: (edit: unknown, store: unknown) => Promise<Result>;
  };
  const incomeStore = (stored: unknown, fail = false) => {
    const saves: unknown[][] = [];
    return {
      saves,
      read: async () => stored,
      save: async (...args: unknown[]) => {
        if (fail) throw new Error("down");
        saves.push(args);
        return { amount: args[0], currency: args[1] };
      },
    };
  };
  const sgd = (amount: number) => ({ amount, currency: "SGD" });
  const edit = { before: sgd(4000), after: sgd(5000) };
  let st = incomeStore(sgd(4000));
  expect(await a.approveIncome(edit, st)).toEqual({ ok: true });
  expect(st.saves).toEqual([[5000, "SGD"]]);
  st = incomeStore(sgd(4100));
  expect(await a.approveIncome(edit, st)).toMatchObject({ ok: false, kind: "changed" });
  expect(st.saves).toHaveLength(0);
  st = incomeStore(sgd(4000), true);
  expect(await a.approveIncome(edit, st)).toMatchObject({ ok: false, kind: "not-saved" });
  st = incomeStore(null);
  expect(await a.approveIncome({ before: null, after: sgd(5000) }, st)).toEqual({ ok: true });
  expect(st.saves).toHaveLength(1);
  st = incomeStore(sgd(1));
  expect(await a.approveIncome({ before: null, after: sgd(5000) }, st)).toMatchObject({ ok: false, kind: "changed" });
  expect(st.saves).toHaveLength(0);
  st = incomeStore(sgd(4000));
  expect(await a.approveIncome({ before: sgd(4000), after: sgd(-1) }, st)).toMatchObject({ ok: false, kind: "not-saved" });
  expect(st.saves).toHaveLength(0);

  const spendStore = (stored: unknown[], failWith?: Error) => {
    const writes: unknown[] = [];
    const years: unknown[] = [];
    return {
      writes,
      years,
      listAmounts: async (year: unknown) => {
        years.push(year);
        return stored;
      },
      saveAmount: async (entry: unknown) => {
        if (failWith) throw failWith;
        writes.push(entry);
        return entry;
      },
    };
  };
  const row = (month: string, amount: number) => ({ source: "c1", month, amount });
  const sEdit = { source: "c1", month: "2026-11", before: 300, after: 420 };
  let sp = spendStore([row("2026-11", 300), row("2026-10", 50)]);
  expect(await a.approveSpending(sEdit, sp)).toEqual({ ok: true });
  expect(sp.writes).toEqual([row("2026-11", 420)]);
  expect(sp.years).toContain(2026);
  sp = spendStore([row("2026-11", 310)]);
  expect(await a.approveSpending(sEdit, sp)).toMatchObject({ ok: false, kind: "changed" });
  expect(sp.writes).toHaveLength(0);
  const none = { source: "c1", month: "2026-11", before: null, after: 420 };
  sp = spendStore([], Object.assign(new Error("gone"), { name: "SpendingAmountCardGone" }));
  expect(await a.approveSpending(none, sp)).toMatchObject({ ok: false, kind: "gone" });
  sp = spendStore([], new Error("down"));
  expect(await a.approveSpending(none, sp)).toMatchObject({ ok: false, kind: "not-saved" });
  expect(sp.writes).toHaveLength(0);
});

// ---- Step 3: the income, end to end ----
const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SESSION_COOKIE = "authjs.session-token";
const INCOME = "/api/admin/subscriptions/income/";
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const CHANGED_INCOME = "The income changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.";

async function cookie(): Promise<string> {
  const token = await encode({ token: { ...OWNER }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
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
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}
async function api(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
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
const putIncome = async (request: APIRequestContext, amount: number, currency: string): Promise<void> => {
  expect((await api(request, "PUT", INCOME, { amount, currency })).status).toBe(200);
};
const storedIncome = async (request: APIRequestContext): Promise<unknown> => {
  const j = (await api(request, "GET", INCOME)).json as { income?: unknown } | null;
  return j?.income ?? null;
};
type Recorded = { method: string; path: string; body: string | null };
async function ownerPage(browser: Browser) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
  const value = (await cookie()).slice((SESSION_COOKIE + "=").length);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => requests.push({ method: r.method(), path: new URL(r.url()).pathname, body: r.postData() }));
  await page.goto("/bright-warm-greenhouse/");
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const fld = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const button = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendText(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const incomeReply = (amount: number | null, currency: string | null) => ({ kind: "income-set", amount, currency });
const incomeCard = (page: Page): Locator => grp(page, "Proposed income change");
const incomeWrites = (requests: Recorded[]): Recorded[] => requests.filter((r) => r.path.startsWith(INCOME) && r.method !== "GET");
async function sectionIncome(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
  return page.getByRole("group", { name: "Monthly income", exact: true });
}

test.describe("assistant income browser flows", () => {
  test.describe.configure({ mode: "default" });
  test.beforeEach(() => reset());

  test("E2E-05: Owner sets the monthly income and approves it", async ({ browser, request }) => {
    await putIncome(request, 4000, "SGD");
    setReply(incomeReply(5000, "SGD"));
    const { page, requests, close } = await ownerPage(browser);
    await sendText(page, "set my monthly income to 5000 SGD");
    const card = incomeCard(page);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Proposed income change");
    await expect(card).toContainText("Change to the monthly income");
    await expect(fld(card, "Monthly income")).toContainText("Before: SGD 4,000.00");
    await expect(fld(card, "Monthly income")).toContainText("After: SGD 5,000.00");
    await expect(fld(card, "Currency")).toContainText("SGD");
    await expect(fld(card, "Currency")).not.toContainText("Suggested");
    await expect(button(card, "Approve")).toBeEnabled();
    expect(await storedIncome(request)).toMatchObject({ amount: 4000, currency: "SGD" });
    expect(incomeWrites(requests)).toEqual([]);
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("Income saved.");
    const writes = incomeWrites(requests);
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe("PUT");
    expect(JSON.parse(writes[0].body ?? "{}")).toEqual({ amount: 5000, currency: "SGD" });
    await page.reload();
    await expect(await sectionIncome(page)).toContainText("SGD 5,000.00");
    await close();
  });

  test("E2E-06: Owner sets the income without naming a currency", async ({ browser }) => {
    setReply(incomeReply(5000, null));
    const { page, close } = await ownerPage(browser);
    await sendText(page, "set my monthly income to 5000");
    const card = incomeCard(page);
    await expect(card).toBeVisible();
    await expect(fld(card, "Monthly income")).toContainText("Before: Not set");
    await expect(fld(card, "Monthly income")).toContainText("After: SGD 5,000.00");
    await expect(fld(card, "Monthly income")).not.toContainText("Suggested");
    await expect(fld(card, "Currency")).toContainText("SGD");
    await expect(fld(card, "Currency")).toContainText("Suggested");
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("Income saved.");
    await page.reload();
    await expect(await sectionIncome(page)).toContainText("SGD 5,000.00");

    setReply(incomeReply(5000, "EUR"));
    await page.reload();
    await sendText(page, "set my monthly income to 5000 EUR");
    const second = incomeCard(page);
    await expect(second).toBeVisible();
    await expect(fld(second, "Currency")).toContainText("EUR");
    await expect(fld(second, "Currency")).not.toContainText("Suggested");
    await close();
  });

  test("E2E-07: Owner asks for an amount the section cannot hold", async ({ browser, request }) => {
    await putIncome(request, 4000, "SGD");
    const { page, requests, close } = await ownerPage(browser);
    const atMost = "The income can be at most 1,000,000,000.";
    const cases: { v: string; currency: string; shown: string; problem: string | null; row: string }[] = [
      { v: "2000000000", currency: "SGD", shown: "SGD 2000000000", problem: atMost, row: "Monthly income" },
      { v: "-5", currency: "SGD", shown: "SGD -5", problem: "The income cannot be negative.", row: "Monthly income" },
      { v: "100.555", currency: "SGD", shown: "SGD 100.555", problem: "The income can have at most two decimals.", row: "Monthly income" },
      { v: "1000000000", currency: "SGD", shown: "SGD 1,000,000,000.00", problem: null, row: "Monthly income" },
      { v: "1000000000.01", currency: "SGD", shown: "SGD 1000000000.01", problem: atMost, row: "Monthly income" },
      { v: "0", currency: "SGD", shown: "SGD 0.00", problem: null, row: "Monthly income" },
    ];
    for (const c of cases) {
      setReply(incomeReply(Number(c.v), c.currency));
      const before = await incomeCard(page).count();
      await sendText(page, `set my monthly income to ${c.v} ${c.currency}`);
      await expect(incomeCard(page)).toHaveCount(before + 1);
      const card = incomeCard(page).last();
      await expect(fld(card, c.row)).toContainText(c.shown);
      if (c.problem) {
        await expect(fld(card, c.row)).toContainText(`Problem: ${c.problem}`);
        await expect(button(card, "Approve")).toBeDisabled();
      } else {
        await expect(card).not.toContainText("Problem:");
      }
    }
    // A currency the site does not hold is asked about, with no card.
    await expect(incomeCard(page)).toHaveCount(6);
    setReply(incomeReply(5000, "CHF"));
    await sendText(page, "set my monthly income to 5000 CHF");
    await expect(logOf(page)).toContainText('"CHF" was not understood. What is the currency of this monthly income?');
    await expect(incomeCard(page)).toHaveCount(6);
    expect(incomeWrites(requests)).toEqual([]);
    expect(await storedIncome(request)).toMatchObject({ amount: 4000, currency: "SGD" });
    await close();
  });

  test("E2E-08: Owner rejects a proposal", async ({ browser, request }) => {
    await putIncome(request, 4000, "SGD");
    setReply(incomeReply(5000, "SGD"));
    const { page, requests, close } = await ownerPage(browser);
    await sendText(page, "set my monthly income to 5000 SGD");
    const card = incomeCard(page);
    await expect(card).toBeVisible();
    await button(card, "Reject").click();
    await expect(logOf(page)).toContainText("Nothing was changed.");
    await expect(card).toContainText("Rejected");
    expect(incomeWrites(requests)).toEqual([]);
    await page.reload();
    await expect(await sectionIncome(page)).toContainText("SGD 4,000.00");
    await close();
  });

  test("E2E-09: a failed save, a changed income and an unchanged one", async ({ browser, request }) => {
    // Case A: the first PUT fails.
    await putIncome(request, 4000, "SGD");
    setReply(incomeReply(5000, "SGD"));
    let { page, requests, close } = await ownerPage(browser);
    let fail = true;
    await page.route("**/api/admin/subscriptions/income/", async (route) => {
      if (route.request().method() === "PUT" && fail) {
        fail = false;
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ problem: "unavailable" }) });
      } else {
        await route.continue();
      }
    });
    await sendText(page, "set my monthly income to 5000 SGD");
    let card = incomeCard(page);
    await expect(card).toBeVisible();
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("The income was not saved. Try again.");
    await expect(button(card, "Approve")).toBeEnabled();
    expect(await storedIncome(request)).toMatchObject({ amount: 4000, currency: "SGD" });
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("Income saved.");
    expect(await storedIncome(request)).toMatchObject({ amount: 5000, currency: "SGD" });
    await page.reload();
    await expect(await sectionIncome(page)).toContainText("SGD 5,000.00");
    await close();

    // Case B: the income changed elsewhere before Approve.
    reset();
    await putIncome(request, 4000, "SGD");
    setReply(incomeReply(5000, "SGD"));
    ({ page, requests, close } = await ownerPage(browser));
    await sendText(page, "set my monthly income to 5000 SGD");
    card = incomeCard(page);
    await expect(card).toBeVisible();
    await putIncome(request, 4100, "SGD");
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText(CHANGED_INCOME);
    expect(incomeWrites(requests)).toEqual([]);
    expect(await storedIncome(request)).toMatchObject({ amount: 4100, currency: "SGD" });
    await close();

    // Case C: unchanged value.
    reset();
    await putIncome(request, 5000, "SGD");
    setReply(incomeReply(5000, "SGD"));
    ({ page, close } = await ownerPage(browser));
    await sendText(page, "set my monthly income to 5000 SGD");
    card = incomeCard(page);
    await expect(card).toBeVisible();
    await expect(fld(card, "Monthly income")).toContainText("Unchanged: SGD 5,000.00");
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("Income saved.");
    expect(await storedIncome(request)).toMatchObject({ amount: 5000, currency: "SGD" });
    await page.reload();
    await expect(await sectionIncome(page)).toContainText("SGD 5,000.00");
    await close();

    // Case D: no income at proposal time, set elsewhere before Approve.
    reset();
    setReply(incomeReply(5000, "SGD"));
    ({ page, requests, close } = await ownerPage(browser));
    await sendText(page, "set my monthly income to 5000 SGD");
    card = incomeCard(page);
    await expect(card).toBeVisible();
    await putIncome(request, 3000, "SGD");
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText(CHANGED_INCOME);
    expect(incomeWrites(requests)).toEqual([]);
    expect(await storedIncome(request)).toMatchObject({ amount: 3000, currency: "SGD" });
    await close();
  });

  test("E2E-10: typed-in checks", async ({ browser }) => {
    const { page, requests, close } = await ownerPage(browser);
    const askAmount = logOf(page).getByText("What is the amount of this monthly income?");
    setReply(incomeReply(5000, null));
    await sendText(page, "set my monthly income");
    await expect(askAmount).toHaveCount(1);
    await expect(incomeCard(page)).toHaveCount(0);

    setReply(incomeReply(null, null));
    await sendText(page, "set my monthly income");
    await expect(askAmount).toHaveCount(2);
    await expect(incomeCard(page)).toHaveCount(0);

    setReply(incomeReply(5000, null));
    await sendText(page, "set my monthly income to 5,000");
    await expect(incomeCard(page)).toHaveCount(1);
    await expect(fld(incomeCard(page).first(), "Monthly income")).toContainText("After: SGD 5,000.00");

    setReply(incomeReply(5000, "USD"));
    await sendText(page, "set my monthly income to 5000");
    await expect(incomeCard(page)).toHaveCount(2);
    const untyped = incomeCard(page).last();
    await expect(fld(untyped, "Currency")).toContainText("SGD");
    await expect(fld(untyped, "Currency")).toContainText("Suggested");
    await expect(untyped).not.toContainText("USD");
    expect(incomeWrites(requests)).toEqual([]);
    await close();
  });
});

// ---- Step 4: the monthly spending, end to end ----
const SPENDING = "/api/admin/subscriptions/spending/";
const CARDS = "/api/admin/subscriptions/cards/";
const SUBS = "/api/admin/subscriptions/";
const ROUTE = "/api/admin/assistant/";
const NOT_AVAILABLE = "The assistant is not available right now. Nothing was changed.";
const BAD_AMOUNT = "The amount is not valid. Use a number from 0 to 1,000,000,000 with at most two decimals.";
const spendReply = (source: string | null, month: string | null, amount: number | null, currency: string | null = null) => ({
  kind: "spend-set",
  source,
  month,
  amount,
  currency,
});
const spendCard = (page: Page): Locator => grp(page, "Proposed spending");
const spendWrites = (requests: Recorded[]): Recorded[] => requests.filter((r) => r.path.startsWith(SPENDING) && r.method !== "GET");
const addCard = async (request: APIRequestContext, name: string, currency = "SGD"): Promise<string> => {
  const r = await api(request, "POST", CARDS, { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
};
const putAmount = async (request: APIRequestContext, source: string, month: string, amount: number): Promise<void> => {
  expect((await api(request, "PUT", SPENDING, { source, month, amount })).status).toBe(200);
};
type Amount = { source: string; month: string; amount: number };
const amountsOf = async (request: APIRequestContext): Promise<Amount[]> =>
  ((await api(request, "GET", `${SPENDING}?year=2026`)).json as { amounts: Amount[] }).amounts;
const received = (): { body: Record<string, unknown> }[] => {
  const file = path.join(ANSWER_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as { body: Record<string, unknown> })
    .filter((e) => e.body?.model === "claude-sonnet-5-5");
};
function setFault(name: string, on: boolean): void {
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  if (on) file[name] = true;
  else delete file[name];
  fs.writeFileSync(DB_FILE, JSON.stringify(file));
}

test.describe("assistant spending browser flows", () => {
  test.describe.configure({ mode: "default" });
  test.beforeEach(() => reset());

  test("E2E-11: Owner records a month's spending for a card that already has an amount", async ({ browser, request }) => {
    const c1 = await addCard(request, "Visa");
    await putAmount(request, c1, "2026-11", 300);
    await putAmount(request, c1, "2026-10", 250);
    setReply(spendReply("Visa", "November", 420));
    const { page, requests, close } = await ownerPage(browser);
    await sendText(page, "Visa spent 420 in November");
    const card = spendCard(page);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Proposed spending");
    await expect(card).toContainText("Spending for Visa in November 2026");
    await expect(fld(card, "Card")).toContainText("Visa");
    await expect(fld(card, "Month")).toContainText("November 2026");
    await expect(fld(card, "Month")).not.toContainText("Suggested");
    await expect(fld(card, "Amount")).toContainText("Before: SGD 300.00");
    await expect(fld(card, "Amount")).toContainText("After: SGD 420.00");
    await expect(fld(card, "Amount")).not.toContainText("Suggested");
    await expect(button(card, "Approve")).toBeEnabled();
    expect((await amountsOf(request)).find((a) => a.month === "2026-11")?.amount).toBe(300);
    expect(spendWrites(requests)).toEqual([]);
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("Amount saved.");
    const writes = spendWrites(requests);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0].body ?? "{}")).toEqual({ source: c1, month: "2026-11", amount: 420 });
    await page.reload();
    const after = await amountsOf(request);
    expect(after.find((a) => a.month === "2026-11")?.amount).toBe(420);
    expect(after.find((a) => a.month === "2026-10")?.amount).toBe(250);
    await close();
  });

  test("E2E-12: Owner records spending without naming the month", async ({ browser, request }) => {
    const c1 = await addCard(request, "Visa");
    setReply(spendReply("Visa", null, 420));
    const { page, close } = await ownerPage(browser);
    await sendText(page, "Visa spent 420");
    const card = spendCard(page);
    await expect(card).toBeVisible();
    await expect(fld(card, "Month")).toContainText("December 2026");
    await expect(fld(card, "Month")).toContainText("Suggested");
    await expect(fld(card, "Amount")).toContainText("Before: None recorded");
    await expect(fld(card, "Amount")).toContainText("After: SGD 420.00");
    await expect(fld(card, "Amount")).not.toContainText("Suggested");
    await expect(fld(card, "Card")).not.toContainText("Suggested");
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("Amount saved.");
    expect(await amountsOf(request)).toEqual([expect.objectContaining({ source: c1, month: "2026-12", amount: 420 })]);
    await page.reload();
    setReply(spendReply("Visa", "December 2026", 420));
    await sendText(page, "Visa spent 420 in December 2026");
    const second = spendCard(page);
    await expect(second).toBeVisible();
    await expect(fld(second, "Month")).toContainText("December 2026");
    await expect(fld(second, "Month")).not.toContainText("Suggested");
    await close();
  });

  test("E2E-13: Owner asks for an amount the section cannot hold", async ({ browser, request }) => {
    await addCard(request, "Visa");
    await putIncome(request, 4000, "EUR");
    const { page, requests, close } = await ownerPage(browser);
    type Case = { text: string; reply: unknown; row: string; shown: string | null; problem: string | null };
    const cases: Case[] = [
      { text: "Visa spent -1 in November", reply: spendReply("Visa", "November", -1), row: "Amount", shown: "SGD -1", problem: BAD_AMOUNT },
      { text: "Visa spent 1000000000.01 in November", reply: spendReply("Visa", "November", 1000000000.01), row: "Amount", shown: "SGD 1000000000.01", problem: BAD_AMOUNT },
      { text: "Visa spent 12.345 in November", reply: spendReply("Visa", "November", 12.345), row: "Amount", shown: "SGD 12.345", problem: BAD_AMOUNT },
      { text: "Visa spent 1000000000 in November", reply: spendReply("Visa", "November", 1000000000), row: "Amount", shown: "SGD 1,000,000,000.00", problem: null },
      { text: "Visa spent 0 in November", reply: spendReply("Visa", "November", 0), row: "Amount", shown: "SGD 0.00", problem: null },
      { text: "Visa spent 90 EUR in November", reply: spendReply("Visa", "November", 90, "EUR"), row: "Amount", shown: null, problem: "Visa amounts are in SGD, not EUR." },
      { text: "Cash spent 60 SGD in March", reply: spendReply("cash", "March", 60, "SGD"), row: "Amount", shown: null, problem: "Cash amounts are in EUR, not SGD." },
      { text: "Visa spent 5 in 1999-12", reply: spendReply("Visa", "1999-12", 5), row: "Month", shown: "December 1999", problem: "Choose a month from January 2000 to December 2100." },
    ];
    for (const c of cases) {
      setReply(c.reply);
      const before = await spendCard(page).count();
      await sendText(page, c.text);
      await expect(spendCard(page)).toHaveCount(before + 1);
      const card = spendCard(page).last();
      if (c.shown) await expect(fld(card, c.row)).toContainText(c.shown);
      if (c.problem) {
        await expect(fld(card, c.row)).toContainText(`Problem: ${c.problem}`);
        await expect(button(card, "Approve")).toBeDisabled();
      } else {
        await expect(card).not.toContainText("Problem:");
        await expect(button(card, "Approve")).toBeEnabled();
      }
    }
    expect(spendWrites(requests)).toEqual([]);
    expect(await amountsOf(request)).toEqual([]);
    await close();
  });

  test("E2E-14: Owner names a card that matches no single card", async ({ browser, request }) => {
    await addCard(request, "Visa");
    await addCard(request, "Amex");
    let { page, close } = await ownerPage(browser);
    const askText = "What is the card (Visa, Amex or Cash) of this spending amount?";
    setReply(spendReply("Mastercard", "March", 90));
    await sendText(page, "Mastercard spent 90 in March");
    await expect(logOf(page)).toContainText(askText);
    await expect(spendCard(page)).toHaveCount(0);
    setReply(spendReply(null, "March", 90));
    await sendText(page, "spent 90 in March");
    await expect(logOf(page).getByText(askText)).toHaveCount(2);
    setReply(spendReply("Visa", "March", 90));
    await sendText(page, "spent 90 in March");
    await expect(logOf(page).getByText(askText)).toHaveCount(3);
    setReply(spendReply("Visa", "March", null));
    await sendText(page, "Visa spent in March");
    await expect(logOf(page)).toContainText('What is the amount of the spending "Visa"?');
    await expect(spendCard(page)).toHaveCount(0);
    expect(await amountsOf(request)).toEqual([]);
    await close();

    reset();
    await addCard(request, "Visa Gold");
    await addCard(request, "Visa Debit");
    ({ page, close } = await ownerPage(browser));
    setReply(spendReply("Visa", "March", 90));
    await sendText(page, "Visa spent 90 in March");
    await expect(logOf(page)).toContainText('Which card do you mean: "Visa Gold" or "Visa Debit"? Nothing was changed.');
    await expect(spendCard(page)).toHaveCount(0);
    await sendText(page, "Gold");
    await expect(spendCard(page)).toHaveCount(1);
    await expect(fld(spendCard(page), "Card")).toContainText("Visa Gold");
    expect(received()).toHaveLength(1);
    expect(await amountsOf(request)).toEqual([]);
    await close();
  });

  test("E2E-15: Owner rejects a proposal, and a failed, a changed and a gone card", async ({ browser, request }) => {
    const CHANGED = "The amount changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.";
    // A: reject
    let c1 = await addCard(request, "Visa");
    await putAmount(request, c1, "2026-11", 300);
    setReply(spendReply("Visa", "November", 420));
    let { page, requests, close } = await ownerPage(browser);
    await sendText(page, "Visa spent 420 in November");
    let card = spendCard(page);
    await expect(card).toBeVisible();
    await button(card, "Reject").click();
    await expect(logOf(page)).toContainText("Nothing was changed.");
    expect(spendWrites(requests)).toEqual([]);
    expect((await amountsOf(request))[0].amount).toBe(300);
    await close();

    // B: failed save
    reset();
    c1 = await addCard(request, "Visa");
    await putAmount(request, c1, "2026-11", 300);
    setReply(spendReply("Visa", "November", 420));
    ({ page, requests, close } = await ownerPage(browser));
    let fail = true;
    await page.route("**/api/admin/subscriptions/spending/", async (route) => {
      if (route.request().method() === "PUT" && fail) {
        fail = false;
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ problem: "unavailable" }) });
      } else await route.continue();
    });
    await sendText(page, "Visa spent 420 in November");
    card = spendCard(page);
    await expect(card).toBeVisible();
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("The amount was not saved. Try again.");
    await expect(button(card, "Approve")).toBeEnabled();
    expect((await amountsOf(request))[0].amount).toBe(300);
    await close();

    // C: changed elsewhere
    reset();
    c1 = await addCard(request, "Visa");
    await putAmount(request, c1, "2026-11", 300);
    setReply(spendReply("Visa", "November", 420));
    ({ page, requests, close } = await ownerPage(browser));
    await sendText(page, "Visa spent 420 in November");
    card = spendCard(page);
    await expect(card).toBeVisible();
    await putAmount(request, c1, "2026-11", 310);
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText(CHANGED);
    expect(spendWrites(requests)).toEqual([]);
    expect((await amountsOf(request))[0].amount).toBe(310);
    await close();

    // D: card gone
    reset();
    c1 = await addCard(request, "Visa");
    setReply(spendReply("Visa", "November", 420));
    ({ page, requests, close } = await ownerPage(browser));
    await sendText(page, "Visa spent 420 in November");
    card = spendCard(page);
    await expect(card).toBeVisible();
    expect((await api(request, "DELETE", `${CARDS}?id=${c1}`)).status).toBe(200);
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("The card no longer exists. Nothing was saved.");
    await close();

    // E: unchanged
    reset();
    c1 = await addCard(request, "Visa");
    await putAmount(request, c1, "2026-11", 420);
    setReply(spendReply("Visa", "November", 420));
    ({ page, requests, close } = await ownerPage(browser));
    await sendText(page, "Visa spent 420 in November");
    card = spendCard(page);
    await expect(card).toBeVisible();
    await expect(fld(card, "Amount")).toContainText("Unchanged: SGD 420.00");
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("Amount saved.");
    expect((await amountsOf(request))[0].amount).toBe(420);
    await close();
  });

  test("E2E-16: Cash", async ({ browser, request }) => {
    await putIncome(request, 4000, "EUR");
    await addCard(request, "Visa");
    await addCard(request, "Cash Back");
    setReply(spendReply("cash", "March", 60));
    let { page, requests, close } = await ownerPage(browser);
    await sendText(page, "Cash spent 60 in March");
    let card = spendCard(page);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Spending for Cash in March 2026");
    await expect(fld(card, "Card")).toContainText("Cash");
    await expect(fld(card, "Month")).toContainText("March 2026");
    await expect(fld(card, "Month")).not.toContainText("Suggested");
    await expect(fld(card, "Amount")).toContainText("Before: None recorded");
    await expect(fld(card, "Amount")).toContainText("After: EUR 60.00");
    await button(card, "Approve").click();
    await expect(logOf(page)).toContainText("Amount saved.");
    const writes = spendWrites(requests);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0].body ?? "{}")).toEqual({ source: "cash", month: "2026-03", amount: 60 });
    expect((await amountsOf(request)).find((a) => a.source === "cash" && a.month === "2026-03")?.amount).toBe(60);
    await sendText(page, "cash spent 60 in March");
    card = spendCard(page).last();
    await expect(card).toContainText("Spending for Cash in March 2026");
    await expect(fld(card, "Card")).not.toContainText("Back");
    await close();

    reset();
    await addCard(request, "Visa");
    setReply(spendReply("cash", "March", 60));
    ({ page, requests, close } = await ownerPage(browser));
    await sendText(page, "Cash spent 60 in March");
    card = spendCard(page);
    await expect(card).toBeVisible();
    await expect(fld(card, "Amount")).toContainText("After: SGD 60.00");
    await close();
  });

  test("E2E-17: No stored figure leaves the site while the owner works with income and spending", async ({ browser, request }) => {
    await putIncome(request, 4321.09, "EUR");
    const hidden = await addCard(request, "Zq-Card-Hidden", "EUR");
    await addCard(request, "Visa");
    await putAmount(request, hidden, "2026-06", 88.88);
    expect((await api(request, "POST", SUBS, { name: "Netflix Premium 4K", price: 17.35, currency: "EUR", period: "monthly", day: 14, month: null })).status).toBe(200);

    const body = JSON.stringify({ instruction: "set my monthly income to 5000 SGD" });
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
    expect(received()).toHaveLength(0);

    const { page, close } = await ownerPage(browser);
    setReply(incomeReply(5000, "SGD"));
    await sendText(page, "set my monthly income to 5000 SGD");
    await expect(incomeCard(page)).toBeVisible();
    setReply(spendReply("Visa", "November", 420));
    await sendText(page, "Visa spent 420 in November");
    await expect(spendCard(page)).toBeVisible();
    await close();

    const entries = received();
    expect(entries).toHaveLength(2);
    const text = JSON.stringify(entries.map((e) => e.body));
    expect(text).toContain("set my monthly income to 5000 SGD");
    expect(text).toContain("Visa spent 420 in November");
    for (const h of ["Zq-Card-Hidden", "4321.09", "88.88", "Netflix Premium 4K", "17.35"]) expect(text).not.toContain(h);

    const status = JSON.stringify((await api(request, "GET", "/api/admin/publish/status/")).json);
    for (const h of ["Zq-Card-Hidden", "4321.09", "Visa"]) expect(status).not.toContain(h);
    for (const p of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
      const t = await (await request.get(p)).text();
      for (const h of ["Zq-Card-Hidden", "4321.09"]) expect(t).not.toContain(h);
    }
  });

  test("E2E-18: Failed reads answer plainly and the next try works", async ({ browser, request }) => {
    await putIncome(request, 4000, "SGD");
    await addCard(request, "Visa");
    const { page, close } = await ownerPage(browser);
    setReply(incomeReply(5000, "SGD"));
    setFault("subscriptionIncomeUnreachable", true);
    await sendText(page, "set my monthly income to 5000 SGD");
    await expect(logOf(page).getByText(NOT_AVAILABLE)).toHaveCount(1);
    await expect(incomeCard(page)).toHaveCount(0);
    setFault("subscriptionIncomeUnreachable", false);

    setReply(spendReply("Visa", "November", 420));
    setFault("spendingUnreachable", true);
    await sendText(page, "Visa spent 420 in November");
    await expect(logOf(page).getByText(NOT_AVAILABLE)).toHaveCount(2);
    await expect(spendCard(page)).toHaveCount(0);
    setFault("spendingUnreachable", false);
    expect(await amountsOf(request)).toEqual([]);

    await sendText(page, "Visa spent 420 in November");
    await expect(spendCard(page)).toHaveCount(1);
    await expect(button(spendCard(page), "Approve")).toBeEnabled();
    await close();
  });

  test("E2E-19: the proposals fit 375 px in both themes", async ({ browser, request }) => {
    await putIncome(request, 4000, "EUR");
    await addCard(request, "Visa");
    const { page, close } = await ownerPage(browser);
    await page.setViewportSize({ width: 375, height: 800 });
    setReply(incomeReply(2000000000, "SGD"));
    await sendText(page, "set my monthly income to 2000000000 SGD");
    await expect(incomeCard(page)).toHaveCount(1);
    setReply(spendReply("cash", "March", 60, "SGD"));
    await sendText(page, "Cash spent 60 SGD in March");
    await expect(spendCard(page)).toHaveCount(1);
    setReply(spendReply("Visa", null, 420));
    await sendText(page, "Visa spent 420");
    await expect(spendCard(page)).toHaveCount(2);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      expect(await logOf(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(fld(incomeCard(page).first(), "Monthly income")).toContainText("Problem: The income can be at most 1,000,000,000.");
      await expect(fld(spendCard(page).first(), "Amount")).toContainText("Problem: Cash amounts are in EUR, not SGD.");
      await expect(fld(spendCard(page).last(), "Month")).toContainText("Suggested");
    }
    await close();
  });

  test("E2E-20: the cannot sentence names the income and spending", async ({ browser }) => {
    setReply({ kind: "cannot" });
    const { page, close } = await ownerPage(browser);
    await sendText(page, "play some music");
    await expect(logOf(page)).toContainText(
      "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, set the monthly income or record a card's or Cash's spending for a month, add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.",
    );
    await close();
  });
});
