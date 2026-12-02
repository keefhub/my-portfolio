import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for docs/requirements/greenhouse-redesign-intent.md. Each test reaches the redesigned site the way a
// visitor (or the owner, for the panel) does, across the six slices, against the production build served by `next start`.

test.describe.configure({ mode: "serial" });
test.setTimeout(240000);
test.use({ actionTimeout: 10000 });

const ROOT = process.cwd();
const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";

let seededKey: string | null = null;

function dbReset(): void {
  seededKey = null;
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

const PUBLISH = "/api/admin/publish/";
const PANEL = "/bright-warm-greenhouse/";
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
const readText = (file: string): string => fs.readFileSync(path.join(ROOT, file), "utf8");

async function withOwner<T>(base: string, run: (request: APIRequestContext) => Promise<T>): Promise<T> {
  const request = await playwrightRequest.newContext({ baseURL: base });
  try {
    return await run(request);
  } finally {
    await request.dispose();
  }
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

type Scheme = "light" | "dark";
type Size = { width: number; height: number };

async function newContext(
  browser: Browser,
  base: string,
  scheme: Scheme,
  saved?: Scheme,
  viewport: Size = { width: 1280, height: 800 },
  extra: { isMobile?: boolean; hasTouch?: boolean; reducedMotion?: "reduce" | "no-preference"; timezoneId?: string } = {},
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

const phone = (browser: Browser, base: string, width: number, scheme: Scheme = "light", height = 800) =>
  newContext(browser, base, scheme, scheme, { width, height }, { isMobile: true, hasTouch: true });

const desktop = (browser: Browser, base: string, scheme: Scheme = "light", width = 1280) =>
  newContext(browser, base, scheme, scheme, { width, height: 800 });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box");
  return box;
}

// ---------------------------------------------------------------------------------------------------------------------
// Colour and font helpers
// ---------------------------------------------------------------------------------------------------------------------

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

function firstFamily(fontFamily: string): string {
  return fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
}

const familyOf = async (locator: Locator): Promise<string> =>
  firstFamily(await locator.first().evaluate((el) => getComputedStyle(el).fontFamily));

/** Contrast of every visible piece of text against the colour it sits on, measured in the page itself. */
async function scanContrast(page: Page): Promise<{ checked: number; skipped: number; failures: string[] }> {
  return page.evaluate(() => {
    type Rgba = { r: number; g: number; b: number; a: number };
    const parse = (css: string): Rgba | null => {
      const srgb = css.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/);
      if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
      const m = css.match(/rgba?\(([^)]*)\)/);
      if (!m) return null;
      const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const over = (top: Rgba, below: Rgba): Rgba => {
      const a = top.a + below.a * (1 - top.a);
      if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
      const mix = (t: number, b: number) => (t * top.a + b * below.a * (1 - top.a)) / a;
      return { r: mix(top.r, below.r), g: mix(top.g, below.g), b: mix(top.b, below.b), a };
    };
    const lum = (c: Rgba): number => {
      const [r, g, b] = [c.r, c.g, c.b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: Rgba, b: Rgba): number => {
      const la = lum(a);
      const lb = lum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const failures: string[] = [];
    let checked = 0;
    let skipped = 0;
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "");
      if (own.length === 0) continue;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (rect.width <= 2 || rect.height <= 2 || style.visibility === "hidden" || style.display === "none") continue;
      let opacity = 1;
      let layers: Rgba[] = [];
      let hasImage = false;
      for (let node: Element | null = el; node; node = node.parentElement) {
        const s = getComputedStyle(node);
        opacity *= Number(s.opacity);
        if (s.backgroundImage !== "none") hasImage = true;
        const bg = parse(s.backgroundColor);
        if (bg && bg.a > 0) {
          layers.push(bg);
          if (bg.a === 1) break;
        }
      }
      if (hasImage) {
        skipped += 1;
        continue;
      }
      let base: Rgba = parse(getComputedStyle(document.body).backgroundColor) ?? { r: 255, g: 255, b: 255, a: 1 };
      if (base.a < 1) base = over(base, { r: 255, g: 255, b: 255, a: 1 });
      for (const layer of layers.reverse()) base = over(layer, base);
      const fg = parse(style.color);
      if (!fg) continue;
      const text = over({ ...fg, a: fg.a * opacity }, base);
      checked += 1;
      const r = ratio({ ...text, a: 1 }, { ...base, a: 1 });
      if (r < 4.5) failures.push(el.tagName.toLowerCase() + " \"" + (el.textContent ?? "").trim().slice(0, 40) + "\" " + r.toFixed(2));
    }
    return { checked, skipped, failures };
  });
}

/** Elements whose text a fixed-size box cuts off, or that clamp or truncate it. */
async function scanClipped(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      if (el.closest("pre, .table-scroll, nav, [data-admin-root]")) continue;
      if (!(el.textContent ?? "").trim()) continue;
      const node = el as HTMLElement;
      const style = getComputedStyle(node);
      if (style.display === "none") continue;
      const clampValue = style.getPropertyValue("-webkit-line-clamp");
      const clamped = clampValue !== "" && clampValue !== "none";
      const hiddenY = style.overflowY === "hidden" || style.overflowY === "clip";
      const hiddenX = style.overflowX === "hidden" || style.overflowX === "clip";
      const scrollsY = style.overflowY === "auto" || style.overflowY === "scroll";
      const cutY = (hiddenY || scrollsY) && node.scrollHeight > node.clientHeight + 1;
      const cutX = hiddenX && node.scrollWidth > node.clientWidth + 1;
      if (clamped || cutY || cutX || style.textOverflow === "ellipsis") {
        out.push(node.tagName.toLowerCase() + " \"" + (node.textContent ?? "").trim().slice(0, 40) + "\"");
      }
    }
    return out;
  });
}

async function sideways(page: Page): Promise<{ scrollWidth: number; innerWidth: number; scrollX: number }> {
  return page.evaluate(() => {
    const scrollWidth = document.documentElement.scrollWidth;
    window.scrollTo(2000, 0);
    return { scrollWidth, innerWidth: window.innerWidth, scrollX: window.scrollX };
  });
}

const angleOf = (matrix: string): number => {
  const m = matrix.match(/matrix\(([^)]*)\)/);
  if (!m) return NaN;
  const [a, b] = m[1].split(",").map((v) => Number(v.trim()));
  return (Math.atan2(b, a) * 180) / Math.PI;
};

// ---------------------------------------------------------------------------------------------------------------------
// Fixtures: one site that holds a published item of every kind, with long and awkward text among it
// ---------------------------------------------------------------------------------------------------------------------

type Profile = {
  name: string;
  headline: string;
  about: string[];
  photo: string;
  email: string;
  resumeLink: string;
  socialLinks: Array<{ label: string; url: string }>;
};

const PROFILE: Profile = {
  name: "Keith Lim",
  headline: "Software Engineer",
  about: ["First about paragraph for the visitor.", "Second about paragraph for the visitor."],
  photo: "/profile/placeholder.jpg",
  email: "",
  resumeLink: "/resume.pdf",
  socialLinks: [
    { label: "GitHub", url: "https://github.com/example" },
    { label: "LinkedIn", url: "https://www.linkedin.com/in/example" },
  ],
};
const PROFILE_NO_PHOTO: Profile = { ...PROFILE, photo: "" };

type Exp = { year: string; title: string; company: string; duration: string; description: string; details: string[] };
const EXP_A: Exp = {
  year: "2026",
  title: "Platform Engineer",
  company: "Northwind Ltd",
  duration: "Mar 2026 - Present",
  description: "Builds the deployment tooling and keeps it running for the whole team.",
  details: ["Cut deploy time from 40 to 9 minutes", "Moved 12 services to containers", "Wrote the on-call guide", "Trained 6 new engineers"],
};
const EXP_B: Exp = {
  year: "2024",
  title: "Software Engineer",
  company: "Contoso Pte Ltd",
  duration: "Jan 2024 - Feb 2026",
  description: "Maintained the billing service.",
  details: ["Reduced invoice errors by 40%", "Added the refund flow"],
};
const EXP_LONG: Exp = {
  year: "2022",
  title: "W".repeat(40),
  company: "Northwind Trading Logistics and Supply Chain Holdings Pte Co",
  duration: "Jun 2022 - Dec 2023",
  description: "Platform work item. ".repeat(29) + "Platform work items.",
  details: Array.from({ length: 10 }, (_, i) => "Detail point " + String(i + 1).padStart(2, "0") + " keeps its whole sentence readable on a small phone screen"),
};
const EXP_PLAIN: Exp = { year: "2020", title: "Junior Developer", company: "Fabrikam Inc", duration: "Jun 2020 - Dec 2021", description: "Fixed bugs and wrote tests.", details: [] };
const EXPERIENCE: Exp[] = [EXP_A, EXP_B, EXP_LONG, EXP_PLAIN];

