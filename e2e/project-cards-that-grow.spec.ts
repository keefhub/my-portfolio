import { execFileSync } from "node:child_process";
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
const PROJECTS_API = "/api/admin/projects/";
const CERTIFICATIONS_API = "/api/admin/certifications/";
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

type ProjectContent = { title: string; shortDesc: string; description: string[]; tech: string[]; github: string; demo: string };

async function addProject(base: string, content: ProjectContent, position: number): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.post(PROJECTS_API, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify({ position, content }),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
  });
}

async function seed(base: string, projects: ProjectContent[], marker: string): Promise<void> {
  await blank(base);
  for (let i = 0; i < projects.length; i++) await addProject(base, projects[i], i);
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

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box");
  return box;
}


const FULL: ProjectContent = {
  title: "Quantum Notes",
  shortDesc: "A notes app for fast capture",
  description: ["Captures a note in one tap.", "Syncs across devices in under a second.", "Exports every note as Markdown."],
  tech: ["React", "Supabase"],
  github: "https://github.com/example/quantum-notes",
  demo: "https://notes.example.com",
};
const FULL_MARKER = "A notes app for fast capture";
const BARE: ProjectContent = { title: "Bare Bones", shortDesc: "", description: ["Only one line here."], tech: [], github: "", demo: "" };
const TITLE_ONLY: ProjectContent = { title: "Title Only", shortDesc: "", description: [], tech: [], github: "", demo: "" };
const DEMO_ONLY: ProjectContent = {
  title: "Demo Only",
  shortDesc: "Runs in the browser",
  description: ["Opens with no install."],
  tech: ["Vue"],
  github: "",
  demo: "https://demo.example.com/run",
};
const CODE_ONLY: ProjectContent = {
  title: "Code Only",
  shortDesc: "Source only",
  description: ["Library with no hosted demo."],
  tech: ["Go"],
  github: "https://github.com/example/code-only",
  demo: "",
};
const LONG_TITLE = "Pneumonoultramicroscopicsilicovolcanoconiosis".repeat(2);
const LONG_SHORT = "Antidisestablishmentarianism".repeat(3);
const LONG_LINES = [
  "Floccinaucinihilipilification".repeat(3),
  "Plain words follow here so the line wraps over several rows on a narrow phone screen, then keep going for a while.",
];
const LONG_TAGS = ["Supercalifragilisticexpialidocious".repeat(2), "Next.js"];
const LONG_GITHUB = "https://github.com/example/" + "very-long-repository-name-".repeat(12) + "end";
const LONG_DEMO = "https://demo.example.com/" + "segment/".repeat(40) + "index.html";
const LONG: ProjectContent = {
  title: LONG_TITLE,
  shortDesc: LONG_SHORT,
  description: LONG_LINES,
  tech: LONG_TAGS,
  github: LONG_GITHUB,
  demo: LONG_DEMO,
};
const SHORT: ProjectContent = { title: "Short One", shortDesc: "", description: ["One short line."], tech: [], github: "", demo: "" };
const TALL: ProjectContent = {
  title: "Tall Project",
  shortDesc: "A project with much more to say than its neighbours do, so its card grows well past them.",
  description: Array.from({ length: 8 }, (_, i) => "Line " + (i + 1) + " of the tall project describes one more thing that the visitor can read without tapping."),
  tech: ["TypeScript", "Next.js", "Tailwind", "PostgreSQL", "Playwright", "Docker", "Redis", "GraphQL"],
  github: "https://github.com/example/tall",
  demo: "https://tall.example.com",
};
const TWIN1: ProjectContent = { title: "Same Title", shortDesc: "First twin", description: ["Twin one line."], tech: [], github: "", demo: "" };
const TWIN2: ProjectContent = { title: "Same Title", shortDesc: "Second twin", description: ["Twin two line."], tech: [], github: "", demo: "" };
const MARKUP: ProjectContent = {
  title: "Lead <b>Bold</b> & Co",
  shortDesc: "Owns <i>everything</i>.",
  description: ["Para with <u>markup</u>."],
  tech: ["C#"],
  github: "",
  demo: "",
};

