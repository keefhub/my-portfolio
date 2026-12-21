import fs from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(120000);

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const SESSION_COOKIE = "authjs.session-token";
const PANEL = "/bright-warm-greenhouse/";
const BEFORE = "2026-01-15T09:00:00.000Z";
const PUBLISHED = "2026-01-15T10:00:00.000Z";

const setting = (name: string): string => process.env[name] ?? "";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerCookie(): Promise<string> {
  const value = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + value;
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(patch: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), ...patch }));
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}

const POST = { title: "Hello world", excerpt: "Excerpt", date: "2026-03-01", slug: "hello-world", tags: ["tagged"], draft: false, featured: false, coverImage: "", coverAlt: "", body: "Body" };

// One post published, then saved again: "1 change not live".
async function oneChangeNotLive(page: Page): Promise<void> {
  dbReset();
  const headers = { cookie: await ownerCookie(), "content-type": "application/json" };
  const made = await page.request.post(baseUrlOf() + "/api/admin/blog-posts/", { headers, data: JSON.stringify({ content: POST }), maxRedirects: 0 });
  expect(made.status()).toBe(200);
  writeDbFile({ updatedAt: { blog_posts: { "hello-world": BEFORE }, profile: BEFORE }, publishState: { lastPublishedAt: PUBLISHED } });
  const saved = await page.request.put(baseUrlOf() + "/api/admin/blog-posts/?id=hello-world", { headers, data: JSON.stringify({ content: POST }), maxRedirects: 0 });
  expect(saved.status()).toBe(200);
}

async function openPanel(
  browser: Browser,
  width: number,
  height: number,
  options: { light?: boolean; dark?: boolean; notLive?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height },
    colorScheme: options.dark ? "dark" : options.light ? "light" : undefined,
  });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  if (options.notLive) await oneChangeNotLive(page);
  else dbReset();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  return { context, page };
}

const header = (page: Page): Locator => page.locator("header").first();
const publishButton = (page: Page): Locator => page.getByRole("button", { name: "Publish", exact: true });
const sideMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const bottomBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const menuButton = (page: Page): Locator => bottomBar(page).getByRole("button", { name: "Menu", exact: true });
const notLiveText = (page: Page): Locator => page.getByText("1 change not live", { exact: true });
const overviewHeading = (page: Page): Locator => page.getByRole("heading", { level: 2, name: "Overview", exact: true });

const SECTIONS = ["Overview", "Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images", "Knowledge base", "Tasks", "Subscriptions"];

async function noSidewaysScroll(page: Page, label: string): Promise<void> {
  const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: window.innerWidth }));
  expect(widths.doc, `no sideways scroll: ${label}`).toBeLessThanOrEqual(widths.view);
}

// Makes sure the content is taller than the screen so the page can scroll.
async function padPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    const filler = document.createElement("div");
    filler.style.height = "2500px";
    (document.querySelector("main") ?? document.body).appendChild(filler);
  });
}

test("E2E-01: Publish's status sits beside the button, not below it", async ({ browser }) => {
  const { context, page } = await openPanel(browser, 1440, 900, { light: true, notLive: true });
  try {
    await expect(notLiveText(page)).toBeVisible();
    const b = await publishButton(page).boundingBox();
    const t = await notLiveText(page).boundingBox();
    expect(b).not.toBeNull();
    expect(t).not.toBeNull();
    if (b && t) {
      expect(t.x, "status starts at or right of the button's right edge").toBeGreaterThanOrEqual(b.x + b.width - 1);
      expect(t.y < b.y + b.height && b.y < t.y + t.height, "vertical ranges overlap").toBe(true);
    }
  } finally {
    await context.close();
  }
});

