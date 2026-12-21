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


function channels(css: string): [number, number, number] {
  const m = css.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (!m) throw new Error("not an rgb colour: " + css);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function luminance(css: string): number {
  const [r, g, b] = channels(css).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function firstFamily(fontFamily: string): string {
  return fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
}

async function colorsOf(locator: Locator): Promise<{ color: string; background: string }> {
  return locator.evaluate((el) => {
    const alphaOf = (css: string): number => {
      const m = css.match(/rgba?\(([^)]*)\)/);
      if (!m) return 0;
      const parts = m[1].split(/[,\s/]+/).filter(Boolean);
      return parts.length > 3 ? Number(parts[3]) : 1;
    };
    let node: Element | null = el;
    let background = "";
    while (node) {
      const value = getComputedStyle(node).backgroundColor;
      if (alphaOf(value) === 1) {
        background = value;
        break;
      }
      node = node.parentElement;
    }
    if (background === "") background = getComputedStyle(document.body).backgroundColor;
    return { color: getComputedStyle(el).color, background };
  });
}

const familyOf = (locator: Locator): Promise<string> =>
  locator.evaluate((el) => getComputedStyle(el).fontFamily).then(firstFamily);

const PANEL = "/bright-warm-greenhouse/";
type Scope = Pick<Page, "getByRole">;
const button = (scope: Scope, name: string): Locator => scope.getByRole("button", { name, exact: true });
const field = (page: Page, name: string): Locator => page.getByRole("textbox", { name, exact: true });
const previewOf = (page: Page): Locator => page.locator('section[aria-label="Post preview"]');
const menu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const bottomBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });

async function openBlog(page: Page): Promise<void> {
  await page.goto(PANEL);
  const heading = page.getByRole("heading", { name: "Blog posts", level: 2, exact: true });
  await expect(async () => {
    if (!(await heading.isVisible())) {
      // The posts item is named "Posts" (cms-panel-shell BR-02b); on a phone only the bottom bar shows it (BR-08a).
      const nav = (await menu(page).isVisible()) ? menu(page) : bottomBar(page);
      await button(nav, "Posts").click({ timeout: 5000 });
    }
    await expect(heading).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
  await expect(button(page, "Add post")).toBeVisible(); // "New post" became "Add post" in the admin panel redesign
}

async function ownerPage(
  browser: Browser,
  baseURL: string,
  options: Parameters<Browser["newContext"]>[0] = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL, ...options });
  await context.addCookies([{ name: SESSION_COOKIE, value: await cookieValue(OWNER()), url: baseURL }]);
  const page = await context.newPage();
  return { context, page };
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
      const isTag = P_LONG_F.tags.includes(text) || P_LONG_R.tags.includes(text);
      const el = (isTag ? articles(page) : page).getByText(text, { exact: true });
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


const plainPost = (slug: string, title: string, excerpt: string, body: string): Post => ({
  slug,
  title,
  excerpt,
  date: "2026-05-01",
  tags: [],
  featured: false,
  coverImage: "",
  coverAlt: "",
  body,
});

for (const width of [360, 390, 430]) {
  test(`E2E-08: a post with very long words does not scroll sideways at ${width} px`, async ({ browser }) => {
    const base = baseUrlOf();
    const longPost: Post = {
      ...plainPost("long-post", rep("W", 120), "Long post excerpt.", rep("Y", 200) + "\n\n"),
      tags: [rep("T", 60)],
    };
    await seedPosts(base, [longPost]);
    await waitFor(base, "/blog/long-post/", longPost.title);
    const context = await phone(browser, base, width);
    const page = await context.newPage();
    await page.goto("/blog/long-post/");
    const side = await sideways(page);
    expect(side.scrollWidth).toBeLessThanOrEqual(width);
    expect(side.scrollX).toBe(0);
    const h1 = page.getByRole("heading", { level: 1, name: longPost.title, exact: true });
    await expect(h1).toBeVisible();
    const hm = await h1.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { right: r.right, height: r.height, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, fontSize: parseFloat(getComputedStyle(el).fontSize) };
    });
    expect(hm.right).toBeLessThanOrEqual(width);
    expect(hm.scrollWidth).toBeLessThanOrEqual(hm.clientWidth + 1);
    expect(hm.height).toBeGreaterThan(1.5 * hm.fontSize);
    const parts: Array<[Locator, number]> = [
      [page.getByText(rep("T", 60), { exact: true }).first(), 60],
      [page.locator(".prose p").first(), 200],
    ];
    for (const [el, length] of parts) {
      await expect(el).toBeVisible();
      const m = await el.evaluate((node) => {
        const r = node.getBoundingClientRect();
        return { length: (node.textContent ?? "").length, left: r.left, right: r.right, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
      });
      expect(m.length).toBe(length);
      expect(m.left).toBeGreaterThanOrEqual(0);
      expect(m.right).toBeLessThanOrEqual(width);
      expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth + 1);
    }
    await context.close();
  });
}