const sectionOf = (page: Page) => page.locator("section#projects");
const listOf = (page: Page) => sectionOf(page).getByRole("list", { name: "Project cards" });
const cardsOf = (page: Page) => listOf(page).locator(":scope > li");
const linesOf = (card: Locator) => card.locator("ul:not([aria-label]) > li");
const tagsOf = (card: Locator) => card.getByRole("list", { name: "Technologies" }).getByRole("listitem");
const githubOf = (card: Locator) => card.getByRole("link", { name: "GitHub", exact: true });
const demoOf = (card: Locator) => card.getByRole("link", { name: "Live Demo", exact: true });

type Rect = { top: number; bottom: number; left: number; right: number; height: number };

async function childGaps(card: Locator) {
  return card.evaluate((root) => {
    const rect = (el: Element): Rect => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
    };
    const box = rect(root);
    const kids = Array.from(root.children);
    const rects = kids.map(rect);
    return {
      count: kids.length,
      texts: kids.map((k) => (k as HTMLElement).innerText.trim()),
      heights: rects.map((r) => r.height),
      gaps: rects.slice(1).map((r, i) => r.top - rects[i].bottom),
      first: rects.length > 0 ? rects[0].top - box.top : -1,
      last: rects.length > 0 ? box.bottom - rects[rects.length - 1].bottom : -1,
    };
  });
}

async function outsiders(card: Locator): Promise<string[]> {
  return card.evaluate((root) => {
    const box = root.getBoundingClientRect();
    return Array.from(root.querySelectorAll("*"))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.bottom > box.bottom + 1 || r.right > box.right + 1 || r.left < box.left - 1 || r.top < box.top - 1);
      })
      .map((el) => el.tagName + ":" + (el.textContent ?? "").slice(0, 20));
  });
}

test.afterAll(() => {
  dbReset();
});

test("E2E-01: every part of a project is on the card at once, with nothing to tap", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [FULL], FULL_MARKER);
  const context = await phone(browser, base, 360);
  const page = await open(context);
  const cards = cardsOf(page);
  await expect(cards).toHaveCount(1);
  const card = cards.first();
  await expect(card.locator("h3")).toHaveText("Quantum Notes");
  await expect(card.locator(":scope > p")).toHaveText("A notes app for fast capture");
  await expect(linesOf(card)).toHaveText(FULL.description);
  for (let i = 0; i < 3; i++) await expect(linesOf(card).nth(i)).toBeVisible();
  await expect(tagsOf(card)).toHaveText(["React", "Supabase"]);
  for (let i = 0; i < 2; i++) await expect(tagsOf(card).nth(i)).toBeVisible();
  await expect(githubOf(card)).toHaveCount(1);
  await expect(githubOf(card)).toBeVisible();
  await expect(githubOf(card)).toHaveAttribute("href", "https://github.com/example/quantum-notes");
  await expect(demoOf(card)).toHaveCount(1);
  await expect(demoOf(card)).toBeVisible();
  await expect(demoOf(card)).toHaveAttribute("href", "https://notes.example.com");
  const section = sectionOf(page);
  await expect(section.getByRole("button")).toHaveCount(0);
  await expect(section.locator("[aria-expanded]")).toHaveCount(0);
  await expect(section.locator("[hidden]")).toHaveCount(0);
  await expect(section.locator("details")).toHaveCount(0);
  const text = await section.innerText();
  expect(text).not.toContain("Click to");
  expect(text).toContain("Quantum Notes");
  await context.close();
});

test("E2E-02: identical titles stay separate cards and markup characters show as text", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [TWIN1, TWIN2, MARKUP], "Para with");
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  const cards = cardsOf(page);
  await expect(cards).toHaveCount(3);
  await expect(cards.locator("h3")).toHaveText(["Same Title", "Same Title", "Lead <b>Bold</b> & Co"]);
  await expect(cards.nth(0).locator(":scope > p")).toHaveText("First twin");
  await expect(cards.nth(1).locator(":scope > p")).toHaveText("Second twin");
  await expect(cards.nth(2).locator(":scope > p")).toHaveText("Owns <i>everything</i>.");
  await expect(linesOf(cards.nth(2))).toHaveCount(1);
  await expect(linesOf(cards.nth(2))).toHaveText("Para with <u>markup</u>.");
  const section = sectionOf(page);
  await expect(section.locator("b")).toHaveCount(0);
  await expect(section.locator("i")).toHaveCount(0);
  await expect(section.locator("u")).toHaveCount(0);
  await context.close();
});

