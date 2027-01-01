import fs from "node:fs";
import path from "node:path";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const CALENDAR_FILE = path.join(process.cwd(), "src/lib/admin/calendar.ts");

// Loaded at run time so a missing module fails the test, not the whole file.
async function loadCalendar() {
  return await import("../src/lib/admin/calendar");
}
async function loadBlogPosts() {
  return await import("../src/lib/admin/blogposts");
}

const PROBES = ["2026-05-15", "2024-02-29", "2026-02-29", "2026-02-30", "2026-13-01", "0999-01-01", "2026-5-15", " 2026-05-15", "15 May 2026", ""];

test("E2E-01: the calendar works in UTC whatever the machine zone, with the stated day, month and grid rules", async () => {
  const oldTz = process.env.TZ;
  try {
    const cal = await loadCalendar();
    for (const tz of ["Pacific/Tongatapu", "Pacific/Pago_Pago", "UTC"]) {
      process.env.TZ = tz;
      expect([
        cal.todayUtc(new Date("2026-11-30T22:00:00Z")),
        cal.todayUtc(new Date("2026-12-01T00:30:00Z")),
        cal.todayUtc(new Date("2026-02-28T23:59:59.999Z")),
      ], tz).toEqual(["2026-11-30", "2026-12-01", "2026-02-28"]);
    }

    expect(cal.formatDay("2026-06-20")).toBe("20 Jun 2026");
    expect(cal.formatDay("2026-05-05")).toBe("5 May 2026");
    expect(cal.formatDay("2026-12-01")).toBe("1 Dec 2026");
    expect(cal.formatDay("2026-02-30")).toBe("");
    expect(cal.formatDay("not-a-date")).toBe("");
    expect(cal.formatDay("")).toBe("");
    expect(cal.monthTitle("2026-11-30")).toBe("Nov 2026");
    expect(cal.monthTitle("2027-12-31")).toBe("Dec 2027");
    expect(cal.monthTitle("x")).toBe("");

    for (const text of ["2026-05-15", "2024-02-29"]) expect(cal.isDayText(text), text).toBe(true);
    for (const text of ["2026-02-29", "2026-02-30", "2026-13-01", "0999-01-01", "2026-5-15", " 2026-05-15", "15 May 2026", ""]) {
      expect(cal.isDayText(text), JSON.stringify(text)).toBe(false);
    }

    expect(cal.shiftDay("2026-05-15", 7)).toBe("2026-05-22");
    expect(cal.shiftDay("2026-05-31", 1)).toBe("2026-06-01");
    expect(cal.shiftDay("2026-01-01", -1)).toBe("2025-12-31");
    expect(cal.shiftDay("2024-02-28", 1)).toBe("2024-02-29");
    expect(cal.shiftDay("2023-02-28", 1)).toBe("2023-03-01");
    expect(cal.shiftDay("9999-12-31", 1)).toBe("9999-12-31");
    expect(cal.shiftDay("1000-01-01", -1)).toBe("1000-01-01");
    expect(cal.shiftDay("bad", 1)).toBe("bad");

    expect(cal.shiftMonth("2027-12-31", -1)).toBe("2027-11-30");
    expect(cal.shiftMonth("2026-01-31", 1)).toBe("2026-02-28");
    expect(cal.shiftMonth("2024-01-31", 1)).toBe("2024-02-29");
    expect(cal.shiftMonth("2026-12-15", 1)).toBe("2027-01-15");
    expect(cal.shiftMonth("2026-01-15", -1)).toBe("2025-12-15");
    expect(cal.shiftMonth("2027-12-31", -13)).toBe("2026-11-30");
    expect(cal.shiftMonth("9999-12-15", 1)).toBe("9999-12-15");

    expect(cal.shiftYear("2024-02-29", 1)).toBe("2025-02-28");
    expect(cal.shiftYear("2027-11-30", -1)).toBe("2026-11-30");

    const nov = cal.monthCells("2026-11-15");
    expect(nov).toHaveLength(42);
    expect(nov[0]).toBe("2026-10-26");
    expect(nov[35]).toBe("2026-11-30");
    expect(nov[36]).toBe("2026-12-01");
    expect(nov[41]).toBe("2026-12-06");
    const jun = cal.monthCells("2026-06-10");
    expect(jun[0]).toBe("2026-06-01");
    expect(jun[41]).toBe("2026-07-12");
    const feb = cal.monthCells("2026-02-10");
    expect(feb[0]).toBe("2026-01-26");
    expect(feb[41]).toBe("2026-03-08");
    const leap = cal.monthCells("2024-02-10");
    expect(leap[0]).toBe("2024-01-29");
    expect(leap[41]).toBe("2024-03-10");

    expect(cal.WEEKDAYS_MONDAY_FIRST).toEqual(["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]);
    expect(cal.MONTH_NAMES_SHORT).toHaveLength(12);
    expect(cal.MONTH_NAMES_SHORT[0]).toBe("Jan");
    expect(cal.MONTH_NAMES_SHORT[11]).toBe("Dec");

    const source = fs.readFileSync(CALENDAR_FILE, "utf8");
    expect(source.split("\n").filter((line) => line.startsWith("import"))).toEqual([]);
    expect(source).not.toContain("Date.now(");
    expect(source).not.toContain("toLocale");
    expect(source).not.toMatch(/\.get(FullYear|Month|Date|Day|Hours|Minutes)\(/);
  } finally {
    if (oldTz === undefined) delete process.env.TZ;
    else process.env.TZ = oldTz;
  }
});

test("E2E-02: a new post starts on today in UTC and one date rule serves the calendar and the editor", async () => {
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = "Pacific/Tongatapu";
    const posts = await loadBlogPosts();
    const cal = await loadCalendar();

    expect(posts.newBlogPost(new Date("2026-11-30T22:00:00Z"))).toEqual({
      title: "",
      excerpt: "",
      date: "2026-11-30",
      slug: "",
      tags: "",
      coverImage: "",
      coverAlt: "",
      body: "",
      featured: false,
      status: "Draft",
    });
    expect(posts.emptyBlogPost().date).toBe("");
    expect(posts.newBlogPost().date).toBe(cal.todayUtc());
    expect(posts.newBlogPost().date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const fallback = posts.blogPostFromData("x", "some-slug");
    expect(fallback.date).toBe("");
    expect(fallback.slug).toBe("some-slug");

    for (const text of PROBES.slice(0, 9)) {
      expect(posts.isRealDate(text), JSON.stringify(text)).toBe(cal.isDayText(text));
    }

    const good = posts.checkBlogPost({ ...posts.newBlogPost(), title: "T", excerpt: "E", slug: "s", body: "B" });
    expect(good.ok).toBe(true);
    const bad = posts.checkBlogPost({ ...posts.newBlogPost(), title: "T", excerpt: "E", slug: "s", body: "B", date: "2026-02-30" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.date).toBe("Enter a date as YYYY-MM-DD that is a real day");
      expect(bad.errors.date).toBe(posts.BLOG_MESSAGES.dateInvalid);
    }
  } finally {
    if (oldTz === undefined) delete process.env.TZ;
    else process.env.TZ = oldTz;
  }
});

// ---------------------------------------------------------------------------
// Browser vocabulary (copied from e2e/cms-entry-history.spec.ts, never imported).
// ---------------------------------------------------------------------------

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

function writeDbFile(patch: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), ...patch }));
}

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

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

