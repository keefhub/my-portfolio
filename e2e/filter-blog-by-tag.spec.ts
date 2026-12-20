import fs from "node:fs";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);
test.use({ actionTimeout: 10000 });

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const PUBLISH = "/api/admin/publish/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerCookie(): Promise<string> {
  const token = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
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
  await withRequest(base, async (request) => {
    const response = await request.post(PUBLISH, { headers: { cookie: await ownerCookie() }, maxRedirects: 0 });
    expect(response.status()).toBe(200);
  });
}

async function rawHtml(base: string, url: string): Promise<string> {
  return withRequest(base, async (request) => (await request.get(url)).text());
}

type Fx = { slug: string; title: string; date: string; tags: string[]; status: "published" | "draft" };
const fx = (slug: string, title: string, date: string, tags: string[], status: "published" | "draft" = "published"): Fx => ({ slug, title, date, tags, status });

const P1 = fx("hooks-in-practice", "Hooks in practice", "2026-05-10", ["React"]);
const P2 = fx("reducers-explained", "Reducers explained", "2026-05-09", ["React"]);
const P3 = fx("cold-brew-notes", "Cold brew notes", "2026-05-08", ["Coffee"]);
const P4 = fx("untagged-musings", "Untagged musings", "2026-05-07", []);
const D1 = fx("secret-plans", "Secret plans", "2026-05-06", ["Secret"], "draft");

async function seed(base: string, posts: Fx[]): Promise<void> {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
  await publish(base);
  if (posts.length === 0) {
    await expect.poll(() => rawHtml(base, "/blog/"), { timeout: 60000 }).toContain("No posts yet");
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
  const published = posts.filter((p) => p.status === "published");
  await expect.poll(() => rawHtml(base, "/blog/"), { timeout: 60000 }).toContain(published[published.length - 1].title);
}

test.afterAll(async () => {
  await seed(baseUrlOf(), []);
});

const tagNav = (page: Page) => page.getByRole("navigation", { name: "Blog tags" });

test("E2E-01: visitor sees All and one choice per tag of the published posts", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3, D1]);
  const html = await rawHtml(base, "/blog/");
  for (const p of [P1, P2, P3]) expect(html).toContain(p.title);
  expect(html).toContain("Blog tags");
  expect(html).toContain("/blog/?tag=react");
  expect(html).not.toContain("Secret");
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/");
  const links = tagNav(page).getByRole("link");
  await expect(links).toHaveCount(3);
  await expect(links).toHaveText(["All", "React", "Coffee"]);
  const hrefs = await links.evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  expect(hrefs).toEqual(["/blog/", "/blog/?tag=react", "/blog/?tag=coffee"]);
  await expect(links.nth(0)).toHaveAttribute("aria-current", "page");
  await expect(links.nth(1)).not.toHaveAttribute("aria-current", "page");
  await expect(links.nth(2)).not.toHaveAttribute("aria-current", "page");
  await expect(page.locator("body")).not.toContainText("Secret");
  await context.close();
});

test("E2E-03: tags that differ only in capital letters are one choice", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, { ...P2, tags: ["react"] }]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/");
  const links = tagNav(page).getByRole("link");
  await expect(links).toHaveCount(2);
  await expect(links).toHaveText(["All", "React"]);
  await expect(links.nth(1)).toHaveAttribute("href", "/blog/?tag=react");
  await context.close();
});

test("E2E-12: a blog with no tags shows only All, and one with no posts shows no row", async ({ browser }) => {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await seed(base, [P4]);
  await page.goto("/blog/");
  await expect(page.getByText(P4.title)).toBeVisible();
  const links = tagNav(page).getByRole("link");
  await expect(links).toHaveCount(1);
  await expect(links).toHaveText(["All"]);
  await expect(links.first()).toHaveAttribute("aria-current", "page");
  await seed(base, []);
  await page.goto("/blog/");
  await expect(page.getByText("No posts yet — check back soon!")).toBeVisible();
  await expect(tagNav(page)).toHaveCount(0);
  await expect(page.getByText("Showing all posts")).toHaveCount(0);
  await context.close();
});

test("E2E-13: a very long tag and many tags wrap on a 360 px screen", async ({ browser }) => {
  const base = baseUrlOf();
  const long = "T".repeat(60);
  const others = ["a", "b", "c", "d", "e", "f", "g", "h"].map((c) => "tag" + c.repeat(9));
  const posts = [
    fx("long-tag", "Long tag post", "2026-05-20", [long]),
    ...others.map((t, i) => fx("other-" + i, "Other post " + i, "2026-05-1" + i, [t])),
  ];
  await seed(base, posts);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/blog/");
  const links = tagNav(page).getByRole("link");
  await expect(links).toHaveCount(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const m = await links.filter({ hasText: long }).evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(m.sw).toBeLessThanOrEqual(m.cw + 1);
  const tops = await links.evaluateAll((els) => els.map((e) => (e as HTMLElement).offsetTop));
  expect(new Set(tops).size).toBeGreaterThan(1);
  await context.close();
});

const noteFor = (typed: string): string => 'No posts have the tag "' + typed + '". Showing all posts.';
const titleOn = (page: Page, title: string) => page.getByText(title, { exact: true });
const choiceLink = (page: Page, name: string) => tagNav(page).getByRole("link", { name, exact: true });

async function expectTitles(page: Page, shown: Fx[], hidden: Fx[]): Promise<void> {
  for (const p of shown) await expect(titleOn(page, p.title)).toBeVisible();
  for (const p of hidden) await expect(titleOn(page, p.title)).toHaveCount(0);
}

test("E2E-02: visitor chooses a tag and sees only its posts", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/");
  await choiceLink(page, "React").click();
  await expect(page).toHaveURL(/\/blog\/\?tag=react$/);
  await expectTitles(page, [P1, P2], [P3]);
  await expect(choiceLink(page, "React")).toHaveAttribute("aria-current", "page");
  await expect(choiceLink(page, "All")).not.toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-04: tags that differ only in capital letters are one choice when filtering", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, { ...P2, tags: ["react"] }, P3]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/");
  await choiceLink(page, "React").click();
  await expect(page).toHaveURL(/\?tag=react$/);
  await expectTitles(page, [P1, P2], [P3]);
  await context.close();
});

