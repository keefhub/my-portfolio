import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for blog-tags-and-filter. Lines are numbered in order: §5.1-§5.8 (hard constraints) and
// §6.1-§6.9 (definition of done) of docs/requirements/blog-tags-and-filter-intent.md.

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);
test.use({ actionTimeout: 10000 });

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const PUBLISH = "/api/admin/publish/";
const POSTS_API = "/api/admin/blog-posts/";
const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const NEED_TAG = "At least one tag is needed to publish a post.";
const setting = (name: string): string => process.env[name] ?? "";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerToken(): Promise<string> {
  return encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
}

async function withRequest<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
}

async function publish(base: string): Promise<void> {
  const cookie = SESSION_COOKIE + "=" + (await ownerToken());
  await withRequest(base, async (request) => {
    const response = await request.post(PUBLISH, { headers: { cookie }, maxRedirects: 0 });
    expect(response.status()).toBe(200);
  });
}

const rawText = (base: string, url: string): Promise<string> => withRequest(base, async (r) => (await r.get(url)).text());

async function postToRoute(base: string, content: Record<string, unknown>): Promise<{ status: number; json: unknown }> {
  const cookie = SESSION_COOKIE + "=" + (await ownerToken());
  return withRequest(base, async (request) => {
    const response = await request.post(POSTS_API, {
      headers: { cookie, "content-type": "application/json" },
      data: JSON.stringify({ content }),
      maxRedirects: 0,
    });
    let json: unknown = {};
    try {
      json = JSON.parse(await response.text());
    } catch {
      json = {};
    }
    return { status: response.status(), json };
  });
}

type Fx = { slug: string; title: string; date: string; tags: string[]; status: "published" | "draft" };
const fx = (slug: string, title: string, date: string, tags: string[], status: "published" | "draft" = "published"): Fx => ({ slug, title, date, tags, status });

const P1 = fx("hooks-in-practice", "Hooks in practice", "2026-05-10", ["React"]);
const P2 = fx("reducers-explained", "Reducers explained", "2026-05-09", ["react"]);
const P3 = fx("cold-brew-notes", "Cold brew notes", "2026-05-08", ["Coffee"]);
const P4 = fx("untagged-musings", "Untagged musings", "2026-05-07", []);
const D1 = fx("secret-plans", "Secret plans", "2026-05-06", ["SecretOnlyDraftTag"], "draft");

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}
type Stored = { slug: string; status: string; data: Record<string, unknown> };
function dbPosts(): Stored[] {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return [];
  const list = (JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>).blog_posts;
  return Array.isArray(list) ? (list as Stored[]) : [];
}

async function seed(base: string, posts: Fx[]): Promise<void> {
  dbReset();
  await publish(base);
  if (posts.length === 0) {
    await expect.poll(() => rawText(base, "/blog/"), { timeout: 60000 }).toContain("No posts yet");
    return;
  }
  fs.writeFileSync(
    DB_FILE,
    JSON.stringify({
      blog_posts: posts.map((p, i) => ({
        slug: p.slug,
        status: p.status,
        data: {
          title: p.title,
          excerpt: "Excerpt " + p.slug + ".",
          date: p.date,
          tags: p.tags,
          featured: i === 0,
          coverImage: "",
          coverAlt: "",
          body: "Body of " + p.slug + ".\n",
        },
      })),
    }),
  );
  await publish(base);
  const live = posts.filter((p) => p.status === "published");
  // the kept copy is renewed in the background: wait until it shows exactly this set (an older copy may still
  // hold the previous test's posts, which would make later reads straddle the renewal)
  const others = [P1, P2, P3, P4, D1].filter((p) => !live.some((l) => l.slug === p.slug));
  await expect
    .poll(
      async () => {
        const html = await rawText(base, "/blog/");
        return live.every((p) => html.includes(p.title)) && others.every((p) => !html.includes(p.title));
      },
      { timeout: 60000 },
    )
    .toBe(true);
}

test.afterAll(async () => {
  await seed(baseUrlOf(), []);
});

const tagNav = (page: Page) => page.getByRole("navigation", { name: "Blog tags" });
const choice = (page: Page, name: string) => tagNav(page).getByRole("link", { name, exact: true });
const title = (page: Page, t: string) => page.getByText(t, { exact: true });
const noteFor = (typed: string): string => 'No posts have the tag "' + typed + '". Showing all posts.';
const card = (page: Page, t: string) => page.locator("article").filter({ has: page.getByRole("heading", { name: t }) });

