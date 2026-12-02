import fs from "node:fs";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

const PUBLISH = "/api/admin/publish/";
const PROFILE = "/api/admin/profile/";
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

async function withOwner<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
}

type Profile = {
  name: string;
  headline: string;
  about: string[];
  photo: string;
  email: string;
  resumeLink: string;
  socialLinks: Array<{ label: string; url: string }>;
};

const P1: Profile = {
  name: "Keith Lim",
  headline: "Software Engineer",
  about: ["First paragraph.", "Second paragraph."],
  photo: "/profile/placeholder.jpg",
  email: "",
  resumeLink: "/resume.pdf",
  socialLinks: [
    { label: "GitHub", url: "https://github.com/example" },
    { label: "LinkedIn", url: "https://www.linkedin.com/in/example" },
    { label: "Portfolio", url: "https://example.org/me" },
  ],
};
const P2: Profile = { ...P1, photo: "" };
const P3: Profile = { ...P1, photo: "/profile/tall-test.svg" };
const WORDS = Array.from({ length: 200 }, (_, i) => "word" + i).join(" ");
const P4_PARAGRAPHS = [1, 2, 3].map((k) => "Paragraph" + k + " " + WORDS.split(" ").slice(0, 199).join(" "));
const P4: Profile = { ...P1, name: "W".repeat(60), about: P4_PARAGRAPHS };
const P5: Profile = { ...P1, headline: "Photo only headline", about: [] };

const TALL_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="600" viewBox="0 0 300 600"><rect width="300" height="600" fill="#2f7d4f"/><circle cx="150" cy="300" r="100" fill="#f3e6b3"/></svg>';

type Prop = "color" | "background-color";

async function probe(page: Page, property: Prop, token: string): Promise<string> {
  return page.evaluate(
    ([prop, value]) => {
      const div = document.createElement("div");
      div.style.setProperty(prop, value);
      document.body.appendChild(div);
      const computed = getComputedStyle(div).getPropertyValue(prop);
      div.remove();
      return computed;
    },
    [property, "var(" + token + ")"] as const,
  );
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

async function openWith(browser: Browser, base: string, width: number, route = false): Promise<{ context: BrowserContext; page: Page }> {
  const context = await newContext(browser, base, "light", undefined, { width, height: 800 });
  if (route) {
    await context.route("**/profile/tall-test.svg", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: TALL_SVG }));
  }
  const page = await context.newPage();
  await page.goto("/");
  return { context, page };
}

const angleOf = (matrix: string): number => {
  const m = matrix.match(/matrix\(([^)]*)\)/);
  if (!m) return NaN;
  const [a, b] = m[1].split(",").map((v) => Number(v.trim()));
  return (Math.atan2(b, a) * 180) / Math.PI;
};

async function saveProfile(base: string, profile: Profile): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.put(PROFILE, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify(profile),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
  });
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

async function seed(base: string, profile: Profile, marker: string): Promise<void> {
  await blank(base);
  await saveProfile(base, profile);
  await publish(base);
  await waitFor(base, "/", marker);
}

type Scheme = "light" | "dark";

async function newContext(
  browser: Browser,
  base: string,
  scheme: Scheme,
  saved?: Scheme,
  viewport: { width: number; height: number } = { width: 1280, height: 800 },
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: base, viewport, colorScheme: scheme });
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

test.afterAll(() => {
  dbReset();
});

test("E2E-11: a photo with no About text opens no About section, link or button", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P5, "Photo only headline");
  const context = await newContext(browser, base, "light");
  const page = await context.newPage();
  await page.goto("/");
  const hero = page.locator("section#hero");
  await expect(hero.getByRole("heading", { name: "Keith Lim" })).toBeVisible();
  await expect(hero.locator("p").getByText("Photo only headline", { exact: true })).toBeVisible();
  await expect(page.locator("section#about")).toHaveCount(0);
  await expect(page.locator('a[href="#about"]')).toHaveCount(0);
  await expect(page.locator('button[aria-label="Scroll to About section"]')).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Main navigation"]').getByRole("link", { name: "About" })).toHaveCount(0);
  await context.close();
});

