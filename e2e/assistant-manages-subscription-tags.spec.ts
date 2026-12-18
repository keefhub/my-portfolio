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
    await sendInstruction(page, "add a tag of 30");
    await expect(addGroup(page)).toHaveCount(1);
    await expect(field(addGroup(page).last(), "Name")).not.toContainText("Problem:");
    await expect(btn(addGroup(page).last(), "Approve")).toBeEnabled();

    setReply(TAG_ADD("b".repeat(31)));
    await sendInstruction(page, "add a tag of 31");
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
