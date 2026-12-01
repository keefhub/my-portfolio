import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const ROOT = process.cwd();

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
}


const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function cookieOf(claims: Claims): Promise<string> {
  const value = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + value;
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function withRequest<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
}

async function apiCall(base: string, method: "get" | "post" | "put" | "delete", url: string, claims: Claims | null, body?: unknown): Promise<{ status: number; text: string; json: unknown }> {
  return withRequest(base, async (request) => {
    const headers: Record<string, string> = {};
    if (claims) headers.cookie = await cookieOf(claims);
    const options: { headers: Record<string, string>; maxRedirects: number; data?: string } = { headers, maxRedirects: 0 };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      options.data = JSON.stringify(body);
    }
    const response = await request[method](url, options);
    const text = await response.text();
    let json: unknown = {};
    try {
      json = JSON.parse(text);
    } catch {
      json = {};
    }
    return { status: response.status(), text, json };
  });
}

async function ownerPage(browser: Browser, width = 1280, height = 800, setup?: (page: Page) => void): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  if (setup) setup(page);
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  return { context, page };
}

const Nav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const Bar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const Sheet = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const Saved = (page: Page): Locator => page.getByText("Saved", { exact: true });
const Unsaved = (page: Page): Locator => page.getByText("Unsaved changes", { exact: true });
const Prompt = (page: Page): Locator => page.getByRole("alertdialog", { name: "Leave without saving?" });
const Stay = (page: Page): Locator => Prompt(page).getByRole("button", { name: "Stay", exact: true });
const Leave = (page: Page): Locator => Prompt(page).getByRole("button", { name: "Leave without saving", exact: true });
const Row = (page: Page, text: string): Locator => page.locator("tbody > tr").filter({ hasText: text });
const Edit = (row: Locator): Locator => row.getByRole("button", { name: "Edit", exact: true });

async function Go(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 1000) {
    await Nav(page).getByRole("button", { name, exact: true }).click();
  } else {
    await Bar(page).getByRole("button", { name: "Menu", exact: true }).click();
    await Sheet(page).getByRole("button", { name, exact: true }).click();
  }
}


const PUBLISH = "/api/admin/publish/";

export async function publish(base: string): Promise<void> {
  await withRequest(base, async (request) => {
    const response = await request.post(PUBLISH, { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ published: true });
  });
}

export async function showMarkdownBody(page: Page): Promise<void> {
  const surface = page.getByRole("textbox", { name: "Post text", exact: true });
  const bodyBox = page.getByRole("textbox", { name: "Body", exact: true });
  await expect(surface.or(bodyBox)).toBeVisible();
  if (await surface.isVisible()) {
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
  }
  await expect(bodyBox).toBeVisible();
}


const SAVE_FAILED = "The entry could not be saved. Try again, and check that you are signed in as the owner.";
const BODY_REQUIRED = "Enter the post body";
const ENTRY_SAVED = "Entry saved";
const PUBLISH_OK = "Published. Visitors will see the changes within a minute.";

type Fixture = { title: string; slug: string; date: string; draft: boolean; body: string };
const P_PLAIN: Fixture = { title: "Hello world", slug: "hello-world", date: "2026-03-01", draft: false, body: "# Hello\n\n- one\n- two\n\nSome **bold** text." };
const P_HTML: Fixture = { title: "Raw notes", slug: "raw-notes", date: "2026-03-02", draft: false, body: 'Intro line\n\n<div class="callout">Raw block</div>\n\nOutro line' };
const P_DRAFT: Fixture = { title: "Work in progress", slug: "work-in-progress", date: "2026-03-03", draft: true, body: "Draft body" };
const P_OTHER: Fixture = { title: "Visible post", slug: "visible-post", date: "2026-03-04", draft: false, body: "Companion body" };