async function visitor(browser: Browser, base: string) {
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  return { context, page: await context.newPage() };
}

async function ownerPostsPage(browser: Browser, base: string) {
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await ownerToken(), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Posts", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Blog posts", exact: true })).toBeVisible();
  return { context, page };
}

async function chooseDay(page: Page, iso: string): Promise<void> {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  await page.getByRole("button", { name: /^Date\b/ }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a date", exact: true });
  const heading = ((await dialog.getByText(/^[A-Z][a-z]{2} \d{4}$/).textContent()) ?? "").trim();
  const shown = Number(heading.slice(4)) * 12 + months.indexOf(heading.slice(0, 3));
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

async function fillNewPost(page: Page, slug: string, tags: string, status: "Published" | "Draft"): Promise<void> {
  await page.getByRole("button", { name: "Add post", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Add post", level: 3 })).toBeVisible();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Typed title " + slug);
  await page.getByRole("textbox", { name: "Excerpt", exact: true }).fill("Typed excerpt");
  await chooseDay(page, "2026-05-15");
  await page.getByRole("textbox", { name: "Slug", exact: true }).fill(slug);
  await page.getByRole("textbox", { name: "Tags", exact: true }).fill(tags);
  const surface = page.getByRole("textbox", { name: "Post text", exact: true });
  const bodyBox = page.getByRole("textbox", { name: "Body", exact: true });
  await expect(surface.or(bodyBox)).toBeVisible();
  if (await surface.isVisible()) await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await bodyBox.fill("Typed body");
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption(status);
}

test("E2E-ACC-01: publishing a post with no tags is refused with a message and the post stays unpublished (§6.1)", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const { context, page } = await ownerPostsPage(browser, base);
  await fillNewPost(page, "needs-a-tag", "", "Published");
  await page.getByRole("dialog", { name: /^(Add|Edit) post$/ }).getByRole("button", { name: "Save post", exact: true }).click();
  await expect(page.getByText(NEED_TAG)).toBeVisible({ timeout: 10000 });
  expect(dbPosts().filter((p) => p.status === "published")).toHaveLength(0);
  // adding a tag lets the same form publish
  await page.getByRole("textbox", { name: "Tags", exact: true }).fill("react");
  await page.getByRole("dialog", { name: /^(Add|Edit) post$/ }).getByRole("button", { name: "Save post", exact: true }).click();
  await expect(page.getByText("Entry saved", { exact: true })).toBeVisible({ timeout: 15000 });
  expect(dbPosts().find((p) => p.slug === "needs-a-tag")?.status).toBe("published");
  await context.close();
});

test("E2E-ACC-02: a draft with no tags saves in the admin panel (§6.2)", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const { context, page } = await ownerPostsPage(browser, base);
  await fillNewPost(page, "plain-draft", "", "Draft");
  await page.getByRole("dialog", { name: /^(Add|Edit) post$/ }).getByRole("button", { name: "Save post", exact: true }).click();
  await expect(page.getByText("Entry saved", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(NEED_TAG)).toHaveCount(0);
  const stored = dbPosts().find((p) => p.slug === "plain-draft");
  expect(stored?.status).toBe("draft");
  expect(stored?.data.tags ?? []).toEqual([]);
  await context.close();
});

test("E2E-ACC-03: the public blog shows All and one choice per tag of published posts, none from drafts (§6.3)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3, D1]);
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/");
  const links = tagNav(page).getByRole("link");
  await expect(links).toHaveText(["All", "React", "Coffee"]);
  await expect(choice(page, "All")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("body")).not.toContainText("SecretOnlyDraftTag");
  await context.close();
});

test("E2E-ACC-04: choosing a tag shows only its posts ignoring capitals, and the address carries the tag (§6.4)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/");
  await choice(page, "React").click();
  await expect(page).toHaveURL(/\/blog\/\?tag=react$/);
  await expect(title(page, P1.title)).toBeVisible();
  await expect(title(page, P2.title)).toBeVisible();
  await expect(title(page, P3.title)).toHaveCount(0);
  await context.close();
});

