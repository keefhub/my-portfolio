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

function writeDbAtomic(value: unknown): void {
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, DB_FILE);
}

function seedImages(images: Img[]): void {
  dbReset();
  writeDbAtomic({ images });
}

function setLibrary(images: Img[]): void {
  writeDbAtomic({ ...readDbFile(), images });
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

// ---- E2E-08 .. E2E-14: the visual editor ----

const PublishButton = (page: Page): Locator => Top(page).getByRole("button", { name: "Publish", exact: true });
const IMG_TAG = '<img src="' + U_GREEN + '" alt="greenhouse.png">';

async function expectSaved(page: Page): Promise<void> {
  await FormButton(page, "Save").click();
  await expect(page.getByText(ENTRY_SAVED).first()).toBeVisible();
}

test("E2E-08: a pick in the visual view inserts the image and it reaches the public page", async ({ browser }) => {
  const base = baseUrlOf();
  seedImages([IMG_GREEN, IMG_POND]);
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page, "Garden tour", "Excerpt", "garden-tour");
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "Published" });
    await Surface(page).click();
    await page.keyboard.type("Welcome");
    await expect(InsertButton(page)).toBeVisible({ timeout: 8000 });
    await expect(Toolbar(page).getByRole("button", { name: "Insert image" })).toHaveCount(0);
    await InsertButton(page).click();
    await expect(Picker(page)).toBeVisible();
    await expect(PickImage(page, "greenhouse.png")).toBeVisible();
    await expect(PickImage(page, "pond.png")).toBeVisible();
    await expect(Picker(page).getByRole("listitem")).toHaveCount(2);
    await expect(PickImage(page, "greenhouse.png").locator("img")).toHaveCount(1);
    await expect(PickImage(page, "greenhouse.png").locator("img")).toHaveAttribute("src", U_GREEN);
    await expect(Picker(page).locator('input[type="file"]')).toHaveCount(0);
    const box = await Picker(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(280);
    await PickImage(page, "greenhouse.png").click();
    await expect(Picker(page)).toHaveCount(0);
    await expect(Surface(page)).toContainText("Welcome");
    await expect(Surface(page).locator("img:not(.ProseMirror-separator)")).toHaveCount(1);
    await expect(Surface(page).locator("img:not(.ProseMirror-separator)")).toHaveAttribute("src", U_GREEN);
    await expect(Surface(page).locator("img:not(.ProseMirror-separator)")).toHaveAttribute("alt", "greenhouse.png");
    await ViewButton(page, "Markdown").click();
    const expected = "Welcome\n\n" + LINE_GREEN + "\n";
    await expect(BodyBox(page)).toHaveValue(expected);
    await expectSaved(page);
    expect(stored()[0].data.body).toBe(expected);
    await PublishButton(page).click();
    await expect(page.getByText(PUBLISH_OK).first()).toBeVisible();
    await expect.poll(async () => (await fetchText(base, "/blog/garden-tour/")).text, { timeout: 60000 }).toContain(IMG_TAG);
  } finally {
    await context.close();
  }
});

test("E2E-09: an inserted image saves, stays private until Publish, then goes live", async ({ browser }) => {
  const base = baseUrlOf();
  seedImages([IMG_GREEN]);
  await seedPost(base, P_PLAIN);
  await publish(base);
  await expect.poll(async () => (await fetchText(base, "/blog/hello-world/")).status, { timeout: 60000 }).toBe(200);
  const before = await mainHtml(browser, base, "/blog/hello-world/");
  const { context, page } = await ownerPage(browser);
  try {
    await openPost(page, "Hello world");
    await pick(page);
    await expect(Surface(page).locator("img:not(.ProseMirror-separator)")).toHaveCount(1);
    await expect(Surface(page).locator("img:not(.ProseMirror-separator)")).toHaveAttribute("alt", "greenhouse.png");
    await expectSaved(page);
    const body = stored()[0].data.body;
    expect(body).toContain(LINE_GREEN);
    expect(body).toMatch(/Some \*\*bold\*\* text\.\n\n!\[greenhouse\.png\]\(.+\)\n$/);
    const after = await mainHtml(browser, base, "/blog/hello-world/");
    expect(after).toBe(before);
    await publish(base);
    await expect.poll(async () => (await fetchText(base, "/blog/hello-world/")).text, { timeout: 60000 }).toContain(IMG_TAG);
  } finally {
    await context.close();
  }
});

