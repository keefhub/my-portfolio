import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import fs from "node:fs";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "default" });
test.setTimeout(120000);

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerCookie(): Promise<{ name: string; value: string }> {
  const value = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return { name: SESSION_COOKIE, value };
}

async function open(browser: Browser, width: number, signedIn: boolean, url = PANEL): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 900 }, colorScheme: "light" });
  if (signedIn) {
    const c = await ownerCookie();
    await context.addCookies([{ ...c, url: base }]);
  }
  const page = await context.newPage();
  await page.goto(url);
  return { context, page };
}

const computed = (l: Locator, p: string): Promise<string> => l.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), p);
const probe = (page: Page, property: "backgroundColor" | "color", token: string): Promise<string> =>
  page.evaluate(
    ([prop, value]) => {
      const div = document.createElement("div");
      (div.style as unknown as Record<string, string>)[prop] = value;
      document.body.appendChild(div);
      const c = (getComputedStyle(div) as unknown as Record<string, string>)[prop];
      div.remove();
      return c;
    },
    [property, "var(" + token + ")"] as const,
  );

const pageTitles = (page: Page): Locator => page.locator("[data-admin-root] h2:not(nav h2)");

test("E2E-01: every screen has one page title at 26px / 650", async ({ browser }) => {
  const { context, page } = await open(browser, 1440, true);
  const shell = page.locator("[data-admin-shell]");
  await expect(shell).toHaveCount(1);
  expect(await computed(shell, "font-size")).toBe("16px");
  expect(await computed(shell, "font-weight")).toBe("400");
  const nav = page.getByRole("navigation", { name: "Admin sections" });
  for (const label of ["Overview", "Tasks", "Subscriptions", "Knowledge base", "Experience"]) {
    await nav.getByRole("button", { name: new RegExp("^" + label) }).first().click();
    const title = pageTitles(page).filter({ hasText: new RegExp("^" + label + "$") });
    await expect(title, label).toHaveCount(1);
    await expect(pageTitles(page), label).toHaveCount(1);
    expect(await computed(title, "font-size"), label).toBe("26px");
    expect(await computed(title, "font-weight"), label).toBe("650");
  }
  await context.close();
});

test("E2E-02: card title and group heading follow the scale", async ({ browser }) => {
  const base = baseUrlOf();
  const c = await ownerCookie();
  const cookie = `${c.name}=${c.value}`;
  const cols = await fetch(base + "/api/admin/tasks/columns/", { headers: { cookie } });
  const columnId = ((await cols.json()) as { columns: { id: string }[] }).columns[0].id;
  const made = await fetch(base + "/api/admin/tasks/", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ columnId, title: "Scale task", description: "", priority: "medium", dueDate: "2000-01-01" }),
  });
  expect(made.status).toBe(200);
  const { context, page } = await open(browser, 1440, true);
  const h3 = page.getByRole("heading", { level: 3, name: "My tasks", exact: true });
  await expect(h3).toBeVisible();
  const card = h3.locator("xpath=ancestor::*[.//h4][1]");
  const h4 = card.locator("h4").first();
  await expect(h4).toBeVisible();
  expect(await computed(h3, "font-size")).toBe("17px");
  expect(await computed(h3, "font-weight")).toBe("600");
  expect(await computed(h4, "font-size")).toBe("15px");
  expect(await computed(h4, "font-weight")).toBe("600");
  await context.close();
});

test("E2E-03: Publish is the one ink button in the top bar", async ({ browser }) => {
  const { context, page } = await open(browser, 1440, true);
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    const header = page.locator("[data-admin-root] header").first();
    const ink = await probe(page, "backgroundColor", "--foreground");
    const publish = header.getByRole("button", { name: "Publish", exact: true });
    expect(await computed(publish, "background-color"), theme).toBe(ink);
    expect(await computed(publish, "color"), theme).toBe(await probe(page, "color", "--background"));
    const buttons = header.getByRole("button");
    const n = await buttons.count();
    for (let i = 0; i < n; i++) {
      const b = buttons.nth(i);
      if ((await b.textContent())?.trim() === "Publish") continue;
      expect(await computed(b, "background-color"), theme).not.toBe(ink);
    }
    const toggle = header.getByRole("button", { name: /^Switch to (light|dark) mode$/ });
    expect(await computed(toggle, "background-color"), theme).toBe("rgba(0, 0, 0, 0)");
    expect(await computed(toggle, "border-top-width"), theme).toBe("0px");
  }
  await context.close();
});