const figureOf = (page: Page) => page.locator("section#hero").getByRole("figure");
const photoOf = (page: Page) => page.locator("section#hero").getByRole("img", { name: "Portrait of Keith Lim" });
const h1Of = (page: Page) => page.locator("section#hero").getByRole("heading", { level: 1, name: "Keith Lim", exact: true });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box");
  return box;
}

test("E2E-01: the name block is on the left and the polaroid on the right from 768 px", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  for (const width of [1280, 768]) {
    const { context, page } = await openWith(browser, base, width);
    await expect(figureOf(page)).toHaveCount(1);
    const heading = await boxOf(h1Of(page));
    const figure = await boxOf(figureOf(page));
    expect(heading.x + heading.width, "width " + width).toBeLessThanOrEqual(figure.x);
    expect(heading.x + heading.width / 2).toBeLessThan(width / 2);
    expect(figure.x + figure.width / 2).toBeGreaterThan(width / 2);
    await context.close();
  }
});

test("E2E-02: fonts and the caption holding the name only", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  const { context, page } = await openWith(browser, base, 1280);
  const family = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontFamily).then(firstFamily);
  expect([
    await family("section#hero h1"),
    await family("section#hero figcaption"),
    await family("section#about h2"),
    await family("section#about p"),
  ]).toEqual(["Fraunces", "Fraunces", "Fraunces", "Geist"]);
  await expect(page.locator("section#hero figcaption")).toHaveCount(1);
  expect(await page.locator("section#hero figcaption").textContent()).toBe("Keith Lim");
  await context.close();
});

test("E2E-03: the polaroid is tilted minus 3 degrees with a square photo", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  for (const width of [360, 390, 430, 1280]) {
    const { context, page } = await openWith(browser, base, width);
    const transform = await figureOf(page).evaluate((el) => getComputedStyle(el).transform);
    expect(transform, "width " + width).toMatch(/^matrix\(/);
    const angle = angleOf(transform);
    expect(angle).toBeGreaterThanOrEqual(-3.05);
    expect(angle).toBeLessThanOrEqual(-2.95);
    const img = photoOf(page);
    await expect(img).toBeAttached();
    const size = await img.evaluate((el) => ({ w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }));
    expect(Math.abs(size.w - size.h)).toBeLessThanOrEqual(1);
    expect(size.w).toBeGreaterThanOrEqual(200);
    await context.close();
  }
});

test("E2E-04: on a phone the polaroid sits below the buttons and links inside the screen", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  for (const width of [360, 390, 430, 767]) {
    const { context, page } = await openWith(browser, base, width);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const figure = await boxOf(figureOf(page));
    const h1 = await boxOf(h1Of(page));
    const about = await boxOf(page.locator("section#hero").getByRole("link", { name: "About Me" }));
    const social = await boxOf(page.locator("section#hero a[aria-label]").last());
    expect(figure.x, "width " + width).toBeGreaterThanOrEqual(0);
    expect(figure.x + figure.width).toBeLessThanOrEqual(width);
    expect(figure.y).toBeGreaterThanOrEqual(h1.y + h1.height);
    expect(figure.y).toBeGreaterThanOrEqual(about.y + about.height);
    expect(figure.y).toBeGreaterThanOrEqual(social.y + social.height);
    const sizes = await page.evaluate(() => ({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth }));
    expect(sizes.inner).toBe(width);
    expect(sizes.scroll).toBe(width);
    await context.close();
  }
});

test("E2E-05: no photo means no polaroid and no error", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P2, "First paragraph.");
  const context = await newContext(browser, base, "light", undefined, { width: 360, height: 800 });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  const hero = page.locator("section#hero");
  await expect(hero.getByRole("heading", { level: 1, name: "Keith Lim", exact: true })).toBeVisible();
  await expect(hero.locator("p").getByText("Software Engineer", { exact: true })).toBeVisible();
  for (const selector of ["section#hero figure", "section#hero figcaption", "section#hero img", ".polaroid"]) {
    await expect(page.locator(selector), selector).toHaveCount(0);
  }
  // Next's own route announcer is an always-present, empty role=alert; only an alert with text is an error message.
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toMatch(/could not|error|failed|unable/i);
  expect(errors).toEqual([]);
  await context.close();
});