test("E2E-10: the image lands in its own paragraph wherever the caret is", async ({ browser }) => {
  seedImages([IMG_GREEN]);
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page);
    type Spot = "none" | "split" | "li-end" | "h2-end" | "range";
    const place = (spot: Spot): Promise<void> =>
      Surface(page).evaluate((root, which) => {
        if (which === "none") return;
        const textOf = (el: Element | null): Text => {
          if (!el) throw new Error("no element");
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          const node = walker.nextNode();
          if (!node) throw new Error("no text node");
          return node as Text;
        };
        const sel = window.getSelection();
        if (!sel) throw new Error("no selection");
        const range = document.createRange();
        if (which === "split") {
          range.setStart(textOf(root.querySelector("p")), 5);
          range.collapse(true);
        } else if (which === "li-end") {
          const node = textOf(Array.from(root.querySelectorAll("li")).pop() ?? null);
          range.setStart(node, node.length);
          range.collapse(true);
        } else if (which === "h2-end") {
          const node = textOf(root.querySelector("h2"));
          range.setStart(node, node.length);
          range.collapse(true);
        } else {
          const node = textOf(root.querySelector("p"));
          range.setStart(node, 0);
          range.setEnd(node, 4);
        }
        sel.removeAllRanges();
        sel.addRange(range);
      }, spot);
    const cases: { text: string; spot: Spot; value: string }[] = [
      { text: "", spot: "none", value: LINE_GREEN + "\n" },
      { text: "HelloWorld", spot: "split", value: "Hello\n\n" + LINE_GREEN + "\n\nWorld\n" },
      { text: "- one\n- two", spot: "li-end", value: "* one\n* two\n\n" + LINE_GREEN + "\n" },
      { text: "## Notes", spot: "h2-end", value: "## Notes\n\n" + LINE_GREEN + "\n" },
      { text: "KeepThis", spot: "range", value: "Keep\n\n" + LINE_GREEN + "\n\nThis\n" },
    ];
    for (const c of cases) {
      await showMarkdownBody(page);
      await BodyBox(page).fill(c.text);
      await ViewButton(page, "Visual").click();
      await expect(Surface(page)).toBeVisible();
      await Surface(page).click();
      await place(c.spot);
      await pick(page);
      await expect(Picker(page)).toHaveCount(0);
      await ViewButton(page, "Markdown").click();
      await expect(BodyBox(page)).toHaveValue(c.value);
    }
  } finally {
    await context.close();
  }
});

