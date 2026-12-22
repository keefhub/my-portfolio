import fs from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const DB_VALUE = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_VALUE.startsWith(STAND_IN_PREFIX) ? DB_VALUE.slice(STAND_IN_PREFIX.length) : "";

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";

function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}

async function ownerContext(browser: Browser, width = 1280, height = 900): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const value = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  return { context, page: await context.newPage() };
}

const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const board = (page: Page): Locator => page.locator('section[aria-label="Tasks board"]');
const column = (page: Page, name: string): Locator =>
  board(page)
    .getByRole("list", { name: "Columns" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const detailsOf = (page: Page, col: string): Locator => column(page, col).getByRole("group", { name: "Task details" });

async function openSection(page: Page, section: string, heading: string): Promise<void> {
  await page.goto(PANEL);
  const choose = page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: section, exact: true });
  const h = page.getByRole("heading", { name: heading, level: 2, exact: true });
  await expect(async () => {
    if (!(await h.isVisible())) await choose.click({ timeout: 5000 });
    await expect(h).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
}
async function openBoard(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(page.getByRole("navigation", { name: "Admin sections" }), "Tasks").click();
  await expect(board(page)).toBeVisible();
  await expect(column(page, "To do")).toBeVisible();
}
async function openCard(page: Page, title: string, col = "To do"): Promise<void> {
  await column(page, col).getByRole("list", { name: `Tasks in ${col}` }).getByRole("button").filter({ hasText: title }).click();
  await expect(detailsOf(page, col)).toBeVisible();
}

type Ctx = { context: BrowserContext; page: Page };
async function columnIds(context: BrowserContext): Promise<Record<string, string>> {
  const reply = await context.request.get("/api/admin/tasks/columns/");
  expect(reply.status()).toBe(200);
  const columns = ((await reply.json()) as { columns: { id: string; name: string }[] }).columns;
  return Object.fromEntries(columns.map((c) => [c.name, c.id]));
}
async function postTask(context: BrowserContext, title: string): Promise<string> {
  const ids = await columnIds(context);
  const reply = await context.request.post("/api/admin/tasks/", {
    data: { columnId: ids["To do"], title, description: "", priority: "medium", dueDate: null },
  });
  expect(reply.status()).toBe(200);
  return ((await reply.json()) as { task: { id: string } }).task.id;
}

test("E2E-01: Delete only where gone for good: the column", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  expect((await context.request.post("/api/admin/tasks/columns/", { data: { name: "Waiting" } })).status()).toBe(200);
  await openBoard(page);
  const item = column(page, "Waiting");
  await expect(item).toBeVisible();
  for (const name of ["Rename", "Delete", "Mark as done column"]) await expect(btn(item, name)).toBeVisible();
  await expect(btn(item, "Remove")).toHaveCount(0);
  await btn(item, "Delete").click();
  const group = item.getByRole("group", { name: "Confirm delete", exact: true });
  await expect(group).toBeVisible();
  await expect(group).toContainText('Delete the column "Waiting"?');
  await expect(btn(group, "Confirm delete")).toBeVisible();
  await btn(group, "Cancel").click();
  await expect(group).toHaveCount(0);
  await expect(item).toBeVisible();
  await btn(item, "Delete").click();
  await btn(group, "Confirm delete").click();
  await expect(board(page).getByText("Column deleted.", { exact: true })).toBeVisible();
  await expect(board(page).getByText("Column removed")).toHaveCount(0);
  await context.close();
});

test("E2E-02: Delete only where gone for good: the checklist item", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await columnIds(context);
  const taskId = await postTask(context, "Renew passport");
  expect((await context.request.post("/api/admin/tasks/checklist/", { data: { taskId, text: "Book photo" } })).status()).toBe(200);
  await openBoard(page);
  await openCard(page, "Renew passport");
  const group = detailsOf(page, "To do").getByRole("group", { name: "Checklist", exact: true });
  await expect(btn(group, "Edit item Book photo")).toBeVisible();
  await expect(btn(group, "Delete item Book photo")).toBeVisible();
  await expect(group.getByRole("button", { name: /^Remove item/ })).toHaveCount(0);
  await btn(group, "Delete item Book photo").click();
  const confirm = group.getByRole("group", { name: "Confirm item delete", exact: true });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Delete the item "Book photo" permanently? This cannot be undone.');
  expect(await confirm.getByRole("button").allTextContents()).toEqual(["Cancel", "Confirm delete item"]);
  await btn(confirm, "Confirm delete item").click();
  await expect(confirm).toHaveCount(0);
  await expect(group.getByRole("checkbox", { name: "Book photo", exact: true })).toHaveCount(0);
  await context.close();
});