test("E2E-ACC-05: opening a shared address that carries a tag shows that tag's posts directly (§6.5)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/?tag=COFFEE");
  await expect(title(page, P3.title)).toBeVisible();
  await expect(title(page, P1.title)).toHaveCount(0);
  await expect(title(page, P2.title)).toHaveCount(0);
  await expect(choice(page, "Coffee")).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-ACC-06: clicking a tag on a post card or on a post's own page opens the blog filtered to it (§6.6)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/");
  await card(page, P3.title).getByRole("link", { name: "Coffee", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/\?tag=Coffee$/);
  await expect(title(page, P3.title)).toBeVisible();
  await expect(title(page, P1.title)).toHaveCount(0);
  await page.goto("/blog/" + P1.slug + "/");
  await page.locator("article header").getByRole("link", { name: "React", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/\?tag=React$/);
  await expect(title(page, P1.title)).toBeVisible();
  await expect(title(page, P2.title)).toBeVisible();
  await expect(title(page, P3.title)).toHaveCount(0);
  await context.close();
});

test("E2E-ACC-07: choosing All shows every published post again, untagged ones included (§6.7)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P3, P4]);
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/?tag=react");
  await expect(title(page, P4.title)).toHaveCount(0);
  await choice(page, "All").click();
  await expect(page).toHaveURL(/\/blog\/$/);
  for (const p of [P1, P3, P4]) await expect(title(page, p.title)).toBeVisible();
  await context.close();
});

test("E2E-ACC-08: an unknown tag shows every published post and a note that no posts have that tag (§6.8)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P3, P4]);
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/?tag=Rust");
  await expect(page.getByText(noteFor("Rust"), { exact: true })).toBeVisible();
  for (const p of [P1, P3, P4]) await expect(title(page, p.title)).toBeVisible();
  await context.close();
});

test("E2E-ACC-09: the production build still lists /blog/ as a static page (§6.9)", async () => {
  const base = baseUrlOf();
  await seed(base, [P1, P3]);
  expect(fs.existsSync(".next/server/app/blog.html")).toBe(true);
  expect(await rawText(base, "/blog/?tag=react")).toBe(await rawText(base, "/blog/"));
});

test("E2E-ACC-10: the server refuses a published post with no tags whatever the client sends, and the panel says a tag is needed (§5.1)", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const body = { title: "Direct", excerpt: "E", date: "2026-03-01", slug: "direct", draft: false, featured: false, coverImage: "", coverAlt: "", body: "B" };
  for (const tags of [undefined, [], ["", "  "]]) {
    const reply = await postToRoute(base, tags === undefined ? body : { ...body, tags });
    expect(reply.status).toBe(400);
    expect(reply.json).toEqual({ error: "tag-required" });
  }
  expect(dbPosts()).toHaveLength(0);
  const { context, page } = await ownerPostsPage(browser, base);
  await fillNewPost(page, "panel-refused", " , ", "Published");
  await page.getByRole("dialog", { name: /^(Add|Edit) post$/ }).getByRole("button", { name: "Save post", exact: true }).click();
  await expect(page.getByText(NEED_TAG)).toBeVisible({ timeout: 10000 });
  expect(dbPosts()).toHaveLength(0);
  await context.close();
});

test("E2E-ACC-11: a draft with no tags can still be saved, and autosave keeps it (§5.2)", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const body = { title: "Draft route", excerpt: "E", date: "2026-03-01", slug: "draft-route", draft: true, featured: false, coverImage: "", coverAlt: "", body: "B", tags: [] };
  expect((await postToRoute(base, body)).status).toBe(200);
  expect(dbPosts().find((p) => p.slug === "draft-route")?.status).toBe("draft");
  const { context, page } = await ownerPostsPage(browser, base);
  const row = page.locator("tbody > tr").filter({ hasText: "Draft route" });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Renamed draft");
  await expect.poll(() => dbPosts().find((p) => p.slug === "draft-route")?.data.title, { timeout: 15000 }).toBe("Renamed draft");
  const stored = dbPosts().find((p) => p.slug === "draft-route");
  expect(stored?.status).toBe("draft");
  expect(stored?.data.tags ?? []).toEqual([]);
  await expect(page.getByText(NEED_TAG)).toHaveCount(0);
  await context.close();
});

