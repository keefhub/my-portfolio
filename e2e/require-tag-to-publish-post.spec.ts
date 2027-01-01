import fs from "node:fs";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(120000);

const AFTER_DUE = 3500;
const MESSAGE = "At least one tag is needed to publish a post.";
const API = "/api/admin/blog-posts/";
const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const setting = (name: string): string => process.env[name] ?? "";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}
function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
}
function writeDbFile(patch: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), ...patch }));
}
type StoredPost = { slug: string; status: string; data: Record<string, unknown> };
const dbPosts = (): StoredPost[] => {
  const list = readDbFile().blog_posts;
  return Array.isArray(list) ? (list as StoredPost[]) : [];
};
type Version = { id: string; savedAt: string; status?: string; data: Record<string, unknown> };
function dbVersions(slug: string): Version[] {
  const history = readDbFile().entryHistory as Record<string, Record<string, Version[]>> | undefined;
  return history?.blog_posts?.[slug] ?? [];
}

async function cookie(): Promise<string> {
  const token = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
  return await encode({ token, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}

async function call(method: "get" | "post" | "put", url: string, body?: unknown): Promise<{ status: number; json: unknown }> {
  const request: APIRequestContext = await playwrightRequest.newContext({ baseURL: baseUrlOf() });
  try {
    const headers: Record<string, string> = { cookie: SESSION_COOKIE + "=" + (await cookie()) };
    const options: { headers: Record<string, string>; maxRedirects: number; data?: string } = { headers, maxRedirects: 0 };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      options.data = JSON.stringify(body);
    }
    const response = await request[method](url, options);
    let json: unknown = {};
    try {
      json = JSON.parse(await response.text());
    } catch {
      json = {};
    }
    return { status: response.status(), json };
  } finally {
    await request.dispose();
  }
}

type Content = Record<string, unknown>;
const content = (slug: string, tags: string[] | undefined, draft: boolean): Content => {
  const base: Content = { title: "Post " + slug, excerpt: "Excerpt", date: "2026-03-01", slug, draft, featured: false, coverImage: "", coverAlt: "", body: "Body" };
  if (tags !== undefined) base.tags = tags;
  return base;
};
const post = (c: Content) => call("post", API, { content: c });
const put = (slug: string, c: Content) => call("put", API + "?id=" + slug, { content: c });

function seedFile(slug: string, status: "draft" | "published", tags: string[]): void {
  writeDbFile({
    blog_posts: [
      { slug, status, data: { title: "Post " + slug, excerpt: "Excerpt", date: "2026-03-01", tags, featured: false, coverImage: "", coverAlt: "", body: "Body" } },
    ],
  });
}

async function ownerPage(browser: Browser): Promise<{ close: () => Promise<void>; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await cookie(), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Posts", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Blog posts", exact: true })).toBeVisible();
  return { close: () => context.close(), page };
}

const tagsBox = (page: Page): Locator => page.getByRole("textbox", { name: "Tags", exact: true });
const status = (page: Page): Locator => page.getByRole("combobox", { name: "Status", exact: true });
const saveButton = (page: Page): Locator => page.getByRole("dialog", { name: /^(Add|Edit) (entry|post)$/ }).getByRole("button", { name: "Save post", exact: true });