async function apiCall(base: string, method: "get" | "post" | "put" | "patch" | "delete", url: string, claims: Claims | null, body?: unknown): Promise<{ status: number; text: string; json: unknown }> {
  return withRequest(base, async (request) => {
    const headers: Record<string, string> = {};
    if (claims) headers.cookie = await cookieOf(claims);
    const options: { headers: Record<string, string>; maxRedirects: number; data?: string } = { headers, maxRedirects: 0 };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      options.data = JSON.stringify(body);
    }
    const response = await request[method](url, options);
    const text = await response.text();
    let json: unknown = {};
    try {
      json = JSON.parse(text);
    } catch {
      json = {};
    }
    return { status: response.status(), text, json };
  });
}

async function ownerPage(browser: Browser, width = 1280, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  return { context, page };
}

async function ownerPageAt(
  browser: Browser,
  opts: { width: number; height: number; timezoneId: string; now: string },
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: opts.width, height: opts.height }, timezoneId: opts.timezoneId });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(opts.now));
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  return { context, page };
}

const Nav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const Bar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const Sheet = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const Saved = (page: Page): Locator => page.getByText("Saved", { exact: true });
const Unsaved = (page: Page): Locator => page.getByText("Unsaved changes", { exact: true });
const Row = (page: Page, text: string): Locator => page.locator("tbody > tr").filter({ hasText: text });
const Edit = (row: Locator): Locator => row.getByRole("button", { name: "Edit", exact: true });
const Title = (page: Page): Locator => page.getByRole("textbox", { name: "Title", exact: true });
const Button = (page: Page, name: string): Locator => page.getByRole("button", { name, exact: true });

