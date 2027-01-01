import fs from "node:fs";
import path from "node:path";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);

// The tests of this file share one stand-in database file, so every seeding test starts by resetting it.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

const PUBLISH = "/api/admin/publish/";
const PROFILE = "/api/admin/profile/";
const POSTS_API = "/api/admin/blog-posts/";
const PANEL = "/bright-warm-greenhouse/";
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

const F1 = {
  name: "Keith Lim",
  headline: "Software Engineer",
  about: ["First paragraph.", "Second paragraph."],
  photo: "",
  email: "hello@example.com",
  resumeLink: "",
  socialLinks: [{ label: "GitHub", url: "https://github.com/example" }],
};

const F2 = {
  title: "Notes on moving to Vercel",
  excerpt: "What changed and why",
  date: "2026-05-15",
  slug: "moving-to-vercel",
  tags: ["nextjs", "vercel"],
  draft: false,
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: "## Why move\n\nThe site now runs on Vercel. Read the [docs](https://example.com/docs) and run `npm run build` first.\n\n```js\n// the answer\nconst answer = 42;\n```\n",
};

async function saveProfile(base: string): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.put(PROFILE, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify(F1),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
  });
}

async function savePost(base: string): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.post(POSTS_API, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify({ content: F2 }),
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

async function seedProfile(base: string): Promise<void> {
  await blank(base);
  await saveProfile(base);
  await publish(base);
  await waitFor(base, "/", "First paragraph.");
}

async function seedProfileAndPost(base: string): Promise<void> {
  await blank(base);
  await saveProfile(base);
  await savePost(base);
  await publish(base);
  await waitFor(base, "/blog/moving-to-vercel/", "Notes on moving to Vercel");
}

type Scheme = "light" | "dark";

async function newContext(browser: Browser, base: string, scheme: Scheme, saved?: Scheme): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: scheme });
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

const body = (page: Page) => page.locator("body");

// The 29 pairs of E2E-03 and E2E-04: [foreground token, background token].
const PAIRS: Array<[string, string]> = [
  ["--foreground", "--background"],
  ["--foreground", "--surface"],
  ["--foreground", "--background-alt"],
  ["--foreground-soft", "--background"],
  ["--foreground-soft", "--surface"],
  ["--muted", "--background"],
  ["--muted", "--background-alt"],
  ["--muted", "--surface"],
  ["--muted-soft", "--background"],
  ["--muted-soft", "--background-alt"],
  ["--accent-primary", "--background"],
  ["--accent-primary", "--background-alt"],
  ["--accent-primary", "--surface"],
  ["--accent-primary", "--accent-primary-subtle"],
  ["--accent-secondary-ink", "--background"],
  ["--accent-secondary-ink", "--background-alt"],
  ["--accent-secondary-ink", "--surface"],
  ["--accent-secondary-ink", "--accent-secondary-subtle"],
  ["--on-accent-primary", "--accent-primary"],
  ["--foreground", "--accent-primary-subtle"],
  ["--foreground", "--accent-secondary-subtle"],
  ["--foreground", "--wash-blush"],
  ...["--code-keyword", "--code-string", "--code-comment", "--code-number", "--code-title", "--code-attr", "--code-meta"].map(
    (token): [string, string] => [token, "--surface-alt"],
  ),
];

