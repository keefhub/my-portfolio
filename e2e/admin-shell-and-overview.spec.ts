import fs from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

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

// ---- Step 2: My tasks groups as status labels ----

const CLOCK_9_DEC = "2026-12-09T02:00:00.000Z"; // 10:00 on 9 Dec in Singapore
const API_TASKS = "/api/admin/tasks/";
const API_COLUMNS = "/api/admin/tasks/columns/";

test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    const content = readDbFile();
    delete content.taskFinishNow;
    delete content.taskTimeNow;
    fs.writeFileSync(DB_FILE, JSON.stringify(content));
  }
});

type BoardSpec = { overdue: number; week: number; progress: number };

const myCard = (page: Page): Locator => page.getByRole("group", { name: "My tasks", exact: true });
const myHeadings = (page: Page): Locator => myCard(page).getByRole("heading", { level: 4 });
const myList = (page: Page, label: string): Locator => myCard(page).getByRole("list", { name: `${label} task titles`, exact: true });

// Resets the database, sets the clock and makes the tasks through the owner-only routes.
async function makeBoard(
  browser: Browser,
  board: BoardSpec,
  beforeOpen: (page: Page) => Promise<void> = async () => {},
): Promise<{ context: BrowserContext; page: Page }> {
  dbReset();
  const base = baseUrlOf();
  const cookie = await ownerCookie();
  const headers = { cookie, "content-type": "application/json" };
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  const [name, ...rest] = cookie.split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const request = context.request;
  const cols = await request.get(base + API_COLUMNS, { headers: { cookie } });
  expect(cols.status()).toBe(200);
  const columns = ((await cols.json()) as { columns: { id: string; name: string }[] }).columns;
  const idOf = (n: string): string => columns.find((c) => c.name === n)!.id;
  writeDbFile({ ...readDbFile(), taskFinishNow: CLOCK_9_DEC, taskTimeNow: CLOCK_9_DEC });
  const post = async (columnId: string, title: string, dueDate: string | null): Promise<void> => {
    const r = await request.post(base + API_TASKS, {
      headers,
      data: JSON.stringify({ columnId, title, description: "", priority: "medium", dueDate }),
      maxRedirects: 0,
    });
    expect(r.status()).toBe(200);
  };
  for (let i = 1; i <= board.overdue; i++) await post(idOf("To do"), "Late " + i, "2026-12-08");
  for (let i = 1; i <= board.week; i++) await post(idOf("To do"), "Soon " + i, "2026-12-1" + i);
  for (let i = 1; i <= board.progress; i++) await post(idOf("In progress"), "Doing " + i, null);
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("theme");
    } catch {
      /* none */
    }
  });
  await beforeOpen(page);
  await page.goto(PANEL);
  await expect(overviewHeading(page)).toBeVisible();
  await expect(myCard(page)).toBeVisible();
  return { context, page };
}

const probeColor = (page: Page, token: string): Promise<string> =>
  page.evaluate((t) => {
    const div = document.createElement("div");
    div.style.color = `var(${t})`;
    document.body.appendChild(div);
    const c = getComputedStyle(div).color;
    div.remove();
    return c;
  }, token);

const computedOf = (l: Locator, prop: string): Promise<string> => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

// Contrast of an element's text against the nearest opaque ancestor background.
function contrastOf(locator: Locator): Promise<number> {
  return locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): number[] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): number[] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]);
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg = [255, 255, 255, 1];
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
}

const GROUPS = [
  { word: "Overdue", token: "--status-danger", text: "Overdue 2", count: "2" },
  { word: "Due this week", token: "--status-warning", text: "Due this week 3", count: "3" },
  { word: "In progress", token: "--status-success", text: "In progress 4", count: "4" },
] as const;

// The pill is the label's last span.
const pillOf = (h: Locator): Locator => h.locator("span").last();
const labelOf = (h: Locator): Locator => h.locator("[data-tone]").first();

