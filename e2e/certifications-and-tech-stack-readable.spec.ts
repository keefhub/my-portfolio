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

const EXPERIENCE_API = "/api/admin/experience/";
const PUBLISH = "/api/admin/publish/";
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

type ExperienceContent = { year: string; title: string; company: string; duration: string; description: string; details: string[] };

async function addExperience(base: string, content: ExperienceContent, position: number): Promise<void> {
  await withOwner(base, async (request) => {
    const response = await request.post(EXPERIENCE_API, {
      headers: { cookie: await cookieOf(OWNER()), "content-type": "application/json" },
      data: JSON.stringify({ position, content }),
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
  });
}

type Cert = { name: string; icon: string; url: string };
type Tool = { name: string; icon: string };
type Category = { category: string; tools: Tool[] };

async function seedStored(base: string, certs: Cert[], categories: Category[], marker: string): Promise<void> {
  await blank(base);
  fs.writeFileSync(
    DB_FILE,
    JSON.stringify({
      certifications: certs.map((data, i) => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-" + String(i + 1).padStart(12, "0"), position: i, data })),
      tech_categories: categories.map((data, i) => ({ id: "bbbbbbbb-bbbb-4bbb-8bbb-" + String(i + 1).padStart(12, "0"), position: i, data })),
    }),
  );
  await publish(base);
  await waitFor(base, "/", marker);
}

const CERT_SCRUM: Cert = { name: "Scrum Master Certified", icon: "/certs/scrum.png", url: "https://example.com/credentials/scrum" };
const CERT_CLOUD: Cert = { name: "Cloud Practitioner", icon: "/certs/blockchain.png", url: "https://example.com/credentials/cloud" };
const CERT_PLAIN: Cert = { name: "Python Automation", icon: "/certs/google-python.png", url: "" };
const CERTS3: Cert[] = [CERT_SCRUM, CERT_CLOUD, CERT_PLAIN];

const certSection = (page: Page) => page.locator("section#certifications");
const certCards = (page: Page) => certSection(page).locator(".grid > *");
const certLinks = (page: Page) => certSection(page).locator(".grid > a");

type Box = { x: number; y: number; width: number; height: number };
const disjoint = (a: Box, b: Box): boolean =>
  a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;

test.afterAll(() => {
  dbReset();
});

test("E2E-01: every certification and its link show at once on a phone, and a tap opens the credential", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, CERTS3, [], "Python Automation");
  const ctx = await phone(browser, base, 360);
  await ctx.route("https://example.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<p>credential</p>" }),
  );
  const page = await open(ctx);
  const section = certSection(page);
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole("heading", { level: 2, name: "Certifications", exact: true })).toBeVisible();
  const cards = certCards(page);
  await expect(cards).toHaveCount(3);
  await expect(cards.locator("p")).toHaveText(["Scrum Master Certified", "Cloud Practitioner", "Python Automation"]);
  for (let i = 0; i < 3; i++) await expect(cards.nth(i).locator("p")).toBeVisible();
  const links = certLinks(page);
  await expect(links).toHaveCount(2);
  const hrefs = ["https://example.com/credentials/scrum", "https://example.com/credentials/cloud"];
  for (let i = 0; i < 2; i++) {
    const link = links.nth(i);
    const span = link.locator(":scope > span");
    await expect(span).toBeVisible();
    expect((await span.innerText()).trim()).toBe("View Credential ↗");
    expect(await span.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await expect(link).toHaveAttribute("href", hrefs[i]);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await expect(link).toHaveAttribute("rel", /noreferrer/);
  }
  await expect(section.locator(".grid > div > span")).toHaveCount(0);
  const popupPromise = ctx.waitForEvent("page");
  await links.first().tap();
  const popup = await popupPromise;
  await popup.waitForLoadState();
  expect(popup.url()).toBe("https://example.com/credentials/scrum");
  expect(new URL(page.url()).pathname).toBe("/");
  await ctx.close();
});