// Shows the Markdown view of the post form and waits for the textbox "Body".
async function showMarkdownBody(page: Page): Promise<void> {
  const surface = page.getByRole("textbox", { name: "Post text", exact: true });
  const bodyBox = page.getByRole("textbox", { name: "Body", exact: true });
  await expect(surface.or(bodyBox)).toBeVisible();
  if (await surface.isVisible()) {
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
  }
  await expect(bodyBox).toBeVisible();
}

const Win = (page: Page): Locator => page.getByRole("dialog", { name: /^(Add|Edit) (entry|post)$/ });
const WinButton = (page: Page, name: string): Locator => Win(page).getByRole("button", { name, exact: true });
// An open form window covers the page with its scrim, so a real pointer cannot reach what is behind it; the press itself is sent.
async function Press(page: Page, target: Locator): Promise<void> {
  if ((await Win(page).count()) > 0) {
    await target.focus();
    await target.dispatchEvent("click");
  } else {
    await target.click();
  }
}

async function Go(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 1000) {
    await Press(page, Nav(page).getByRole("button", { name, exact: true }));
  } else {
    await Press(page, Bar(page).getByRole("button", { name: "Menu", exact: true }));
    await Press(page, Sheet(page).getByRole("button", { name, exact: true }));
  }
}
void [Title, writeDbFile];

// ---------------------------------------------------------------------------
// New helpers.
// ---------------------------------------------------------------------------

const SHORT = { timeout: 5000 };

const postBody = (title: string, slug: string, date: string) => ({
  content: { title, excerpt: "What changed and why", date, slug, tags: [], draft: true, featured: false, coverImage: "", coverAlt: "", body: "Body" },
});

async function seedPostOn(base: string, slug: string, title: string, date: string): Promise<void> {
  const result = await apiCall(base, "post", "/api/admin/blog-posts/", OWNER(), postBody(title, slug, date));
  expect(result.status).toBe(200);
}

const seedMoving = (base: string) => seedPostOn(base, "moving-to-vercel", "Notes on moving to Vercel", "2026-05-15");

async function storedDate(base: string, slug: string): Promise<string> {
  const result = await apiCall(base, "get", "/api/admin/blog-posts/?slug=" + encodeURIComponent(slug), OWNER());
  const entry = (result.json as { entry?: { content?: { date?: unknown } } }).entry;
  return String(entry?.content?.date ?? "");
}

const DateButton = (page: Page): Locator => page.getByRole("button", { name: /^Date\b/ });
const Calendar = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a date", exact: true });
const Day = (page: Page, text: string): Locator => Calendar(page).getByRole("button", { name: text, exact: true });
const MonthTitle = (page: Page): Locator => Calendar(page).getByText(/^[A-Z][a-z]{2} \d{4}$/);
const Step = (page: Page, name: string): Locator => Calendar(page).getByRole("button", { name, exact: true });
const EntrySaved = (page: Page): Locator => page.getByRole("status").filter({ hasText: "Entry saved" });

async function OpenMoving(page: Page): Promise<void> {
  await Go(page, "Posts");
  await Edit(Row(page, "Notes on moving to Vercel")).click();
  // A short first wait so a missing date control fails fast.
  await expect(DateButton(page)).toBeVisible(SHORT);
}