async function checkContrast(browser: Browser, base: string, scheme: Scheme): Promise<void> {
  await blank(base);
  const context = await newContext(browser, base, scheme, scheme);
  const page = await context.newPage();
  try {
    await page.goto("/blog/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    expect(PAIRS.length).toBe(29);
    const failures: string[] = [];
    for (const [fg, bg] of PAIRS) {
      const fgColor = await probe(page, "color", fg);
      const bgColor = await probe(page, "background-color", bg);
      const ratio = contrast(fgColor, bgColor);
      if (!(ratio >= 4.5)) failures.push(fg + " on " + bg + " = " + ratio + " (" + fgColor + " on " + bgColor + ")");
    }
    expect(failures, "pairs below 4.5:1").toEqual([]);
  } finally {
    await context.close();
  }
}

test.afterAll(async () => {
  await blank(baseUrlOf());
});

const PALETTE = {
  light: {
    body: "rgb(247, 245, 239)",
    text: "rgb(31, 42, 34)",
    colors: ["rgb(53, 107, 68)", "rgb(138, 109, 18)", "rgb(244, 220, 212)", "rgb(220, 216, 203)"],
    backgrounds: ["rgb(214, 231, 211)", "rgb(243, 230, 179)"],
    button: "rgb(53, 107, 68)",
  },
  dark: {
    body: "rgb(18, 23, 20)",
    text: "rgb(231, 236, 230)",
    colors: ["rgb(143, 199, 156)", "rgb(227, 201, 107)", "rgb(58, 38, 34)", "rgb(42, 53, 45)"],
    backgrounds: ["rgb(35, 56, 42)", "rgb(58, 51, 32)"],
    button: "rgb(143, 199, 156)",
  },
};

async function checkPalette(browser: Browser, base: string, scheme: Scheme): Promise<void> {
  await seedProfile(base);
  const context = await newContext(browser, base, scheme, scheme);
  const page = await context.newPage();
  const expected = PALETTE[scheme];
  try {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    await expect(body(page)).toHaveCSS("background-color", expected.body);
    await expect(body(page)).toHaveCSS("color", expected.text);
    const colorTokens = ["--accent-primary", "--accent-secondary", "--wash-blush", "--border"];
    for (let i = 0; i < colorTokens.length; i++) {
      expect(await probe(page, "color", colorTokens[i]), colorTokens[i]).toBe(expected.colors[i]);
    }
    const backgroundTokens = ["--accent-primary-subtle", "--accent-secondary-subtle"];
    for (let i = 0; i < backgroundTokens.length; i++) {
      expect(await probe(page, "background-color", backgroundTokens[i]), backgroundTokens[i]).toBe(expected.backgrounds[i]);
    }
    await expect(page.getByRole("link", { name: "View My Work" })).toHaveCSS("background-color", expected.button);
  } finally {
    await context.close();
  }
}

test("E2E-01: the light palette reaches the page, the tokens and the hero button", async ({ baseURL, browser }) => {
  await checkPalette(browser, String(baseURL), "light");
});

test("E2E-02: the dark palette reaches the page, the tokens and the hero button", async ({ baseURL, browser }) => {
  await checkPalette(browser, String(baseURL), "dark");
});

test("E2E-03: every text and background pair has contrast of at least 4.5 in light mode", async ({ baseURL, browser }) => {
  await checkContrast(browser, String(baseURL), "light");
});

test("E2E-04: every text and background pair has contrast of at least 4.5 in dark mode", async ({ baseURL, browser }) => {
  await checkContrast(browser, String(baseURL), "dark");
});

test("E2E-05: headings use Fraunces and body text uses Geist", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedProfile(base);
  const context = await newContext(browser, base, "light");
  const page = await context.newPage();
  try {
    await page.goto("/");
    const family = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).fontFamily)
        .then(firstFamily);
    expect(await family("section#hero h1")).toBe("Fraunces");
    expect(await family("section#about h2")).toBe("Fraunces");
    expect(await family("section#about p")).toBe("Geist");
    expect(await family("body")).toBe("Geist");
  } finally {
    await context.close();
  }
});