test("E2E-02: identical names and markup in a name stay separate, literal cards", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(
    base,
    [
      { name: "Same Cert", icon: "/certs/scrum.png", url: "https://example.com/credentials/one" },
      { name: "Same Cert", icon: "/certs/blockchain.png", url: "" },
      { name: "Lead <b>Bold</b> & Co", icon: "/certs/google-python.png", url: "https://example.com/credentials/three" },
    ],
    [],
    "credentials/three",
  );
  const ctx = await newContext(browser, base, "light");
  const page = await open(ctx);
  const cards = certCards(page);
  await expect(cards).toHaveCount(3);
  await expect(cards.locator("p")).toHaveText(["Same Cert", "Same Cert", "Lead <b>Bold</b> & Co"]);
  expect(await cards.nth(0).evaluate((el) => el.tagName)).toBe("A");
  await expect(cards.nth(0)).toHaveAttribute("href", "https://example.com/credentials/one");
  await expect(cards.nth(1).locator("a")).toHaveCount(0);
  expect(await cards.nth(1).innerText()).not.toContain("View Credential");
  expect(await cards.nth(2).evaluate((el) => el.tagName)).toBe("A");
  await expect(cards.nth(2)).toHaveAttribute("href", "https://example.com/credentials/three");
  const section = certSection(page);
  await expect(section.locator("b")).toHaveCount(0);
  await expect(section.locator("i")).toHaveCount(0);
  await expect(section.locator("u")).toHaveCount(0);
  await ctx.close();
});

test("E2E-03: a certification without a link is a plain card with its badge and no link text", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, CERTS3, [], "Python Automation");
  const ctx = await newContext(browser, base, "light");
  const page = await open(ctx);
  const plain = certCards(page).nth(2);
  await expect(plain.locator("p")).toHaveText("Python Automation");
  const img = plain.locator("img");
  await expect(img).toHaveCount(1);
  await expect(img).toHaveAttribute("alt", "Python Automation certification badge");
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15000 }).toBeGreaterThan(0);
  expect(await plain.evaluate((el) => el.textContent ?? "")).not.toContain("View Credential");
  await expect(plain.locator("a")).toHaveCount(0);
  expect(await plain.evaluate((el) => el.tagName)).toBe("DIV");
  expect(await plain.evaluate((el) => el.hasAttribute("tabindex"))).toBe(false);
  expect(await plain.evaluate((el) => el.hasAttribute("href"))).toBe(false);
  await expect(certSection(page).locator("a")).toHaveCount(2);
  await ctx.close();
});

test("E2E-04: a card without a badge image keeps its name, and its link text, close together", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, [{ name: "Plain Name", icon: "", url: "" }], [], "Plain Name");
  const ctxA = await phone(browser, base, 390);
  const pageA = await open(ctxA);
  const cardA = certCards(pageA).first();
  await expect(certCards(pageA)).toHaveCount(1);
  await expect(cardA.locator("img")).toHaveCount(0);
  await expect(cardA.locator(":scope > *")).toHaveCount(1);
  const pA = cardA.locator(":scope > p");
  await expect(pA).toHaveText("Plain Name");
  const cbA = await boxOf(cardA);
  const pbA = await boxOf(pA);
  expect(pbA.y - cbA.y).toBeGreaterThanOrEqual(0);
  expect(pbA.y - cbA.y).toBeLessThanOrEqual(36);
  expect(cbA.y + cbA.height - (pbA.y + pbA.height)).toBeGreaterThanOrEqual(0);
  expect(cbA.y + cbA.height - (pbA.y + pbA.height)).toBeLessThanOrEqual(36);
  await ctxA.close();

  await seedStored(base, [{ name: "Linked No Badge", icon: "", url: "https://example.com/credentials/nobadge" }], [], "credentials/nobadge");
  const ctxB = await phone(browser, base, 390);
  const pageB = await open(ctxB);
  await expect(certCards(pageB)).toHaveCount(1);
  const cardB = certCards(pageB).first();
  await expect(cardB.locator("img")).toHaveCount(0);
  await expect(cardB.locator(":scope > *")).toHaveCount(2);
  const pB = cardB.locator(":scope > *").nth(0);
  const sB = cardB.locator(":scope > *").nth(1);
  expect(await pB.evaluate((el) => el.tagName)).toBe("P");
  await expect(pB).toHaveText("Linked No Badge");
  expect(await sB.evaluate((el) => el.tagName)).toBe("SPAN");
  expect(((await sB.innerText()) ?? "").trim()).toBe("View Credential ↗");
  const cbB = await boxOf(cardB);
  const pbB = await boxOf(pB);
  const sbB = await boxOf(sB);
  expect(sbB.y - (pbB.y + pbB.height)).toBeGreaterThanOrEqual(0);
  expect(sbB.y - (pbB.y + pbB.height)).toBeLessThanOrEqual(16);
  expect(pbB.y - cbB.y).toBeLessThanOrEqual(36);
  expect(cbB.y + cbB.height - (sbB.y + sbB.height)).toBeLessThanOrEqual(36);
  await ctxB.close();
});

