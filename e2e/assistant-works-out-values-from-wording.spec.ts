import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { formatDay } from "../src/lib/admin/calendar";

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
const CERTS = "/api/admin/certifications/";
const EXPERIENCE = "/api/admin/experience/";
const PROJECTS = "/api/admin/projects/";
const TECH = "/api/admin/tech-stack/";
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

test("E2E-07: a part that cannot be read is named and asked about", async () => {
  const { readFacts } = await load("assistantWorkedOut");
  const { factQuestion } = await load("assistantQuestion");
  type Facts = { worked: unknown[]; suggested: string[]; absent: string[]; unread: { key: string; words: string }[] };
  const read = (values: Record<string, unknown>, from: unknown[], ownerWords: string): Facts =>
    readFacts({
      facts: { amount: "number", currency: "choice" },
      values,
      from,
      earlier: [],
      ownerWords,
      today: TODAY,
      subject: "income",
    }) as unknown as Facts;

  const unread = read(
    { amount: 5, currency: "THB" },
    [
      { field: "amount", words: "five or six" },
      { field: "currency", words: "baht" },
    ],
    "set my income to five or six baht",
  ).unread;
  expect(unread).toHaveLength(2);
  expect(unread).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: "currency", words: "baht" }),
      expect.objectContaining({ key: "amount", words: "five or six" }),
    ]),
  );
  expect(factQuestion("monthly income", null, [{ key: "amount", words: "five or six" }], [])).toBe(
    '"five or six" was not understood. What is the amount of this monthly income?',
  );

  // A figure is typed only as the whole figure: "120k" never types 12.
  const partial = read({ amount: 12 }, [], "set my income to 120k");
  expect(partial.absent).toContain("amount");
  expect(partial.worked).toEqual([]);

  // A number word after the figure is part of it: "120 thousand" never types 120.
  const short = read({ amount: 120 }, [], "set my income to 120 thousand");
  expect(short.absent).toContain("amount");
  expect(short.worked).toEqual([]);
  const whole = read({ amount: 120000 }, [], "set my income to 120 thousand");
  expect(whole.absent).not.toContain("amount");
  expect(whole.worked).toEqual([expect.objectContaining({ key: "amount", words: "120 thousand" })]);

  // Quoted words are the owner's only as whole words and figures, not a part of a longer one.
  const parts: [number, string, string][] = [
    [12, "12", "set my income to 120k"],
    [10, "ten", "I often change my income"],
    [5, "five", "set my income to five hundred"],
  ];
  for (const [amount, words, ownerWords] of parts) {
    const fragment = read({ amount }, [{ field: "amount", words }], ownerWords);
    expect(fragment.absent, ownerWords).toContain("amount");
    expect(fragment.worked, ownerWords).toEqual([]);
  }

  // The modal "may" is no month, and "mar" is not a part of "market".
  const month = (value: string, from: unknown[], ownerWords: string): Facts =>
    readFacts({ facts: { month: "month" }, values: { month: value }, from, earlier: [], ownerWords, today: TODAY, subject: "spending" }) as unknown as Facts;
  expect(month("May", [], "I may have spent 50 on DBS").worked).toEqual([]);
  expect(month("May", [{ field: "month", words: "may" }], "I may have spent 50 on DBS").worked).toEqual([]);
  expect(month("mar", [], "spent 50 at the market").worked).toEqual([]);
  expect(month("May", [{ field: "month", words: "May" }], "I spent 50 on DBS in May").worked).toHaveLength(1);
});

test("E2E-08: the reply's quoted words are read apart from its values, and marks are checked", async () => {
  const { parseModelText } = await load("assistantParse");
  const { isReplyMarks, workedText } = await load("assistantWorkedOut");
  type Reply = { kind: string | null; value: Record<string, unknown>; from?: unknown };
  const parse = (value: unknown): Reply => parseModelText(JSON.stringify(value), []) as unknown as Reply;
  const task = { kind: "task", title: "Call the bank" };
  const from = [{ field: "title", words: "call the bank" }];

  const valid = parse({ ...task, from });
  expect(valid.kind).toBe("task");
  expect(valid.from).toEqual(from);
  expect(valid.value).toEqual(task);

  const malformed = parse({ ...task, from: "x" });
  expect(malformed.kind).toBe("task");
  expect(malformed.from).toBeUndefined();

  expect(isReplyMarks({ worked: [{ key: "price", words: "fifteen" }] })).toBe(true);
  expect(isReplyMarks({ worked: [{ key: 1 }] })).toBe(false);
  expect(workedText({ key: "price", words: "fifteen" })).toBe('Worked out from "fifteen"');
});

