import fs from "node:fs";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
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

const P1 = fx("hooks-in-practice", "Hooks in practice", "2026-05-10", ["React"]);
const P2 = fx("state-notes", "State notes", "2026-05-09", ["react"]);
const P3 = fx("cold-brew-notes", "Cold brew notes", "2026-05-08", ["Coffee"]);
const P4 = fx("old-note", "Old note", "2026-05-07", []);
const P5 = fx("pointers", "Pointers", "2026-05-06", ["C++"]);
const D1 = fx("secret-plans", "Secret plans", "2026-05-05", ["Secret"], "draft");

const nav = (page: Page) => page.getByRole("navigation", { name: "Blog tags" });
const card = (page: Page, title: string) =>
  page.locator("article").filter({ has: page.getByRole("heading", { name: title }) });

async function fresh(browser: Browser, base: string, width = 1280) {
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 } });
  return { context, page: await context.newPage() };
}

test("E2E-01: visitor clicks a tag on a post card", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, { ...P2, tags: ["React"] }, P3]);
  expect(await rawHtml(base, "/blog/")).toContain('href="/blog/?tag=React"');
  const { context, page } = await fresh(browser, base);
  await page.goto("/blog/");
  await card(page, "Hooks in practice").getByRole("link", { name: "React", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/\?tag=React$/);
  await expect(page.getByText("Hooks in practice").first()).toBeVisible();
  await expect(page.getByText("State notes").first()).toBeVisible();
  await expect(page.getByText("Cold brew notes")).toHaveCount(0);
  await expect(nav(page).getByRole("link", { name: "React", exact: true })).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-02: visitor clicks a tag on a post's own page", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P3]);
  const { context, page } = await fresh(browser, base);
  await page.goto("/blog/hooks-in-practice/");
  await page.locator("article header").getByRole("link", { name: "React", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/\?tag=React$/);
  await expect(page.getByText("Hooks in practice").first()).toBeVisible();
  await expect(page.getByText("Cold brew notes")).toHaveCount(0);
  await context.close();
});

test("E2E-03: clicking a tag on a card does not open the post", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P3]);
  const { context, page } = await fresh(browser, base);
  await page.goto("/blog/");
  await expect(page.locator("article a a")).toHaveCount(0);
  await card(page, "Hooks in practice").getByRole("link", { name: "React", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/\?tag=React$/);
  expect(new URL(page.url()).pathname).toBe("/blog/");
  await expect(page.locator("article a a")).toHaveCount(0);
  await expect(page.locator("article header h1")).toHaveCount(0);
  await card(page, "Hooks in practice").getByRole("heading", { name: "Hooks in practice" }).click();
  await expect(page).toHaveURL(/\/blog\/hooks-in-practice\/?$/);
  await context.close();
});

test("E2E-04: a tag spelled with different capitals opens the same posts", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P2, P3]);
  const { context, page } = await fresh(browser, base);
  for (const [title, tag] of [
    ["Hooks in practice", "React"],
    ["State notes", "react"],
  ]) {
    await page.goto("/blog/");
    const link = card(page, title).getByRole("link", { name: tag, exact: true });
    await expect(link).toHaveAttribute("href", "/blog/?tag=" + tag);
    await link.click();
    await expect(page).toHaveURL(new RegExp("\\?tag=" + tag + "$"));
    await expect(page.getByText("Hooks in practice").first()).toBeVisible();
    await expect(page.getByText("State notes").first()).toBeVisible();
    await expect(page.getByText("Cold brew notes")).toHaveCount(0);
  }
  await context.close();
});

test("E2E-05: visitor clicks a tag with punctuation in it", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P5, P3]);
  const { context, page } = await fresh(browser, base);
  await page.goto("/blog/pointers/");
  const link = page.locator("article header").getByRole("link", { name: "C++", exact: true });
  await expect(link).toHaveAttribute("href", "/blog/?tag=C%2B%2B");
  await link.click();
  await expect(page.getByText("Pointers").first()).toBeVisible();
  await expect(page.getByText("Cold brew notes")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("No posts have the tag");
  await context.close();
});

test("E2E-06: visitor goes back after following a tag", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P3]);
  const { context, page } = await fresh(browser, base);
  await page.goto("/blog/hooks-in-practice/");
  await page.locator("article header").getByRole("link", { name: "React", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/\?tag=React$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/blog\/hooks-in-practice\/?$/);
  await expect(page.getByRole("heading", { name: "Hooks in practice" })).toBeVisible();
  await context.close();
});

test("E2E-07: posts without tags show no tag links", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, P4]);
  const { context, page } = await fresh(browser, base);
  await page.goto("/blog/");
  await expect(card(page, "Hooks in practice").locator('a[href*="?tag="]')).toHaveCount(1);
  await expect(card(page, "Old note")).toHaveCount(1);
  await expect(card(page, "Old note").locator('a[href*="?tag="]')).toHaveCount(0);
  await page.goto("/blog/old-note/");
  await expect(page.getByRole("heading", { name: "Old note", level: 1 })).toBeVisible();
  await expect(page.locator('a[href*="?tag="]')).toHaveCount(0);
  expect(await page.locator("article header").evaluate((h) => h.firstElementChild?.tagName)).toBe("H1");
  await context.close();
});

test("E2E-08 [guard]: following a tag link leaves the feed and the sitemap unchanged", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [P1, { ...P2, tags: ["React"] }, P3, D1]);
  const strip = (s: string) => s.replace(/<lastBuildDate>.*?<\/lastBuildDate>/g, "").replace(/<lastmod>.*?<\/lastmod>/g, "");
  const read = async () => [strip(await rawHtml(base, "/rss.xml")), strip(await rawHtml(base, "/sitemap.xml"))];
  await expect.poll(() => rawHtml(base, "/rss.xml"), { timeout: 60000 }).toContain("cold-brew-notes");
  await expect.poll(() => rawHtml(base, "/sitemap.xml"), { timeout: 60000 }).toContain("cold-brew-notes");
  const before = await read();
  const { context, page } = await fresh(browser, base);
  await page.goto("/blog/");
  await card(page, "Hooks in practice").getByRole("link", { name: "React", exact: true }).click();
  await expect(page).toHaveURL(/\?tag=React$/);
  const after = await read();
  expect(after).toEqual(before);
  for (const body of after) {
    expect(body).not.toContain("Secret");
    expect(body).not.toContain("?tag=");
  }
  await context.close();
});

test("E2E-09: a long tag stays inside a 360 px screen", async ({ browser }) => {
  const base = baseUrlOf();
  const long = "T".repeat(60);
  await seed(base, [fx("long-tag", "Long tag", "2026-05-10", [long])]);
  const { context, page } = await fresh(browser, base, 360);
  for (const url of ["/blog/", "/blog/long-tag/"]) {
    await page.goto(url);
    const link = page.locator("article").getByRole("link", { name: long, exact: true });
    await expect(link).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const box = await link.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(360);
  }
  await context.close();
});