test("E2E-08: every credential link is at least 44 px and no two cards overlap", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, CERTS3, [], "Python Automation");
  const contexts = [await phone(browser, base, 360), await newContext(browser, base, "light")];
  for (const ctx of contexts) {
    const page = await open(ctx);
    const links = certLinks(page);
    await expect(links).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      const box = await boxOf(links.nth(i));
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const cards = certCards(page);
    await expect(cards).toHaveCount(3);
    const boxes = [await boxOf(cards.nth(0)), await boxOf(cards.nth(1)), await boxOf(cards.nth(2))];
    expect(disjoint(boxes[0], boxes[1])).toBe(true);
    expect(disjoint(boxes[0], boxes[2])).toBe(true);
    expect(disjoint(boxes[1], boxes[2])).toBe(true);
    await ctx.close();
  }
});

test("E2E-09: credential links take the keyboard focus ring in both themes", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, CERTS3, [], "Python Automation");
  for (const scheme of ["light", "dark"] as const) {
    const ctx = await newContext(browser, base, scheme, scheme);
    const page = await open(ctx);
    await expect(page.locator('html[data-theme="' + scheme + '"]')).toHaveCount(1);
    const links = certLinks(page);
    await expect(links).toHaveCount(2);
    const ring = async (link: Locator) => {
      const style = await link.evaluate((el) => {
        const s = getComputedStyle(el);
        return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
      });
      expect(style.style).not.toBe("none");
      expect(style.width).toBeGreaterThanOrEqual(2);
    };
    let reached = false;
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await links.first().evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
    await expect(links.first()).toBeFocused();
    await ring(links.first());
    await page.keyboard.press("Tab");
    await expect(links.nth(1)).toBeFocused();
    await ring(links.nth(1));
    await expect(page.getByRole("link", { name: /Scrum Master Certified.*View Credential/ })).toHaveCount(1);
    await expect(page.getByRole("link", { name: /Cloud Practitioner.*View Credential/ })).toHaveCount(1);
    await ctx.close();
  }
});

