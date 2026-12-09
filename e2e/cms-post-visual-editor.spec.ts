import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { RECHARTS_LOCK_KEYS, RECHARTS_NAME, WEB_PUSH_LOCK_KEYS, WEB_PUSH_NAME } from "./support/dependencySet";

// Named waits for negative assertions (used by later Steps).
export const BEFORE_DUE = 1200;
export const AFTER_DUE = 3500;

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const ROOT = process.cwd();
const OLD_BACKEND = "fire" + "base";
const BASE_COMMIT = "89e2b170134a99d4533a8c0ab654fe55f763c9ab";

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

function dbBreak(): void {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...readDbFile(), unreachable: true }));
}

function dbRestore(): void {
  const { unreachable: _unreachable, ...rest } = readDbFile();
  void _unreachable;
  fs.writeFileSync(DB_FILE, JSON.stringify(rest));
}

const MILKDOWN_LOCK_KEYS: string[] = [
  "node_modules/@milkdown/core",
  "node_modules/@milkdown/ctx",
  "node_modules/@milkdown/exception",
  "node_modules/@milkdown/plugin-history",
  "node_modules/@milkdown/preset-commonmark",
  "node_modules/@milkdown/prose",
  "node_modules/@milkdown/transformer",
  "node_modules/@milkdown/utils",
  "node_modules/@milkdown/utils/node_modules/nanoid",
  "node_modules/mdast-util-definitions",
  "node_modules/orderedmap",
  "node_modules/prosemirror-changeset",
  "node_modules/prosemirror-commands",
  "node_modules/prosemirror-dropcursor",
  "node_modules/prosemirror-gapcursor",
  "node_modules/prosemirror-history",
  "node_modules/prosemirror-inputrules",
  "node_modules/prosemirror-keymap",
  "node_modules/prosemirror-model",
  "node_modules/prosemirror-schema-list",
  "node_modules/prosemirror-state",
  "node_modules/prosemirror-tables",
  "node_modules/prosemirror-transform",
  "node_modules/prosemirror-view",
  "node_modules/remark",
  "node_modules/remark-inline-links",
  "node_modules/rope-sequence",
  "node_modules/w3c-keyname",
];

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

// Shows the Markdown view of the post form and waits for the textbox "Body".
export async function showMarkdownBody(page: Page): Promise<void> {
  const surface = page.getByRole("textbox", { name: "Post text", exact: true });
  const bodyBox = page.getByRole("textbox", { name: "Body", exact: true });
  await expect(surface.or(bodyBox)).toBeVisible();
  if (await surface.isVisible()) {
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
  }
  await expect(bodyBox).toBeVisible();
}

// The posts stored in the stand-in database.
export function dbPosts(): { slug: string; status: string; data: unknown }[] {
  return (readDbFile().blog_posts ?? []) as { slug: string; status: string; data: unknown }[];
}

const HELPERS_IN_USE = [cookieOf, apiCall, ownerPage, Go, Nav, Bar, Sheet, Saved, Unsaved, Prompt, Stay, Leave, Row, Edit, dbReset, dbBreak, dbRestore, publish, showMarkdownBody, dbPosts, BEFORE_DUE, AFTER_DUE, PANEL, OLD_BACKEND];
void HELPERS_IN_USE;

const DND_NAMES = ["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities"];
const DND_LOCK_KEYS = ["node_modules/@dnd-kit/accessibility", "node_modules/@dnd-kit/core", "node_modules/@dnd-kit/sortable", "node_modules/@dnd-kit/utilities"];
const FIVE = ["@milkdown/core", "@milkdown/preset-commonmark", "@milkdown/plugin-history", "@milkdown/utils", "@milkdown/prose"];
const BEFORE_NAMES = [
  "@eslint/eslintrc", "@playwright/test", "@tailwindcss/postcss", "@tailwindcss/typography", "@types/node", "@types/react", "@types/react-dom",
  "eslint", "eslint-config-next", "framer-motion", "gray-matter", "lucide-react", "next", "next-auth", "postgres", "react", "react-dom",
  "rehype-autolink-headings", "rehype-highlight", "rehype-raw", "rehype-slug", "rehype-stringify", "remark-gfm", "remark-parse", "remark-rehype",
  "server-only", "tailwindcss", "tsx", "typescript", "unified",
];