test("E2E-04: secondary buttons are not ink and focus shows a ring", async ({ browser }) => {
  const { context, page } = await open(browser, 1440, true);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Tasks/ }).click();
  const rename = page.getByRole("button", { name: "Rename", exact: true }).first();
  await expect(rename).toBeVisible();
  const ink = await probe(page, "backgroundColor", "--foreground");
  expect(await computed(rename, "background-color")).not.toBe(ink);
  await rename.click();
  const cancel = page.getByRole("button", { name: "Cancel", exact: true }).first();
  await expect(cancel).toBeVisible();
  expect(await computed(cancel, "background-color")).not.toBe(ink);
  const ringOf = async (l: Locator): Promise<void> => {
    await l.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(l).toBeFocused();
    expect(await computed(l, "outline-style")).toBe("solid");
    expect(parseFloat(await computed(l, "outline-width"))).toBeGreaterThanOrEqual(2);
    expect(await computed(l, "outline-color")).toBe(await probe(page, "color", "--accent-primary"));
    expect(await computed(l, "outline-offset")).toBe("2px");
  };
  await ringOf(cancel);
  await ringOf(page.getByRole("button", { name: "Publish", exact: true }));
  await ringOf(page.getByRole("button", { name: /^Switch to (light|dark) mode$/ }));
  await context.close();
});

test("E2E-11 [guard]: the sign-in card keeps its look", async ({ browser }) => {
  for (const url of [PANEL, PANEL + "?error=AccessDenied"]) {
    const { context, page } = await open(browser, 1440, false, url);
    await expect(page.locator("main[data-admin-root]")).toHaveCount(1);
    await expect(page.locator("[data-admin-shell]")).toHaveCount(0);
    const btn = page.getByRole("button", { name: "Sign in with Google", exact: true });
    expect(await computed(btn, "background-color")).toBe(await probe(page, "backgroundColor", "--surface-alt"));
    if (url.includes("error")) {
      const msg = page.getByRole("alert").filter({ hasText: "Sign-in was not completed." });
      await expect(msg).toBeVisible();
      expect(await computed(msg, "color")).toBe(await probe(page, "color", "--accent-secondary-ink"));
    }
    await context.close();
  }
});

test("E2E-12 [guard]: public pages carry no admin styling", async ({ browser }) => {
  for (const url of ["/", "/blog/"]) {
    const { context, page } = await open(browser, 1440, false, url);
    await expect(page.locator("body")).toBeVisible();
    await expect(page.locator("[data-admin-shell]")).toHaveCount(0);
    const tokens = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return ["--status-danger", "--status-warning", "--status-success"].map((t) => s.getPropertyValue(t).trim());
    });
    expect(tokens).toEqual(["", "", ""]);
    const big = await page.evaluate(
      () =>
        [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter((h) => {
          const s = getComputedStyle(h);
          return s.fontSize === "26px" && s.fontWeight === "650";
        }).length,
    );
    expect(big).toBe(0);
    await context.close();
  }
});

test("E2E-19 [guard]: menu group headings keep 13px / 600 on a phone", async ({ browser }) => {
  const { context, page } = await open(browser, 375, true);
  await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "All sections" });
  await expect(sheet).toBeVisible();
  const heads = sheet.getByRole("navigation", { name: "Admin sections" }).locator("h2");
  const n = await heads.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    expect(await computed(heads.nth(i), "font-size")).toBe("13px");
    expect(await computed(heads.nth(i), "font-weight")).toBe("600");
  }
  await context.close();
});

const SAVE_FAILED = "The profile could not be saved. Try again, and check that you are signed in as the owner.";

async function openProfileWithFailingSave(
  browser: Browser,
  width: number,
  theme: "light" | "dark",
): Promise<{ context: BrowserContext; page: Page; puts: () => number }> {
  const { context, page } = await open(browser, width, true);
  let puts = 0;
  await page.route("**/api/admin/profile/**", async (route) => {
    if (route.request().method() === "PUT") {
      puts += 1;
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else await route.continue();
  });
  await toTheme(page, theme);
  if (width < 700) {
    await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "All sections" });
    await sheet.getByRole("button", { name: /^Profile/ }).first().click();
  } else {
    await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Profile/ }).first().click();
  }
  await expect(page.getByLabel("Headline", { exact: true })).toBeVisible();
  return { context, page, puts: () => puts };
}

