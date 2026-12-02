import fs from "node:fs";
import path from "node:path";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);
test.use({ actionTimeout: 10000 });

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

const PUBLISH = "/api/admin/publish/";
const EXPERIENCE_API = "/api/admin/experience/";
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
const readText = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");

async function withOwner<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
}

type Content = { year: string; title: string; company: string; duration: string; description: string; details: string[] };

const A: Content = {
  year: "2026",
  title: "Platform Engineer",
  company: "Northwind Ltd",
  duration: "Mar 2026 - Present",
  description: "Builds the deployment tooling.",
  details: ["Cut deploy time from 40 to 9 minutes", "Moved 12 services to containers", "Wrote the on-call guide", "Trained 6 new engineers"],
};
const B: Content = {
  year: "2024",
  title: "Software Engineer",
  company: "Contoso Pte Ltd",
  duration: "Jan 2024 - Feb 2026",
  description: "Maintained the billing service.",
  details: ["Reduced invoice errors by 40%", "Added the refund flow"],
};
const C: Content = {
  year: "2022",
  title: "Junior Developer",
  company: "Fabrikam Inc",
  duration: "Jun 2022 - Dec 2023",
  description: "Fixed bugs and wrote tests.",
  details: [],
};
const THREE: Content[] = [A, B, C];
const THREE_MARKER = ">Junior Developer</h3>";
const LONG: Content = {
  year: "2027",
  title: "W".repeat(40),
  company: "Northwind Trading Logistics and Supply Chain Holdings Pte Co",
  duration: "Jan 2027 - Present",
  description: "Platform work item. ".repeat(29) + "Platform work items.",
  details: Array.from({ length: 12 }, (_, i) => "Detail point " + String(i + 1).padStart(2, "0") + " keeps its whole sentence readable on a small phone screen"),
};
const DUP1: Content = { year: "2025", title: "Engineer", company: "Acme Pte Ltd", duration: "Jan 2025 - Dec 2025", description: "Same text.", details: ["Point one"] };
const DUP2: Content = { ...DUP1, details: ["Point two"] };

type Prop = "color" | "background-color";

async function probe(page: Page, property: Prop, token: string): Promise<string> {
  return page.evaluate(
    ([prop, value]) => {
      const div = document.createElement("div");
      div.style.setProperty(prop, value);
      document.body.appendChild(div);
      const computed = getComputedStyle(div).getPropertyValue(prop);
      div.remove();
      return computed;
    },
    [property, "var(" + token + ")"] as const,
  );
}

function channels(css: string): [number, number, number] {
  const m = css.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (!m) throw new Error("not an rgb colour: " + css);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function luminance(css: string): number {
  const [r, g, b] = channels(css).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function firstFamily(fontFamily: string): string {
  return fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
}

async function colorsOf(locator: Locator): Promise<{ color: string; background: string }> {
  return locator.evaluate((el) => {
    const alphaOf = (css: string): number => {
      const m = css.match(/rgba?\(([^)]*)\)/);
      if (!m) return 0;
      const parts = m[1].split(/[,\s/]+/).filter(Boolean);
      return parts.length > 3 ? Number(parts[3]) : 1;
    };
    let node: Element | null = el;
    let background = "";
    while (node) {
      const value = getComputedStyle(node).backgroundColor;
      if (alphaOf(value) === 1) {
        background = value;
        break;
      }
      node = node.parentElement;
    }
    if (background === "") background = getComputedStyle(document.body).backgroundColor;
    return { color: getComputedStyle(el).color, background };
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

async function addEntry(base: string, content: Content, position: number): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.post(EXPERIENCE_API, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify({ position, content }),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
  });
}

async function seed(base: string, entries: Content[], marker: string): Promise<void> {
  await blank(base);
  for (let i = 0; i < entries.length; i++) await addEntry(base, entries[i], i);
  await publish(base);
  await waitFor(base, "/", marker);
}

type Scheme = "light" | "dark";
type Size = { width: number; height: number };

async function newContext(
  browser: Browser,
  base: string,
  scheme: Scheme,
  saved?: Scheme,
  viewport: Size = { width: 1280, height: 800 },
  extra: { isMobile?: boolean; hasTouch?: boolean; reducedMotion?: "reduce" | "no-preference" } = {},
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: base, viewport, colorScheme: scheme, ...extra });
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

const phone = (browser: Browser, base: string, width: number, height = 800, reducedMotion?: "reduce") =>
  newContext(browser, base, "light", undefined, { width, height }, { isMobile: true, hasTouch: true, reducedMotion });

async function open(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/");
  return page;
}

const sectionOf = (page: Page) => page.locator("section#experience");
const listOf = (page: Page) => sectionOf(page).getByRole("list", { name: "Experience timeline" });
const itemsOf = (page: Page) => listOf(page).locator(":scope > li");
const showOf = (entry: Locator) => entry.getByRole("button", { name: "Show details" });
const hideOf = (entry: Locator) => entry.getByRole("button", { name: "Hide details" });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box");
  return box;
}