test("E2E-01: the five Milkdown packages are the only dependencies added, pinned exactly", async () => {
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  for (const name of FIVE) expect(pkg.dependencies?.[name], name).toBe("7.23.1");
  const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})].sort();
  expect(names).toEqual([...BEFORE_NAMES, ...FIVE, ...DND_NAMES, RECHARTS_NAME, WEB_PUSH_NAME].sort());
  expect(names.filter((n) => /tiptap/i.test(n))).toEqual([]);

  const lockText = fs.readFileSync("package-lock.json", "utf8");
  const lock = JSON.parse(lockText) as { packages: Record<string, { version?: string }> };
  for (const name of FIVE) expect(lock.packages["node_modules/" + name]?.version, name).toBe("7.23.1");

  const shown = spawnSync("git", ["show", `${BASE_COMMIT}:package-lock.json`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  expect(shown.status).toBe(0);
  const baseKeys = new Set(Object.keys((JSON.parse(shown.stdout) as { packages: Record<string, unknown> }).packages));
  const added = Object.keys(lock.packages).filter((k) => !baseKeys.has(k)).sort();
  expect(added).toEqual([...MILKDOWN_LOCK_KEYS, ...DND_LOCK_KEYS, ...RECHARTS_LOCK_KEYS, ...WEB_PUSH_LOCK_KEYS].sort());
  expect(MILKDOWN_LOCK_KEYS).toEqual([...MILKDOWN_LOCK_KEYS].sort());

  expect(lockText.toLowerCase().includes(OLD_BACKEND)).toBe(false);
  expect(lockText.toLowerCase().includes("tiptap")).toBe(false);
  const banned = /^(react-day-picker|react-datepicker|date-fns|dayjs|moment|luxon|flatpickr|pikaday|@internationalized\/date|@mui\/x-date-pickers|rc-picker|react-calendar)$/;
  const lockNames = Object.keys(lock.packages)
    .filter((k) => /^node_modules\/[^/]+$|^node_modules\/@[^/]+\/[^/]+$/.test(k))
    .map((k) => k.slice("node_modules/".length));
  expect(lockNames.filter((n) => banned.test(n))).toEqual([]);
});

// Loading postBody.ts in the Playwright process fails (ESM-only packages behind ../markdown: "module not been linked"),
// so the same calls run in a child process of tsx and the results come back as JSON.
function runRules(): {
  html: boolean[];
  match: boolean[];
  safe: boolean[];
  unsafe: boolean[];
  messages: { markdownOnly: string; linkRequired: string };
} {
  const script = `
    import { bodyHasRawHtml, bodyRenderMatches, isSafeLinkAddress, POST_BODY_MESSAGES } from ${JSON.stringify(path.resolve("src/lib/admin/postBody.ts"))};
    const main = async () => {
      const html = ["<div>x</div>", "text <kbd>k</kbd> more", "\`\`\`html\\n<div>x</div>\\n\`\`\`", "plain **bold**"].map(bodyHasRawHtml);
      const match = [await bodyRenderMatches("- a\\n- b", "* a\\n* b\\n"), await bodyRenderMatches("# T", "## T\\n")];
      const safe = ["https://example.com/a", "mailto:a@b.test", "/blog/x/", "#top"].map(isSafeLinkAddress);
      const unsafe = ["javascript:alert(1)", "  JaVaScRiPt:alert(1)", "data:text/html,x", "", "   "].map(isSafeLinkAddress);
      process.stdout.write("RESULT" + JSON.stringify({ html, match, safe, unsafe, messages: { markdownOnly: POST_BODY_MESSAGES.markdownOnly, linkRequired: POST_BODY_MESSAGES.linkRequired } }));
    };
    main();
  `;
  const run = spawnSync(path.resolve("node_modules/.bin/tsx"), ["-e", script], { encoding: "utf8", cwd: ROOT });
  expect(run.status, run.stderr).toBe(0);
  return JSON.parse(run.stdout.slice(run.stdout.indexOf("RESULT") + "RESULT".length));
}

test("E2E-02: the pure body rules decide as the editor needs", async () => {
  const r = runRules();
  expect(r.html).toEqual([true, true, false, false]);
  expect(r.match).toEqual([true, false]);
  expect(r.safe).toEqual([true, true, true, true]);
  expect(r.unsafe).toEqual([false, false, false, false, false]);
  expect(r.messages.markdownOnly).toBe("This post is edited as Markdown because its body has content the visual editor cannot keep.");
  expect(r.messages.linkRequired).toBe("Enter a link address");
});


// ---- Phase B: the editor in the panel ----

const SAVE_FAILED = "The entry could not be saved. Try again, and check that you are signed in as the owner.";
const BODY_REQUIRED = "Enter the post body";
const ENTRY_SAVED = "Entry saved";
const PUBLISH_OK = "Published. Visitors will see the changes within a minute.";
const MARKER = "ProseMirror";
const MARKDOWN_ONLY = "This post is edited as Markdown because its body has content the visual editor cannot keep.";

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

