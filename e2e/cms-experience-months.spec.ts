import fs from "node:fs";
import path from "node:path";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";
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