test("E2E-09: a figure or link in drafted text is backed by the owner's words or reported", async () => {
  const { checkDraftedText } = await load("assistantDraft");
  type Checked = { worked: unknown[]; unbacked: { key: string; text: string }[] };
  const check = (text: string, ownerWords: string, backing = ""): Checked =>
    checkDraftedText({ texts: [{ key: "about", text }], from: [], backing, ownerWords }) as unknown as Checked;

  const years = check("I have 5 years of experience.", "Update my about text to say I have five years of experience");
  expect(years.unbacked).toEqual([]);
  expect(years.worked).toEqual([{ key: "about", words: "five", value: "5" }]);

  expect(check("Cut time by 50%", "cut report time by half").unbacked).toEqual([]);

  const farms = check("Led 40 farms", "led farms").unbacked;
  expect(farms).toHaveLength(1);
  expect(farms[0].key).toBe("about");
  expect(farms[0].text).toContain("40");

  const link = check("See https://example.com", "see the site").unbacked;
  expect(link).toHaveLength(1);
  expect(link[0].key).toBe("about");
  expect(link[0].text).toContain("https://example.com");

  // A figure written in the same form in the stored text is backed with no mark.
  const stored = check("Grew to 15k users worldwide", "add that it is worldwide", "Grew to 15k users");
  expect(stored.unbacked).toEqual([]);
  expect(stored.worked).toEqual([]);

  // "phase" inside a sentence does not make the number after it a step or heading number.
  const beta = check("During the beta phase 300 users signed up.", "say the beta went well").unbacked;
  expect(beta).toHaveLength(1);
  expect(beta[0].key).toBe("about");
  expect(beta[0].text).toContain("300");

  // "2 million", in the owner's words or the stored text, does not back a draft that says 2.
  const larger: [string, string][] = [
    ["say we have 2 million users", ""],
    ["add that it is growing", "2 million users"],
  ];
  for (const [ownerWords, backing] of larger) {
    const millions = check("2 users", ownerWords, backing).unbacked;
    expect(millions, ownerWords).toHaveLength(1);
    expect(millions[0].key).toBe("about");
    expect(millions[0].text).toContain("2");
  }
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

type Marked = {
  kind?: string;
  reason?: string;
  text?: string;
  edit?: { after?: unknown; suggested?: string[] };
  marks?: { worked?: { key: string; words: string }[] };
};

async function assist(request: APIRequestContext, instruction: string, model: unknown, turns?: unknown[]): Promise<Marked> {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), JSON.stringify(model));
  const reply = await send(request, "POST", ROUTE, turns ? { instruction, turns } : { instruction });
  expect(reply.status).toBe(200);
  return (reply.json ?? {}) as Marked;
}

async function addCard(request: APIRequestContext, name: string): Promise<string> {
  const added = await send(request, "POST", CARDS, { name, currency: "SGD" });
  expect(added.status).toBe(200);
  return (added.json as { card: { id: string } }).card.id;
}

const amountsOf = async (request: APIRequestContext, year: number): Promise<unknown[]> =>
  ((await send(request, "GET", `${SPENDING}?year=${year}`)).json as { amounts: unknown[] }).amounts;

async function ownerPage(browser: Browser) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, viewport: { width: 375, height: 800 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: (await cookie()).slice(SESSION_COOKIE.length + 1), url: base }]);
  const page = await context.newPage();
  await page.goto("/bright-warm-greenhouse/");
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, close: () => context.close() };
}

const field = (card: Locator, name: string): Locator => card.getByRole("group", { name, exact: true });

test("E2E-10: a month's spending in everyday wording is shown with its marks and saved on Approve", async ({ browser, request }) => {
  reset();
  const dbs = await addCard(request, "DBS Altitude");
  fs.writeFileSync(
    path.join(ANSWER_DIR, "assistant-reply"),
    JSON.stringify({
      kind: "spend-set",
      source: "DBS",
      month: "last month",
      amount: 1200,
      currency: null,
      from: [
        { field: "amount", words: "1.2k" },
        { field: "month", words: "last month" },
      ],
    }),
  );
  const { page, close } = await ownerPage(browser);
  await page.getByRole("textbox", { name: "Instruction" }).fill("I spent 1.2k on DBS last month");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const card = page.getByRole("group", { name: "Proposed spending", exact: true });
  await expect(card).toBeVisible();
  await expect(field(card, "Card")).toContainText("DBS Altitude");
  await expect(field(card, "Month")).toContainText("December 2026");
  await expect(field(card, "Month")).toContainText('Worked out from "last month"');
  await expect(field(card, "Month")).not.toContainText("Suggested");
  await expect(field(card, "Amount")).toContainText("SGD 1,200.00");
  await expect(field(card, "Amount")).toContainText('Worked out from "1.2k"');
  await expect(field(card, "Amount")).not.toContainText("Suggested");
  const log = page.getByRole("log", { name: "Assistant chat" });
  expect(await log.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await amountsOf(request, 2026)).toEqual([]);
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(log).toContainText("Amount saved.");
  expect(await amountsOf(request, 2026)).toEqual([expect.objectContaining({ source: dbs, month: "2026-12", amount: 1200 })]);
  await close();
});

const EARN = "I now earn 5k a month";
const EARN_REPLY = { kind: "income-set", amount: 5000, currency: null, from: [{ field: "amount", words: "5k" }] };

test("E2E-11: an income in everyday wording is proposed in SGD with the amount marked", async ({ request }) => {
  reset();
  const reply = await assist(request, EARN, EARN_REPLY);
  expect(reply.kind).toBe("income-set");
  expect(reply.edit?.after).toEqual({ amount: 5000, currency: "SGD" });
  expect(reply.marks?.worked).toHaveLength(1);
  expect(reply.marks?.worked).toEqual(expect.arrayContaining([expect.objectContaining({ key: "amount", words: "5k" })]));
  expect(reply.edit?.suggested).toEqual(["currency"]);
});

test("E2E-12: a follow-up keeps the mark of the earlier amount", async ({ request }) => {
  reset();
  const turns = [{ instruction: EARN, reply: JSON.stringify(EARN_REPLY) }];
  const reply = await assist(request, "make it SGD", { kind: "income-set", amount: 5000, currency: "SGD" }, turns);
  expect(reply.kind).toBe("income-set");
  expect(reply.edit?.after).toEqual({ amount: 5000, currency: "SGD" });
  expect(reply.marks?.worked).toHaveLength(1);
  expect(reply.marks?.worked).toEqual(expect.arrayContaining([expect.objectContaining({ key: "amount", words: "5k" })]));
  expect(reply.edit?.suggested).toBeUndefined();
});