test("E2E-03: long unbroken text wraps inside the card on small phones", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [LONG], LONG_SHORT);
  const heights: Record<number, number> = {};
  for (const width of [360, 390, 430]) {
    const context = await phone(browser, base, width);
    const page = await open(context);
    const cards = cardsOf(page);
    await expect(cards).toHaveCount(1);
    const card = cards.first();
    const label = "width " + width;
    await expect(card.locator("h3"), label).toHaveText(LONG_TITLE);
    expect(await card.locator("h3").textContent(), label).toBe(LONG_TITLE);
    expect(await card.locator(":scope > p").textContent(), label).toBe(LONG_SHORT);
    expect(LONG_TITLE.length).toBe(90);
    expect(LONG_SHORT.length).toBe(84);
    expect(LONG_LINES[0].length).toBe(87);
    expect(LONG_LINES[1].length).toBe(114);
    expect(LONG_TAGS[0].length).toBe(68);
    expect(LONG_GITHUB.length).toBe(342);
    expect(LONG_DEMO.length).toBe(355);
    const lines = linesOf(card);
    await expect(lines).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      expect(await lines.nth(i).textContent(), label).toBe(LONG_LINES[i]);
      await expect(lines.nth(i), label).toBeVisible();
    }
    const tags = tagsOf(card);
    await expect(tags).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      expect(await tags.nth(i).textContent(), label).toBe(LONG_TAGS[i]);
      await expect(tags.nth(i), label).toBeVisible();
    }
    await expect(githubOf(card), label).toHaveAttribute("href", LONG_GITHUB);
    await expect(demoOf(card), label).toHaveAttribute("href", LONG_DEMO);
    expect(await githubOf(card).textContent(), label).toBe("GitHub ↗");
    expect(await demoOf(card).textContent(), label).toBe("Live Demo ↗");
    expect(await sectionOf(page).innerText(), label).not.toContain("https://");

    const overflow = await card.evaluate((root) => {
      const bad: string[] = [];
      for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
        const style = getComputedStyle(el);
        if (style.overflowX !== "visible" || style.overflowY !== "visible") bad.push("overflow " + el.tagName);
        if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) bad.push("scrollWidth " + el.tagName + ":" + (el.textContent ?? "").slice(0, 20));
        if (el.clientWidth > 0 && el.scrollHeight > el.clientHeight + 1) bad.push("scrollHeight " + el.tagName + ":" + (el.textContent ?? "").slice(0, 20));
      }
      return bad;
    });
    expect(overflow, label).toEqual([]);

    const cardBox = await boxOf(card);
    const parts: Locator[] = [card.locator("h3"), card.locator(":scope > p")];
    for (let i = 0; i < 2; i++) parts.push(lines.nth(i), tags.nth(i));
    parts.push(githubOf(card), demoOf(card));
    for (const part of parts) {
      const box = await boxOf(part);
      expect(box.x, label).toBeGreaterThanOrEqual(cardBox.x - 1);
      expect(box.x + box.width, label).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
      expect(box.y + box.height, label).toBeLessThanOrEqual(cardBox.y + cardBox.height + 1);
      expect(box.x, label).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, label).toBeLessThanOrEqual(width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBeLessThanOrEqual(width);
    heights[width] = cardBox.height;
    await context.close();
  }
  expect(heights[360]).toBeGreaterThanOrEqual(heights[390]);
  expect(heights[390]).toBeGreaterThanOrEqual(heights[430]);
  expect(heights[360]).toBeGreaterThan(heights[430]);
});

