import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
}

function dbBreak(): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), unreachable: true }));
}

function dbFix(): void {
  const { unreachable: _unreachable, ...rest } = readDbFile();
  void _unreachable;
  fs.writeFileSync(DB_FILE, JSON.stringify(rest));
}

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "someone.else@example.com", name: "Someone Else", emailVerified: true });

async function cookieOf(claims: Claims): Promise<string> {
  const value = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + value;
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function withRequest<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
}

async function ownerSend(base: string, method: "post" | "delete", url: string, body?: unknown): Promise<{ id?: string; status: number; json: unknown }> {
  return withRequest(base, async (request) => {
    const headers: Record<string, string> = { cookie: await cookieOf(OWNER()) };
    const options: { headers: Record<string, string>; maxRedirects: number; data?: string } = { headers, maxRedirects: 0 };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      options.data = JSON.stringify(body);
    }
    const response = await request[method](url, options);
    const json = (await response.json().catch(() => ({}))) as { id?: string };
    return { id: json.id, status: response.status(), json };
  });
}

async function add(base: string, url: string, body: unknown): Promise<string> {
  const result = await ownerSend(base, "post", url, body);
  expect(result.status).toBe(200);
  return result.id ?? "";
}

const post = (n: number, draft: boolean) => ({
  title: "Post " + n,
  excerpt: "Excerpt",
  date: "2026-01-0" + n,
  slug: "post-" + n,
  tags: draft ? ([] as string[]) : ["notes"],
  draft,
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: "Body",
});

// F-COUNTS: 3 experience, 2 projects, 0 certifications, 4 tech stack categories, 5 posts (2 drafts).
async function seedCounts(base: string): Promise<void> {
  for (const [i, title] of ["Role A", "Role B", "Role C"].entries()) {
    await add(base, "/api/admin/experience/", {
      position: i,
      content: { year: "2020", title, company: "Acme", duration: "1 year", description: "Did the work", details: [] },
    });
  }
  for (const [i, title] of ["Project A", "Project B"].entries()) {
    await add(base, "/api/admin/projects/", {
      position: i,
      content: { title, shortDesc: "", description: [], tech: [], github: "", demo: "" },
    });
  }
  for (const [i, category] of ["Languages", "Frameworks", "Tools", "Cloud"].entries()) {
    await add(base, "/api/admin/tech-stack/", {
      position: i,
      content: { category, tools: [{ name: "Item", icon: "/icons/item.svg" }] },
    });
  }
  for (let n = 1; n <= 5; n += 1) {
    await add(base, "/api/admin/blog-posts/", { content: post(n, n >= 4) });
  }
}

async function openAs(browser: Browser, base: string, claims: Claims | null, width = 1280, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  if (claims) {
    const [name, ...rest] = (await cookieOf(claims)).split("=");
    await context.addCookies([{ name, value: rest.join("="), url: base }]);
  }
  const page = await context.newPage();
  await page.goto(PANEL);
  return { context, page };
}

const menuOf = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const rowTexts = (menu: Locator): Promise<string[]> => menu.getByRole("listitem").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
const seededRows = ["Overview", "Profile", "Experience3", "Projects2", "Certifications0", "Tech stack4", "Posts5", "Images0", "Knowledge base", "Tasks", "Subscriptions"];
const sectionOf = (page: Page, label: string): Locator => page.locator(`section[aria-label="${label}"]`);
const overviewHeading = (page: Page): Locator => page.getByRole("heading", { level: 2, name: "Overview", exact: true });

async function ownerPanel(browser: Browser, seed = true): Promise<{ context: BrowserContext; page: Page; menu: Locator }> {
  const base = baseUrlOf();
  if (seed) await seedCounts(base);
  const { context, page } = await openAs(browser, base, OWNER());
  const menu = menuOf(page);
  await expect(overviewHeading(page)).toBeVisible();
  return { context, page, menu };
}

test.beforeEach(() => {
  dbReset();
});