function probe(page: Page, property: "backgroundColor" | "color", token: string): Promise<string> {
  return page.evaluate(
    ([prop, value]) => {
      const div = document.createElement("div");
      (div.style as unknown as Record<string, string>)[prop] = value;
      document.body.appendChild(div);
      const computed = (getComputedStyle(div) as unknown as Record<string, string>)[prop];
      div.remove();
      return computed;
    },
    [property, "var(" + token + ")"] as const,
  );
}

const css = (locator: Locator, property: "background-color" | "color"): Promise<string> =>
  locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);

// ---------------------------------------------------------------------------
// Browser rows.
// ---------------------------------------------------------------------------

test("E2E-03: the calendar opens on the stored day, steps a month and chooses a day that autosaves", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenMoving(page);
    await expect(DateButton(page)).toHaveText("15 May 2026");
    await expect(Unsaved(page)).toHaveCount(0);
    await DateButton(page).click();
    await expect(Calendar(page)).toBeVisible();
    await expect(MonthTitle(page)).toHaveText("May 2026");
    await expect(Day(page, "15 May 2026")).toHaveAttribute("aria-pressed", "true");
    await expect(Calendar(page).locator('button[aria-pressed="true"]')).toHaveCount(1);
    await Step(page, "Next month").click();
    await expect(MonthTitle(page)).toHaveText("Jun 2026");
    await Day(page, "20 Jun 2026").click();
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("20 Jun 2026");
    await expect(Unsaved(page)).toBeVisible();
    await expect.poll(() => storedDate(base, "moving-to-vercel"), { timeout: 20000 }).toBe("2026-06-20");
    await expect(Saved(page)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-04: the keyboard opens the calendar, moves a week and chooses a day", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenMoving(page);
    await DateButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(Calendar(page)).toBeVisible();
    await expect(Day(page, "15 May 2026")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(Day(page, "22 May 2026")).toBeFocused();
    await expect(MonthTitle(page)).toHaveText("May 2026");
    await page.keyboard.press("Enter");
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("22 May 2026");
    await expect(DateButton(page)).toBeFocused();
    await expect(Unsaved(page)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-05: a new post starts on today in UTC and saves it", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  const { context, page } = await ownerPageAt(browser, { width: 1280, height: 800, timezoneId: "UTC", now: "2026-11-30T10:00:00Z" });
  try {
    await Go(page, "Posts");
    await Button(page, "Add post").click();
    await expect(DateButton(page)).toHaveText("30 Nov 2026", SHORT);
    await expect(page.getByRole("textbox", { name: "Date" })).toHaveCount(0);
    await expect(Unsaved(page)).toHaveCount(0);
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Fresh post");
    await page.getByRole("textbox", { name: "Excerpt", exact: true }).fill("Just written");
    await page.getByRole("textbox", { name: "Slug", exact: true }).fill("fresh-post");
    await showMarkdownBody(page);
    await page.getByRole("textbox", { name: "Body", exact: true }).fill("Hello");
    await WinButton(page, "Save post").click();
    await expect(EntrySaved(page)).toBeVisible();
    expect(await storedDate(base, "fresh-post")).toBe("2026-11-30");
  } finally {
    await context.close();
  }
});

test("E2E-06: the step buttons move by month and year, clamping the day", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedPostOn(base, "year-end", "Year end post", "2027-12-31");
  const { context, page } = await ownerPage(browser);
  try {
    await Go(page, "Posts");
    await Edit(Row(page, "Year end post")).click();
    await expect(DateButton(page)).toBeVisible(SHORT);
    await DateButton(page).click();
    await expect(MonthTitle(page)).toHaveText("Dec 2027");
    const steps: Array<[string, string]> = [
      ["Next month", "Jan 2028"],
      ["Previous month", "Dec 2027"],
      ["Next year", "Dec 2028"],
      ["Previous year", "Dec 2027"],
      ["Previous month", "Nov 2027"],
      ["Previous year", "Nov 2026"],
    ];
    for (const [name, title] of steps) {
      await Step(page, name).click();
      await expect(MonthTitle(page), name).toHaveText(title);
    }
    await expect(Day(page, "30 Nov 2026")).toBeVisible();
    await Day(page, "30 Nov 2026").click();
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("30 Nov 2026");
    await expect.poll(() => storedDate(base, "year-end"), { timeout: 20000 }).toBe("2026-11-30");
  } finally {
    await context.close();
  }
});

test("E2E-07: today is the UTC day whatever the browser zone", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  const { context, page } = await ownerPageAt(browser, { width: 1280, height: 800, timezoneId: "Pacific/Tongatapu", now: "2026-11-30T22:00:00Z" });
  try {
    await Go(page, "Posts");
    await Button(page, "Add post").click();
    await expect(DateButton(page)).toHaveText("30 Nov 2026", SHORT);
    await DateButton(page).click();
    await expect(MonthTitle(page)).toHaveText("Nov 2026");
    await expect(Day(page, "30 Nov 2026")).toHaveAttribute("aria-current", "date");
    await expect(Day(page, "1 Dec 2026")).not.toHaveAttribute("aria-current", /.*/);
    await expect(Calendar(page).locator('[aria-current="date"]')).toHaveCount(1);
    for (let i = 0; i < 6; i++) await Step(page, "Previous month").click();
    await expect(MonthTitle(page)).toHaveText("May 2026");
    await Day(page, "15 May 2026").click();
    await expect(DateButton(page)).toHaveText("15 May 2026");
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Zone post");
    await page.getByRole("textbox", { name: "Excerpt", exact: true }).fill("Zone");
    await page.getByRole("textbox", { name: "Slug", exact: true }).fill("zone-post");
    await showMarkdownBody(page);
    await page.getByRole("textbox", { name: "Body", exact: true }).fill("Zone body");
    await WinButton(page, "Save post").click();
    await expect(EntrySaved(page)).toBeVisible();
    expect(await storedDate(base, "zone-post")).toBe("2026-05-15");
    await page.reload();
    await Go(page, "Posts");
    await Edit(Row(page, "Zone post")).click();
    await expect(DateButton(page)).toHaveText("15 May 2026");
  } finally {
    await context.close();
  }
});