test("E2E-04: a part with no content leaves no element and no blank gap", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [BARE, TITLE_ONLY], ">Title Only</h3>");
  const context = await phone(browser, base, 390);
  const page = await open(context);
  const cards = cardsOf(page);
  await expect(cards).toHaveCount(2);
  const zero = cards.nth(0);
  await expect(zero.locator(":scope > *")).toHaveCount(2);
  await expect(zero.locator("h3")).toHaveText("Bare Bones");
  await expect(zero.locator("ul")).toHaveCount(1);
  await expect(linesOf(zero)).toHaveCount(1);
  await expect(linesOf(zero)).toHaveText("Only one line here.");
  await expect(zero.locator("p")).toHaveCount(0);
  await expect(zero.locator('ul[aria-label="Technologies"]')).toHaveCount(0);
  await expect(zero.locator("a")).toHaveCount(0);
  const one = cards.nth(1);
  await expect(one.locator(":scope > *")).toHaveCount(1);
  await expect(one.locator("h3")).toHaveText("Title Only");
  await expect(one.locator("ul")).toHaveCount(0);
  await expect(one.locator("p")).toHaveCount(0);
  await expect(one.locator("a")).toHaveCount(0);
  for (const [name, card] of [["Bare Bones", zero], ["Title Only", one]] as Array<[string, Locator]>) {
    const g = await childGaps(card);
    for (let i = 0; i < g.count; i++) {
      expect(g.texts[i], name + " child " + i).not.toBe("");
      expect(g.heights[i], name + " child " + i).toBeGreaterThan(0);
    }
    for (const gap of g.gaps) {
      expect(gap, name).toBeGreaterThanOrEqual(0);
      expect(gap, name).toBeLessThanOrEqual(16);
    }
    expect(g.first, name).toBeLessThanOrEqual(28);
    expect(g.last, name).toBeLessThanOrEqual(28);
  }
  await context.close();
});

test("E2E-05: a link exists only for an address the project has, and opens safely in a new tab", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [DEMO_ONLY, CODE_ONLY], "Library with no hosted demo.");
  const context = await phone(browser, base, 390);
  const page = await open(context);
  const cards = cardsOf(page);
  await expect(cards).toHaveCount(2);
  const demo = cards.nth(0);
  await expect(demo.locator("h3")).toHaveText("Demo Only");
  await expect(demo.getByRole("link")).toHaveCount(1);
  await expect(demoOf(demo)).toHaveCount(1);
  await expect(demoOf(demo)).toBeVisible();
  await expect(demoOf(demo)).toHaveAttribute("href", "https://demo.example.com/run");
  await expect(demoOf(demo)).toHaveAttribute("target", "_blank");
  await expect(demoOf(demo)).toHaveAttribute("rel", /noopener/);
  await expect(demoOf(demo)).toHaveAttribute("rel", /noreferrer/);
  await expect(demoOf(demo)).toHaveAccessibleDescription("Demo Only");
  await expect(demo.getByText("GitHub")).toHaveCount(0);
  const code = cards.nth(1);
  await expect(code.locator("h3")).toHaveText("Code Only");
  await expect(code.getByRole("link")).toHaveCount(1);
  await expect(githubOf(code)).toHaveCount(1);
  await expect(githubOf(code)).toBeVisible();
  await expect(githubOf(code)).toHaveAttribute("href", "https://github.com/example/code-only");
  await expect(githubOf(code)).toHaveAttribute("target", "_blank");
  await expect(githubOf(code)).toHaveAttribute("rel", /noopener/);
  await expect(githubOf(code)).toHaveAttribute("rel", /noreferrer/);
  await expect(githubOf(code)).toHaveAccessibleDescription("Code Only");
  await expect(code.getByText("Live Demo")).toHaveCount(0);
  await context.close();
});

test("E2E-06: both links are at least 44 pixels square to touch", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [FULL], FULL_MARKER);
  const contexts = [await phone(browser, base, 360), await newContext(browser, base, "light")];
  for (const context of contexts) {
    const page = await open(context);
    const card = cardsOf(page).first();
    for (const link of [githubOf(card), demoOf(card)]) {
      const box = await boxOf(link);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await context.close();
  }
});

test("E2E-07: every text part reads at 4.5 to 1 in both themes", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [FULL], FULL_MARKER);
  for (const scheme of ["light", "dark"] as Scheme[]) {
    const context = await newContext(browser, base, scheme, scheme, { width: 390, height: 800 });
    const page = await open(context);
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    const card = cardsOf(page).first();
    const parts: Array<[string, Locator]> = [
      ["title", card.locator("h3")],
      ["short description", card.locator(":scope > p")],
      ["description line", linesOf(card).first()],
      ["tag", tagsOf(card).first()],
      ["GitHub link", githubOf(card)],
      ["Live Demo link", demoOf(card)],
    ];
    for (const [name, locator] of parts) {
      const { color, background } = await colorsOf(locator);
      expect(contrast(color, background), scheme + " " + name).toBeGreaterThanOrEqual(4.5);
    }
    await context.close();
  }
});

