import type { Page } from "@playwright/test";

// An opened task is a modal over the board, so a step that works on the board itself (another card, the
// toolbar, the menu) closes the open task first. A form or the tag editor goes back to the details with
// Cancel and the details close with Close. It does nothing when no task is open.
export async function closeOpenTask(page: Page): Promise<void> {
  const scrim = page.locator("[data-task-scrim]");
  for (let step = 0; step < 4 && (await scrim.count()) > 0; step += 1) {
    const close = scrim.getByRole("button", { name: "Close", exact: true });
    if ((await close.count()) > 0) await close.click();
    else await scrim.getByRole("button", { name: "Cancel", exact: true }).first().click();
  }
  await scrim.waitFor({ state: "detached" });
}