test("E2E-03 [guard]: a task link still says Remove", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await columnIds(context);
  const taskId = await postTask(context, "Write caching summary");
  const note = await context.request.post("/api/admin/study-notes/", {
    data: { note: { title: "Binary trees", course: "COMP101", text: "Body of Binary trees" } },
  });
  expect(note.status()).toBe(200);
  const targetId = ((await note.json()) as { id: string }).id;
  expect((await context.request.post("/api/admin/tasks/links/", { data: { taskId, kind: "note", targetId } })).status()).toBe(200);
  await openBoard(page);
  await openCard(page, "Write caching summary");
  const links = detailsOf(page, "To do").getByRole("group", { name: "Links", exact: true });
  const remove = btn(links, "Remove link Binary trees");
  await expect(remove).toBeVisible();
  await expect(remove).toHaveText("Remove");
  await remove.click();
  const confirm = links.getByRole("group", { name: "Confirm remove link", exact: true });
  await expect(confirm).toBeVisible();
  await expect(confirm.locator("p").first()).toHaveText('Remove the link "Binary trees"? Only the link is removed.');
  await context.close();
});

test("E2E-14: a failed column delete says deleted, not removed", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  expect((await context.request.post("/api/admin/tasks/columns/", { data: { name: "Waiting" } })).status()).toBe(200);
  await openBoard(page);
  await page.route(/\/api\/admin\/tasks\/columns\/\?id=/, (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"unavailable"}' }) : route.continue(),
  );
  const item = column(page, "Waiting");
  await btn(item, "Delete").click();
  await btn(item, "Confirm delete").click();
  await expect(board(page).getByRole("alert").filter({ hasText: "The column could not be deleted. Try again." })).toHaveText(
    "The column could not be deleted. Try again.",
  );
  await expect(board(page).getByRole("alert").filter({ hasText: "could not be removed" })).toHaveCount(0);
  await expect(item).toBeVisible();
  await context.close();
});

test("E2E-15: a failed item delete says deleted, not removed", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await columnIds(context);
  const taskId = await postTask(context, "Renew passport");
  expect((await context.request.post("/api/admin/tasks/checklist/", { data: { taskId, text: "Book photo" } })).status()).toBe(200);
  await openBoard(page);
  await openCard(page, "Renew passport");
  const group = detailsOf(page, "To do").getByRole("group", { name: "Checklist", exact: true });
  await page.route(/\/api\/admin\/tasks\/checklist\/\?id=/, (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"unavailable"}' }) : route.continue(),
  );
  await btn(group, "Delete item Book photo").click();
  const confirm = group.getByRole("group", { name: "Confirm item delete", exact: true });
  await btn(confirm, "Confirm delete item").click();
  await expect(confirm.getByRole("alert")).toHaveText("The item could not be deleted. Try again.");
  await expect(page.getByRole("alert").filter({ hasText: "could not be removed" })).toHaveCount(0);
  await expect(group.getByRole("checkbox", { name: "Book photo", exact: true })).toBeVisible();
  await context.close();
});

test("E2E-04 [guard]: every create button says Add", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await columnIds(context);
  await postTask(context, "Renew passport");
  await openBoard(page);
  await btn(board(page), "Manage tags").click();
  const manage = board(page).getByRole("group", { name: "Manage tags", exact: true });
  await expect(btn(manage, "Add tag")).toBeVisible();
  await expect(btn(page, "New tag")).toHaveCount(0);
  await openCard(page, "Renew passport");
  const notes = detailsOf(page, "To do").getByRole("group", { name: "Dated notes", exact: true });
  await expect(btn(notes, "Add note")).toBeVisible();
  await expect(btn(page, "New note")).toHaveCount(0);
  await btn(detailsOf(page, "To do"), "Edit tags").click();
  const editor = column(page, "To do").getByRole("group", { name: "Task tags", exact: true });
  await expect(editor).toBeVisible();

  await openSection(page, "Subscriptions", "Subscriptions");
  const toolbar = page.getByRole("group", { name: "Subscriptions toolbar", exact: true });
  await expect(btn(toolbar, "Add tag")).toBeVisible();
  const cards = page.getByRole("group", { name: "Spending cards", exact: true });
  await expect(btn(cards, "Add card")).toBeVisible();
  await expect(btn(page, "New tag")).toHaveCount(0);
  await expect(btn(page, "New card")).toHaveCount(0);
  await context.close();
});