test("E2E-03: the owner writes a post visually and visitors see the formatting", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page, "Release notes", "What changed", "release-notes");
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "Published" });
    const surface = Surface(page);
    await surface.click();
    const tool = (name: string): Locator => Toolbar(page).getByRole("button", { name, exact: true });
    await tool("Heading").click();
    await page.keyboard.type("Release heading");
    await page.keyboard.press("Enter");
    await tool("Bold").click();
    await page.keyboard.type("strong phrase");
    await tool("Bold").click();
    await page.keyboard.type(" and ");
    await tool("Italic").click();
    await page.keyboard.type("slanted phrase");
    await tool("Italic").click();
    await page.keyboard.press("Enter");
    await tool("Bulleted list").click();
    await page.keyboard.type("first item");
    await page.keyboard.press("Enter");
    await page.keyboard.type("second item");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Read the docs");
    for (let i = 0; i < 4; i += 1) await page.keyboard.press("Shift+ArrowLeft");
    await tool("Link").click();
    await page.getByRole("textbox", { name: "Link address", exact: true }).fill("https://example.com/docs");
    await FormButton(page, "Apply link").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await tool("Code").click();
    await page.keyboard.type("npm run build");
    await FormButton(page, "Save").click();
    await expect(page.getByText(ENTRY_SAVED)).toBeVisible();
    await Top(page).getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText(PUBLISH_OK)).toBeVisible();

    const body = stored()[0].data.body;
    expect(body).toContain("## Release heading");
    expect(body).toContain("**strong phrase**");
    expect(body).toContain("*slanted phrase*");
    expect(body).toContain("[docs](https://example.com/docs)");
    expect(body).toContain("`npm run build`");

    await expect
      .poll(async () => (await fetchText(base, "/blog/release-notes/")).text, { timeout: 60000 })
      .toMatch(/<h2[^>]*>Release heading/);
    const html = (await fetchText(base, "/blog/release-notes/")).text;
    expect(html).toContain("<strong>strong phrase</strong>");
    expect(html).toContain("<em>slanted phrase</em>");
    expect(html).toContain('<a href="https://example.com/docs">docs</a>');
    expect(html).toMatch(/<li>(<p>)?first item/);
    expect(html).toMatch(/<li>(<p>)?second item/);
    expect(html).toMatch(/<code[^>]*>npm run build<\/code>/);
  } finally {
    await context.close();
  }
});

test("E2E-04: switching views keeps the text and saves nothing", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page, "Switch post", "Switching", "switch-post");
    await Surface(page).click();
    await page.keyboard.type("## Notes");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Some **bold** phrase");
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue("## Notes\n\nSome **bold** phrase\n");
    await page.keyboard.press("Control+End");
    await BodyBox(page).pressSequentially("\nAdded line");
    await expect(BodyBox(page)).toHaveValue("## Notes\n\nSome **bold** phrase\n\nAdded line");
    await ViewButton(page, "Visual").click();
    await expect(Surface(page)).toBeVisible();
    await expect(Surface(page).locator("h2")).toHaveText("Notes");
    await expect(Surface(page).locator("strong")).toHaveText("bold");
    await expect(Surface(page)).toContainText("Added line");
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue("## Notes\n\nSome **bold** phrase\n\nAdded line");
    expect(stored()).toEqual([]);
  } finally {
    await context.close();
  }
});

test("E2E-05: the toolbar offers exactly the seven controls and lists and headings write Markdown", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page);
    await Surface(page).click();
    await Toolbar(page).getByRole("button", { name: "Numbered list", exact: true }).click();
    await page.keyboard.type("one");
    await page.keyboard.press("Enter");
    await page.keyboard.type("two");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await Toolbar(page).getByRole("button", { name: "Heading", exact: true }).click();
    await page.keyboard.type("Big");
    const names = await Toolbar(page).getByRole("button").evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label") ?? (n.textContent ?? "").trim()));
    expect(names).toEqual(["Heading", "Bold", "Italic", "Bulleted list", "Numbered list", "Link", "Code"]);
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue("1. one\n2. two\n\n## Big\n");
  } finally {
    await context.close();
  }
});