test("E2E-01: the owner sees the Overview and a menu with counts", async ({ browser }) => {
  const { context, page, menu } = await ownerPanel(browser);
  await expect(overviewHeading(page)).toBeVisible();
  await expect(page.locator('section[aria-label$=" editor"]')).toHaveCount(0);
  await expect(page.locator('section[aria-label="Image library"]')).toHaveCount(0);
  await expect(menu.getByRole("listitem")).toHaveCount(11);
  await expect.poll(() => rowTexts(menu)).toEqual(seededRows);
  await expect(menu.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-02: choosing a section moves the marker and leaves the menu still", async ({ browser }) => {
  const { context, page, menu } = await ownerPanel(browser);
  await expect.poll(() => rowTexts(menu)).toEqual(seededRows);
  const buttons = menu.getByRole("button");
  await expect(buttons).toHaveCount(11);
  const before = await Promise.all((await buttons.all()).map((b) => b.boundingBox()));
  await menu.getByRole("button", { name: "Experience", exact: true }).click();
  await expect(sectionOf(page, "Experience editor")).toBeVisible();
  await expect(overviewHeading(page)).toBeHidden();
  const labels = ["Overview", "Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images"];
  for (const label of labels) {
    const button = menu.getByRole("button", { name: label, exact: true });
    if (label === "Experience") await expect(button).toHaveAttribute("aria-current", "page");
    else await expect(button).not.toHaveAttribute("aria-current", /.*/);
  }
  const after = await Promise.all((await buttons.all()).map((b) => b.boundingBox()));
  expect(after.length).toBe(11);
  for (let i = 0; i < 11; i += 1) {
    const a = after[i];
    const b = before[i];
    expect(a && b).toBeTruthy();
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs((a?.[key] ?? 0) - (b?.[key] ?? 1000))).toBeLessThanOrEqual(0.5);
    }
  }
  await expect.poll(() => rowTexts(menu)).toEqual(seededRows);
  await context.close();
});

test("E2E-03: the menu item for posts is Posts and opens the Blog posts screen", async ({ browser }) => {
  const { context, page, menu } = await ownerPanel(browser);
  await menu.getByRole("button", { name: "Posts", exact: true }).click();
  const screen = sectionOf(page, "Blog posts editor");
  await expect(screen).toBeVisible();
  await expect(screen.getByRole("heading", { level: 2, name: "Blog posts", exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "Blog posts list" }).locator("tbody > tr")).toHaveCount(5);
  await expect(menu.getByRole("button", { name: "Blog posts", exact: true })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: "Posts", exact: true })).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-04: choosing the current section again keeps it open", async ({ browser }) => {
  const { context, page, menu } = await ownerPanel(browser);
  const button = menu.getByRole("button", { name: "Experience", exact: true });
  await button.click();
  await button.click();
  await expect(sectionOf(page, "Experience editor")).toHaveCount(1);
  await expect(sectionOf(page, "Experience editor")).toBeVisible();
  await expect(button).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-05: the Overview lists seven cards with counts and opens a section", async ({ browser }) => {
  const { context, page, menu } = await ownerPanel(browser);
  const list = page.getByRole("list", { name: "Section overview" });
  await expect(list.getByRole("listitem")).toHaveCount(10);
  await expect(list.getByRole("heading", { level: 3 })).toHaveText(["Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images", "Knowledge base", "Tasks", "Subscriptions"]);
  const card = (name: string): Locator => list.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
  const entries: Record<string, string> = { Experience: "Entries: 3", Projects: "Entries: 2", Certifications: "Entries: 0", "Tech stack": "Entries: 4", Posts: "Entries: 5" };
  for (const [name, text] of Object.entries(entries)) await expect(card(name)).toContainText(text);
  await expect(card("Profile")).not.toContainText("Entries");
  await expect(card("Images")).not.toContainText("Entries");
  await expect(page.getByText("Welcome back. Pick a section to edit your site.")).toBeVisible();
  await page.getByRole("button", { name: "Open Certifications", exact: true }).click();
  await expect(sectionOf(page, "Certifications editor")).toBeVisible();
  await expect(menu.getByRole("button", { name: "Certifications", exact: true })).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-06: a reload returns to the Overview", async ({ browser }) => {
  const { context, page, menu } = await ownerPanel(browser);
  await menu.getByRole("button", { name: "Posts", exact: true }).click();
  await expect(sectionOf(page, "Blog posts editor")).toBeVisible();
  await page.reload();
  await expect(overviewHeading(page)).toBeVisible();
  await expect(sectionOf(page, "Blog posts editor")).toHaveCount(0);
  await expect(menuOf(page).getByRole("button", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-07: counts are read again on every section change", async ({ browser }) => {
  const base = baseUrlOf();
  const { context, page, menu } = await ownerPanel(browser);
  const row = (label: string): Locator => menu.getByRole("listitem").filter({ has: page.getByRole("button", { name: label, exact: true }) });
  const card = (name: string): Locator =>
    page.getByRole("list", { name: "Section overview" }).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
  await menu.getByRole("button", { name: "Projects", exact: true }).click();
  const id = await add(base, "/api/admin/projects/", {
    position: 3,
    content: { title: "Project C", shortDesc: "", description: [], tech: [], github: "", demo: "" },
  });
  await menu.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(row("Projects")).toHaveText("Projects3");
  await expect(card("Projects")).toContainText("Entries: 3");
  const removed = await ownerSend(base, "delete", "/api/admin/projects/?id=" + id);
  expect(removed.status).toBe(200);
  await menu.getByRole("button", { name: "Experience", exact: true }).click();
  await menu.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(row("Projects")).toHaveText("Projects2");
  await expect(card("Projects")).toContainText("Entries: 2");
  await context.close();
});

