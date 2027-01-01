import fs from "node:fs";
import path from "node:path";
import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const MONTHS_FILE = path.join(process.cwd(), "src/lib/admin/months.ts");
const EXPERIENCE_FILE = path.join(process.cwd(), "src/lib/admin/experience.ts");

// Loaded at run time so a missing module fails the test, not the whole file.
async function loadMonths() {
  return await import("../src/lib/admin/months");
}
async function loadExperience() {
  return await import("../src/lib/admin/experience");
}

// ---------------------------------------------------------------------------
// Vocabulary (copied from e2e/cms-post-date-calendar.spec.ts, never imported).
// ---------------------------------------------------------------------------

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

async function apiCall(base: string, method: "get" | "post" | "put" | "patch" | "delete", url: string, claims: Claims | null, body?: unknown): Promise<{ status: number; text: string; json: unknown }> {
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

type StoredRow = { id: string; position: number; data: Record<string, unknown> };

function storedExp(): StoredRow[] {
  const list = readDbFile().experience;
  return Array.isArray(list) ? (list as StoredRow[]) : [];
}

// ---------------------------------------------------------------------------
// Fixtures.
// ---------------------------------------------------------------------------

const ACME = { year: "2022", title: "Software Engineer", company: "Acme", duration: "Two busy years", description: "Built the billing service.", details: [] as string[] };
const ACME_MONTHS = { ...ACME, duration: "Jun 2022 – Jan 2023", startMonth: "2022-06", endMonth: "2023-01", current: false };
const BETA = { year: "2021", title: "Analyst", company: "Beta", duration: "Jan 2021 - Mar 2023", description: "Reported on sales.", details: [] as string[] };
const GAMMA = { year: "2019", title: "Intern", company: "Gamma", duration: "Summer, 3 months", description: "Filed reports.", details: [] as string[] };

const SIX_KEYS = ["year", "title", "company", "duration", "description", "details"];
const FORBIDDEN_GETTERS = /\.get(FullYear|Month|Date|Day|Hours)\(/;

// ---------------------------------------------------------------------------
// Tests.
// ---------------------------------------------------------------------------

test("E2E-01: the month helpers work in UTC whatever the machine zone, with the stated text rules", async () => {
  const oldTz = process.env.TZ;
  try {
    const m = await loadMonths();
    for (const tz of ["Pacific/Tongatapu", "Pacific/Pago_Pago", "UTC"]) {
      process.env.TZ = tz;
      expect([
        m.currentMonthUtc(new Date("2026-11-30T22:00:00Z")),
        m.currentMonthUtc(new Date("2026-12-01T00:00:00Z")),
        m.currentMonthUtc(new Date("2026-11-30T23:59:59.999Z")),
      ], tz).toEqual(["2026-11", "2026-12", "2026-11"]);
    }

    for (const text of ["2022-06", "1000-01", "9999-12"]) expect(m.isMonthText(text), text).toBe(true);
    for (const text of ["2022-6", "2022-13", "2022-00", "0999-12", "2022-06-01", " 2022-06", ""]) {
      expect(m.isMonthText(text), JSON.stringify(text)).toBe(false);
    }

    expect(m.formatMonth("2022-06")).toBe("Jun 2022");
    expect(m.formatMonth("2024-02")).toBe("Feb 2024");
    expect(m.formatMonth("2022-13")).toBe("");
    expect(m.monthLabel("2022-06")).toBe("Jun");
    expect(m.monthYear("2022-06")).toBe(2022);
    expect(m.monthYear("x")).toBe(0);

    expect(m.shiftMonthText("2022-12", 1)).toBe("2023-01");
    expect(m.shiftMonthText("2023-01", -1)).toBe("2022-12");
    expect(m.shiftMonthText("2022-06", 12)).toBe("2023-06");
    expect(m.shiftMonthText("2022-06", -24)).toBe("2020-06");
    expect(m.shiftMonthText("1000-01", -1)).toBe("1000-01");
    expect(m.shiftMonthText("9999-12", 1)).toBe("9999-12");
    expect(m.shiftMonthText("bad", 1)).toBe("bad");

    expect(m.monthsOfYear(2022)).toEqual(["2022-01", "2022-02", "2022-03", "2022-04", "2022-05", "2022-06", "2022-07", "2022-08", "2022-09", "2022-10", "2022-11", "2022-12"]);
    expect(m.monthsOfYear(999)).toEqual([]);
    expect(m.monthsOfYear(10000)).toEqual([]);
    expect(m.monthsOfYear(2022.5)).toEqual([]);

    const source = fs.readFileSync(MONTHS_FILE, "utf8");
    expect(source).not.toMatch(FORBIDDEN_GETTERS);
    expect(source).not.toContain("toLocale");
    expect(source).not.toContain("Date.now");
    const sources = [...source.matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1]);
    expect(sources).toEqual(["./calendar"]);
  } finally {
    if (oldTz === undefined) delete process.env.TZ;
    else process.env.TZ = oldTz;
  }
});

test("E2E-02: the experience text rules, recognition, stored shape and checks apply the stated rules", async () => {
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = "Pacific/Tongatapu";
    const x = await loadExperience();
    const now = new Date("2026-11-30T22:00:00Z");

    // (1) generated text
    expect(x.experienceDurationText("2022-06", "2024-02", false)).toBe("Jun 2022 – Feb 2024");
    expect(x.experienceDurationText("2024-03", "", true)).toBe("Mar 2024 – present");
    expect(x.experienceDurationText("2022-06", "2022-06", false)).toBe("Jun 2022 – Jun 2022");
    expect(x.experienceDurationText("2022-06", "2024-02", false).charCodeAt(9)).toBe(0x2013);

    // (2) recognition
    const R = (year: string, duration: string) => x.recogniseExperienceMonths(year, duration, now);
    const first = { startMonth: "2021-01", endMonth: "2023-03", current: false };
    expect(R("2021", "Jan 2021 - Mar 2023")).toEqual(first);
    expect(R("2024", "Jan 2024 - Present")).toEqual({ startMonth: "2024-01", endMonth: "", current: true });
    expect(R("2024", "Mar 2024 – present")).toEqual({ startMonth: "2024-03", endMonth: "", current: true });
    expect(R("2021", "Jan 2021-Mar 2023")).toEqual(first);
    expect(R("2021", "jan 2021 — mar 2023")).toEqual(first);
    expect(R("2026", "Nov 2026 - Present")).toEqual({ startMonth: "2026-11", endMonth: "", current: true });
    for (const [year, duration] of [
      ["2019", "Summer, 3 months"],
      ["2022", "2022 - 2023"],
      ["2022", "Two busy years"],
      ["2021", "Mar 2023 - Jan 2021"],
      ["2026", "Dec 2026 - Present"],
      ["2025", "Jan 2025 - Dec 2026"],
      ["20x1", "Jan 2021 - Mar 2023"],
      ["", "Jan 2021 - Mar 2023"],
      ["2021", "Foo 2021 - Mar 2023"],
      ["2021", "Jan 2021 - "],
    ]) {
      expect(R(year, duration), JSON.stringify([year, duration])).toBeNull();
    }

    // (3) editor content on load
    expect(x.experienceEditorFromData(BETA, now)).toEqual({ ...BETA, startMonth: "2021-01", endMonth: "2023-03", current: false });
    expect(x.experienceEditorFromData(GAMMA, now)).toEqual({ ...GAMMA, startMonth: "", endMonth: "", current: false });
    const kept = { ...ACME, duration: "anything", startMonth: "2022-06", endMonth: "2023-01", current: false };
    expect(x.experienceEditorFromData(kept, now)).toEqual(kept);
    expect(x.experienceEditorFromData({ ...BETA, startMonth: "2022-13" }, now)).toEqual({ ...BETA, startMonth: "2021-01", endMonth: "2023-03", current: false });

    // (4) stored shape
    expect(x.experienceFromData({ title: "T" })).toEqual({ year: "", title: "T", company: "", duration: "", description: "", details: [] });
    const fromMonths = x.experienceFromData(ACME_MONTHS);
    expect(fromMonths.startMonth).toBe("2022-06");
    expect(fromMonths.endMonth).toBe("2023-01");
    expect(fromMonths.current).toBe(false);
    expect(Object.keys(x.experienceToData(ACME))).toEqual(SIX_KEYS);
    expect(x.experienceToData(ACME_MONTHS)).toEqual(ACME_MONTHS);
    expect(Object.keys(x.experienceToData(ACME_MONTHS))).toEqual([...SIX_KEYS, "startMonth", "endMonth", "current"]);
    expect(x.experienceToData({ ...ACME_MONTHS, current: true, endMonth: "2024-02" }).endMonth).toBe("");
    expect(Object.keys(x.experienceToData({ ...ACME, startMonth: "", endMonth: "", current: false }))).toEqual(SIX_KEYS);
    expect(x.experienceShape({ ...ACME })).toEqual(ACME);
    expect(x.experienceShape(ACME_MONTHS)).toEqual(ACME_MONTHS);
    expect(x.experienceShape({ ...ACME, startMonth: 5 })).toBeNull();
    expect(x.experienceShape({ ...ACME, endMonth: null })).toBeNull();
    expect(x.experienceShape({ ...ACME, current: "yes" })).toBeNull();

    // (5) checks
    const legacy = x.checkExperience({ year: "  2023  ", title: "  Analyst ", company: " Beta  ", duration: "2023 - 2024 ", description: "  Reported on sales. ", details: ["  First  ", "   ", "Second"] }, now);
    expect(legacy).toEqual({ ok: true, content: { year: "2023", title: "Analyst", company: "Beta", duration: "2023 - 2024", description: "Reported on sales.", details: ["First", "Second"] } });
    const legacyBlank = x.checkExperience({ ...ACME, year: "" }, now);
    expect(legacyBlank.ok).toBe(false);
    if (!legacyBlank.ok) expect(legacyBlank.errors).toEqual({ year: "Year is required" });

    const pair = (s: string, e: string) => ({ ...ACME, startMonth: s, endMonth: e, current: false });
    const errorsOf = (input: Parameters<typeof x.checkExperience>[0]): Record<string, string> | null => {
      const result = x.checkExperience(input, now);
      return result.ok ? null : (result.errors as Record<string, string>);
    };

    const generated = x.checkExperience({ ...ACME, year: "1999", duration: "typed", startMonth: "2022-06", endMonth: "2024-02", current: false }, now);
    expect(generated).toEqual({ ok: true, content: { ...ACME, year: "2022", duration: "Jun 2022 – Feb 2024", startMonth: "2022-06", endMonth: "2024-02", current: false } });
    const stillWorking = x.checkExperience({ ...ACME, startMonth: "2024-03", endMonth: "2023-01", current: true }, now);
    expect(stillWorking).toEqual({ ok: true, content: { ...ACME, year: "2024", duration: "Mar 2024 – present", startMonth: "2024-03", endMonth: "", current: true } });
    const noMonths = x.checkExperience({ ...GAMMA, startMonth: "", endMonth: "", current: false }, now);
    expect(noMonths).toEqual({ ok: true, content: GAMMA });
    expect(errorsOf({ ...ACME, year: "", duration: "", startMonth: "", endMonth: "", current: false })).toEqual({ startMonth: "Start month is required" });
    expect(errorsOf({ ...ACME, startMonth: "", endMonth: "", current: true })).toEqual({ startMonth: "Start month is required" });
    expect(errorsOf(pair("2022-06", ""))).toEqual({ endMonth: "End month is required" });
    expect(errorsOf(pair("2022-13", "2024-02"))).toEqual({ startMonth: "Start month is not a valid month" });
    expect(errorsOf(pair(" 2022-06", "2024-02"))).toEqual({ startMonth: "Start month is not a valid month" });
    expect(errorsOf(pair("2022-06", "x"))).toEqual({ endMonth: "End month is not a valid month" });
    expect(errorsOf(pair("2022-06", "2022-05"))).toEqual({ endMonth: "The end month cannot be before the start" });
    expect(x.checkExperience(pair("2022-06", "2022-06"), now).ok).toBe(true);
    expect(errorsOf(pair("2026-12", "2026-12"))).toEqual({ startMonth: "Months in the future cannot be chosen" });
    expect(x.checkExperience(pair("2026-11", "2026-11"), now).ok).toBe(true);
    expect(errorsOf(pair("2022-06", "2026-12"))).toEqual({ endMonth: "Months in the future cannot be chosen" });
    expect(errorsOf({ ...ACME, startMonth: "2022-06" })).toEqual({ endMonth: "End month is required" });
    const noCurrent = x.checkExperience({ ...ACME, startMonth: "2022-06", endMonth: "2022-06" }, now);
    expect(noCurrent.ok).toBe(true);
    if (noCurrent.ok) expect(noCurrent.content.current).toBe(false);
    expect(errorsOf({ ...ACME, title: "", year: "", duration: "", startMonth: "", endMonth: "", current: false })).toEqual({ title: "Title is required", startMonth: "Start month is required" });

    // (6) month reasons
    const C = { ...ACME_MONTHS };
    expect(x.experienceMonthReason("end", "2022-05", C, now)).toBe("The end month cannot be before the start");
    expect(x.experienceMonthReason("end", "2026-12", C, now)).toBe("Months in the future cannot be chosen");
    expect(x.experienceMonthReason("end", "2022-06", C, now)).toBeNull();
    expect(x.experienceMonthReason("end", "2026-11", C, now)).toBeNull();
    expect(x.experienceMonthReason("start", "2023-02", C, now)).toBe("The start month cannot be after the end");
    expect(x.experienceMonthReason("start", "2023-01", C, now)).toBeNull();
    expect(x.experienceMonthReason("start", "2026-12", C, now)).toBe("Months in the future cannot be chosen");
    expect(x.experienceMonthReason("start", "2024-01", { ...C, current: true }, now)).toBeNull();

    // (7) fresh content
    expect(x.newExperience()).toEqual({ year: "", title: "", company: "", duration: "", description: "", details: [], startMonth: "", endMonth: "", current: false });
    expect(x.emptyExperience()).toEqual({ year: "", title: "", company: "", duration: "", description: "", details: [] });

    const source = fs.readFileSync(EXPERIENCE_FILE, "utf8");
    expect(source).not.toMatch(FORBIDDEN_GETTERS);
    expect(source).not.toContain("toLocale");
    expect(source).not.toContain("Date.now");
  } finally {
    if (oldTz === undefined) delete process.env.TZ;
    else process.env.TZ = oldTz;
  }
});

