import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SESSION_COOKIE = "authjs.session-token";
const ROUTE = "/api/admin/assistant/";
const SUBS = "/api/admin/subscriptions/";
const CARDS = "/api/admin/subscriptions/cards/";
const INCOME = "/api/admin/subscriptions/income/";
const PROFILE = "/api/admin/profile/";
const PROJECTS = "/api/admin/projects/";
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };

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

async function send(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
  const token = await encode({ token: { ...OWNER }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  const headers: Record<string, string> = { cookie: SESSION_COOKIE + "=" + token };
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

type Mark = { key: string; words: string; value?: string };
type Reply = {
  kind?: string;
  reason?: string;
  text?: string;
  proposal?: { content: Record<string, unknown>; suggested?: string[] };
  edit?: { after: Record<string, unknown>; suggested?: string[] };
  marks?: { worked?: Mark[] };
};

async function assist(request: APIRequestContext, instruction: string, model: unknown): Promise<Reply> {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), JSON.stringify(model));
  const reply = await send(request, "POST", ROUTE, { instruction });
  expect(reply.status, instruction).toBe(200);
  return (reply.json ?? {}) as Reply;
}

const stored = async (request: APIRequestContext, url: string): Promise<unknown> => (await send(request, "GET", url)).json;
const asks = (text: string) => ({ kind: "message", reason: "ask", text });

const netflix = (price: number, currency: string | null) => ({
  kind: "sub-add",
  name: "Netflix",
  price,
  currency,
  period: "monthly",
  day: 3,
  month: null,
  leftOut: [],
});

test.beforeEach(() => reset());

test("B1-01: a dollar sign or currency name the site does not hold is named and asked about", async ({ request }) => {
  // [what the owner typed for the price, what the question quotes, a model code for that currency]
  const cases: [string, string, string][] = [
    ["HK$15", "HK$", "HKD"],
    ["NZ$15", "NZ$", "NZD"],
    ["C$15", "C$", "CAD"],
    ["CA$15", "CA$", "CAD"],
    ["15 Hong Kong dollars", "Hong Kong dollars", "HKD"],
    ["15 Canadian dollars", "Canadian dollars", "CAD"],
    ["15 New Zealand dollars", "New Zealand dollars", "NZD"],
    ["15 Egyptian pounds", "Egyptian pounds", "EGP"],
    ["15 Indian rupees", "Indian rupees", "INR"],
  ];
  const before = await stored(request, SUBS);
  for (const [price, quoted, code] of cases) {
    const instruction = `add netflix, ${price} a month, renews on the 3rd`;
    // Whatever currency the model sends: none, a held one, or the unheld code.
    for (const currency of [null, "SGD", code]) {
      const reply = await assist(request, instruction, netflix(15, currency));
      expect
        .soft(reply, `${price}, model currency ${currency}`)
        .toEqual(asks(`"${quoted}" was not understood. What is the currency of the subscription "Netflix"?`));
    }
  }
  expect(await stored(request, SUBS)).toEqual(before);
});

test("B1-02: an income or a card in a currency the site does not hold is asked about", async ({ request }) => {
  const before = [await stored(request, INCOME), await stored(request, CARDS)];

  for (const currency of [null, "SGD"]) {
    const income = await assist(request, "I earn HK$5000 a month", { kind: "income-set", amount: 5000, currency });
    expect
      .soft(income, `income, model currency ${currency}`)
      .toEqual(asks('"HK$" was not understood. What is the currency of this monthly income?'));

    const card = await assist(request, "add a card called maybank in Hong Kong dollars", {
      kind: "card-add",
      name: "Maybank",
      currency,
      leftOut: [],
    });
    expect
      .soft(card, `card, model currency ${currency}`)
      .toEqual(asks('"Hong Kong dollars" was not understood. What is the currency of the card "Maybank"?'));
  }

  expect([await stored(request, INCOME), await stored(request, CARDS)]).toEqual(before);
});

test("B1-03 [regression]: held currency wording gives its currency and plain dollars mean SGD", async ({ request }) => {
  // [what the owner typed, the model's code, the currency proposed, whether it is "Suggested"]
  const cases: [string, string | null, string, boolean][] = [
    ["S$15", "SGD", "SGD", false],
    ["A$15", "AUD", "AUD", false],
    ["$15", null, "SGD", true],
    ["15 dollars", null, "SGD", true],
    ["15 pounds", "GBP", "GBP", false],
  ];
  for (const [price, code, currency, suggested] of cases) {
    const reply = await assist(request, `add netflix, ${price} a month, renews on the 3rd`, netflix(15, code));
    expect(reply.kind, price).toBe("list-add");
    expect(reply.proposal?.content.currency, price).toBe(currency);
    expect((reply.proposal?.suggested ?? []).includes("currency"), `${price} suggested`).toBe(suggested);
  }
});

test("B1-04: a headline that only turns a number word into digits is marked and not suggested", async ({ request }) => {
  const saved = {
    name: "Keith Lim",
    headline: "Software Engineer",
    about: ["I build web apps."],
    photo: "/me.png",
    email: "keith@example.com",
    resumeLink: "/resume.pdf",
    socialLinks: [{ label: "GitHub", url: "https://github.com/keith" }],
  };
  expect((await send(request, "PUT", PROFILE, saved)).status).toBe(200);
  const before = await stored(request, PROFILE);

  const reply = await assist(request, "set my headline to Grower of five farms", {
    kind: "profile-edit",
    set: { headline: "Grower of 5 farms" },
    leftOut: [],
  });
  expect(reply.kind).toBe("profile-edit");
  expect(reply.edit?.after.headline).toBe("Grower of 5 farms");
  expect(reply.marks?.worked).toEqual([expect.objectContaining({ key: "headline", words: "five" })]);
  expect(reply.edit?.suggested ?? []).not.toContain("headline");
  expect(await stored(request, PROFILE)).toEqual(before);
});

const farm = (description: string) => ({
  kind: "list-add",
  section: "projects",
  fields: { title: "Farm Planner", description, tech: [], github: null, demo: null },
  leftOut: [],
});
const FARM = "add a project called Farm Planner: tracks five farms";

test("B1-05: a description that is the owner's words with digits is marked and not suggested", async ({ request }) => {
  const before = await stored(request, PROJECTS);
  const reply = await assist(request, FARM, farm("Tracks 5 farms"));
  expect(reply.kind).toBe("list-add");
  expect(reply.proposal?.content.shortDesc).toBe("Tracks 5 farms");
  expect(reply.marks?.worked).toEqual([expect.objectContaining({ key: "description", words: "five" })]);
  expect(reply.proposal?.suggested ?? []).not.toContain("description");
  expect(await stored(request, PROJECTS)).toEqual(before);
});

test("B1-06 [regression]: a description the owner did not write is suggested and its figure marked", async ({ request }) => {
  const before = await stored(request, PROJECTS);
  const reply = await assist(request, FARM, farm("A calm planner for 5 farms"));
  expect(reply.kind).toBe("list-add");
  expect(reply.proposal?.content.shortDesc).toBe("A calm planner for 5 farms");
  expect(reply.marks?.worked).toEqual([expect.objectContaining({ key: "description", words: "five" })]);
  expect(reply.proposal?.suggested).toContain("description");
  expect(await stored(request, PROJECTS)).toEqual(before);
});

test("B1-07: a marked figure's digits inside another typed number do not make the text suggested", async ({ request }) => {
  const saved = {
    name: "Keith Lim",
    headline: "Software Engineer",
    about: ["I build web apps."],
    photo: "/me.png",
    email: "keith@example.com",
    resumeLink: "/resume.pdf",
    socialLinks: [{ label: "GitHub", url: "https://github.com/keith" }],
  };
  expect((await send(request, "PUT", PROFILE, saved)).status).toBe(200);
  const before = await stored(request, PROFILE);

  for (const rest of ["50 goats", "15 goats", "goats since 2025", "1.5 goats", "2,500 goats"]) {
    const reply = await assist(request, `set my headline to Grower of five farms and ${rest}`, {
      kind: "profile-edit",
      set: { headline: `Grower of 5 farms and ${rest}` },
      leftOut: [],
    });
    expect(reply.kind, rest).toBe("profile-edit");
    expect.soft(reply.marks?.worked, rest).toEqual([expect.objectContaining({ key: "headline", words: "five" })]);
    expect.soft(reply.edit?.suggested ?? [], rest).not.toContain("headline");
  }
  expect(await stored(request, PROFILE)).toEqual(before);
});
