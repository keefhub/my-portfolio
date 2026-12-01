import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);
test.use({ actionTimeout: 10000 });

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

const PUBLISH = "/api/admin/publish/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function cookieValue(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
async function cookieOf(claims: Claims): Promise<string> {
  return SESSION_COOKIE + "=" + (await cookieValue(claims));
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
const readText = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");

async function withOwner<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
}

async function publish(base: string): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.post(PUBLISH, { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ published: true });
  });
}

async function pageText(base: string, url: string): Promise<string> {
  return withOwner(base, async (request) => (await request.get(url)).text());
}

async function waitFor(base: string, url: string, text: string): Promise<void> {
  await expect.poll(() => pageText(base, url), { timeout: 60000 }).toContain(text);
}

async function blank(base: string): Promise<void> {
  dbReset();
  await publish(base);
}

type Scheme = "light" | "dark";
type Size = { width: number; height: number };

async function newContext(
  browser: Browser,
  base: string,
  scheme: Scheme,
  saved?: Scheme,
  viewport: Size = { width: 1280, height: 800 },
  extra: { isMobile?: boolean; hasTouch?: boolean; reducedMotion?: "reduce" | "no-preference" } = {},
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: base, viewport, colorScheme: scheme, ...extra });
  if (saved) {
    await context.addInitScript((value) => {
      try {
        window.localStorage.setItem("theme", value);
      } catch {
        // storage blocked
      }
    }, saved);
  }
  return context;
}

const phone = (browser: Browser, base: string, width: number, height = 800, reducedMotion?: "reduce") =>
  newContext(browser, base, "light", undefined, { width, height }, { isMobile: true, hasTouch: true, reducedMotion });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box");
  return box;
}


type Post = {
  slug: string;
  title: string;
  excerpt: string;
  date: string;
  tags: string[];
  featured: boolean;
  coverImage: string;
  coverAlt: string;
  body: string;
};

const BODY_A =
  "Pothos roots in water within two weeks. Read the [docs](https://example.com/docs) and run `npm run build` once.\n\n```js\n// root it\nconst answer = 42;\n```\n\n| Name | Value |\n| ---- | ----- |\n| alpha | 1 |\n";

const FX_A: Post = {
  slug: "growing-pothos-from-cuttings",
  title: "Growing pothos from cuttings",
  excerpt: "Cut below a node and root it in water.",
  date: "2026-03-10",
  tags: ["plants", "propagation"],
  featured: true,
  coverImage: "/certs/scrum.png",
  coverAlt: "A pothos cutting in a jar",
  body: BODY_A,
};
const FX_B: Post = {
  slug: "watering-a-pothos-in-winter",
  title: "Watering a pothos in winter",
  excerpt: "Less water, more light.",
  date: "2026-04-20",
  tags: ["care"],
  featured: false,
  coverImage: "/certs/blockchain.png",
  coverAlt: "Water droplets",
  body: "Water less in winter.\n",
};
const FX_C: Post = {
  slug: "repotting-without-stress",
  title: "Repotting without stress",
  excerpt: "Pick a pot one size up.",
  date: "2026-02-05",
  tags: ["plants", "soil"],
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: "Repot in spring.\n",
};
const FX_LIST: Post[] = [FX_A, FX_B, FX_C];

const plain = (slug: string, title: string, excerpt: string, date: string, featured: boolean, body: string): Post => ({
  slug,
  title,
  excerpt,
  date,
  tags: [],
  featured,
  coverImage: "",
  coverAlt: "",
  body,
});
const P_BRAVO = plain("bravo-notes", "Bravo notes", "Bravo excerpt.", "2026-05-01", true, "Bravo body.\n");
const P_ALPHA = plain("alpha-notes", "Alpha notes", "Alpha excerpt.", "2026-05-01", true, "Alpha body.\n");

const rep = (ch: string, n: number): string => ch.repeat(n);
const P_LONG_F: Post = { ...plain("long-featured", rep("W", 120), rep("X", 150), "2026-05-02", true, "Long featured body.\n"), tags: [rep("T", 60)] };
const P_LONG_R: Post = { ...plain("long-row", rep("V", 120), rep("Y", 150), "2026-05-01", false, "Long row body.\n"), tags: [rep("U", 60)] };

async function seedPosts(base: string, posts: Post[]): Promise<void> {
  await blank(base);
  fs.writeFileSync(
    DB_FILE,
    JSON.stringify({
      blog_posts: posts.map((p) => ({
        slug: p.slug,
        status: "published",
        data: {
          title: p.title,
          excerpt: p.excerpt,
          date: p.date,
          tags: p.tags,
          featured: p.featured,
          coverImage: p.coverImage,
          coverAlt: p.coverAlt,
          body: p.body,
        },
      })),
    }),
  );
  await publish(base);
  await waitFor(base, "/blog/", posts[posts.length - 1].title);
}

test.afterAll(async () => {
  await blank(baseUrlOf());
});