test("E2E-12: only a link card lifts, and only on a device that can hover", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, CERTS3, [], "Python Automation");
  const styleOf = async (card: Locator) => ({
    translate: await card.evaluate((el) => getComputedStyle(el).translate),
    scale: await card.locator("img").locator("xpath=..").evaluate((el) => getComputedStyle(el).scale),
  });

  const ctxA = await newContext(browser, base, "light");
  const pageA = await open(ctxA);
  expect(await pageA.evaluate(() => window.matchMedia("(hover: hover)").matches)).toBe(true);
  const link = certSection(pageA).locator(".grid > a").first();
  const plain = certSection(pageA).locator(".grid > div").first();
  const beforeLink = await styleOf(link);
  expect(beforeLink.translate).toBe("none");
  expect(beforeLink.scale).toBe("none");
  const beforePlain = await styleOf(plain);
  expect(beforePlain.translate).toBe("none");
  expect(beforePlain.scale).toBe("none");
  await link.hover();
  await expect
    .poll(async () => {
      const s = await styleOf(link);
      const second = s.translate === "none" ? NaN : Number(s.translate.trim().split(/\s+/)[1]?.replace("px", ""));
      return s.scale !== "none" && second < 0;
    }, { timeout: 5000 })
    .toBe(true);
  await plain.hover();
  for (let i = 0; i < 6; i++) {
    const s = await styleOf(plain);
    expect(s.translate).toBe("none");
    expect(s.scale).toBe("none");
    await pageA.waitForTimeout(250);
  }
  await ctxA.close();

  const ctxB = await phone(browser, base, 360);
  const pageB = await open(ctxB);
  expect(await pageB.evaluate(() => window.matchMedia("(hover: hover)").matches)).toBe(false);
  const linkB = certSection(pageB).locator(".grid > a").first();
  await linkB.scrollIntoViewIfNeeded();
  await linkB.hover();
  for (let i = 0; i < 6; i++) {
    const s = await styleOf(linkB);
    expect(s.translate).toBe("none");
    expect(s.scale).toBe("none");
    await pageB.waitForTimeout(250);
  }
  await ctxB.close();
});

const LONG = "W".repeat(40) + "M".repeat(40);
const CERT_LONG: Cert = { name: LONG, icon: "/certs/scrum.png", url: "https://example.com/credentials/long" };
const TECH_LONG: Category = { category: "M".repeat(80), tools: [{ name: LONG, icon: "/icons/react.png" }] };
const TECH3: Category[] = [
  {
    category: "Frontend",
    tools: [
      { name: "React", icon: "/icons/react.png" },
      { name: "Angular", icon: "/icons/angular.png" },
      { name: "TypeScript", icon: "/icons/typescript.png" },
    ],
  },
  {
    category: "Backend",
    tools: [
      { name: "Node.js", icon: "/icons/node.png" },
      { name: "C#", icon: "/icons/csharp.png" },
      { name: ".NET", icon: "/icons/dotnet.png" },
    ],
  },
  {
    category: "Data",
    tools: [
      { name: "MySQL", icon: "/icons/mysql.png" },
      { name: "SQL Server", icon: "/icons/sqlserver.png" },
    ],
  },
];

const techSection = (page: Page) => page.locator("section#tech");
const techCards = (page: Page) => techSection(page).getByRole("list", { name: "Tech stack categories" }).locator(":scope > li");

test("E2E-05: every tool name and icon shows at once on a phone, with nothing to tap", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, [], TECH3, "SQL Server icon");
  const ctx = await phone(browser, base, 360);
  const page = await open(ctx);
  const section = techSection(page);
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole("heading", { level: 2, name: "Tech Stack", exact: true })).toBeVisible();
  const cards = techCards(page);
  await expect(cards).toHaveCount(3);
  await expect(cards.locator(":scope > h3")).toHaveText(["Frontend", "Backend", "Data"]);
  const expected = [["React", "Angular", "TypeScript"], ["Node.js", "C#", ".NET"], ["MySQL", "SQL Server"]];
  for (let i = 0; i < 3; i++) {
    const chips = cards.nth(i).locator("ul > li p");
    await expect(chips).toHaveText(expected[i]);
    for (let j = 0; j < expected[i].length; j++) await expect(chips.nth(j)).toBeVisible();
  }
  const imgs = section.locator("img");
  await expect(imgs).toHaveCount(8);
  const tools = TECH3.flatMap((c) => c.tools);
  for (let i = 0; i < tools.length; i++) {
    await expect(imgs.nth(i)).toHaveAttribute("alt", tools[i].name + " icon");
    await expect(imgs.nth(i)).toHaveAttribute("src", tools[i].icon);
  }
  await expect(section.getByRole("button")).toHaveCount(0);
  await expect(section.locator("[aria-expanded]")).toHaveCount(0);
  await expect(section.locator("[hidden]")).toHaveCount(0);
  await expect(section.locator("details")).toHaveCount(0);
  for (let i = 0; i < 3; i++) {
    const card = cards.nth(i);
    const cardBox = await boxOf(card);
    const ps = card.locator("ul > li p");
    const n = await ps.count();
    for (let j = 0; j < n; j++) {
      const p = ps.nth(j);
      const fit = await p.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }));
      expect(fit.sw).toBeLessThanOrEqual(fit.cw + 1);
      expect(fit.sh).toBeLessThanOrEqual(fit.ch + 1);
      const b = await boxOf(p);
      expect(b.x).toBeGreaterThanOrEqual(cardBox.x - 1);
      expect(b.x + b.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
      expect(b.y).toBeGreaterThanOrEqual(cardBox.y - 1);
      expect(b.y + b.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 1);
    }
  }
  await ctx.close();
});

