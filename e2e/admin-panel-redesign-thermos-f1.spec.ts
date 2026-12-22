import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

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

async function open(browser: Browser, width: number): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 900 }, colorScheme: "light" });
  await context.addCookies([{ ...(await ownerCookie()), url: base }]);
  const page = await context.newPage();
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

async function expectErrorLook(page: Page, a: Locator, label: string): Promise<void> {
  await expect(a, label).toBeVisible();
  await expect(a, label).toHaveAttribute("data-variant", "error");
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
}

async function fail500(page: Page, glob: string, method: string): Promise<void> {
  await page.route(glob, async (route) => {
    if (route.request().method() === method) {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    } else await route.fallback();
  });
}

test("E2E-F1-01: the bottom bar save failure renders with the ErrorMessage look", async ({ browser }) => {
  const { context, page } = await open(browser, 375);
  await fail500(page, "**/api/admin/bottom-bar/**", "PUT");
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("dialog", { name: "All sections" }).getByRole("button", { name: "Customize bottom bar" }).click();
  const picker = page.getByRole("dialog", { name: "Customize bottom bar" });
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "Save", exact: true }).click();
  await expectErrorLook(page, picker.getByRole("alert"), "bottom bar");
  await context.close();
});

test("E2E-F1-02: the reminder failure renders with the ErrorMessage look", async ({ browser }) => {
  const { context, page } = await open(browser, 1280);
  await page.route("**/api/admin/reminders/**", (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) }),
  );
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Tasks/ }).first().click();
  const group = page.getByRole("group", { name: "Task reminders", exact: true });
  await expect(group).toBeVisible();
  await expectErrorLook(page, group.getByRole("alert"), "reminders");
  await context.close();
});

test("E2E-F1-03: the subscription tag-choice failure renders with the ErrorMessage look", async ({ browser }) => {
  const base = baseUrlOf();
  const c = await ownerCookie();
  const headers = { cookie: `${c.name}=${c.value}`, "content-type": "application/json" };
  const name = "F1 Sub " + Date.now();
  const tagName = "F1T" + (Date.now() % 100000);
  const made = await fetch(base + "/api/admin/subscriptions/", {
    method: "POST",
    headers,
    body: JSON.stringify({ name, price: 8, currency: "SGD", period: "monthly", day: 3, month: null }),
  });
  expect(made.status).toBe(200);
  expect(
    (await fetch(base + "/api/admin/subscriptions/tags/", { method: "POST", headers, body: JSON.stringify({ name: tagName }) })).status,
  ).toBe(200);
  const { context, page } = await open(browser, 1280);
  await fail500(page, "**/api/admin/subscriptions/tags/**", "PATCH");
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Subscriptions" }).click();
  await page.getByRole("button", { name: `Choose tag for ${name}`, exact: true }).click();
  await page.getByRole("group", { name: `Tag choice for ${name}`, exact: true }).getByRole("button", { name: tagName, exact: true }).click();
  const alert = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) }).getByRole("alert");
  await expectErrorLook(page, alert.first(), "tag choice");
  await context.close();
});

test("E2E-F1-04: the task tag form error renders with the ErrorMessage look", async ({ browser }) => {
  const { context, page } = await open(browser, 1280);
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Tasks/ }).first().click();
  const board = page.locator('section[aria-label="Tasks board"]');
  await expect(board).toBeVisible();
  await board.getByRole("button", { name: "Manage tags", exact: true }).click();
  const manage = board.getByRole("group", { name: "Manage tags", exact: true });
  await manage.getByRole("button", { name: "Add tag", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Add tag", exact: true });
  await form.getByRole("button", { name: "Save tag", exact: true }).click();
  await expectErrorLook(page, form.getByRole("alert"), "task tag form");
  await context.close();
});
