import fs from "node:fs";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

const PUBLISH = "/api/admin/publish/";
const PROFILE = "/api/admin/profile/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function cookieValue(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
async function cookieOf(claims: Claims): Promise<string> {
  return SESSION_COOKIE + "=" + (await cookieValue(claims));
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function withOwner<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
}

type Profile = {
  name: string;
  headline: string;
  about: string[];
  photo: string;
  email: string;
  resumeLink: string;
  socialLinks: Array<{ label: string; url: string }>;
};

const P5: Profile = {
  name: "Keith Lim",
  headline: "Photo only headline",
  about: [],
  photo: "/profile/placeholder.jpg",
  email: "",
  resumeLink: "/resume.pdf",
  socialLinks: [
    { label: "GitHub", url: "https://github.com/example" },
    { label: "LinkedIn", url: "https://www.linkedin.com/in/example" },
    { label: "Portfolio", url: "https://example.org/me" },
  ],
};

async function saveProfile(base: string, profile: Profile): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.put(PROFILE, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify(profile),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
  });
}

async function publish(base: string): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.post(PUBLISH, { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ published: true });
  });
}

async function pageText(base: string, url: string): Promise<string> {
  return withOwner(base, async (request) => (await request.get(url)).text());
}

async function waitFor(base: string, url: string, text: string): Promise<void> {
  await expect.poll(() => pageText(base, url), { timeout: 60000 }).toContain(text);
}

async function blank(base: string): Promise<void> {
  dbReset();
  await publish(base);
}

async function seed(base: string, profile: Profile, marker: string): Promise<void> {
  await blank(base);
  await saveProfile(base, profile);
  await publish(base);
  await waitFor(base, "/", marker);
}

type Scheme = "light" | "dark";

async function newContext(
  browser: Browser,
  base: string,
  scheme: Scheme,
  saved?: Scheme,
  viewport: { width: number; height: number } = { width: 1280, height: 800 },
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: base, viewport, colorScheme: scheme });
  if (saved) {
    await context.addInitScript((value) => {
      try {
        window.localStorage.setItem("theme", value);
      } catch {
        // storage blocked
      }
    }, saved);
  }
  return context;
}

test.afterAll(() => {
  dbReset();
});

test("E2E-11: a photo with no About text opens no About section, link or button", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, P5, "Photo only headline");
  const context = await newContext(browser, base, "light");
  const page = await context.newPage();
  await page.goto("/");
  const hero = page.locator("section#hero");
  await expect(hero.getByRole("heading", { name: "Keith Lim" })).toBeVisible();
  await expect(hero.locator("p").getByText("Photo only headline", { exact: true })).toBeVisible();
  await expect(page.locator("section#about")).toHaveCount(0);
  await expect(page.locator('a[href="#about"]')).toHaveCount(0);
  await expect(page.locator('button[aria-label="Scroll to About section"]')).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Main navigation"]').getByRole("link", { name: "About" })).toHaveCount(0);
  await context.close();
});
