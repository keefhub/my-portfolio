import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/bottom-bar/";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const cookieOf = async (claims: Claims): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(claims));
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

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };

async function send(
  request: APIRequestContext,
  cookie: string | null,
  method: string,
  url: string,
  data?: unknown,
  raw?: string,
): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (raw !== undefined) {
    body = raw;
    headers["content-type"] = "application/json";
  } else if (data !== undefined) {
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
  return { status: res.status(), text, json, headers: res.headers() };
}

const codeOf = (reply: Reply): unknown => (reply.json as { error?: unknown } | null)?.error;

test("E2E-01: the owner reads null at first, replaces the whole choice on each save, and every reply is no-store", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const put = (sections: unknown): Promise<Reply> => send(request, owner, "PUT", API, { sections });
  const get = (): Promise<Reply> => send(request, owner, "GET", API);
  const noStore = (r: Reply): void => expect(r.headers["cache-control"] ?? "").toContain("no-store");

  const first = await get();
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ sections: null });
  noStore(first);

  const one = await put(["tasks"]);
  expect(one.status).toBe(200);
  expect(one.json).toEqual({ sections: ["tasks"] });
  noStore(one);

  const four = ["subscriptions", "overview", "tasks", "images"];
  const two = await put(four);
  expect(two.status).toBe(200);
  expect(two.json).toEqual({ sections: four });
  noStore(two);
  const g1 = await get();
  expect(g1.json).toEqual({ sections: four });
  noStore(g1);

  const three = await put(["profile"]);
  expect(three.status).toBe(200);
  expect(three.json).toEqual({ sections: ["profile"] });
  noStore(three);
  const g2 = await get();
  expect(g2.json).toEqual({ sections: ["profile"] });
  noStore(g2);
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["profile"] }]);

  const ids = ["overview", "profile", "experience", "projects", "certifications", "tech-stack", "blog-posts", "images", "knowledge-base", "tasks", "subscriptions"];
  for (const id of ids) {
    const r = await put([id]);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ sections: [id] });
    noStore(r);
  }
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["subscriptions"] }]);
});

test("E2E-02: every bad choice is refused with one code and the saved choice is untouched", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const seeded = await send(request, owner, "PUT", API, { sections: ["tasks", "subscriptions"] });
  expect(seeded.status).toBe(200);
  const SAVED = ["tasks", "subscriptions"];

  const bad: Array<[unknown, string | undefined, string]> = [
    [{ sections: [] }, undefined, "bar-empty"],
    [{ sections: ["overview", "profile", "blog-posts", "images", "tasks"] }, undefined, "bar-too-many"],
    [{ sections: ["nope"] }, undefined, "invalid"],
    [{ sections: ["tasks", "tasks"] }, undefined, "invalid"],
    [{ sections: ["tasks", 5] }, undefined, "invalid"],
    [{ sections: ["Tasks"] }, undefined, "invalid"],
    [{ sections: ["menu"] }, undefined, "invalid"],
    [{ sections: ["a", "b", "c", "d", "e"] }, undefined, "invalid"],
    [{ sections: "tasks" }, undefined, "invalid"],
    [{ sections: null }, undefined, "invalid"],
    [{}, undefined, "invalid"],
    [{ sections: ["tasks"], extra: 1 }, undefined, "invalid"],
    [[], undefined, "invalid"],
    [undefined, "not json", "invalid"],
  ];
  for (const [data, raw, code] of bad) {
    const r = await send(request, owner, "PUT", API, data, raw);
    expect([r.status, codeOf(r)]).toEqual([400, code]);
    const g = await send(request, owner, "GET", API);
    expect(g.json).toEqual({ sections: SAVED });
    expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: SAVED }]);
  }

  for (const method of ["POST", "DELETE", "PATCH"]) {
    const r = await send(request, owner, method, API, { sections: ["tasks"] });
    expect(r.status).toBe(405);
    const g = await send(request, owner, "GET", API);
    expect(g.json).toEqual({ sections: SAVED });
  }
});

