import fs from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// The tests of this file share one stand-in database file, so the test starts with a reset.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";

async function ownerCookie(): Promise<string> {
  const claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
  const token = await encode({ token: claims, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}

const barOf = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const pickerOf = (page: Page): Locator => page.getByRole("dialog", { name: "Customize bottom bar" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const pick = (page: Page, name: string): Locator => pickerOf(page).getByRole("button", { name, exact: true });

test("E2E-B2: closing the picker during a save does not move focus when the save resolves", async ({ browser }) => {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });

  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 375, height: 812 } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);

  await barOf(page).getByRole("button", { name: "Menu", exact: true }).click();
  await expect(sheetOf(page)).toBeVisible();
  await sheetOf(page).getByRole("button", { name: "Customize bottom bar" }).click();
  await expect(pickerOf(page)).toBeVisible();

  await pick(page, "Remove Overview").click();

  let release: () => void = () => undefined;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  await context.route("**/api/admin/bottom-bar/", async (route) => {
    if (route.request().method() === "PUT") {
      started = true;
      await hold;
    }
    await route.continue();
  });

  await pick(page, "Save").click();
  await expect.poll(() => started).toBe(true);
  await page.keyboard.press("Escape");
  await expect(pickerOf(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Search", exact: true }).click();
  const search = page.getByRole("combobox", { name: "Search entries" });
  await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveAttribute("aria-expanded", "true");
  await search.click();
  await expect(search).toBeFocused();

  release();
  await expect(page.getByText("Bottom bar saved")).toBeVisible();
  await expect(barOf(page).getByRole("button", { name: "Overview", exact: true })).toHaveCount(0);
  await expect(pickerOf(page)).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(barOf(page).getByRole("button", { name: "Menu", exact: true })).not.toBeFocused();
  await context.close();
});