test("E2E-06: fonts are served from the site's own origin", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedProfileAndPost(base);
  const context = await newContext(browser, base, "light");
  const page = await context.newPage();
  const urls: string[] = [];
  page.on("request", (req) => urls.push(req.url()));
  try {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const woff2 = urls.filter((u) => new URL(u).pathname.endsWith(".woff2"));
    expect(woff2.length, "woff2 requests on /").toBeGreaterThanOrEqual(2);
    await page.goto("/blog/moving-to-vercel/");
    await page.waitForLoadState("networkidle");
    const origin = new URL(base).origin;
    const foreign = urls.filter((u) => !u.startsWith("data:") && !u.startsWith("blob:") && new URL(u).origin !== origin);
    expect(foreign, "requests to another origin").toEqual([]);
  } finally {
    await context.close();
  }
});

test("E2E-07: a saved theme applies before paint, switches, and survives a reload", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedProfileAndPost(base);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  await context.addInitScript(() => {
    try {
      if (window.sessionStorage.getItem("seeded") === null) {
        window.localStorage.setItem("theme", "dark");
        window.sessionStorage.setItem("seeded", "1");
      }
    } catch {
      // storage blocked
    }
  });
  await context.addInitScript(() => {
    const w = window as unknown as { __themes: Array<string | null> };
    w.__themes = [];
    new MutationObserver(() => {
      w.__themes.push(document.documentElement.getAttribute("data-theme"));
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ["data-theme"] });
  });
  const page = await context.newPage();
  try {
    await page.goto("/blog/");
    await page.waitForLoadState("load");
    const themes = await page.evaluate(() => (window as unknown as { __themes: Array<string | null> }).__themes);
    expect(themes.length).toBeGreaterThan(0);
    for (const entry of themes) expect(entry).toBe("dark");
    await expect(body(page)).toHaveCSS("background-color", "rgb(18, 23, 20)");

    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(body(page)).toHaveCSS("background-color", "rgb(247, 245, 239)");
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem("theme")), { timeout: 5000 }).toBe("light");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem("theme")), { timeout: 5000 }).toBe("light");
  } finally {
    await context.close();
  }
});

test("E2E-08: blocked storage does not crash the page and the theme still switches", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  dbReset();
  await publish(base);
  await waitFor(base, "/blog/", "No posts yet");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "dark" });
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("denied", "SecurityError");
      },
    });
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  try {
    await page.goto("/blog/");
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(body(page)).toHaveCSS("background-color", "rgb(247, 245, 239)");
    await page.reload();
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(errors, "page errors").toEqual([]);
  } finally {
    await context.close();
  }
});

const ADMIN_FAMILY = 'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"';

const ADMIN = {
  light: {
    main: "rgb(250, 248, 246)",
    section: "rgb(255, 255, 255)",
    border: "rgba(0, 0, 0, 0.06)",
    shadow: "rgba(0, 0, 0, 0.06) 0px 4px 16px 0px",
    h1: "rgb(45, 45, 45)",
    alert: "rgb(232, 160, 160)",
    buttonBackground: "rgb(249, 247, 245)",
    buttonColor: "rgb(45, 45, 45)",
    primary: "rgb(126, 184, 218)",
    forbidden: ["rgb(247, 245, 239)", "rgb(31, 42, 34)", "rgb(53, 107, 68)", "rgb(138, 109, 18)"],
  },
  dark: {
    main: "rgb(15, 15, 26)",
    section: "rgb(26, 26, 46)",
    border: "rgba(255, 255, 255, 0.06)",
    shadow: "rgba(0, 0, 0, 0.3) 0px 4px 16px 0px",
    h1: "rgb(228, 228, 236)",
    alert: "rgb(212, 136, 136)",
    buttonBackground: "rgb(31, 31, 53)",
    buttonColor: "rgb(228, 228, 236)",
    primary: "rgb(100, 152, 199)",
    forbidden: ["rgb(18, 23, 20)", "rgb(231, 236, 230)", "rgb(143, 199, 156)", "rgb(227, 201, 107)"],
  },
};