async function fillValidProfile(page: Page, headline: string): Promise<void> {
  await page.getByLabel("Name", { exact: true }).fill("Keith Lim");
  await page.getByLabel("Headline", { exact: true }).fill(headline);
  const paragraph = page.getByLabel("About paragraph 1", { exact: true });
  if ((await paragraph.count()) === 0) await page.getByRole("button", { name: "Add paragraph", exact: true }).click();
  await paragraph.fill("First paragraph.");
}

const alertOf = (page: Page): Locator => page.locator('[role="alert"][data-variant="error"]').filter({ hasText: SAVE_FAILED });

function luminance(rgb: string): number {
  const m = rgb.match(/[\d.]+/g)!.map(Number);
  const unit = rgb.startsWith("color(");
  const ch = m.slice(0, 3).map((v) => {
    const s = unit ? v : v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

async function expectErrorLook(page: Page, a: Locator, label: string): Promise<{ color: string }> {
  const color = await computed(a, "color");
  const bg = await computed(a, "background-color");
  expect(color, label + " colour").toBe(await probe(page, "color", "--status-danger"));
  const expectedBg = await page.evaluate(() => {
    const div = document.createElement("div");
    div.style.backgroundColor = "color-mix(in srgb, var(--status-danger) 8%, var(--surface))";
    document.body.appendChild(div);
    const c = getComputedStyle(div).backgroundColor;
    div.remove();
    return c;
  });
  expect(bg, label + " background").toBe(expectedBg);
  expect(await computed(a, "border-left-width"), label).toBe("3px");
  expect(await computed(a, "border-left-style"), label).toBe("solid");
  expect(await computed(a, "border-left-color"), label).toBe(await probe(page, "color", "--status-danger"));
  expect(contrast(color, bg), label + " contrast").toBeGreaterThanOrEqual(4.5);
  return { color };
}

const publishFailure = (page: Page): Locator => page.locator('[data-admin-root] header [role="alert"]');

async function expectPublishFailureLook(page: Page, label: string): Promise<void> {
  await page.route("**/api/admin/publish/", (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) }),
  );
  await page.locator("[data-admin-root] header").first().getByRole("button", { name: "Publish", exact: true }).click();
  const failed = publishFailure(page);
  await expect(failed, label + " publish failure").toBeVisible();
  expect(await computed(failed, "color"), label + " publish colour").toBe(await probe(page, "color", "--status-danger"));
}

const opaqueBackground = (l: Locator): Promise<string> =>
  l.evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      const m = bg.match(/[\d.]+/g);
      if (m && (m.length < 4 || Number(m[3]) >= 0.99)) return bg;
    }
    return "rgb(255, 255, 255)";
  });

test("E2E-08: a failed Publish is a status label with an icon, in both themes", async ({ browser }) => {
  const { context, page } = await open(browser, 1440, true);
  await page.route("**/api/admin/publish/", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) }),
  );
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await page.locator("[data-admin-root] header").first().getByRole("button", { name: "Publish", exact: true }).click();
    const failed = publishFailure(page);
    await expect(failed, theme).toBeVisible();
    await expect(failed, theme).toContainText("The site could not be published");
    await expect(failed, theme).toHaveAttribute("data-tone", "danger");
    await expect(failed.locator("svg"), theme).toBeVisible();
    const color = await computed(failed, "color");
    expect(contrast(color, await opaqueBackground(failed)), theme + " contrast").toBeGreaterThanOrEqual(4.5);
  }
  await context.close();
});

test("E2E-09 [guard]: a successful Publish stays plain muted text", async ({ browser }) => {
  const { context, page } = await open(browser, 1440, true);
  await page.route("**/api/admin/publish/", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ published: true }) }),
  );
  await page.locator("[data-admin-root] header").first().getByRole("button", { name: "Publish", exact: true }).click();
  const done = page.locator('[data-admin-root] [role="status"]').filter({ hasText: "Published." });
  await expect(done).toBeVisible();
  expect(await computed(done, "color")).toBe(await probe(page, "color", "--muted"));
  expect(await computed(done, "color")).not.toBe(await probe(page, "color", "--status-danger"));
  await expect(publishFailure(page)).toHaveCount(0);
  await expect(done.locator("svg")).toHaveCount(0);
  await context.close();
});

