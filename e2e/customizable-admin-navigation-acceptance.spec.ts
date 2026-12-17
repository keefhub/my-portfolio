import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for docs/requirements/customizable-admin-navigation-intent.md. Every test goes through the
// running app (the built site served by `next start` and the stand-in database of playwright.config.ts).
// Helpers are file-local copies of the ones in the slices' own specs.
//
// Intent lines (numbered in order):
//   5.1 owner-only read and change          5.2 public site unchanged, nothing published
//   5.3 every section reachable             5.4 counts and highlight kept
//   5.5 1 to 4 sections, Menu last          5.6 unreadable shows default, failed save changes nothing and says so
//   5.7 no new dependency, setting or outside service
//   6.1 desktop headings        6.2 sheet headings        6.3 default bar          6.4 pick, order, save
//   6.5 reload and other browser 6.6 zero or five refused 6.7 unreadable / failed save
//   6.8 route refused without sign-in, public unchanged   6.9 counts and highlight after regrouping

test.describe.configure({ mode: "default" });
test.setTimeout(120000);

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/bottom-bar/";
const PUBLISH = "/api/admin/publish/";
const PUBLISH_STATUS = "/api/admin/publish/status/";
const PUBLIC_URLS = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
const BREAK_KEY = "adminBottomBarUnreachable";
const DEFAULT_BAR = ["Overview", "Profile", "Posts", "Images", "Menu"];
const NOT_SAVED = "The bottom bar was not saved. It stays as it was.";
const SITE = ["Overview", "Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images"];
const PERSONAL = ["Knowledge base", "Tasks", "Subscriptions"];

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });
async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  writeDbFile({ ...readDbFile(), [key]: true });
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}

test.beforeEach(() => {
  dbReset();
});
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) dbUnsetFlag(BREAK_KEY);
});

type Reply = { status: number; text: string; json: unknown };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (data !== undefined) {
    body = JSON.stringify(data);
    headers["content-type"] = "application/json";
  }
  const res = await request.fetch(url, { method, headers, data: body, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}
async function seed(request: APIRequestContext, sections: string[]): Promise<void> {
  expect((await send(request, await ownerCookie(), "PUT", API, { sections })).status).toBe(200);
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function openAs(browser: Browser, width: number, height: number): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  return { context, page };
}
const phone = (browser: Browser): Promise<{ context: BrowserContext; page: Page }> => openAs(browser, 375, 812);
const desktop = (browser: Browser): Promise<{ context: BrowserContext; page: Page }> => openAs(browser, 1280, 800);

const barOf = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const pickerOf = (page: Page): Locator => page.getByRole("dialog", { name: "Customize bottom bar" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const sideMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" }).filter({ visible: true });
const barTexts = async (page: Page): Promise<string[]> => (await barOf(page).getByRole("button").allTextContents()).map((t) => t.trim());
const expectBar = async (page: Page, texts: string[]): Promise<void> => {
  await expect.poll(() => barTexts(page)).toEqual(texts);
};
async function openSheet(page: Page): Promise<void> {
  await barOf(page).getByRole("button", { name: "Menu", exact: true }).click();
  await expect(sheetOf(page)).toBeVisible();
}
async function openPicker(page: Page): Promise<void> {
  await openSheet(page);
  await sheetOf(page).getByRole("button", { name: "Customize bottom bar" }).click();
  await expect(pickerOf(page)).toBeVisible();
}
const pick = (page: Page, name: string): Locator => pickerOf(page).getByRole("button", { name, exact: true });
const choiceOf = async (page: Page): Promise<string[]> => {
  const labels = await pickerOf(page)
    .getByRole("list", { name: "Bottom bar sections" })
    .getByRole("button", { name: /^Remove / })
    .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  return labels.map((l) => l.replace(/^Remove /, ""));
};
async function removeDefaults(page: Page): Promise<void> {
  for (const l of ["Overview", "Profile", "Posts", "Images"]) await pick(page, `Remove ${l}`).click();
}
const headingsOf = (menu: Locator): Promise<string[]> => menu.getByRole("heading", { level: 2 }).evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
const buttonsOf = (list: Locator): Promise<string[]> => list.getByRole("button").evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\d+$|–$/, "").trim()));
async function expectGroups(menu: Locator): Promise<void> {
  await expect.poll(() => headingsOf(menu)).toEqual(["Site content", "Personal"]);
  await expect.poll(() => buttonsOf(menu.getByRole("list", { name: "Site content" }))).toEqual(SITE);
  await expect.poll(() => buttonsOf(menu.getByRole("list", { name: "Personal" }))).toEqual(PERSONAL);
  const a = await menu.getByRole("heading", { level: 2, name: "Site content" }).boundingBox();
  const b = await menu.getByRole("heading", { level: 2, name: "Personal" }).boundingBox();
  expect(a && b && a.y < b.y).toBeTruthy();
}