test("E2E-03: a stored value is cleaned on read: unknown and repeated ids dropped, cut to 4, nothing usable is null", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const stored: Array<[unknown, unknown]> = [
    [{ sections: ["tasks", "gone-section", "subscriptions", "tasks"] }, ["tasks", "subscriptions"]],
    [{ sections: ["overview", "profile", "experience", "projects", "certifications", "tech-stack"] }, ["overview", "profile", "experience", "projects"]],
    [{ sections: ["gone-section"] }, null],
    [{ sections: "tasks" }, null],
    [{}, null],
    [{ sections: [] }, null],
  ];
  let last: unknown = null;
  for (const [row, expected] of stored) {
    writeDbFile({ admin_bottom_bar: [row] });
    last = row;
    const g = await send(request, owner, "GET", API);
    expect(g.status).toBe(200);
    expect(g.json).toEqual({ sections: expected });
  }
  writeDbFile({ admin_bottom_bar: [last] });
  const p = await send(request, owner, "PUT", API, { sections: ["images"] });
  expect(p.status).toBe(200);
  expect(p.json).toEqual({ sections: ["images"] });
  const g = await send(request, owner, "GET", API);
  expect(g.json).toEqual({ sections: ["images"] });
});

test("E2E-04: only the owner reads or saves the choice; others are refused and the public pages never mention it", async ({ request }) => {
  dbReset();
  const none = { name: "no cookie", cookie: null as string | null, status: 401, code: "not-signed-in" };
  const other = { name: "other account", cookie: await otherCookie(), status: 403, code: "not-allowed" };
  const refuse = async (): Promise<void> => {
    for (const who of [none, other]) {
      for (const method of ["GET", "PUT"]) {
        const r = await send(request, who.cookie, method, API, method === "PUT" ? { sections: ["images"] } : undefined);
        expect([who.name, method, r.status]).toEqual([who.name, method, who.status]);
        expect(r.json).toEqual({ error: who.code });
      }
    }
  };
  await refuse();
  expect(readDbFile()).not.toHaveProperty("admin_bottom_bar");

  const owner = await ownerCookie();
  const saved = await send(request, owner, "PUT", API, { sections: ["tasks"] });
  expect(saved.status).toBe(200);
  await refuse();
  const g = await send(request, owner, "GET", API);
  expect(g.json).toEqual({ sections: ["tasks"] });

  for (const url of ["/", "/blog/"]) {
    const page = await send(request, null, "GET", url);
    expect(page.status).toBe(200);
    for (const word of ["bottom-bar", "Customize bottom bar", "admin_bottom_bar"]) {
      expect(page.text).not.toContain(word);
    }
  }
});

// ---- Browser rows (phone) ----
const PANEL = "/bright-warm-greenhouse/";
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

const barOf = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const pickerOf = (page: Page): Locator => page.getByRole("dialog", { name: "Customize bottom bar" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const barTexts = async (page: Page): Promise<string[]> => (await barOf(page).getByRole("button").allTextContents()).map((t) => t.trim());
const expectBar = async (page: Page, texts: string[]): Promise<void> => {
  await expect.poll(() => barTexts(page)).toEqual(texts);
};
async function openPicker(page: Page): Promise<void> {
  await barOf(page).getByRole("button", { name: "Menu", exact: true }).click();
  await sheetOf(page).getByRole("button", { name: "Customize bottom bar" }).click();
  await expect(pickerOf(page)).toBeVisible();
  await expect(sheetOf(page)).toHaveCount(0);
}
const choiceOf = async (page: Page): Promise<string[]> => {
  const labels = await pickerOf(page)
    .getByRole("list", { name: "Bottom bar sections" })
    .getByRole("button", { name: /^Remove / })
    .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  return labels.map((l) => l.replace(/^Remove /, ""));
};
const expectChoice = async (page: Page, labels: string[]): Promise<void> => {
  await expect.poll(() => choiceOf(page)).toEqual(labels);
};
const pick = (page: Page, name: string): Locator => pickerOf(page).getByRole("button", { name, exact: true });
async function seed(request: APIRequestContext, sections: string[]): Promise<void> {
  const r = await send(request, await ownerCookie(), "PUT", API, { sections });
  expect(r.status).toBe(200);
}
async function removeDefaults(page: Page): Promise<void> {
  for (const l of ["Overview", "Profile", "Posts", "Images"]) await pick(page, `Remove ${l}`).click();
}

test("E2E-05: with no saved choice the bar and the picker show the default four, Menu is never a choice", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await expectBar(page, ["Overview", "Profile", "Posts", "Images", "Menu"]);
  await openPicker(page);
  await expectChoice(page, ["Overview", "Profile", "Posts", "Images"]);
  await expect(pickerOf(page).getByRole("list", { name: "Bottom bar sections" }).getByRole("listitem")).toHaveCount(4);
  expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]')?.getAttribute("aria-label") ?? "")).toBe("Customize bottom bar");
  for (const n of ["Move Overview up", "Move Overview down", "Move Images up", "Move Images down"]) await expect(pick(page, n)).toHaveCount(1);
  await expect(pickerOf(page).getByRole("button", { name: "Remove Menu" })).toHaveCount(0);
  await context.close();
});