const articles = (page: Page): Locator => page.locator("main#main-content article");
const featuredRegion = (page: Page): Locator => page.getByRole("region", { name: "Featured", exact: true });
const allPostsRegion = (page: Page): Locator => page.getByRole("region", { name: "All Posts", exact: true });
const titleOf = (article: Locator): Locator => article.getByRole("heading", { level: 2 });

async function sideways(page: Page): Promise<{ scrollWidth: number; scrollX: number }> {
  return page.evaluate(() => {
    const scrollWidth = document.documentElement.scrollWidth;
    window.scrollTo(2000, 0);
    return { scrollWidth, scrollX: window.scrollX };
  });
}

async function expectTitles(region: Locator, titles: string[]): Promise<void> {
  await expect(region.locator("article")).toHaveCount(titles.length);
  await expect(region.locator("article h2")).toHaveText(titles);
}

async function openLaptop(browser: Browser, base: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await newContext(browser, base, "light");
  const page = await context.newPage();
  await page.goto("/blog/");
  return { context, page };
}

test("E2E-01: a featured post leads, the rest follow as rows with date and tags", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, FX_LIST);
  const { context, page } = await openLaptop(browser, base);
  await expect(articles(page)).toHaveCount(3);
  const featured = featuredRegion(page);
  await expect(featured.locator("article")).toHaveCount(1);
  const first = articles(page).first();
  await expect(titleOf(first)).toHaveText("Growing pothos from cuttings");
  await expect(featured.locator("article").first()).toContainText("Growing pothos from cuttings");
  await expect(first.getByText("Cut below a node and root it in water.", { exact: true })).toBeVisible();
  await expect(first.locator("time")).toHaveAttribute("datetime", "2026-03-10");
  await expect(first.locator("time")).toHaveText("10 March 2026");
  await expect(first.getByText("plants", { exact: true })).toBeVisible();
  await expect(first.getByText("propagation", { exact: true })).toBeVisible();
  const cover = first.locator('img[alt="A pothos cutting in a jar"]');
  await expect(cover).toHaveCount(1);
  await expect(cover).toHaveAttribute("src", "/certs/scrum.png");
  expect((await boxOf(cover)).width).toBeGreaterThan(600);

  const all = allPostsRegion(page);
  await expectTitles(all, ["Watering a pothos in winter", "Repotting without stress"]);
  const row1 = all.locator("article").nth(0);
  await expect(row1.locator("time")).toHaveAttribute("datetime", "2026-04-20");
  await expect(row1.locator("time")).toHaveText("20 April 2026");
  await expect(row1.getByText("care", { exact: true })).toBeVisible();
  const thumb = row1.locator('img[alt="Water droplets"]');
  await expect(thumb).toHaveCount(1);
  const thumbBox = await boxOf(thumb);
  expect(Math.round(thumbBox.width)).toBe(96);
  expect(Math.round(thumbBox.height)).toBe(96);
  const row2 = all.locator("article").nth(1);
  await expect(row2.locator("time")).toHaveAttribute("datetime", "2026-02-05");
  await expect(row2.locator("time")).toHaveText("5 February 2026");
  await expect(row2.getByText("plants", { exact: true })).toBeVisible();
  await expect(row2.getByText("soil", { exact: true })).toBeVisible();
  await expect(row2.locator("img")).toHaveCount(0);

  for (const title of ["Growing pothos from cuttings", "Watering a pothos in winter", "Repotting without stress"]) {
    await expect(page.getByRole("heading", { level: 2, name: title, exact: true })).toHaveCount(1);
  }
  await expect(featured.getByText("Watering a pothos in winter")).toHaveCount(0);
  await expect(featured.getByText("Repotting without stress")).toHaveCount(0);
  await expect(all.getByText("Growing pothos from cuttings")).toHaveCount(0);
  await context.close();
});

test("E2E-02: with no marked post there is no Featured section and all posts are rows, newest first", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, [{ ...FX_A, featured: false }, FX_B, FX_C]);
  const { context, page } = await openLaptop(browser, base);
  await expect(page.getByRole("heading", { level: 2, name: "Featured", exact: true })).toHaveCount(0);
  await expect(featuredRegion(page)).toHaveCount(0);
  await expectTitles(allPostsRegion(page), ["Watering a pothos in winter", "Growing pothos from cuttings", "Repotting without stress"]);
  await context.close();
});

test("E2E-03: a different marked post is the featured one and the others are rows", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, [FX_A, { ...FX_B, featured: true }, FX_C]);
  const { context, page } = await openLaptop(browser, base);
  await expectTitles(featuredRegion(page), ["Watering a pothos in winter"]);
  await expectTitles(allPostsRegion(page), ["Growing pothos from cuttings", "Repotting without stress"]);
  await expect(articles(page)).toHaveCount(3);
  for (const title of ["Growing pothos from cuttings", "Watering a pothos in winter", "Repotting without stress"]) {
    await expect(page.getByRole("heading", { level: 2, name: title, exact: true })).toHaveCount(1);
  }
  await context.close();
});