async function nonOwnerCheck(browser: Browser, claims: Claims | null, ready: (page: Page) => Promise<void>, absent: string[]): Promise<void> {
  const base = baseUrlOf();
  for (const width of [1280, 375]) {
    const urls: string[] = [];
    const context = await browser.newContext({ baseURL: base, viewport: { width, height: width === 1280 ? 800 : 800 } });
    if (claims) {
      const [name, ...rest] = (await cookieOf(claims)).split("=");
      await context.addCookies([{ name, value: rest.join("="), url: base }]);
    }
    const page = await context.newPage();
    page.on("request", (r) => urls.push(r.url()));
    await page.goto(PANEL);
    await ready(page);
    await expect(page.getByRole("navigation", { name: "Admin sections" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Main sections" })).toHaveCount(0);
    await expect(overviewHeading(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Overview" })).toHaveCount(0);
    const body = await page.locator("body").innerText();
    for (const word of absent) expect(body).not.toContain(word);
    expect(urls.filter((u) => u.includes("/api/admin/"))).toEqual([]);
    await context.close();
  }
}

test("E2E-08: a signed-out visitor sees no menu, no counts and no entries", async ({ browser }) => {
  await nonOwnerCheck(browser, null, (page) => expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible(), ["Overview", "Experience", "Projects", "Posts", "Images"]);
});

test("E2E-09: a signed-in account that is not allowed sees no menu, no counts and no entries", async ({ browser }) => {
  await nonOwnerCheck(
    browser,
    OTHER(),
    async (page) => {
      await expect(page.getByText("This account is not allowed to use the admin panel.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    },
    ["Experience", "Projects", "Posts", "Images"],
  );
});

test("E2E-10: unreadable counts show an en dash and an alert, then recover", async ({ browser }) => {
  const base = baseUrlOf();
  await seedCounts(base);
  dbBreak();
  const { context, page } = await openAs(browser, base, OWNER());
  const menu = menuOf(page);
  const alert = page.getByRole("alert").filter({ hasText: "The counts could not be loaded." });
  await expect(alert).toBeVisible();
  await expect(menu.getByRole("listitem")).toHaveCount(11);
  await expect.poll(async () => (await rowTexts(menu)).slice(2, 7)).toEqual(["Experience–", "Projects–", "Certifications–", "Tech stack–", "Posts–"]);
  expect((await rowTexts(menu)).some((t) => /\d/.test(t))).toBe(false);
  const cards = page.getByRole("list", { name: "Section overview" }).getByRole("listitem");
  const cardTexts = await cards.evaluateAll((els) => els.map((e) => e.textContent ?? ""));
  expect(cardTexts.filter((t) => t.includes("Entries: –")).length).toBe(5);
  expect(cardTexts.some((t) => t.includes("Entries: 0"))).toBe(false);
  dbFix();
  await menu.getByRole("button", { name: "Projects", exact: true }).click();
  await menu.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(alert).toHaveCount(0);
  await expect.poll(async () => (await rowTexts(menu)).slice(2, 7)).toEqual(["Experience3", "Projects2", "Certifications0", "Tech stack4", "Posts5"]);
  await context.close();
});

test("E2E-11: one unreadable list shows a dash for that list only", async ({ browser }) => {
  const base = baseUrlOf();
  await seedCounts(base);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.route("**/api/admin/projects/", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else {
      await route.continue();
    }
  });
  await page.goto(PANEL);
  await expect(page.getByRole("alert").filter({ hasText: "The counts could not be loaded." })).toBeVisible();
  await expect.poll(async () => (await rowTexts(menuOf(page))).slice(2, 7)).toEqual(["Experience3", "Projects–", "Certifications0", "Tech stack4", "Posts5"]);
  await context.close();
});

test("E2E-12: Publish and Sign out stay in place on every screen", async ({ browser }) => {
  const { context, page, menu } = await ownerPanel(browser);
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  await expect(publish).toBeVisible();
  const tops: number[] = [];
  const top = async (): Promise<number> => (await publish.boundingBox())?.y ?? 9999;
  tops.push(await top());
  await menu.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(sectionOf(page, "Profile editor")).toBeVisible();
  tops.push(await top());
  await menu.getByRole("button", { name: "Images", exact: true }).click();
  await expect(sectionOf(page, "Image library")).toBeVisible();
  tops.push(await top());
  for (const t of tops) {
    expect(t).toBeLessThan(80);
    expect(Math.abs(t - tops[0])).toBeLessThanOrEqual(1);
  }
  const signOut = page.getByRole("button", { name: "Sign out", exact: true });
  await expect(signOut).toBeVisible();
  expect((await signOut.boundingBox())?.x ?? 9999).toBeLessThan(300);
  await publish.click();
  await expect(page.getByText("Published. Visitors will see the changes within a minute.")).toBeVisible();
  await signOut.click();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  await context.close();
});

test("E2E-13: the menu works from the keyboard", async ({ browser }) => {
  const { context, page, menu } = await ownerPanel(browser);
  await menu.getByRole("button", { name: "Profile", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(sectionOf(page, "Profile editor")).toBeVisible();
  await expect(menu.getByRole("button", { name: "Profile", exact: true })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Tab");
  await expect(menu.getByRole("button", { name: "Experience", exact: true })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(sectionOf(page, "Experience editor")).toBeVisible();
  await context.close();
});

test("E2E-14: the public pages carry nothing of the panel", async ({ browser }) => {
  const base = baseUrlOf();
  const slug = "shell-post";
  await add(base, "/api/admin/blog-posts/", {
    content: { ...post(1, false), slug, title: "Shell Post", date: "2026-01-15" },
  });
  const published = await ownerSend(base, "post", "/api/admin/publish/");
  expect(published.status).toBe(200);
  expect((published.json as { published?: boolean }).published).toBe(true);

  const forbidden = ["Admin sections", "Sign in with Google", "The counts could not be loaded.", "cmsPanelShell"];
  const collect = async (request: APIRequestContext, pagePath: string, headers: Record<string, string>) => {
    const response = await request.get(pagePath, { headers, maxRedirects: 0 });
    const html = await response.text();
    const urls = new Set<string>();
    for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) urls.add(m[1]);
    for (const m of html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)) urls.add(m[1]);
    for (const m of html.matchAll(/<link[^>]*href="([^"]+)"[^>]*rel="stylesheet"/g)) urls.add(m[1]);
    const scripts: string[] = [];
    const styles: string[] = [];
    for (const u of urls) {
      const url = new URL(u, base);
      if (url.origin !== new URL(base).origin) continue;
      const asset = await request.get(url.pathname + url.search, { headers });
      const text = await asset.text();
      if (/\.css(\?|$)/.test(url.pathname)) styles.push(text);
      else scripts.push(text);
    }
    return { response, html, scripts, styles };
  };

  await withRequest(base, async (request) => {
    const fresh = { "cache-control": "no-cache" };
    const bodyOf = async (p: string): Promise<string> => (await request.get(p, { headers: fresh })).text();
    await expect.poll(async () => (await bodyOf("/blog/")).includes("Shell Post"), { timeout: 60000 }).toBe(true);
    await expect.poll(async () => (await bodyOf("/blog/shell-post/")).includes("Shell Post"), { timeout: 60000 }).toBe(true);
    await expect.poll(async () => (await bodyOf("/rss.xml")).includes("<title><![CDATA[Shell Post]]></title>"), { timeout: 60000 }).toBe(true);
    await expect.poll(async () => (await bodyOf("/sitemap.xml")).includes("/blog/shell-post/"), { timeout: 60000 }).toBe(true);

    const texts: string[] = [];
    for (const p of ["/", "/blog/", "/blog/shell-post/"]) {
      const got = await collect(request, p, fresh);
      expect(got.response.status()).toBe(200);
      expect(got.response.headers()["content-type"] ?? "").toContain("text/html");
      texts.push(got.html, ...got.scripts, ...got.styles);
      if (p !== "/") expect(got.html).toContain("Shell Post");
    }
    const rss = await request.get("/rss.xml", { headers: fresh });
    expect(rss.headers()["content-type"] ?? "").toContain("xml");
    const rssText = await rss.text();
    expect(rssText).toContain("<title><![CDATA[Shell Post]]></title>");
    const sitemap = await (await request.get("/sitemap.xml", { headers: fresh })).text();
    expect(sitemap).toContain("/blog/shell-post/");
    texts.push(rssText, sitemap);
    for (const text of texts) for (const word of forbidden) expect(text).not.toContain(word);
  });

  await withRequest(base, async (request) => {
    const got = await collect(request, PANEL, { cookie: await cookieOf(OWNER()) });
    expect(got.scripts.some((s) => s.includes("The counts could not be loaded."))).toBe(true);
    expect(got.styles.some((s) => s.includes("cmsPanelShell"))).toBe(true);
  });
  void browser;
});

// Contrast and border measurements run in the page.
type Measure = { ratio: number };
async function contrastOf(locator: Locator): Promise<number> {
  const result = await locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): [number, number, number, number] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [number, number, number, number];
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg: [number, number, number, number] = [255, 255, 255, 1];
    for (const node of chain.reverse()) bg = over(rgba(getComputedStyle(node).backgroundColor), bg);
    const fg = over(rgba(getComputedStyle(el).color), bg);
    const lum = (c: number[]): number => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
  return result;
}

async function borders(locator: Locator): Promise<Record<"top" | "right" | "bottom" | "left", boolean>> {
  return locator.first().evaluate((el) => {
    const s = getComputedStyle(el);
    const side = (n: "Top" | "Right" | "Bottom" | "Left"): boolean =>
      parseFloat(s.getPropertyValue(`border-${n.toLowerCase()}-width`)) >= 1 && s.getPropertyValue(`border-${n.toLowerCase()}-color`).replace(/\s/g, "") !== "rgba(0,0,0,0)";
    return { top: side("Top"), right: side("Right"), bottom: side("Bottom"), left: side("Left") };
  });
}

test("E2E-15: the shell is readable in both themes and the toggle switches them", async ({ browser }) => {
  const base = baseUrlOf();
  await seedCounts(base);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("theme");
    } catch {
      /* none */
    }
  });
  await page.goto(PANEL);
  const menu = menuOf(page);
  await expect(overviewHeading(page)).toBeVisible();
  await expect.poll(() => rowTexts(menu)).toEqual(seededRows);

  const html = page.locator("html");
  const toDark = page.getByRole("button", { name: "Switch to dark mode", exact: true });
  const toLight = page.getByRole("button", { name: "Switch to light mode", exact: true });
  const labels = ["Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images"];
  const h2s: string[] = [];

  const measure = async (theme: string): Promise<void> => {
    await menu.getByRole("button", { name: "Overview", exact: true }).click();
    await expect(overviewHeading(page)).toBeVisible();
    const card = page.getByRole("list", { name: "Section overview" }).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: "Projects", exact: true }) });
    const targets: Record<string, Locator> = {
      "h2 Overview": overviewHeading(page),
      "h3 Projects": card.getByRole("heading", { level: 3, name: "Projects", exact: true }),
      "Projects button": menu.getByRole("button", { name: "Projects", exact: true }),
      "Projects count": menu.locator("#count-projects"),
      "current Overview": menu.getByRole("button", { name: "Overview", exact: true }),
      "h1 Admin": page.getByRole("heading", { level: 1, name: "Admin", exact: true }),
      Publish: page.getByRole("button", { name: "Publish", exact: true }),
    };
    for (const [what, locator] of Object.entries(targets)) {
      expect(await contrastOf(locator), `${theme}: ${what}`).toBeGreaterThanOrEqual(4.5);
    }
    if (theme === "light") {
      const aside = page.locator("aside").filter({ has: menu });
      expect((await borders(aside)).right).toBe(true);
      expect((await borders(page.locator("header").filter({ has: page.getByRole("heading", { level: 1, name: "Admin" }) }))).bottom).toBe(true);
      expect(await borders(page.getByRole("list", { name: "Section overview" }).getByRole("listitem").first())).toEqual({ top: true, right: true, bottom: true, left: true });
    }
    for (const label of labels) {
      await menu.getByRole("button", { name: label, exact: true }).click();
      const h2 = page.getByRole("main").getByRole("heading", { level: 2 }).first();
      await expect(h2).toBeVisible();
      if (theme === "light") h2s.push((await h2.textContent())?.trim() ?? "");
      expect(await contrastOf(h2), `${theme}: h2 of ${label}`).toBeGreaterThanOrEqual(4.5);
    }
  };

  await toDark.click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(toLight).toBeVisible();
  await measure("dark");
  await toLight.click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(toDark).toBeVisible();
  await measure("light");
  expect(h2s).toEqual(["Profile", "Experience", "Projects", "Certifications", "Tech stack", "Blog posts", "Images"]);
  await context.close();
});

test("E2E-24: the shell files are token-only, server-free and the public site does not import them", async () => {
  const root = process.cwd();
  const files = [
    "src/app/components/admin/AdminPanel.tsx",
    "src/app/components/admin/PanelNav.tsx",
    "src/app/components/admin/Overview.tsx",
    "src/app/components/admin/panel.module.css",
    "src/lib/admin/counts.ts",
    "src/lib/admin/sections.ts",
  ];
  const old = "fire" + "base";
  const words = ["lib/server", "lib/auth", "next-auth", "postgres", "server-only", old];
  const texts: Record<string, string> = {};
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    texts[file] = text;
    expect(text, file + " has a hex colour").not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text, file + " has a function colour").not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch)\(/);
    expect(text, file + " has dark:").not.toContain("dark:");
    for (const word of words) expect(text.toLowerCase(), file + " names " + word).not.toContain(word);
  }
  for (const editor of ["ProfileEditor", "ImageLibrary", "ExperienceEditor", "ProjectsEditor", "CertificationsEditor", "TechStackEditor", "BlogPostsEditor"]) {
    expect(texts["src/app/components/admin/AdminPanel.tsx"]).toContain(editor);
  }
  const grep = spawnSync(
    "git",
    ["grep", "-n", "-E", "PanelNav|Overview|panel\\.module|admin/counts|admin/sections", "--", "src", ":!src/app/components/admin", ":!src/app/api", ":!src/app/bright-warm-greenhouse", ":!src/lib/admin"],
    { cwd: root, encoding: "utf8" },
  );
  expect(grep.stdout).toBe("");
  expect(grep.status).toBe(1);
});