test("E2E-06: a tall picture is cropped, not stretched", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P3, "First paragraph.");
  for (const width of [360, 1280]) {
    const { context, page } = await openWith(browser, base, width, true);
    const img = photoOf(page);
    await expect(img).toBeAttached();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth), { timeout: 15000 }).toBe(300);
    const info = await img.evaluate((el) => {
      const i = el as HTMLImageElement;
      const cs = getComputedStyle(i);
      return { nw: i.naturalWidth, nh: i.naturalHeight, w: i.offsetWidth, h: i.offsetHeight, fit: cs.objectFit, pos: cs.objectPosition };
    });
    expect(info.nw).toBe(300);
    expect(info.nh).toBe(600);
    expect(Math.abs(info.w - info.h), "width " + width).toBeLessThanOrEqual(1);
    expect(info.w).toBeGreaterThanOrEqual(200);
    expect(info.fit).toBe("cover");
    expect(info.pos).toBe("50% 50%");
    await context.close();
  }
});

async function checkTheme(browser: Browser, scheme: Scheme, paper: string, ink: string, extra: (page: Page) => Promise<void>): Promise<void> {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  const context = await newContext(browser, base, scheme, scheme);
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
  const figure = figureOf(page);
  await expect(figure).toHaveCount(1);
  expect(await figure.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(paper);
  expect(await probe(page, "background-color", "--polaroid-paper")).toBe(paper);
  expect(await probe(page, "color", "--polaroid-ink")).toBe(ink);
  await extra(page);
  const hero = page.locator("section#hero");
  const targets: Array<[string, Locator]> = [
    ["caption", hero.locator("figcaption")],
    ["headline", hero.locator("p", { hasText: /^Software Engineer$/ })],
    ["View My Work", page.getByRole("link", { name: "View My Work" })],
    ["About Me", hero.getByRole("link", { name: "About Me" })],
  ];
  const failures: string[] = [];
  for (const [label, locator] of targets) {
    const { color, background } = await colorsOf(locator);
    const ratio = contrast(color, background);
    if (!(ratio >= 4.5)) failures.push(label + " " + ratio.toFixed(2));
  }
  expect(failures, "contrast below 4.5").toEqual([]);
  await context.close();
}

test("E2E-07: in dark mode the paper is a dimmed warm off-white and text stays readable", async ({ browser }) => {
  await checkTheme(browser, "dark", "rgb(235, 230, 216)", "rgb(31, 42, 34)", async () => {
    expect(luminance("rgb(235, 230, 216)")).toBeLessThan(luminance("rgb(255, 253, 248)"));
    const [r, g, b] = channels("rgb(235, 230, 216)");
    expect(Math.min(r, g, b)).toBeGreaterThanOrEqual(200);
    expect(r - b).toBeGreaterThanOrEqual(10);
  });
});

test("E2E-08: in light mode the paper is a warm off-white and text stays readable", async ({ browser }) => {
  await checkTheme(browser, "light", "rgb(255, 253, 248)", "rgb(31, 42, 34)", async () => {});
});

test("E2E-09: on a phone every hero control is visible and at least 44 by 44", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  const { context, page } = await openWith(browser, base, 360);
  const hero = page.locator("section#hero");
  const headline = hero.locator("p").getByText("Software Engineer", { exact: true });
  await expect(headline).toBeVisible();
  const hb = await boxOf(headline);
  expect(hb.x).toBeGreaterThanOrEqual(0);
  expect(hb.x + hb.width).toBeLessThanOrEqual(360);
  const controls: Array<[string, Locator]> = [
    ...["View My Work", "About Me", "Download resume", "GitHub", "LinkedIn", "Portfolio"].map((n): [string, Locator] => [n, hero.getByRole("link", { name: n })]),
    ["Scroll to About section", hero.getByRole("button", { name: "Scroll to About section" })],
  ];
  const small: string[] = [];
  for (const [label, locator] of controls) {
    await expect(locator, label).toBeVisible();
    const box = await boxOf(locator);
    if (box.width < 44 || box.height < 44) small.push(label + " " + box.width + "x" + box.height);
  }
  expect(small, "controls smaller than 44 by 44").toEqual([]);
  await expect(hero.locator("a[aria-label]")).toHaveCount(4);
  await context.close();
});

