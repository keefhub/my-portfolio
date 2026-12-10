import { expect, type Page } from "@playwright/test";

// Put the page in the wanted theme through the theme toggle. Decide from the toggle itself, which says what its click does:
// the data-theme attribute is not set for the light theme until the page has hydrated, and a click that lands before
// hydration is lost, so wait until the toggle is live (React has attached its props) before looking at its label.
export async function toTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  const toggle = page.getByRole("button", { name: /^Switch to (light|dark) mode$/ });
  await expect(toggle).toBeVisible();
  await expect.poll(() => toggle.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$")))).toBe(true);
  if ((await toggle.getAttribute("aria-label")) === `Switch to ${theme} mode`) await toggle.click();
  await expect(html).toHaveAttribute("data-theme", theme);
  await expect(page.getByRole("button", { name: `Switch to ${theme === "dark" ? "light" : "dark"} mode`, exact: true })).toBeVisible();
}