test("E2E-09: a wide code block scrolls inside its own box on a phone", async ({ browser }) => {
  const base = baseUrlOf();
  const post = plainPost("wide-code", "Wide code", "A wide code block.", "Intro line.\n\n```\n" + rep("x", 300) + "\n```\n");
  await seedPosts(base, [post]);
  await waitFor(base, "/blog/wide-code/", post.title);
  const context = await phone(browser, base, 360);
  const page = await context.newPage();
  await page.goto("/blog/wide-code/");
  const pre = page.locator(".prose pre");
  await expect(pre).toHaveCount(1);
  const before = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(before).toBeLessThanOrEqual(360);
  const m = await pre.evaluate((el) => {
    const node = el as HTMLElement;
    const overflowX = getComputedStyle(node).overflowX;
    const wider = node.scrollWidth > node.clientWidth;
    const right = node.getBoundingClientRect().right;
    node.scrollLeft = node.scrollWidth;
    const atEnd = node.scrollLeft + node.clientWidth >= node.scrollWidth - 1;
    return { overflowX, wider, right, atEnd };
  });
  expect(m.overflowX).toBe("auto");
  expect(m.wider).toBe(true);
  expect(m.right).toBeLessThanOrEqual(360);
  expect(m.atEnd).toBe(true);
  const side = await sideways(page);
  expect(side.scrollWidth).toBeLessThanOrEqual(360);
  expect(side.scrollX).toBe(0);
  await context.close();
});

const CELLS_H = ["Column_alpha_01", "Column_beta_002", "Column_gamma_03", "Column_delta_04", "Column_theta_05", "Column_kappa_06"];
const CELLS_V = ["value_alpha_001", "value_beta_0002", "value_gamma_003", "value_delta_004", "value_theta_005", "value_kappa_006"];
const RAW_CELLS = ["Raw_cell_alpha_0001", "Raw_cell_beta_00002", "Raw_cell_gamma_0003", "Raw_cell_delta_0004", "Raw_cell_theta_0005", "Raw_cell_kappa_0006"];
const BODY_TABLE =
  "| " + CELLS_H.join(" | ") + " |\n| " + CELLS_H.map(() => "---").join(" | ") + " |\n| " + CELLS_V.join(" | ") + " |\n\n" +
  "<table><tr>" + RAW_CELLS.map((c) => "<td>" + c + "</td>").join("") + "</tr></table>\n";

test("E2E-10: every table, Markdown or raw, scrolls inside its own box on a phone", async ({ browser }) => {
  const base = baseUrlOf();
  const post = plainPost("wide-table", "Wide table", "A wide table.", BODY_TABLE);
  await seedPosts(base, [post]);
  await waitFor(base, "/blog/wide-table/", post.title);
  const context = await phone(browser, base, 360);
  const page = await context.newPage();
  await page.goto("/blog/wide-table/");
  await expect(page.locator(".prose div.table-scroll")).toHaveCount(2);
  const parentsOk = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".prose table")).every((t) => t.parentElement?.matches("div.table-scroll") === true),
  );
  expect(parentsOk).toBe(true);
  const before = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(before).toBeLessThanOrEqual(360);
  const wrappers = page.locator(".prose div.table-scroll");
  for (let i = 0; i < 2; i += 1) {
    const m = await wrappers.nth(i).evaluate((el) => {
      const node = el as HTMLElement;
      const overflowX = getComputedStyle(node).overflowX;
      const wider = node.scrollWidth > node.clientWidth;
      const right = node.getBoundingClientRect().right;
      node.scrollLeft = node.scrollWidth;
      const cells = node.querySelectorAll("table td");
      const lastRight = cells[cells.length - 1].getBoundingClientRect().right;
      return { overflowX, wider, right, lastRight };
    });
    expect(m.overflowX, "wrapper " + i).toBe("auto");
    expect(m.wider, "wrapper " + i).toBe(true);
    expect(m.right, "wrapper " + i).toBeLessThanOrEqual(360);
    expect(m.lastRight, "wrapper " + i).toBeGreaterThan(0);
    expect(m.lastRight, "wrapper " + i).toBeLessThanOrEqual(360);
  }
  const side = await sideways(page);
  expect(side.scrollWidth).toBeLessThanOrEqual(360);
  expect(side.scrollX).toBe(0);
  await context.close();
});