test("E2E-06: two categories and two tools with the same name stay separate", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(
    base,
    [],
    [
      { category: "Same Title", tools: [{ name: "Twin", icon: "/icons/react.png" }, { name: "Twin", icon: "/icons/react.png" }] },
      { category: "Same Title", tools: [{ name: "Solo", icon: "/icons/node.png" }] },
    ],
    "Solo icon",
  );
  const ctx = await newContext(browser, base, "light");
  const page = await open(ctx);
  const cards = techCards(page);
  await expect(cards).toHaveCount(2);
  await expect(cards.locator(":scope > h3")).toHaveText(["Same Title", "Same Title"]);
  await expect(cards.nth(0).locator("ul > li p")).toHaveText(["Twin", "Twin"]);
  await expect(cards.nth(1).locator("ul > li p")).toHaveText(["Solo"]);
  await ctx.close();
});

test("E2E-07: an 80-character word wraps inside its card at every phone width", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, [CERT_LONG], [TECH_LONG], LONG);
  for (const W of [360, 390, 430]) {
    const ctx = await phone(browser, base, W);
    const page = await open(ctx);
    const certCard = certCards(page).first();
    const techCard = techCards(page).first();
    await certCard.scrollIntoViewIfNeeded();
    const certP = certCard.locator("p");
    const techH3 = techCard.locator(":scope > h3");
    const chip = techCard.locator("ul > li").first();
    expect(await certP.textContent()).toBe(LONG);
    expect(await techH3.textContent()).toBe("M".repeat(80));
    expect(await chip.locator("p").textContent()).toBe(LONG);
    for (const card of [certCard, techCard]) {
      const bad = await card.evaluate((root) => {
        const out: string[] = [];
        for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
          if (el.tagName === "IMG") continue;
          const s = getComputedStyle(el);
          if (s.overflowX !== "visible" || s.overflowY !== "visible") out.push(el.tagName + " overflow " + s.overflowX + "/" + s.overflowY);
          if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) out.push(el.tagName + " scrollWidth");
          if (el.clientWidth > 0 && el.scrollHeight > el.clientHeight + 1) out.push(el.tagName + " scrollHeight");
        }
        return out;
      });
      expect(bad, "W=" + W).toEqual([]);
    }
    const inside = async (parts: Locator[], card: Locator) => {
      const c = await boxOf(card);
      for (const part of parts) {
        const b = await boxOf(part);
        expect(b.x).toBeGreaterThanOrEqual(c.x - 1);
        expect(b.x + b.width).toBeLessThanOrEqual(c.x + c.width + 1);
        expect(b.y + b.height).toBeLessThanOrEqual(c.y + c.height + 1);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(W);
      }
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + c.width).toBeLessThanOrEqual(W);
    };
    await inside([certP, certCard.locator(":scope > span"), certCard.locator("img")], certCard);
    await inside([techH3, chip, chip.locator("p"), chip.locator("img")], techCard);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(W);
    await ctx.close();
  }
});