test("E2E-05: an error message in the light theme", async ({ browser }) => {
  const { context, page } = await openProfileWithFailingSave(browser, 1440, "light");
  await fillValidProfile(page, "Changed headline");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  const a = alertOf(page);
  await expect(a).toHaveText(SAVE_FAILED);
  await expectErrorLook(page, a, "light");
  await expectPublishFailureLook(page, "light");
  await context.close();
});

test("E2E-06: the same error in the dark theme", async ({ browser }) => {
  const light = await openProfileWithFailingSave(browser, 1440, "light");
  await fillValidProfile(light.page, "Changed headline");
  await light.page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(alertOf(light.page)).toHaveText(SAVE_FAILED);
  const lightColor = await computed(alertOf(light.page), "color");
  await light.context.close();

  const { context, page } = await openProfileWithFailingSave(browser, 1440, "dark");
  await fillValidProfile(page, "Changed headline");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  const a = alertOf(page);
  await expect(a).toHaveText(SAVE_FAILED);
  const { color } = await expectErrorLook(page, a, "dark");
  expect(color).not.toBe(lightColor);
  await expectPublishFailureLook(page, "dark");
  await context.close();
});

test("E2E-07: the error follows a theme switch at once and later", async ({ browser }) => {
  const { context, page } = await openProfileWithFailingSave(browser, 1440, "light");
  await fillValidProfile(page, "Changed headline");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  const a = alertOf(page);
  await expect(a).toHaveText(SAVE_FAILED);
  await expectErrorLook(page, a, "light");
  await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expectErrorLook(page, a, "dark at once");
  await page.waitForTimeout(500);
  await expectErrorLook(page, a, "dark later");
  await expectPublishFailureLook(page, "dark after switch");
  await context.close();
});

test("E2E-10: typed text survives a failed save", async ({ browser }) => {
  const { context, page, puts } = await openProfileWithFailingSave(browser, 1440, "light");
  await fillValidProfile(page, "Builder of calm software");
  const save = page.getByRole("button", { name: "Save profile", exact: true });
  await save.click();
  const a = alertOf(page);
  await expect(a).toBeVisible();
  expect(await computed(a, "border-left-width")).toBe("3px");
  await expect(page.getByLabel("Headline", { exact: true })).toHaveValue("Builder of calm software");
  await expect(save).toBeEnabled();
  await expectPublishFailureLook(page, "light");
  await expect(page.getByLabel("Headline", { exact: true })).toHaveValue("Builder of calm software");
  const before = puts();
  await save.click();
  await expect.poll(puts).toBeGreaterThan(before);
  await context.close();
});

test("E2E-18: a long error stays inside a phone screen", async ({ browser }) => {
  const { context, page } = await openProfileWithFailingSave(browser, 375, "light");
  await fillValidProfile(page, "x".repeat(120));
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  const a = alertOf(page);
  await expect(a).toBeVisible();
  const [sw, cw] = await a.evaluate((el) => [el.scrollWidth, el.clientWidth]);
  expect(sw).toBeLessThanOrEqual(cw);
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
  await expectPublishFailureLook(page, "phone");
  const failed = publishFailure(page);
  const [fw, fc] = await failed.evaluate((el) => [el.scrollWidth, el.clientWidth]);
  expect(fw).toBeLessThanOrEqual(fc);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await context.close();
});

test("E2E-13: a failed task save is a red error message and keeps the typed title", async ({ browser }) => {
  const { context, page } = await open(browser, 1280, true);
  await page.route(/\/api\/admin\/tasks\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else await route.fallback();
  });
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Tasks/ }).first().click();
  const board = page.locator('section[aria-label="Tasks board"]');
  await expect(board).toBeVisible();
  await board.getByRole("button", { name: "Add task", exact: true }).first().click();
  const form = page.getByRole("dialog", { name: "Add task", exact: true });
  await expect(form).toBeVisible();
  await form.getByLabel("Title", { exact: true }).fill("Write post");
  await form.getByRole("button", { name: "Save task", exact: true }).click();
  const failure = form.locator('[role="alert"][data-variant="error"]').filter({ hasText: "The task could not be saved. Try again." });
  await expect(failure).toBeVisible();
  await expect(form.getByLabel("Title", { exact: true })).toHaveValue("Write post");
  await page.route("**/api/admin/tasks/done-column/**", async (route) => {
    if (route.request().method() === "PUT") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else await route.fallback();
  });
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  // The typed title is unsaved, so leaving the window asks first.
  await page.getByRole("alertdialog", { name: "Leave without saving?" }).getByRole("button", { name: "Leave without saving", exact: true }).click();
  await expect(form).toHaveCount(0);
  await board.getByRole("button", { name: /^(Mark as done column|Clear done column)$/ }).first().click();
  const doneFailure = board
    .locator('[role="alert"][data-variant="error"]')
    .filter({ hasText: "The done column could not be saved. Try again." });
  await expect(doneFailure).toBeVisible();
  // Every alert on the board screen renders through ErrorMessage.
  await expect(board.locator('[role="alert"]:not([data-variant="error"])')).toHaveCount(0);
  await context.close();
});