test("E2E-10: About Me in the hero scrolls to the About section", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  const { context, page } = await openWith(browser, base, 360);
  await page.locator("section#hero").getByRole("link", { name: "About Me" }).click();
  await expect(page).toHaveURL(/#about$/);
  await expect(page.locator("section#about").getByRole("heading", { name: "About Me" })).toBeInViewport({ timeout: 5000 });
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await context.close();
});

test("E2E-12: the photo appears once, About is text only and only the polaroid is rotated", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  const { context, page } = await openWith(browser, base, 1280);
  await expect(page.locator('img[alt^="Portrait"]')).toHaveCount(1);
  await expect(page.locator('section#hero figure img[alt="Portrait of Keith Lim"]')).toHaveCount(1);
  await expect(page.locator("section#about img")).toHaveCount(0);
  const about = await page.locator("section#about").evaluate((section) => {
    const all = Array.from(section.querySelectorAll("*"));
    return { tags: Array.from(new Set(all.map((e) => e.tagName))).sort(), hidden: all.filter((e) => e.getAttribute("aria-hidden") === "true").length };
  });
  expect(about.tags).toEqual(["DIV", "H2", "P"]);
  expect(about.hidden).toBe(0);
  const rotated = await page.evaluate(() => {
    const out: string[] = [];
    for (const root of ["section#hero", "section#about"]) {
      document.querySelectorAll(root + ", " + root + " *").forEach((el) => {
        const cs = getComputedStyle(el);
        const m = cs.transform.match(/matrix\(([^)]*)\)/);
        const b = m ? Number(m[1].split(",")[1]) : 0;
        if (cs.rotate !== "none" || Math.abs(b) > 0.001) out.push(el.tagName);
      });
    }
    return out;
  });
  expect(rotated).toEqual(["FIGURE"]);
  const texts = await page.locator("section#hero").evaluate((section) => {
    const out: string[] = [];
    const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = (n.textContent ?? "").trim();
      if (t !== "") out.push(t);
    }
    return out.sort();
  });
  expect(texts).toEqual(["About Me", "Keith Lim", "Keith Lim", "Scroll", "Software Engineer", "View My Work", "👋 Hi there, I'm"]);
  await context.close();
});

test("E2E-13: a very long name and very long About text stay inside the screen", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P4, "Paragraph3");
  const { context, page } = await openWith(browser, base, 360);
  await page.locator("section#about").getByRole("heading", { name: "About Me" }).scrollIntoViewIfNeeded();
  const paragraphs = page.locator("section#about p");
  await expect(paragraphs).toHaveCount(3);
  const texts = await paragraphs.allTextContents();
  expect(texts).toEqual(P4_PARAGRAPHS);
  for (const t of texts) expect(t.split(" ")).toHaveLength(200);
  const h1 = page.locator("section#hero h1");
  expect(await h1.textContent()).toBe("W".repeat(60));
  const caption = page.locator("section#hero figcaption");
  for (const locator of [h1, caption]) {
    const box = await boxOf(locator);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
  const checks: Array<[string, Locator]> = [
    ["h1", h1],
    ["headline", page.locator("section#hero p", { hasText: /^Software Engineer$/ })],
    ["figcaption", caption],
    ["about p1", paragraphs.nth(0)],
    ["about p2", paragraphs.nth(1)],
    ["about p3", paragraphs.nth(2)],
  ];
  for (const [label, locator] of checks) {
    const result = await locator.evaluate((el) => {
      const clipped: string[] = [];
      let node: Element | null = el;
      while (node) {
        const cs = getComputedStyle(node);
        if (["hidden", "clip", "auto", "scroll"].includes(cs.overflowY) && node.scrollHeight > node.clientHeight + 1) {
          clipped.push(node.tagName + "#" + node.id);
        }
        if (node.tagName === "SECTION") break;
        node = node.parentElement;
      }
      return { clipped, own: (el as HTMLElement).scrollHeight - (el as HTMLElement).clientHeight };
    });
    expect(result.clipped, label).toEqual([]);
    expect(result.own, label).toBeLessThanOrEqual(1);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const sizes = await page.evaluate(() => ({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth }));
  expect(sizes.inner).toBe(360);
  expect(sizes.scroll).toBe(360);
  await context.close();
});