test("E2E-08: the keyboard reaches both links one after the other with a visible focus ring", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [FULL], FULL_MARKER);
  for (const scheme of ["light", "dark"] as Scheme[]) {
    const context = await newContext(browser, base, scheme, scheme);
    const page = await open(context);
    await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
    const card = cardsOf(page).first();
    const github = githubOf(card);
    const demo = demoOf(card);
    const ring = (link: Locator) =>
      link.evaluate((el) => {
        const style = getComputedStyle(el);
        return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
      });
    for (let i = 0; i < 80; i++) {
      if (await github.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press("Tab");
    }
    await expect(github, scheme).toBeFocused();
    const first = await ring(github);
    expect(first.style, scheme).not.toBe("none");
    expect(first.width, scheme).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Tab");
    await expect(demo, scheme).toBeFocused();
    const second = await ring(demo);
    expect(second.style, scheme).not.toBe("none");
    expect(second.width, scheme).toBeGreaterThanOrEqual(2);
    await context.close();
  }
});

test("E2E-09: three cards share a row and each grows by itself", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [SHORT, TALL, FULL], "Line 8 of the tall project");
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  const cards = cardsOf(page);
  await expect(cards).toHaveCount(3);
  await expect(cards.locator("h3")).toHaveText(["Short One", "Tall Project", "Quantum Notes"]);
  const boxes = [await boxOf(cards.nth(0)), await boxOf(cards.nth(1)), await boxOf(cards.nth(2))];
  expect(Math.abs(boxes[1].y - boxes[0].y)).toBeLessThanOrEqual(1);
  expect(Math.abs(boxes[2].y - boxes[0].y)).toBeLessThanOrEqual(1);
  expect(boxes[1].x).toBeGreaterThan(boxes[0].x);
  expect(boxes[2].x).toBeGreaterThan(boxes[1].x);
  expect(Math.abs(boxes[1].width - boxes[0].width)).toBeLessThanOrEqual(1);
  expect(Math.abs(boxes[2].width - boxes[0].width)).toBeLessThanOrEqual(1);
  for (const box of boxes) expect(box.width).toBeGreaterThanOrEqual(280);
  for (let i = 0; i < 3; i++) {
    const card = cards.nth(i);
    expect(await card.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), "card " + i).toBe(true);
    expect(await outsiders(card), "card " + i).toEqual([]);
    const g = await childGaps(card);
    expect(g.last, "card " + i).toBeLessThanOrEqual(28);
  }
  const tall = cards.nth(1);
  for (let i = 0; i < 8; i++) {
    await expect(linesOf(tall).nth(i)).toBeVisible();
    await expect(tagsOf(tall).nth(i)).toBeVisible();
  }
  expect(boxes[1].height - boxes[0].height).toBeGreaterThanOrEqual(250);
  expect(boxes[2].height - boxes[0].height).toBeGreaterThanOrEqual(80);
  await context.close();
});

test("E2E-10: the grid is one column on a phone and two on a tablet", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [FULL, DEMO_ONLY, CODE_ONLY], "Library with no hosted demo.");
  const small = await phone(browser, base, 360);
  const smallPage = await open(small);
  const a = [await boxOf(cardsOf(smallPage).nth(0)), await boxOf(cardsOf(smallPage).nth(1)), await boxOf(cardsOf(smallPage).nth(2))];
  for (let i = 0; i < 3; i++) {
    expect(Math.abs(a[i].x - a[0].x), "x " + i).toBeLessThanOrEqual(1);
    expect(Math.abs(a[i].width - a[0].width), "width " + i).toBeLessThanOrEqual(1);
    expect(Math.abs(a[i].width - 328), "width " + i).toBeLessThanOrEqual(1);
    if (i > 0) expect(a[i].y, "y " + i).toBeGreaterThanOrEqual(a[i - 1].y + a[i - 1].height - 1);
  }
  await small.close();

  const medium = await newContext(browser, base, "light", undefined, { width: 768, height: 800 });
  const mediumPage = await open(medium);
  const b = [await boxOf(cardsOf(mediumPage).nth(0)), await boxOf(cardsOf(mediumPage).nth(1)), await boxOf(cardsOf(mediumPage).nth(2))];
  expect(Math.abs(b[1].y - b[0].y)).toBeLessThanOrEqual(1);
  expect(b[1].x).toBeGreaterThan(b[0].x);
  expect(Math.abs(b[2].x - b[0].x)).toBeLessThanOrEqual(1);
  expect(b[2].y).toBeGreaterThanOrEqual(Math.max(b[0].y + b[0].height, b[1].y + b[1].height) - 1);
  await medium.close();
});