type Proj = { title: string; shortDesc: string; description: string[]; tech: string[]; github: string; demo: string };
const PROJ_FULL: Proj = {
  title: "Quantum Notes",
  shortDesc: "A notes app for fast capture",
  description: ["Captures a note in one tap.", "Syncs across devices in under a second.", "Exports every note as Markdown."],
  tech: ["React", "Supabase"],
  github: "https://github.com/example/quantum-notes",
  demo: "https://notes.example.com",
};
const PROJ_TALL: Proj = {
  title: "Tall Project",
  shortDesc: "A project with much more to say than its neighbours do, so its card grows well past them.",
  description: Array.from({ length: 8 }, (_, i) => "Line " + (i + 1) + " of the tall project describes one more thing that the visitor can read without tapping."),
  tech: ["TypeScript", "Next.js", "Tailwind", "PostgreSQL", "Playwright", "Docker"],
  github: "https://github.com/example/tall",
  demo: "https://tall.example.com",
};
const PROJ_SHORT: Proj = { title: "Short One", shortDesc: "", description: ["One short line."], tech: [], github: "", demo: "" };
const PROJ_LONG: Proj = {
  title: "Pneumonoultramicroscopicsilicovolcanoconiosis".repeat(2),
  shortDesc: "Antidisestablishmentarianism".repeat(3),
  description: ["Floccinaucinihilipilification".repeat(3), "Plain words follow so the line wraps over several rows on a narrow phone screen, then keep going for a while."],
  tech: ["Supercalifragilisticexpialidocious".repeat(2), "Next.js"],
  github: "https://github.com/example/" + "very-long-repository-name-".repeat(12) + "end",
  demo: "https://demo.example.com/" + "segment/".repeat(40) + "index.html",
};
const PROJECTS: Proj[] = [PROJ_FULL, PROJ_TALL, PROJ_SHORT, PROJ_LONG];

type Cert = { name: string; icon: string; url: string };
const CERTS: Cert[] = [
  { name: "Scrum Master Certified", icon: "/certs/scrum.png", url: "https://example.com/credentials/scrum" },
  { name: "Cloud Practitioner", icon: "/certs/blockchain.png", url: "https://example.com/credentials/cloud" },
  { name: "Python Automation", icon: "/certs/google-python.png", url: "" },
  { name: "Q".repeat(80), icon: "/certs/scrum.png", url: "https://example.com/credentials/" + "long/".repeat(30) },
];

type Category = { category: string; tools: Array<{ name: string; icon: string }> };
const TECH: Category[] = [
  { category: "Frontend", tools: [{ name: "React", icon: "/icons/react.png" }, { name: "Angular", icon: "/icons/angular.png" }, { name: "TypeScript", icon: "/icons/typescript.png" }] },
  { category: "Backend", tools: [{ name: "Node.js", icon: "/icons/node.png" }, { name: "C#", icon: "/icons/csharp.png" }] },
  { category: "M".repeat(60), tools: [{ name: "N".repeat(60), icon: "/icons/react.png" }] },
];

type Post = { slug: string; status: "published" | "draft"; title: string; excerpt: string; date: string; tags: string[]; featured: boolean; coverImage: string; coverAlt: string; body: string };
const rep = (ch: string, n: number): string => ch.repeat(n);
const WIDE_BODY =
  "Pothos roots in water within two weeks. Read the [docs](https://example.com/docs) and run `npm run build` once.\n\n```js\n// root it\nconst answer = 42;\n```\n\n```\n" +
  rep("x", 300) +
  "\n```\n\n| Column_alpha_01 | Column_beta_002 | Column_gamma_03 | Column_delta_04 | Column_theta_05 | Column_kappa_06 |\n| --- | --- | --- | --- | --- | --- |\n| value_alpha_001 | value_beta_0002 | value_gamma_003 | value_delta_004 | value_theta_005 | value_kappa_006 |\n\n<table><tr>" +
  ["Raw_cell_alpha_0001", "Raw_cell_beta_00002", "Raw_cell_gamma_0003", "Raw_cell_delta_0004", "Raw_cell_theta_0005", "Raw_cell_kappa_0006"].map((c) => "<td>" + c + "</td>").join("") +
  "</tr></table>\n";
const POST_WIDE: Post = {
  slug: "wide-post",
  status: "published",
  title: "Growing pothos from cuttings",
  excerpt: "Cut below a node and root it in water.",
  date: "2026-03-10",
  tags: ["plants", "propagation"],
  featured: true,
  coverImage: "/certs/scrum.png",
  coverAlt: "A pothos cutting in a jar",
  body: WIDE_BODY,
};
const POST_ROW: Post = {
  slug: "watering-in-winter",
  status: "published",
  title: "Watering a pothos in winter",
  excerpt: "Less water, more light.",
  date: "2026-04-20",
  tags: ["care"],
  featured: false,
  coverImage: "/certs/blockchain.png",
  coverAlt: "Water droplets",
  body: "Water less in winter.\n",
};
const POST_LONG: Post = {
  slug: "long-words",
  status: "published",
  title: rep("W", 120),
  excerpt: rep("X", 150),
  date: "2026-02-05",
  tags: [rep("T", 60)],
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: rep("Y", 200) + "\n",
};
const POST_DRAFT: Post = {
  slug: "unfinished-draft",
  status: "draft",
  title: "An unfinished draft",
  excerpt: "Not ready.",
  date: "2026-05-01",
  tags: [],
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: "Draft body.\n",
};
const POSTS: Post[] = [POST_WIDE, POST_ROW, POST_LONG, POST_DRAFT];
const PUBLISHED_POSTS = (posts: Post[]): Post[] => posts.filter((p) => p.status === "published");

type Fixture = { key: string; profile: Profile; experience: Exp[]; projects: Proj[]; certs: Cert[]; tech: Category[]; posts: Post[] };
const FULL: Fixture = { key: "full", profile: PROFILE, experience: EXPERIENCE, projects: PROJECTS, certs: CERTS, tech: TECH, posts: POSTS };
const NO_FEATURED: Fixture = { ...FULL, key: "no-featured", posts: POSTS.map((p) => ({ ...p, featured: false })) };
const NO_PHOTO: Fixture = { ...FULL, key: "no-photo", profile: PROFILE_NO_PHOTO };

const uuid = (prefix: string, i: number): string => `${prefix}-${prefix}-4${prefix.slice(1)}-8${prefix.slice(1)}-` + String(i + 1).padStart(12, "0");

async function seed(base: string, fixture: Fixture): Promise<void> {
  if (seededKey === fixture.key) return;
  await blank(base);
  const rows = <T,>(prefix: string, list: T[]) => list.map((data, i) => ({ id: uuid(prefix, i), position: i, data }));
  fs.writeFileSync(
    DB_FILE,
    JSON.stringify({
      profile: fixture.profile,
      experience: rows("cccccccc", fixture.experience),
      projects: rows("dddddddd", fixture.projects),
      certifications: rows("aaaaaaaa", fixture.certs),
      tech_categories: rows("bbbbbbbb", fixture.tech),
      blog_posts: fixture.posts.map((p) => ({
        slug: p.slug,
        status: p.status,
        data: { title: p.title, excerpt: p.excerpt, date: p.date, tags: p.tags, featured: p.featured, coverImage: p.coverImage, coverAlt: p.coverAlt, body: p.body },
      })),
    }),
  );
  await publish(base);
  await waitFor(base, "/", fixture.profile.about[0]);
  await waitFor(base, "/", "Fabrikam Inc");
  await waitFor(base, "/", "Short One");
  await waitFor(base, "/", "Python Automation");
  await waitFor(base, "/", "TypeScript");
  await waitFor(base, "/blog/", POST_ROW.title);
  await waitFor(base, "/blog/" + POST_WIDE.slug + "/", POST_WIDE.title);
  seededKey = fixture.key;
}