async function checkAdmin(browser: Browser, base: string, scheme: Scheme): Promise<void> {
  const expected = ADMIN[scheme];
  for (const state of ["A", "B"] as const) {
    const context = await newContext(browser, base, scheme, scheme);
    if (state === "B") {
      await context.addCookies([{ name: SESSION_COOKIE, value: await cookieValue(OWNER()), url: base }]);
    }
    const page = await context.newPage();
    const reads: string[] = [];
    const label = scheme + " state " + state;
    try {
      if (state === "A") await page.goto(PANEL + "?error=1");
      else {
        await page.goto(PANEL);
        await expect(page.getByRole("button", { name: "Profile", exact: true })).toBeVisible();
      }
      await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
      const main = page.locator("main");
      const section = page.locator('section[aria-label="Admin"]');
      const h1 = section.locator("h1");
      const css = (locator: ReturnType<Page["locator"]>, property: string) =>
        locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);

      await expect(main, label + " main").toHaveCSS("background-color", expected.main);
      await expect(section, label + " section").toHaveCSS("background-color", expected.section);
      // The signed-out view is still the bordered card; the owner view is the CMS shell
      // (cms-panel-shell, merged from develop), which has no card border or shadow.
      if (state === "A") {
        await expect(section, label + " border").toHaveCSS("border-top-color", expected.border);
        await expect(section, label + " shadow").toHaveCSS("box-shadow", expected.shadow);
      }
      await expect(h1, label + " h1").toHaveCSS("color", expected.h1);
      const family = await css(h1, "font-family");
      expect(family, label + " h1 font-family").toBe(ADMIN_FAMILY);
      reads.push(await css(main, "background-color"), await css(section, "background-color"), await css(h1, "color"));
      if (state === "A") reads.push(await css(section, "border-top-color"), await css(section, "box-shadow"));
      if (state === "A") {
        const alert = page.getByText("Sign-in was not completed.");
        await expect(alert, label + " alert").toHaveCSS("color", expected.alert);
        const button = page.locator("button").first();
        await expect(button, label + " button background").toHaveCSS("background-color", expected.buttonBackground);
        await expect(button, label + " button color").toHaveCSS("color", expected.buttonColor);
        reads.push(await css(alert, "color"), await css(button, "background-color"), await css(button, "color"));
      }
      const primary = await probe(page, "color", "--accent-primary");
      expect(primary, label + " --accent-primary").toBe(expected.primary);
      reads.push(primary);
      for (const value of reads) {
        for (const bad of expected.forbidden) expect(value, label + " read equals a palette value").not.toBe(bad);
      }
    } finally {
      await context.close();
    }
  }
}

test("E2E-09: the admin panel keeps its light look", async ({ baseURL, browser }) => {
  await checkAdmin(browser, String(baseURL), "light");
});

test("E2E-10: the admin panel keeps its dark look", async ({ baseURL, browser }) => {
  await checkAdmin(browser, String(baseURL), "dark");
});

test("E2E-11: the stylesheet holds one skip-link block and one focus-visible block", async () => {
  const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  expect((css.match(/^\.skip-link \{/gm) ?? []).length).toBe(1);
  expect((css.match(/^\*:focus-visible \{/gm) ?? []).length).toBe(1);
});

const PHONE_WIDTHS = [360, 390, 430];
const FRAME_PATHS = ["/", "/blog/", "/blog/moving-to-vercel/"];

async function seedFrame(base: string): Promise<void> {
  await seedProfileAndPost(base);
  await waitFor(base, "/", "First paragraph.");
  await waitFor(base, "/blog/moving-to-vercel/", "Notes on moving to Vercel");
}

async function phoneContext(browser: Browser, base: string, width: number): Promise<BrowserContext> {
  return browser.newContext({ baseURL: base, viewport: { width, height: 800 }, colorScheme: "light" });
}

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: ReturnType<Page["locator"]>, label: string): Promise<Box> {
  await expect(locator, label + " visible").toBeVisible();
  const box = await locator.boundingBox();
  if (!box) throw new Error(label + " has no box");
  return box;
}

test("E2E-12: the brand link, theme switch and menu button are at least 44 by 44 on phones", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedFrame(base);
  let measured = 0;
  for (const width of PHONE_WIDTHS) {
    for (const url of FRAME_PATHS) {
      const context = await phoneContext(browser, base, width);
      const page = await context.newPage();
      try {
        await page.goto(url);
        const controls: Array<[string, ReturnType<Page["locator"]>]> = [
          ["brand link", page.getByRole("link", { name: /^thegoldenpothos — Back to (top|home)$/ })],
          ["theme switch", page.getByRole("button", { name: /^Switch to (dark|light) mode$/ })],
          ["menu button", page.getByRole("button", { name: "Open navigation menu" })],
        ];
        for (const [name, locator] of controls) {
          const label = name + " at " + width + " on " + url;
          const box = await boxOf(locator, label);
          expect(box.width, label + " width").toBeGreaterThanOrEqual(44);
          expect(box.height, label + " height").toBeGreaterThanOrEqual(44);
          measured += 1;
        }
      } finally {
        await context.close();
      }
    }
  }
  expect(measured).toBe(27);
});