test.afterAll(() => {
  dbReset();
});

test("E2E-01: one left rail holds the entries in order, each with its four fields", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  for (const width of [1280, 390]) {
    const context = await newContext(browser, base, "light", undefined, { width, height: 800 });
    const page = await open(context);
    const list = listOf(page);
    const items = itemsOf(page);
    await expect(items).toHaveCount(3);
    await expect(items.locator("h3")).toHaveText(["Platform Engineer", "Software Engineer", "Junior Developer"]);
    const fields: Array<[number, string[]]> = [
      [0, ["2026", "Mar 2026 - Present", "Northwind Ltd", "Builds the deployment tooling."]],
      [1, ["2024", "Jan 2024 - Feb 2026", "Contoso Pte Ltd", "Maintained the billing service."]],
      [2, ["2022", "Jun 2022 - Dec 2023", "Fabrikam Inc", "Fixed bugs and wrote tests."]],
    ];
    for (const [index, texts] of fields) {
      for (const text of texts) await expect(items.nth(index).getByText(text, { exact: true }), "width " + width + " " + text).toBeVisible();
    }
    const b1 = await boxOf(items.nth(0));
    const b2 = await boxOf(items.nth(1));
    const b3 = await boxOf(items.nth(2));
    expect(b2.y).toBeGreaterThanOrEqual(b1.y + b1.height - 1);
    expect(b3.y).toBeGreaterThanOrEqual(b2.y + b2.height - 1);
    const border = await list.evaluate((el) => {
      const style = getComputedStyle(el);
      return { width: style.borderLeftWidth, style: style.borderLeftStyle };
    });
    expect(border).toEqual({ width: "2px", style: "solid" });
    const listBox = await boxOf(list);
    const dx: number[] = [];
    for (let i = 0; i < 3; i++) dx.push((await boxOf(items.nth(i).locator("h3"))).x - listBox.x);
    expect(Math.abs(dx[1] - dx[0])).toBeLessThanOrEqual(1);
    expect(Math.abs(dx[2] - dx[0])).toBeLessThanOrEqual(1);
    for (const d of dx) {
      expect(d).toBeGreaterThanOrEqual(8);
      expect(d).toBeLessThanOrEqual(64);
    }
    await context.close();
  }
});

test("E2E-02: the heading and titles use the display face, the year and duration the mono face, the rest the body face", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  const familyOf = async (locator: Locator): Promise<string> => firstFamily(await locator.evaluate((el) => getComputedStyle(el).fontFamily));
  const first = itemsOf(page).first();
  expect(await familyOf(sectionOf(page).getByRole("heading", { level: 2, name: "Experience", exact: true }))).toBe("Fraunces");
  expect(await familyOf(first.locator("h3"))).toBe("Fraunces");
  expect(await familyOf(first.getByText("2026", { exact: true }))).toBe("Geist Mono");
  expect(await familyOf(first.getByText("Mar 2026 - Present", { exact: true }))).toBe("Geist Mono");
  expect(await familyOf(first.getByText("Northwind Ltd", { exact: true }))).toBe("Geist");
  expect(await familyOf(first.getByText("Builds the deployment tooling.", { exact: true }))).toBe("Geist");
  await context.close();
});