test("E2E-08: Escape closes the calendar without a change and without leaving the editor", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenMoving(page);
    await DateButton(page).click();
    await Step(page, "Next month").click();
    await expect(MonthTitle(page)).toHaveText("Jun 2026");
    await page.keyboard.press("Escape");
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("15 May 2026");
    await expect(DateButton(page)).toBeFocused();
    await expect(Unsaved(page)).toHaveCount(0);
    await expect(Saved(page)).toBeVisible();
    expect(await storedDate(base, "moving-to-vercel")).toBe("2026-05-15");
    await expect(WinButton(page, "Cancel")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-09: on a phone the calendar is a bottom sheet over a dimmed screen", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser, 375, 667);
  try {
    await OpenMoving(page);
    await DateButton(page).click();
    await expect(Calendar(page)).toBeVisible();
    const box = await Calendar(page).boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.width).toBeGreaterThanOrEqual(374);
    expect(box.y + box.height).toBeGreaterThanOrEqual(666);
    expect(box.y + box.height).toBeLessThanOrEqual(667.5);
    expect(box.y).toBeGreaterThan(100);
    const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);
    await expect(page.locator("[data-picker-scrim]")).toBeVisible();
    const day = await Day(page, "15 May 2026").boundingBox();
    expect(day).not.toBeNull();
    if (!day) return;
    expect(day.width).toBeGreaterThanOrEqual(40);
    expect(day.height).toBeGreaterThanOrEqual(40);
    await Step(page, "Next month").click();
    await Day(page, "20 Jun 2026").click();
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("20 Jun 2026");
    await DateButton(page).click();
    await expect(Calendar(page)).toBeVisible();
    await page.mouse.click(10, 10);
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("20 Jun 2026");
  } finally {
    await context.close();
  }
});