async function seedPost(base: string, post: Fixture): Promise<void> {
  const reply = await apiCall(base, "post", "/api/admin/blog-posts/", OWNER(), {
    content: { title: post.title, excerpt: "Excerpt", date: post.date, slug: post.slug, tags: [], draft: post.draft, featured: false, coverImage: "", coverAlt: "", body: post.body },
  });
  expect(reply.status, reply.text).toBeLessThan(300);
}

const Surface = (page: Page): Locator => page.getByRole("textbox", { name: "Post text", exact: true });
const BodyBox = (page: Page): Locator => page.getByRole("textbox", { name: "Body", exact: true });
const Toolbar = (page: Page): Locator => page.getByRole("toolbar", { name: "Formatting" });
const ViewButton = (page: Page, name: "Visual" | "Markdown"): Locator => page.getByRole("button", { name, exact: true });
const FormButton = (page: Page, name: string): Locator => page.getByRole("button", { name, exact: true });
const Top = (page: Page): Locator => page.locator('section[aria-label="Admin"] > header');
const Alert = (page: Page, text: string): Locator => page.getByRole("alert").filter({ hasText: text });
const Status = (page: Page, text: string): Locator => page.getByRole("status").filter({ hasText: text });
const stored = (): { slug: string; status: string; data: { body: string } }[] =>
  (readDbFile().blog_posts ?? []) as { slug: string; status: string; data: { body: string } }[];

// The first wait on the view control is short so a missing editor fails fast.
async function awaitViewControl(page: Page): Promise<void> {
  await expect(ViewButton(page, "Visual")).toBeVisible({ timeout: 8000 });
}

async function openNewPost(page: Page, title?: string, excerpt?: string, slug?: string): Promise<void> {
  await Go(page, "Posts");
  await page.getByRole("button", { name: "New post", exact: true }).click();
  await awaitViewControl(page);
  if (title !== undefined) await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  if (excerpt !== undefined) await page.getByRole("textbox", { name: "Excerpt", exact: true }).fill(excerpt);
  if (slug !== undefined) await page.getByRole("textbox", { name: "Slug", exact: true }).fill(slug);
}

async function openPost(page: Page, title: string): Promise<void> {
  await Go(page, "Posts");
  await Edit(Row(page, title)).click();
  await awaitViewControl(page);
}

async function fetchText(base: string, url: string): Promise<{ status: number; text: string }> {
  return withRequest(base, async (request) => {
    const response = await request.get(url, { maxRedirects: 0 });
    return { status: response.status(), text: await response.text() };
  });
}

async function mainHtml(browser: Browser, base: string, url: string): Promise<string> {
  const context = await browser.newContext({ baseURL: base });
  try {
    const page = await context.newPage();
    await page.goto(url);
    return await page.locator("main#main-content").innerHTML();
  } finally {
    await context.close();
  }
}

const HELPERS_IN_USE = [publish, Leave, Saved, Unsaved, Prompt, Stay, Top, Alert, Status, fetchText, mainHtml, SAVE_FAILED, BODY_REQUIRED, ENTRY_SAVED, PUBLISH_OK, P_DRAFT, P_OTHER, ROOT];
void HELPERS_IN_USE;

// ---- Library fixtures (Decision 13) ----

type Img = { id: string; name: string; contentType: string; size: number };
const IMG_GREEN: Img = { id: "22222222-2222-4222-8222-222222222222.png", name: "greenhouse.png", contentType: "image/png", size: 2048 };
const IMG_POND: Img = { id: "33333333-3333-4333-8333-333333333333.png", name: "pond.png", contentType: "image/png", size: 4096 };
const U_GREEN = "https://stand-in.invalid/storage/v1/object/public/images/22222222-2222-4222-8222-222222222222.png";
const LINE_GREEN = "![greenhouse.png](" + U_GREEN + ")";
const PLAIN_BODY = "# Hello\n\n- one\n- two\n\nSome **bold** text.";

function seedImages(images: Img[]): void {
  dbReset();
  fs.writeFileSync(DB_FILE, JSON.stringify({ images }));
}