test("E2E-03: details open in place, push the later entries down and leave the others alone", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  const context = await phone(browser, base, 390);
  const page = await open(context);
  const items = itemsOf(page);
  const [e1, e2, e3] = [items.nth(0), items.nth(1), items.nth(2)];
  const d1 = A.details;
  const d2 = B.details;
  const descX = async (entry: Locator, text: string) => (await boxOf(entry.getByText(text, { exact: true }))).x;
  const x2 = await descX(e2, B.description);
  const x3 = await descX(e3, C.description);
  await expect(showOf(e1)).toHaveCount(1);
  await expect(showOf(e2)).toHaveCount(1);
  await expect(showOf(e1)).toHaveAttribute("aria-expanded", "false");
  await expect(showOf(e2)).toHaveAttribute("aria-expanded", "false");
  await expect(e3.getByRole("button")).toHaveCount(0);
  for (const text of [...d1, ...d2]) await expect(page.getByText(text, { exact: true })).toBeHidden();

  await showOf(e1).tap();
  await expect(hideOf(e1)).toHaveCount(1);
  await expect(hideOf(e1)).toHaveAttribute("aria-expanded", "true");
  await expect(showOf(e1)).toHaveCount(0);
  const points = e1.getByRole("listitem");
  await expect(points).toHaveCount(4);
  await expect(points).toHaveText(d1);
  const tops: number[] = [];
  for (let i = 0; i < 4; i++) {
    await expect(points.nth(i)).toBeVisible();
    tops.push((await boxOf(points.nth(i))).y);
  }
  const desc1 = await boxOf(e1.getByText(A.description, { exact: true }));
  await expect(e1.getByText(A.description, { exact: true })).toBeVisible();
  expect(tops[0]).toBeGreaterThanOrEqual(desc1.y + desc1.height);
  for (let i = 1; i < 4; i++) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
  const b1 = await boxOf(e1);
  const b2 = await boxOf(e2);
  const b3 = await boxOf(e3);
  expect(b2.y).toBeGreaterThanOrEqual(b1.y + b1.height - 1);
  expect(b3.y).toBeGreaterThanOrEqual(b2.y + b2.height - 1);
  await expect(e2.getByText(B.description, { exact: true })).toBeVisible();
  await expect(e3.getByText(C.description, { exact: true })).toBeVisible();
  expect(Math.abs((await descX(e2, B.description)) - x2)).toBeLessThanOrEqual(1);
  expect(Math.abs((await descX(e3, C.description)) - x3)).toBeLessThanOrEqual(1);
  await expect(showOf(e2)).toHaveAttribute("aria-expanded", "false");
  for (const text of d2) await expect(page.getByText(text, { exact: true })).toBeHidden();

  await showOf(e2).tap();
  for (const text of [...d1, ...d2]) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(hideOf(e1)).toHaveCount(1);
  await expect(hideOf(e2)).toHaveCount(1);
  await expect(e3.getByRole("button")).toHaveCount(0);
  await context.close();
});

test("E2E-04: closing hides only the details and a reload closes everything", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  const e1 = itemsOf(page).nth(0);
  const e2 = itemsOf(page).nth(1);
  await showOf(e1).click();
  await expect(hideOf(e1)).toBeVisible();
  await hideOf(e1).click();
  for (const text of A.details) await expect(page.getByText(text, { exact: true })).toBeHidden();
  for (const text of ["2026", "Mar 2026 - Present", "Northwind Ltd", "Builds the deployment tooling."]) {
    await expect(e1.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(e1.getByRole("heading", { level: 3, name: "Platform Engineer", exact: true })).toBeVisible();
  await expect(showOf(e1)).toHaveAttribute("aria-expanded", "false");

  await showOf(e1).click();
  await showOf(e2).click();
  await page.reload();
  const r1 = itemsOf(page).nth(0);
  const r2 = itemsOf(page).nth(1);
  await expect(showOf(r1)).toHaveAttribute("aria-expanded", "false");
  await expect(showOf(r2)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: "Hide details" })).toHaveCount(0);
  for (const text of [...A.details, ...B.details]) await expect(page.getByText(text, { exact: true })).toBeHidden();
  await context.close();
});