const BODY_PREVIEW =
  "## Wide\n\n| Column one | Column two | Column three |\n| --- | --- | --- |\n| " +
  rep("a", 40) + " | " + rep("b", 40) + " | " + rep("c", 40) + " |\n\n```\n" + rep("x", 200) + "\n```\n\n" + rep("Q", 200) + "\n";

test("E2E-11: the panel's preview keeps today's look: its own box scrolls, long words do not wrap", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const { context, page } = await ownerPage(browser, base, { viewport: { width: 375, height: 667 } });
  await openBlog(page);
  await button(page, "Add post").click(); // "New post" became "Add post" in the admin panel redesign
  await button(page, "Markdown").click(); // the Body is a visual editor by default (cms-post-visual-editor)
  await field(page, "Body").fill(BODY_PREVIEW);
  await button(page, "Preview").click();
  const preview = previewOf(page);
  const prose = preview.locator("div.prose");
  await expect(prose).toHaveCount(1);
  expect(await prose.evaluate((el) => getComputedStyle(el).overflowWrap)).toBe("normal");
  const wrapper = preview.locator("div.table-scroll");
  await expect(wrapper).toHaveCount(1);
  expect(await wrapper.evaluate((el) => getComputedStyle(el).display)).toBe("contents");
  const table = preview.locator("table");
  const tm = await table.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { border: cs.borderTopWidth, overflow: cs.overflow };
  });
  expect(tm.border).toBe("1px");
  expect(tm.overflow).toBe("hidden");
  const measured = await table.evaluate((tableEl) => {
    let scroller: HTMLElement | null = tableEl.parentElement;
    while (scroller !== null) {
      const o = getComputedStyle(scroller).overflowX;
      if (o === "auto" || o === "scroll") break;
      scroller = scroller.parentElement;
    }
    if (scroller === null) return { found: false as const };
    const isWrapper = scroller.classList.contains("table-scroll");
    const border = getComputedStyle(scroller).borderTopWidth;
    const wider = scroller.scrollWidth > scroller.clientWidth;
    const right = scroller.getBoundingClientRect().right;
    scroller.scrollLeft = scroller.scrollWidth;
    const cells = Array.from(tableEl.querySelectorAll("td"));
    const lastRight = cells[cells.length - 1].getBoundingClientRect().right;
    return { found: true as const, isWrapper, border, wider, right, lastRight };
  });
  expect(measured.found).toBe(true);
  if (!measured.found) throw new Error("no scroller");
  expect(measured.isWrapper).toBe(false);
  expect(measured.border).toBe("1px");
  expect(measured.wider).toBe(true);
  expect(measured.right).toBeLessThanOrEqual(375);
  expect(measured.lastRight).toBeLessThanOrEqual(375);
  const pm = await preview.locator("pre").evaluate((el) => {
    const node = el as HTMLElement;
    const wider = node.scrollWidth > node.clientWidth;
    const overflowX = getComputedStyle(node).overflowX;
    node.scrollLeft = node.scrollWidth;
    return { wider, overflowX, atEnd: node.scrollLeft + node.clientWidth >= node.scrollWidth - 1 };
  });
  expect(pm.wider).toBe(true);
  expect(pm.overflowX).toBe("auto");
  expect(pm.atEnd).toBe(true);
  const q = preview.locator("p").filter({ hasText: rep("Q", 200) });
  const qm = await q.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      overflowWrap: cs.overflowWrap,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      height: el.getBoundingClientRect().height,
      lineHeight: parseFloat(cs.lineHeight),
    };
  });
  expect(qm.overflowWrap).toBe("normal");
  expect(qm.scrollWidth).toBeGreaterThan(qm.clientWidth + 1);
  expect(qm.height).toBeLessThanOrEqual(1.5 * qm.lineHeight);
  const side = await sideways(page);
  expect(side.scrollWidth).toBeLessThanOrEqual(375);
  expect(side.scrollX).toBe(0);

  await button(page, "Back to form").click();
  await field(page, "Body").fill("| a | b |\n| - | - |\n| 1 | 2 |");
  await button(page, "Preview").click();
  const only = previewOf(page).locator("table");
  await expect(only).toHaveCount(1);
  expect(await only.evaluate((el) => getComputedStyle(el).marginTop)).toBe("0px");
  await context.close();
});