test("E2E-14: task form and checklist failures are red error messages", async ({ browser }) => {
  const { context, page } = await open(browser, 1280, true);
  const fail = async (route: import("@playwright/test").Route): Promise<void> => {
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
  };
  await page.route(/\/api\/admin\/tasks\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "PUT") await fail(route);
    else await route.fallback();
  });
  await page.route(/\/api\/admin\/tasks\/checklist\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") await fail(route);
    else await route.fallback();
  });
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Tasks/ }).first().click();
  const board = page.locator('section[aria-label="Tasks board"]');
  await expect(board).toBeVisible();
  await board.getByRole("button", { name: "Add task", exact: true }).first().click();
  const created = page.getByRole("dialog", { name: "Add task", exact: true });
  await created.getByLabel("Title", { exact: true }).fill("Style check");
  await created.getByRole("button", { name: "Save task", exact: true }).click();
  const card = board.getByRole("list", { name: "Tasks in To do" }).getByRole("button").filter({ hasText: "Style check" });
  await expect(card).toHaveCount(1);
  await card.click();
  const checklist = page.getByRole("group", { name: "Checklist", exact: true });
  await expect(checklist).toBeVisible();
  await checklist.getByRole("textbox", { name: "New checklist item", exact: true }).fill("Draft");
  await checklist.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(checklist.getByRole("alert")).toHaveCount(1);
  await expect(checklist.locator('[role="alert"][data-variant="error"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Edit task", exact: true }).click();
  const form = page.getByRole("form", { name: "Change task" });
  await expect(form).toBeVisible();
  await form.getByLabel("Title", { exact: true }).fill("Style check 2");
  await form.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(form.getByRole("alert")).toHaveCount(1);
  await expect(form.locator('[role="alert"][data-variant="error"]')).toHaveCount(1);
  await context.close();
});

test("E2E-15: a failed subscription save is a red error message and keeps the typed name", async ({ browser }) => {
  const { context, page } = await open(browser, 1280, true);
  await page.route(/\/api\/admin\/subscriptions\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else await route.fallback();
  });
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Subscriptions/ }).first().click();
  const screen = page.locator('section[aria-label="Subscriptions section"]');
  await expect(screen).toBeVisible();
  await screen.getByRole("button", { name: "Add subscription", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Netflix");
  await page.getByRole("dialog").getByLabel("Price", { exact: true }).fill("10");
  await page.getByRole("dialog").getByLabel("Billing period", { exact: true }).selectOption({ label: "Monthly" });
  await page.getByRole("dialog").getByLabel("Renewal day", { exact: true }).fill("5");
  await page.getByRole("dialog").getByRole("button", { name: "Save subscription", exact: true }).click();
  await expect(page.getByRole("dialog").locator('[role="alert"][data-variant="error"]')).toBeVisible();
  await expect(page.getByRole("dialog").getByLabel("Name", { exact: true })).toHaveValue("Netflix");
  // Every other alert on this screen renders through ErrorMessage too: a failed delete.
  await page.unroute(/\/api\/admin\/subscriptions\/(\?.*)?$/);
  await page.route(/\/api\/admin\/subscriptions\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "DELETE") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else await route.fallback();
  });
  await page.getByRole("dialog").getByRole("button", { name: "Save subscription", exact: true }).click();
  await expect(screen.getByRole("button", { name: "Delete Netflix", exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "Delete Netflix", exact: true }).click();
  const confirm = screen.getByRole("group", { name: "Confirm delete" });
  await confirm.getByRole("button", { name: "Confirm delete", exact: true }).click();
  await expect(confirm.locator('[role="alert"][data-variant="error"]')).toBeVisible();
  await expect(screen.locator('[role="alert"]:not([data-variant="error"])')).toHaveCount(0);
  await context.close();
});