test("E2E-05: an entry with no detail points has no button, list or items", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  const e3 = itemsOf(page).nth(2);
  await expect(e3.getByText(C.description, { exact: true })).toBeVisible();
  await expect(e3.getByRole("button")).toHaveCount(0);
  await expect(e3.locator("ul")).toHaveCount(0);
  await expect(e3.locator("li")).toHaveCount(0);
  await expect(e3.getByText("Show details", { exact: true })).toHaveCount(0);
  await expect(showOf(itemsOf(page).nth(0))).toHaveCount(1);
  await expect(showOf(itemsOf(page).nth(1))).toHaveCount(1);
  await context.close();
});

test("E2E-06: long unbroken text wraps inside the entry on a small phone", async ({ browser }) => {
  const base = baseUrlOf();
  const title = "W".repeat(40);
  await seed(base, [LONG], ">" + title + "</h3>");
  for (const width of [360, 390, 430]) {
    const context = await phone(browser, base, width);
    const page = await open(context);
    const entry = itemsOf(page).first();
    await showOf(entry).tap();
    const h3 = entry.locator("h3");
    await expect(h3).toBeVisible();
    expect(await h3.evaluate((el) => el.textContent)).toBe(title);
    const description = entry.getByText(LONG.description, { exact: true });
    await expect(description).toBeVisible();
    expect(await description.evaluate((el) => (el.textContent ?? "").length)).toBe(600);
    const company = entry.getByText(LONG.company, { exact: true });
    await expect(company).toBeVisible();
    const points = entry.getByRole("listitem");
    await expect(points).toHaveCount(12);
    await expect(points).toHaveText(LONG.details);
    for (let i = 0; i < 12; i++) await expect(points.nth(i)).toBeVisible();

    const bad = await entry.evaluate((li) => {
      const problems: string[] = [];
      for (const el of [li, ...Array.from(li.querySelectorAll("*"))]) {
        const style = getComputedStyle(el);
        const name = el.tagName + ":" + (el.textContent ?? "").slice(0, 16);
        if (style.overflowX !== "visible" || style.overflowY !== "visible") problems.push("overflow " + name);
        if (el.clientWidth > 0) {
          if (el.scrollWidth > el.clientWidth + 1) problems.push("scrollWidth " + name);
          if (el.scrollHeight > el.clientHeight + 1) problems.push("scrollHeight " + name);
        }
      }
      return problems;
    });
    expect(bad, "width " + width).toEqual([]);
    const inside = [h3, company, description, ...Array.from({ length: 12 }, (_, i) => points.nth(i))];
    for (const locator of inside) {
      const box = await boxOf(locator);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await context.close();
  }
});

test("E2E-07: the keyboard reaches the control, shows a focus ring and toggles with Enter and Space", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  for (const scheme of ["light", "dark"] as const) {
    const context = await newContext(browser, base, scheme, scheme);
    const page = await open(context);
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    const e1 = itemsOf(page).nth(0);
    const e2 = itemsOf(page).nth(1);
    const isActive = (locator: Locator) => locator.evaluate((el) => el === document.activeElement);
    const ring = (locator: Locator) =>
      locator.evaluate((el) => {
        const style = getComputedStyle(el);
        return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
      });
    let reached = false;
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await isActive(showOf(e1));
    }
    expect(reached, scheme + ": Tab never reached the first control").toBe(true);
    const focused = await ring(showOf(e1));
    expect(focused.style).not.toBe("none");
    expect(focused.width).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Enter");
    await expect(hideOf(e1)).toHaveAttribute("aria-expanded", "true");
    for (const text of A.details) await expect(e1.getByText(text, { exact: true })).toBeVisible();
    expect(await isActive(hideOf(e1))).toBe(true);
    await page.keyboard.press("Space");
    await expect(showOf(e1)).toHaveAttribute("aria-expanded", "false");
    for (const text of A.details) await expect(e1.getByText(text, { exact: true })).toBeHidden();
    expect(await isActive(showOf(e1))).toBe(true);
    await page.keyboard.press("Tab");
    await expect(showOf(e2)).toBeFocused();
    const next = await ring(showOf(e2));
    expect(next.style).not.toBe("none");
    expect(next.width).toBeGreaterThanOrEqual(2);
    await context.close();
  }
});

