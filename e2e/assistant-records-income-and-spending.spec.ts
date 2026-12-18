import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

type Loose = Record<string, (...args: unknown[]) => unknown>;
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const TODAY = "2026-12-12";

test("E2E-01: monthOfWords, monthWordTyped and monthText read and show months", async () => {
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
  expect(m.monthWordTyped("November", "Visa spent 420 in November")).toBe(true);
  expect(m.monthWordTyped("November", "Visa spent 420")).toBe(false);
  expect(m.monthWordTyped("nov", "spent in Nov")).toBe(true);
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
const UNCLEAR_INCOME = "The assistant could not prepare an income change from that. Nothing was changed. Try rewording it.";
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
      { v: "5000", currency: "CHF", shown: "CHF", problem: "Choose a currency from the list.", row: "Currency" },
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
    setReply(incomeReply(5000, null));
    await sendText(page, "set my monthly income");
    await expect(logOf(page)).toContainText(UNCLEAR_INCOME);
    await expect(incomeCard(page)).toHaveCount(0);

    setReply(incomeReply(null, null));
    await sendText(page, "set my monthly income");
    await expect(logOf(page)).toContainText("What is the amount of this monthly income?");
    await expect(incomeCard(page)).toHaveCount(0);

    setReply(incomeReply(5000, null));
    await sendText(page, "set my monthly income to 5,000");
    await expect(incomeCard(page)).toHaveCount(1);
    await expect(fld(incomeCard(page).first(), "Monthly income")).toContainText("After: SGD 5,000.00");

    setReply(incomeReply(5000, "USD"));
    await sendText(page, "set my monthly income to 5000");
    await expect(logOf(page).getByText(UNCLEAR_INCOME)).toHaveCount(2);
    await expect(incomeCard(page)).toHaveCount(1);
    expect(incomeWrites(requests)).toEqual([]);
    await close();
  });
});