test.afterAll(async () => {
  await blank(baseUrlOf());
  dbReset();
});

const WIDTHS = [360, 390, 430];

const experienceItems = (page: Page) => page.locator("section#experience").getByRole("list", { name: "Experience timeline" }).locator(":scope > li");
const projectCards = (page: Page) => page.locator("section#projects").getByRole("list", { name: "Project cards" }).locator(":scope > li");

async function openAllDetails(page: Page): Promise<void> {
  const buttons = page.locator("section#experience").getByRole("button", { name: "Show details" });
  const n = await buttons.count();
  for (let i = 0; i < n; i++) await buttons.first().click();
}

/** Scroll down the page in screen-sized steps, the way a visitor reads it, so that anything revealed on scroll appears. */
async function scrollThrough(page: Page): Promise<void> {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = await page.evaluate(() => window.innerHeight);
  for (let y = 0; y <= height; y += Math.max(200, step - 100)) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function isHoverless(page: Page): Promise<boolean> {
  return page.evaluate(() => !window.matchMedia("(hover: hover)").matches);
}

// =====================================================================================================================
// §6.1 and §5.1: nothing scrolls sideways
// =====================================================================================================================

test("E2E-ACC-01: at 360, 390 and 430 the landing page, the blog list and a blog post do not scroll sideways, even with long words and every detail open (§6.1, §5.1)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  let measured = 0;
  for (const width of WIDTHS) {
    for (const url of ["/", "/blog/", "/blog/" + POST_WIDE.slug + "/", "/blog/" + POST_LONG.slug + "/"]) {
      const context = await phone(browser, base, width);
      const page = await context.newPage();
      try {
        await page.goto(url, { waitUntil: "load" });
        if (url === "/") await openAllDetails(page);
        const side = await sideways(page);
        expect(side.innerWidth, "viewport at " + width).toBe(width);
        expect(side.scrollWidth, "scroll width at " + width + " on " + url).toBeLessThanOrEqual(width);
        expect(side.scrollX, "scroll x at " + width + " on " + url).toBe(0);
        measured += 1;
        if (width === 360 && url === "/") {
          // control: the measurement does see a page that is wider than the screen
          await page.evaluate(() => {
            const wide = document.createElement("div");
            wide.id = "acc-wide-control";
            wide.style.cssText = "position:absolute;top:0;left:0;width:2000px;height:4px";
            document.body.appendChild(wide);
          });
          const control = await sideways(page);
          expect(control.scrollWidth, "the control element must widen the page").toBeGreaterThan(width);
        }
      } finally {
        await context.close();
      }
    }
  }
  expect(measured).toBe(12);
});

// =====================================================================================================================
// §6.2 and §5.2, §5.3: everything is readable on a phone, without hover and without being cut off
// =====================================================================================================================

test("E2E-ACC-02: on a phone every Experience entry and project is readable in full by tapping alone: description, details, tags and links (§6.2, §5.2)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  for (const width of WIDTHS) {
    const context = await phone(browser, base, width);
    const page = await context.newPage();
    await page.goto("/");
    expect(await isHoverless(page), "the phone must be a device without hover").toBe(true);

    const items = experienceItems(page);
    await expect(items).toHaveCount(EXPERIENCE.length);
    for (let i = 0; i < EXPERIENCE.length; i++) {
      const entry = items.nth(i);
      const e = EXPERIENCE[i];
      for (const text of [e.year, e.title, e.company, e.duration, e.description]) {
        await expect(entry.getByText(text, { exact: true }), "entry " + i + " " + text.slice(0, 20)).toBeVisible();
      }
      if (e.details.length === 0) {
        await expect(entry.getByRole("button")).toHaveCount(0);
        continue;
      }
      await expect(entry.getByRole("button", { name: "Show details" })).toHaveCount(1);
      await entry.getByRole("button", { name: "Show details" }).tap();
      for (const detail of e.details) await expect(entry.getByText(detail, { exact: true }), "entry " + i + " detail " + detail.slice(0, 20)).toBeVisible();
    }

    const cards = projectCards(page);
    await expect(cards).toHaveCount(PROJECTS.length);
    for (let i = 0; i < PROJECTS.length; i++) {
      const card = cards.nth(i);
      const p = PROJECTS[i];
      await expect(card.locator("h3")).toHaveText(p.title);
      if (p.shortDesc !== "") await expect(card.getByText(p.shortDesc, { exact: true })).toBeVisible();
      for (const line of p.description) await expect(card.getByText(line, { exact: true }), "project " + i + " line").toBeVisible();
      for (const tag of p.tech) await expect(card.getByRole("list", { name: "Technologies" }).getByText(tag, { exact: true })).toBeVisible();
      const github = card.getByRole("link", { name: "GitHub", exact: true });
      const demo = card.getByRole("link", { name: "Live Demo", exact: true });
      if (p.github !== "") {
        await expect(github).toBeVisible();
        await expect(github).toHaveAttribute("href", p.github);
      } else await expect(github).toHaveCount(0);
      if (p.demo !== "") {
        await expect(demo).toBeVisible();
        await expect(demo).toHaveAttribute("href", p.demo);
      } else await expect(demo).toHaveCount(0);
    }
    await expect(page.locator("section#projects").getByRole("button")).toHaveCount(0);
    await context.close();
  }
});

test("E2E-ACC-03: the profile on a phone shows the name, headline, every About paragraph and every social link without hover (§5.2)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const context = await phone(browser, base, 360);
  const page = await context.newPage();
  await page.goto("/");
  const hero = page.locator("section#hero");
  await expect(hero.getByRole("heading", { level: 1, name: PROFILE.name, exact: true })).toBeVisible();
  await expect(hero.getByText(PROFILE.headline, { exact: true })).toBeVisible();
  for (const link of PROFILE.socialLinks) {
    const anchor = hero.getByRole("link", { name: link.label });
    await expect(anchor).toBeVisible();
    await expect(anchor).toHaveAttribute("href", link.url);
  }
  for (const paragraph of PROFILE.about) await expect(page.locator("section#about").getByText(paragraph, { exact: true })).toBeVisible();
  await context.close();
});

test("E2E-ACC-04: no landing page or blog text is cut off by a fixed-height box, a clamp or an ellipsis, on a phone or a laptop (§5.3)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const pages: Array<[number, string]> = [];
  for (const width of [360, 430, 1280]) for (const url of ["/", "/blog/", "/blog/" + POST_WIDE.slug + "/", "/blog/" + POST_LONG.slug + "/"]) pages.push([width, url]);
  let first = true;
  for (const [width, url] of pages) {
    const context = width === 1280 ? await desktop(browser, base) : await phone(browser, base, width);
    const page = await context.newPage();
    try {
      await page.goto(url);
      if (url === "/") await openAllDetails(page);
      expect(await scanClipped(page), "clipped text at " + width + " on " + url).toEqual([]);
      if (first) {
        first = false;
        // control: the scan does report a box that cuts its text off
        await page.evaluate(() => {
          const box = document.createElement("div");
          box.id = "acc-clip-control";
          box.style.cssText = "height:10px;overflow:hidden;width:100px";
          box.textContent = "This text is far taller than the box that holds it, so most of it is cut off at the bottom.";
          document.body.appendChild(box);
        });
        expect((await scanClipped(page)).length, "the control box must be reported").toBeGreaterThan(0);
      }
    } finally {
      await context.close();
    }
  }
});

// =====================================================================================================================
// §6.3: certification links
// =====================================================================================================================