test("E2E-13: a month or amount that cannot be read is named and asked about", async ({ request }) => {
  reset();
  await addCard(request, "DBS Altitude");
  const stored = async (): Promise<unknown[]> => [
    await amountsOf(request, 2026),
    await amountsOf(request, 2027),
    (await send(request, "GET", INCOME)).json,
  ];
  const before = await stored();

  const spend = await assist(request, "I spent 200 on DBS the other week", {
    kind: "spend-set",
    source: "DBS",
    month: "the other week",
    amount: 200,
    currency: null,
  });
  expect(spend).toMatchObject({
    kind: "message",
    reason: "ask",
    text: '"the other week" was not understood. What is the month of the spending "DBS Altitude"?',
  });

  const income = await assist(request, "I now earn five or six thousand a month", {
    kind: "income-set",
    amount: 5500,
    currency: null,
    from: [{ field: "amount", words: "five or six" }],
  });
  expect(income).toMatchObject({
    kind: "message",
    reason: "ask",
    text: '"five or six" was not understood. What is the amount of this monthly income?',
  });

  const question = await assist(request, "what did I spend on dbs the other week", {
    kind: "sub-question",
    question: "card-month",
    source: "dbs",
    month: "the other week",
  });
  expect(question).toMatchObject({
    kind: "message",
    reason: "ask",
    text: '"the other week" was not understood. What is the month of this question?',
  });

  expect(await stored()).toEqual(before);
});

type ListMarked = {
  kind?: string;
  section?: string;
  proposal?: { content: Record<string, unknown> };
  edit?: { entryId: string; after: Record<string, unknown> };
  marks?: { worked?: { key: string; words: string; value?: string }[] };
};

async function seedEntry(request: APIRequestContext, url: string, content: unknown): Promise<string> {
  const added = await send(request, "POST", url, { position: 0, content });
  expect(added.status).toBe(200);
  return (added.json as { id: string }).id;
}

const listOf = async (request: APIRequestContext, url: string): Promise<unknown> => (await send(request, "GET", url)).json;

function expectMarks(reply: ListMarked, mark: { key: string; words: string; value?: string }): void {
  expect(reply.marks?.worked).toHaveLength(1);
  expect(reply.marks?.worked).toEqual(expect.arrayContaining([expect.objectContaining(mark)]));
}

test("E2E-15: a short form adds a tool to a category and is marked", async ({ request }) => {
  reset();
  const id = await seedEntry(request, TECH, { category: "Frontend", tools: [{ name: "React", icon: "" }] });
  const before = await listOf(request, TECH);
  const reply = (await assist(request, "add js to frontend", {
    kind: "list-edit",
    section: "tech-stack",
    target: "Frontend",
    set: { addTools: ["JavaScript"] },
    leftOut: [],
    from: [{ field: "addTools", words: "js", value: "JavaScript" }],
  })) as ListMarked;
  expect(reply.kind).toBe("list-edit");
  expect(reply.edit?.entryId).toBe(id);
  expect(reply.edit?.after.tools).toEqual([
    { name: "React", icon: "" },
    { name: "JavaScript", icon: "" },
  ]);
  expectMarks(reply, { key: "tools", words: "js", value: "JavaScript" });
  expect(await listOf(request, TECH)).toEqual(before);
});

test("E2E-16: a certification named by its short form is proposed in full and marked", async ({ request }) => {
  reset();
  const name = "AWS Certified Solutions Architect - Associate";
  const before = await listOf(request, CERTS);
  const reply = (await assist(request, "passed my aws saa", {
    kind: "cert-add",
    name,
    link: null,
    badge: null,
    leftOut: [],
    from: [{ field: "name", words: "aws saa" }],
  })) as ListMarked;
  expect(reply.kind).toBe("list-add");
  expect(reply.section).toBe("certifications");
  expect(reply.proposal?.content).toEqual({ name, icon: "", url: "" });
  expectMarks(reply, { key: "name", words: "aws saa" });
  expect(await listOf(request, CERTS)).toEqual(before);
});

test("E2E-17: a mistyped word in a new project title is corrected and marked", async ({ request }) => {
  reset();
  const id = await seedEntry(request, PROJECTS, {
    title: "Garden tracker",
    shortDesc: "Tracks the garden.",
    description: [],
    tech: ["Python"],
    github: "",
    demo: "",
  });
  const before = await listOf(request, PROJECTS);
  const reply = (await assist(request, "rename the Garden tracker project to Gradening planner", {
    kind: "list-edit",
    section: "projects",
    target: "Garden tracker",
    set: { title: "Gardening planner" },
    leftOut: [],
    from: [{ field: "title", words: "Gradening" }],
  })) as ListMarked;
  expect(reply.kind).toBe("list-edit");
  expect(reply.edit?.entryId).toBe(id);
  expect(reply.edit?.after.title).toBe("Gardening planner");
  expectMarks(reply, { key: "title", words: "Gradening" });
  expect(await listOf(request, PROJECTS)).toEqual(before);
});

test("E2E-18: a start month in everyday wording is worked out and marked", async ({ request }) => {
  reset();
  const id = await seedEntry(request, EXPERIENCE, {
    year: "2024",
    title: "Developer",
    company: "Acme Pte Ltd",
    duration: "Jan 2024 – present",
    description: "Builds things.",
    details: [],
    startMonth: "2024-01",
    endMonth: "",
    current: true,
  });
  const before = await listOf(request, EXPERIENCE);
  const reply = (await assist(request, "change the start month of the Acme Pte Ltd job to last March", {
    kind: "list-edit",
    section: "experience",
    target: "Acme Pte Ltd",
    set: { start: "last March" },
    leftOut: [],
  })) as ListMarked;
  expect(reply.kind).toBe("list-edit");
  expect(reply.edit?.entryId).toBe(id);
  expect(reply.edit?.after.startMonth).toBe("2026-03");
  expectMarks(reply, { key: "startMonth", words: "last March" });
  expect(await listOf(request, EXPERIENCE)).toEqual(before);
});

type Added = {
  kind?: string;
  proposal?: { content: Record<string, unknown>; suggested?: string[] };
  edit?: { entryId: string; after: Record<string, unknown> };
  marks?: { worked?: { key: string; words: string; value?: string }[] };
};