test("E2E-05: the profile form saves with Save profile", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await openSection(page, "Profile", "Profile");
  const save = btn(page, "Save profile");
  await expect(save).toBeVisible();
  await expect(btn(page, "Save")).toHaveCount(0);
  await page.getByLabel("Name", { exact: true }).fill("Keith Lim");
  await page.getByLabel("Headline", { exact: true }).fill("Software Engineer");
  const about = page.getByLabel("About paragraph 1", { exact: true });
  if (await about.count()) await about.fill("First paragraph.");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved" })).toBeVisible();
  await context.close();
});

test("E2E-06: the sprint form saves with Save sprint", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await openBoard(page);
  const group = board(page).getByRole("group", { name: "Sprint planning", exact: true });
  await btn(group, "Add sprint").click();
  const form = board(page).getByRole("form", { name: "New sprint", exact: true });
  await expect(form).toBeVisible();
  await expect(btn(form, "Save sprint")).toBeVisible();
  await expect(btn(form, "Save")).toHaveCount(0);
  await form.getByLabel("Sprint name", { exact: true }).fill("Sprint 1");
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  for (const [label, iso] of [["Start date", "2026-12-14"], ["End date", "2026-12-27"]] as const) {
    await form.getByRole("button", { name: new RegExp("^" + label) }).click();
    const dialog = page.getByRole("dialog", { name: "Choose a date", exact: true });
    const title = ((await dialog.getByText(/^[A-Z][a-z]{2} \d{4}$/).textContent()) ?? "").trim();
    const shown = Number(title.slice(4)) * 12 + MONTHS.indexOf(title.slice(0, 3));
    const [y, m, d] = iso.split("-").map(Number);
    const diff = y * 12 + m - 1 - shown;
    for (let i = 0; i < Math.abs(diff); i += 1) await btn(dialog, diff > 0 ? "Next month" : "Previous month").click();
    await btn(dialog, `${d} ${MONTHS[m - 1]} ${y}`).click();
  }
  await btn(form, "Save sprint").click();
  await expect(board(page).getByText("Sprint added", { exact: true })).toBeVisible();
  await context.close();
});

test("E2E-07: the task tag editor's form saves with Save tag", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await columnIds(context);
  await postTask(context, "Renew passport");
  await openBoard(page);
  await openCard(page, "Renew passport");
  await btn(detailsOf(page, "To do"), "Edit tags").click();
  const editor = column(page, "To do").getByRole("group", { name: "Task tags", exact: true });
  await expect(editor).toBeVisible();
  const form = editor.getByRole("form", { name: "New tag", exact: true });
  await form.getByLabel("Tag name").fill("Urgent");
  await expect(btn(form, "Save tag")).toBeVisible();
  await expect(btn(editor, "Create tag")).toHaveCount(0);
  await expect(btn(editor, "Save tags")).toBeVisible();
  await expect(btn(form, "Create tag")).toHaveCount(0);
  await btn(form, "Save tag").click();
  await expect(board(page).getByText("Tag created", { exact: true })).toBeVisible();
  await expect(editor.getByRole("checkbox", { name: "Urgent", exact: true })).toBeChecked();
  await context.close();
});

test("E2E-08 [guard]: every window foot says Save <thing>", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  const foot = async (dialogName: string, expected: string): Promise<void> => {
    const dialog = page.getByRole("dialog", { name: dialogName, exact: true });
    await expect(dialog).toBeVisible();
    await expect(btn(dialog, expected)).toBeVisible();
    await expect(btn(dialog, "Save")).toHaveCount(0);
    await btn(dialog, "Cancel").click();
    await expect(dialog).toHaveCount(0);
  };
  await openBoard(page);
  await btn(column(page, "To do"), "Add task").click();
  await foot("Add task", "Save task");
  await btn(board(page), "Manage tags").click();
  await btn(board(page).getByRole("group", { name: "Manage tags", exact: true }), "Add tag").click();
  await foot("Add tag", "Save tag");

  await openSection(page, "Knowledge base", "Knowledge base");
  await btn(page, "Add note").click();
  await foot("Add note", "Save note");

  await openSection(page, "Experience", "Experience");
  await btn(page, "Add entry").click();
  await foot("Add entry", "Save entry");

  await openSection(page, "Subscriptions", "Subscriptions");
  await btn(page, "Add subscription").click();
  await foot("Add subscription", "Save subscription");
  await btn(page.getByRole("group", { name: "Spending cards", exact: true }), "Add card").click();
  await foot("Add card", "Save card");
  await context.close();
});