test("E2E-10: the date cannot be typed", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenMoving(page);
    await expect(page.getByRole("textbox", { name: "Date" })).toHaveCount(0);
    const info = await DateButton(page).evaluate((el) => ({
      tag: el.tagName,
      haspopup: el.getAttribute("aria-haspopup"),
      expanded: el.getAttribute("aria-expanded"),
    }));
    expect(info).toEqual({ tag: "BUTTON", haspopup: "dialog", expanded: "false" });
    await DateButton(page).focus();
    await page.keyboard.type("2026-06-01");
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("15 May 2026");
    await expect(Unsaved(page)).toHaveCount(0);
    expect(await storedDate(base, "moving-to-vercel")).toBe("2026-05-15");
  } finally {
    await context.close();
  }
});

test("E2E-11: a stored bad date shows Choose a date, is refused on save and is replaced by a chosen day", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedPostOn(base, "odd-date", "Odd date post", "2026-05-15");
  const db = readDbFile();
  const posts = (db.blog_posts as Array<{ slug: string; data: Record<string, unknown> }>).map((p) =>
    p.slug === "odd-date" ? { ...p, data: { ...p.data, date: "2026-02-30" } } : p,
  );
  writeDbFile({ blog_posts: posts });
  const { context, page } = await ownerPageAt(browser, { width: 1280, height: 800, timezoneId: "UTC", now: "2026-11-30T10:00:00Z" });
  try {
    await Go(page, "Posts");
    await expect(Row(page, "Odd date post")).toContainText("No date");
    await Edit(Row(page, "Odd date post")).click();
    await expect(DateButton(page)).toHaveText("Choose a date", SHORT);
    await DateButton(page).click();
    await expect(MonthTitle(page)).toHaveText("Nov 2026");
    await expect(Calendar(page).locator('button[aria-pressed="true"]')).toHaveCount(0);
    await expect(Day(page, "30 Nov 2026")).toBeFocused();
    await page.keyboard.press("Escape");
    await WinButton(page, "Save post").click();
    await expect(page.getByRole("alert").filter({ hasText: "Enter a date as YYYY-MM-DD that is a real day" })).toBeVisible();
    await expect(DateButton(page)).toHaveAttribute("aria-invalid", "true");
    const describedBy = await DateButton(page).getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    await expect(page.locator("[id='" + describedBy + "']")).toHaveText("Enter a date as YYYY-MM-DD that is a real day");
    await expect(page.getByRole("heading", { name: "Edit post" })).toBeVisible();
    expect(await storedDate(base, "odd-date")).toBe("2026-02-30");
    await DateButton(page).click();
    await Day(page, "30 Nov 2026").click();
    await expect(DateButton(page)).toHaveText("30 Nov 2026");
    await expect.poll(() => storedDate(base, "odd-date"), { timeout: 20000 }).toBe("2026-11-30");
  } finally {
    await context.close();
  }
});

test("E2E-12: the day keys move by day, week, month and year, clamping the day", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenMoving(page);
    await DateButton(page).focus();
    await page.keyboard.press("Space");
    await expect(Day(page, "15 May 2026")).toBeFocused();
    const check = async (key: string, day: string, title: string) => {
      await page.keyboard.press(key);
      await expect(Day(page, day), key).toBeFocused();
      await expect(MonthTitle(page), key).toHaveText(title);
    };
    await check("End", "17 May 2026", "May 2026");
    await check("Home", "11 May 2026", "May 2026");
    await check("PageDown", "11 Jun 2026", "Jun 2026");
    await check("PageUp", "11 May 2026", "May 2026");
    await check("Shift+PageUp", "11 May 2025", "May 2025");
    await check("Shift+PageDown", "11 May 2026", "May 2026");
    for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
    await expect(Day(page, "31 May 2026")).toBeFocused();
    await expect(MonthTitle(page)).toHaveText("May 2026");
    await check("ArrowRight", "1 Jun 2026", "Jun 2026");
    await check("ArrowLeft", "31 May 2026", "May 2026");
    await check("PageDown", "30 Jun 2026", "Jun 2026");
    await page.keyboard.press("Enter");
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("30 Jun 2026");
  } finally {
    await context.close();
  }
});