const TAGS = "/api/admin/subscriptions/tags/";
const OFFSETS = "/api/admin/subscriptions/spending-offsets/";

const asks = (text: string) => ({ kind: "message", reason: "ask", text });

test("E2E-19: a price in words and a named currency are worked out and marked", async ({ request }) => {
  reset();
  const first = (await assist(request, "I just signed up for netflix, fifteen a month, comes out on the 3rd", {
    kind: "sub-add",
    name: "Netflix",
    price: 15,
    currency: null,
    period: "monthly",
    day: 3,
    month: null,
    leftOut: [],
    from: [{ field: "price", words: "fifteen" }],
  })) as Added;
  expect(first.kind).toBe("list-add");
  expect(first.proposal?.content).toEqual({ name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 3, month: null });
  expectMarks(first, { key: "price", words: "fifteen" });
  expect(first.proposal?.suggested).toEqual(["name", "currency"]);

  const second = (await assist(request, "add netflix, 15 ringgit a month, renews on the 3rd", {
    kind: "sub-add",
    name: "Netflix",
    price: 15,
    currency: "MYR",
    period: "monthly",
    day: 3,
    month: null,
    leftOut: [],
    from: [{ field: "currency", words: "ringgit" }],
  })) as Added;
  expect(second.kind).toBe("list-add");
  expect(second.proposal?.content.currency).toBe("MYR");
  expectMarks(second, { key: "currency", words: "ringgit" });
  expect(await listOf(request, SUBS)).toEqual({ subscriptions: [] });
});

test("E2E-20: a repayment amount in words and a card currency in words are worked out and marked", async ({ request }) => {
  reset();
  const dbs = await addCard(request, "DBS Altitude");
  const stored = async (): Promise<unknown[]> => [await listOf(request, CARDS), await listOf(request, OFFSETS)];
  const before = await stored();

  const repaid = (await assist(request, "jo paid me back twenty on dbs", {
    kind: "repay-add",
    note: "jo",
    amount: 20,
    source: "dbs",
    month: null,
    leftOut: [],
    from: [{ field: "amount", words: "twenty" }],
  })) as Added;
  expect(repaid.kind).toBe("list-add");
  expect(repaid.proposal?.content).toMatchObject({ note: "jo", amount: 20, source: dbs, month: "2027-01" });
  expectMarks(repaid, { key: "amount", words: "twenty" });
  expect(repaid.proposal?.suggested).toEqual(["month"]);

  const card = (await assist(request, "add a card called maybank in ringgit", {
    kind: "card-add",
    name: "Maybank",
    currency: "MYR",
    leftOut: [],
    from: [{ field: "currency", words: "ringgit" }],
  })) as Added;
  expect(card.kind).toBe("list-add");
  expect(card.proposal?.content.currency).toBe("MYR");
  expectMarks(card, { key: "currency", words: "ringgit" });
  expect(await stored()).toEqual(before);
});

test("E2E-21: a mistyped new tag name is corrected and marked", async ({ request }) => {
  reset();
  expect((await send(request, "POST", TAGS, { name: "Streaming" })).status).toBe(200);
  const before = await listOf(request, TAGS);
  const reply = (await assist(request, "rename the Streaming tag to Entertanment", {
    kind: "sub-tag-edit",
    target: "Streaming",
    set: { name: "Entertainment" },
    leftOut: [],
    from: [{ field: "name", words: "Entertanment" }],
  })) as Added;
  expect(reply.kind).toBe("list-edit");
  expect(reply.edit?.after.name).toBe("Entertainment");
  expectMarks(reply, { key: "name", words: "Entertanment" });
  expect(await listOf(request, TAGS)).toEqual(before);
});

test("E2E-22 [guard]: exactly typed values carry no mark and no stored value is sent", async ({ request }) => {
  reset();
  await addCard(request, "Zq-Card-Hidden");
  expect((await send(request, "POST", TAGS, { name: "Zq-Tag-Hidden" })).status).toBe(200);
  const reply = (await assist(request, "add Netflix, SGD 15 a month, renews on the 3rd", {
    kind: "sub-add",
    name: "Netflix",
    price: 15,
    currency: "SGD",
    period: "monthly",
    day: 3,
    month: null,
    leftOut: [],
  })) as Added;
  expect(reply.proposal?.content).toEqual({ name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 3, month: null });
  expect(JSON.stringify(reply)).not.toContain('"marks"');
  expect(JSON.stringify(reply)).not.toContain('"suggested"');
  expect(await listOf(request, SUBS)).toEqual({ subscriptions: [] });
  const sent = fs.readFileSync(path.join(ANSWER_DIR, "received.jsonl"), "utf8");
  expect(sent).toContain("add Netflix, SGD 15 a month");
  expect(sent).not.toContain("Zq-Card-Hidden");
  expect(sent).not.toContain("Zq-Tag-Hidden");
});

test("E2E-23: a price or renewal day the words do not give is asked about, never guessed", async ({ request }) => {
  reset();
  const base = { kind: "sub-add", name: "netflix", currency: null, period: "monthly", month: null, leftOut: [] };

  const invented = await assist(request, "add netflix, monthly, renews on the 3rd", { ...base, price: 15.98, day: 3 });
  expect(invented).toEqual(asks('What is the price of the subscription "netflix"?'));

  const vague = await assist(request, "add netflix, a few bucks a month, on the 3rd", {
    ...base,
    price: 3,
    day: 3,
    from: [{ field: "price", words: "a few bucks" }],
  });
  expect(vague).toEqual(asks('"a few bucks" was not understood. What is the price of the subscription "netflix"?'));

  const noDay = await assist(request, "add netflix, fifteen a month", {
    ...base,
    price: 15,
    day: 1,
    from: [{ field: "price", words: "fifteen" }],
  });
  expect(noDay).toEqual(asks('What is the renewal day of the subscription "netflix"?'));
  expect(await listOf(request, SUBS)).toEqual({ subscriptions: [] });
});