test("E2E-06: opening a post visually and switching views changes nothing", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_PLAIN);
  await publish(base);
  await expect
    .poll(async () => (await fetchText(base, "/blog/hello-world/")).text, { timeout: 60000 })
    .toContain("Some");
  let before = "";
  await expect
    .poll(async () => {
      before = await mainHtml(browser, base, "/blog/hello-world/");
      return before.includes("Some");
    }, { timeout: 60000 })
    .toBe(true);

  const { context, page } = await ownerPage(browser);
  try {
    await expect(Top(page)).toContainText("No changes waiting");
    await openPost(page, "Hello world");
    await expect(Surface(page)).toBeVisible();
    await expect(Surface(page).locator("h1")).toHaveText("Hello");
    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/admin/blog-posts/") && (r.method() === "POST" || r.method() === "PUT")) sent.push(r.method() + " " + r.url());
    });
    await page.waitForTimeout(AFTER_DUE);
    expect(sent).toEqual([]);
    await expect(Unsaved(page)).toHaveCount(0);
    await expect(Top(page)).toContainText("No changes waiting");

    const original = P_PLAIN.body;
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue(original);
    await expect(Unsaved(page)).toHaveCount(0);
    await ViewButton(page, "Visual").click();
    await expect(Surface(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue(original);
    await expect(Unsaved(page)).toHaveCount(0);

    await FormButton(page, "Save").click();
    await expect(page.getByText(ENTRY_SAVED)).toBeVisible();
    await Top(page).getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText(PUBLISH_OK)).toBeVisible();
    expect(stored()[0].data.body).toBe(original);
    await expect
      .poll(async () => await mainHtml(browser, base, "/blog/hello-world/"), { timeout: 60000 })
      .toBe(before);
  } finally {
    await context.close();
  }
});

test("E2E-07: a post with raw HTML opens as Markdown and loads no editor code", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_HTML);
  await publish(base);
  await expect
    .poll(async () => (await fetchText(base, "/blog/raw-notes/")).text, { timeout: 60000 })
    .toContain('<div class="callout">Raw block</div>');

  const hits: string[] = [];
  const reads: Promise<void>[] = [];
  const { context, page } = await ownerPage(browser, 1280, 800, (p) => {
    p.on("response", (response) => {
      if (!new URL(response.url()).pathname.endsWith(".js")) return;
      reads.push(
        response.text().then((text) => {
          if (text.includes(MARKER)) hits.push(response.url());
        }, () => undefined),
      );
    });
  });
  try {
    await openPost(page, "Raw notes");
    await expect(BodyBox(page)).toBeVisible();
    await expect(BodyBox(page)).toHaveValue(P_HTML.body);
    await expect(Status(page, MARKDOWN_ONLY)).toBeVisible();
    await expect(ViewButton(page, "Visual")).toBeDisabled();
    await expect(Surface(page)).toHaveCount(0);
    await Promise.all(reads);
    expect(hits).toEqual([]);
    await FormButton(page, "Cancel").click();
    expect((await fetchText(base, "/blog/raw-notes/")).text).toContain('<div class="callout">Raw block</div>');
    expect(stored()[0].data.body).toBe(P_HTML.body);
  } finally {
    await context.close();
  }
});