function setLibrary(images: Img[]): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), images }));
}

const IMAGES_ROUTE = "**/api/admin/images/";
async function breakLibrary(page: Page): Promise<void> {
  await page.route(IMAGES_ROUTE, (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
}

const InsertButton = (page: Page): Locator => page.getByRole("button", { name: "Insert image", exact: true });
const Picker = (page: Page): Locator => page.getByRole("dialog", { name: "Choose an image", exact: true });
const PickImage = (page: Page, name: string): Locator => Picker(page).getByRole("button", { name, exact: true });
const ClosePicker = (page: Page): Locator => Picker(page).getByRole("button", { name: "Close picker", exact: true });

// The first wait on the new button is short so a missing control fails fast.
async function openPicker(page: Page): Promise<void> {
  await expect(InsertButton(page)).toBeVisible({ timeout: 8000 });
  await InsertButton(page).click();
  await expect(Picker(page)).toBeVisible();
}

async function pick(page: Page, name = "greenhouse.png"): Promise<void> {
  await openPicker(page);
  await PickImage(page, name).click();
}

// ---- E2E-01: the pure rules (child process of tsx, as postBody rules are run elsewhere) ----

type Rules = {
  messages: { empty: string; failed: string };
  markdown: string[];
  names: string[];
  visual: { src: string; alt: string };
  blocks: { text: string; caret: number }[];
};

function runRules(): Rules {
  const script = `
    import { POST_IMAGE_MESSAGES, imageMarkdown, cleanImageName, visualImage, insertImageBlock } from ${JSON.stringify(path.resolve("src/lib/admin/postImages.ts"))};
    const U = ${JSON.stringify(U_GREEN)};
    const tuples = [
      ["First paragraph.\\n\\nSecond paragraph.", 16], ["First paragraph.\\n\\nSecond paragraph.", 0], ["First paragraph.\\n\\nSecond paragraph.", 18],
      ["Hello world", 5], ["Hello world", null], ["", null], ["Line one\\n", 9], ["A\\n\\n\\nB", 2], ["abc", 99], ["abc", -4],
    ];
    const result = {
      messages: { empty: POST_IMAGE_MESSAGES.empty, failed: POST_IMAGE_MESSAGES.failed },
      markdown: [imageMarkdown({ name: "greenhouse.png", url: U }), imageMarkdown({ name: "a[1]\\\\b.png", url: "https://x.test/a b(1).png" })],
      names: [cleanImageName("  two\\nlines.png "), cleanImageName("   ")],
      visual: visualImage({ name: "greenhouse.png", url: U }),
      blocks: tuples.map(([t, c]) => insertImageBlock(t, c, "![x](u)")),
    };
    process.stdout.write("RESULT" + JSON.stringify(result));
  `;
  const run = spawnSync(path.resolve("node_modules/.bin/tsx"), ["-e", script], { encoding: "utf8", cwd: ROOT });
  expect(run.status, run.stderr).toBe(0);
  return JSON.parse(run.stdout.slice(run.stdout.indexOf("RESULT") + "RESULT".length)) as Rules;
}

test("E2E-01: the image rules build the Markdown line and place it at a caret", async () => {
  const r = runRules();
  expect(r.markdown[0]).toBe(LINE_GREEN);
  expect(r.markdown[1]).toBe("![a\\[1\\]\\\\b.png](https://x.test/a%20b%281%29.png)");
  expect(r.names).toEqual(["two lines.png", "image"]);
  expect(r.visual).toEqual({ src: U_GREEN, alt: "greenhouse.png" });
  expect(r.blocks).toEqual([
    { text: "First paragraph.\n\n![x](u)\n\nSecond paragraph.", caret: 25 },
    { text: "![x](u)\n\nFirst paragraph.\n\nSecond paragraph.", caret: 7 },
    { text: "First paragraph.\n\n![x](u)\n\nSecond paragraph.", caret: 25 },
    { text: "Hello\n\n![x](u)\n\n world", caret: 14 },
    { text: "Hello world\n\n![x](u)", caret: 20 },
    { text: "![x](u)", caret: 7 },
    { text: "Line one\n\n![x](u)", caret: 17 },
    { text: "A\n\n![x](u)\n\nB", caret: 10 },
    { text: "abc\n\n![x](u)", caret: 12 },
    { text: "![x](u)\n\nabc", caret: 7 },
  ]);
  expect(r.messages.empty).toBe("No images yet. Upload one in Images.");
  expect(r.messages.failed).toBe("The images could not be loaded.");
});

// ---- E2E-02 .. E2E-07: the Markdown view ----

test("E2E-02: a pick in the Markdown view lands at the caret as its own block", async ({ browser }) => {
  seedImages([IMG_GREEN]);
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page);
    await showMarkdownBody(page);
    const TWO = "First paragraph.\n\nSecond paragraph.";
    const cases: { text: string; keys: string[]; value: string }[] = [
      { text: TWO, keys: ["Control+Home", "End"], value: "First paragraph.\n\n" + LINE_GREEN + "\n\nSecond paragraph." },
      { text: TWO, keys: ["Control+Home"], value: LINE_GREEN + "\n\nFirst paragraph.\n\nSecond paragraph." },
      { text: TWO, keys: ["Control+End", "Home"], value: "First paragraph.\n\n" + LINE_GREEN + "\n\nSecond paragraph." },
      { text: "Hello world", keys: ["Control+Home", ...Array(5).fill("ArrowRight")], value: "Hello\n\n" + LINE_GREEN + "\n\n world" },
      { text: "Hello world", keys: ["Control+End", ...Array(5).fill("Shift+ArrowLeft")], value: "Hello world\n\n" + LINE_GREEN },
    ];
    for (let i = 0; i < cases.length; i += 1) {
      const c = cases[i];
      await BodyBox(page).fill(c.text);
      for (const key of c.keys) await page.keyboard.press(key);
      await pick(page);
      await expect(Picker(page)).toHaveCount(0);
      await expect(BodyBox(page)).toBeFocused();
      await expect(BodyBox(page)).toHaveValue(c.value);
      if (i === 0) {
        const start = await BodyBox(page).evaluate((el) => (el as HTMLTextAreaElement).selectionStart);
        expect(start).toBe("First paragraph.\n\n".length + LINE_GREEN.length);
      }
    }
    expect(stored()).toEqual([]);
  } finally {
    await context.close();
  }
});