test("E2E-10: titles, tool names and link text keep a 4.5 contrast in both themes", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, CERTS3, TECH3, "SQL Server icon");
  for (const scheme of ["light", "dark"] as const) {
    const ctx = await newContext(browser, base, scheme, scheme, { width: 390, height: 800 });
    const page = await open(ctx);
    await expect(page.locator('html[data-theme="' + scheme + '"]')).toHaveCount(1);
    const parts: [string, Locator][] = [
      ["tech category title", techCards(page).first().locator(":scope > h3")],
      ["tool name", techCards(page).first().locator("ul > li p").first()],
      ["certification name", certCards(page).first().locator("p")],
      ["link text", certCards(page).first().locator(":scope > span")],
    ];
    for (const [label, locator] of parts) {
      const { color, background } = await colorsOf(locator);
      expect(contrast(color, background), scheme + " " + label).toBeGreaterThanOrEqual(4.5);
    }
    await ctx.close();
  }
});

test("E2E-11: titles are serif, tool names mono, certification text sans", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, CERTS3, TECH3, "SQL Server icon");
  const ctx = await newContext(browser, base, "light");
  const page = await open(ctx);
  const family = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).fontFamily).then(firstFamily);
  expect(await family(techCards(page).first().locator(":scope > h3"))).toBe("Fraunces");
  expect(await family(techCards(page).first().locator("ul > li p").first())).toBe("Geist Mono");
  expect(await family(certCards(page).first().locator("p"))).toBe("Geist");
  expect(await family(certCards(page).first().locator(":scope > span"))).toBe("Geist");
  await ctx.close();
});

test("E2E-13: nothing waits for a scroll or an entrance animation, and reduced motion stops the transitions", async ({ browser }) => {
  const base = baseUrlOf();
  await seedStored(base, CERTS3, TECH3, "SQL Server icon");
  for (const reduced of [false, true]) {
    const ctx = await phone(browser, base, 390, 500, reduced ? "reduce" : undefined);
    const page = await open(ctx);
    const lastTech = await boxOf(techCards(page).last());
    const lastCert = await boxOf(certCards(page).last());
    expect(lastTech.y).toBeGreaterThan(500);
    expect(lastCert.y).toBeGreaterThan(500);
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      const roots = [document.querySelector("section#tech"), document.querySelector("section#certifications")];
      for (const root of roots) {
        if (!root) {
          out.push("missing section");
          continue;
        }
        for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
          const s = getComputedStyle(el);
          if (s.opacity !== "1") out.push(el.tagName + " opacity " + s.opacity);
          if (s.transform !== "none") out.push(el.tagName + " transform " + s.transform);
          if (s.translate !== "none") out.push(el.tagName + " translate " + s.translate);
          if (s.scale !== "none") out.push(el.tagName + " scale " + s.scale);
        }
      }
      const animated = document.getAnimations().filter((a) => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        return !!target && !!target.closest("section#tech, section#certifications");
      });
      if (animated.length > 0) out.push("animations " + animated.length);
      return out;
    });
    expect(bad, "reduced=" + reduced).toEqual([]);
    if (reduced) expect(await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await ctx.close();

    const laptop = await newContext(browser, base, "light", undefined, { width: 1280, height: 800 }, { reducedMotion: reduced ? "reduce" : "no-preference" });
    const lp = await open(laptop);
    const duration = await certLinks(lp).first().evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
    if (reduced) expect(duration).toBeLessThanOrEqual(0.001);
    else expect(duration).toBeGreaterThan(0.1);
    await laptop.close();
  }
});