test("E2E-02 [guard]: Publish is the only filled button of the top bar", async ({ browser }) => {
  for (const mode of ["light", "dark"] as const) {
    const { context, page } = await openPanel(browser, 1440, 900, { light: mode === "light", dark: mode === "dark" });
    try {
      await page.evaluate((m) => document.documentElement.setAttribute("data-theme", m), mode);
      const result = await page.evaluate(() => {
        const probe = document.createElement("div");
        probe.style.background = "var(--foreground)";
        document.body.appendChild(probe);
        const foreground = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const buttons = Array.from(document.querySelector("header")?.querySelectorAll("button") ?? []);
        return {
          filled: buttons.filter((b) => getComputedStyle(b).backgroundColor === foreground).map((b) => (b.textContent ?? "").trim()),
          names: buttons.map((b) => (b.textContent ?? "").trim()),
        };
      });
      expect(result.filled, mode).toEqual(["Publish"]);
      expect(result.names, mode).not.toContain("Sign out");
      await expect(header(page).getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});

test("E2E-03: the top bar stays in view and Publish stays clickable after scrolling", async ({ browser }) => {
  for (const [width, height] of [[1280, 800], [390, 800]] as const) {
    const { context, page } = await openPanel(browser, width, height);
    try {
      await padPage(page);
      await page.evaluate(() => window.scrollTo(0, 800));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
      const top = await header(page).evaluate((el) => el.getBoundingClientRect().top);
      expect(Math.abs(top), `header top at ${width}`).toBeLessThanOrEqual(1);
      await expect(publishButton(page)).toBeInViewport();
      const sent = page.waitForRequest((r) => r.url().includes("/api/admin/publish/") && r.method() === "POST");
      await publishButton(page).click();
      await sent;
    } finally {
      await context.close();
    }
  }
});

async function checkIcons(list: Locator, barScope: Locator | null): Promise<void> {
  for (const label of SECTIONS) {
    const button = list.getByRole("button", { name: label, exact: true });
    await expect(button, label).toHaveCount(1);
    await expect(button.locator("svg[aria-hidden='true']")).toHaveCount(1);
    const firstIsSvg = await button.evaluate((el) => el.firstElementChild?.tagName.toLowerCase() === "svg");
    expect(firstIsSvg, `${label}: icon before the label`).toBe(true);
  }
  if (barScope) {
    for (const label of ["Overview", "Profile", "Images", "Posts"]) {
      const menuClass = await list.getByRole("button", { name: label, exact: true }).locator("svg").getAttribute("class");
      const barClass = await barScope.getByRole("button", { name: label, exact: true }).locator("svg").getAttribute("class");
      expect(menuClass, `${label}: same icon as the bottom bar`).toBe(barClass);
    }
  }
}

test("E2E-04: every section in the menu has one icon before its label", async ({ browser }) => {
  const desk = await openPanel(browser, 1280, 800);
  try {
    await checkIcons(sideMenu(desk.page), null);
    await sideMenu(desk.page).getByRole("button", { name: "Tasks", exact: true }).click();
    await expect(desk.page.locator('section[aria-label="Tasks board"]')).toBeVisible();
  } finally {
    await desk.context.close();
  }
  const phone = await openPanel(browser, 390, 800);
  try {
    await menuButton(phone.page).click();
    await expect(sheetOf(phone.page)).toBeVisible();
    const list = sheetOf(phone.page).getByRole("navigation", { name: "Admin sections" });
    await checkIcons(list, bottomBar(phone.page));
    await list.getByRole("button", { name: "Tasks", exact: true }).click();
    await expect(phone.page.locator('section[aria-label="Tasks board"]')).toBeVisible();
  } finally {
    await phone.context.close();
  }
});

test("E2E-05 [guard]: Sign out is in the menu once and not in the top bar", async ({ browser }) => {
  const phone = await openPanel(browser, 390, 800);
  try {
    await menuButton(phone.page).click();
    await expect(sheetOf(phone.page).getByRole("button", { name: "Sign out", exact: true })).toHaveCount(1);
    await expect(header(phone.page).getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
  } finally {
    await phone.context.close();
  }
  const desk = await openPanel(browser, 1280, 800);
  try {
    const aside = desk.page.locator("aside");
    await expect(aside.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(1);
    await expect(header(desk.page).getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
    await aside.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(overviewHeading(desk.page)).toHaveCount(0);
  } finally {
    await desk.context.close();
  }
});

test("E2E-11: on a phone Publish has its own row with its status beside it", async ({ browser }) => {
  for (const width of [390, 375]) {
    const { context, page } = await openPanel(browser, width, 800, { notLive: true });
    try {
      await expect(notLiveText(page)).toBeVisible();
      const b = await publishButton(page).boundingBox();
      const t = await notLiveText(page).boundingBox();
      expect(b).not.toBeNull();
      expect(t).not.toBeNull();
      if (b && t) {
        const controls = await header(page)
          .locator("button")
          .evaluateAll((els) => els.map((e) => ({ name: (e.textContent ?? "").trim(), bottom: e.getBoundingClientRect().bottom })));
        const lowestOther = Math.max(0, ...controls.filter((c) => c.name !== "Publish").map((c) => c.bottom));
        expect(b.y, `Publish below the other controls at ${width}`).toBeGreaterThanOrEqual(lowestOther - 1);
        expect(t.x, "status right of the button").toBeGreaterThanOrEqual(b.x + b.width - 1);
        expect(t.y < b.y + b.height && b.y < t.y + t.height, "status overlaps the button vertically").toBe(true);
      }
      await noSidewaysScroll(page, `overview at ${width}`);
      await menuButton(page).click();
      const sheet = sheetOf(page);
      await expect(sheet).toBeVisible();
      await expect(sheet.locator("nav svg[aria-hidden='true']").first()).toBeVisible();
      await expect(sheet.getByRole("button", { name: "Sign out", exact: true })).toBeInViewport();
    } finally {
      await context.close();
    }
  }
});

test("E2E-12 [guard]: all ten cards open their section without sideways scroll", async ({ browser }) => {
  const { context, page } = await openPanel(browser, 390, 800);
  try {
    await noSidewaysScroll(page, "Overview");
    for (const label of SECTIONS.filter((s) => s !== "Overview")) {
      await page.getByRole("list", { name: "Section overview" }).getByRole("button", { name: `Open ${label}`, exact: true }).click();
      await expect(overviewHeading(page)).toHaveCount(0);
      await expect(page.getByRole("main").getByRole("heading", { level: 2 }).first()).toBeVisible();
      await noSidewaysScroll(page, label);
      await bottomBar(page).getByRole("button", { name: "Overview", exact: true }).click();
      await expect(overviewHeading(page)).toBeVisible();
    }
  } finally {
    await context.close();
  }
});