test("E2E-ACC-01: on a desktop the side menu shows Site content and Personal with their sections in order (§6.1)", async ({ browser }) => {
  const { context, page } = await desktop(browser);
  await expectGroups(sideMenu(page));
  await context.close();
});

test("E2E-ACC-02: on a phone the Menu sheet shows the same two headings and sections (§6.2)", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await openSheet(page);
  await expectGroups(sheetOf(page).getByRole("navigation", { name: "Admin sections" }));
  await context.close();
});

test("E2E-ACC-03: with no saved choice the bottom bar shows Overview, Profile, Posts, Images and Menu (§6.3)", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await expectBar(page, DEFAULT_BAR);
  expect(readDbFile()).not.toHaveProperty("admin_bottom_bar");
  await context.close();
});

test("E2E-ACC-04: the owner picks sections and their order on a phone, saves, and the bar shows exactly those then Menu (§6.4)", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await expectBar(page, DEFAULT_BAR);
  await openPicker(page);
  await removeDefaults(page);
  for (const l of ["Tasks", "Subscriptions", "Knowledge base"]) await pick(page, `Add ${l}`).click();
  await pick(page, "Move Knowledge base up").click();
  await pick(page, "Save").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expectBar(page, ["Tasks", "Knowledge base", "Subscriptions", "Menu"]);
  await context.close();
});

test("E2E-ACC-05: a saved choice shows after a reload and in another browser (§6.5)", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await openPicker(page);
  await removeDefaults(page);
  await pick(page, "Add Tasks").click();
  await pick(page, "Add Images").click();
  await pick(page, "Save").click();
  await expect(pickerOf(page)).toHaveCount(0);
  const want = ["Tasks", "Images", "Menu"];
  await expectBar(page, want);
  await page.reload();
  await expectBar(page, want);
  const second = await phone(browser);
  await expectBar(second.page, want);
  await second.context.close();
  await context.close();
});

test("E2E-ACC-06: the owner cannot save zero or more than four sections, in the picker or the route (§6.6)", async ({ browser, request }) => {
  const { context, page } = await phone(browser);
  const puts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().includes(API)) puts.push(r.url());
  });
  await expectBar(page, DEFAULT_BAR);
  await openPicker(page);
  await expect(pickerOf(page).getByRole("button", { name: /^Add / })).toHaveCount(0);
  await expect(pickerOf(page).getByText("The bar holds at most 4 sections")).toBeVisible();
  await removeDefaults(page);
  await pick(page, "Save").click();
  await expect(pickerOf(page).getByText("Choose at least 1 section for the bar")).toBeVisible();
  await page.waitForTimeout(400);
  expect(puts).toHaveLength(0);
  await pick(page, "Close").click();
  await expectBar(page, DEFAULT_BAR);
  const owner = await ownerCookie();
  const five = await send(request, owner, "PUT", API, { sections: ["overview", "profile", "blog-posts", "images", "tasks"] });
  const none = await send(request, owner, "PUT", API, { sections: [] });
  expect([five.status, none.status]).toEqual([400, 400]);
  expect(readDbFile()).not.toHaveProperty("admin_bottom_bar");
  await page.reload();
  await expectBar(page, DEFAULT_BAR);
  await context.close();
});

test("E2E-ACC-07: when the saved choice cannot be read the bar shows the default; when a save fails the panel says so and the bar is unchanged (§6.7)", async ({ browser, request }) => {
  await seed(request, ["tasks", "subscriptions"]);
  dbSetFlag(BREAK_KEY);
  const first = await phone(browser);
  await expectBar(first.page, DEFAULT_BAR);
  await first.context.close();
  dbUnsetFlag(BREAK_KEY);
  const { context, page } = await phone(browser);
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  await openPicker(page);
  await pick(page, "Remove Tasks").click();
  await pick(page, "Add Images").click();
  dbSetFlag(BREAK_KEY);
  await pick(page, "Save").click();
  await expect(pickerOf(page).getByRole("alert")).toHaveText(NOT_SAVED);
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  dbUnsetFlag(BREAK_KEY);
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks", "subscriptions"] }]);
  await context.close();
});

test("E2E-ACC-08: a request to the bar route without the owner's sign-in is refused and the public pages are unchanged (§6.8)", async ({ request }) => {
  const before: Record<string, string> = {};
  // Let each public page settle first: earlier specs can leave a kept page mid-revalidation,
  // so request it until two consecutive responses match, then take that as the "before" copy.
  for (const url of PUBLIC_URLS) {
    let prev = (await send(request, null, "GET", url)).text;
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 400));
      const next = (await send(request, null, "GET", url)).text;
      if (next === prev) break;
      prev = next;
    }
    before[url] = prev;
  }
  for (const method of ["GET", "PUT"]) {
    const r = await send(request, null, method, API, method === "PUT" ? { sections: ["tasks"] } : undefined);
    expect([method, r.status]).toEqual([method, 401]);
  }
  await seed(request, ["tasks"]);
  for (const url of PUBLIC_URLS) {
    const r = await send(request, null, "GET", url);
    expect([url, r.status]).toEqual([url, 200]);
    expect([url, r.text]).toEqual([url, before[url]]);
  }
});