test("E2E-08: every control is at least 44 by 44 pixels, closed and open", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  for (const kind of ["phone", "laptop"] as const) {
    const context = kind === "phone" ? await phone(browser, base, 390) : await newContext(browser, base, "light");
    const page = await open(context);
    const check = async () => {
      const buttons = sectionOf(page).getByRole("button");
      await expect(buttons).toHaveCount(2);
      for (let i = 0; i < 2; i++) {
        const box = await boxOf(buttons.nth(i));
        expect(box.width, kind).toBeGreaterThanOrEqual(44);
        expect(box.height, kind).toBeGreaterThanOrEqual(44);
      }
    };
    await check();
    await showOf(itemsOf(page).nth(0)).click();
    await showOf(itemsOf(page).nth(1)).click();
    await check();
    await context.close();
  }
});

test("E2E-09: every text and the rail reach 4.5 contrast in both themes", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  for (const scheme of ["light", "dark"] as const) {
    const context = await newContext(browser, base, scheme, scheme);
    const page = await open(context);
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    const e1 = itemsOf(page).nth(0);
    await showOf(e1).click();
    const targets: Array<[string, Locator]> = [
      ["year", e1.getByText("2026", { exact: true })],
      ["duration", e1.getByText("Mar 2026 - Present", { exact: true })],
      ["title", e1.locator("h3")],
      ["company", e1.getByText("Northwind Ltd", { exact: true })],
      ["description", e1.getByText(A.description, { exact: true })],
      ["detail", e1.getByText("Cut deploy time from 40 to 9 minutes", { exact: true })],
      ["button", hideOf(e1)],
    ];
    for (const [name, locator] of targets) {
      await expect(locator).toBeVisible();
      const { color, background } = await colorsOf(locator);
      expect(contrast(color, background), scheme + " " + name).toBeGreaterThanOrEqual(4.5);
    }
    const list = listOf(page);
    const railColor = await list.evaluate((el) => getComputedStyle(el).borderLeftColor);
    const { background } = await colorsOf(list);
    expect(contrast(railColor, background), scheme + " rail").toBeGreaterThanOrEqual(4.5);
    await context.close();
  }
});

test("E2E-10: with nothing published there is no section, heading, rail, menu link or control", async ({ browser }) => {
  const base = baseUrlOf();
  await blank(base);
  await expect.poll(() => pageText(base, "/"), { timeout: 60000 }).not.toContain('id="experience"');
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  await expect(page.locator("section#experience")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Experience", exact: true })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Experience timeline" })).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Main navigation"]').getByRole("link", { name: "Experience" })).toHaveCount(0);
  expect(await page.evaluate(() => document.body.innerText)).not.toContain("Show details");
  await context.close();
});

test("E2E-11: nothing is hidden, offset or animating before any scroll, with or without reduced motion", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  for (const reduced of [false, true]) {
    const context = await phone(browser, base, 390, 500, reduced ? "reduce" : undefined);
    const page = await open(context);
    if (reduced) expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    const items = itemsOf(page);
    await expect(items).toHaveCount(3);
    expect((await boxOf(items.nth(2))).y, "entry 3 must lie below the fold").toBeGreaterThan(500);
    const result = await sectionOf(page).evaluate((section) => {
      const items = Array.from(section.querySelectorAll("ol > li"));
      const bad: string[] = [];
      for (const li of items) {
        for (const el of [li, ...Array.from(li.querySelectorAll("*"))]) {
          const style = getComputedStyle(el);
          const name = el.tagName + ":" + (el.textContent ?? "").slice(0, 16);
          if (style.opacity !== "1") bad.push("opacity " + name + " " + style.opacity);
          if (style.transform !== "none") bad.push("transform " + name + " " + style.transform);
          if (style.translate !== "none") bad.push("translate " + name + " " + style.translate);
        }
      }
      const animations = document.getAnimations().filter((a) => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        return !!target && section.contains(target);
      });
      return { bad, animations: animations.length };
    });
    expect(result.bad, reduced ? "reduced" : "default").toEqual([]);
    expect(result.animations).toBe(0);
    await context.close();
  }
});