test("E2E-24: a currency the site does not hold is named and asked about, never SGD", async ({ request }) => {
  reset();
  const reply = await assist(request, "add netflix, 15 baht a month, renews on the 3rd", {
    kind: "sub-add",
    name: "Netflix",
    price: 15,
    currency: "THB",
    period: "monthly",
    day: 3,
    month: null,
    leftOut: [],
    from: [{ field: "currency", words: "baht" }],
  });
  expect(reply).toEqual(asks('"baht" was not understood. What is the currency of the subscription "Netflix"?'));
  expect(await listOf(request, SUBS)).toEqual({ subscriptions: [] });
});

const PROFILE = "/api/admin/profile/";
const POSTS = "/api/admin/blog-posts/";
const SAVED_PROFILE = {
  name: "Keith Lim",
  headline: "Software Engineer",
  about: ["I build web apps."],
  photo: "/me.png",
  email: "keith@example.com",
  resumeLink: "/resume.pdf",
  socialLinks: [{ label: "GitHub", url: "https://github.com/keith" }],
};

async function seedProfile(request: APIRequestContext): Promise<void> {
  expect((await send(request, "PUT", PROFILE, SAVED_PROFILE)).status).toBe(200);
}

test("E2E-26: a figure in words in the about text is written as digits and marked", async ({ request }) => {
  reset();
  await seedProfile(request);
  const before = await listOf(request, PROFILE);
  const reply = (await assist(request, "change my about text to say I have five years of experience", {
    kind: "profile-edit",
    set: { addAbout: ["I have 5 years of experience."] },
    leftOut: [],
    from: [{ field: "addAbout", words: "five years" }],
  })) as ListMarked & { edit?: { after: { about?: string[] } } };
  expect(reply.kind).toBe("profile-edit");
  expect(reply.edit?.after.about).toEqual(["I build web apps.", "I have 5 years of experience."]);
  expectMarks(reply, { key: "about", words: "five years", value: "5" });
  expect(await listOf(request, PROFILE)).toEqual(before);
});

test("E2E-27: a mistyped word in a new post title is corrected and marked", async ({ request }) => {
  reset();
  const before = await listOf(request, POSTS);
  const reply = (await assist(request, "add a blog post titled My frist home server", {
    kind: "post-add",
    title: "My first home server",
    address: null,
    excerpt: null,
    tags: [],
    date: null,
    body: null,
    leftOut: [],
    from: [{ field: "title", words: "frist" }],
  })) as ListMarked & { proposal?: { content: Record<string, unknown>; suggested?: string[] } };
  expect(reply.kind).toBe("post-add");
  expect(reply.proposal?.content).toMatchObject({ title: "My first home server", slug: "my-first-home-server", status: "Draft" });
  expectMarks(reply, { key: "title", words: "frist" });
  expect(reply.proposal?.suggested).toEqual(expect.arrayContaining(["slug", "date"]));
  expect(reply.proposal?.suggested).not.toContain("title");
  expect(await listOf(request, POSTS)).toEqual(before);

  // An address whose quoted words were not understood is asked about, not made from the title.
  const unreadAddress = await assist(request, "add a blog post titled Home server at the usual spot", {
    kind: "post-add",
    title: "Home server",
    address: null,
    excerpt: null,
    tags: [],
    date: null,
    body: null,
    leftOut: [],
    from: [{ field: "address", words: "the usual spot" }],
  });
  // The owner reads "address", never "slug".
  expect.soft(unreadAddress).toEqual(asks('"the usual spot" was not understood. What is the address of the post "Home server"?'));
  expect(await listOf(request, POSTS)).toEqual(before);

  // A mistyped address that is corrected carries the worked mark and is not also "Suggested".
  const mistyped = (await assist(request, "add a post titled Rollback steps with the address hmoe-server", {
    kind: "post-add",
    title: "Rollback steps",
    address: "home-server",
    excerpt: null,
    tags: [],
    date: null,
    body: null,
    leftOut: [],
    from: [{ field: "address", words: "hmoe-server" }],
  })) as ListMarked & { proposal?: { content: Record<string, unknown>; suggested?: string[] } };
  expect(mistyped.kind).toBe("post-add");
  expect(mistyped.proposal?.content).toMatchObject({ title: "Rollback steps", slug: "home-server" });
  expectMarks(mistyped, { key: "slug", words: "hmoe-server" });
  expect.soft(mistyped.proposal?.suggested).toContain("date");
  expect.soft(mistyped.proposal?.suggested).not.toContain("slug");
  expect(await listOf(request, POSTS)).toEqual(before);

  // One quoted typo and an ordinary word such as "at" do not back an invented word in a new title.
  const seeded = await send(request, "POST", POSTS, {
    content: {
      title: "Home Lab",
      excerpt: "Notes on the lab",
      date: "2026-12-01",
      slug: "home-lab",
      tags: ["infra"],
      coverImage: "",
      coverAlt: "",
      body: "The lab.",
      featured: false,
      draft: true,
    },
    position: 0,
  });
  expect(seeded.status).toBe(200);
  const stored = await listOf(request, POSTS);
  const invented = await assist(request, "rename the post Home Lab to Sever at home", {
    kind: "post-edit",
    target: "Home Lab",
    set: { title: "Server Architect" },
    leftOut: [],
    from: [{ field: "title", words: "Sever" }],
  });
  expect.soft(invented).toEqual(asks('What is the title of the post "Home Lab"?'));
  expect(await listOf(request, POSTS)).toEqual(stored);
});

