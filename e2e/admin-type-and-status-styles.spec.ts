import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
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