test("E2E-13: no page scrolls sideways at 360, 390 and 430", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedFrame(base);
  for (const width of PHONE_WIDTHS) {
    for (const url of FRAME_PATHS) {
      const context = await phoneContext(browser, base, width);
      const page = await context.newPage();
      try {
        await page.goto(url, { waitUntil: "load" });
        const sizes = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
        expect(sizes.innerWidth, "inner width at " + width).toBe(width);
        expect(sizes.scrollWidth, "scroll width at " + width + " on " + url).toBe(width);
      } finally {
        await context.close();
      }
    }
  }
});

test("E2E-14: the phone menu rows are at least 48 tall and choosing one closes the menu", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedProfile(base);
  const context = await phoneContext(browser, base, 360);
  const page = await context.newPage();
  try {
    await page.goto("/");
    const open = page.getByRole("button", { name: "Open navigation menu" });
    await open.click();
    const links = page.locator("#mobile-menu a");
    await expect(links.first()).toBeVisible();
    const count = await links.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      // The layout height, not the on-screen box: the menu slides in, and a box measured mid-slide reads 47.99999.
      const height = await links.nth(i).evaluate((el) => parseFloat(getComputedStyle(el).height));
      expect(height, "menu link " + i + " height").toBeGreaterThanOrEqual(48);
    }
    await page.locator("#mobile-menu").getByRole("link", { name: "Blog" }).click();
    await expect(page).toHaveURL(/\/blog\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Blog");
    await expect(page.locator("#mobile-menu")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open navigation menu" })).toHaveAttribute("aria-expanded", "false");
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("#mobile-menu")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open navigation menu" })).toHaveAttribute("aria-expanded", "false");
  } finally {
    await context.close();
  }
});

test("E2E-15: desktop nav links, footer links and the scroll button are at least 44 by 44", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedProfile(base);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  const page = await context.newPage();
  try {
    await page.goto("/");
    const nav = page.locator('nav[aria-label="Main navigation"] a');
    await expect(nav.first()).toBeVisible();
    const navCount = await nav.count();
    expect(navCount).toBeGreaterThan(0);
    const check = (label: string, box: Box | null) => {
      if (!box) throw new Error(label + " has no box");
      expect(box.width, label + " width").toBeGreaterThanOrEqual(44);
      expect(box.height, label + " height").toBeGreaterThanOrEqual(44);
    };
    for (let i = 0; i < navCount; i += 1) check("nav link " + i, await nav.nth(i).boundingBox());
    await page.evaluate(() => window.scrollTo(0, 600));
    const footerLinks = page.getByRole("contentinfo").getByRole("link");
    await expect(footerLinks).toHaveCount(2);
    for (let i = 0; i < 2; i += 1) {
      await footerLinks.nth(i).scrollIntoViewIfNeeded();
      check("footer link " + i, await footerLinks.nth(i).boundingBox());
    }
    await page.evaluate(() => window.scrollTo(0, 600));
    const top = page.getByRole("button", { name: "Scroll to top" });
    await expect(top).toBeVisible();
    check("scroll to top", await top.boundingBox());
  } finally {
    await context.close();
  }
});