test("E2E-05: visitor opens a shared address that carries a tag", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/?tag=REACT");
  await expectTitles(page, [P1, P2], [P3]);
  await expect(choiceLink(page, "React")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Showing all posts")).toHaveCount(0);
  await context.close();
});

test("E2E-06: visitor opens the blog with a tag no published post has", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  for (const [url, typed] of [["/blog/?tag=Rust", "Rust"], ["/blog/?tag=Reakt", "Reakt"], ["/blog/?tag=", ""]] as const) {
    await page.goto(url);
    await expect(page.getByText(noteFor(typed), { exact: true })).toBeVisible();
    await expectTitles(page, [P1, P2, P3], []);
    await expect(choiceLink(page, "All")).toHaveAttribute("aria-current", "page");
  }
  await context.close();
});

test("E2E-07: a tag used only by drafts is not a known tag", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3, D1]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/?tag=Secret");
  await expect(page.getByText(noteFor("Secret"), { exact: true })).toBeVisible();
  await expectTitles(page, [P1, P2, P3], [D1]);
  await expect(choiceLink(page, "All")).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-08: visitor chooses All and sees every post including untagged ones", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P4]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/?tag=react");
  await expect(titleOn(page, P4.title)).toHaveCount(0);
  await choiceLink(page, "All").click();
  await expect(page).toHaveURL(/\/blog\/$/);
  await expectTitles(page, [P1, P2, P4], []);
  await context.close();
});

test("E2E-09: visitor goes back after choosing a tag", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/");
  await choiceLink(page, "React").click();
  await expect(page).toHaveURL(/\?tag=react$/);
  await expect(titleOn(page, P3.title)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/blog\/$/);
  await expectTitles(page, [P1, P2, P3], []);
  await expect(choiceLink(page, "All")).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-10 [guard]: the blog stays a kept page that is the same for every visitor", async () => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3, D1]);
  const plain = await rawHtml(base, "/blog/");
  const tagged = await rawHtml(base, "/blog/?tag=react");
  expect(tagged).toBe(plain);
  expect(fs.existsSync(".next/server/app/blog.html")).toBe(true);
});

test("E2E-11 [guard]: the feed and the sitemap are the same with or without a tag", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3, D1]);
  await expect.poll(() => rawHtml(base, "/rss.xml"), { timeout: 60000 }).toContain(P3.title);
  await expect.poll(() => rawHtml(base, "/sitemap.xml"), { timeout: 60000 }).toContain(P3.slug);
  const feedBefore = await rawHtml(base, "/rss.xml");
  const mapBefore = await rawHtml(base, "/sitemap.xml");
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/?tag=React");
  await expect(choiceLink(page, "React")).toHaveAttribute("aria-current", "page");
  await context.close();
  expect(await rawHtml(base, "/rss.xml")).toBe(feedBefore);
  expect(await rawHtml(base, "/sitemap.xml")).toBe(mapBefore);
  for (const p of [P1, P2, P3]) expect(feedBefore).toContain(p.title);
  expect(feedBefore).not.toContain("Secret");
  expect(mapBefore).not.toContain("Secret");
});

test("E2E-14: visitor chooses a tag and sees only its posts in Featured and All Posts", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/blog/");
  const featured = page.getByRole("region", { name: "Featured" });
  const all = page.getByRole("region", { name: "All Posts" });
  await choiceLink(page, "Coffee").click();
  await expect(page).toHaveURL(/\?tag=coffee$/);
  await expect(featured).toHaveCount(0);
  await expect(all.getByText(P3.title, { exact: true })).toBeVisible();
  await expect(all.getByText(P1.title, { exact: true })).toHaveCount(0);
  await expect(all.getByText(P2.title, { exact: true })).toHaveCount(0);
  await choiceLink(page, "React").click();
  await expect(page).toHaveURL(/\?tag=react$/);
  await expect(featured.getByText(P1.title, { exact: true })).toBeVisible();
  await expect(all.getByText(P2.title, { exact: true })).toBeVisible();
  await expect(all.getByText(P1.title, { exact: true })).toHaveCount(0);
  await expect(all.getByText(P3.title, { exact: true })).toHaveCount(0);
  await context.close();
});

test("E2E-15 [guard]: a visitor without script sees the unfiltered view", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const context = await browser.newContext({ baseURL: base, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/blog/?tag=react");
  await expectTitles(page, [P1, P2, P3], []);
  await expect(choiceLink(page, "All")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Showing all posts")).toHaveCount(0);
  await context.close();
});