test("E2E-12: the panel's preview keeps its own colours and font in light and dark", async ({ browser }) => {
  const base = baseUrlOf();
  const publicPalette = ["rgb(247, 245, 239)", "rgb(31, 42, 34)", "rgb(18, 23, 20)", "rgb(231, 236, 230)", "rgb(255, 253, 248)", "rgb(28, 36, 31)"];
  const expected = {
    light: { main: "rgb(250, 248, 246)", wrapper: "rgb(255, 255, 255)", p: "rgb(74, 74, 74)" },
    dark: { main: "rgb(15, 15, 26)", wrapper: "rgb(26, 26, 46)", p: "rgb(200, 200, 212)" },
  };
  for (const mode of ["light", "dark"] as const) {
    dbReset();
    const { context, page } = await ownerPage(browser, base, { viewport: { width: 1280, height: 800 }, colorScheme: mode });
    await context.addInitScript((value) => {
      try {
        window.localStorage.setItem("theme", value);
      } catch {
        // storage blocked
      }
    }, mode);
    await openBlog(page);
    await expect(page.locator('html[data-theme="' + mode + '"]')).toHaveCount(1);
    await button(page, "Add post").click();
    await button(page, "Markdown").click(); // the Body is a visual editor by default (cms-post-visual-editor)
    await field(page, "Body").fill("A plain paragraph");
    await button(page, "Preview").click();
    const prose = previewOf(page).locator("div.prose");
    await expect(prose).toHaveCount(1);
    const mainBg = await page.locator("main").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const wrapperBg = await prose.locator("xpath=..").evaluate((el) => getComputedStyle(el).backgroundColor);
    const pEl = prose.locator("p").first();
    const pColor = await pEl.evaluate((el) => getComputedStyle(el).color);
    expect(mainBg, mode + " main").toBe(expected[mode].main);
    expect(wrapperBg, mode + " wrapper").toBe(expected[mode].wrapper);
    expect(pColor, mode + " p").toBe(expected[mode].p);
    expect(await familyOf(pEl), mode + " family").toBe("ui-sans-serif");
    for (const value of [mainBg, wrapperBg, pColor]) expect(publicPalette).not.toContain(value);
    await expect(button(page, "Back to form")).toBeVisible();
    await button(page, "Back to form").click();
    await expect(field(page, "Body")).toHaveValue("A plain paragraph");
    await context.close();
  }
});