async function chooseDay(page: Page, iso: string): Promise<void> {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  await page.getByRole("button", { name: /^Date\b/ }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a date", exact: true });
  const title = ((await dialog.getByText(/^[A-Z][a-z]{2} \d{4}$/).textContent()) ?? "").trim();
  const shown = Number(title.slice(4)) * 12 + months.indexOf(title.slice(0, 3));
  const [y, m, d] = iso.split("-").map(Number);
  const diff = y * 12 + m - 1 - shown;
  for (let i = 0; i < Math.floor(Math.abs(diff) / 12); i += 1) {
    await dialog.getByRole("button", { name: diff > 0 ? "Next year" : "Previous year", exact: true }).click();
  }
  for (let i = 0; i < Math.abs(diff) % 12; i += 1) {
    await dialog.getByRole("button", { name: diff > 0 ? "Next month" : "Previous month", exact: true }).click();
  }
  await dialog.getByRole("button", { name: `${d} ${months[m - 1]} ${y}`, exact: true }).click();
}

async function fillNewPost(page: Page, slug: string, tags: string, publish: boolean): Promise<void> {
  await page.getByRole("button", { name: "Add post", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Add post", level: 3 })).toBeVisible();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Typed title");
  await page.getByRole("textbox", { name: "Excerpt", exact: true }).fill("Typed excerpt");
  await chooseDay(page, "2026-05-15");
  await page.getByRole("textbox", { name: "Slug", exact: true }).fill(slug);
  await tagsBox(page).fill(tags);
  const surface = page.getByRole("textbox", { name: "Post text", exact: true });
  const bodyBox = page.getByRole("textbox", { name: "Body", exact: true });
  await expect(surface.or(bodyBox)).toBeVisible();
  if (await surface.isVisible()) await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await bodyBox.fill("Typed body");
  if (publish) await status(page).selectOption("Published");
}

async function editRow(page: Page, title: string): Promise<void> {
  const row = page.locator("tbody > tr").filter({ hasText: title });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(tagsBox(page)).toBeVisible();
}

test.beforeEach(() => {
  dbReset();
});

test("E2E-01: a published post that has a tag is saved", async ({ browser }) => {
  const viaRoute = await post(content("route-post", ["react"], false));
  expect(viaRoute.status).toBe(200);
  const stored = dbPosts().find((p) => p.slug === "route-post");
  expect(stored?.status).toBe("published");
  expect(stored?.data.tags).toEqual(["react"]);

  const { close, page } = await ownerPage(browser);
  await fillNewPost(page, "tagged-post", "react", true);
  await saveButton(page).click();
  await expect(page.getByText("Entry saved", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(MESSAGE)).toHaveCount(0);
  const editor = dbPosts().find((p) => p.slug === "tagged-post");
  expect(editor?.status).toBe("published");
  expect(editor?.data.tags).toEqual(["react"]);
  await close();
  // the rule is in force: the same tagged post cannot lose its tag while published
  const untagged = await put("route-post", content("route-post", [], false));
  expect(untagged.status).toBe(400);
  expect(untagged.json).toEqual({ error: "tag-required" });
  expect(dbPosts().find((p) => p.slug === "route-post")?.data.tags).toEqual(["react"]);
});

test("E2E-02: the route refuses a published post with no tag and stores nothing", async () => {
  for (const tags of [[], undefined] as const) {
    const reply = await post(content("no-tag", tags as string[] | undefined, false));
    expect(reply.status).toBe(400);
    expect(reply.json).toEqual({ error: "tag-required" });
  }
  expect(dbPosts()).toHaveLength(0);

  expect((await post(content("kept", ["react"], true))).status).toBe(200);
  const versions = dbVersions("kept").length;
  const before = JSON.stringify(dbPosts());
  for (const tags of [[], undefined] as const) {
    const reply = await put("kept", content("kept", tags as string[] | undefined, false));
    expect(reply.status).toBe(400);
    expect(reply.json).toEqual({ error: "tag-required" });
  }
  expect(JSON.stringify(dbPosts())).toBe(before);
  expect(dbVersions("kept").length).toBe(versions);
});

test("E2E-03: the editor refuses to publish a post with no tag and keeps what was typed", async ({ browser }) => {
  const { close, page } = await ownerPage(browser);
  await fillNewPost(page, "untagged", "", true);
  await saveButton(page).click();
  await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Typed title");
  await expect(page.getByRole("textbox", { name: "Excerpt", exact: true })).toHaveValue("Typed excerpt");
  await expect(page.getByRole("textbox", { name: "Slug", exact: true })).toHaveValue("untagged");
  await expect(page.getByRole("textbox", { name: "Body", exact: true })).toHaveValue("Typed body");
  await expect(status(page)).toHaveValue("Published");
  expect(dbPosts().filter((p) => p.status === "published")).toHaveLength(0);
  await close();
});

test("E2E-04: a draft with no tag is saved", async ({ browser }) => {
  const { close, page } = await ownerPage(browser);
  await fillNewPost(page, "plain-draft", "", false);
  await saveButton(page).click();
  await expect(page.getByText("Entry saved", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(MESSAGE)).toHaveCount(0);
  const stored = dbPosts().find((p) => p.slug === "plain-draft");
  expect(stored?.status).toBe("draft");
  expect(stored?.data.tags).toEqual([]);
  // the same untagged post cannot then be published
  await editRow(page, "Typed title");
  await status(page).selectOption("Published");
  await saveButton(page).click();
  await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 10000 });
  expect(dbPosts().find((p) => p.slug === "plain-draft")?.status).toBe("draft");
  await close();
});

test("E2E-05: autosave keeps an untagged draft", async ({ browser }) => {
  expect((await post(content("draft-auto", [], true))).status).toBe(200);
  const { close, page } = await ownerPage(browser);
  await editRow(page, "Post draft-auto");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Renamed draft");
  await expect.poll(() => dbPosts().find((p) => p.slug === "draft-auto")?.data.title, { timeout: 15000 }).toBe("Renamed draft");
  const stored = dbPosts().find((p) => p.slug === "draft-auto");
  expect(stored?.status).toBe("draft");
  expect(stored?.data.tags).toEqual([]);
  await expect(page.getByText(MESSAGE)).toHaveCount(0);
  // once the owner sets Published with no tag, autosave refuses it
  await status(page).selectOption("Published");
  await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(AFTER_DUE);
  expect(dbPosts().find((p) => p.slug === "draft-auto")?.status).toBe("draft");
  await close();
});

test("E2E-06: autosave writes nothing when the last tag of a published post is cleared", async ({ browser }) => {
  expect((await post(content("auto-pub", ["react"], false))).status).toBe(200);
  const versions = dbVersions("auto-pub").length;
  const { close, page } = await ownerPage(browser);
  await editRow(page, "Post auto-pub");
  await tagsBox(page).fill("");
  await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(AFTER_DUE);
  const stored = dbPosts().find((p) => p.slug === "auto-pub");
  expect(stored?.status).toBe("published");
  expect(stored?.data.tags).toEqual(["react"]);
  expect(dbVersions("auto-pub").length).toBe(versions);
  await close();
});

test("E2E-07: tags that are only blanks do not count", async ({ browser }) => {
  const { close, page } = await ownerPage(browser);
  await fillNewPost(page, "blank-tags", ", ,  ,", true);
  await saveButton(page).click();
  await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 10000 });
  expect(dbPosts().filter((p) => p.status === "published")).toHaveLength(0);
  await close();
  expect((await post(content("blank-route", ["react"], true))).status).toBe(200);
  const reply = await put("blank-route", content("blank-route", [" ", ","], false));
  expect(reply.status).toBe(400);
  expect(reply.json).toEqual({ error: "tag-required" });
});