// Phase C: the shell on a phone (375 px).
const barOf = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const phoneMenuButton = (page: Page): Locator => barOf(page).getByRole("button", { name: "Menu", exact: true });

async function phonePanel(browser: Browser, seed = true): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  if (seed) await seedCounts(base);
  const { context, page } = await openAs(browser, base, OWNER(), 375, 800);
  await expect(overviewHeading(page)).toBeVisible();
  return { context, page };
}

const phoneLabels = ["Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images"];

test("E2E-16: at 375 px the bottom bar replaces the side menu", async ({ browser }) => {
  const { context, page } = await phonePanel(browser);
  const bar = barOf(page);
  await expect(bar).toBeVisible();
  const buttons = bar.getByRole("button");
  await expect(buttons).toHaveCount(5);
  await expect.poll(() => buttons.evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()))).toEqual(["Overview", "Profile", "Posts", "Images", "Menu"]);
  const box = await bar.boundingBox();
  expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) - 800)).toBeLessThanOrEqual(1);
  await expect(menuOf(page).filter({ visible: true })).toHaveCount(0);
  await expect(overviewHeading(page)).toBeVisible();
  await expect(bar.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-17: the Menu sheet lists every section and closes on a choice", async ({ browser }) => {
  const { context, page } = await phonePanel(browser);
  const menuButton = phoneMenuButton(page);
  const sheet = sheetOf(page);
  await menuButton.click();
  await expect(sheet).toBeVisible();
  const list = sheet.getByRole("navigation", { name: "Admin sections" });
  await expect(list.getByRole("listitem")).toHaveCount(11);
  await expect.poll(() => rowTexts(list)).toEqual(seededRows);
  await expect(sheet.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  await list.getByRole("button", { name: "Tech stack", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(sectionOf(page, "Tech stack editor")).toBeVisible();
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await menuButton.click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Overview", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(overviewHeading(page)).toBeVisible();
  await context.close();
});

test("E2E-18: the bar buttons open their sections and carry the marker", async ({ browser }) => {
  const { context, page } = await phonePanel(browser);
  const bar = barOf(page);
  const names = ["Overview", "Profile", "Posts", "Images"];
  const steps: Array<[string, () => Locator]> = [
    ["Posts", () => sectionOf(page, "Blog posts editor")],
    ["Images", () => sectionOf(page, "Image library")],
    ["Profile", () => sectionOf(page, "Profile editor")],
    ["Overview", () => overviewHeading(page)],
  ];
  for (const [name, target] of steps) {
    await bar.getByRole("button", { name, exact: true }).click();
    await expect(target()).toBeVisible();
    await expect(bar.getByRole("button", { name, exact: true })).toHaveAttribute("aria-current", "page");
    for (const other of names.filter((n) => n !== name)) {
      await expect(bar.getByRole("button", { name: other, exact: true })).not.toHaveAttribute("aria-current", "page");
    }
  }
  await context.close();
});

test("E2E-19: nothing scrolls sideways at 375 px", async ({ browser }) => {
  const base = baseUrlOf();
  await seedCounts(base);
  await add(base, "/api/admin/projects/", {
    position: 3,
    content: {
      title: "Project with a very long title that has to wrap inside the card at a phone width without ever scrolling sideways",
      shortDesc: "",
      description: [],
      tech: [],
      github: "",
      demo: "",
    },
  });
  const { context, page } = await openAs(browser, base, OWNER(), 375, 800);
  await expect(overviewHeading(page)).toBeVisible();
  const widths = (): Promise<number[]> => page.evaluate(() => [document.documentElement.scrollWidth, document.body.scrollWidth]);
  const check = async (what: string): Promise<void> => {
    for (const w of await widths()) expect(w, what).toBeLessThanOrEqual(375);
  };
  await check("Overview");
  const sheet = sheetOf(page);
  for (const label of phoneLabels) {
    await phoneMenuButton(page).click();
    await expect(sheet).toBeVisible();
    await sheet.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: label, exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("main").getByRole("heading", { level: 2 }).first()).toBeVisible();
    await check(label);
  }
  await phoneMenuButton(page).click();
  await expect(sheet).toBeVisible();
  await check("dialog open");
  await context.close();
});

test("E2E-20: the sheet moves focus, closes on Escape and on a tap outside", async ({ browser }) => {
  const { context, page } = await phonePanel(browser);
  const menuButton = phoneMenuButton(page);
  const sheet = sheetOf(page);
  await menuButton.click();
  await expect(sheet).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(menuButton).toBeFocused();
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await menuButton.click();
  await expect(sheet).toBeVisible();
  await page.mouse.click(187, 20);
  await expect(sheet).toBeHidden();
  await context.close();
});

test("E2E-21: the phone layout is readable in both themes", async ({ browser }) => {
  const base = baseUrlOf();
  await seedCounts(base);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 375, height: 800 }, colorScheme: "light" });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("theme");
    } catch {
      /* none */
    }
  });
  await page.goto(PANEL);
  await expect(overviewHeading(page)).toBeVisible();
  const html = page.locator("html");
  const toDark = page.getByRole("button", { name: "Switch to dark mode", exact: true });
  const toLight = page.getByRole("button", { name: "Switch to light mode", exact: true });
  const bar = barOf(page);
  const sheet = sheetOf(page);

  const measure = async (theme: string): Promise<void> => {
    await bar.getByRole("button", { name: "Overview", exact: true }).click();
    await expect(overviewHeading(page)).toBeVisible();
    const card = page.getByRole("list", { name: "Section overview" }).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: "Projects", exact: true }) });
    const targets: Record<string, Locator> = {
      "h2 Overview": overviewHeading(page),
      "h3 Projects": card.getByRole("heading", { level: 3, name: "Projects", exact: true }),
      "bar Overview (current)": bar.getByRole("button", { name: "Overview", exact: true }),
      "bar Profile": bar.getByRole("button", { name: "Profile", exact: true }),
      Publish: page.getByRole("button", { name: "Publish", exact: true }),
    };
    for (const [what, locator] of Object.entries(targets)) {
      expect(await contrastOf(locator), `${theme}: ${what}`).toBeGreaterThanOrEqual(4.5);
    }
    await phoneMenuButton(page).click();
    await expect(sheet).toBeVisible();
    const list = sheet.getByRole("navigation", { name: "Admin sections" });
    expect(await contrastOf(list.getByRole("button", { name: "Projects", exact: true })), `${theme}: dialog Projects`).toBeGreaterThanOrEqual(4.5);
    expect(await contrastOf(sheet.locator("#sheet-count-projects")), `${theme}: dialog Projects count`).toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    for (const label of phoneLabels) {
      await phoneMenuButton(page).click();
      await expect(sheet).toBeVisible();
      await sheet.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: label, exact: true }).click();
      const h2 = page.getByRole("main").getByRole("heading", { level: 2 }).first();
      await expect(h2).toBeVisible();
      expect(await contrastOf(h2), `${theme}: h2 of ${label}`).toBeGreaterThanOrEqual(4.5);
    }
    await bar.getByRole("button", { name: "Overview", exact: true }).click();
    await expect(overviewHeading(page)).toBeVisible();
    if (theme === "light") {
      const header = page.locator("header").filter({ has: page.getByRole("heading", { level: 1, name: "Admin" }) });
      expect((await borders(header)).bottom).toBe(true);
      expect((await borders(bar)).top).toBe(true);
      expect(await borders(page.getByRole("list", { name: "Section overview" }).getByRole("listitem").first())).toEqual({ top: true, right: true, bottom: true, left: true });
    }
  };

  await toDark.click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(toLight).toBeVisible();
  await measure("dark");
  await toLight.click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(toDark).toBeVisible();
  await measure("light");
  await context.close();
});