test("E2E-13: the list and the post page use the serif, sans and mono faces", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, FX_LIST);
  await waitFor(base, "/blog/growing-pothos-from-cuttings/", FX_A.title);
  const context = await newContext(browser, base, "light");
  const page = await context.newPage();
  await page.goto("/blog/");
  const featured = featuredRegion(page).locator("article").first();
  const row = allPostsRegion(page).locator("article").filter({ hasText: FX_B.title }).first();
  expect(await familyOf(page.getByRole("heading", { level: 1, name: "Blog", exact: true }))).toBe("Fraunces");
  expect(await familyOf(titleOf(featured))).toBe("Fraunces");
  expect(await familyOf(titleOf(row))).toBe("Fraunces");
  expect(await familyOf(featured.locator("time"))).toBe("Geist Mono");
  expect(await familyOf(row.locator("time"))).toBe("Geist Mono");
  expect(await familyOf(featured.getByText("plants", { exact: true }))).toBe("Geist Mono");
  expect(await familyOf(row.getByText("care", { exact: true }))).toBe("Geist Mono");
  expect(await familyOf(featured.getByText(/min read/).first())).toBe("Geist Mono");
  expect(await familyOf(featured.getByText(FX_A.excerpt, { exact: true }))).toBe("Geist");
  expect(await familyOf(row.getByText(FX_B.excerpt, { exact: true }))).toBe("Geist");

  await page.goto("/blog/growing-pothos-from-cuttings/");
  expect(await familyOf(page.getByRole("heading", { level: 1 }).first())).toBe("Fraunces");
  expect(await familyOf(page.locator("article header time").first())).toBe("Geist Mono");
  expect(await familyOf(page.locator("article header").getByText("plants", { exact: true }).first())).toBe("Geist Mono");
  expect(await familyOf(page.locator(".prose p").first())).toBe("Geist");
  expect(await familyOf(page.locator(".prose p code", { hasText: "npm run build" }).first())).toBe("Geist Mono");
  expect(await familyOf(page.locator(".prose pre code").first())).toBe("Geist Mono");
  expect(await familyOf(page.locator(".prose .table-scroll th").first())).toBe("Geist");
  expect(await familyOf(page.locator(".prose .table-scroll td").first())).toBe("Geist");
  await context.close();
});

test("E2E-14: text on the list and the post page has contrast of at least 4.5 in light and dark", async ({ browser }) => {
  const base = baseUrlOf();
  await seedPosts(base, FX_LIST);
  await waitFor(base, "/blog/growing-pothos-from-cuttings/", FX_A.title);
  for (const mode of ["light", "dark"] as const) {
    const context = await newContext(browser, base, mode, mode);
    const page = await context.newPage();
    const measured: Array<{ label: string; color: string; background: string; ratio: number }> = [];
    const measure = async (label: string, locator: Locator): Promise<void> => {
      const { color, background } = await colorsOf(locator.first());
      measured.push({ label, color, background, ratio: contrast(color, background) });
    };
    await page.goto("/blog/");
    await expect(page.locator('html[data-theme="' + mode + '"]')).toHaveCount(1);
    const featured = featuredRegion(page).locator("article").first();
    const row = allPostsRegion(page).locator("article").filter({ hasText: FX_B.title }).first();
    await measure("list h1", page.getByRole("heading", { level: 1, name: "Blog", exact: true }));
    await measure("list Featured label", page.getByRole("heading", { level: 2, name: "Featured", exact: true }));
    await measure("list All Posts label", page.getByRole("heading", { level: 2, name: "All Posts", exact: true }));
    await measure("featured title", titleOf(featured));
    await measure("featured excerpt", featured.getByText(FX_A.excerpt, { exact: true }));
    await measure("featured time", featured.locator("time"));
    await measure("featured tag", featured.getByText("plants", { exact: true }));
    await measure("row title", titleOf(row));
    await measure("row excerpt", row.getByText(FX_B.excerpt, { exact: true }));
    await measure("row time", row.locator("time"));
    await measure("row tag", row.getByText("care", { exact: true }));
    await measure("back to portfolio", page.getByRole("link", { name: /Back to portfolio/ }));
    await page.goto("/blog/growing-pothos-from-cuttings/");
    await expect(page.locator('html[data-theme="' + mode + '"]')).toHaveCount(1);
    await measure("post h1", page.getByRole("heading", { level: 1 }));
    await measure("post time", page.locator("article header time"));
    await measure("post tag", page.locator("article header").getByText("plants", { exact: true }));
    await measure("post all posts link", page.getByRole("link", { name: /all posts/i }));
    await measure("post paragraph", page.locator(".prose p"));
    await measure("post link", page.locator(".prose a", { hasText: "docs" }));
    await measure("post inline code", page.locator(".prose p code", { hasText: "npm run build" }));
    await measure("post hljs comment", page.locator(".prose pre .hljs-comment"));
    await measure("post hljs keyword", page.locator(".prose pre .hljs-keyword"));
    await measure("post hljs number", page.locator(".prose pre .hljs-number"));
    await measure("post th", page.locator(".prose .table-scroll th"));
    await measure("post td", page.locator(".prose .table-scroll td"));
    const failures = measured
      .filter((m) => !(m.ratio >= 4.5))
      .map((m) => mode + " " + m.label + ": " + m.color + " on " + m.background + " = " + m.ratio.toFixed(2));
    expect(measured.length, mode + " measurements").toBe(24);
    expect(failures, failures.join("\n")).toEqual([]);
    await context.close();
  }
});