test("E2E-ACC-05: every certification that has a link shows it without hover and a tap opens it; one without a link shows no link, and every tech item is shown (§6.3, §5.2)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const context = await phone(browser, base, 360);
  await context.route("https://example.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>credential</p>" }));
  const page = await context.newPage();
  await page.goto("/");
  expect(await isHoverless(page)).toBe(true);
  const section = page.locator("section#certifications");
  await section.scrollIntoViewIfNeeded();
  const withLink = CERTS.filter((c) => c.url !== "");
  const links = section.getByRole("link");
  await expect(links).toHaveCount(withLink.length);
  for (let i = 0; i < withLink.length; i++) {
    const link = links.nth(i);
    await expect(link).toBeVisible();
    await expect(link).toContainText("View Credential");
    await expect(link).toHaveAttribute("href", withLink[i].url);
    const opacity = await link.getByText("View Credential", { exact: false }).first().evaluate((el) => getComputedStyle(el).opacity);
    expect(opacity).toBe("1");
  }
  for (const cert of CERTS) await expect(section.getByText(cert.name, { exact: true })).toBeVisible();
  expect(await section.innerText()).toContain("Python Automation");
  expect((await section.innerText()).match(/View Credential/g)?.length).toBe(withLink.length);
  const popup = context.waitForEvent("page");
  await links.first().tap();
  expect((await popup).url()).toBe(withLink[0].url);

  const tech = page.locator("section#tech");
  await tech.scrollIntoViewIfNeeded();
  for (const category of TECH) {
    await expect(tech.getByRole("heading", { level: 3, name: category.category, exact: true })).toBeVisible();
    for (const tool of category.tools) await expect(tech.getByText(tool.name, { exact: true })).toBeVisible();
  }
  await context.close();
});

// =====================================================================================================================
// §6.4 and §5.4: contrast
// =====================================================================================================================