test("E2E-03: a post that opens in Markdown gets the image at the end, saves, and guards leaving", async ({ browser }) => {
  const base = baseUrlOf();
  seedImages([IMG_GREEN]);
  await seedPost(base, P_HTML);
  const { context, page } = await ownerPage(browser);
  try {
    await openPost(page, "Raw notes");
    await expect(BodyBox(page)).toBeVisible();
    await pick(page);
    const once = P_HTML.body + "\n\n" + LINE_GREEN;
    await expect(BodyBox(page)).toHaveValue(once);
    await expect(Unsaved(page)).toBeVisible();
    await expect(Saved(page)).toBeVisible({ timeout: 10000 });
    expect(stored()[0].data.body).toBe(once);

    await BodyBox(page).press("Control+End");
    await pick(page);
    const twice = once + "\n\n" + LINE_GREEN;
    await expect(BodyBox(page)).toHaveValue(twice);
    await FormButton(page, "Cancel").click();
    await expect(Prompt(page)).toBeVisible();
    await Stay(page).click();
    await expect(Prompt(page)).toHaveCount(0);
    await expect(BodyBox(page)).toHaveValue(twice);
  } finally {
    await context.close();
  }
});

test("E2E-04: an empty library says so and changes nothing", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page);
    await showMarkdownBody(page);
    await BodyBox(page).fill("Existing text");
    await openPicker(page);
    await expect(Picker(page).getByRole("status").filter({ hasText: "No images yet. Upload one in Images." })).toBeVisible();
    await expect(Picker(page).getByRole("listitem")).toHaveCount(0);
    await expect(BodyBox(page)).toHaveValue("Existing text");
    await ClosePicker(page).click();
    await expect(Picker(page)).toHaveCount(0);
    await expect(BodyBox(page)).toHaveValue("Existing text");
  } finally {
    await context.close();
  }
});