test("E2E-28: an email address the owner did not give is asked about, never guessed", async ({ request }) => {
  reset();
  await seedProfile(request);
  const before = await listOf(request, PROFILE);
  const reply = await assist(request, "change my email to my work one", {
    kind: "profile-edit",
    set: { email: "work@example.com" },
    leftOut: [],
  });
  expect(reply).toEqual(asks("What is the email address of this profile?"));
  expect(await listOf(request, PROFILE)).toEqual(before);

  // A social label the owner never said is not used: the link takes the quoted word.
  const handle = (await assist(request, "add my handle https://x.test", {
    kind: "profile-edit",
    set: { social: [{ label: "Mastodon", url: "https://x.test" }] },
    leftOut: [],
    from: [{ field: "social", words: "handle", value: "Mastodon" }],
  })) as ListMarked & { edit?: { after: { socialLinks?: unknown[] } } };
  expect.soft(JSON.stringify(handle)).not.toContain("Mastodon");
  expect.soft(handle.kind).toBe("profile-edit");
  expect.soft(handle.edit?.after.socialLinks).toEqual([...SAVED_PROFILE.socialLinks, { label: "handle", url: "https://x.test" }]);

  // A short form of a known name is still written out and marked.
  const short = (await assist(request, "add gh https://example.com/keith", {
    kind: "profile-edit",
    set: { social: [{ label: "GitHub", url: "https://example.com/keith" }] },
    leftOut: [],
    from: [{ field: "social", words: "gh", value: "GitHub" }],
  })) as ListMarked & { edit?: { after: { socialLinks?: unknown[] } } };
  expect(short.kind).toBe("profile-edit");
  expect(short.edit?.after.socialLinks).toEqual([{ label: "GitHub", url: "https://example.com/keith" }]);
  expectMarks(short, { key: "socialLinks", words: "gh" });
  expect(await listOf(request, PROFILE)).toEqual(before);
});

test("E2E-29: a mistyped word in a new study note title is corrected and marked", async ({ request }) => {
  reset();
  const notes = "/api/admin/study-notes/";
  const seeded = await send(request, "POST", notes, { note: { title: "Sorting", course: "Algorithms", text: "Sorting text" } });
  expect(seeded.status).toBe(200);
  const before = await listOf(request, notes);
  const reply = (await assist(request, "add a study note called Binary serch trees for the course Algorithms", {
    kind: "note-add",
    title: "Binary search trees",
    course: "Algorithms",
    text: "## Binary search trees",
    leftOut: [],
    from: [{ field: "title", words: "serch" }],
  })) as ListMarked & { proposal?: { content: Record<string, unknown>; suggested?: string[] } };
  expect(reply.kind).toBe("note-add");
  expect(reply.proposal?.content).toMatchObject({ title: "Binary search trees", course: "Algorithms" });
  expectMarks(reply, { key: "title", words: "serch" });
  expect(reply.proposal?.suggested ?? []).not.toContain("title");
  expect(await listOf(request, notes)).toEqual(before);

  // A move under a main topic takes that topic's course, so a course the reply adds is not asked about.
  const indexes = await send(request, "POST", notes, { note: { title: "Indexes", course: "Databases", text: "Index text" } });
  expect(indexes.status).toBe(200);
  const networking = await send(request, "POST", notes, { note: { title: "Networking", course: "Networks", text: "Network text" } });
  expect(networking.status).toBe(200);
  const seededBoth = await listOf(request, notes);
  const move = (await assist(request, "Move the Indexes note under Networking", {
    kind: "note-edit",
    target: "Indexes",
    targetCourse: null,
    set: { mainTopic: "Networking", course: "CCNA" },
    append: null,
    leftOut: [],
  })) as { kind: string; edit?: { after: Record<string, unknown>; move?: unknown } };
  expect(move.kind, JSON.stringify(move)).toBe("note-edit");
  expect(move.edit?.after).toMatchObject({ title: "Indexes", course: "Networks" });
  expect(move.edit?.move).toEqual({ before: null, after: { id: (networking.json as { id: string }).id, title: "Networking" } });
  expect(await listOf(request, notes)).toEqual(seededBoth);

  // A course the reply names for the note to change or delete, which the owner's words do not back, is asked about
  // while a note that fits the title is in another course. It is never dropped without a word.
  type Targeted = {
    kind: string;
    reason?: string;
    text?: string;
    deletion?: { before: Record<string, unknown> };
    edit?: { before: Record<string, unknown>; after: Record<string, unknown> };
  };
  const seedPorts = async (advancedCourse: string): Promise<unknown> => {
    reset();
    for (const [title, course] of [["Ports", "Networking"], ["Ports advanced", advancedCourse]]) {
      const added = await send(request, "POST", notes, { note: { title, course, text: `${title} text` } });
      expect(added.status).toBe(200);
    }
    return listOf(request, notes);
  };
  const askedForCourse = (answer: Targeted, label: string): void => {
    expect.soft(answer.kind, `${label}: ${JSON.stringify(answer)}`).toBe("message");
    expect.soft(answer.reason, label).toBe("ask");
    for (const word of [/course/i, /Networking/, /Security/]) expect.soft(answer.text ?? "", label).toMatch(word);
    expect.soft(answer.deletion, label).toBeUndefined();
    expect.soft(answer.edit, label).toBeUndefined();
  };
  const remove = { kind: "note-delete", target: "Ports" };

  const ports = await seedPorts("Security");
  const deletion = (await assist(request, "delete the Ports note in Secuirty", { ...remove, targetCourse: "Security" })) as Targeted;
  askedForCourse(deletion, "delete in an unbacked course");

  const change = (await assist(request, "add the line Port 443 is HTTPS to the Ports note in Secuirty", {
    kind: "note-edit",
    target: "Ports",
    targetCourse: "Security",
    set: {},
    append: "Port 443 is HTTPS",
    leftOut: [],
  })) as Targeted;
  askedForCourse(change, "change in an unbacked course");

  // Quoted words back the course, so the search stays in it and never gives the Networking note.
  const quoted = (await assist(request, "delete the Ports note in Secuirty", {
    ...remove,
    targetCourse: "Security",
    from: [{ field: "targetCourse", words: "Secuirty" }],
  })) as Targeted;
  expect.soft(quoted.kind, JSON.stringify(quoted)).toBe("note-delete");
  expect.soft(quoted.deletion?.before).toMatchObject({ title: "Ports advanced", course: "Security" });
  expect.soft(await listOf(request, notes)).toEqual(ports);

  // Every fitting note is already in the named course, so the proposal goes ahead.
  const together = await seedPorts("Networking");
  const same = (await assist(request, "delete the Ports note in Networkng", { ...remove, targetCourse: "Networking" })) as Targeted;
  expect.soft(same.kind, JSON.stringify(same)).toBe("note-delete");
  expect.soft(same.deletion?.before).toMatchObject({ title: "Ports", course: "Networking" });
  expect.soft(await listOf(request, notes)).toEqual(together);
});