for (const scheme of ["light", "dark"] as const) {
  test(`E2E-ACC-06: every piece of landing and blog text measures at least 4.5:1 against what it sits on in ${scheme} mode, on a phone and a laptop (§6.4, §5.4)`, async ({ browser }) => {
    const base = baseUrlOf();
    await seed(base, FULL);
    let checked = 0;
    for (const width of [360, 1280]) {
      for (const url of ["/", "/blog/", "/blog/" + POST_WIDE.slug + "/"]) {
        const context = width === 1280 ? await desktop(browser, base, scheme) : await phone(browser, base, width, scheme);
        const page = await context.newPage();
        try {
          await page.goto(url);
          await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
          if (url === "/") await openAllDetails(page);
          await scrollThrough(page);
          // entrance fades may still be running just after load, so a failing reading is repeated until it settles
          await expect.poll(async () => (await scanContrast(page)).failures, { timeout: 8000, message: `${scheme} ${width} ${url} text below 4.5:1` }).toEqual([]);
          const result = await scanContrast(page);
          expect(result.checked, `${scheme} ${width} ${url} text measured`).toBeGreaterThan(10);
          checked += result.checked;
        } finally {
          await context.close();
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
}

test("E2E-ACC-07: the contrast scan fails a pale link on a pale page, so a pass means something (§6.4)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const context = await desktop(browser, base);
  const page = await context.newPage();
  try {
    await page.goto("/blog/");
    await page.evaluate(() => {
      const a = document.createElement("a");
      a.href = "#";
      a.id = "acc-pale-control";
      a.textContent = "Pale control link";
      a.style.cssText = "color:rgb(200,210,235);background-color:rgb(247,245,239);display:inline-block;padding:4px";
      document.body.appendChild(a);
    });
    const result = await scanContrast(page);
    expect(result.failures.some((f) => f.includes("Pale control link"))).toBe(true);
  } finally {
    await context.close();
  }
});

// =====================================================================================================================
// §6.5: fonts
// =====================================================================================================================

test("E2E-ACC-08: headings use Fraunces, body text Geist, and dates, tags, years and code Geist Mono, on the landing page and the blog (§6.5)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const context = await desktop(browser, base);
  const page = await context.newPage();
  try {
    await page.goto("/");
    expect(await familyOf(page.locator("section#hero h1"))).toBe("Fraunces");
    for (const id of ["about", "experience", "projects", "tech", "certifications"]) {
      expect(await familyOf(page.locator(`section#${id} h2`)), id + " heading").toBe("Fraunces");
    }
    const first = experienceItems(page).first();
    expect(await familyOf(first.locator("h3"))).toBe("Fraunces");
    expect(await familyOf(first.getByText(EXP_A.year, { exact: true }))).toBe("Geist Mono");
    expect(await familyOf(first.getByText(EXP_A.duration, { exact: true }))).toBe("Geist Mono");
    expect(await familyOf(first.getByText(EXP_A.company, { exact: true }))).toBe("Geist");
    expect(await familyOf(first.getByText(EXP_A.description, { exact: true }))).toBe("Geist");
    expect(await familyOf(projectCards(page).first().locator("h3"))).toBe("Fraunces");
    expect(await familyOf(projectCards(page).first().getByRole("list", { name: "Technologies" }).getByRole("listitem"))).toBe("Geist Mono");
    expect(await familyOf(page.locator("section#about p"))).toBe("Geist");

    await page.goto("/blog/");
    expect(await familyOf(page.locator("main h1"))).toBe("Fraunces");
    expect(await familyOf(page.locator("main article h2").first())).toBe("Fraunces");
    expect(await familyOf(page.locator("main article time").first())).toBe("Geist Mono");
    expect(await familyOf(page.locator("main article").first().getByText("plants", { exact: true }))).toBe("Geist Mono");

    await page.goto("/blog/" + POST_WIDE.slug + "/");
    expect(await familyOf(page.getByRole("heading", { level: 1, name: POST_WIDE.title, exact: true }))).toBe("Fraunces");
    expect(await familyOf(page.locator("time").first())).toBe("Geist Mono");
    expect(await familyOf(page.locator(".prose pre code").first())).toBe("Geist Mono");
    expect(await familyOf(page.locator(".prose p").first())).toBe("Geist");
  } finally {
    await context.close();
  }
});

// =====================================================================================================================
// §6.6: palette
// =====================================================================================================================

const PALETTE = {
  light: { body: "rgb(247, 245, 239)", text: "rgb(31, 42, 34)", colors: ["rgb(53, 107, 68)", "rgb(138, 109, 18)", "rgb(244, 220, 212)", "rgb(220, 216, 203)"], backgrounds: ["rgb(214, 231, 211)", "rgb(243, 230, 179)"], button: "rgb(53, 107, 68)" },
  dark: { body: "rgb(18, 23, 20)", text: "rgb(231, 236, 230)", colors: ["rgb(143, 199, 156)", "rgb(227, 201, 107)", "rgb(58, 38, 34)", "rgb(42, 53, 45)"], backgrounds: ["rgb(35, 56, 42)", "rgb(58, 51, 32)"], button: "rgb(143, 199, 156)" },
};

for (const scheme of ["light", "dark"] as const) {
  test(`E2E-ACC-09: the ${scheme} page wears the golden-pothos palette: paper, ink, pothos green, gold, blush, leaf and gold washes and line (§6.6)`, async ({ browser }) => {
    const base = baseUrlOf();
    await seed(base, FULL);
    const expected = PALETTE[scheme];
    for (const width of [360, 1280]) {
      const context = width === 1280 ? await desktop(browser, base, scheme) : await phone(browser, base, width, scheme);
      const page = await context.newPage();
      try {
        await page.goto("/");
        await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
        await expect(page.locator("body")).toHaveCSS("background-color", expected.body);
        await expect(page.locator("body")).toHaveCSS("color", expected.text);
        const colorTokens = ["--accent-primary", "--accent-secondary", "--wash-blush", "--border"];
        for (let i = 0; i < colorTokens.length; i++) expect(await probe(page, "color", colorTokens[i]), colorTokens[i]).toBe(expected.colors[i]);
        const backgroundTokens = ["--accent-primary-subtle", "--accent-secondary-subtle"];
        for (let i = 0; i < backgroundTokens.length; i++) expect(await probe(page, "background-color", backgroundTokens[i]), backgroundTokens[i]).toBe(expected.backgrounds[i]);
        await expect(page.getByRole("link", { name: "View My Work" })).toHaveCSS("background-color", expected.button);
      } finally {
        await context.close();
      }
    }
  });
}

// =====================================================================================================================
// §6.7, §6.8, §5.9: the polaroid
// =====================================================================================================================

test("E2E-ACC-10: the profile photo is a polaroid tilted about -3 degrees, with a square photo and the owner's name only as its caption, on phone and desktop, in both themes (§6.7, §5.9)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  for (const scheme of ["light", "dark"] as const) {
    for (const width of [360, 390, 430, 1280]) {
      const context = width === 1280 ? await desktop(browser, base, scheme) : await phone(browser, base, width, scheme);
      const page = await context.newPage();
      try {
        await page.goto("/");
        const hero = page.locator("section#hero");
        const figure = hero.getByRole("figure");
        await expect(figure).toHaveCount(1);
        const angle = angleOf(await figure.evaluate((el) => getComputedStyle(el).transform));
        expect(angle, `${scheme} ${width}`).toBeGreaterThanOrEqual(-3.05);
        expect(angle, `${scheme} ${width}`).toBeLessThanOrEqual(-2.95);
        const photo = hero.getByRole("img", { name: "Portrait of " + PROFILE.name });
        await expect(photo).toBeVisible();
        const size = await photo.evaluate((el) => ({ w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }));
        expect(Math.abs(size.w - size.h), `${scheme} ${width} square`).toBeLessThanOrEqual(1);
        expect(size.w).toBeGreaterThanOrEqual(200);
        const caption = hero.locator("figcaption");
        await expect(caption).toHaveCount(1);
        expect(await caption.textContent()).toBe(PROFILE.name);
        expect(await hero.innerText()).not.toMatch(/singapore/i);
      } finally {
        await context.close();
      }
    }
  }
});

test("E2E-ACC-11: a tall, non-square photo is cropped to a square, not stretched (§5.9)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const context = await desktop(browser, base);
  const page = await context.newPage();
  try {
    // serve a tall (1:2) picture in place of the square placeholder so the crop is really exercised
    const tall = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="800" viewBox="0 0 400 800"><rect width="400" height="800" fill="#808080"/><rect y="300" width="400" height="200" fill="#404040"/></svg>';
    await page.route("**/profile/placeholder.jpg*", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: tall }));
    await page.goto("/");
    const photoImg = page.locator("section#hero").getByRole("img", { name: "Portrait of " + PROFILE.name });
    await expect(photoImg).toBeVisible();
    await expect.poll(() => photoImg.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
    const fit = await photoImg.evaluate((el) => {
      const img = el as HTMLImageElement;
      return { fit: getComputedStyle(img).objectFit, natural: img.naturalWidth / Math.max(1, img.naturalHeight), shown: img.offsetWidth / Math.max(1, img.offsetHeight) };
    });
    // the shown box is square; unless the file is itself square it must be cropped (cover), never stretched
    expect(Math.abs(fit.shown - 1)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(fit.natural - 1), "the served picture is not square").toBeGreaterThan(0.3);
    expect(fit.fit).toBe("cover");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-12: with no photo published, no polaroid, frame, caption or image appears in the hero, and the page has no error (§6.8, §5.9)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, NO_PHOTO);
  for (const width of [360, 1280]) {
    const context = width === 1280 ? await desktop(browser, base) : await phone(browser, base, width);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    try {
      await page.goto("/");
      const hero = page.locator("section#hero");
      await expect(hero.getByRole("heading", { level: 1, name: PROFILE.name, exact: true })).toBeVisible();
      for (const selector of ["figure", "figcaption", "img", ".polaroid"]) await expect(hero.locator(selector), selector + " at " + width).toHaveCount(0);
      await expect(page.getByRole("figure")).toHaveCount(0);
      await expect(page.getByRole("img", { name: "Portrait of " + PROFILE.name })).toHaveCount(0);
      const side = await sideways(page);
      expect(side.scrollWidth).toBeLessThanOrEqual(width);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
  dbReset(); // the next test reseeds with the photo
});

// =====================================================================================================================
// §6.9: layout of hero, timeline and cards
// =====================================================================================================================

test("E2E-ACC-13: on a laptop the hero has the name on the left and the polaroid on the right; on a phone the polaroid sits below the buttons and links (§6.9)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  for (const width of [1280, 768]) {
    const context = await desktop(browser, base, "light", width);
    const page = await context.newPage();
    try {
      await page.goto("/");
      const h1 = await boxOf(page.locator("section#hero").getByRole("heading", { level: 1, name: PROFILE.name, exact: true }));
      const figure = await boxOf(page.locator("section#hero").getByRole("figure"));
      expect(h1.x + h1.width, "width " + width).toBeLessThanOrEqual(figure.x);
      expect(h1.x + h1.width / 2).toBeLessThan(width / 2);
      expect(figure.x + figure.width / 2).toBeGreaterThan(width / 2);
    } finally {
      await context.close();
    }
  }
  const context = await phone(browser, base, 390);
  const page = await context.newPage();
  try {
    await page.goto("/");
    const hero = page.locator("section#hero");
    const figure = await boxOf(hero.getByRole("figure"));
    const about = await boxOf(hero.getByRole("link", { name: "About Me" }));
    const social = await boxOf(hero.locator("a[aria-label]").last());
    expect(figure.y).toBeGreaterThanOrEqual(about.y + about.height);
    expect(figure.y).toBeGreaterThanOrEqual(social.y + social.height);
    expect(figure.x).toBeGreaterThanOrEqual(0);
    expect(figure.x + figure.width).toBeLessThanOrEqual(390);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-14: Experience is a left-rail timeline whose details open in place and push later entries down (§6.9)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  for (const width of [390, 1280]) {
    const context = width === 1280 ? await desktop(browser, base) : await phone(browser, base, width);
    const page = await context.newPage();
    try {
      await page.goto("/");
      const list = page.locator("section#experience").getByRole("list", { name: "Experience timeline" });
      const items = experienceItems(page);
      await expect(items).toHaveCount(EXPERIENCE.length);
      const border = await list.evaluate((el) => {
        const s = getComputedStyle(el);
        return { width: s.borderLeftWidth, style: s.borderLeftStyle };
      });
      expect(border).toEqual({ width: "2px", style: "solid" });
      const listBox = await boxOf(list);
      for (let i = 0; i < EXPERIENCE.length; i++) {
        const titleBox = await boxOf(items.nth(i).locator("h3"));
        expect(titleBox.x - listBox.x, "entry " + i + " sits to the right of the rail").toBeGreaterThanOrEqual(8);
      }
      const pageTop = (locator: Locator) => locator.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
      const secondBefore = await pageTop(items.nth(1));
      await items.nth(0).getByRole("button", { name: "Show details" }).click();
      const secondAfter = await pageTop(items.nth(1));
      expect(secondAfter, "opening entry 1 pushes entry 2 down").toBeGreaterThan(secondBefore + 20);
      for (const detail of EXP_A.details) await expect(items.nth(0).getByText(detail, { exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  }
});

test("E2E-ACC-15: project cards grow with their content: a long card is taller than a short one on a phone, and nothing sticks out of any card (§6.9)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const phoneContext = await phone(browser, base, 360);
  const phonePage = await phoneContext.newPage();
  try {
    await phonePage.goto("/");
    const cards = projectCards(phonePage);
    const tall = await boxOf(cards.nth(1));
    const short = await boxOf(cards.nth(2));
    expect(tall.height).toBeGreaterThan(short.height + 100);
    expect(tall.x).toBe(short.x); // one column on a phone
    for (let i = 0; i < PROJECTS.length; i++) {
      const outsiders = await cards.nth(i).evaluate((root) => {
        const box = root.getBoundingClientRect();
        return Array.from(root.querySelectorAll("*"))
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.bottom > box.bottom + 1 || r.right > box.right + 1 || r.left < box.left - 1 || r.top < box.top - 1);
          })
          .map((el) => el.tagName.toLowerCase());
      });
      expect(outsiders, "card " + i + " at 360").toEqual([]);
    }
  } finally {
    await phoneContext.close();
  }
  const deskContext = await desktop(browser, base);
  const deskPage = await deskContext.newPage();
  try {
    await deskPage.goto("/");
    const cards = projectCards(deskPage);
    const a = await boxOf(cards.nth(0));
    const b = await boxOf(cards.nth(1));
    const c = await boxOf(cards.nth(2));
    expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.y - c.y)).toBeLessThanOrEqual(1);
    expect(a.x).toBeLessThan(b.x);
    expect(b.x).toBeLessThan(c.x);
    for (let i = 0; i < PROJECTS.length; i++) {
      const box = await boxOf(cards.nth(i));
      const content = await cards.nth(i).evaluate((el) => (el as HTMLElement).scrollHeight - (el as HTMLElement).clientHeight);
      expect(content, "card " + i + " holds its content at 1280").toBeLessThanOrEqual(1);
      expect(box.height).toBeGreaterThan(40);
    }
  } finally {
    await deskContext.close();
  }
});

// =====================================================================================================================
// §6.10, §5.2: the blog
// =====================================================================================================================