test("E2E-05: closing the picker without choosing leaves the draft untouched", async ({ browser }) => {
  const base = baseUrlOf();
  seedImages([IMG_GREEN]);
  await seedPost(base, P_PLAIN);
  const { context, page } = await ownerPage(browser);
  try {
    await openPost(page, "Hello world");
    await showMarkdownBody(page);
    for (const round of [1, 2, 3]) {
      await expect(Unsaved(page)).toHaveCount(0);
      await openPicker(page);
      if (round === 1) await page.keyboard.press("Escape");
      else if (round === 2) await ClosePicker(page).click();
      else await page.getByRole("textbox", { name: "Title", exact: true }).click();
      await expect(Picker(page)).toHaveCount(0);
      await expect(Unsaved(page)).toHaveCount(0);
      await expect(BodyBox(page)).toHaveValue(PLAIN_BODY);
      if (round < 3) await expect(InsertButton(page)).toBeFocused();
    }
    expect(stored()[0].data.body).toBe(PLAIN_BODY);
  } finally {
    await context.close();
  }
});

test("E2E-06: a failed library reports it and every opening reads the library again", async ({ browser }) => {
  const base = baseUrlOf();
  seedImages([IMG_GREEN]);
  await seedPost(base, P_PLAIN);
  const { context, page } = await ownerPage(browser);
  try {
    await openPost(page, "Hello world");
    await showMarkdownBody(page);
    await breakLibrary(page);
    await openPicker(page);
    await expect(Alert(page, "The images could not be loaded.")).toBeVisible();
    await expect(BodyBox(page)).toHaveValue(PLAIN_BODY);
    await expect(Picker(page).getByRole("listitem")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(Picker(page)).toHaveCount(0);

    await page.unroute(IMAGES_ROUTE);
    setLibrary([IMG_GREEN, IMG_POND]);
    await openPicker(page);
    await expect(PickImage(page, "greenhouse.png")).toBeVisible();
    await expect(PickImage(page, "pond.png")).toBeVisible();
    await expect(Picker(page).getByRole("listitem")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(Picker(page)).toHaveCount(0);

    setLibrary([IMG_GREEN]);
    await openPicker(page);
    await expect(PickImage(page, "greenhouse.png")).toBeVisible();
    await expect(PickImage(page, "pond.png")).toHaveCount(0);
    await expect(Picker(page).getByRole("listitem")).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-07: a picture is inserted once per opening", async ({ browser }) => {
  seedImages([IMG_GREEN]);
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page);
    await showMarkdownBody(page);
    await BodyBox(page).fill("Intro");
    await openPicker(page);
    await expect(PickImage(page, "greenhouse.png")).toBeVisible();
    await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const el = Array.from(dialog?.querySelectorAll("button") ?? []).find((b) => (b.textContent ?? "").includes("greenhouse.png"));
      if (!el) throw new Error("no picture button");
      el.click();
      el.click();
    });
    const once = "Intro\n\n" + LINE_GREEN;
    await expect(Picker(page)).toHaveCount(0);
    await expect(BodyBox(page)).toHaveValue(once);
    expect(((await BodyBox(page).inputValue()).match(/!\[greenhouse\.png\]\(/g) ?? []).length).toBe(1);
    await BodyBox(page).click();
    await page.keyboard.press("Control+End");
    await pick(page);
    await expect(BodyBox(page)).toHaveValue(once + "\n\n" + LINE_GREEN);
  } finally {
    await context.close();
  }
});