test("E2E-11: on a 375 px screen the picker fits and the pick works", async ({ browser }) => {
  seedImages([IMG_GREEN]);
  const { context, page } = await ownerPage(browser, 375, 800);
  try {
    await openNewPost(page);
    await Surface(page).click();
    const inBounds = (box: { x: number; width: number } | null): void => {
      expect(box).not.toBeNull();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(375);
    };
    await expect(InsertButton(page)).toBeVisible({ timeout: 8000 });
    const insertBox = await InsertButton(page).boundingBox();
    inBounds(insertBox);
    expect(insertBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await InsertButton(page).click();
    await expect(Picker(page)).toBeVisible();
    inBounds(await Picker(page).boundingBox());
    const pictureBox = await PickImage(page, "greenhouse.png").boundingBox();
    inBounds(pictureBox);
    expect(pictureBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    const closeBox = await ClosePicker(page).boundingBox();
    inBounds(closeBox);
    expect(closeBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    const widths = (): Promise<number[]> => page.evaluate(() => [document.documentElement.scrollWidth, document.body.scrollWidth]);
    for (const w of await widths()) expect(w).toBeLessThanOrEqual(375);
    await PickImage(page, "greenhouse.png").click();
    await expect(Picker(page)).toHaveCount(0);
    for (const w of await widths()) expect(w).toBeLessThanOrEqual(375);
    await expect(Surface(page).locator("img:not(.ProseMirror-separator)")).toHaveCount(1);
    await expect(Surface(page).locator("img:not(.ProseMirror-separator)")).toHaveAttribute("alt", "greenhouse.png");
  } finally {
    await context.close();
  }
});

test("E2E-12: the button is in both views and is disabled while saving", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page, "Slow save", "Slow", "slow-save");
    await Surface(page).click();
    await page.keyboard.type("Body text");
    await expect(Toolbar(page).getByRole("button")).toHaveCount(7);
    await expect(page.getByRole("group", { name: "Body view" }).getByRole("button")).toHaveCount(2);
    await expect(InsertButton(page)).toBeVisible({ timeout: 8000 });
    await ViewButton(page, "Markdown").click();
    await expect(InsertButton(page)).toBeVisible();
    await ViewButton(page, "Visual").click();
    await expect(Surface(page)).toBeVisible();
    await page.route("**/api/admin/blog-posts/**", async (route) => {
      if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await FormButton(page, "Save").click();
    await expect(InsertButton(page)).toBeDisabled({ timeout: 1000 });
    await expect(page.getByText(ENTRY_SAVED).first()).toBeVisible();
    await openPost(page, "Slow save");
    await expect(InsertButton(page)).toBeVisible();
    await expect(InsertButton(page)).toBeEnabled();
  } finally {
    await context.close();
  }
});

test("E2E-13: an empty, changed or failed library never changes the draft", async ({ browser }) => {
  const base = baseUrlOf();
  seedImages([]);
  await seedPost(base, P_PLAIN);
  const { context, page } = await ownerPage(browser);
  try {
    await openPost(page, "Hello world");
    await expect(Surface(page)).toBeVisible();
    const untouched = async (): Promise<void> => {
      await expect(Unsaved(page)).toHaveCount(0);
      await expect(Surface(page)).toContainText("Some bold text.");
    };
    await openPicker(page);
    await expect(Status(page, "No images yet. Upload one in Images.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(Picker(page)).toHaveCount(0);
    await untouched();

    setLibrary([IMG_GREEN]);
    await openPicker(page);
    await expect(PickImage(page, "greenhouse.png")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(Picker(page)).toHaveCount(0);
    await untouched();

    await breakLibrary(page);
    await openPicker(page);
    await expect(Alert(page, "The images could not be loaded.")).toBeVisible();
    await untouched();
    await page.keyboard.press("Escape");
    await expect(Picker(page)).toHaveCount(0);
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue(PLAIN_BODY);
  } finally {
    await context.close();
  }
});

test("E2E-14: an image in a draft stays private and a post outside the picker is untouched", async ({ browser }) => {
  const base = baseUrlOf();
  seedImages([IMG_GREEN]);
  await seedPost(base, P_DRAFT);
  await seedPost(base, P_OTHER);
  const OUTSIDE_BODY = "Outside\n\n![remote](https://example.com/outside.png)";
  await seedPost(base, { title: "Outside picture", slug: "outside-picture", date: "2026-03-05", draft: false, body: OUTSIDE_BODY });
  await publish(base);
  const { context, page } = await ownerPage(browser);
  try {
    // Part 1: the draft gets the image and stays private.
    await openPost(page, "Work in progress");
    await pick(page);
    await expectSaved(page);
    await PublishButton(page).click();
    await expect.poll(async () => (await fetchText(base, "/rss.xml")).text, { timeout: 60000 }).toContain("Visible post");
    expect((await fetchText(base, "/blog/work-in-progress/")).status).toBe(404);
    expect((await fetchText(base, "/blog/")).text).not.toContain("Work in progress");
    expect((await fetchText(base, "/rss.xml")).text).not.toContain("work-in-progress");
    expect((await fetchText(base, "/sitemap.xml")).text).not.toContain("work-in-progress");
    const draft = stored().find((p) => p.slug === "work-in-progress");
    expect(draft?.status).toBe("draft");
    expect(draft?.data.body).toContain(LINE_GREEN);

    // Part 2: the library is empty later, the saved image is still in the body.
    await page.waitForLoadState("networkidle");
    setLibrary([]);
    await page.reload();
    await Go(page, "Posts");
    await openPost(page, "Work in progress");
    await showMarkdownBody(page);
    expect(await BodyBox(page).inputValue()).toContain(LINE_GREEN);

    // Part 3: another post is saved unedited and the library comes back.
    await FormButton(page, "Cancel").click();
    if (await Prompt(page).isVisible({ timeout: 1500 }).catch(() => false)) await Leave(page).click();
    await expect(Row(page, "Outside picture")).toBeVisible();
    await openPost(page, "Outside picture");
    await expectSaved(page);
    await expect(page.getByText(/could not be saved/i)).toHaveCount(0);
    setLibrary([IMG_GREEN]);
    expect(stored().find((p) => p.slug === "outside-picture")?.data.body).toBe(OUTSIDE_BODY);
    await openPost(page, "Outside picture");
    await openPicker(page);
    await expect(Picker(page).getByRole("listitem")).toHaveCount(1);
    await expect(PickImage(page, "greenhouse.png")).toBeVisible();
  } finally {
    await context.close();
  }
});

// ---- E2E-15: static guards ----

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test("E2E-15: no dependency, route or public file changes and the new files hold the boundaries", async () => {
  // Only the three @dnd-kit packages and the lockfile keys under node_modules/@dnd-kit/ may differ from the base commit.
  const stripDnd = (pkgText: string, lockText: string): { pkg: unknown; lock: unknown } => {
    const pkg = JSON.parse(pkgText) as { dependencies?: Record<string, string> };
    for (const name of ["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities"]) delete pkg.dependencies?.[name];
    const lock = JSON.parse(lockText) as { packages: Record<string, { dependencies?: Record<string, string> }> };
    for (const key of Object.keys(lock.packages)) if (key.startsWith("node_modules/@dnd-kit/")) delete lock.packages[key];
    for (const name of ["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities"]) delete lock.packages[""]?.dependencies?.[name];
    return { pkg, lock };
  };
  const showBase = (file: string): string => {
    const shown = spawnSync("git", ["show", "0f6cfb9:" + file], { encoding: "utf8", cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
    expect(shown.status, shown.stderr).toBe(0);
    return shown.stdout;
  };
  const nowDeps = stripDnd(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"), fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
  const baseDeps = stripDnd(showBase("package.json"), showBase("package-lock.json"));
  expect(nowDeps.pkg).toEqual(baseDeps.pkg);
  expect(nowDeps.lock).toEqual(baseDeps.lock);

  const grep = spawnSync("git", ["grep", "-l", "@milkdown", "--", "src"], { encoding: "utf8", cwd: ROOT });
  expect(grep.stdout.split("\n").filter((l) => l !== "")).toEqual(["src/app/components/admin/PostBodyVisual.tsx"]);

  const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");
  const rules = read("src/lib/admin/postImages.ts");
  const picker = read("src/app/components/admin/PostImagePicker.tsx");
  const css = read("src/app/components/admin/imagePicker.module.css");
  const field = read("src/app/components/admin/PostBodyField.tsx");
  for (const text of [rules, picker, css, field]) {
    expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text).not.toMatch(/\b(rgba?|hsla?|oklch|oklab|color-mix)\(/);
    expect(text).not.toMatch(/\bdark:/);
  }
  expect(rules.split("\n").filter((l) => /^import/.test(l))).toEqual([]);
  expect(picker).toMatch(/from\s+["']\.\/PickerSurface["']/);
  expect(picker).toMatch(/from\s+["']@\/lib\/admin\/imagesClient["']/);
  expect(picker).toMatch(/from\s+["']@\/lib\/admin\/postImages["']/);
  expect(picker).not.toContain("@milkdown");
  expect(picker).not.toContain("PostBodyVisual");
  expect(field).toContain('import("./PostBodyVisual")');
  const staticImports = field.split("\n").filter((l) => /^import\b.*from\s+["']\.\/PostBodyVisual["']/.test(l) && !/^import type\b/.test(l));
  expect(staticImports).toEqual([]);

  const allowed = ["src/app/components/admin/", "src/lib/admin/", "src/app/bright-warm-greenhouse/"];
  const names = ["postImages", "PostImagePicker", "imagePicker.module"];
  const offenders: string[] = [];
  for (const file of walkFiles(path.join(ROOT, "src"))) {
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    if (allowed.some((a) => rel.startsWith(a))) continue;
    if (!/\.(tsx?|css|mjs|js|json)$/.test(rel)) continue;
    const text = fs.readFileSync(file, "utf8");
    if (names.some((n) => text.includes(n))) offenders.push(rel);
  }
  expect(offenders).toEqual([]);

  expect(css).toMatch(/var\(--surface-alt\)/);
  expect(css).toMatch(/var\(--border-strong\)/);
  expect(css).toMatch(/var\(--foreground\)/);
  const reference = read("Reference.md");
  expect(reference).toContain("PostImagePicker");
  expect(reference).toContain("postImages.ts");
});

// ---- E2E-16: theme tokens in the open picker ----

test("E2E-16: the picker uses theme tokens in light and dark", async ({ browser }) => {
  const backgrounds: string[] = [];
  for (const theme of ["light", "dark"]) {
    seedImages([IMG_GREEN]);
    const { context, page } = await ownerPage(browser, 1280, 800, (p) => {
      void p.addInitScript((t) => {
        try {
          localStorage.setItem("theme", t);
        } catch {
          // storage unavailable: the page falls back to its default theme
        }
      }, theme);
    });
    try {
      await openNewPost(page);
      await showMarkdownBody(page);
      await openPicker(page);
      await expect(PickImage(page, "greenhouse.png")).toBeVisible();
      const seen = await page.evaluate(() => {
        const probeStyle = (property: "backgroundColor" | "color", value: string): string => {
          const div = document.createElement("div");
          div.style[property] = value;
          document.body.appendChild(div);
          const computed = getComputedStyle(div)[property];
          div.remove();
          return computed;
        };
        const dialog = Array.from(document.querySelectorAll('[role="dialog"]')).find((d) => d.getAttribute("aria-label") === "Choose an image" || d.textContent?.includes("Choose an image"));
        const button = dialog ? Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.trim() === "greenhouse.png" || b.getAttribute("aria-label") === "greenhouse.png") : undefined;
        return {
          background: dialog ? getComputedStyle(dialog).backgroundColor : "missing",
          color: button ? getComputedStyle(button).color : "missing",
          wantBackground: probeStyle("backgroundColor", "var(--surface)"),
          wantColor: probeStyle("color", "var(--foreground)"),
          theme: document.documentElement.getAttribute("data-theme"),
        };
      });
      expect(seen.background, theme + " background").toBe(seen.wantBackground);
      expect(seen.color, theme + " colour").toBe(seen.wantColor);
      if (theme === "dark") expect(seen.theme).toBe("dark");
      backgrounds.push(seen.background);
    } finally {
      await context.close();
    }
  }
  expect(backgrounds[0]).not.toBe(backgrounds[1]);
});