test("E2E-12: the underline appears on hover only where a pointer can hover", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  const underline = (page: Page) =>
    showOf(itemsOf(page).first()).evaluate((el) => getComputedStyle(el).textDecorationLine);

  const a = await newContext(browser, base, "light");
  const pageA = await open(a);
  expect(await pageA.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(true);
  expect(await underline(pageA)).toBe("none");
  await showOf(itemsOf(pageA).first()).hover();
  await expect.poll(() => underline(pageA), { timeout: 5000 }).toBe("underline");
  await a.close();

  const b = await phone(browser, base, 360);
  const pageB = await open(b);
  expect(await pageB.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(false);
  await showOf(itemsOf(pageB).first()).hover();
  await expect.poll(() => underline(pageB), { intervals: [250, 250, 250, 250], timeout: 5000 }).toBe("none");
  await b.close();
});

test("E2E-13: opening and closing sends no request", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, THREE, THREE_MARKER);
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  await page.waitForLoadState("networkidle");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (["fetch", "xhr", "document"].includes(request.resourceType())) requests.push(request.resourceType() + " " + request.url());
  });
  const e1 = itemsOf(page).first();
  await showOf(e1).click();
  await expect(hideOf(e1)).toBeVisible();
  await hideOf(e1).click();
  await expect(showOf(e1)).toBeVisible();
  expect(requests).toEqual([]);
  await context.close();
});

test("E2E-15: two identical entries open independently", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [DUP1, DUP2], ">Engineer</h3>");
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  const items = itemsOf(page);
  await expect(items).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    await expect(items.nth(i).locator("h3")).toHaveText("Engineer");
    await expect(items.nth(i).getByText("Acme Pte Ltd", { exact: true })).toBeVisible();
    await expect(items.nth(i).getByText("2025", { exact: true })).toBeVisible();
  }
  await showOf(items.nth(0)).click();
  await expect(page.getByText("Point one", { exact: true })).toBeVisible();
  await expect(page.getByText("Point two", { exact: true })).toBeHidden();
  await expect(showOf(items.nth(1))).toHaveCount(1);
  await showOf(items.nth(1)).click();
  await expect(page.getByText("Point one", { exact: true })).toBeVisible();
  await expect(page.getByText("Point two", { exact: true })).toBeVisible();
  await context.close();
});

test("E2E-14: Reference.md describes the left rail and the Show details control", async () => {
  const text = readText("Reference.md");
  expect(text).toContain("Show details");
  expect(text).toContain("Hide details");
  expect(text).toMatch(/left rail/i);
  for (const phrase of ["Used in both Experience and Projects", "alternating timeline with flip cards", "Alternating left/right cards", "Each card: front (summary) / back (details) via flip"]) {
    expect(text, "must not contain " + phrase).not.toContain(phrase);
  }
  expect(text).not.toMatch(/ExperienceTimeline`?\s*\|\s*`flipped`/);
  expect(text).toContain("publicExperience");
});

test("E2E-16: the component file holds no raw colour, address or flip class and no motion library", async () => {
  const source = readText("src/app/components/experienceTimeLine.tsx");
  expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\b(text|bg|border)-(white|black)\b|\bdark:/);
  for (const phrase of ["https://", "http://", "card-front", "card-back", "rotate-y-180", "preserve-3d", "perspective-1000", "framer-motion"]) {
    expect(source, "must not contain " + phrase).not.toContain(phrase);
  }
});

test("E2E-17: the older specs no longer read the flip cards", async () => {
  const files = ["e2e/owner-publishes-experience.spec.ts", "e2e/owner-publishes-certifications.spec.ts", "e2e/owner-publishes-tech-stack.spec.ts"];
  for (const file of files) {
    const text = readText(file);
    for (const phrase of [".card-back", ".card-front", "What I Did", "Click to learn more"]) {
      expect(text, file + " must not contain " + phrase).not.toContain(phrase);
    }
    expect(text, file).not.toMatch(/getByRole\("button",\s*\{\s*name:\s*(?:"[^"]*(?: at Acme Pte Ltd| at Beta)[^"]*"|\/[^/\n]*(?: at Acme Pte Ltd| at Beta)[^/\n]*\/)/);
    expect(text, file).not.toMatch(/waitFor\(base, "[^"]*(?: at Acme Pte Ltd| at Beta)/);
  }
  expect(readText(files[0])).toContain("section#experience");
  expect(readText(files[0])).toMatch(/test\("E2E-04/);
  expect(readText(files[1])).toMatch(/test\("E2E-05/);
  expect(readText(files[2])).toMatch(/test\("E2E-05/);
});