test("E2E-ACC-09: the side menu keeps its counts and current-section highlight after the regrouping (§6.9, §5.4)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  for (const [i, title] of ["Role A", "Role B"].entries()) {
    const r = await send(request, owner, "POST", "/api/admin/experience/", {
      position: i,
      content: { year: "2020", title, company: "Acme", duration: "1 year", description: "Did the work", details: [] },
    });
    expect(r.status).toBe(200);
  }
  const { context, page } = await desktop(browser);
  const menu = sideMenu(page);
  await expect(menu.getByRole("list", { name: "Site content" }).getByRole("button", { name: "Experience", exact: true })).toHaveAccessibleDescription("2");
  await menu.getByRole("list", { name: "Personal" }).getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(menu.getByRole("button", { name: "Tasks", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(menu.locator("button[aria-current]")).toHaveCount(1);
  await expect(menu.getByRole("list", { name: "Site content" }).getByRole("button", { name: "Experience", exact: true })).toHaveAccessibleDescription("2");
  await context.close();
});

test("E2E-ACC-10: anyone but the signed-in owner is refused when reading or changing the bar choice, and the stored choice is untouched (§5.1)", async ({ request }) => {
  await seed(request, ["tasks"]);
  const who: Array<[string, string | null, number]> = [
    ["no cookie", null, 401],
    ["other account", await otherCookie(), 403],
  ];
  for (const [name, cookie, status] of who) {
    for (const method of ["GET", "PUT"]) {
      const r = await send(request, cookie, method, API, method === "PUT" ? { sections: ["images"] } : undefined);
      expect([name, method, r.status]).toEqual([name, method, status]);
      expect(r.text).not.toContain("tasks");
    }
  }
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks"] }]);
  for (const url of ["/", "/blog/"]) {
    const page = await send(request, null, "GET", url);
    expect(page.text).not.toContain("admin_bottom_bar");
    expect(page.text).not.toContain("Customize bottom bar");
  }
});

test("E2E-ACC-11: saving a bar choice and pressing Publish leaves the public site unchanged and nothing to publish (§5.2)", async ({ request }) => {
  const owner = await ownerCookie();
  const snapshot = async (): Promise<Record<string, string>> => {
    const out: Record<string, string> = {};
    for (const url of PUBLIC_URLS) {
      const r = await send(request, null, "GET", url);
      expect([url, r.status]).toEqual([url, 200]);
      out[url] = r.text;
    }
    return out;
  };
  const before = await snapshot();
  const statusBefore = await send(request, owner, "GET", PUBLISH_STATUS);
  await seed(request, ["knowledge-base", "tasks"]);
  const statusAfter = await send(request, owner, "GET", PUBLISH_STATUS);
  expect((statusAfter.json as { changes: unknown[] }).changes).toEqual((statusBefore.json as { changes: unknown[] }).changes);
  expect(statusAfter.text).not.toMatch(/bottom|knowledge-base/i);
  expect(await snapshot()).toEqual(before);
  expect((await send(request, owner, "POST", PUBLISH)).status).toBe(200);
  const published = await snapshot();
  for (const url of PUBLIC_URLS) expect(published[url]).not.toMatch(/bottom.bar|admin_bottom_bar/i);
  for (const key of Object.keys(readDbFile())) expect(key).not.toMatch(/version|history/);
});

test("E2E-ACC-12: whatever is on the bar, every section is still reachable from the side menu and the Menu sheet (§5.3)", async ({ browser, request }) => {
  await seed(request, ["tasks"]);
  const all = [...SITE, ...PERSONAL];
  const { context, page } = await phone(browser);
  await expectBar(page, ["Tasks", "Menu"]);
  await openSheet(page);
  const nav = sheetOf(page).getByRole("navigation", { name: "Admin sections" });
  await expect.poll(() => buttonsOf(nav)).toEqual(all);
  await nav.getByRole("button", { name: "Images", exact: true }).click();
  await expect(sheetOf(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Images", exact: true }).first()).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => buttonsOf(sideMenu(page))).toEqual(all);
  await sideMenu(page).getByRole("button", { name: "Subscriptions", exact: true }).click();
  await expect(sideMenu(page).getByRole("button", { name: "Subscriptions", exact: true })).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-ACC-13: with a custom bar the Menu sheet keeps its entry counts and current-section highlight (§5.4)", async ({ browser, request }) => {
  await seed(request, ["tasks", "subscriptions"]);
  const owner = await ownerCookie();
  for (const [i, category] of ["Languages", "Tools"].entries()) {
    const r = await send(request, owner, "POST", "/api/admin/tech-stack/", {
      position: i,
      content: { category, tools: [{ name: "Item", icon: "/icons/item.svg" }] },
    });
    expect(r.status).toBe(200);
  }
  const { context, page } = await phone(browser);
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  await barOf(page).getByRole("button", { name: "Tasks", exact: true }).click();
  await openSheet(page);
  const nav = sheetOf(page).getByRole("navigation", { name: "Admin sections" });
  await expect(nav.getByRole("button", { name: "Tech stack", exact: true })).toHaveAccessibleDescription("2");
  await expect(nav.getByRole("button", { name: "Tasks", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.locator("button[aria-current]")).toHaveCount(1);
  await context.close();
});

test("E2E-ACC-14: the bar never has fewer than 1 or more than 4 sections besides Menu, and Menu is always last (§5.5)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  const tooMany = ["overview", "profile", "experience", "projects", "certifications"];
  for (const sections of [[], tooMany, ["menu"], ["tasks", "menu"]]) {
    expect((await send(request, owner, "PUT", API, { sections })).status).toBe(400);
  }
  expect(readDbFile()).not.toHaveProperty("admin_bottom_bar");
  writeDbFile({ admin_bottom_bar: [{ sections: tooMany }] });
  const a = await phone(browser);
  await expectBar(a.page, ["Overview", "Profile", "Experience", "Projects", "Menu"]);
  await a.context.close();
  await seed(request, ["images"]);
  const b = await phone(browser);
  await expectBar(b.page, ["Images", "Menu"]);
  await expect(barOf(b.page).getByRole("button")).toHaveCount(2);
  await openPicker(b.page);
  await expect(pickerOf(b.page).getByRole("button", { name: /menu/i })).toHaveCount(0);
  await b.context.close();
});

test("E2E-ACC-15: an unreadable or unusable stored choice shows the default bar and is not overwritten (§5.6)", async ({ browser }) => {
  writeDbFile({ admin_bottom_bar: [{ sections: ["nope", "also-nope"] }] });
  const { context, page } = await phone(browser);
  await expectBar(page, DEFAULT_BAR);
  await openPicker(page);
  expect(await choiceOf(page)).toEqual(["Overview", "Profile", "Posts", "Images"]);
  await pick(page, "Close").click();
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["nope", "also-nope"] }]);
  dbSetFlag(BREAK_KEY);
  await page.reload();
  await expectBar(page, DEFAULT_BAR);
  await expect(page.getByText("Application error")).toHaveCount(0);
  await context.close();
});

test("E2E-ACC-16: a save that fails changes nothing, says so, and keeps the picks to try again (§5.6)", async ({ browser, request }) => {
  await seed(request, ["tasks"]);
  const { context, page } = await phone(browser);
  await expectBar(page, ["Tasks", "Menu"]);
  await openPicker(page);
  await pick(page, "Add Images").click();
  dbSetFlag(BREAK_KEY);
  await pick(page, "Save").click();
  await expect(pickerOf(page).getByRole("alert")).toHaveText(NOT_SAVED);
  await expect(page.getByText("Bottom bar saved")).toHaveCount(0);
  await expect.poll(() => choiceOf(page)).toEqual(["Tasks", "Images"]);
  await expectBar(page, ["Tasks", "Menu"]);
  dbUnsetFlag(BREAK_KEY);
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks"] }]);
  await pick(page, "Save").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expectBar(page, ["Tasks", "Images", "Menu"]);
  await context.close();
});

test("E2E-ACC-17: no dependency, setting, workflow or outside service was added by this goal (§5.7)", async () => {
  const sinceSpec = spawnSync("git", ["log", "--format=%H", "--grep=^docs(group-admin-menu-sections): add the spec"], { encoding: "utf8" }).stdout.trim().split("\n")[0];
  expect(sinceSpec).not.toBe("");
  const changed = spawnSync("git", ["diff", "--name-only", `${sinceSpec}^`, "HEAD", "--", "package.json", "package-lock.json", ".github", "vercel.json", "docs/approved-dependencies.json"], { encoding: "utf8" }).stdout.trim();
  expect(changed).toBe("");
  const files = spawnSync("git", ["ls-files", "src/lib/server", "src/app/api/admin/bottom-bar"], { encoding: "utf8" }).stdout.split("\n").filter((f) => /bottomBar|bottom-bar/.test(f));
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    expect(text, f).not.toMatch(/process\.env/);
    expect(text, f).not.toMatch(/\bfetch\(|https?:\/\//);
  }
});