test("E2E-14: with no certifications and no tech stack, neither section nor its heading appears", async ({ browser }) => {
  const base = baseUrlOf();
  await blank(base);
  await addExperience(
    base,
    { year: "2027", title: "Senior Engineer", company: "Acme Pte Ltd", duration: "Jan 2027 - Present", description: "Leads the platform team.", details: [] },
    0,
  );
  await publish(base);
  await waitFor(base, "/", "Acme Pte Ltd");
  const ctx = await newContext(browser, base, "light");
  const page = await open(ctx);
  await expect(page.locator("section#certifications")).toHaveCount(0);
  await expect(page.locator("section#tech")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Certifications" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Tech Stack" })).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toContain("View Credential");
  await expect(page.locator("section#experience")).toHaveCount(1);
  await ctx.close();
});

test("E2E-15: one section on its own shows alone, and the menu follows the certifications", async ({ browser }) => {
  const base = baseUrlOf();
  const empty = /no certifications|no tech stack|coming soon|nothing to show/i;
  const menuLink = (page: Page) => page.locator('nav[aria-label="Main navigation"]').getByRole("link", { name: "Certifications" });

  await seedStored(base, [], TECH3, "SQL Server icon");
  const ctxA = await newContext(browser, base, "light");
  const pageA = await open(ctxA);
  await expect(pageA.locator("section#tech")).toHaveCount(1);
  await expect(pageA.locator("section#certifications")).toHaveCount(0);
  await expect(pageA.getByRole("heading", { level: 2, name: "Certifications" })).toHaveCount(0);
  await expect(menuLink(pageA)).toHaveCount(0);
  expect(await pageA.locator("body").innerText()).not.toMatch(empty);
  await ctxA.close();

  await seedStored(base, CERTS3, [], "Python Automation");
  const ctxB = await newContext(browser, base, "light");
  const pageB = await open(ctxB);
  await expect(pageB.locator("section#certifications")).toHaveCount(1);
  await expect(pageB.locator("section#tech")).toHaveCount(0);
  await expect(pageB.getByRole("heading", { level: 2, name: "Tech Stack" })).toHaveCount(0);
  await expect(menuLink(pageB)).toHaveCount(1);
  expect(await pageB.locator("body").innerText()).not.toMatch(empty);
  await ctxB.close();
});

test("E2E-16: both component files hold no raw colour, no clipping and no entrance code", async () => {
  const certs = readText("src/app/components/certifications.tsx");
  const tech = readText("src/app/components/techstack.tsx");
  const colour = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\b(text|bg|border)-(white|black)\b|\bdark:/;
  const banned = [
    "https://", "http://", "/icons/", "/certs/", "glass", "opacity-0", "outline-none", "h-72", "max-h-",
    "overflow-", "truncate", "line-clamp", "dangerouslySetInnerHTML", "@/lib/server", "@/lib/admin", "fetch(", "process.env",
  ];
  for (const [name, text] of [["certifications.tsx", certs], ["techstack.tsx", tech]] as const) {
    expect(text, `${name} raw colour`).not.toMatch(colour);
    for (const s of banned) expect(text.includes(s), `${name} contains ${s}`).toBe(false);
  }
  expect(certs).toContain("View Credential");
  const firstLine = tech.split("\n").find((l) => l.trim() !== "") ?? "";
  expect(firstLine).not.toMatch(/["']use client["']/);
  for (const s of ["framer-motion", "useState", "onClick", "whileInView", "whileHover", "initial=", 'role="button"', "aria-expanded"]) {
    expect(tech.includes(s), `techstack.tsx contains ${s}`).toBe(false);
  }
});

test("E2E-17: Reference.md describes the readable certifications and tech stack", async () => {
  const ref = readText("Reference.md");
  expect(ref.toLowerCase()).toContain("category cards with a chip for each tool");
  expect(ref).toContain('"View Credential" always visible');
  for (const s of ["Hover tech icon", "3-column badge grid", "category grid of tool icons", "fades in"]) {
    expect(ref.includes(s), `Reference.md contains ${s}`).toBe(false);
  }
  for (const s of ["Show details", "Fraunces", "publicProjects"]) expect(ref).toContain(s);
});