test("E2E-08: the last tag of a published post cannot be removed", async ({ browser }) => {
  expect((await post(content("kept-tag", ["react"], false))).status).toBe(200);
  const versions = dbVersions("kept-tag").length;
  const { close, page } = await ownerPage(browser);
  await editRow(page, "Post kept-tag");
  await tagsBox(page).fill("");
  await saveButton(page).click();
  await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 10000 });
  const reply = await put("kept-tag", content("kept-tag", [], false));
  expect(reply.status).toBe(400);
  expect(reply.json).toEqual({ error: "tag-required" });
  const stored = dbPosts().find((p) => p.slug === "kept-tag");
  expect(stored?.status).toBe("published");
  expect(stored?.data.tags).toEqual(["react"]);
  expect(dbVersions("kept-tag").length).toBe(versions);
  await close();
});

test("E2E-09: a restore of a published version with no tag is refused", async () => {
  expect((await post(content("hist-post", ["react"], true))).status).toBe(200);
  const data = (tags: string[]) => ({ title: "Post hist-post", excerpt: "Excerpt", date: "2026-03-01", tags, featured: false, coverImage: "", coverAlt: "", body: "Body" });
  writeDbFile({
    entryHistory: {
      blog_posts: {
        "hist-post": [
          { id: "1", savedAt: "2026-03-01T09:00:00.000Z", status: "published", data: data([]) },
          { id: "2", savedAt: "2026-03-02T09:00:00.000Z", status: "published", data: data(["react"]) },
          { id: "3", savedAt: "2026-03-03T09:00:00.000Z", status: "draft", data: data([]) },
        ],
      },
    },
  });
  const before = JSON.stringify(dbPosts());
  const refused = await call("post", "/api/admin/history/", { section: "blog-posts", id: "hist-post", versionId: "1" });
  expect(refused.status).toBe(400);
  expect(refused.json).toEqual({ error: "invalid" });
  expect(JSON.stringify(dbPosts())).toBe(before);
  const allowed = await call("post", "/api/admin/history/", { section: "blog-posts", id: "hist-post", versionId: "2" });
  expect(allowed.status).toBe(200);
});

test("E2E-12 [guard]: a post already published with no tag stays public and can be saved as a draft", async () => {
  seedFile("old-post", "published", []);
  const read = await call("get", API + "published/");
  expect(read.status).toBe(200);
  expect(JSON.stringify(read.json)).toContain("old-post");
  const reply = await put("old-post", content("old-post", [], true));
  expect(reply.status).toBe(200);
  expect(dbPosts().find((p) => p.slug === "old-post")?.status).toBe("draft");
});