test("E2E-ACC-16: the blog list shows one featured post first, then the other published posts as rows, and no draft (§6.10, §5.2)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const context = await desktop(browser, base);
  const page = await context.newPage();
  try {
    await page.goto("/blog/");
    const articles = page.locator("main#main-content article");
    await expect(articles).toHaveCount(3);
    const featured = page.getByRole("region", { name: "Featured", exact: true });
    await expect(featured.locator("article")).toHaveCount(1);
    await expect(articles.first().getByRole("heading", { level: 2 })).toHaveText(POST_WIDE.title);
    await expect(featured.locator("article h2")).toHaveText(POST_WIDE.title);
    const rows = page.getByRole("region", { name: "All Posts", exact: true });
    await expect(rows.locator("article h2")).toHaveText([POST_ROW.title, POST_LONG.title]);
    await expect(rows.locator("article time").first()).toHaveAttribute("datetime", POST_ROW.date);
    await expect(rows.locator("article").first().getByText("care", { exact: true })).toBeVisible();
    await expect(page.getByText(POST_DRAFT.title)).toHaveCount(0);
    expect((await page.request.get("/blog/" + POST_DRAFT.slug + "/")).status(), "a draft has no page").toBe(404);
  } finally {
    await context.close();
  }

  await seed(base, NO_FEATURED);
  const second = await desktop(browser, base);
  const page2 = await second.newPage();
  try {
    await page2.goto("/blog/");
    await expect(page2.getByRole("region", { name: "Featured", exact: true })).toHaveCount(0);
    await expect(page2.locator("main#main-content article")).toHaveCount(3);
    await expect(page2.locator("main#main-content article h2").first()).toHaveText(POST_ROW.title); // newest first
  } finally {
    await second.close();
  }
});

test("E2E-ACC-17: on a phone every published post can be tapped open from the list and shows its title (§5.2, §6.10)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const published = PUBLISHED_POSTS(POSTS);
  for (const post of published) {
    const context = await phone(browser, base, 360);
    const page = await context.newPage();
    try {
      await page.goto("/blog/");
      expect(await isHoverless(page)).toBe(true);
      const link = page.locator(`main#main-content a[href="/blog/${post.slug}/"]`).first();
      await expect(link).toBeVisible();
      await link.tap();
      await expect(page).toHaveURL(new RegExp("/blog/" + post.slug + "/$"));
      await expect(page.getByRole("heading", { level: 1, name: post.title, exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  }
});

test("E2E-ACC-18: in a post on a phone, a wide code block and every table, Markdown or raw, scroll inside their own box and the page does not (§6.10, §5.1)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  for (const width of WIDTHS) {
    const context = await phone(browser, base, width);
    const page = await context.newPage();
    try {
      await page.goto("/blog/" + POST_WIDE.slug + "/");
      const pres = page.locator(".prose pre");
      await expect(pres).toHaveCount(2);
      const wide = pres.nth(1);
      const m = await wide.evaluate((el) => {
        const node = el as HTMLElement;
        const overflowX = getComputedStyle(node).overflowX;
        const wider = node.scrollWidth > node.clientWidth;
        const right = node.getBoundingClientRect().right;
        node.scrollLeft = node.scrollWidth;
        return { overflowX, wider, right, atEnd: node.scrollLeft + node.clientWidth >= node.scrollWidth - 1 };
      });
      expect(m.overflowX).toBe("auto");
      expect(m.wider).toBe(true);
      expect(m.right).toBeLessThanOrEqual(width);
      expect(m.atEnd).toBe(true);

      const tables = page.locator(".prose table");
      await expect(tables).toHaveCount(2);
      for (let i = 0; i < 2; i++) {
        const t = await tables.nth(i).evaluate((table) => {
          const box = table.parentElement as HTMLElement;
          const overflowX = getComputedStyle(box).overflowX;
          const wider = box.scrollWidth > box.clientWidth;
          const right = box.getBoundingClientRect().right;
          box.scrollLeft = box.scrollWidth;
          const cells = table.querySelectorAll("td");
          const lastRight = cells[cells.length - 1].getBoundingClientRect().right;
          return { overflowX, wider, right, lastRight };
        });
        expect(t.overflowX, "table " + i).toBe("auto");
        expect(t.wider, "table " + i).toBe(true);
        expect(t.right, "table " + i).toBeLessThanOrEqual(width);
        expect(t.lastRight, "table " + i + " last cell can be scrolled into view").toBeLessThanOrEqual(width);
      }
      const side = await sideways(page);
      expect(side.scrollWidth).toBeLessThanOrEqual(width);
      expect(side.scrollX).toBe(0);
    } finally {
      await context.close();
    }
  }
});

// =====================================================================================================================
// §6.11 and §5.8: theme
// =====================================================================================================================

test("E2E-ACC-19: loading in dark mode shows no light flash on the landing page or the blog, and the theme switch works and sticks (§6.11, §5.8)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  for (const url of ["/", "/blog/", "/blog/" + POST_ROW.slug + "/"]) {
    const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    await context.addInitScript(() => {
      try {
        if (window.sessionStorage.getItem("seeded") === null) {
          window.localStorage.setItem("theme", "dark");
          window.sessionStorage.setItem("seeded", "1");
        }
      } catch {
        // storage blocked
      }
    });
    await context.addInitScript(() => {
      const w = window as unknown as { __themes: Array<string | null>; __bodyBackgrounds: string[] };
      w.__themes = [];
      w.__bodyBackgrounds = [];
      new MutationObserver(() => {
        w.__themes.push(document.documentElement.getAttribute("data-theme"));
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ["data-theme"] });
      document.addEventListener("DOMContentLoaded", () => {
        w.__bodyBackgrounds.push(getComputedStyle(document.body).backgroundColor);
      });
    });
    const page = await context.newPage();
    try {
      await page.goto(url);
      await page.waitForLoadState("load");
      const seen = await page.evaluate(() => {
        const w = window as unknown as { __themes: Array<string | null>; __bodyBackgrounds: string[] };
        return { themes: w.__themes, backgrounds: w.__bodyBackgrounds };
      });
      expect(seen.themes.length, url + " theme was set").toBeGreaterThan(0);
      for (const theme of seen.themes) expect(theme, url + " theme before paint").toBe("dark");
      expect(seen.backgrounds, url + " first body background").toEqual(["rgb(18, 23, 20)"]);
      await page.getByRole("button", { name: "Switch to light mode" }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await expect(page.locator("body")).toHaveCSS("background-color", "rgb(247, 245, 239)");
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await page.getByRole("button", { name: "Switch to dark mode" }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expect(page.locator("body")).toHaveCSS("background-color", "rgb(18, 23, 20)");
    } finally {
      await context.close();
    }
  }
});

test("E2E-ACC-20: a visitor who saved light mode on a dark-preferring device sees light from the first paint, and blocked storage does not break the page (§6.11, §5.8)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const saved = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "dark" });
  await saved.addInitScript(() => {
    try {
      window.localStorage.setItem("theme", "light");
    } catch {
      // storage blocked
    }
    const w = window as unknown as { __themes: Array<string | null>; __bodyBackgrounds: string[] };
    w.__themes = [];
    w.__bodyBackgrounds = [];
    new MutationObserver(() => {
      w.__themes.push(document.documentElement.getAttribute("data-theme"));
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ["data-theme"] });
    document.addEventListener("DOMContentLoaded", () => {
      w.__themes.push(document.documentElement.getAttribute("data-theme"));
      w.__bodyBackgrounds.push(getComputedStyle(document.body).backgroundColor);
    });
  });
  const page = await saved.newPage();
  try {
    await page.goto("/");
    await page.waitForLoadState("load");
    const seen = await page.evaluate(() => {
      const w = window as unknown as { __themes: Array<string | null>; __bodyBackgrounds: string[] };
      return { themes: w.__themes, backgrounds: w.__bodyBackgrounds };
    });
    expect(seen.themes.length).toBeGreaterThan(0);
    // light is the default look, so the attribute may be absent; it must never be dark
    for (const theme of seen.themes) expect(theme === null || theme === "light").toBe(true);
    expect(seen.backgrounds).toEqual(["rgb(247, 245, 239)"]);
  } finally {
    await saved.close();
  }

  const blocked = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, colorScheme: "dark" });
  await blocked.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("denied", "SecurityError");
      },
    });
  });
  const page2 = await blocked.newPage();
  const errors: string[] = [];
  page2.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page2.goto("/");
    await expect(page2.locator("html")).toHaveAttribute("data-theme", "dark");
    await page2.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(page2.locator("html")).toHaveAttribute("data-theme", "light");
    expect(errors).toEqual([]);
  } finally {
    await blocked.close();
  }
});