test("E2E-22: Publish and Sign out stay inside the phone viewport", async ({ browser }) => {
  const { context, page } = await phonePanel(browser);
  const bar = barOf(page);
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  const inside = async (): Promise<void> => {
    await expect(publish).toBeVisible();
    const box = await publish.boundingBox();
    expect(box?.y ?? 9999).toBeLessThan(120);
    expect((box?.x ?? 9999) + (box?.width ?? 9999)).toBeLessThan(376);
  };
  await inside();
  await bar.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(sectionOf(page, "Profile editor")).toBeVisible();
  await inside();
  await bar.getByRole("button", { name: "Images", exact: true }).click();
  await expect(sectionOf(page, "Image library")).toBeVisible();
  await inside();
  await publish.click();
  const status = page.getByText("Published. Visitors will see the changes within a minute.");
  await expect(status).toBeVisible();
  const sbox = await status.boundingBox();
  expect((sbox?.x ?? 9999) + (sbox?.width ?? 9999)).toBeLessThanOrEqual(375);
  await phoneMenuButton(page).click();
  await expect(sheetOf(page).getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await context.close();
});

test("E2E-23: no earlier admin test was removed, skipped or marked fixme or only", async () => {
  const baseline: Record<string, number> = {
    "hosting-and-backend-migration-acceptance": 33,
    "owner-edits-profile": 30,
    "owner-google-sign-in": 33,
    "owner-manages-blog-posts": 34,
    "owner-manages-certifications": 33,
    "owner-manages-experience": 28,
    "owner-manages-projects": 29,
    "owner-manages-tech-stack": 33,
    "owner-previews-blog-post": 17,
    "owner-publishes-blog-posts": 22,
    "owner-publishes-certifications": 15,
    "owner-publishes-experience": 17,
    "owner-publishes-posts-to-feeds": 17,
    "owner-publishes-profile": 22,
    "owner-publishes-projects": 16,
    "owner-publishes-tech-stack": 14,
    "owner-uploads-images": 35,
    "public-site-reads-database-acceptance": 19,
    "retire-firebase": 26,
    "retire-repo-content": 16,
    "site-survives-database-outage": 11,
  };
  const skipPattern = /test\.(skip|fixme|only)\(|\.skip\(|\.fixme\(/;
  for (const [name, expected] of Object.entries(baseline)) {
    const text = fs.readFileSync(path.join(process.cwd(), "e2e", `${name}.spec.ts`), "utf8");
    const count = text.split("\n").filter((line) => /^\s*test\(/.test(line)).length;
    expect(count, `${name} test count`).toBeGreaterThanOrEqual(expected);
    expect(skipPattern.test(text), `${name} has no skip, fixme or only`).toBe(false);
  }
});