test("E2E-06: picking other sections and saving changes the bar without a reload and stores the choice", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await expectBar(page, ["Overview", "Profile", "Posts", "Images", "Menu"]);
  await page.evaluate(() => ((window as unknown as { __keep: number }).__keep = 1));
  await openPicker(page);
  await removeDefaults(page);
  for (const l of ["Tasks", "Subscriptions", "Overview"]) await pick(page, `Add ${l}`).click();
  await pick(page, "Save").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expect(page.getByText("Bottom bar saved")).toBeVisible();
  await expectBar(page, ["Tasks", "Subscriptions", "Overview", "Menu"]);
  expect(await page.evaluate(() => (window as unknown as { __keep: number }).__keep)).toBe(1);
  await expect.poll(() => readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks", "subscriptions", "overview"] }]);
  await context.close();
});

test("E2E-07: a saved choice survives a reload and shows on another device", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks", "subscriptions", "overview"]);
  const want = ["Tasks", "Subscriptions", "Overview", "Menu"];
  const { context, page } = await phone(browser);
  await expectBar(page, want);
  await page.reload();
  await expectBar(page, want);
  const second = await phone(browser);
  await expectBar(second.page, want);
  await second.context.close();
  await context.close();
});

test("E2E-08: saving an empty choice shows the sentence, sends nothing and Close leaves the bar as it was", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await expectBar(page, ["Overview", "Profile", "Posts", "Images", "Menu"]);
  const puts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().includes("/api/admin/bottom-bar/")) puts.push(r.url());
  });
  await openPicker(page);
  await removeDefaults(page);
  await pick(page, "Save").click();
  await expect(pickerOf(page).getByText("Choose at least 1 section for the bar")).toBeVisible();
  await expect(pickerOf(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(puts).toHaveLength(0);
  await pick(page, "Close").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expectBar(page, ["Overview", "Profile", "Posts", "Images", "Menu"]);
  expect(readDbFile()).not.toHaveProperty("admin_bottom_bar");
  await context.close();
});

test("E2E-09: Add buttons and the limit sentence follow the number of picks", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await openPicker(page);
  const adds = pickerOf(page).getByRole("button", { name: /^Add / });
  const limit = pickerOf(page).getByText("The bar holds at most 4 sections");
  await expect(adds).toHaveCount(0);
  await expect(limit).toBeVisible();
  await pick(page, "Remove Images").click();
  await expect(adds).toHaveCount(8);
  expect((await adds.allTextContents()).map((t) => t.trim()).sort()).toEqual(
    ["Add Experience", "Add Projects", "Add Certifications", "Add Tech stack", "Add Images", "Add Knowledge base", "Add Tasks", "Add Subscriptions"].sort(),
  );
  await expect(limit).toHaveCount(0);
  await pick(page, "Add Tasks").click();
  await expect(adds).toHaveCount(0);
  await expect(limit).toBeVisible();
  await context.close();
});

test("E2E-10: Menu is never offered, and a single pick saves a two-button bar", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await openPicker(page);
  await expect(pickerOf(page).getByRole("button", { name: /menu/i })).toHaveCount(0);
  await expect(pickerOf(page).getByText("Menu", { exact: true })).toHaveCount(0);
  await removeDefaults(page);
  await pick(page, "Add Tasks").click();
  await pick(page, "Save").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expectBar(page, ["Tasks", "Menu"]);
  await expect(barOf(page).getByRole("button")).toHaveCount(2);
  await expect.poll(() => readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks"] }]);
  await context.close();
});