test("E2E-08: public pages carry no editor code", async ({ browser }) => {
  void browser;
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_PLAIN);
  await publish(base);
  await expect
    .poll(async () => (await fetchText(base, "/blog/hello-world/")).status, { timeout: 60000 })
    .toBe(200);
  for (const address of ["/", "/blog/", "/blog/hello-world/"]) {
    const page = await fetchText(base, address);
    expect(page.status).toBe(200);
    const scripts = [...new Set(page.text.match(/\/_next\/static\/[^"' \\]+\.js/g) ?? [])];
    expect(scripts.length, address).toBeGreaterThanOrEqual(3);
    expect(page.text).not.toMatch(/ProseMirror/);
    expect(page.text).not.toMatch(/milkdown/i);
    for (const script of scripts) {
      const reply = await fetchText(base, script);
      expect(reply.text, script).not.toMatch(/ProseMirror/);
      expect(reply.text, script).not.toMatch(/milkdown/i);
    }
    if (address === "/blog/hello-world/") {
      expect(page.text).toContain("Some");
      expect(page.text).toContain("Hello");
    }
    if (address === "/blog/") expect(page.text).toContain("Hello world");
  }
});

test("E2E-09: the editor code loads only when a post is opened", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_PLAIN);
  const found: string[] = [];
  const reads: Promise<void>[] = [];
  const { context, page } = await ownerPage(browser, 1280, 800, (p) => {
    p.on("response", (response) => {
      if (!new URL(response.url()).pathname.endsWith(".js")) return;
      reads.push(
        response.text().then((text) => {
          if (text.includes(MARKER)) found.push(response.url());
        }, () => undefined),
      );
    });
  });
  try {
    await Go(page, "Posts");
    await expect(Row(page, "Hello world")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await Promise.all(reads);
    expect(found.length).toBe(0);
    await Edit(Row(page, "Hello world")).click();
    await expect(Surface(page)).toBeVisible({ timeout: 8000 });
    await Promise.all(reads);
    expect(found.length).toBeGreaterThanOrEqual(1);
    for (const url of found) expect(url).toContain("/_next/static/");
  } finally {
    await context.close();
  }
});

test("E2E-10: the link form validates the address and links the selection", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page);
    await Surface(page).click();
    await page.keyboard.type("Check docs");
    for (let i = 0; i < 4; i += 1) await page.keyboard.press("Shift+ArrowLeft");
    await Toolbar(page).getByRole("button", { name: "Link", exact: true }).click();
    const group = page.getByRole("group", { name: "Link", exact: true });
    await expect(group).toBeVisible();
    const address = group.getByRole("textbox", { name: "Link address", exact: true });
    await expect(address).toBeVisible();
    await FormButton(page, "Apply link").click();
    await expect(Alert(page, "Enter a link address").first()).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: /^Enter a link address$/ })).toBeVisible();
    await address.fill("javascript:alert(1)");
    await FormButton(page, "Apply link").click();
    await expect(page.getByRole("alert").filter({ hasText: /^Enter a link address that is not a script$/ })).toBeVisible();
    await FormButton(page, "Cancel link").click();
    await expect(page.getByRole("group", { name: "Link", exact: true })).toHaveCount(0);
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue("Check docs\n");
    await ViewButton(page, "Visual").click();
    await expect(Surface(page)).toBeVisible();
    await Surface(page).click();
    await page.keyboard.press("End");
    for (let i = 0; i < 4; i += 1) await page.keyboard.press("Shift+ArrowLeft");
    await Toolbar(page).getByRole("button", { name: "Link", exact: true }).click();
    await page.getByRole("textbox", { name: "Link address", exact: true }).fill("https://example.com/docs");
    await FormButton(page, "Apply link").click();
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue("Check [docs](https://example.com/docs)\n");
  } finally {
    await context.close();
  }
});

test("E2E-11: an empty body is refused and the surface is marked invalid", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page, "No body", "Nothing", "no-body");
    await FormButton(page, "Save").click();
    const alert = page.getByRole("alert").filter({ hasText: /^Enter the post body$/ });
    await expect(alert).toBeVisible();
    await expect(alert).toHaveAttribute("id", "blog-body-error");
    await expect(Surface(page)).toHaveAttribute("aria-invalid", "true");
    await expect(Surface(page)).toHaveAttribute("aria-describedby", "blog-body-error");
    expect(stored()).toEqual([]);
    await expect(page.getByText(ENTRY_SAVED)).toHaveCount(0);
    void BODY_REQUIRED;
  } finally {
    await context.close();
  }
});

test("E2E-12: a failed save keeps the owner's text", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_PLAIN);
  const { context, page } = await ownerPage(browser);
  try {
    await openPost(page, "Hello world");
    await expect(Surface(page)).toBeVisible();
    dbBreak();
    await Surface(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Added paragraph");
    await FormButton(page, "Save").click();
    const failure = Alert(page, "could not be saved");
    await expect(failure).toBeVisible();
    await expect(failure).toHaveText(SAVE_FAILED);
    dbRestore();
    await expect(Surface(page)).toContainText("Added paragraph");
    await expect(page.getByRole("heading", { level: 3, name: "Edit entry" })).toBeVisible();
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toHaveValue(/Added paragraph/);
    expect(stored()[0].data.body).toBe(P_PLAIN.body);
    expect((await fetchText(base, "/blog/hello-world/")).text).not.toContain("Added paragraph");
  } finally {
    await context.close();
  }
});

test("E2E-13: a draft stays out of the public site after a visual edit and Publish", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_DRAFT);
  await seedPost(base, P_OTHER);
  await publish(base);
  await expect
    .poll(async () => (await fetchText(base, "/blog/")).text, { timeout: 60000 })
    .toContain("Visible post");
  const { context, page } = await ownerPage(browser);
  try {
    await openPost(page, "Work in progress");
    await Surface(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" edited");
    await FormButton(page, "Save").click();
    await expect(page.getByText(ENTRY_SAVED)).toBeVisible();
    await Top(page).getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText(PUBLISH_OK)).toBeVisible();
    await expect
      .poll(async () => (await fetchText(base, "/blog/")).text, { timeout: 60000 })
      .toContain("Visible post");
    const list = await fetchText(base, "/blog/");
    expect(list.text).not.toContain("Work in progress");
    expect((await fetchText(base, "/blog/work-in-progress/")).status).toBe(404);
    for (const feed of ["/rss.xml", "/sitemap.xml"]) {
      const reply = await fetchText(base, feed);
      expect(reply.text).not.toContain("Work in progress");
      expect(reply.text).not.toContain("work-in-progress");
    }
    const draft = stored().find((p) => p.slug === "work-in-progress");
    expect(draft?.data.body).toBe("Draft body edited\n");
    expect(draft?.status).toBe("draft");
    await openPost(page, "Work in progress");
    await expect(page.getByRole("combobox", { name: "Status", exact: true })).toHaveValue("Draft");
  } finally {
    await context.close();
  }
});

