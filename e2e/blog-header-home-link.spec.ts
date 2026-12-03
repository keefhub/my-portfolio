import { expect, test, type Page } from "@playwright/test";

// Regression: on the blog pages the header offered only "Blog" and the theme toggle, so the only way back to the
// home page was the logo. A visitor who does not know the logo is a link had no visible route home. The blog
// pages now offer a "Home" link in place of the home page's section links (those anchors exist only on "/").

const mainNav = (page: Page) => page.locator('nav[aria-label="Main navigation"]');
const SECTION_LINKS = ["About", "Experience", "Projects", "Certifications"];

test.describe("blog header: a visible way back to the home page", () => {
  test("E2E-01: on the blog index the main menu offers Home, which goes to /", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/blog/");

    const home = mainNav(page).getByRole("link", { name: "Home", exact: true });
    await expect(home).toBeVisible();
    await expect(home).toHaveAttribute("href", "/");
    await expect(mainNav(page).getByRole("link", { name: "Blog", exact: true })).toBeVisible();

    // The home page's section links are not offered here: their anchors only exist on "/".
    for (const name of SECTION_LINKS) {
      await expect(mainNav(page).getByRole("link", { name, exact: true })).toHaveCount(0);
    }

    // Same tap-target size as the other header links.
    const box = await home.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await home.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/");
  });

  test("E2E-02: the home page does not show a Home link, and still shows Blog", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(mainNav(page).getByRole("link", { name: "Blog", exact: true })).toBeVisible();
    await expect(mainNav(page).getByRole("link", { name: "Home", exact: true })).toHaveCount(0);
  });

  test("E2E-03: on a phone the menu drawer offers Home, which goes to /", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/blog/");

    await page.getByRole("button", { name: "Open navigation menu" }).click();
    const drawer = page.locator("#mobile-menu");
    await expect(drawer).toBeVisible();
    const home = drawer.locator("a").filter({ hasText: /^Home$/ });
    await expect(home).toHaveCount(1);
    await expect(home).toHaveAttribute("href", "/");
    await expect(drawer.locator("a").filter({ hasText: /^Blog$/ })).toHaveCount(1);

    await home.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/");
  });
});