test("E2E-11: with no project there is no section, no menu link and no card text", async ({ browser }) => {
  const base = baseUrlOf();
  await blank(base);
  await withOwner(base, async (request) => {
    const response = await request.post(CERTIFICATIONS_API, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify({
        position: 0,
        content: { name: "Professional Scrum Developer", icon: "/certs/scrum.png", url: "https://www.credly.com/badges/example/public_url" },
      }),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
  });
  await publish(base);
  await waitFor(base, "/", "Professional Scrum Developer");

  const desktop = await newContext(browser, base, "light");
  const page = await open(desktop);
  await expect(page.locator("section#projects")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Projects", exact: true })).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Main navigation"]').getByRole("link", { name: "Projects", exact: true })).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toContain("Click to");
  await desktop.close();

  const mobile = await phone(browser, base, 375);
  const mobilePage = await open(mobile);
  await mobilePage.getByRole("button", { name: "Open navigation menu" }).click();
  await expect(mobilePage.locator("#mobile-menu a").filter({ hasText: /^Projects$/ })).toHaveCount(0);
  await expect(mobilePage.locator("#mobile-menu a").filter({ hasText: /^Blog$/ })).toHaveCount(1);
  expect(await mobilePage.locator("body").innerText()).not.toContain("Click to");
  await mobile.close();
});

test("E2E-12: the title uses the display face, tags the mono face and the rest the body face", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [FULL], FULL_MARKER);
  const context = await newContext(browser, base, "light");
  const page = await open(context);
  const card = cardsOf(page).first();
  const familyOf = async (locator: Locator): Promise<string> => firstFamily(await locator.evaluate((el) => getComputedStyle(el).fontFamily));
  expect(await familyOf(card.locator("h3"))).toBe("Fraunces");
  expect(await familyOf(tagsOf(card).first())).toBe("Geist Mono");
  expect(await familyOf(card.locator(":scope > p"))).toBe("Geist");
  expect(await familyOf(linesOf(card).first())).toBe("Geist");
  expect(await familyOf(githubOf(card))).toBe("Geist");
  await context.close();
});

test("E2E-13: the card lifts on hover only where hover exists", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [FULL], FULL_MARKER);
  const translateOf = (card: Locator) => card.evaluate((el) => getComputedStyle(el).translate);

  const desktop = await newContext(browser, base, "light");
  const page = await open(desktop);
  expect(await page.evaluate(() => window.matchMedia("(hover: hover)").matches)).toBe(true);
  const card = cardsOf(page).first();
  expect(await translateOf(card)).toBe("none");
  await card.hover();
  await expect
    .poll(
      async () => {
        const value = await translateOf(card);
        if (value === "none") return false;
        const parts = value.split(/\s+/).map((v) => parseFloat(v));
        return parts.length >= 2 && parts[1] < 0;
      },
      { timeout: 5000 },
    )
    .toBe(true);
  await desktop.close();

  const mobile = await phone(browser, base, 360);
  const mobilePage = await open(mobile);
  expect(await mobilePage.evaluate(() => window.matchMedia("(hover: hover)").matches)).toBe(false);
  const mobileCard = cardsOf(mobilePage).first();
  await mobileCard.hover();
  for (let i = 0; i < 5; i++) {
    expect(await translateOf(mobileCard), "poll " + i).toBe("none");
    await mobilePage.waitForTimeout(250);
  }
  await mobile.close();
});