test("E2E-13 [regression]: a restore of a published version with no tag is refused and nothing changes", async () => {
  expect((await post(content("restore-keep", ["react"], false))).status).toBe(200);
  const data = (tags: string[]) => ({ title: "Post restore-keep", excerpt: "Excerpt", date: "2026-03-01", tags, featured: false, coverImage: "", coverAlt: "", body: "Body" });
  writeDbFile({
    entryHistory: {
      blog_posts: {
        "restore-keep": [
          { id: "1", savedAt: "2026-03-01T09:00:00.000Z", status: "published", data: data([]) },
          { id: "2", savedAt: "2026-03-02T09:00:00.000Z", status: "published", data: data(["react"]) },
        ],
      },
    },
  });
  const storedBefore = JSON.stringify(dbPosts().find((p) => p.slug === "restore-keep"));
  const versionsBefore = dbVersions("restore-keep").length;
  const refused = await call("post", "/api/admin/history/", { section: "blog-posts", id: "restore-keep", versionId: "1" });
  expect(refused.status).toBe(400);
  expect(refused.json).toEqual({ error: "invalid" });
  const stored = dbPosts().find((p) => p.slug === "restore-keep");
  expect(JSON.stringify(stored)).toBe(storedBefore);
  expect(stored?.status).toBe("published");
  expect(stored?.data.tags).toEqual(["react"]);
  expect(dbVersions("restore-keep").length).toBe(versionsBefore);
});

// ---- Step 2: the assistant's Approve ----
const APPROVE_MODULE = "../src/lib/admin/assistantPostApprove";
const ANSWER_DIR = ((): string => {
  const key = process.env.ANTHROPIC_API_KEY ?? "";
  return key.startsWith(STAND_IN_PREFIX) ? key.slice(STAND_IN_PREFIX.length) : "";
})();

test("E2E-10: approvePostEdit refuses a published result with no tag before any store call", async () => {
  type Mod = { approvePostEdit: (e: unknown, s?: unknown) => Promise<unknown> };
  const mod = (await import(APPROVE_MODULE)) as Mod;
  const ID = "sit-checks-notes";
  const base = {
    title: "SIT checks notes",
    excerpt: "What I checked",
    date: "2026-12-01",
    slug: ID,
    tags: "react",
    coverImage: "",
    coverAlt: "",
    body: "Body",
    featured: false,
    status: "Published",
  };
  const calls = { load: 0, add: 0, update: 0, remove: 0 };
  const store = {
    load: async () => {
      calls.load += 1;
      return [{ id: ID, position: 0, content: base }];
    },
    add: async (...a: unknown[]) => {
      calls.add += 1;
      return { id: ID, position: 0, content: a[0] };
    },
    update: async (...a: unknown[]) => {
      calls.update += 1;
      return { id: ID, position: 0, content: a[1] };
    },
    remove: async () => {
      calls.remove += 1;
    },
  };
  const refused = await mod.approvePostEdit({ entryId: ID, before: base, after: { ...base, tags: "" }, problems: {}, note: null }, store);
  expect(refused).toEqual({ ok: false, kind: "tag-required" });
  expect(calls).toEqual({ load: 0, add: 0, update: 0, remove: 0 });
  const allowed = await mod.approvePostEdit({ entryId: ID, before: base, after: { ...base, tags: "react", excerpt: "New" }, problems: {}, note: null }, store);
  expect(allowed).toEqual({ ok: true });
});

test("E2E-11: Approve on a proposal that would clear the last tag of a published post is refused and the card stays", async ({ browser }) => {
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  seedFile("sit-checks-notes", "published", ["react"]);
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  fs.writeFileSync(
    ANSWER_DIR + "/assistant-reply",
    JSON.stringify({ kind: "post-edit", target: "Post sit-checks-notes", set: { tags: [] }, leftOut: [] }),
  );
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await cookie(), url: base }]);
  const page = await context.newPage();
  try {
    await page.goto(PANEL);
    await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
    await page.getByRole("textbox", { name: "Instruction" }).fill("change the tags of Post sit-checks-notes to nothing");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const group = page.getByRole("group", { name: "Proposed post change", exact: true });
    await expect(group).toBeVisible();
    await group.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByRole("log", { name: "Assistant chat" })).toContainText(MESSAGE);
    await expect(group.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
    const stored = dbPosts().find((p) => p.slug === "sit-checks-notes");
    expect(stored?.status).toBe("published");
    expect(stored?.data.tags).toEqual(["react"]);
  } finally {
    await context.close();
  }
});