test("E2E-16: a failed post save and a failed image delete are red error messages", async ({ browser }) => {
  const prefix = "stand-in:";
  const dbUrl = setting("POSTGRES_URL");
  const dbFile = dbUrl.startsWith(prefix) ? dbUrl.slice(prefix.length) : "";
  expect(dbFile).not.toBe("");
  const imageId = "11111111-1111-4111-8111-111111111111.png";
  fs.writeFileSync(
    dbFile,
    JSON.stringify({
      images: [{ id: imageId, name: "headshot.png", contentType: "image/png", size: 1024 }],
      blog_posts: [
        {
          slug: "style-check",
          status: "published",
          data: { title: "Style check", excerpt: "x", date: "2026-01-05", tags: ["a"], featured: false, coverImage: "", coverAlt: "", body: "x" },
        },
      ],
    }),
  );
  const { context, page } = await open(browser, 1280, true);
  const fail = async (route: import("@playwright/test").Route): Promise<void> => {
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
  };
  await page.route(/\/api\/admin\/blog-posts\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "PUT") await fail(route);
    else await route.fallback();
  });
  await page.route(/\/api\/admin\/images\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "DELETE") await fail(route);
    else await route.fallback();
  });
  const nav = page.getByRole("navigation", { name: "Admin sections" });
  await nav.getByRole("button", { name: /^Posts/ }).first().click();
  const list = page.locator('section[aria-label="Blog posts editor"]');
  await expect(list).toBeVisible();
  // The list and, while the form is open, the window it opens in.
  const screen = page.locator('section[aria-label="Blog posts editor"], [role="dialog"]');
  const row = list.getByRole("table", { name: "Blog posts list" }).locator("tbody > tr");
  await expect(row).toHaveCount(1);
  await row.first().getByRole("button", { name: "Edit", exact: true }).click();
  const title = screen.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toHaveValue("Style check");
  await title.fill("Style check 2");
  await screen.getByRole("button", { name: "Save post", exact: true }).click();
  await expect(screen.locator('[role="alert"][data-variant="error"]').first()).toBeVisible();
  await expect(screen.locator('[role="alert"]:not([data-variant="error"])')).toHaveCount(0);

  // The form holds unsaved text, so start the Images screen from a fresh load.
  await page.reload();
  const library = page.locator('section[aria-label="Image library"]');
  await expect(async () => {
    await nav.getByRole("button", { name: /^Images/ }).first().click();
    await expect(library).toBeVisible({ timeout: 2000 });
  }).toPass();
  const item = library.getByRole("list", { name: "Uploaded images" }).getByRole("listitem");
  await expect(item).toHaveCount(1);
  await item.first().getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("group", { name: "Confirm delete" }).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(library.locator('[role="alert"][data-variant="error"]').first()).toBeVisible();
  await expect(library.locator('[role="alert"]:not([data-variant="error"])')).toHaveCount(0);
  await context.close();
});

test("E2E-17: a failed certification save is a red error message and keeps the typed name", async ({ browser }) => {
  const { context, page } = await open(browser, 1280, true);
  await page.route(/\/api\/admin\/images\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else await route.fallback();
  });
  await page.route(/\/api\/admin\/certifications\/(\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else await route.fallback();
  });
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Certifications/ }).first().click();
  const list = page.locator('section[aria-label="Certifications editor"]');
  await expect(list).toBeVisible();
  await list.getByRole("button", { name: "Add certification", exact: true }).click();
  // The list and, while the form is open, the window it opens in.
  const screen = page.locator('section[aria-label="Certifications editor"], [role="dialog"]');
  await screen.getByLabel("Name", { exact: true }).fill("AWS");
  await screen.getByLabel("Badge image path", { exact: true }).fill("/certs/aws.png");
  await screen.getByRole("button", { name: "Save entry", exact: true }).click();
  await expect(screen.locator('[role="alert"][data-variant="error"]').first()).toBeVisible();
  await expect(screen.locator('[role="alert"]:not([data-variant="error"])')).toHaveCount(0);
  await expect(screen.getByLabel("Name", { exact: true })).toHaveValue("AWS");
  await context.close();
});