test("E2E-14: nothing waits to scroll in or moves, and the lift follows reduced motion", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, [FULL, DEMO_ONLY, CODE_ONLY], "Library with no hosted demo.");
  for (const reduced of [false, true]) {
    const label = reduced ? "reduced" : "normal";
    const small = await phone(browser, base, 390, 500, reduced ? "reduce" : undefined);
    const page = await open(small);
    const cards = cardsOf(page);
    await expect(cards).toHaveCount(3);
    expect((await boxOf(cards.nth(2))).y, label).toBeGreaterThan(500);
    const state = await sectionOf(page).evaluate((section) => {
      const bad: string[] = [];
      const list = section.querySelector('ul[aria-label="Project cards"]');
      for (const card of Array.from(list ? list.children : [])) {
        for (const el of [card, ...Array.from(card.querySelectorAll("*"))]) {
          const style = getComputedStyle(el);
          if (style.opacity !== "1") bad.push("opacity " + el.tagName);
          if (style.transform !== "none") bad.push("transform " + el.tagName);
          if (style.translate !== "none") bad.push("translate " + el.tagName);
        }
      }
      const animations = document.getAnimations().filter((a) => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        return target instanceof Element && section.contains(target);
      }).length;
      return { bad, animations };
    });
    expect(state.bad, label).toEqual([]);
    expect(state.animations, label).toBe(0);
    if (reduced) expect(await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await small.close();

    const large = await newContext(browser, base, "light", undefined, { width: 1280, height: 800 }, { reducedMotion: reduced ? "reduce" : "no-preference" });
    const largePage = await open(large);
    const duration = await cardsOf(largePage)
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
    if (reduced) expect(duration, label).toBeLessThanOrEqual(0.001);
    else expect(duration, label).toBeGreaterThan(0.1);
    await large.close();
  }
});

const FLIP_WORDS = ["card-flip", "card-front", "card-back", "rotate-y-180", "preserve-3d", "perspective-1000", "backface-hidden"];

test("E2E-15: the component and the stylesheet carry no flip rule, raw colour or address", async () => {
  const component = readText("src/app/components/project.tsx");
  const css = readText("src/app/globals.css");

  const firstLine = component.split("\n").find((line) => line.trim() !== "") ?? "";
  expect(firstLine.trim()).not.toMatch(/^["']use client["']/);
  expect(component).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\b(text|bg|border)-(white|black)\b|\bdark:/);
  for (const banned of [
    "https://", "http://", "framer-motion", "useState", "onClick", "onKeyDown", 'role="button"', "aria-expanded", "Click to",
    ...FLIP_WORDS, "h-72", "h-[", "max-h-", "overflow-", "truncate", "line-clamp", "dangerouslySetInnerHTML", "@/lib/server", "@/lib/admin",
  ]) {
    expect(component, "project.tsx must not contain " + banned).not.toContain(banned);
  }

  for (const banned of [...FLIP_WORDS, "Flip Card"]) {
    expect(css, "globals.css must not contain " + banned).not.toContain(banned);
  }
  for (const kept of [".glass {", "@keyframes fadeInUp", "html:has([data-admin-root])"]) {
    expect(css, "globals.css must still contain " + kept).toContain(kept);
  }

  const files = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(ts|tsx|css)$/.test(file) && file !== "src/app/globals.css");
  const offenders: string[] = [];
  for (const file of files) {
    if (!fs.existsSync(path.join(process.cwd(), file))) continue;
    const text = readText(file);
    for (const word of ["card-flip", "card-front", "card-back", "rotate-y-180", "preserve-3d", "perspective-1000", "backface-hidden"]) {
      if (text.includes(word)) offenders.push(file + " has " + word);
    }
  }
  expect(offenders).toEqual([]);
});

test("E2E-16: Reference.md describes cards that grow and no longer mentions a flip", async () => {
  const reference = readText("Reference.md");
  expect(reference).toContain("cards that grow with their content");
  expect(reference.toLowerCase()).not.toContain("flip");
  expect(reference).not.toContain("flippedCards");
});

test("E2E-17: the older specs no longer read the flip cards", async () => {
  const projects = readText("e2e/owner-publishes-projects.spec.ts");
  const outage = readText("e2e/site-survives-database-outage.spec.ts");
  for (const [name, text] of [["owner-publishes-projects", projects], ["site-survives-database-outage", outage]] as Array<[string, string]>) {
    expect(text, name).not.toContain(".card-front");
    expect(text, name).not.toContain(".card-back");
  }
  for (const phrase of ["Click to see details", "Click to go back", '[role="button"][aria-expanded]', "cardOf("]) {
    expect(projects, "owner-publishes-projects must not contain " + phrase).not.toContain(phrase);
  }
  expect(projects).toContain("Project cards");
  expect(projects).toContain('test("E2E-13');
  expect(outage).toContain("section#projects h3");
});