test("E2E-11: the Menu sheet still lists every section whatever the bar holds", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks"]);
  const { context, page } = await phone(browser);
  await expectBar(page, ["Tasks", "Menu"]);
  await barOf(page).getByRole("button", { name: "Menu", exact: true }).click();
  const nav = sheetOf(page).getByRole("navigation", { name: "Admin sections" });
  await expect(nav.getByRole("button")).toHaveCount(11);
  for (const l of ["Profile", "Posts", "Images"]) await expect(nav.getByRole("button", { name: l, exact: true })).toHaveCount(1);
  await nav.getByRole("button", { name: "Posts", exact: true }).click();
  await expect(sheetOf(page)).toHaveCount(0);
  await barOf(page).getByRole("button", { name: "Menu", exact: true }).click();
  const again = sheetOf(page).getByRole("navigation", { name: "Admin sections" });
  await expect(again.getByRole("button", { name: "Posts", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(again.getByRole("button", { name: "Tasks", exact: true })).not.toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-12: moving, removing and adding set the order of the saved bar", async ({ browser }) => {
  dbReset();
  const { context, page } = await phone(browser);
  await openPicker(page);
  await pick(page, "Move Profile up").click();
  await expectChoice(page, ["Profile", "Overview", "Posts", "Images"]);
  await pick(page, "Move Images up").click();
  await expectChoice(page, ["Profile", "Overview", "Images", "Posts"]);
  await expect(pick(page, "Move Profile up")).toBeDisabled();
  await expect(pick(page, "Move Posts down")).toBeDisabled();
  await pick(page, "Remove Overview").click();
  await expectChoice(page, ["Profile", "Images", "Posts"]);
  await expect(pick(page, "Add Overview")).toBeVisible();
  await pick(page, "Add Overview").click();
  await expectChoice(page, ["Profile", "Images", "Posts", "Overview"]);
  await expect(pick(page, "Add Overview")).toHaveCount(0);
  await pick(page, "Save").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expectBar(page, ["Profile", "Images", "Posts", "Overview", "Menu"]);
  await expect.poll(() => readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["profile", "images", "blog-posts", "overview"] }]);
  await context.close();
});

test("E2E-13: Close and Escape discard the picks and a reopened picker starts from the shown bar", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["tasks", "subscriptions"]);
  const { context, page } = await phone(browser);
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  await openPicker(page);
  await pick(page, "Remove Tasks").click();
  await pick(page, "Add Overview").click();
  await pick(page, "Close").click();
  await expect(pickerOf(page)).toHaveCount(0);
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  await openPicker(page);
  await expectChoice(page, ["Tasks", "Subscriptions"]);
  await pick(page, "Remove Subscriptions").click();
  await page.keyboard.press("Escape");
  await expect(pickerOf(page)).toHaveCount(0);
  await expect(barOf(page).getByRole("button", { name: "Menu", exact: true })).toBeFocused();
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["tasks", "subscriptions"] }]);
  await context.close();
});

test("E2E-14: unknown and repeated stored ids are dropped; nothing usable falls back to the default", async ({ browser }) => {
  dbReset();
  writeDbFile({ admin_bottom_bar: [{ sections: ["tasks", "gone-section", "subscriptions", "tasks"] }] });
  const { context, page } = await phone(browser);
  await expectBar(page, ["Tasks", "Subscriptions", "Menu"]);
  writeDbFile({ admin_bottom_bar: [{ sections: ["gone-section"] }] });
  await page.reload();
  await expectBar(page, ["Overview", "Profile", "Posts", "Images", "Menu"]);
  await context.close();
});

test("E2E-15: a five-button bar and the picker fit 375 px in the light and the dark theme", async ({ browser, request }) => {
  dbReset();
  await seed(request, ["knowledge-base", "subscriptions", "certifications", "tech-stack"]);
  const { context, page } = await phone(browser);
  const check = async (): Promise<void> => {
    await expectBar(page, ["Knowledge base", "Subscriptions", "Certifications", "Tech stack", "Menu"]);
    await expect(barOf(page).getByRole("button")).toHaveCount(5);
    const boxes = await barOf(page)
      .getByRole("button")
      .evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().left, e.getBoundingClientRect().right]));
    for (const [l, r] of boxes) {
      expect(l).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(375);
    }
    const noSideways = (): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await noSideways()).toBe(true);
    await openPicker(page);
    expect(await pickerOf(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await noSideways()).toBe(true);
    await pick(page, "Close").click();
    await expect(pickerOf(page)).toHaveCount(0);
  };
  await check();
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await check();
  await context.close();
});

test("E2E-16 [guard]: the desktop side menu lists the 11 sections and has no Customize bottom bar button", async ({ browser }) => {
  dbReset();
  const { context, page } = await openAs(browser, 1280, 800);
  const nav = page.getByRole("navigation", { name: "Admin sections" }).filter({ visible: true });
  await expect(nav.getByRole("button")).toHaveCount(11);
  await expect(page.getByRole("button", { name: "Customize bottom bar" })).toHaveCount(0);
  await context.close();
});