// ---- Step 3: memory, outside changes, busy, paste, load failure, phone and themes ----

test("E2E-14: at 375 px the controls are 44 px targets and long text never widens the page", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser, 375, 800);
  try {
    await openNewPost(page);
    await expect(Surface(page)).toBeVisible();
    const controls: Locator[] = [...(await Toolbar(page).getByRole("button").all()), ViewButton(page, "Visual"), ViewButton(page, "Markdown")];
    expect(controls.length).toBe(9);
    for (const control of controls) {
      const box = await control.boundingBox();
      expect(box, "control box").not.toBeNull();
      const b = box as { x: number; y: number; width: number; height: number };
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(375);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    const widths = async (): Promise<{ root: number; body: number }> =>
      page.evaluate(() => ({ root: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    const before = await widths();
    expect(before.root).toBeLessThanOrEqual(375);
    expect(before.body).toBeLessThanOrEqual(375);
    await Surface(page).click();
    await page.keyboard.type("A".repeat(120));
    const after = await widths();
    expect(after.root).toBeLessThanOrEqual(375);
    expect(after.body).toBeLessThanOrEqual(375);
    const surfaceBox = await Surface(page).boundingBox();
    expect(surfaceBox).not.toBeNull();
    const sb = surfaceBox as { x: number; width: number };
    expect(sb.x + sb.width).toBeLessThanOrEqual(375);
    const inner = await Surface(page).evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(inner.scroll).toBeLessThanOrEqual(inner.client + 1);
  } finally {
    await context.close();
  }
});

test("E2E-15: the view survives Preview, a fresh open starts visual and nothing is sent", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_PLAIN);
  await publish(base);
  const sent: string[] = [];
  const { context, page } = await ownerPage(browser, 1280, 800, (p) => {
    p.on("request", (r) => {
      if (r.url().includes("/api/admin/blog-posts/") && (r.method() === "POST" || r.method() === "PUT")) sent.push(r.method() + " " + r.url());
    });
  });
  try {
    await openPost(page, "Hello world");
    await expect(Surface(page)).toBeVisible();
    await ViewButton(page, "Markdown").click();
    await expect(BodyBox(page)).toBeVisible();
    await FormButton(page, "Preview").click();
    await expect(page.getByRole("region", { name: "Post preview" })).toBeVisible();
    await FormButton(page, "Back to form").click();
    await expect(BodyBox(page)).toBeVisible();
    await expect(BodyBox(page)).toHaveValue(P_PLAIN.body);
    await expect(Surface(page)).toHaveCount(0);
    await expect(Unsaved(page)).toHaveCount(0);
    await expect(Top(page)).toContainText("No changes waiting");
    await page.waitForTimeout(AFTER_DUE);
    expect(sent).toEqual([]);
    await expect(Unsaved(page)).toHaveCount(0);
    await expect(Top(page)).toContainText("No changes waiting");

    await FormButton(page, "Cancel").click();
    await expect(Prompt(page)).toHaveCount(0);
    await Edit(Row(page, "Hello world")).click();
    await expect(Surface(page)).toBeVisible({ timeout: 8000 });
    await expect(BodyBox(page)).toHaveCount(0);

    await Surface(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" extra");
    await FormButton(page, "Preview").click();
    const region = page.getByRole("region", { name: "Post preview" });
    await expect(region).toBeVisible();
    await expect(region).toContainText("extra");
    await FormButton(page, "Back to form").click();
    await expect(Surface(page)).toBeVisible({ timeout: 8000 });
    await expect(Surface(page)).toContainText("extra");
  } finally {
    await context.close();
  }
});

