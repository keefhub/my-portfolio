import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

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

async function ownerPage(browser: Browser, width = 1280, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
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
  expect(names).toEqual([...BEFORE_NAMES, ...FIVE].sort());
  expect(names.filter((n) => /tiptap/i.test(n))).toEqual([]);

  const lockText = fs.readFileSync("package-lock.json", "utf8");
  const lock = JSON.parse(lockText) as { packages: Record<string, { version?: string }> };
  for (const name of FIVE) expect(lock.packages["node_modules/" + name]?.version, name).toBe("7.23.1");

  const shown = spawnSync("git", ["show", `${BASE_COMMIT}:package-lock.json`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  expect(shown.status).toBe(0);
  const baseKeys = new Set(Object.keys((JSON.parse(shown.stdout) as { packages: Record<string, unknown> }).packages));
  const added = Object.keys(lock.packages).filter((k) => !baseKeys.has(k)).sort();
  expect(added).toEqual([...MILKDOWN_LOCK_KEYS].sort());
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