test("E2E-ACC-12: no draft and no draft-only tag appears on any public page, choice or filtered view (§5.3)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P3, D1]);
  const html = await rawText(base, "/blog/");
  expect(html).not.toContain("SecretOnlyDraftTag");
  expect(html).not.toContain(D1.title);
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/?tag=SecretOnlyDraftTag");
  await expect(page.getByText(noteFor("SecretOnlyDraftTag"), { exact: true })).toBeVisible();
  await expect(title(page, D1.title)).toHaveCount(0);
  await expect(choice(page, "SecretOnlyDraftTag")).toHaveCount(0);
  const draftPage = await page.goto("/blog/" + D1.slug + "/");
  expect(draftPage?.status()).toBe(404);
  await context.close();
});

test("E2E-ACC-13: /blog/ is one kept page, the same for every address, never reading the request (§5.4)", async () => {
  const base = baseUrlOf();
  await seed(base, [P1, P3, D1]);
  const plain = await rawText(base, "/blog/");
  expect(await rawText(base, "/blog/?tag=react")).toBe(plain);
  expect(await rawText(base, "/blog/?tag=nonsense")).toBe(plain);
  expect(fs.existsSync(".next/server/app/blog.html")).toBe(true);
  const withCookie = await withRequest(base, async (r) => (await r.get("/blog/", { headers: { cookie: "x=1" } })).text());
  expect(withCookie).toBe(plain);
});

test("E2E-ACC-14: an unknown, empty or misspelled tag shows every published post with a note, never an empty or broken page (§5.5)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P3, P4]);
  const { context, page } = await visitor(browser, base);
  for (const [url, typed] of [["/blog/?tag=Reakt", "Reakt"], ["/blog/?tag=", ""]] as const) {
    await page.goto(url);
    await expect(page.getByText(noteFor(typed), { exact: true })).toBeVisible();
    for (const p of [P1, P3, P4]) await expect(title(page, p.title)).toBeVisible();
    await expect(choice(page, "All")).toHaveAttribute("aria-current", "page");
  }
  await context.close();
});

test("E2E-ACC-15: the feed and the sitemap list the same published posts with or without a tag filter (§5.6)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P3, P4, D1]);
  const strip = (s: string) => s.replace(/<lastBuildDate>.*?<\/lastBuildDate>/g, "").replace(/<lastmod>.*?<\/lastmod>/g, "");
  await expect.poll(() => rawText(base, "/rss.xml"), { timeout: 60000 }).toContain(P3.slug);
  await expect.poll(() => rawText(base, "/sitemap.xml"), { timeout: 60000 }).toContain(P3.slug);
  const before = [strip(await rawText(base, "/rss.xml")), strip(await rawText(base, "/sitemap.xml"))];
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/?tag=react");
  await choice(page, "Coffee").click();
  await expect(page).toHaveURL(/\?tag=coffee$/);
  await context.close();
  const after = [strip(await rawText(base, "/rss.xml")), strip(await rawText(base, "/sitemap.xml"))];
  expect(after).toEqual(before);
  for (const body of after) {
    for (const p of [P1, P3, P4]) expect(body).toContain(p.slug);
    expect(body).not.toContain(D1.slug);
    expect(body).not.toContain("?tag=");
  }
});

test("E2E-ACC-16: an already published untagged post stays visible on the blog under All (§5.7)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P4]);
  const { context, page } = await visitor(browser, base);
  await page.goto("/blog/");
  await expect(title(page, P4.title)).toBeVisible();
  await choice(page, "React").click();
  await expect(title(page, P4.title)).toHaveCount(0);
  await choice(page, "All").click();
  await expect(title(page, P4.title)).toBeVisible();
  await page.goto("/blog/" + P4.slug + "/");
  await expect(page.getByRole("heading", { name: P4.title, level: 1 })).toBeVisible();
  await context.close();
});

test("E2E-ACC-17: the goal adds no dependency beyond the base branch (§5.8)", () => {
  const read = (cmd: string[]) => spawnSync("git", cmd, { encoding: "utf8" });
  const baseRef = ["origin/develop", "develop"].find((r) => read(["rev-parse", "--verify", r]).status === 0);
  expect(baseRef, "a base branch to compare with").toBeDefined();
  const old = JSON.parse(read(["show", baseRef + ":package.json"]).stdout) as Record<string, Record<string, string>>;
  const now = JSON.parse(fs.readFileSync("package.json", "utf8")) as Record<string, Record<string, string>>;
  for (const group of ["dependencies", "devDependencies"]) {
    expect(now[group] ?? {}, group).toEqual(old[group] ?? {});
  }
});