test("E2E-03: the route stores generated month text and refuses bad or future months, like the panel", async () => {
  dbReset();
  const base = baseUrlOf();
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, "0");
  const cur = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}`;
  const nextDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const nxt = `${nextDate.getUTCFullYear()}-${pad(nextDate.getUTCMonth() + 1)}`;
  const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const curText = `${NAMES[now.getUTCMonth()]} ${now.getUTCFullYear()}`;

  const body1 = { year: "1999", title: "Software Engineer", company: "Acme", duration: "typed text", description: "Built it.", details: [] as string[], startMonth: "2022-06", endMonth: "2024-02", current: false };
  const url = "/api/admin/experience/";

  // (1) add
  const added = await apiCall(base, "post", url, OWNER(), { position: 0, content: body1 });
  expect(added.status).toBe(200);
  const id = (added.json as { id?: string }).id;
  expect(typeof id).toBe("string");
  const stored1 = { year: "2022", title: "Software Engineer", company: "Acme", duration: "Jun 2022 – Feb 2024", description: "Built it.", details: [], startMonth: "2022-06", endMonth: "2024-02", current: false };
  expect(storedExp().find((r) => r.id === id)?.data).toEqual(stored1);

  // (2) replace
  const replaced = await apiCall(base, "put", url + "?id=" + encodeURIComponent(String(id)), OWNER(), { content: { ...body1, startMonth: "2024-03", endMonth: "2020-01", current: true } });
  expect(replaced.status).toBe(200);
  const stored2 = { ...stored1, year: "2024", duration: "Mar 2024 – present", startMonth: "2024-03", endMonth: "", current: true };
  expect(storedExp().find((r) => r.id === id)?.data).toEqual(stored2);

  // (3) legacy-shaped
  const gamma = await apiCall(base, "post", url, OWNER(), { position: 1, content: GAMMA });
  expect(gamma.status).toBe(200);
  const gammaId = (gamma.json as { id?: string }).id;
  const gammaData = storedExp().find((r) => r.id === gammaId)?.data;
  expect(gammaData).toEqual(GAMMA);
  expect(Object.keys(gammaData ?? {})).toEqual(SIX_KEYS);

  // (4) current month on both ends
  const same = await apiCall(base, "post", url, OWNER(), { position: 2, content: { ...ACME, startMonth: cur, endMonth: cur, current: false } });
  expect(same.status).toBe(200);
  const sameId = (same.json as { id?: string }).id;
  expect(storedExp().find((r) => r.id === sameId)?.data.duration).toBe(`${curText} – ${curText}`);

  // (5) bad bodies
  const bads: Record<string, unknown>[] = [
    { startMonth: nxt },
    { startMonth: "2022-06", endMonth: nxt },
    { startMonth: "2022-06", endMonth: "2022-05" },
    { startMonth: "2022-13" },
    { startMonth: "2022-06", endMonth: "", current: false },
    { startMonth: "", current: true },
    { startMonth: 5 },
    { current: "yes" },
  ];
  for (const bad of bads) {
    const before = JSON.stringify(storedExp());
    const res = await apiCall(base, "post", url, OWNER(), { position: 3, content: { ...body1, ...bad } });
    expect(res.status, JSON.stringify(bad)).toBe(400);
    expect(JSON.stringify(storedExp()), JSON.stringify(bad)).toBe(before);
  }

  // (6) no cookie
  const beforeAnon = JSON.stringify(storedExp());
  const anon = await apiCall(base, "post", url, null, { position: 3, content: body1 });
  expect(anon.status).toBe(401);
  expect(JSON.stringify(storedExp())).toBe(beforeAnon);

  // (7) list equals stored data
  const listed = await apiCall(base, "get", url, OWNER());
  expect(listed.status).toBe(200);
  const entries = (listed.json as { entries: { id: string; content: unknown }[] }).entries;
  const stored = storedExp();
  expect(entries).toHaveLength(3);
  for (const entry of entries) expect(entry.content).toEqual(stored.find((r) => r.id === entry.id)?.data);
  const byId = (i?: string) => entries.find((e) => e.id === i)?.content as Record<string, unknown>;
  expect(Object.keys(byId(id))).toEqual([...SIX_KEYS, "startMonth", "endMonth", "current"]);
  expect(Object.keys(byId(sameId))).toEqual([...SIX_KEYS, "startMonth", "endMonth", "current"]);
  expect(Object.keys(byId(gammaId))).toEqual(SIX_KEYS);
});

// ---------------------------------------------------------------------------
// Browser vocabulary (copied from e2e/cms-post-date-calendar.spec.ts and
// e2e/owner-publishes-experience.spec.ts, never imported).
// ---------------------------------------------------------------------------

const PANEL = "/bright-warm-greenhouse/";
const PUBLISH = "/api/admin/publish/";
const EXPERIENCE_API = "/api/admin/experience/";
const SHORT = { timeout: 5000 };
const NOW = "2026-11-30T10:00:00Z";
const DELTA = { year: "2024", title: "Engineer", company: "Delta", duration: "Jan 2024 - Present", description: "Runs the platform.", details: [] as string[] };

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

async function ownerPageAt(
  browser: Browser,
  opts: { width: number; height: number; timezoneId: string; now: string },
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: opts.width, height: opts.height }, timezoneId: opts.timezoneId });
  const [name, ...rest] = (await cookieOf(OWNER())).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(opts.now));
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  return { context, page };
}

const Nav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const Bar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const Sheet = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const Saved = (page: Page): Locator => page.getByText("Saved", { exact: true });
const Unsaved = (page: Page): Locator => page.getByText("Unsaved changes", { exact: true });
const Row = (page: Page, text: string): Locator => page.locator("tbody > tr").filter({ hasText: text });
const Edit = (row: Locator): Locator => row.getByRole("button", { name: "Edit", exact: true });
const Button = (page: Page, name: string): Locator => page.getByRole("button", { name, exact: true });
const EntrySaved = (page: Page): Locator => page.getByRole("status").filter({ hasText: "Entry saved" });
const AlertWith = (page: Page, text: string): Locator => page.getByRole("alert").filter({ hasText: text });

const Win = (page: Page): Locator => page.getByRole("dialog", { name: /^(Add|Edit) (entry|post)$/ });
const WinButton = (page: Page, name: string): Locator => Win(page).getByRole("button", { name, exact: true });
// An open form window covers the page with its scrim, so a real pointer cannot reach what is behind it; the press itself is sent.
async function Press(page: Page, target: Locator): Promise<void> {
  if ((await Win(page).count()) > 0) {
    await target.focus();
    await target.dispatchEvent("click");
  } else {
    await target.click();
  }
}

async function Go(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  if (width >= 1000) {
    await Press(page, Nav(page).getByRole("button", { name, exact: true }));
  } else {
    await Press(page, Bar(page).getByRole("button", { name: "Menu", exact: true }));
    await Press(page, Sheet(page).getByRole("button", { name, exact: true }));
  }
}

function probe(page: Page, property: "backgroundColor" | "color", token: string): Promise<string> {
  return page.evaluate(
    ([prop, value]) => {
      const div = document.createElement("div");
      (div.style as unknown as Record<string, string>)[prop] = value;
      document.body.appendChild(div);
      const computed = (getComputedStyle(div) as unknown as Record<string, string>)[prop];
      div.remove();
      return computed;
    },
    [property, "var(" + token + ")"] as const,
  );
}

async function ownerPost(request: APIRequestContext) {
  return request.post(PUBLISH, { headers: { cookie: await cookieOf(OWNER()) }, maxRedirects: 0 });
}

async function publish(base: string): Promise<void> {
  await withRequest(base, async (request) => {
    const response = await ownerPost(request);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ published: true });
  });
}

async function visitorText(base: string): Promise<string> {
  return withRequest(base, async (request) => (await request.get("/")).text());
}

async function waitFor(base: string, text: string): Promise<void> {
  await expect.poll(() => visitorText(base), { timeout: 60000 }).toContain(text);
}

async function seedExp(base: string, content: Record<string, unknown>, position: number): Promise<string> {
  const result = await apiCall(base, "post", EXPERIENCE_API, OWNER(), { position, content });
  expect(result.status).toBe(200);
  return String((result.json as { id?: string }).id);
}

const StartBtn = (page: Page): Locator => page.getByRole("button", { name: /^Start month\b/ });
const EndBtn = (page: Page): Locator => page.getByRole("button", { name: /^End month\b/ });
const StillBox = (page: Page): Locator => page.getByRole("checkbox", { name: "I still work here", exact: true });
const MonthDialog = (page: Page, which: "start" | "end"): Locator =>
  page.getByRole("dialog", { name: which === "start" ? "Choose a start month" : "Choose an end month", exact: true });
const MonthBtn = (dialog: Locator, text: string): Locator => dialog.getByRole("button", { name: text, exact: true });
const YearTitle = (dialog: Locator): Locator => dialog.getByText(/^\d{4}$/);
const PublishBtn = (page: Page): Locator => page.getByRole("button", { name: "Publish", exact: true });

const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

async function chooseMonth(page: Page, which: "start" | "end", iso: string): Promise<void> {
  const dialog = MonthDialog(page, which);
  await (which === "start" ? StartBtn(page) : EndBtn(page)).click();
  await expect(dialog).toBeVisible();
  const shown = Number((await YearTitle(dialog).first().textContent({ timeout: 5000 })) ?? "0");
  const target = Number(iso.slice(0, 4));
  const label = `${NAMES[Number(iso.slice(5, 7)) - 1]} ${target}`;
  for (let i = 0; i < Math.abs(target - shown); i += 1) {
    await dialog.getByRole("button", { name: target > shown ? "Next year" : "Previous year", exact: true }).click();
  }
  await MonthBtn(dialog, label).click();
}

async function OpenEntry(page: Page, title: string): Promise<void> {
  await Go(page, "Experience");
  await Edit(Row(page, title)).click();
  await expect(page.getByRole("heading", { name: "Edit entry", exact: true })).toBeVisible();
  // A short first wait so a missing month control fails fast.
  await expect(StartBtn(page)).toBeVisible(SHORT);
}

function recordWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes(EXPERIENCE_API)) writes.push(request.method() + " " + request.url());
  });
  return writes;
}

const ACME_PANEL = { year: "2022", title: "Software Engineer", company: "Acme", duration: "Jun 2022 – Feb 2024", description: "Built the billing service.", details: [] as string[], startMonth: "2022-06", endMonth: "2024-02", current: false };

// ---------------------------------------------------------------------------
// Browser tests.
// ---------------------------------------------------------------------------

test("E2E-04: picking a start and an end month stores the generated text and the public page changes only after Publish", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  const { context, page } = await ownerPageAt(browser, { width: 1280, height: 800, timezoneId: "UTC", now: NOW });
  try {
    const id = await seedExp(base, ACME, 0);
    await publish(base);
    await waitFor(base, "Two busy years");
    await OpenEntry(page, "Software Engineer");
    await expect(page.getByRole("textbox", { name: "Year", exact: true })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Duration", exact: true })).toHaveCount(0);
    await expect(page.getByText("Current wording: 2022 (Two busy years)")).toBeVisible();
    await expect(StartBtn(page)).toHaveText("Choose a month");

    await chooseMonth(page, "start", "2022-06");
    await chooseMonth(page, "end", "2024-02");
    await WinButton(page, "Save entry").click();
    await expect(EntrySaved(page)).toBeVisible();
    expect(storedExp()).toEqual([{ id, position: 0, data: ACME_PANEL }]);

    for (let i = 0; i < 2; i += 1) {
      const text = await visitorText(base);
      expect(text).toContain("Two busy years");
      expect(text).not.toContain("Jun 2022 – Feb 2024");
    }
    await Press(page, PublishBtn(page));
    await waitFor(base, "Jun 2022 – Feb 2024");
    await expect.poll(() => visitorText(base), { timeout: 60000 }).not.toContain("Two busy years");
    const pub = await context.newPage();
    await pub.goto("/");
    await expect(pub.locator("section#experience")).toContainText("Jun 2022 – Feb 2024");
  } finally {
    await context.close();
  }
});

test("E2E-05: the still-working switch hides the end month and stores a present text", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  const { context, page } = await ownerPageAt(browser, { width: 1280, height: 800, timezoneId: "UTC", now: NOW });
  try {
    await seedExp(base, ACME, 0);
    await publish(base);
    await waitFor(base, "Two busy years");
    await OpenEntry(page, "Software Engineer");
    await chooseMonth(page, "start", "2024-03");
    await expect(EndBtn(page)).toHaveCount(1);
    await StillBox(page).click();
    await expect(StillBox(page)).toBeChecked();
    await expect(EndBtn(page)).toHaveCount(0);
    await WinButton(page, "Save entry").click();
    await expect(EntrySaved(page)).toBeVisible();
    expect(storedExp()[0].data).toEqual({
      year: "2024",
      title: "Software Engineer",
      company: "Acme",
      duration: "Mar 2024 – present",
      description: "Built the billing service.",
      details: [],
      startMonth: "2024-03",
      endMonth: "",
      current: true,
    });
    await Press(page, PublishBtn(page));
    await waitFor(base, "Mar 2024 – present");
    expect(await visitorText(base)).not.toContain("Two busy years");
  } finally {
    await context.close();
  }
});

test("E2E-06: the month picker works from the keyboard and the pick is autosaved", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, ACME_MONTHS, 0);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenEntry(page, "Software Engineer");
    await StartBtn(page).focus();
    await page.keyboard.press("Enter");
    const dialog = MonthDialog(page, "start");
    await expect(dialog).toBeVisible();
    await expect(YearTitle(dialog)).toHaveText("2022");
    await expect(MonthBtn(dialog, "Jun 2022")).toBeFocused();
    await expect(MonthBtn(dialog, "Jun 2022")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowRight");
    await expect(MonthBtn(dialog, "Jul 2022")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(StartBtn(page)).toHaveText("Jul 2022");
    await expect(StartBtn(page)).toBeFocused();
    await expect(Unsaved(page)).toBeVisible();
    await expect
      .poll(() => storedExp()[0]?.data, { timeout: 20000 })
      .toEqual({ ...ACME_MONTHS, duration: "Jul 2022 – Jan 2023", startMonth: "2022-07" });
    await expect(Saved(page)).toBeVisible({ timeout: 20000 });
  } finally {
    await context.close();
  }
});

test("E2E-07: a future month and an end before the start are refused in the picker, with the UTC month as the limit", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, ACME_MONTHS, 0);
  const at = { width: 1280, height: 800, timezoneId: "Pacific/Tongatapu", now: "2026-11-30T22:00:00Z" };
  const cases: { target: string; label: string; steps: number; text: string }[] = [
    { target: "2022-05", label: "May 2022", steps: -1, text: "The end month cannot be before the start" },
    { target: "2026-12", label: "Dec 2026", steps: 3, text: "Months in the future cannot be chosen" },
  ];
  for (const c of cases) {
    const { context, page } = await ownerPageAt(browser, at);
    try {
      await OpenEntry(page, "Software Engineer");
      await EndBtn(page).click();
      const dialog = MonthDialog(page, "end");
      await expect(dialog).toBeVisible();
      await expect(YearTitle(dialog)).toHaveText("2023");
      for (let i = 0; i < Math.abs(c.steps); i += 1) {
        await dialog.getByRole("button", { name: c.steps > 0 ? "Next year" : "Previous year", exact: true }).click();
      }
      const month = MonthBtn(dialog, c.label);
      await expect(month).toHaveAttribute("aria-disabled", "true");
      await expect(month).toBeDisabled();
      await month.click({ force: true });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(c.text);
      await page.keyboard.press("Escape");
      await expect(EndBtn(page)).toHaveText("Jan 2023");
      await expect(Unsaved(page)).toHaveCount(0);
      await expect(Saved(page)).toBeVisible();
      expect(String(storedExp()[0].data.endMonth)).toBe("2023-01");
    } finally {
      await context.close();
    }
  }

  const { context, page } = await ownerPageAt(browser, at);
  try {
    await OpenEntry(page, "Software Engineer");
    await chooseMonth(page, "end", "2026-11");
    await expect(EndBtn(page)).toHaveText("Nov 2026");
    await expect(Unsaved(page)).toBeVisible();
    await chooseMonth(page, "end", "2022-06");
    await expect(EndBtn(page)).toHaveText("Jun 2022");
  } finally {
    await context.close();
  }
});

test("E2E-08: opening an entry with recognisable text pre-fills the months and writes nothing", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, BETA, 0);
  await seedExp(base, DELTA, 1);
  const { context, page } = await ownerPage(browser);
  const writes = recordWrites(page);
  try {
    await OpenEntry(page, "Analyst");
    await expect(StartBtn(page)).toHaveText("Jan 2021");
    await expect(EndBtn(page)).toHaveText("Mar 2023");
    await expect(StillBox(page)).not.toBeChecked();
    await expect(page.getByText("Current wording")).toHaveCount(0);
    await expect(Saved(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);
    const betaOpened = Date.now();
    await expect.poll(() => Date.now() - betaOpened, { timeout: 5000 }).toBeGreaterThan(2500);
    await expect(StartBtn(page)).toHaveText("Jan 2021");
    await expect(EndBtn(page)).toHaveText("Mar 2023");
    await expect(Saved(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);
    await WinButton(page, "Cancel").click();

    await OpenEntry(page, "Engineer");
    await expect(StartBtn(page)).toHaveText("Jan 2024");
    await expect(StillBox(page)).toBeChecked();
    await expect(EndBtn(page)).toHaveCount(0);
    const deltaOpened = Date.now();
    await expect.poll(() => Date.now() - deltaOpened, { timeout: 5000 }).toBeGreaterThan(2500);
    await expect(Saved(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);

    expect(writes).toHaveLength(0);
    const rows = [...storedExp()].sort((a, b) => a.position - b.position);
    expect(rows.map((r) => r.data)).toEqual([BETA, DELTA]);
  } finally {
    await context.close();
  }
});

test("E2E-09: an entry with unrecognisable text keeps its wording until a month is picked", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, GAMMA, 0);
  const { context, page } = await ownerPageAt(browser, { width: 1280, height: 800, timezoneId: "UTC", now: NOW });
  try {
    const wording = page.locator("#experience-current-wording");
    await OpenEntry(page, "Intern");
    await expect(wording).toHaveText("Current wording: 2019 (Summer, 3 months)");
    await expect(StartBtn(page)).toHaveText("Choose a month");
    await expect(EndBtn(page)).toHaveText("Choose a month");
    await expect(Saved(page)).toBeVisible();
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Intern (summer)");
    await WinButton(page, "Save entry").click();
    await expect(EntrySaved(page)).toBeVisible();
    const first = storedExp()[0].data;
    expect(first).toEqual({ year: "2019", title: "Intern (summer)", company: "Gamma", duration: "Summer, 3 months", description: "Filed reports.", details: [] });
    expect(Object.keys(first)).toEqual(SIX_KEYS);

    await OpenEntry(page, "Intern (summer)");
    await expect(wording).toHaveText("Current wording: 2019 (Summer, 3 months)");
    await expect(StartBtn(page)).toHaveText("Choose a month");
    await expect(EndBtn(page)).toHaveText("Choose a month");
    await expect(Saved(page)).toBeVisible();
    await expect(Unsaved(page)).toHaveCount(0);
    await chooseMonth(page, "start", "2019-06");
    await expect(wording).toHaveCount(0);
    await chooseMonth(page, "end", "2019-08");
    await WinButton(page, "Save entry").click();
    await expect(EntrySaved(page)).toBeVisible();
    expect(storedExp()[0].data).toEqual({
      year: "2019",
      title: "Intern (summer)",
      company: "Gamma",
      duration: "Jun 2019 – Aug 2019",
      description: "Filed reports.",
      details: [],
      startMonth: "2019-06",
      endMonth: "2019-08",
      current: false,
    });
  } finally {
    await context.close();
  }
});

test("E2E-10: saving an unchanged recognised entry regenerates the text, and the public page follows only after Publish", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, BETA, 0);
  await publish(base);
  await waitFor(base, "Jan 2021 - Mar 2023");
  const { context, page } = await ownerPage(browser);
  try {
    await OpenEntry(page, "Analyst");
    await WinButton(page, "Cancel").click();
    const afterLeave = await visitorText(base);
    expect(afterLeave).toContain("Jan 2021 - Mar 2023");
    expect(afterLeave).not.toContain("Jan 2021 – Mar 2023");
    expect(storedExp()[0].data).toEqual(BETA);

    await OpenEntry(page, "Analyst");
    await WinButton(page, "Save entry").click();
    await expect(EntrySaved(page)).toBeVisible();
    expect(storedExp()[0].data).toEqual({ ...BETA, duration: "Jan 2021 – Mar 2023", startMonth: "2021-01", endMonth: "2023-03", current: false });
    for (let i = 0; i < 2; i += 1) {
      const text = await visitorText(base);
      expect(text).toContain("Jan 2021 - Mar 2023");
      expect(text).not.toContain("Jan 2021 – Mar 2023");
    }
    await Press(page, PublishBtn(page));
    await waitFor(base, "Jan 2021 – Mar 2023");
    await expect.poll(() => visitorText(base), { timeout: 60000 }).not.toContain("Jan 2021 - Mar 2023");
  } finally {
    await context.close();
  }
});

test("E2E-11: on a 375 px screen the month picker is a bottom sheet and nothing overflows", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, ACME, 0);
  const { context, page } = await ownerPageAt(browser, { width: 375, height: 667, timezoneId: "UTC", now: NOW });
  try {
    await OpenEntry(page, "Software Engineer");
    await StartBtn(page).click();
    const dialog = MonthDialog(page, "start");
    await expect(dialog).toBeVisible();
    let last = "";
    for (let i = 0; i < 33; i += 1) {
      const now = JSON.stringify(await dialog.boundingBox());
      if (now === last) break;
      last = now;
      await page.waitForTimeout(150);
    }
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeLessThanOrEqual(1);
      expect(box.x + box.width).toBeGreaterThanOrEqual(374);
      expect(box.x + box.width).toBeLessThanOrEqual(376);
      expect(box.y + box.height).toBeGreaterThanOrEqual(666);
      expect(box.y + box.height).toBeLessThanOrEqual(667.5);
    }
    await expect(page.locator("[data-picker-scrim]")).toBeVisible();
    const metrics = await page.evaluate(() => {
      const root = document.getElementById("experience-title")?.closest("form") ?? document.body;
      const boxes = [...root.querySelectorAll("button, input, textarea")]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ x: r.x, right: r.right }));
      return { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, boxes };
    });
    expect(metrics.clientWidth).toBe(375);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    expect(metrics.boxes.length).toBeGreaterThan(0);
    for (const b of metrics.boxes) {
      expect(b.right).toBeLessThanOrEqual(375);
      expect(b.x).toBeGreaterThanOrEqual(0);
    }
    for (let i = 0; i < 4; i += 1) await dialog.getByRole("button", { name: "Previous year", exact: true }).click();
    await MonthBtn(dialog, "Jun 2022").click();
    await expect(dialog).toHaveCount(0);
    await expect(StartBtn(page)).toHaveText("Jun 2022");
    await expect(page.locator("[data-picker-scrim]")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-12: a new entry without months is refused next to the control with nothing sent, then saved", async ({ browser }) => {
  dbReset();
  const { context, page } = await ownerPageAt(browser, { width: 1280, height: 800, timezoneId: "UTC", now: NOW });
  const writes = recordWrites(page);
  try {
    await Go(page, "Experience");
    await Button(page, "Add entry").click();
    await expect(page.getByRole("heading", { name: "Add entry", exact: true })).toBeVisible();
    await expect(StartBtn(page)).toBeVisible(SHORT);
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Analyst");
    await page.getByRole("textbox", { name: "Company", exact: true }).fill("Beta");
    await page.getByRole("textbox", { name: "Description", exact: true }).fill("Reported on sales.");
    await WinButton(page, "Save entry").click();
    await expect(AlertWith(page, "Start month is required")).toBeVisible();
    await expect(StartBtn(page)).toHaveAttribute("aria-invalid", "true");
    const describedBy = await StartBtn(page).getAttribute("aria-describedby", { timeout: 5000 });
    expect(describedBy).not.toBeNull();
    await expect(page.locator("#" + describedBy)).toHaveText("Start month is required");
    await expect(page.getByRole("heading", { name: "Add entry", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Analyst");
    expect(writes).toHaveLength(0);
    expect(storedExp()).toHaveLength(0);

    await chooseMonth(page, "start", "2022-01");
    await WinButton(page, "Save entry").click();
    await expect(AlertWith(page, "End month is required")).toBeVisible();
    await expect(EndBtn(page)).toHaveAttribute("aria-invalid", "true");
    await expect(AlertWith(page, "Start month is required")).toHaveCount(0);
    expect(writes).toHaveLength(0);

    await StillBox(page).click();
    await WinButton(page, "Save entry").click();
    await expect(EntrySaved(page)).toBeVisible();
    const rows = storedExp();
    expect(rows).toHaveLength(1);
    expect(rows).toEqual([
      {
        id: rows[0].id,
        position: 0,
        data: {
          year: "2022",
          title: "Analyst",
          company: "Beta",
          duration: "Jan 2022 – present",
          description: "Reported on sales.",
          details: [],
          startMonth: "2022-01",
          endMonth: "",
          current: true,
        },
      },
    ]);
  } finally {
    await context.close();
  }
});

test("E2E-13: the start cannot pass the end, and turning the switch off asks for an end month", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, ACME_MONTHS, 0);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenEntry(page, "Software Engineer");
    await StartBtn(page).click();
    const dialog = MonthDialog(page, "start");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Next year", exact: true }).click();
    await expect(YearTitle(dialog)).toHaveText("2023");
    const feb = MonthBtn(dialog, "Feb 2023");
    await expect(feb).toHaveAttribute("aria-disabled", "true");
    await feb.click({ force: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("The start month cannot be after the end");
    await expect(MonthBtn(dialog, "Jan 2023")).not.toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(StartBtn(page)).toHaveText("Jun 2022");

    await StillBox(page).click();
    await expect(StillBox(page)).toBeChecked();
    await expect(EndBtn(page)).toHaveCount(0);
    await StillBox(page).click();
    await expect(StillBox(page)).not.toBeChecked();
    await expect(EndBtn(page)).toHaveCount(1);
    await expect(EndBtn(page)).toHaveText("Choose a month");
    await WinButton(page, "Save entry").click();
    await expect(AlertWith(page, "End month is required")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Edit entry", exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-14: the month grid follows the keyboard rules and keeps the focus inside the dialog", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, { ...ACME_MONTHS, startMonth: "2022-12", duration: "Dec 2022 – Jan 2023" }, 0);
  const { context, page } = await ownerPage(browser);
  try {
    await OpenEntry(page, "Software Engineer");
    await StartBtn(page).focus();
    await page.keyboard.press("Enter");
    const dialog = MonthDialog(page, "start");
    await expect(dialog).toBeVisible();
    await expect(MonthBtn(dialog, "Dec 2022")).toBeFocused();
    await expect(YearTitle(dialog)).toHaveText("2022");
    const moves: [string, string, string][] = [
      ["ArrowRight", "Jan 2023", "2023"],
      ["ArrowLeft", "Dec 2022", "2022"],
      ["ArrowDown", "Mar 2023", "2023"],
      ["Home", "Jan 2023", "2023"],
      ["End", "Dec 2023", "2023"],
      ["PageUp", "Dec 2022", "2022"],
      ["ArrowUp", "Sep 2022", "2022"],
      ["PageDown", "Sep 2023", "2023"],
    ];
    for (const [key, focused, year] of moves) {
      await page.keyboard.press(key);
      await expect(MonthBtn(dialog, focused), key).toBeFocused();
      await expect(YearTitle(dialog), key).toHaveText(year);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(StartBtn(page)).toHaveText("Dec 2022");
    await expect(StartBtn(page)).toBeFocused();
    await expect(Saved(page)).toBeVisible();

    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Next year", exact: true }).click();
    await expect(YearTitle(dialog)).toHaveText("2023");
    await expect(dialog.locator('button[aria-pressed="true"]')).toHaveCount(0);
    await dialog.getByRole("button", { name: "Previous year", exact: true }).click();
    await expect(YearTitle(dialog)).toHaveText("2022");
    await expect(MonthBtn(dialog, "Dec 2022")).toHaveAttribute("aria-pressed", "true");

    const inside = () => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null);
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press("Tab");
      expect(await inside(), "Tab " + i).toBe(true);
    }
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press("Shift+Tab");
      expect(await inside(), "Shift+Tab " + i).toBe(true);
    }
    await page.getByRole("heading", { name: "Edit entry", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(StartBtn(page)).toHaveText("Dec 2022");
    await expect(Saved(page)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-15: the month picker is a popover under the control and follows the theme tokens", async ({ browser }) => {
  dbReset();
  const base = baseUrlOf();
  await seedExp(base, ACME_MONTHS, 0);
  const { context, page } = await ownerPageAt(browser, { width: 1280, height: 800, timezoneId: "UTC", now: NOW });
  try {
    await OpenEntry(page, "Software Engineer");
    const trigger = await StartBtn(page).boundingBox();
    expect(trigger).not.toBeNull();
    await StartBtn(page).click();
    const dialog = MonthDialog(page, "start");
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    if (box && trigger) {
      expect(box.width).toBeLessThanOrEqual(360);
      expect(box.width).toBeGreaterThanOrEqual(250);
      expect(box.y).toBeGreaterThanOrEqual(trigger.y + trigger.height - 1);
      expect(Math.abs(box.x - trigger.x)).toBeLessThanOrEqual(2);
    }
    await expect(page.locator("[data-picker-scrim]")).not.toBeVisible();

    const surfaces: string[] = [];
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      const surface = await probe(page, "backgroundColor", "--surface");
      const foreground = await probe(page, "backgroundColor", "--foreground");
      const foregroundText = await probe(page, "color", "--foreground");
      const background = await probe(page, "color", "--background");
      surfaces.push(surface);
      const chosen = MonthBtn(dialog, "Jun 2022");
      await expect(chosen).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => dialog.evaluate((el) => getComputedStyle(el).backgroundColor), theme).toBe(surface);
      await expect.poll(() => chosen.evaluate((el) => getComputedStyle(el).backgroundColor), theme).toBe(foreground);
      await expect.poll(() => chosen.evaluate((el) => getComputedStyle(el).color), theme).toBe(background);
      await expect.poll(() => MonthBtn(dialog, "Jul 2022").evaluate((el) => getComputedStyle(el).color), theme).toBe(foregroundText);
    }
    expect(surfaces[0]).not.toBe(surfaces[1]);

    await page.keyboard.press("Escape");
    await EndBtn(page).click();
    const endDialog = MonthDialog(page, "end");
    await expect(endDialog).toBeVisible();
    for (let i = 0; i < 3; i += 1) await endDialog.getByRole("button", { name: "Next year", exact: true }).click();
    await expect(YearTitle(endDialog)).toHaveText("2026");
    const dec = MonthBtn(endDialog, "Dec 2026");
    const jul = MonthBtn(endDialog, "Jul 2026");
    await expect(dec).toHaveAttribute("aria-disabled", "true");
    const decOpacity = await dec.evaluate((el) => getComputedStyle(el).opacity);
    const julOpacity = await jul.evaluate((el) => getComputedStyle(el).opacity);
    expect(julOpacity).toBe("1");
    expect(Number(decOpacity)).toBeLessThan(Number(julOpacity));
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// Static guards (no browser): E2E-16 to E2E-18.
// ---------------------------------------------------------------------------

const ROOT = process.cwd();
const readText = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");

function walkSrc(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir + "/" + entry.name;
    if (entry.isDirectory()) walkSrc(rel, out);
    else if (/\.(ts|tsx|css)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

const underAny = (rel: string, folders: string[]): boolean => folders.some((folder) => rel.startsWith(folder + "/"));

test("E2E-16: the month picker follows the token, dependency and folder rules", async () => {
  const files = ["src/lib/admin/months.ts", "src/lib/admin/experience.ts", "src/app/components/admin/MonthPicker.tsx", "src/app/components/admin/ExperienceEditor.tsx", "src/app/components/admin/picker.module.css"];
  for (const rel of files) {
    const text = readText(rel);
    expect(text, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text, rel).not.toMatch(/\b(rgba?|hsla?|oklch|oklab|color-mix)\(/);
    expect(text, rel).not.toMatch(/\bdark:/);
  }

  const css = readText("src/app/components/admin/picker.module.css");
  for (const needle of ["var(--surface)", "var(--foreground)", "var(--background)", "var(--accent-primary)", "aria-disabled", "position: fixed"]) {
    expect(css, needle).toContain(needle);
  }

  const picker = readText("src/app/components/admin/MonthPicker.tsx");
  expect(picker).toMatch(/import\s+PickerSurface\b[^;]*\bfrom\s*"\.\/PickerSurface"/);
  expect(picker).toMatch(/import[^;]*\bPickerHeader\b[^;]*\bfrom\s*"\.\/PickerSurface"/);
  expect(picker).toMatch(/import\s+styles\s+from\s*"\.\/picker\.module\.css"/);
  expect(picker).toMatch(/import\s*\{[^}]*\bCalendarDays\b[^}]*\}\s*from\s*"lucide-react"/);
  expect(picker).not.toMatch(/DatePicker/);

  const BANNED = /^(react-day-picker|react-datepicker|react-month-picker|react-calendar|date-fns|dayjs|moment|luxon|flatpickr|pikaday|@internationalized\/date|@mui\/x-date-pickers|rc-picker)$/;
  const pkg = JSON.parse(readText("package.json")) as Record<string, Record<string, string> | undefined>;
  for (const group of ["dependencies", "devDependencies"]) {
    for (const name of Object.keys(pkg[group] ?? {})) expect(name, group).not.toMatch(BANNED);
  }
  const lock = JSON.parse(readText("package-lock.json")) as { packages?: Record<string, unknown> };
  for (const key of Object.keys(lock.packages ?? {})) {
    if (!key.includes("node_modules/")) continue;
    const name = key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
    expect(name, key).not.toMatch(BANNED);
  }

  const all = walkSrc("src");
  expect(all.length).toBeGreaterThan(50);
  const OUTSIDE_PATTERN = /MonthPicker|admin\/months|startMonth|endMonth|experienceEditorFromData/;
  for (const rel of all) {
    if (underAny(rel, ["src/app/components/admin", "src/lib/admin", "src/app/bright-warm-greenhouse"])) continue;
    expect(readText(rel), rel).not.toMatch(OUTSIDE_PATTERN);
  }
  const SERVER_PATTERN = /MonthPicker|PickerSurface|picker\.module|admin\/months|admin\/calendar/;
  for (const rel of all) {
    if (!underAny(rel, ["src/lib/server", "src/app/api"])) continue;
    expect(readText(rel), rel).not.toMatch(SERVER_PATTERN);
  }

  const surface = readText("src/app/components/admin/PickerSurface.tsx");
  expect(surface).toMatch(/export default function PickerSurface\b/);
  expect(surface).toMatch(/export function PickerHeader\b/);
  expect(surface).toMatch(/export type PickerStep\b/);
  const sources = [...surface.matchAll(/\bfrom\s*"([^"]+)"/g)].map((m) => m[1]);
  expect(sources.length).toBeGreaterThan(0);
  for (const source of sources) expect(["react", "lucide-react", "./picker.module.css"], source).toContain(source);
  expect(surface).not.toMatch(/calendar/i);
  expect(surface).not.toMatch(/month/i);
  expect(surface).not.toMatch(/formatDay|todayUtc|shiftMonth/);

  const calendar = readText("src/lib/admin/calendar.ts");
  for (const name of ["todayUtc", "MONTH_NAMES_SHORT", "monthCells"]) {
    expect(calendar, name).toMatch(new RegExp("export (const|function) " + name + "\\b"));
  }

  const route = readText("src/app/api/admin/experience/route.ts");
  for (const name of ["checkExperience", "experienceFromData", "experienceShape", "experienceToData"]) expect(route, name).toContain(name);
  expect(route).toContain("@/lib/admin/experience");
  expect(route).not.toMatch(/month/i);

  for (const rel of ["src/lib/publicExperience.ts", "src/lib/server/publicExperience.ts", "src/app/components/experienceTimeLine.tsx"]) {
    expect(readText(rel), rel).not.toMatch(/startMonth|endMonth/);
  }
});

test("E2E-17: the two earlier specs keep their tests and no longer type a Year or a Duration", async () => {
  const baselines = [
    { file: "e2e/owner-manages-experience.spec.ts", tests: 28, expects: 340 },
    { file: "e2e/hosting-and-backend-migration-acceptance.spec.ts", tests: 33, expects: 420 },
  ];
  for (const { file, tests, expects } of baselines) {
    const text = readText(file);
    const testLines = text.split("\n").filter((line) => /^\s*test\(/.test(line)).length;
    const expectCount = text.split("expect(").length - 1;
    expect(testLines, file + " test count").toBeGreaterThanOrEqual(tests);
    expect(expectCount, file + " expect count").toBeGreaterThanOrEqual(expects);
    expect(text, file).not.toMatch(/test\.(skip|fixme|only)\(|\.skip\(|\.fixme\(/);
    expect(text, file).not.toMatch(/(getByLabel|byLabel)\([^)]*"(Year|Duration)"[^)]*\)\.fill\(/);
    expect(text, file).not.toMatch(/\["(year|duration)", "(Year|Duration)"\]/);
    expect(text, file).not.toMatch(/getByLabel\("Year"/);
  }
});

test("E2E-18: Reference.md describes the month picker and CLAUDE.md is untouched by it", async () => {
  const reference = readText("Reference.md");
  for (const needle of ["MonthPicker", "src/lib/admin/months.ts", "startMonth", "endMonth", "current", "I still work here", "PickerSurface", "Vercel", "Auth.js", "Supabase", "/api/admin/", "trailingSlash: true"]) {
    expect(reference, needle).toContain(needle);
  }
  expect(reference).not.toContain("meant for the month picker of the next slice");
  const claude = readText("CLAUDE.md");
  for (const needle of ["MonthPicker", "startMonth", "months.ts"]) expect(claude, needle).not.toContain(needle);
});
