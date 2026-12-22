import fs from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// A post window always opens on the form, never on the preview left over from the last window.

const STAND_IN_PREFIX = "stand-in:";
const DB_VALUE = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_VALUE.startsWith(STAND_IN_PREFIX) ? DB_VALUE.slice(STAND_IN_PREFIX.length) : "";

const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";

const POST_A = "Post Alpha";
const POST_B = "Post Bravo";

const draft = (slug: string, title: string): { slug: string; status: string; data: Record<string, unknown> } => ({
  slug,
  status: "draft",
  data: {
    title,
    excerpt: "probe",
    date: "2026-05-15",
    tags: ["probe"],
    featured: false,
    coverImage: "",
    coverAlt: "",
    body: `Plain text of ${title}.`,
  },
});

function dbSeed(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.writeFileSync(
    DB_FILE,
    JSON.stringify({ images: [], blog_posts: [draft("post-alpha", POST_A), draft("post-bravo", POST_B)] }),
  );
}

async function ownerContext(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  const value = await encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  return { context, page: await context.newPage() };
}

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const field = (page: Page, name: string): Locator => page.getByRole("textbox", { name, exact: true });
const postWindow = (page: Page, name: "Add post" | "Edit post"): Locator =>
  page.getByRole("dialog", { name, exact: true });
const preview = (page: Page): Locator => page.locator('section[aria-label="Post preview"]');
const rows = (page: Page): Locator => page.getByRole("table", { name: "Blog posts list" }).locator("tbody > tr");

async function openBlog(page: Page): Promise<void> {
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Posts", exact: true }).click();
  await expect(rows(page)).toHaveCount(2);
}

async function addPost(page: Page): Promise<Locator> {
  await button(page, "Add post").first().click();
  const dialog = postWindow(page, "Add post");
  await expect(dialog).toBeVisible();
  return dialog;
}

async function editPost(page: Page, title: string): Promise<Locator> {
  await button(rows(page).filter({ hasText: title }), "Edit").click();
  const dialog = postWindow(page, "Edit post");
  await expect(dialog).toBeVisible();
  return dialog;
}

async function showPreview(page: Page, dialog: Locator): Promise<void> {
  await button(dialog, "Preview").click();
  await expect(preview(page)).toBeVisible();
  await expect(button(dialog, "Back to form")).toBeVisible();
}

async function expectForm(dialog: Locator, page: Page, title: string): Promise<void> {
  await expect(field(page, "Title")).toBeVisible();
  await expect(field(page, "Title")).toHaveValue(title);
  await expect(button(dialog, "Save post")).toBeVisible();
  await expect(button(dialog, "Back to form")).toHaveCount(0);
}

test("E2E-C2-01: after closing a previewed new post, Add post opens on an empty form", async ({ browser }) => {
  dbSeed();
  const { context, page } = await ownerContext(browser);
  await openBlog(page);
  const first = await addPost(page);
  await showPreview(page, first);
  await button(first, "Close").click();
  await expect(first).toHaveCount(0);
  const second = await addPost(page);
  await expectForm(second, page, "");
  await context.close();
});

test("E2E-C2-02: after Escape on a previewed post, editing another post opens on its form", async ({ browser }) => {
  dbSeed();
  const { context, page } = await ownerContext(browser);
  await openBlog(page);
  const first = await editPost(page, POST_A);
  await showPreview(page, first);
  // Pressing Preview removes the focused button, so Escape is pressed from inside the window.
  await button(first, "Back to form").press("Escape");
  await expect(first).toHaveCount(0);
  const second = await editPost(page, POST_B);
  await expectForm(second, page, POST_B);
  await context.close();
});

test("E2E-C2-03: after leaving a previewed post without saving, Add post opens on an empty form", async ({ browser }) => {
  dbSeed();
  const { context, page } = await ownerContext(browser);
  await openBlog(page);
  const first = await addPost(page);
  await field(page, "Title").fill("Thrown away");
  await showPreview(page, first);
  await button(first, "Close").click();
  await button(page.getByRole("alertdialog", { name: "Leave without saving?" }), "Leave without saving").click();
  await expect(first).toHaveCount(0);
  const second = await addPost(page);
  await expectForm(second, page, "");
  await context.close();
});

test("E2E-C2-04: a reopened post window starts in the Visual view, not the last chosen Markdown", async ({ browser }) => {
  dbSeed();
  const { context, page } = await ownerContext(browser);
  await openBlog(page);
  const first = await editPost(page, POST_A);
  await button(first, "Markdown").click();
  await expect(button(first, "Markdown")).toHaveAttribute("aria-pressed", "true");
  await showPreview(page, first);
  await button(first, "Close").click();
  await expect(first).toHaveCount(0);
  const second = await editPost(page, POST_B);
  await expectForm(second, page, POST_B);
  await expect(button(second, "Visual")).toHaveAttribute("aria-pressed", "true");
  await expect(button(second, "Markdown")).toHaveAttribute("aria-pressed", "false");
  await context.close();
});