test("E2E-16: with nothing published the phone header has three controls and the menu lists only Blog", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  dbReset();
  await publish(base);
  await waitFor(base, "/blog/", "No posts yet");
  await expect.poll(() => pageText(base, "/"), { timeout: 60000 }).not.toContain("First paragraph.");
  const context = await phoneContext(browser, base, 360);
  const page = await context.newPage();
  try {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "thegoldenpothos — Back to top" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(page.locator("#mobile-menu a").first()).toBeVisible();
    const texts = (await page.locator("#mobile-menu a").allTextContents()).map((t) => t.trim());
    expect(texts).toEqual(["Blog"]);
    await page.goto("/blog/");
    await expect(page.getByText("No posts yet — check back soon!")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-17: a 120-letter name does not make the phone page scroll sideways", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  dbReset();
  await publish(base);
  await withOwner(base, async (request) => {
    const response = await request.put(PROFILE, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify({ ...F1, name: "N".repeat(120) }),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
  });
  await publish(base);
  await waitFor(base, "/", "NNNNNNNNNN");
  const context = await phoneContext(browser, base, 360);
  const page = await context.newPage();
  try {
    await page.goto("/");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const sizes = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    expect(sizes.innerWidth).toBe(360);
    expect(sizes.scrollWidth).toBe(360);
  } finally {
    await context.close();
  }
});

test("E2E-25: the About link turns the accent colour once About is in view", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedProfile(base);
  const expected: Record<Scheme, string> = { light: "rgb(53, 107, 68)", dark: "rgb(143, 199, 156)" };
  for (const scheme of ["light", "dark"] as const) {
    const context = await newContext(browser, base, scheme, scheme);
    const page = await context.newPage();
    try {
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
      // Bring About to the top of the view, as following the "About" link does. Since the
      // hero is content-height (hero-polaroid-and-about), About can already be partly visible
      // at load, and scrollIntoViewIfNeeded would leave it at the bottom, below the spy band.
      await page.locator("section#about").evaluate((el) => el.scrollIntoView({ block: "start" }));
      const link = page.locator('nav[aria-label="Main navigation"]').getByRole("link", { name: "About" });
      await expect(link, scheme + " About link").toHaveCSS("color", expected[scheme], { timeout: 15000 });
    } finally {
      await context.close();
    }
  }
});

// E2E-18 and E2E-19: the landing page's text on its effective background.
async function colorsOf(locator: ReturnType<Page["locator"]>): Promise<{ color: string; background: string }> {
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

async function checkLandingContrast(browser: Browser, base: string, scheme: Scheme): Promise<void> {
  await seedProfile(base);
  const context = await newContext(browser, base, scheme, scheme);
  const page = await context.newPage();
  try {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    const nav = page.locator('nav[aria-label="Main navigation"]');
    const hero = page.locator("section#hero");
    const footer = page.getByRole("contentinfo");
    const elements: Array<[string, ReturnType<Page["locator"]>]> = [
      ["brand link", page.getByRole("link", { name: "thegoldenpothos — Back to top" })],
      ["nav Blog link", nav.getByRole("link", { name: "Blog" })],
      ["nav About link", nav.getByRole("link", { name: "About" })],
      ["View My Work link", page.getByRole("link", { name: "View My Work" })],
      ["hero About Me link", hero.getByRole("link", { name: "About Me" })],
      ["hero headline", hero.locator("p", { hasText: /^Software Engineer$/ })],
      ["hero greeting", hero.locator("p", { hasText: "👋 Hi there, I'm" })],
      ["about first paragraph", page.locator("section#about p").first()],
      ["About Me heading", page.getByRole("heading", { name: "About Me" })],
      ["footer copyright", footer.locator("p", { hasText: /^©/ })],
      ["footer GitHub link", footer.getByRole("link", { name: "GitHub" })],
    ];
    expect(elements.length).toBe(11);
    const failures: string[] = [];
    for (const [label, locator] of elements) {
      const { color, background } = await colorsOf(locator.first());
      const ratio = contrast(color, background);
      if (!(ratio >= 4.5)) failures.push(label + " = " + ratio + " (" + color + " on " + background + ")");
    }
    expect(failures, "elements below 4.5:1").toEqual([]);
  } finally {
    await context.close();
  }
}

test("E2E-18: landing page text has contrast of at least 4.5 in light mode", async ({ baseURL, browser }) => {
  await checkLandingContrast(browser, String(baseURL), "light");
});

test("E2E-19: landing page text has contrast of at least 4.5 in dark mode", async ({ baseURL, browser }) => {
  await checkLandingContrast(browser, String(baseURL), "dark");
});

// E2E-20 and E2E-21: the blog's fonts and contrast.
const POST_TITLE = "Notes on moving to Vercel";
const POST_PATH = "/blog/moving-to-vercel/";

async function seedBlog(base: string): Promise<void> {
  await seedProfileAndPost(base);
  await waitFor(base, "/blog/", POST_TITLE);
}

const familyOf = (locator: ReturnType<Page["locator"]>): Promise<string> =>
  locator.evaluate((el) => getComputedStyle(el).fontFamily).then(firstFamily);

test("E2E-20: blog headings use Fraunces, dates, tags and code use Geist Mono, prose uses Geist", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await seedBlog(base);
  const context = await newContext(browser, base, "light");
  const page = await context.newPage();
  try {
    await page.goto("/blog/");
    const card = page.locator("article").filter({ has: page.getByRole("heading", { level: 2, name: POST_TITLE }) }).first();
    expect(await familyOf(page.getByRole("heading", { level: 1, name: "Blog" }))).toBe("Fraunces");
    expect(await familyOf(card.getByRole("heading", { level: 2, name: POST_TITLE }))).toBe("Fraunces");
    expect(await familyOf(card.locator("time").first())).toBe("Geist Mono");
    expect(await familyOf(card.getByText("nextjs", { exact: true }))).toBe("Geist Mono");

    await page.goto(POST_PATH);
    const article = page.locator("article").first();
    expect(await familyOf(page.getByRole("heading", { level: 1, name: POST_TITLE }))).toBe("Fraunces");
    expect(await familyOf(article.locator("time").first())).toBe("Geist Mono");
    expect(await familyOf(article.locator("header").getByText("nextjs", { exact: true }))).toBe("Geist Mono");
    expect(await familyOf(page.locator(".prose p").first())).toBe("Geist");
    expect(await familyOf(page.locator(".prose p code", { hasText: "npm run build" }).first())).toBe("Geist Mono");
    expect(await familyOf(page.locator(".prose pre code").first())).toBe("Geist Mono");
  } finally {
    await context.close();
  }
});

async function checkBlogContrast(browser: Browser, base: string, scheme: Scheme): Promise<void> {
  await seedBlog(base);
  const context = await newContext(browser, base, scheme, scheme);
  const page = await context.newPage();
  try {
    const failures: string[] = [];
    let count = 0;
    const measure = async (label: string, locator: ReturnType<Page["locator"]>): Promise<void> => {
      const { color, background } = await colorsOf(locator.first());
      const ratio = contrast(color, background);
      count += 1;
      if (!(ratio >= 4.5)) failures.push(label + " = " + ratio + " (" + color + " on " + background + ")");
    };

    await page.goto("/blog/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    const card = page.locator("article").filter({ has: page.getByRole("heading", { level: 2, name: POST_TITLE }) }).first();
    await measure("card h2", card.getByRole("heading", { level: 2, name: POST_TITLE }));
    await measure("card excerpt", card.getByText("What changed and why"));
    await measure("card time", card.locator("time"));
    await measure("card chip nextjs", card.getByText("nextjs", { exact: true }));
    await measure("Back to portfolio link", page.getByRole("link", { name: "Back to portfolio" }));

    await page.goto(POST_PATH);
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    const article = page.locator("article").first();
    await measure("post h1", page.getByRole("heading", { level: 1, name: POST_TITLE }));
    await measure("post time", article.locator("header time"));
    await measure("post chip nextjs", article.locator("header").getByText("nextjs", { exact: true }));
    await measure("All posts link", page.getByRole("link", { name: "All posts", exact: true }));
    await measure("prose p", page.locator(".prose p"));
    await measure("prose docs link", page.locator(".prose").getByRole("link", { name: "docs" }));
    await measure("inline code", page.locator(".prose p code", { hasText: "npm run build" }));
    await measure("hljs-comment", page.locator(".prose pre .hljs-comment"));
    await measure("hljs-keyword", page.locator(".prose pre .hljs-keyword"));
    await measure("hljs-number", page.locator(".prose pre .hljs-number"));

    expect(count).toBe(15);
    expect(failures, "elements below 4.5:1").toEqual([]);
  } finally {
    await context.close();
  }
}

test("E2E-21: blog text has contrast of at least 4.5 in light and dark mode", async ({ baseURL, browser }) => {
  const base = String(baseURL);
  await checkBlogContrast(browser, base, "light");
  await checkBlogContrast(browser, base, "dark");
});

// E2E-22 and E2E-23: file-reading rows (no browser).
const ROOT = process.cwd();

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(rel));
    else out.push(rel);
  }
  return out;
}