test("E2E-ACC-21: on a phone the theme switch is at least 44 by 44 and works with a tap (§6.11)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const context = await phone(browser, base, 360);
  const page = await context.newPage();
  try {
    await page.goto("/");
    const toggle = page.getByRole("button", { name: "Switch to dark mode" });
    const box = await boxOf(toggle);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await toggle.tap();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  } finally {
    await context.close();
  }
});

// =====================================================================================================================
// §6.12 and §5.5: the admin panel keeps its look and behaviour
// =====================================================================================================================

const ADMIN_FAMILY = 'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"';
const ADMIN = {
  light: {
    main: "rgb(250, 248, 246)",
    section: "rgb(255, 255, 255)",
    border: "rgba(0, 0, 0, 0.06)",
    shadow: "rgba(0, 0, 0, 0.06) 0px 4px 16px 0px",
    h1: "rgb(45, 45, 45)",
    alert: "rgb(232, 160, 160)",
    buttonBackground: "rgb(249, 247, 245)",
    buttonColor: "rgb(45, 45, 45)",
    primary: "rgb(126, 184, 218)",
    forbidden: ["rgb(247, 245, 239)", "rgb(31, 42, 34)", "rgb(53, 107, 68)", "rgb(138, 109, 18)"],
  },
  dark: {
    main: "rgb(15, 15, 26)",
    section: "rgb(26, 26, 46)",
    border: "rgba(255, 255, 255, 0.06)",
    shadow: "rgba(0, 0, 0, 0.3) 0px 4px 16px 0px",
    h1: "rgb(228, 228, 236)",
    alert: "rgb(212, 136, 136)",
    buttonBackground: "rgb(31, 31, 53)",
    buttonColor: "rgb(228, 228, 236)",
    primary: "rgb(100, 152, 199)",
    forbidden: ["rgb(18, 23, 20)", "rgb(231, 236, 230)", "rgb(143, 199, 156)", "rgb(227, 201, 107)"],
  },
};

for (const scheme of ["light", "dark"] as const) {
  test(`E2E-ACC-22: the admin panel looks as it did before the redesign in ${scheme} mode, signed out and signed in, and still works (§6.12, §5.5)`, async ({ browser }) => {
    const base = baseUrlOf();
    await seed(base, FULL);
    const expected = ADMIN[scheme];
    for (const state of ["signed-out", "owner"] as const) {
      const context = await newContext(browser, base, scheme, scheme);
      if (state === "owner") await context.addCookies([{ name: SESSION_COOKIE, value: await cookieValue(OWNER()), url: base }]);
      const page = await context.newPage();
      const label = scheme + " " + state;
      try {
        if (state === "signed-out") await page.goto(PANEL + "?error=1");
        else {
          await page.goto(PANEL);
          await expect(page.getByRole("button", { name: "Profile", exact: true })).toBeVisible();
          await expect(page.getByRole("navigation", { name: "Admin sections" })).toBeVisible();
        }
        await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
        const main = page.locator("main");
        const section = page.locator('section[aria-label="Admin"]');
        const h1 = section.locator("h1");
        const css = (locator: Locator, property: string) => locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
        await expect(main, label + " main").toHaveCSS("background-color", expected.main);
        await expect(section, label + " section").toHaveCSS("background-color", expected.section);
        // The signed-out view is still the bordered card; the owner view is the CMS shell
        // (cms-panel-shell, merged from develop), which has no card border or shadow.
        if (state === "signed-out") {
          await expect(section, label + " border").toHaveCSS("border-top-color", expected.border);
          await expect(section, label + " shadow").toHaveCSS("box-shadow", expected.shadow);
        }
        await expect(h1, label + " h1").toHaveCSS("color", expected.h1);
        expect(await css(h1, "font-family"), label + " font").toBe(ADMIN_FAMILY);
        const reads = [await css(main, "background-color"), await css(section, "background-color"), await css(h1, "color")];
        if (state === "signed-out") {
          await expect(page.getByText("Sign-in was not completed."), label + " alert").toHaveCSS("color", expected.alert);
          const button = page.locator("button").first();
          await expect(button, label + " button background").toHaveCSS("background-color", expected.buttonBackground);
          await expect(button, label + " button color").toHaveCSS("color", expected.buttonColor);
        }
        const primary = await probe(page, "color", "--accent-primary");
        expect(primary, label + " primary").toBe(expected.primary);
        reads.push(primary);
        for (const value of reads) for (const bad of expected.forbidden) expect(value, label + " takes a public palette colour").not.toBe(bad);
      } finally {
        await context.close();
      }
    }
  });
}

test("E2E-ACC-23: the admin panel's access is unchanged: a signed-out visitor and a stranger see no content, the owner gets the panel (§5.5)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const anonymous = await newContext(browser, base, "light");
  const stranger = await newContext(browser, base, "light");
  await stranger.addCookies([
    { name: SESSION_COOKIE, value: await cookieValue({ sub: "x", email: "someone-else@example.test", name: "Stranger", emailVerified: true }), url: base },
  ]);
  const owner = await newContext(browser, base, "light");
  await owner.addCookies([{ name: SESSION_COOKIE, value: await cookieValue(OWNER()), url: base }]);
  try {
    for (const context of [anonymous, stranger]) {
      const page = await context.newPage();
      await page.goto(PANEL);
      await expect(page.getByRole("button", { name: "Profile", exact: true })).toHaveCount(0);
      await expect(page.getByRole("navigation", { name: "Admin sections" })).toHaveCount(0);
      expect(await page.locator("body").innerText()).not.toContain(PROFILE.about[0]);
    }
    const page = await owner.newPage();
    await page.goto(PANEL);
    await expect(page.getByRole("navigation", { name: "Admin sections" })).toBeVisible();
    expect((await page.request.get("/api/admin/profile/")).status()).toBe(200);
    const denied = await playwrightRequest.newContext({ baseURL: base });
    try {
      expect([401, 403]).toContain((await denied.get("/api/admin/profile/", { maxRedirects: 0 })).status());
    } finally {
      await denied.dispose();
    }
  } finally {
    await anonymous.close();
    await stranger.close();
    await owner.close();
  }
});

// =====================================================================================================================
// §6.13 and §5.6: the public pages are still static kept copies
// =====================================================================================================================

test("E2E-ACC-24: the built public pages are still prerendered kept copies that read no cookie, while the panel stays dynamic (§6.13, §5.6)", async ({ request }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  expect(fs.existsSync(path.join(ROOT, ".next/prerender-manifest.json")), "run npm run build first").toBe(true);
  expect(fs.existsSync(path.join(ROOT, ".next/BUILD_ID")), "run npm run build first").toBe(true);
  const manifest = JSON.parse(readText(".next/prerender-manifest.json")) as { routes: Record<string, unknown> };
  const routes = Object.keys(manifest.routes);
  for (const route of ["/", "/blog", "/robots.txt", "/rss.xml", "/sitemap.xml"]) expect(routes, "prerender manifest lacks " + route).toContain(route);
  expect(routes).not.toContain("/bright-warm-greenhouse");

  const owner = await cookieOf(OWNER());
  for (const address of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/blog/" + POST_WIDE.slug + "/"]) {
    // the first visit of a new post address renders and keeps it; a page Publish just marked stale renews on a visit
    await expect
      .poll(async () => (await request.get(address)).headers()["x-nextjs-cache"], { timeout: 30000, message: address + " settles as a kept copy" })
      .toBe("HIT");
    const anonymous = await request.get(address);
    const withSession = await request.get(address, { headers: { cookie: owner } });
    for (const reply of [anonymous, withSession]) {
      // a kept copy that Publish marked stale is still served from the cache (STALE) while it renews
      expect(["HIT", "STALE"], address + " x-nextjs-cache").toContain(reply.headers()["x-nextjs-cache"]);
      expect(reply.headers()["set-cookie"], address + " set-cookie").toBeUndefined();
    }
    expect(await withSession.text(), address + " differs with a session").toBe(await anonymous.text());
  }
  const panel = await request.get(PANEL);
  expect(panel.headers()["x-nextjs-cache"]).not.toBe("HIT");
  expect(panel.headers()["cache-control"] ?? "").toContain("no-store");

  for (const file of ["src/app/page.tsx", "src/app/blog/page.tsx", "src/app/blog/[slug]/page.tsx"]) {
    expect(readText(file), file + " must keep the page static").toMatch(/export const revalidate = false/);
  }
});