test("E2E-06: My tasks groups read by colour, icon, word and count", async ({ browser }) => {
  const { context, page } = await makeBoard(browser, { overdue: 2, week: 3, progress: 4 });
  try {
    await expect(myHeadings(page)).toHaveText(GROUPS.map((g) => g.text));
    for (let i = 0; i < GROUPS.length; i++) {
      const g = GROUPS[i];
      const h = myHeadings(page).nth(i);
      await expect(h.locator("svg")).toHaveCount(1);
      await expect(pillOf(h)).toHaveText(g.count);
      expect(await computedOf(labelOf(h), "color"), g.word + " colour").toBe(await probeColor(page, g.token));
      expect(Number(await computedOf(labelOf(h), "font-weight")), g.word + " weight").toBeGreaterThanOrEqual(700);
    }
    await expect(myList(page, "Overdue").getByRole("listitem")).toHaveCount(2);
    await expect(myList(page, "Due this week").getByRole("listitem")).toHaveCount(3);
    await expect(myList(page, "In progress").getByRole("listitem")).toHaveCount(4);
    await expect(myCard(page).getByRole("button", { name: "Open Tasks", exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-07: My tasks groups read without relying on colour", async ({ browser }) => {
  const { context, page } = await makeBoard(browser, { overdue: 2, week: 3, progress: 4 });
  try {
    await page.addStyleTag({ content: "html { filter: grayscale(1); }" });
    await expect(myHeadings(page)).toHaveCount(3);
    const words = await myHeadings(page).evaluateAll((hs) => hs.map((h) => (h.textContent ?? "").replace(/\s*\d+$/, "")));
    expect(new Set(words).size).toBe(3);
    const svgs: string[] = [];
    for (let i = 0; i < 3; i++) {
      const h = myHeadings(page).nth(i);
      const svg = h.locator("svg");
      await expect(svg).toHaveCount(1);
      svgs.push(await svg.evaluate((el) => el.innerHTML));
      await expect(pillOf(h)).toHaveText(GROUPS[i].count);
      for (const box of [await svg.boundingBox(), await pillOf(h).boundingBox()]) {
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThan(0);
        expect(box!.height).toBeGreaterThan(0);
      }
    }
    expect(new Set(svgs).size, "three different icon shapes").toBe(3);
  } finally {
    await context.close();
  }
});

test("E2E-08: My tasks groups in the dark theme", async ({ browser }) => {
  const { context, page } = await makeBoard(browser, { overdue: 2, week: 3, progress: 4 });
  try {
    const read = async (): Promise<{ texts: string[]; svgs: string[]; colours: string[]; contrasts: number[] }> => {
      const texts = await myHeadings(page).allTextContents();
      const svgs: string[] = [];
      const colours: string[] = [];
      const contrasts: number[] = [];
      for (let i = 0; i < 3; i++) {
        const h = myHeadings(page).nth(i);
        svgs.push(await h.locator("svg").evaluate((el) => el.innerHTML));
        colours.push(await computedOf(labelOf(h), "color"));
        contrasts.push(await contrastOf(labelOf(h)), await contrastOf(pillOf(h)));
      }
      return { texts, svgs, colours, contrasts };
    };
    await expect(myHeadings(page)).toHaveText(GROUPS.map((g) => g.text));
    await expect(myHeadings(page).locator("svg")).toHaveCount(3);
    const light = await read();
    for (const c of light.contrasts) expect(c, "light contrast").toBeGreaterThanOrEqual(4.5);
    await toTheme(page, "dark");
    await expect(myHeadings(page)).toHaveText(GROUPS.map((g) => g.text));
    const first = await read();
    await page.waitForTimeout(500);
    const second = await read();
    for (const r of [first, second]) {
      expect(r.texts.map((t) => t.trim())).toEqual(GROUPS.map((g) => g.text));
      expect(r.svgs).toEqual(light.svgs);
      for (let i = 0; i < 3; i++) expect(r.colours[i]).toBe(await probeColor(page, GROUPS[i].token));
      expect(r.colours).not.toEqual(light.colours);
      for (const c of r.contrasts) expect(c, "dark contrast").toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    await context.close();
  }
});

test("E2E-09 [guard]: unreadable tasks show the error, never groups or zeros", async ({ browser }) => {
  const pattern = "**/api/admin/tasks/";
  const { context, page } = await makeBoard(browser, { overdue: 0, week: 0, progress: 2 }, async (p) => {
    await p.route(pattern, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' })
        : route.continue(),
    );
  });
  try {
    const failed = myCard(page).locator('[role="alert"][data-variant="error"]');
    await expect(failed).toHaveText("Your tasks could not be loaded.");
    await expect(myHeadings(page)).toHaveCount(0);
    await expect(myCard(page).getByText("0", { exact: true })).toHaveCount(0);
    for (const w of ["Overdue", "Due this week", "In progress"]) await expect(myCard(page).getByRole("heading", { name: w })).toHaveCount(0);

    await page.unroute(pattern);
    await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Tasks/ }).click();
    await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Overview/ }).click();
    await expect(overviewHeading(page)).toBeVisible();
    await expect(myHeadings(page)).toHaveCount(3);
  } finally {
    await context.close();
  }
});

test("E2E-10: groups with no task keep their word, icon and a zero pill", async ({ browser }) => {
  const { context, page } = await makeBoard(browser, { overdue: 0, week: 0, progress: 4 });
  try {
    await expect(myHeadings(page)).toHaveText(["Overdue 0", "Due this week 0", "In progress 4"]);
    for (let i = 0; i < 2; i++) {
      const h = myHeadings(page).nth(i);
      await expect(h.locator("svg")).toHaveCount(1);
      await expect(pillOf(h)).toHaveText("0");
    }
    await expect(myList(page, "Overdue").getByRole("listitem")).toHaveCount(0);
    await expect(myList(page, "Due this week").getByRole("listitem")).toHaveCount(0);
    await expect(myList(page, "In progress").getByRole("listitem")).toHaveCount(4);
  } finally {
    await context.close();
  }
});