test("E2E-17: the list, converter and styles follow the build rules", async () => {
  const page = readText("src/app/blog/page.tsx");
  const index = readText("src/app/components/blog/BlogIndex.tsx");
  const card = readText("src/app/components/blog/BlogCard.tsx");
  const markdown = readText("src/lib/markdown.ts");
  const css = readText("src/app/globals.css");
  for (const [name, src] of [["BlogIndex.tsx", index], ["BlogCard.tsx", card]] as const) {
    for (const bad of ['"use client"', "framer-motion", "line-clamp", "truncate", "overflow-hidden", "@/lib/server", "@/lib/admin", "@/lib/auth", "dark:"]) {
      expect(src.includes(bad), name + " has " + bad).toBe(false);
    }
    for (const re of [/#[0-9a-fA-F]{3,8}\b/, /\brgba?\(/, /\bhsla?\(/, /from\s+["']@\/lib\/blog["']/]) {
      expect(re.test(src), name + " matches " + re).toBe(false);
    }
  }
  expect(index.includes("featuredPosts")).toBe(false);
  expect(page.includes("featuredPosts")).toBe(false);
  expect(page.includes("export const revalidate = false")).toBe(true);
  for (const bad of ["auth(", "cookies(", "headers("]) expect(page.includes(bad), "page.tsx has " + bad).toBe(false);
  expect(markdown.includes("table-scroll")).toBe(true);
  for (const bad of ["server-only", "node:", "@/lib/blog"]) expect(markdown.includes(bad), "markdown.ts has " + bad).toBe(false);

  expect(css.includes(".prose .table-scroll")).toBe(true);
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = Array.from(stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)).map((m) => ({ selector: m[1].trim(), body: m[2] }));
  const scrollRules = rules.filter((r) => r.selector.includes(".table-scroll"));
  expect(scrollRules.length).toBeGreaterThan(0);
  for (const r of scrollRules) {
    for (const part of r.selector.split(",").map((x) => x.trim())) {
      if (!part.includes(".table-scroll")) continue;
      const ok = part.startsWith("html:has([data-admin-root])") || part.startsWith("html:not(:has([data-admin-root]))");
      expect(ok, "unscoped selector: " + part).toBe(true);
    }
  }
  const blockStart = css.indexOf("Blog — Prose Theming");
  expect(blockStart).toBeGreaterThan(-1);
  const block = css.slice(blockStart).replace(/\/\*[\s\S]*?\*\//g, "");
  const blockRules = Array.from(block.matchAll(/([^{}]+)\{([^{}]*)\}/g)).map((m) => ({ selector: m[1].trim(), body: m[2] }));
  for (const r of blockRules) {
    if (r.selector === ".prose") expect(/overflow-wrap/.test(r.body), ".prose sets overflow-wrap").toBe(false);
  }
  for (const r of rules.filter((x) => x.selector.includes(".prose .table-scroll"))) {
    expect(/#[0-9a-fA-F]{3,8}\b/.test(r.body), r.selector + " hex").toBe(false);
    expect(/rgba?\(/.test(r.body), r.selector + " rgb").toBe(false);
  }
});

test("E2E-18: Reference.md describes the new list and the table box", async () => {
  const OLD_TOKEN = ["accent", "blue"].join("-");
  const reference = readText("Reference.md");
  for (const want of ["one featured card, then rows", "table-scroll", "Fraunces", "--accent-primary", "--accent-secondary-ink"]) {
    expect(reference.includes(want), "Reference.md lacks " + want).toBe(true);
  }
  for (const bad of ["BlogCard[]", "blue→rose", OLD_TOKEN]) {
    expect(reference.includes(bad), "Reference.md still has " + bad).toBe(false);
  }
});