test("E2E-13: choosing the stored day changes nothing", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenMoving(page);
    await DateButton(page).click();
    await Day(page, "15 May 2026").click();
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("15 May 2026");
    await expect(Unsaved(page)).toHaveCount(0);
    await expect(Saved(page)).toBeVisible();
    expect(await storedDate(base, "moving-to-vercel")).toBe("2026-05-15");
  } finally {
    await context.close();
  }
});

test("E2E-14: on a desktop the calendar is a popover that keeps the focus and closes on an outside press", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser, 1280, 800);
  try {
    await OpenMoving(page);
    const trigger = await DateButton(page).boundingBox();
    expect(trigger).not.toBeNull();
    await DateButton(page).click();
    await expect(Calendar(page)).toBeVisible();
    const box = await Calendar(page).boundingBox();
    expect(box).not.toBeNull();
    if (!box || !trigger) return;
    expect(box.width).toBeLessThanOrEqual(360);
    expect(box.width).toBeGreaterThanOrEqual(250);
    expect(box.y).toBeGreaterThanOrEqual(trigger.y + trigger.height - 1);
    await expect(page.locator("[data-picker-scrim]")).toBeHidden();
    const inside = () => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await inside(), "Tab " + (i + 1)).toBe(true);
    }
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await inside(), "Shift+Tab " + (i + 1)).toBe(true);
    }
    await page.getByRole("heading", { name: "Edit post" }).click();
    await expect(Calendar(page)).toHaveCount(0);
    await expect(DateButton(page)).toHaveText("15 May 2026");
    await expect(Unsaved(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-15: the calendar follows the light and dark theme tokens", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedMoving(base);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenMoving(page);
    const dialogBg: string[] = [];
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      if ((await Calendar(page).count()) === 0) await DateButton(page).click();
      await expect(Calendar(page)).toBeVisible();
      const bg = await css(Calendar(page), "background-color");
      const chosenBg = await css(Day(page, "15 May 2026"), "background-color");
      const chosenColor = await css(Day(page, "15 May 2026"), "color");
      const otherColor = await css(Day(page, "16 May 2026"), "color");
      expect(bg, theme + " dialog").toBe(await probe(page, "backgroundColor", "--surface"));
      expect(chosenBg, theme + " chosen background").toBe(await probe(page, "backgroundColor", "--foreground"));
      expect(chosenColor, theme + " chosen color").toBe(await probe(page, "color", "--background"));
      expect(otherColor, theme + " other day").toBe(await probe(page, "color", "--foreground"));
      dialogBg.push(bg);
      await page.keyboard.press("Escape");
      await expect(Calendar(page)).toHaveCount(0);
    }
    expect(dialogBg[0]).not.toBe(dialogBg[1]);
  } finally {
    await context.close();
  }
});