test("E2E-ACC-25: Publish still renews every redesigned page, and an unpublished edit does not reach visitors (§6.13, §5.6)", async ({ browser }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  const edited: Profile = { ...PROFILE, headline: "Edited headline waiting for publish" };
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...file, profile: edited }));
  const context = await desktop(browser, base);
  const page = await context.newPage();
  try {
    await page.goto("/");
    await expect(page.getByText("Edited headline waiting for publish")).toHaveCount(0);
    await expect(page.locator("section#hero").getByText(PROFILE.headline, { exact: true })).toBeVisible();
    await publish(base);
    await waitFor(base, "/", "Edited headline waiting for publish");
    await page.goto("/");
    await expect(page.locator("section#hero").getByText("Edited headline waiting for publish", { exact: true })).toBeVisible();
    await expect(page.locator("section#hero").getByRole("figure")).toHaveCount(1);
  } finally {
    await context.close();
  }
  dbReset();
});

// =====================================================================================================================
// §5.7: invariants and tokens only
// =====================================================================================================================

function filesUnder(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(path.join(ROOT, current), { withFileTypes: true })) {
      const rel = path.join(current, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (ext.test(entry.name)) out.push(rel);
    }
  };
  walk(dir);
  return out;
}

const tsxDirectlyIn = (dir: string): string[] =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".tsx")).map((e) => path.join(dir, e.name));

test("E2E-ACC-26: the public components style only through tokens: no raw colour, no dark: variant, no old colour name (§5.7)", async () => {
  const RAW = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\b(text|bg|border)-(white|black)\b|\bdark:/;
  const files = [
    ...tsxDirectlyIn("src/app/components"),
    ...tsxDirectlyIn("src/app/components/blog"),
    "src/app/not-found.tsx",
    "src/app/page.tsx",
    "src/app/blog/page.tsx",
    "src/app/blog/[slug]/page.tsx",
    "src/app/layout.tsx",
  ];
  const publicOnly = files.filter((f) => !f.endsWith("PostPreview.tsx"));
  expect(publicOnly.length).toBeGreaterThan(10);
  const rawHits = publicOnly.filter((f) => {
    const text = readText(f);
    // the inline theme script may name the attribute value "dark"; a colour or a variant it may not
    return RAW.test(text.replace(/data-theme[^\n]*/g, ""));
  });
  expect(rawHits, "public files holding a raw colour or a dark: variant").toEqual([]);

  // the old names are built at run time: the site-frame spec forbids them as written text anywhere else in e2e/
  const oldNames = ["accent-" + "blue", "accent-" + "rose", "glow-" + "blue", "glow-" + "rose", "gradient-" + "text"];
  const scanned = [...filesUnder("src", /\.(tsx?|css)$/), "CLAUDE.md", "Reference.md"];
  const oldHits = scanned.filter((f) => oldNames.some((name) => readText(f).includes(name)));
  expect(oldHits, "files that still name an old colour variable").toEqual([]);

  // control: the same pattern does see a raw colour and a dark: variant
  expect(RAW.test('<p className="text-white dark:bg-black" style={{ color: "#fff" }} />')).toBe(true);
  expect(RAW.test('<p className="text-foreground bg-surface" />')).toBe(false);
});

test("E2E-ACC-27: the six CLAUDE.md invariants still hold: static config, slashes, no client blog barrel, UTC dates, one origin, unoptimized images (§5.7)", async ({ browser, request }) => {
  const base = baseUrlOf();
  await seed(base, FULL);
  // 1: no output setting, no cookie, header or sign-in call in a public file
  const config = readText("next.config.ts");
  expect(config).not.toMatch(/\boutput\s*:/);
  const publicFiles = [
    "src/app/page.tsx",
    "src/app/layout.tsx",
    "src/app/blog/page.tsx",
    "src/app/blog/[slug]/page.tsx",
    "src/app/sitemap.ts",
    "src/app/rss.xml/route.ts",
    ...tsxDirectlyIn("src/app/components"),
    ...tsxDirectlyIn("src/app/components/blog"),
  ];
  for (const file of publicFiles) {
    const text = readText(file);
    expect(text, file + " reads cookies or headers").not.toMatch(/\bcookies\(|\bheaders\(/);
    expect(text, file + " calls auth").not.toMatch(/@\/lib\/auth|\bauth\(\)/);
    expect(text, file + " imports admin code").not.toMatch(/@\/lib\/admin/);
  }
  // 2: trailing slash in three places, and an unslashed address redirects to the slashed one
  expect(config).toMatch(/trailingSlash:\s*true/);
  expect(JSON.parse(readText("vercel.json")).trailingSlash).toBe(true);
  expect(readText("src/lib/site.ts")).toMatch(/absoluteUrl/);
  const redirect = await request.get("/blog", { maxRedirects: 0 });
  expect([307, 308]).toContain(redirect.status());
  expect(new URL(redirect.headers()["location"], base).pathname).toBe("/blog/");
  // 3: no client component imports the blog barrel
  for (const file of filesUnder("src", /\.tsx?$/)) {
    const text = readText(file);
    if (/^\s*["']use client["']/m.test(text)) expect(text, file).not.toMatch(/from\s+["']@\/lib\/blog["']/);
  }
  // 5: the origin is written once
  const origin = ["thegolden", "pothos.xyz"].join("");
  const hardcoded = filesUnder("src", /\.(tsx?|css)$/).filter((f) => readText(f).includes(origin) && f !== "src/lib/site.ts");
  expect(hardcoded, "files that hard-code the origin").toEqual([]);
  // 6: images stay unoptimized
  expect(config).toMatch(/unoptimized:\s*true/);
  // 4: dates read the same on either side of UTC
  const texts: string[] = [];
  for (const timezoneId of ["Pacific/Kiritimati", "America/Los_Angeles"]) {
    const context = await newContext(browser, base, "light", undefined, { width: 1280, height: 800 }, { timezoneId });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    try {
      await page.goto("/blog/");
      await expect(page.locator("main#main-content article time").first()).toHaveText("10 March 2026");
      texts.push(await page.locator("main#main-content article time").allInnerTexts().then((t) => t.join("|")));
      const srcs = await page.locator("main img").evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).getAttribute("src") ?? ""));
      for (const src of srcs) expect(src, "an image goes through the optimizer").not.toContain("/_next/image");
      expect(errors.filter((e) => /hydrat/i.test(e)), "hydration mismatch in " + timezoneId).toEqual([]);
    } finally {
      await context.close();
    }
  }
  expect(texts[0]).toBe(texts[1]);
});

// =====================================================================================================================
// §5.10: nothing reaches a protected branch
// =====================================================================================================================

function guard(command: string): { status: number; stderr: string } {
  const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command } });
  try {
    execFileSync("bash", [path.join(ROOT, "scripts/guard-bash.sh")], { input: payload, stdio: ["pipe", "pipe", "pipe"], encoding: "utf8" });
    return { status: 0, stderr: "" };
  } catch (error) {
    const e = error as { status?: number; stderr?: string };
    return { status: e.status ?? -1, stderr: String(e.stderr ?? "") };
  }
}

test("E2E-ACC-28: a push to develop, main or master, a force push and a pull request to any other base are refused, while a feature branch push and a pull request into develop are allowed (§5.10)", async () => {
  for (const command of [
    "git push origin develop",
    "git push origin main",
    "git push origin master",
    "git push origin HEAD:develop",
    "git push origin HEAD:master",
    "git push --force origin my-branch",
    "git push -f origin my-branch",
    "gh pr create --base master --title x",
    "gh pr create --title x",
  ]) {
    const result = guard(command);
    expect(result.status, command + " must be refused").toBe(2);
    expect(result.stderr.length, command + " says why").toBeGreaterThan(0);
  }
  expect(guard("git push origin greenhouse-redesign").status).toBe(0);
  expect(guard("gh pr create --base develop --title x").status).toBe(0);
  const hook = readText(".claude/settings.json");
  expect(hook).toContain("guard-bash.sh");
});