test("E2E-13: the Assistant describes everything it can change", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await page.goto(PANEL);
  await expect(
    page.getByText("Describe what to add, change or delete in the panel. Nothing is saved until you approve it.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Describe a task to add")).toHaveCount(0);
  await context.close();
});

function stripHistory(): void {
  const data = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  delete data.entryHistory;
  fs.writeFileSync(DB_FILE, JSON.stringify(data));
}
const exactText = (scope: Locator | Page, text: string): Locator => scope.getByText(text, { exact: true });

test("E2E-09: empty states end in a full stop (task, board, sprint, subscriptions, profile history)", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await columnIds(context);
  await postTask(context, "Renew passport");
  expect(
    (await context.request.post("/api/admin/tasks/sprints/", { data: { name: "Sprint 1", startDate: "2026-12-14", endDate: "2026-12-27" } })).status(),
  ).toBe(200);
  await openBoard(page);
  await openCard(page, "Renew passport");
  const details = detailsOf(page, "To do");
  for (const text of ["No notes yet.", "No tags yet.", "No time entries yet.", "No links yet."]) {
    await expect(exactText(details, text).first()).toBeVisible();
  }
  await expect(exactText(column(page, "Done"), "No tasks here.").first()).toBeVisible();
  const show = board(page).getByLabel("Show sprint", { exact: true });
  await show.selectOption({ label: "Sprint 1" });
  await show.selectOption({ label: "All tasks" });
  await expect(exactText(board(page), "Showing all tasks.")).toBeVisible();

  await openSection(page, "Subscriptions", "Subscriptions");
  await expect(exactText(page, "No subscriptions yet.").first()).toBeVisible();

  expect(
    (
      await context.request.put("/api/admin/profile/", {
        data: { name: "Keith Lim", headline: "Engineer", about: ["Hello"], photo: "", email: "keith@example.com", resumeLink: "", socialLinks: [] },
      })
    ).status(),
  ).toBe(200);
  stripHistory();
  await openSection(page, "Profile", "Profile");
  await btn(page, "History").click();
  await expect(exactText(page, "No saved versions yet.")).toBeVisible();
  await context.close();
});

test("E2E-10: empty states end in a full stop (overview, images, entry history)", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await page.goto(PANEL);
  await expect(exactText(page, "Nothing needs you right now.")).toBeVisible();
  await expect(page.getByRole("group", { name: "My tasks" }).getByRole("button", { name: "Open Tasks", exact: true })).toBeVisible();

  await openSection(page, "Images", "Images");
  await expect(exactText(page, "No images uploaded yet.")).toBeVisible();

  await openSection(page, "Subscriptions", "Subscriptions");
  await expect(btn(page, "Add subscription")).toBeVisible();

  const made = await context.request.post("/api/admin/certifications/", {
    data: { position: 0, content: { name: "AWS Cloud Practitioner", icon: "/badges/cloud.png", url: "https://example.test/c1" } },
  });
  expect(made.status()).toBe(200);
  stripHistory();
  await openSection(page, "Certifications", "Certifications");
  await page
    .locator("tbody > tr")
    .filter({ hasText: "AWS Cloud Practitioner" })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await btn(page, "History").click();
  await expect(exactText(page, "No earlier saves yet.")).toBeVisible();
  await context.close();
});

// ---- Step 3: the segmented Knowledge base switch and the quiet usage strip ----

const USAGE_API = "**/api/admin/study-notes/usage/";
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });

async function openKnowledgeBase(page: Page, narrow: boolean): Promise<void> {
  await page.goto(PANEL);
  if (narrow) {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("dialog", { name: "All sections" }).getByRole("button", { name: "Knowledge base", exact: true }).click();
  } else {
    await btn(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  }
  await expect(areasGroup(page)).toBeVisible();
}

// Normalise any CSS colour to [r, g, b, a] through a canvas pixel.
async function rgba(page: Page, css: string): Promise<number[]> {
  return page.evaluate((c) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  }, css);
}
function lum(c: number[]): number {
  const ch = c.slice(0, 3).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function ratio(a: number[], b: number[]): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const styleOf = (l: Locator, prop: string): Promise<string> =>
  l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

for (const narrow of [false, true]) {
  test(`E2E-11: the chosen Knowledge base area is a lifted segment (${narrow ? "375" : "1280"} px)`, async ({ browser }) => {
    dbReset();
    const { context, page } = await ownerContext(browser, narrow ? 375 : 1280, narrow ? 800 : 900);
    await openKnowledgeBase(page, narrow);
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      const group = areasGroup(page);
      const buttons = group.getByRole("button");
      await expect(buttons).toHaveText(["Notes", "Ask", "Study"]);
      for (const name of ["Ask", "Notes"]) {
        await btn(group, name).click();
        await expect(btn(group, name)).toHaveAttribute("aria-pressed", "true");
        const chosen = btn(group, name);
        const chosenBg = await styleOf(chosen, "background-color");
        expect(await styleOf(chosen, "box-shadow"), `${theme} ${name} shadow`).not.toBe("none");
        for (const other of ["Notes", "Ask", "Study"].filter((n) => n !== name)) {
          const o = btn(group, other);
          await expect(o).toHaveAttribute("aria-pressed", "false");
          expect(await styleOf(o, "background-color"), `${theme} ${other} bg differs from ${name}`).not.toBe(chosenBg);
        }
        const bg = await rgba(page, chosenBg);
        const fg = await rgba(page, await styleOf(chosen, "color"));
        expect(ratio(fg, bg), `${theme} ${name} contrast`).toBeGreaterThanOrEqual(4.5);
      }
      // One container: neighbours close together, one parent box containing all three.
      const boxes = await Promise.all((await buttons.all()).map((b) => b.boundingBox()));
      for (let i = 1; i < boxes.length; i++) {
        const gap = boxes[i]!.x - (boxes[i - 1]!.x + boxes[i - 1]!.width);
        expect(gap, `${theme} gap`).toBeLessThanOrEqual(8);
      }
      const track = await group.boundingBox();
      for (const b of boxes) {
        expect(b!.x).toBeGreaterThanOrEqual(track!.x - 0.5);
        expect(b!.x + b!.width).toBeLessThanOrEqual(track!.x + track!.width + 0.5);
      }
      // The track is a drawn box of its own (a border), not a bare wrapper.
      expect(await styleOf(group, "border-top-width"), `${theme} track border`).not.toBe("0px");
      if (narrow) {
        for (const b of boxes) expect(b!.height, `${theme} height`).toBeGreaterThanOrEqual(44);
        const fit = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
        expect(fit, `${theme} no sideways scroll`).toBe(true);
      }
    }
    await context.close();
  });
}

test("E2E-12: the usage strip has no box, only a bottom rule", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerContext(browser);
  await page.route(USAGE_API, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ questions: { today: 2, month: 5 }, study: { today: 1, month: 3 } }),
    }),
  );
  await openKnowledgeBase(page, false);
  const region = page.getByRole("region", { name: "Usage", exact: true });
  await expect(region).toBeVisible();
  await expect(region.getByText("Questions today (UTC): 2", { exact: true })).toBeVisible();
  const regionBox = await region.boundingBox();
  const groupBox = await areasGroup(page).boundingBox();
  expect(regionBox!.y + regionBox!.height, "Usage above the group").toBeLessThanOrEqual(groupBox!.y + 0.5);
  for (const side of ["left", "right", "top"]) {
    expect(await styleOf(region, `border-${side}-width`), side + " border").toBe("0px");
  }
  expect(await styleOf(region, "background-color")).toBe("rgba(0, 0, 0, 0)");
  expect(parseFloat(await styleOf(region, "border-bottom-width"))).toBeGreaterThanOrEqual(1);
  expect(await styleOf(region, "border-bottom-style")).not.toBe("none");
  const lines = ["Questions today (UTC): 2", "Questions this month (UTC): 5", "Study requests today (UTC): 1", "Study requests this month (UTC): 3"];
  for (const line of lines) {
    const el = region.getByText(line, { exact: true });
    await expect(el).toBeVisible();
    expect(parseFloat(await styleOf(el, "font-size")), line).toBeGreaterThanOrEqual(14);
  }
  expect((await region.innerText()).replace(/\s+/g, " ").trim()).toBe(lines.join(" "));

  await page.unroute(USAGE_API);
  await page.route(USAGE_API, (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await page.reload();
  await btn(page.getByRole("navigation", { name: "Admin sections" }), "Knowledge base").click();
  await expect(page.getByRole("region", { name: "Usage", exact: true }).getByRole("alert")).toHaveText("Usage could not be loaded.");
  await context.close();
});