const TASKS = "/api/admin/tasks/";
const DENTIST = "Book dentist appointment";

async function addDentist(request: APIRequestContext): Promise<void> {
  const columns = (await send(request, "GET", "/api/admin/tasks/columns/")).json as { columns: { id: string }[] };
  const made = await send(request, "POST", TASKS, {
    columnId: columns.columns[0].id,
    title: DENTIST,
    description: "",
    priority: "medium",
    dueDate: "2027-01-20",
  });
  expect(made.status).toBe(200);
}

const dueDates = async (request: APIRequestContext): Promise<(string | null)[]> =>
  ((await send(request, "GET", TASKS)).json as { tasks: { dueDate: string | null }[] }).tasks.map((task) => task.dueDate);

test("E2E-30: a due date in everyday wording is shown with its mark and saved only on Approve", async ({ browser, request }) => {
  reset();
  await addDentist(request);
  fs.writeFileSync(
    path.join(ANSWER_DIR, "assistant-reply"),
    JSON.stringify({ kind: "edit", name: DENTIST, set: { due: "tomorrow" } }),
  );
  const { page, close } = await ownerPage(browser);
  await page.getByRole("textbox", { name: "Instruction" }).fill(`move the due date of ${DENTIST} to tomorrow`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const card = page.getByRole("group", { name: "Proposed change", exact: true });
  await expect(card).toBeVisible();
  await expect(field(card, "Due date")).toContainText(formatDay("2027-01-16"));
  await expect(field(card, "Due date")).toContainText('Worked out from "tomorrow"');
  await expect(field(card, "Due date")).not.toContainText("Suggested");
  expect(await dueDates(request)).toEqual(["2027-01-20"]);
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("log", { name: "Assistant chat" })).toContainText("Task saved.");
  expect(await dueDates(request)).toEqual(["2027-01-16"]);
  await close();

  // A priority or points value the owner typed is never "Suggested" in a change.
  const schoolTask = "Reply to high school";
  const columns = (await send(request, "GET", "/api/admin/tasks/columns/")).json as { columns: { id: string }[] };
  const school = { columnId: columns.columns[0].id, title: schoolTask, description: "", priority: "medium", dueDate: null };
  expect((await send(request, "POST", TASKS, school)).status).toBe(200);
  const typedValues: [string, string, Record<string, unknown>, string, boolean][] = [
    [`change the priority of ${DENTIST} to high`, DENTIST, { priority: "high" }, "priority", false],
    [`set the priority for ${DENTIST} to high.`, DENTIST, { priority: "high" }, "priority", false],
    [`change the priority of ${DENTIST} to high and make it due tomorrow`, DENTIST, { priority: "high", due: "tomorrow" }, "priority", false],
    [`set the points of ${DENTIST} to 3`, DENTIST, { points: 3 }, "points", false],
    ["book dentist appointment should be high priority", DENTIST, { priority: "high" }, "priority", false],
    [`change the priority of ${schoolTask} to low`, schoolTask, { priority: "low" }, "priority", false],
    // "high" is part of the task's name here, not the value the owner asked for.
    [`change the priority of ${schoolTask} to low`, schoolTask, { priority: "high" }, "priority", true],
  ];
  for (const [instruction, name, set, key, suggested] of typedValues) {
    const reply = await assist(request, instruction, { kind: "edit", name, set });
    const label = `${instruction} -> ${JSON.stringify(set)}: ${JSON.stringify(reply)}`;
    expect.soft(reply.kind, label).toBe("edit");
    expect.soft(reply.edit?.after, label).toMatchObject(key === "points" ? { points: set.points } : { priority: set.priority });
    expect.soft((reply.edit?.suggested ?? []).includes(key), label).toBe(suggested);
  }
});