test("E2E-16: restoring a saved version reloads the visual editor with its text", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  const content = (body: string): unknown => ({
    title: "History post", excerpt: "Excerpt", date: "2026-03-05", slug: "history-post", tags: [], draft: true, featured: false, coverImage: "", coverAlt: "", body,
  });
  const created = await apiCall(base, "post", "/api/admin/blog-posts/", OWNER(), { content: content("Version one") });
  expect(created.status, created.text).toBeLessThan(300);
  const json = created.json as { id?: string; entry?: { id?: string } };
  const id = json.id ?? json.entry?.id ?? "history-post";
  const updated = await apiCall(base, "put", "/api/admin/blog-posts/?id=" + encodeURIComponent(id), OWNER(), { content: content("Version two") });
  expect(updated.status, updated.text).toBe(200);
  const { context, page } = await ownerPage(browser);
  try {
    await openPost(page, "History post");
    await expect(Surface(page)).toHaveText("Version two");
    await FormButton(page, "History").click();
    const region = page.getByRole("region", { name: "Entry history" });
    const items = region.getByRole("list", { name: "Saved versions" }).getByRole("listitem");
    await expect.poll(async () => await items.count(), { timeout: 15000 }).toBeGreaterThanOrEqual(2);
    await items.last().getByRole("button", { name: "Restore", exact: true }).click();
    await FormButton(page, "Confirm restore").click();
    await expect(Status(page, "Save restored")).toBeVisible();
    await expect(Surface(page)).toHaveText("Version one");
    expect(((readDbFile().blog_posts ?? []) as { data: { body: string } }[])[0].data.body).toBe("Version one");
  } finally {
    await context.close();
  }
});

test("E2E-17: a visual edit autosaves the exact Markdown and keeps the leave guard", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_PLAIN);
  await publish(base);
  const { context, page } = await ownerPage(browser);
  try {
    await expect(Top(page)).toContainText("No changes waiting");
    await openPost(page, "Hello world");
    await expect(Surface(page)).toBeVisible();
    await Surface(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" more");
    await expect(Unsaved(page)).toBeVisible();
    await expect(Saved(page)).toBeVisible({ timeout: 10000 });
    await expect(Top(page)).toContainText("1 change not live", { timeout: 15000 });
    expect(stored()[0].data.body).toBe("# Hello\n\n* one\n* two\n\nSome **bold** text. more\n");

    await Surface(page).click();
    await page.keyboard.type(" again");
    await FormButton(page, "Cancel").click();
    await expect(Prompt(page)).toBeVisible();
    await Stay(page).click();
    await expect(Prompt(page)).toHaveCount(0);
    await expect(Surface(page)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-18: when the editor cannot load the Markdown view keeps the owner writing", async ({ browser }) => {
  const base = baseUrlOf();
  dbReset();
  await seedPost(base, P_PLAIN);
  const { context, page } = await ownerPage(browser, 1280, 800, (p) => {
    void p.route("**/_next/static/**/*.js", async (route) => {
      const response = await route.fetch();
      const text = await response.text();
      if (text.includes(MARKER)) await route.abort();
      else await route.fulfill({ response, body: text });
    });
  });
  try {
    await Go(page, "Posts");
    await Edit(Row(page, "Hello world")).click();
    const failure = Alert(page, "The visual editor could not be loaded");
    await expect(failure).toBeVisible({ timeout: 15000 });
    await expect(failure).toHaveText("The visual editor could not be loaded. You can keep writing in the Markdown view.");
    await expect(BodyBox(page)).toBeVisible();
    await expect(BodyBox(page)).toHaveValue(P_PLAIN.body);
    await BodyBox(page).fill("Typed in Markdown");
    await expect(Unsaved(page)).toBeVisible();
    await expect(ViewButton(page, "Visual")).toBeEnabled();
  } finally {
    await context.close();
  }
});

test("E2E-19: pasted formatted text keeps supported formatting and drops the rest", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page);
    await Surface(page).click();
    await Surface(page).evaluate((el) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/html", '<h1>Pasted heading</h1><p>Plain <b>bold</b> words</p><div class="x"><script>1</script>raw block</div>');
      clipboardData.setData("text/plain", "Pasted heading Plain bold words raw block");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    });
    await ViewButton(page, "Markdown").click();
    const box = BodyBox(page);
    await expect(box).toBeVisible();
    const value = await box.inputValue();
    expect(value).toContain("# Pasted heading");
    expect(value).toContain("**bold**");
    expect(value).toContain("raw block");
    for (const banned of ["<div", "<script", "class=", "<h1"]) expect(value).not.toContain(banned);
  } finally {
    await context.close();
  }
});