function readText(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

test("E2E-16: the picker styles use tokens only and the phone sheet and the icon are in place", async () => {
  const files = ["src/app/components/admin/picker.module.css", "src/app/components/admin/DatePicker.tsx", "src/app/components/admin/PickerSurface.tsx"];
  for (const rel of files) {
    const text = readText(rel);
    expect(text, `${rel} has no hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text, `${rel} has no colour function`).not.toMatch(/\b(rgba?|hsla?|oklch|oklab|color-mix)\(/);
    expect(text, `${rel} has no dark: variant`).not.toMatch(/\bdark:/);
  }
  const css = readText("src/app/components/admin/picker.module.css");
  for (const needle of ["var(--surface)", "var(--foreground)", "var(--background)", "var(--accent-primary)", "var(--border-strong)", "@media (max-width: 767.98px)", "position: fixed"]) {
    expect(css, needle).toContain(needle);
  }
  expect(readText("src/app/components/admin/DatePicker.tsx")).toMatch(/import\s*\{[^}]*\bCalendarDays\b[^}]*\}\s*from\s*["']lucide-react["']/);
});

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("E2E-17: no date library is added and the picker stays inside the admin folders", async () => {
  const banned = /^(react-day-picker|react-datepicker|date-fns|dayjs|moment|luxon|flatpickr|pikaday|@internationalized\/date|@mui\/x-date-pickers|rc-picker|react-calendar)$/;
  const pkg = JSON.parse(readText("package.json"));
  const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((n) => banned.test(n))).toEqual([]);
  const lock = JSON.parse(readText("package-lock.json"));
  const lockNames = Object.keys(lock.packages ?? {})
    .filter((k) => /^node_modules\/[^/]+$|^node_modules\/@[^/]+\/[^/]+$/.test(k))
    .map((k) => k.slice("node_modules/".length));
  expect(lockNames.length).toBeGreaterThan(0);
  expect(lockNames.filter((n) => banned.test(n))).toEqual([]);

  const srcRoot = path.join(process.cwd(), "src");
  const allowed = ["src/app/components/admin/", "src/lib/admin/", "src/app/bright-warm-greenhouse/"];
  const names2 = /DatePicker|PickerSurface|picker\.module|admin\/calendar/;
  const offenders: string[] = [];
  for (const file of walk(srcRoot)) {
    const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
    if (allowed.some((a) => rel.startsWith(a))) continue;
    if (names2.test(fs.readFileSync(file, "utf8"))) offenders.push(rel);
  }
  expect(offenders).toEqual([]);
  for (const dir of ["src/lib/server", "src/app/api"]) {
    const bad = walk(path.join(process.cwd(), dir)).filter((f) => names2.test(fs.readFileSync(f, "utf8")));
    expect(bad, dir).toEqual([]);
  }
  expect(readText("src/lib/blog/types.ts")).toContain('timeZone: "UTC"');
});

test("E2E-18: the surface is generic and the calendar module exports its functions", async () => {
  const surface = readText("src/app/components/admin/PickerSurface.tsx");
  expect(surface).toMatch(/export default function PickerSurface\b/);
  expect(surface).toMatch(/export function PickerHeader\b/);
  expect(surface).toMatch(/export type PickerStep\b/);
  const sources = [...surface.matchAll(/(?:from\s*|import\s*)["']([^"']+)["']/g)].map((m) => m[1]);
  expect(sources.length).toBeGreaterThan(0);
  for (const s of sources) expect(["react", "lucide-react", "./picker.module.css"], s).toContain(s);
  expect(surface).not.toMatch(/calendar/i);
  expect(surface).not.toMatch(/blogposts/i);
  expect(surface).not.toMatch(/formatDay|todayUtc|shiftMonth/);
  expect(surface).not.toMatch(/DatePicker/);
  expect(readText("src/app/components/admin/DatePicker.tsx")).toMatch(/from\s*["']\.\/PickerSurface["']/);
  const cal = readText("src/lib/admin/calendar.ts");
  for (const name of ["todayUtc", "isDayText", "formatDay", "monthTitle", "shiftDay", "shiftMonth", "shiftYear", "monthCells", "MONTH_NAMES_SHORT", "WEEKDAYS_MONDAY_FIRST"]) {
    expect(cal, name).toMatch(new RegExp("export (function|const) " + name + "\\b"));
  }
});

test("E2E-19: the four earlier specs keep every test and expectation and no longer type the date", async () => {
  const baselines: Record<string, [number, number]> = {
    "owner-manages-blog-posts": [34, 404],
    "owner-previews-blog-post": [17, 186],
    "hosting-and-backend-migration-acceptance": [33, 420],
    "cms-entry-history": [32, 241], // one theme check moved into the shared e2e/support/theme.ts
  };
  for (const [name, [tests, expects]] of Object.entries(baselines)) {
    const text = readText(`e2e/${name}.spec.ts`);
    const testCount = text.split("\n").filter((l) => /^\s*test\(/.test(l)).length;
    const expectCount = text.split("expect(").length - 1;
    expect(testCount, `${name} tests`).toBeGreaterThanOrEqual(tests);
    expect(expectCount, `${name} expect(`).toBeGreaterThanOrEqual(expects);
    expect(text, `${name} skip markers`).not.toMatch(/test\.(skip|fixme|only)\(|\.skip\(|\.fixme\(/);
    expect(text, `${name} field fill`).not.toMatch(/(field|byLabel)\(page, "Date"\)\.fill\(/);
    expect(text, `${name} date.fill`).not.toMatch(/\bdate\.fill\(/);
  }
});