test("E2E-31: a due date that cannot be understood is quoted and asked about", async ({ request }) => {
  reset();
  await addDentist(request);
  const before = await listOf(request, TASKS);
  const reply = await assist(request, `make ${DENTIST} due sometime soon`, {
    kind: "edit",
    name: DENTIST,
    set: { due: "sometime soon" },
  });
  expect(reply).toEqual(asks(`"sometime soon" was not understood. What is the due date of the task "${DENTIST}"?`));
  expect(await listOf(request, TASKS)).toEqual(before);

  // A new tag, a sprint or a link title the owner never said is asked about, not used.
  for (const title of ["Binary trees", "Heaps"]) {
    const note = { title, course: "COMP101", text: `Body of ${title}` };
    expect((await send(request, "POST", "/api/admin/study-notes/", { note })).status).toBe(200);
  }
  const sprint = { name: "Sprint 3", startDate: "2027-01-11", endDate: "2027-01-24" };
  expect((await send(request, "POST", "/api/admin/tasks/sprints/", sprint)).status).toBe(200);
  const change = (instruction: string, extra: Record<string, unknown>): Promise<Marked> =>
    assist(request, instruction, { kind: "edit", name: DENTIST, ...extra });
  const noteQuestion = asks("What is the name of this note?");

  const tag = await change(`tag ${DENTIST}`, { addTags: ["health"] });
  expect.soft(tag).toEqual(asks(`What is the tag of the task "${DENTIST}"?`));
  const planned = await change(`plan ${DENTIST}`, { set: { sprint: "Sprint 3" } });
  expect.soft(planned).toEqual(asks("What is the name of this sprint?"));
  const linked = await change(`add a link to ${DENTIST}`, { addLinks: [{ kind: "note", title: "Heaps" }] });
  expect.soft(linked).toEqual(noteQuestion);

  // Quoted words stand in for one link only: theirs by "value", or the only link asked for.
  const both = [
    { kind: "note", title: "Binary trees" },
    { kind: "note", title: "Heaps" },
  ];
  for (const entry of [
    { field: "addLinks", words: "Binary trees" },
    { field: "addLinks", words: "Binary trees", value: "Binary trees" },
  ]) {
    const two = await change(`link Binary trees to ${DENTIST}`, { addLinks: both, from: [entry] });
    expect.soft(two, JSON.stringify(entry)).toEqual(noteQuestion);
  }
  expect(await listOf(request, TASKS)).toEqual(before);
});

test("E2E-32: the old typed-word checks are named nowhere but their own modules", async () => {
  const walk = (dir: string): string[] =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
  const files = walk(path.join(process.cwd(), "src")).filter((file) => /\.(tsx?|jsx?|mjs|css)$/.test(file));
  const texts = files.map((file) => ({ name: path.basename(file), text: fs.readFileSync(file, "utf8") }));
  expect(texts.map((file) => file.name)).toEqual(expect.arrayContaining(["assistantText.ts", "assistantDraft.ts"]));

  const holding = (pattern: RegExp): string[] => texts.filter((file) => pattern.test(file.text)).map((file) => file.name);
  const old = holding(/\b(?:typedChecks|typedInLenient|typedExactly|numberTokens|CURRENT_WORDS|FieldRole)\b/);
  expect(old.filter((name) => name !== "assistantText.ts" && name !== "assistantWorkedOut.ts")).toEqual([]);
  expect(holding(/\b(?:proseSafe|proseTyped|figuresTyped|newTextTyped)\b/)).toEqual([]);
  expect(holding(/https\?:/).filter((name) => name.startsWith("assistant"))).toEqual(["assistantDraft.ts"]);
});

test("E2E-33 [guard]: a signed-out or other account is refused before anything is sent or stored", async ({ request }) => {
  reset();
  await addCard(request, "DBS Altitude");
  fs.writeFileSync(
    path.join(ANSWER_DIR, "assistant-reply"),
    JSON.stringify({ kind: "spend-set", source: "DBS", month: "last month", amount: 1200, currency: null }),
  );
  const before = fs.readFileSync(DB_FILE, "utf8");
  const data = { instruction: "I spent 1.2k on DBS last month" };
  const signedOut = await request.fetch(ROUTE, { method: "POST", data, maxRedirects: 0 });
  expect(signedOut.status()).toBe(401);
  expect(await signedOut.json()).toEqual({ error: "not-signed-in" });

  const other = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };
  const token = await encode({ token: other, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  const notOwner = await request.fetch(ROUTE, {
    method: "POST",
    headers: { cookie: `${SESSION_COOKIE}=${token}` },
    data,
    maxRedirects: 0,
  });
  expect(notOwner.status()).toBe(403);
  expect(await notOwner.json()).toEqual({ error: "not-allowed" });

  expect(fs.existsSync(path.join(ANSWER_DIR, "received.jsonl"))).toBe(false);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);
});

test("E2E-34: a weekday is worked out and marked, and a title the owner did not write is suggested", async ({ request }) => {
  reset();
  const reply = (await assist(request, "add a task to call the bank on friday, worded by you", {
    kind: "task",
    title: "Phone the bank",
    due: "friday",
  })) as Marked & { proposal?: { title: string; dueDate: string | null; suggested?: string[] } };
  expect(reply.kind, JSON.stringify(reply)).toBe("proposal");
  expect(reply.proposal).toMatchObject({ title: "Phone the bank", dueDate: "2027-01-22" });
  expect(reply.marks?.worked).toEqual([{ key: "dueDate", words: "friday" }]);
  expect(reply.proposal?.suggested ?? []).toContain("title");
  expect(reply.proposal?.suggested ?? []).not.toContain("dueDate");
});

test("E2E-35: the model is told the wording rules, and the documents say them", async ({ request }) => {
  reset();
  await assist(request, "set my income to 5k", { kind: "income-set", amount: 5000, currency: null });

  const received = fs.readFileSync(path.join(ANSWER_DIR, "received.jsonl"), "utf8").trim().split("\n");
  expect(received).toHaveLength(1);
  const { body } = JSON.parse(received[0]) as { body: { system?: unknown; max_tokens?: number } };
  const system = typeof body.system === "string" ? body.system : JSON.stringify(body.system);
  expect(system).toContain("never work out a date yourself");
  expect(system).toContain('"from"');
  expect(system).not.toContain("exactly as typed");
  expect(body.max_tokens).toBe(1536);

  const documents = [
    "CLAUDE.md",
    "Reference.md",
    "docs/features/OVERVIEW.md",
    "docs/requirements/overview-assistant-intent.md",
    "docs/requirements/assistant-fills-missing-fields-intent.md",
    "docs/requirements/assistant-manages-all-subscriptions-intent.md",
  ];
  const lacking = documents.filter(
    (file) => !fs.readFileSync(path.join(process.cwd(), file), "utf8").replace(/\s+/g, " ").includes("worked out from the owner's words"),
  );
  expect(lacking).toEqual([]);
});