test("E2E-04: with two marked posts the newest, then by title, is featured and the other is a row", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, [P_BRAVO, P_ALPHA, FX_C]);
  const { context, page } = await openLaptop(browser, base);
  await expectTitles(featuredRegion(page), ["Alpha notes"]);
  await expectTitles(allPostsRegion(page), ["Bravo notes", "Repotting without stress"]);
  await expect(articles(page)).toHaveCount(3);
  await context.close();
});

test("E2E-05: with no posts the page says so and shows no Featured section", async ({ browser }) => {
  const base = baseUrlOf();
  await blank(base);
  await waitFor(base, "/blog/", "No posts yet");
  const { context, page } = await openLaptop(browser, base);
  await expect(page.getByText("No posts yet — check back soon!")).toBeVisible();
  await expect(articles(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Featured", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Blog", exact: true })).toBeVisible();
  await expect(page.getByText("Thoughts on software engineering, plants, coffee, and photography.")).toBeVisible();
  await context.close();
});

test("E2E-06: a single featured post shows alone, with no All Posts section and no empty message", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, [FX_A]);
  const { context, page } = await openLaptop(browser, base);
  await expectTitles(featuredRegion(page), ["Growing pothos from cuttings"]);
  await expect(page.getByRole("heading", { level: 2, name: "All Posts", exact: true })).toHaveCount(0);
  await expect(page.getByText("No posts yet")).toHaveCount(0);
  await expect(articles(page)).toHaveCount(1);
  await context.close();
});

for (const width of [360, 430]) {
  test(`E2E-07: long unbroken words wrap inside the cards at ${width} px`, async ({ browser }) => {
    const base = baseUrlOf();
    await seedPosts(base, [P_LONG_F, P_LONG_R]);
    const context = await phone(browser, base, width);
    const page = await context.newPage();
    await page.goto("/blog/");
    await expect(articles(page)).toHaveCount(2);
    const side = await sideways(page);
    expect(side.scrollWidth).toBeLessThanOrEqual(width);
    expect(side.scrollX).toBe(0);
    const strings: Array<[string, number]> = [
      [P_LONG_F.title, 120],
      [P_LONG_F.tags[0], 60],
      [P_LONG_F.excerpt, 150],
      [P_LONG_R.title, 120],
      [P_LONG_R.tags[0], 60],
      [P_LONG_R.excerpt, 150],
    ];
    for (const [text, length] of strings) {
      const el = page.getByText(text, { exact: true });
      await expect(el).toBeVisible();
      const m = await el.evaluate((node) => {
        const r = node.getBoundingClientRect();
        return {
          length: (node.textContent ?? "").length,
          left: r.left,
          right: r.right,
          height: r.height,
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          fontSize: parseFloat(getComputedStyle(node).fontSize),
        };
      });
      expect(m.length).toBe(length);
      expect(m.left).toBeGreaterThanOrEqual(0);
      expect(m.right).toBeLessThanOrEqual(width);
      expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth + 1);
      expect(m.height).toBeGreaterThan(1.5 * m.fontSize);
    }
    await context.close();
  });
}

test("E2E-15: on a phone every post is readable and tappable without hovering", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, FX_LIST);
  const context = await phone(browser, base, 390, 844);
  const page = await context.newPage();
  await page.goto("/blog/");
  for (const post of FX_LIST) {
    const link = page.getByRole("link", { name: `Read "${post.title}"`, exact: true });
    await expect(link).toBeVisible();
    const box = await boxOf(link);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    const excerpt = page.getByText(post.excerpt, { exact: true });
    await expect(excerpt).toBeVisible();
    expect(await excerpt.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  }
  const thumb = await boxOf(page.locator('img[alt="Water droplets"]'));
  expect(Math.abs(thumb.width - 64)).toBeLessThanOrEqual(1);
  expect(Math.abs(thumb.height - 64)).toBeLessThanOrEqual(1);
  const side = await sideways(page);
  expect(side.scrollWidth).toBeLessThanOrEqual(390);
  expect(side.scrollX).toBe(0);
  await page.getByRole("link", { name: 'Read "Watering a pothos in winter"', exact: true }).tap();
  await expect(page).toHaveURL(/\/blog\/watering-a-pothos-in-winter\//);
  await expect(page.getByRole("heading", { level: 1, name: "Watering a pothos in winter", exact: true })).toBeVisible();
  await context.close();
});

test("E2E-16: the featured card's transition runs normally and is removed under reduced motion", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, FX_LIST);
  const durations: Record<string, number> = {};
  for (const mode of ["no-preference", "reduce"] as const) {
    const context = await newContext(browser, base, "light", undefined, { width: 1280, height: 800 }, { reducedMotion: mode });
    const page = await context.newPage();
    await page.goto("/blog/");
    const card = featuredRegion(page).locator("article");
    await expect(card).toHaveCount(1);
    durations[mode] = await card.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration.split(",")[0]));
    await context.close();
  }
  expect(durations["no-preference"]).toBeGreaterThan(0.1);
  expect(durations["reduce"]).toBeLessThanOrEqual(0.001);
});