test("E2E-20: the surface and its styles use theme tokens only, in light and dark", async ({ browser }) => {
  const dir = path.join(ROOT, "src/app/components/admin");
  const sources = ["PostBodyVisual.tsx", "PostBodyField.tsx", "postEditor.module.css"].map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
  for (const text of sources) {
    expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text).not.toMatch(/\brgba?\(/);
    expect(text).not.toMatch(/\bhsla?\(/);
    expect(text).not.toMatch(/\bdark:/);
  }
  expect(sources[2]).toMatch(/var\(--surface-alt\)/);
  expect(sources[2]).toMatch(/var\(--border-strong\)/);

  const backgrounds: string[] = [];
  for (const theme of ["light", "dark"]) {
    dbReset();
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
      await expect(Surface(page)).toBeVisible();
      const seen = await Surface(page).evaluate((el) => {
        const probe = (property: "backgroundColor" | "color", value: string): string => {
          const div = document.createElement("div");
          div.style[property] = value;
          document.body.appendChild(div);
          const computed = getComputedStyle(div)[property];
          div.remove();
          return computed;
        };
        const style = getComputedStyle(el);
        return {
          background: style.backgroundColor,
          color: style.color,
          wantBackground: probe("backgroundColor", "var(--surface-alt)"),
          wantColor: probe("color", "var(--foreground)"),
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

test("E2E-21: the ten earlier spec files keep their tests, gain only the allowed edits and hold no silencing marker", async () => {
  const files = [
    "owner-manages-blog-posts", "owner-previews-blog-post", "cms-post-date-calendar", "hosting-and-backend-migration-acceptance",
    "owner-manages-experience", "owner-manages-projects", "owner-manages-certifications", "owner-manages-tech-stack",
    "public-site-reads-database-acceptance", "retire-repo-content",
  ].map((name) => `e2e/${name}.spec.ts`);
  const hashes = ["92ca80e4c9857ec8", "1e70bfb71d370ab5", "349fe185a3f330e6", "3993e7c0f7f43145", "7eaf9b4f6506b776", "777c01517b125245", "3602d1a8e561aa6a", "9ccfbd6beaaf2c38", "3de9dcb2ff8d9572", "9424f2b40aaca56e"];
  const testCounts = [34, 17, 19, 33, 29, 30, 34, 34, 20, 18];
  const expectFloors = [415, 187, 208, 422, 346, 368, 444, 555, 117, 80];
  const names = ["@milkdown/core", "@milkdown/plugin-history", "@milkdown/preset-commonmark", "@milkdown/prose", "@milkdown/utils"];
  const exactListFiles = new Set(files.slice(0, 1).concat(files.slice(4, 8)));
  const baselineFiles = new Set(files.slice(8));
  const markers = new RegExp("\\b(?:test|it|describe)(?:\\.\\w+)*\\.(?:" + ["sk", "ip"].join("") + "|" + ["fix", "me"].join("") + "|" + ["on", "ly"].join("") + ")\\b");
  files.forEach((file, index) => {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    const titles = (text.match(/^test\("[^"]*"/gm) ?? []).join("\n") + "\n";
    expect(createHash("sha256").update(titles).digest("hex").slice(0, 16), `${file} titles`).toBe(hashes[index]);
    expect((text.match(/^\s*test\(/gm) ?? []).length, `${file} test( lines`).toBe(testCounts[index]);
    expect(text.split("expect(").length - 1, `${file} expect( count`).toBeGreaterThanOrEqual(expectFloors[index]);
    if (index < 4) expect(text, `${file} Markdown button`).toMatch(/getByRole\("button", \{ name: "Markdown", exact: true \}\)/);
    if (exactListFiles.has(file)) for (const name of names) expect(text, `${file} ${name}`).toContain(`"${name}"`);
    if (baselineFiles.has(file)) {
      expect(text, `${file} lock keys`).toContain("MILKDOWN_LOCK_KEYS");
      expect(text, `${file} version`).toContain('"7.23.1"');
    }
    expect(markers.test(text), `${file} silencing marker`).toBe(false);
  });
});

test("E2E-22: while a save is in flight the surface and toolbar are locked", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPage(browser);
  try {
    await openNewPost(page, "Slow save", "Slow", "slow-save");
    await Surface(page).click();
    await page.keyboard.type("Body text");
    await page.route("**/api/admin/blog-posts/**", async (route) => {
      if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await FormButton(page, "Save").click();
    await expect(Surface(page)).toHaveAttribute("aria-disabled", "true", { timeout: 1000 });
    await expect(Surface(page)).toHaveAttribute("contenteditable", "false", { timeout: 1000 });
    const buttons = await Toolbar(page).getByRole("button").all();
    expect(buttons.length).toBe(7);
    for (const button of buttons) await expect(button).toBeDisabled({ timeout: 1000 });
    await expect(page.getByText(ENTRY_SAVED)).toBeVisible();
  } finally {
    await context.close();
  }
});
