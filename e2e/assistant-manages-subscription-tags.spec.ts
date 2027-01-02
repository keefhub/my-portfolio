import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

// Loaded by a computed path so the file type-checks before the exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const sub = (id: string, name: string, day: number) => ({ id, name, price: 9.9, currency: "SGD", period: "monthly", day, month: null });

test("E2E-01: tagOf and subscriptionsOfTag read the loaded snapshot", async () => {
  const mod = (await load("assistantMoneyData")) as unknown as {
    tagOf(id: string, data: unknown): { id: string; name: string } | null;
    subscriptionsOfTag(id: string, data: unknown): { id: string; name: string }[];
  };
  const netflix = sub("s1", "Netflix", 14);
  const spotify = sub("s2", "Spotify", 3);
  const hulu = sub("s3", "Hulu", 8);
  const streaming = { id: "t1", name: "Streaming" };
  const entertainment = { id: "t2", name: "Entertainment" };
  const data = {
    subscriptions: [netflix, spotify, hulu],
    tags: [streaming, entertainment],
    tagLinks: [
      { subscriptionId: "s1", tagId: "t1" },
      { subscriptionId: "s2", tagId: "t1" },
      { subscriptionId: "s3", tagId: "t2" },
    ],
  };
  expect(mod.tagOf("s1", data)).toEqual(streaming);
  expect(mod.tagOf("s3", data)).toEqual(entertainment);
  expect(mod.tagOf("nope", data)).toBeNull();
  expect(mod.subscriptionsOfTag("t1", data)).toEqual([netflix, spotify]);
  expect(mod.subscriptionsOfTag("t2", data)).toEqual([hulu]);
  expect(mod.subscriptionsOfTag("nope", data)).toEqual([]);
});

test("E2E-02: chainResolvers runs in order and stops at the first message", async () => {
  const mod = (await load("assistantSectionKit")) as unknown as {
    chainResolvers(...r: unknown[]): (values: unknown, ctx: unknown) => Promise<unknown>;
  };
  const values = { kind: "values", values: { a: 1 } };
  const message = { kind: "message", message: { kind: "message", reason: "ask", text: "Which one?" } };
  const ctx = { stored: null, loaders: {} };
  const calls: string[] = [];
  const make = (name: string, answer: unknown) => async () => {
    calls.push(name);
    return answer;
  };

  const second = await mod.chainResolvers(make("a", values), make("b", message))({}, ctx);
  expect(second).toEqual(message);
  expect(calls).toEqual(["a", "b"]);

  calls.length = 0;
  const first = await mod.chainResolvers(make("c", message), make("d", values))({}, ctx);
  expect(first).toEqual(message);
  expect(calls).toEqual(["c"]);

  const single = await mod.chainResolvers(make("e", values))({}, ctx);
  expect(single).toEqual(values);
});

// ---- Browser rows (Step 2) ----
const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SUBS = "/api/admin/subscriptions/";
const TAGS = "/api/admin/subscriptions/tags/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };

async function cookieValue(): Promise<string> {
  return encode({ token: { ...OWNER }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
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
type Reply = { status: number; json: unknown };
async function owner(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = { cookie: SESSION_COOKIE + "=" + (await cookieValue()) };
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
type Tag = { id: string; name: string };
const addTag = async (request: APIRequestContext, name: string): Promise<string> => {
  const r = await owner(request, "POST", TAGS, { name });
  expect(r.status).toBe(200);
  return (r.json as { tag: Tag }).tag.id;
};
const addSub = async (request: APIRequestContext, name: string, day = 14): Promise<string> => {
  const r = await owner(request, "POST", SUBS, { name, price: 9.9, currency: "SGD", period: "monthly", day, month: null });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
};
const link = async (request: APIRequestContext, subId: string, tagId: string): Promise<void> => {
  expect((await owner(request, "PATCH", `${TAGS}?subscriptionId=${subId}`, { tagId })).status).toBe(200);
};
const tagNamesOf = async (request: APIRequestContext): Promise<string[]> =>
  ((await owner(request, "GET", TAGS)).json as { tags: Tag[] }).tags.map((t) => t.name);

type Recorded = { method: string; path: string };
async function ownerPage(browser: Browser, size?: { width: number; height: number }) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, viewport: size ?? { width: 1280, height: 900 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await cookieValue(), url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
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
const tagWrites = (requests: Recorded[]): Recorded[] => requests.filter((r) => r.path.startsWith(TAGS) && r.method !== "GET");
async function openSubscriptions(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
}
const tagArea = (page: Page): Locator => page.getByRole("group", { name: "Subscription tags", exact: true });
const tagItems = (page: Page): Locator => tagArea(page).getByRole("list", { name: "All subscription tags", exact: true }).getByRole("listitem");
const entryOf = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: "Subscriptions", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });

const TAG_ADD = (name: string) => ({ kind: "sub-tag-add", name, leftOut: [] });
const TAG_EDIT = (target: string, name: string) => ({ kind: "sub-tag-edit", target, set: { name }, leftOut: [] });
const TAG_DEL = (target: string) => ({ kind: "sub-tag-delete", target });
const addGroup = (page: Page): Locator => grp(page, "Proposed tag");
const editGroup = (page: Page): Locator => grp(page, "Proposed tag change");
const delGroup = (page: Page): Locator => grp(page, "Proposed tag deletion");

test.describe.configure({ mode: "default" });

test.describe("assistant subscription tags browser flows", () => {
  test.describe.configure({ mode: "default" });
  test.beforeEach(() => reset());

  test("E2E-03: an added tag shows a card, saves only after Approve and is listed after a reload", async ({ browser, request }) => {
    await addTag(request, "Entertainment");
    setReply(TAG_ADD("Streaming"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "add a tag Streaming");
    const group = addGroup(page);
    await expect(group).toBeVisible();
    await expect(group).toContainText('Add the tag "Streaming"');
    await expect(field(group, "Name")).toContainText("Streaming");
    await expect(btn(group, "Approve")).toBeEnabled();
    expect(await tagNamesOf(request)).toEqual(["Entertainment"]);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Tag added.");
    await page.reload();
    await openSubscriptions(page);
    await expect(tagItems(page)).toHaveCount(2);
    await expect(tagArea(page)).toContainText("Streaming");
    await expect(tagArea(page)).toContainText("Entertainment");
    await close();
  });

  test("E2E-04: a renamed tag saves only after Approve and keeps its link", async ({ browser, request }) => {
    const t = await addTag(request, "Entertainment");
    await link(request, await addSub(request, "Netflix"), t);
    setReply(TAG_EDIT("Entertainment", "Streaming"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "rename the tag Entertainment to Streaming");
    const group = editGroup(page);
    await expect(group).toBeVisible();
    await expect(group).toContainText('Change to the tag "Entertainment"');
    await expect(field(group, "Name")).toContainText("Before: Entertainment");
    await expect(field(group, "Name")).toContainText("After: Streaming");
    expect(await tagNamesOf(request)).toEqual(["Entertainment"]);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Tag saved.");
    await page.reload();
    await openSubscriptions(page);
    await expect(tagItems(page)).toHaveCount(1);
    await expect(tagItems(page).first()).toContainText("Streaming");
    await expect(entryOf(page, "Netflix")).toContainText("Tag: Streaming");
    await close();
  });

  test("E2E-05: a delete names the subscriptions that lose the tag and needs a confirmation", async ({ browser, request }) => {
    const t = await addTag(request, "Streaming");
    await link(request, await addSub(request, "Netflix", 14), t);
    await link(request, await addSub(request, "Spotify", 3), t);
    setReply(TAG_DEL("Streaming"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "delete the tag Streaming");
    const group = delGroup(page);
    await expect(group).toBeVisible();
    await expect(group).toContainText('Delete the tag "Streaming"');
    await expect(group).toContainText("The tag is removed from 2 subscriptions: Netflix, Spotify.");
    await expect(group).toContainText("The subscriptions are kept.");
    await btn(group, "Approve").click();
    const confirm = field(group, "Confirm deletion");
    await expect(confirm).toContainText('Delete "Streaming"? This cannot be undone.');
    expect(await tagNamesOf(request)).toEqual(["Streaming"]);
    await btn(confirm, "Confirm delete").click();
    await expect(logOf(page)).toContainText("Tag deleted.");
    await page.reload();
    await openSubscriptions(page);
    expect(await tagNamesOf(request)).toEqual([]);
    await expect(entryOf(page, "Netflix")).toHaveCount(1);
    await expect(entryOf(page, "Spotify")).toHaveCount(1);
    await expect(entryOf(page, "Netflix")).not.toContainText("Tag:");
    await expect(entryOf(page, "Spotify")).not.toContainText("Tag:");
    await close();
  });

  test("E2E-06: the dependents line counts one, none and more than ten", async ({ browser, request }) => {
    const solo = await addTag(request, "Solo");
    await addTag(request, "Empty");
    const big = await addTag(request, "Big");
    await link(request, await addSub(request, "Netflix", 14), solo);
    for (let i = 1; i <= 12; i++) await link(request, await addSub(request, `Sub ${String(i).padStart(2, "0")}`, 1 + i), big);
    const { page, close } = await ownerPage(browser);

    setReply(TAG_DEL("Solo"));
    await sendInstruction(page, "delete the tag Solo");
    await expect(delGroup(page)).toHaveCount(1);
    await expect(delGroup(page).last()).toContainText("The tag is removed from 1 subscription: Netflix.");

    setReply(TAG_DEL("Empty"));
    await sendInstruction(page, "delete the tag Empty");
    await expect(delGroup(page)).toHaveCount(2);
    await expect(delGroup(page).last()).toContainText("No subscription has this tag.");
    await expect(delGroup(page).last()).toContainText("The subscriptions are kept.");

    setReply(TAG_DEL("Big"));
    await sendInstruction(page, "delete the tag Big");
    await expect(delGroup(page)).toHaveCount(3);
    await expect(delGroup(page).last()).toContainText(
      "The tag is removed from 12 subscriptions: Sub 01, Sub 02, Sub 03, Sub 04, Sub 05, Sub 06, Sub 07, Sub 08, Sub 09, Sub 10 and 2 more.",
    );
    await close();
  });

  test("E2E-07: a duplicate name is marked, Approve is disabled and nothing reaches the tags route", async ({ browser, request }) => {
    await addTag(request, "Streaming");
    setReply(TAG_ADD("streaming"));
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    await sendInstruction(page, "add a tag streaming");
    const group = addGroup(page);
    await expect(group).toBeVisible();
    await expect(field(group, "Name")).toContainText("streaming");
    await expect(field(group, "Name")).toContainText("A tag with that name already exists.");
    await expect(btn(group, "Approve")).toBeDisabled();
    expect(tagWrites(requests.slice(mark))).toEqual([]);
    expect(await tagNamesOf(request)).toEqual(["Streaming"]);
    await close();
  });

  test("E2E-08: the 30 and 31 character limits and a rename to its own name in other capitals", async ({ browser, request }) => {
    await addTag(request, "Entertainment");
    await addTag(request, "Streaming");
    const { page, close } = await ownerPage(browser);

    setReply(TAG_ADD("a".repeat(30)));
    await sendInstruction(page, "add a tag " + "a".repeat(30));
    await expect(addGroup(page)).toHaveCount(1);
    await expect(field(addGroup(page).last(), "Name")).not.toContainText("Problem:");
    await expect(btn(addGroup(page).last(), "Approve")).toBeEnabled();

    setReply(TAG_ADD("b".repeat(31)));
    await sendInstruction(page, "add a tag " + "b".repeat(31));
    await expect(addGroup(page)).toHaveCount(2);
    await expect(field(addGroup(page).last(), "Name")).toContainText("A tag name can be at most 30 characters.");
    await expect(btn(addGroup(page).last(), "Approve")).toBeDisabled();

    setReply(TAG_EDIT("Entertainment", "streaming"));
    await sendInstruction(page, "rename Entertainment to streaming");
    await expect(editGroup(page)).toHaveCount(1);
    await expect(field(editGroup(page).last(), "Name")).toContainText("A tag with that name already exists.");
    await expect(btn(editGroup(page).last(), "Approve")).toBeDisabled();

    setReply(TAG_EDIT("Entertainment", "ENTERTAINMENT"));
    await sendInstruction(page, "rename Entertainment to ENTERTAINMENT");
    await expect(editGroup(page)).toHaveCount(2);
    const last = editGroup(page).last();
    await expect(field(last, "Name")).not.toContainText("Problem:");
    await expect(field(last, "Name")).toContainText("Before: Entertainment");
    await expect(field(last, "Name")).toContainText("After: ENTERTAINMENT");
    await expect(btn(last, "Approve")).toBeEnabled();
    await close();
  });

  test("E2E-09: a target that fits two tags is asked about, and an exact name wins", async ({ browser, request }) => {
    await addTag(request, "Streaming");
    await addTag(request, "Streaming Video");
    setReply(TAG_DEL("Stream"));
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    await sendInstruction(page, "delete the tag Stream");
    await expect(logOf(page)).toContainText('Which tag do you mean: "Streaming" or "Streaming Video"? Nothing was changed.');
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    expect(tagWrites(requests.slice(mark))).toEqual([]);

    setReply(TAG_DEL("Streaming Video"));
    await sendInstruction(page, "Streaming Video");
    await expect(delGroup(page)).toHaveCount(1);
    await expect(delGroup(page).last()).toContainText('Delete the tag "Streaming Video"');

    setReply(TAG_DEL("Streaming"));
    await sendInstruction(page, "delete the tag Streaming");
    await expect(delGroup(page)).toHaveCount(2);
    await expect(delGroup(page).last()).toContainText('Delete the tag "Streaming"');
    await expect(delGroup(page).last()).not.toContainText("Streaming Video");
    await close();
  });

  test("E2E-10: Reject saves nothing and keeps the tag and its link", async ({ browser, request }) => {
    const t = await addTag(request, "Entertainment");
    await link(request, await addSub(request, "Netflix"), t);
    setReply(TAG_EDIT("Entertainment", "Streaming"));
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, "rename the tag Entertainment to Streaming");
    const group = editGroup(page);
    await expect(group).toBeVisible();
    const mark = requests.length;
    await btn(group, "Reject").click();
    await expect(logOf(page)).toContainText("Nothing was changed.");
    expect(tagWrites(requests.slice(mark))).toEqual([]);
    await page.reload();
    await openSubscriptions(page);
    await expect(tagItems(page)).toHaveCount(1);
    await expect(tagItems(page).first()).toContainText("Entertainment");
    await expect(entryOf(page, "Netflix")).toContainText("Tag: Entertainment");
    await close();
  });

  test("E2E-11: a deleted, renamed or failing tag is refused with its own message", async ({ browser, request }) => {
    // A: the tag is deleted after the proposal.
    let t = await addTag(request, "Entertainment");
    setReply(TAG_EDIT("Entertainment", "Streaming"));
    let ui = await ownerPage(browser);
    await sendInstruction(ui.page, "rename the tag Entertainment to Streaming");
    await expect(editGroup(ui.page)).toBeVisible();
    expect((await owner(request, "DELETE", `${TAGS}?id=${t}`)).status).toBe(200);
    await btn(editGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The tag no longer exists. Nothing was saved.");
    await ui.close();

    // B: the tag is renamed after the proposal.
    reset();
    t = await addTag(request, "Entertainment");
    setReply(TAG_EDIT("Entertainment", "Streaming"));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "rename the tag Entertainment to Streaming");
    await expect(editGroup(ui.page)).toBeVisible();
    expect((await owner(request, "PUT", `${TAGS}?id=${t}`, { name: "Media" })).status).toBe(200);
    await btn(editGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The tag changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.");
    expect(await tagNamesOf(request)).toEqual(["Media"]);
    await ui.close();

    // C: the first PUT answers 500.
    reset();
    await addTag(request, "Entertainment");
    setReply(TAG_EDIT("Entertainment", "Streaming"));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "rename the tag Entertainment to Streaming");
    const group = editGroup(ui.page);
    await expect(group).toBeVisible();
    let failed = false;
    await ui.page.route("**/api/admin/subscriptions/tags/**", async (route) => {
      if (route.request().method() === "PUT" && !failed) {
        failed = true;
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
        return;
      }
      await route.continue();
    });
    await btn(group, "Approve").click();
    await expect(logOf(ui.page)).toContainText("The tag was not saved. Try again.");
    await expect(btn(group, "Approve")).toBeEnabled();
    expect(await tagNamesOf(request)).toEqual(["Entertainment"]);
    await ui.close();
  });

  test("E2E-12: with no tag, add gives a card and rename, delete and a blank target find nothing", async ({ browser, request }) => {
    const { page, close } = await ownerPage(browser);
    setReply(TAG_ADD("Streaming"));
    await sendInstruction(page, "add a tag Streaming");
    await expect(addGroup(page)).toBeVisible();
    await expect(btn(addGroup(page), "Approve")).toBeEnabled();

    setReply(TAG_EDIT("Streaming", "Media"));
    await sendInstruction(page, "rename the tag Streaming to Media");
    await expect(logOf(page)).toContainText('No tag matching "Streaming" was found. Nothing was changed.');

    setReply(TAG_DEL("Streaming"));
    await sendInstruction(page, "delete the tag Streaming");
    await expect(logOf(page).getByText('No tag matching "Streaming" was found. Nothing was changed.')).toHaveCount(2);

    await addTag(request, "Streaming");
    setReply(TAG_DEL(" "));
    await sendInstruction(page, "delete the tag");
    await expect(logOf(page)).toContainText('No tag matching "" was found. Nothing was changed.');
    expect(await tagNamesOf(request)).toEqual(["Streaming"]);
    await close();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`E2E-13: the delete and duplicate cards fit 375 px in the ${theme} theme`, async ({ browser, request }) => {
      const t = await addTag(request, "Streaming");
      await link(request, await addSub(request, "Netflix", 14), t);
      await link(request, await addSub(request, "Spotify", 3), t);
      const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
      await toTheme(page, theme);
      setReply(TAG_DEL("Streaming"));
      await sendInstruction(page, "delete the tag Streaming");
      await expect(delGroup(page)).toBeVisible();
      await expect(delGroup(page)).toContainText("The tag is removed from 2 subscriptions: Netflix, Spotify.");
      await expect(delGroup(page)).toContainText("The subscriptions are kept.");
      setReply(TAG_ADD("streaming"));
      await sendInstruction(page, "add a tag streaming");
      await expect(field(addGroup(page), "Name")).toContainText("A tag with that name already exists.");
      expect(await logOf(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await close();
    });
  }
});

// ---- Step 3: a subscription's tag ----
const PAYMENT = "/api/admin/subscriptions/payment/";
const CARDS = "/api/admin/subscriptions/cards/";
const ROUTE = "/api/admin/assistant/";
const subGroup = (page: Page): Locator => grp(page, "Proposed subscription change");
const subAddGroup = (page: Page): Locator => grp(page, "Proposed subscription");
const NET = { currency: "SGD", period: "monthly", day: 14, month: null };
const addNet = async (request: APIRequestContext, name = "Netflix", price = 15.9): Promise<string> => {
  const r = await owner(request, "POST", SUBS, { name, price, ...NET });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
};
const payWithVisa = async (request: APIRequestContext, subId: string): Promise<string> => {
  const c = await owner(request, "POST", CARDS, { name: "Visa", currency: "SGD" });
  expect(c.status).toBe(200);
  const cardId = (c.json as { card: { id: string } }).card.id;
  expect((await owner(request, "PUT", `${PAYMENT}?subscriptionId=${subId}`, { payer: cardId })).status).toBe(200);
  return cardId;
};
type Link = { subscriptionId: string; tagId: string };
const linksOf = async (request: APIRequestContext): Promise<Link[]> => ((await owner(request, "GET", TAGS)).json as { links: Link[] }).links;
const subOf = async (request: APIRequestContext, id: string): Promise<Record<string, unknown> | undefined> =>
  ((await owner(request, "GET", SUBS)).json as { subscriptions: Record<string, unknown>[] }).subscriptions.find((x) => x.id === id);
const EDIT_TAG = (tag: string) => ({ kind: "sub-edit", target: "Netflix", set: { tag }, leftOut: [] });

test.describe("assistant subscription tag on a subscription", () => {
  test.describe.configure({ mode: "default" });
  test.beforeEach(() => reset());

  test("E2E-14: tagging a subscription changes only its tag", async ({ browser, request }) => {
    const s = await addNet(request);
    await payWithVisa(request, s);
    const streaming = await addTag(request, "Streaming");
    setReply(EDIT_TAG("Streaming"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "tag Netflix as Streaming");
    const group = subGroup(page);
    await expect(group).toBeVisible();
    await expect(field(group, "Tag")).toContainText("Before: Not set");
    await expect(field(group, "Tag")).toContainText("After: Streaming");
    await expect(field(group, "Payment")).toContainText("Unchanged: Visa");
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription saved.");
    await page.reload();
    await openSubscriptions(page);
    await expect(entryOf(page, "Netflix")).toContainText("Tag: Streaming");
    expect(await linksOf(request)).toEqual([expect.objectContaining({ subscriptionId: s, tagId: streaming })]);
    expect(await subOf(request, s)).toMatchObject({ price: 15.9, currency: "SGD", period: "monthly", day: 14 });
    await expect(entryOf(page, "Netflix")).toContainText("Payment: Visa");
    await close();
  });

  test("E2E-15: clearing the tag removes the link and keeps price and payment", async ({ browser, request }) => {
    const s = await addNet(request);
    await payWithVisa(request, s);
    await link(request, s, await addTag(request, "Entertainment"));
    setReply(EDIT_TAG("not set"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "clear the tag of Netflix");
    const group = subGroup(page);
    await expect(group).toBeVisible();
    await expect(field(group, "Tag")).toContainText("Before: Entertainment");
    await expect(field(group, "Tag")).toContainText("After: Not set");
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription saved.");
    await page.reload();
    await openSubscriptions(page);
    expect(await linksOf(request)).toEqual([]);
    expect(await subOf(request, s)).toMatchObject({ price: 15.9 });
    await expect(entryOf(page, "Netflix")).toContainText("Payment: Visa");
    await expect(entryOf(page, "Netflix")).not.toContainText("Tag:");
    await close();
  });

  test("E2E-16: not set without a denial word is an unmatched tag, not a clear", async ({ browser, request }) => {
    const s = await addNet(request);
    await link(request, s, await addTag(request, "Entertainment"));
    const streaming = await addTag(request, "Streaming");
    setReply(EDIT_TAG("Streaming"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "tag Netflix as Streaming");
    await expect(field(subGroup(page), "Tag")).toContainText("After: Streaming");
    await btn(subGroup(page), "Approve").click();
    await expect(logOf(page)).toContainText("Subscription saved.");
    await page.reload();
    await openSubscriptions(page);
    expect(await linksOf(request)).toEqual([expect.objectContaining({ subscriptionId: s, tagId: streaming })]);
    await close();

    const again = await ownerPage(browser);
    setReply(EDIT_TAG("not set"));
    await sendInstruction(again.page, "tag Netflix as Streaming");
    const group = subGroup(again.page);
    await expect(group).toBeVisible();
    await expect(field(group, "Tag")).toContainText("not set");
    await expect(field(group, "Tag")).toContainText('There is no tag named "not set". Pick an existing tag or add it first.');
    await expect(btn(group, "Approve")).toBeDisabled();
    expect(await linksOf(request)).toEqual([expect.objectContaining({ subscriptionId: s, tagId: streaming })]);
    await again.close();
  });

  test("E2E-17: a change that does not name the tag keeps it and never reaches the tags route", async ({ browser, request }) => {
    const s = await addNet(request);
    const streaming = await addTag(request, "Streaming");
    await link(request, s, streaming);
    setReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9 }, leftOut: [] });
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    await sendInstruction(page, "change Netflix to SGD 17.90");
    const group = subGroup(page);
    await expect(group).toBeVisible();
    await expect(field(group, "Price")).toContainText("Before: 15.90");
    await expect(field(group, "Price")).toContainText("After: 17.90");
    await expect(field(group, "Tag")).toContainText("Streaming");
    await expect(field(group, "Tag")).not.toContainText("Before:");
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription saved.");
    expect(tagWrites(requests.slice(mark))).toEqual([]);
    await page.reload();
    await openSubscriptions(page);
    expect(await subOf(request, s)).toMatchObject({ price: 17.9 });
    expect(await linksOf(request)).toEqual([expect.objectContaining({ subscriptionId: s, tagId: streaming })]);
    await close();
  });

  test("E2E-18: an unknown tag name is marked and cannot be approved", async ({ browser, request }) => {
    const s = await addNet(request);
    await addTag(request, "Streaming");
    setReply(EDIT_TAG("Nonexistent"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "tag Netflix as Nonexistent");
    const group = subGroup(page);
    await expect(group).toBeVisible();
    await expect(field(group, "Tag")).toContainText("Nonexistent");
    await expect(field(group, "Tag")).toContainText('There is no tag named "Nonexistent". Pick an existing tag or add it first.');
    await expect(btn(group, "Approve")).toBeDisabled();
    await expect(logOf(page)).not.toContainText("That would not change the subscription");
    expect(await linksOf(request)).toEqual([]);
    expect(await subOf(request, s)).toMatchObject({ price: 15.9 });
    await close();
  });

  test("E2E-19: a tag that fits two is asked about and the reply picks one", async ({ browser, request }) => {
    await addNet(request);
    await addTag(request, "Streaming");
    await addTag(request, "Streaming Video");
    setReply(EDIT_TAG("Stream"));
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    await sendInstruction(page, "tag Netflix as Stream");
    await expect(logOf(page)).toContainText('What is the tag (Streaming or Streaming Video) of the subscription "Netflix"?');
    await expect(subGroup(page)).toHaveCount(0);
    expect(requests.slice(mark).filter((r) => (r.path.startsWith(SUBS) || r.path.startsWith(TAGS)) && r.method !== "GET")).toEqual([]);
    setReply(EDIT_TAG("Streaming Video"));
    await sendInstruction(page, "Streaming Video");
    const group = subGroup(page);
    await expect(group).toBeVisible();
    await expect(field(group, "Tag")).toContainText("Before: Not set");
    await expect(field(group, "Tag")).toContainText("After: Streaming Video");
    await close();
  });

  test("E2E-20: an added subscription is saved with its tag, or with none", async ({ browser, request }) => {
    const streaming = await addTag(request, "Streaming");
    setReply({ kind: "sub-add", name: "Hulu", price: 12.5, currency: "SGD", period: "monthly", day: 9, month: null, tag: "Streaming", leftOut: [] });
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, "add Hulu SGD 12.50 monthly on the 9th tagged Streaming");
    const group = subAddGroup(page);
    await expect(group).toBeVisible();
    await expect(field(group, "Tag")).toContainText("Streaming");
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription added.");
    await page.reload();
    await openSubscriptions(page);
    await expect(entryOf(page, "Hulu")).toContainText("Tag: Streaming");
    const list = ((await owner(request, "GET", SUBS)).json as { subscriptions: { id: string; name: string; price: number }[] }).subscriptions;
    const hulu = list.find((x) => x.name === "Hulu");
    expect(hulu?.price).toBe(12.5);
    expect(await linksOf(request)).toEqual([expect.objectContaining({ subscriptionId: hulu?.id, tagId: streaming })]);

    setReply({ kind: "sub-add", name: "Disney", price: 11, currency: "SGD", period: "monthly", day: 5, month: null, tag: null, leftOut: [] });
    const mark = requests.length;
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await sendInstruction(page, "add Disney SGD 11 monthly on the 5th");
    const second = subAddGroup(page).last();
    await expect(second).toContainText("Disney");
    await expect(field(second, "Tag")).toContainText("Not set");
    await btn(second, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription added.");
    expect(tagWrites(requests.slice(mark))).toEqual([]);
    await close();
  });

  test("E2E-21: a failed tag step leaves the subscription saved and says so", async ({ browser, request }) => {
    const s = await addNet(request);
    const entertainment = await addTag(request, "Entertainment");
    await addTag(request, "Streaming");
    await link(request, s, entertainment);
    setReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9, tag: "Streaming" }, leftOut: [] });
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "change Netflix to SGD 17.90 and tag it Streaming");
    const group = subGroup(page);
    await expect(group).toBeVisible();
    await page.route("**/api/admin/subscriptions/tags/**", async (route) => {
      if (route.request().method() === "PATCH") {
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
        return;
      }
      await route.continue();
    });
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText(
      "The subscription was saved, but its payment or its tag could not be saved. The earlier payment and tag are kept.",
    );
    expect(await subOf(request, s)).toMatchObject({ price: 17.9 });
    expect(await linksOf(request)).toEqual([expect.objectContaining({ subscriptionId: s, tagId: entertainment })]);
    await close();
  });

  test("E2E-22 [guard]: no stored name reaches the answer service and only the owner can ask", async ({ request }) => {
    await addTag(request, "Streaming");
    await addTag(request, "Zq-Hidden-Tag");
    await addNet(request, "Netflix Premium 4K", 17.35);
    const sent = path.join(ANSWER_DIR, "received.jsonl");
    const body = JSON.stringify({ instruction: "tag Netflix as Streaming" });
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
    expect(fs.existsSync(sent) ? fs.readFileSync(sent, "utf8").trim() : "").toBe("");

    const tagsBefore = JSON.stringify((await owner(request, "GET", TAGS)).json);
    setReply(EDIT_TAG("Streaming"));
    const r = await owner(request, "POST", ROUTE, { instruction: "tag Netflix as Streaming" });
    expect(r.status).toBe(200);
    const entries = fs
      .readFileSync(sent, "utf8")
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((l) => JSON.parse(l) as { body: Record<string, unknown> })
      .filter((e) => e.body?.model === "claude-sonnet-5-5");
    expect(entries).toHaveLength(1);
    const text = JSON.stringify(entries[0].body);
    expect(text).toContain("tag Netflix as Streaming");
    for (const hidden of ["Netflix Premium 4K", "Zq-Hidden-Tag", "17.35"]) expect(text).not.toContain(hidden);
    expect(JSON.stringify((await owner(request, "GET", TAGS)).json)).toBe(tagsBefore);
    for (const p of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
      const res = await request.get(p);
      expect(await res.text()).not.toContain("Zq-Hidden-Tag");
    }
  });

  test("E2E-23: the cannot sentence names subscription tags", async ({ browser }) => {
    setReply({ kind: "cannot" });
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "play some music");
    await expect(logOf(page)).toContainText(
      "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, set the monthly income or record a card's or Cash's spending for a month, add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.",
    );
    await close();
  });
});