test("E2E-14: with reduced motion nothing moves but the tilt stays", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "light", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/");
  const h1 = page.locator("section#hero h1");
  await expect.poll(() => h1.evaluate((el) => getComputedStyle(el).opacity), { timeout: 10000 }).toBe("1");
  const transformOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).transform);
  const arrow = page.locator('button[aria-label="Scroll to About section"] > span:last-child');
  expect(await transformOf(h1)).toBe("none");
  expect(await transformOf(page.getByRole("link", { name: "View My Work" }))).toBe("none");
  expect(await transformOf(page.locator('section#hero a[aria-label="GitHub"]'))).toBe("none");
  expect(await transformOf(arrow)).toBe("none");
  const samples: string[] = [];
  await expect
    .poll(
      async () => {
        samples.push(await transformOf(arrow));
        return samples.length >= 5 && samples.every((v) => v === "none");
      },
      { intervals: [250, 250, 250, 250], timeout: 4000 },
    )
    .toBe(true);
  const angle = angleOf(await transformOf(figureOf(page)));
  expect(angle).toBeGreaterThanOrEqual(-3.05);
  expect(angle).toBeLessThanOrEqual(-2.95);
  await context.close();
});

test("E2E-15: hover effects exist only where hover exists", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P1, "First paragraph.");
  const a = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  const b = await browser.newContext({ baseURL: base, viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  const pa = await a.newPage();
  const pb = await b.newPage();
  await pa.goto("/");
  await pb.goto("/");
  expect(await pb.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(false);
  expect(await pa.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(true);
  const values = (page: Page) =>
    page.getByRole("link", { name: "View My Work" }).evaluate((el) => {
      const cs = getComputedStyle(el);
      return { translate: cs.translate, shadow: cs.boxShadow };
    });
  await pa.getByRole("link", { name: "View My Work" }).hover();
  await expect.poll(async () => (await values(pa)).translate, { timeout: 5000 }).not.toBe("none");
  await expect.poll(async () => (await values(pa)).shadow, { timeout: 5000 }).not.toBe("none");
  await pb.getByRole("link", { name: "View My Work" }).hover();
  const samples: Array<{ translate: string; shadow: string }> = [];
  await expect
    .poll(
      async () => {
        samples.push(await values(pb));
        return samples.length >= 5 && samples.every((v) => v.translate === "none" && v.shadow === "none");
      },
      { intervals: [250, 250, 250, 250], timeout: 4000 },
    )
    .toBe(true);
  await a.close();
  await b.close();
});

test("E2E-17: a photo with no About text still shows the polaroid", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P5, "Photo only headline");
  const { context, page } = await openWith(browser, base, 1280);
  await expect(figureOf(page)).toHaveCount(1);
  expect(await page.locator("section#hero figcaption").textContent()).toBe("Keith Lim");
  await expect(page.locator('section#hero img[alt="Portrait of Keith Lim"]')).toHaveCount(1);
  await context.close();
});

test("E2E-16: the detail doc names the polaroid tokens and drops the old hero wording", async () => {
  const reference = fs.readFileSync(`${process.cwd()}/Reference.md`, "utf8");
  expect(reference).toContain("--polaroid-paper");
  expect(reference).toContain("--polaroid-ink");
  expect(reference).toContain("--shadow-polaroid");
  expect(reference).toContain(".polaroid");
  expect(reference).not.toContain("Animated background orbs");
  expect(reference).not.toContain("decorative rings");
});