function tsxDirectlyIn(dir: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
    .map((entry) => path.join(dir, entry.name));
}

test("E2E-22: no old token name, no gradient-text and no raw colour is left in the feature's files", async () => {
  const OWN_SPEC = path.join("e2e", "golden-pothos-site-frame.spec.ts");
  const oldNames = [...filesUnder("src"), ...filesUnder("e2e")].filter((file) => file !== OWN_SPEC);
  oldNames.push("CLAUDE.md", "Reference.md", path.join(".claude", "repo-profile.md"));
  const OLD = /accent-blue|accent-rose|glow-blue|glow-rose|gradient-text/;
  const oldHits = oldNames.filter((file) => OLD.test(fs.readFileSync(path.join(ROOT, file), "utf8")));
  expect(oldHits, "files that still name an old token or gradient-text").toEqual([]);

  const componentFiles = [
    ...tsxDirectlyIn(path.join("src", "app", "components")),
    ...tsxDirectlyIn(path.join("src", "app", "components", "blog")),
    path.join("src", "app", "not-found.tsx"),
  ];
  expect(componentFiles.length).toBeGreaterThan(0);
  const RAW = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\b(text|bg|border)-(white|black)\b|\bdark:/;
  const rawHits = componentFiles.filter((file) => RAW.test(fs.readFileSync(path.join(ROOT, file), "utf8")));
  expect(rawHits, "component files that hold a raw colour or a dark: variant").toEqual([]);
});

test("E2E-23: the standing docs name the new tokens and fonts", async () => {
  const claude = fs.readFileSync(path.join(ROOT, "CLAUDE.md"), "utf8");
  const reference = fs.readFileSync(path.join(ROOT, "Reference.md"), "utf8");
  expect(claude).toContain("--accent-primary");
  expect(claude).toContain("--accent-secondary");
  expect(reference).toContain("Fraunces");
  expect(reference).toContain("--accent-primary");
  expect(reference).toContain("--accent-secondary-ink");
  expect(claude).not.toContain("--accent-blue");
  expect(reference).not.toContain("--accent-blue");
  expect(reference).not.toContain("blue→rose");
});
