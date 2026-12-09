import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { checkEndpointBody, checkSubscription, publicKeyOf } from "../src/lib/admin/reminders";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const cookieOf = async (claims: Claims): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(claims));
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  writeDbFile(content);
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };

async function send(
  request: APIRequestContext,
  cookie: string | null,
  method: string,
  url: string,
  data?: unknown,
  raw?: string,
): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (raw !== undefined) {
    body = raw;
    headers["content-type"] = "application/json";
  } else if (data !== undefined) {
    body = JSON.stringify(data);
    headers["content-type"] = "application/json";
  }
  const res = await request.fetch(url, { method, headers, data: body, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json, headers: res.headers() };
}

const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });
const otherCookie = (): Promise<string> => cookieOf(OTHER());
const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");
function gitFiles(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "--untracked", "-lF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
}
function gitLines(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "--untracked", "-nF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "");
}

const API = "/api/admin/reminders/";
const SUB_A = { endpoint: "https://push.example.test/send/browser-a", expirationTime: null, keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) } };
const SUB_B = { endpoint: "https://push.example.test/send/browser-b", expirationTime: null, keys: { p256dh: "B" + "q".repeat(86), auth: "b".repeat(22) } };
const dbBreak = (): void => dbSetFlag("unreachable");
const dbMark = (): void => dbSetFlag("remindersUnreachable");
const heldEndpoints = (): string[] => ((readDbFile().push_subscriptions ?? []) as Array<{ endpoint: string }>).map((e) => e.endpoint);
const heldEntries = (): Array<{ endpoint: string; p256dh: string; auth: string }> => (readDbFile().push_subscriptions ?? []) as Array<{ endpoint: string; p256dh: string; auth: string }>;
// the generated key of this run: the config sets it before the workers start
const KEY = process.env.VAPID_PUBLIC_KEY ?? "";

const ownerSend = async (request: APIRequestContext, method: string, body?: unknown): Promise<Reply> =>
  send(request, await ownerCookie(), method, API, body);

test.beforeEach(() => dbReset());
test.afterEach(() => {
  dbUnsetFlag("unreachable");
  dbUnsetFlag("remindersUnreachable");
});

test("E2E-01: the owner saves, checks, replaces and removes a browser's subscription, and nothing leaks", async ({ request }) => {
  const owner = await ownerCookie();
  const replies: Reply[] = [];
  const keep = (r: Reply): Reply => {
    replies.push(r);
    return r;
  };

  const r1 = keep(await send(request, owner, "PUT", API, SUB_A));
  expect(r1.status).toBe(200);
  expect(r1.json).toEqual({ subscribed: true });
  expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");

  const r2 = keep(await send(request, owner, "POST", API, { endpoint: SUB_A.endpoint }));
  expect(r2.status).toBe(200);
  expect(r2.json).toEqual({ subscribed: true });

  const r3 = keep(await send(request, owner, "PUT", API, { ...SUB_A, keys: { ...SUB_A.keys, auth: "c".repeat(22) } }));
  expect(r3.status).toBe(200);
  expect(heldEntries()).toHaveLength(1);
  expect(heldEntries()[0].auth).toBe("c".repeat(22));

  const r4 = keep(await send(request, owner, "PUT", API, SUB_B));
  expect(r4.status).toBe(200);
  expect(heldEndpoints()).toHaveLength(2);

  const r5 = await send(request, owner, "GET", API);
  replies.push(r5);
  expect(r5.status).toBe(200);
  expect(r5.json).toEqual({ configured: true, publicKey: KEY });
  expect(KEY).toMatch(/^B[A-Za-z0-9_-]{86}$/);

  for (let i = 0; i < 2; i++) {
    const r6 = keep(await send(request, owner, "DELETE", API, { endpoint: SUB_A.endpoint }));
    expect(r6.status).toBe(200);
    expect(r6.json).toEqual({ subscribed: false });
  }
  expect(heldEndpoints()).toEqual([SUB_B.endpoint]);

  const r7a = keep(await send(request, owner, "POST", API, { endpoint: SUB_A.endpoint }));
  const r7b = keep(await send(request, owner, "POST", API, { endpoint: SUB_B.endpoint }));
  expect(r7a.json).toEqual({ subscribed: false });
  expect(r7b.json).toEqual({ subscribed: true });

  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");

  for (const r of replies) expect(r.headers["cache-control"] ?? "").toContain("no-store");
  for (const r of replies.filter((x) => x !== r5)) {
    expect(r.text).not.toContain("push.example.test");
    expect(r.text).not.toContain("p256dh");
    expect(r.text).not.toContain("a".repeat(22));
  }
  expect(statusA.json).toEqual(statusB.json);
});

test("E2E-02: the endpoint and key shapes are checked exactly", async ({ request }) => {
  const sub = (over: Record<string, unknown> = {}, keys: Record<string, unknown> = {}): Record<string, unknown> => ({
    ...SUB_A,
    ...over,
    keys: { ...SUB_A.keys, ...keys },
  });
  const p = (n: number): string => "B" + "p".repeat(n - 1);
  const a = (n: number): string => "a".repeat(n);

  const valid: Array<[string, Record<string, unknown>]> = [
    ["endpoint https://a", sub({ endpoint: "https://a" })],
    ["endpoint of 2048", sub({ endpoint: "https://" + "a".repeat(2040) })],
    ["p256dh 80", sub({}, { p256dh: p(80) })],
    ["p256dh 100", sub({}, { p256dh: p(100) })],
    ["auth 16", sub({}, { auth: a(16) })],
    ["auth 32", sub({}, { auth: a(32) })],
    ["expirationTime 123.5", sub({ expirationTime: 123.5 })],
  ];
  for (const [label, body] of valid) {
    dbReset();
    const reply = await ownerSend(request, "PUT", body);
    expect(reply.status, label).toBe(200);
    expect(heldEndpoints(), label).toEqual([body.endpoint]);
  }

  dbReset();
  const invalid: Array<[string, unknown]> = [
    ["endpoint https://", sub({ endpoint: "https://" })],
    ["endpoint of 2049", sub({ endpoint: "https://" + "a".repeat(2041) })],
    ["endpoint http", sub({ endpoint: "http://push.example.test/x" })],
    ["endpoint with a space", sub({ endpoint: "https://push.example.test/a b" })],
    ["p256dh 79", sub({}, { p256dh: p(79) })],
    ["p256dh 101", sub({}, { p256dh: p(101) })],
    ["auth 15", sub({}, { auth: a(15) })],
    ["auth 33", sub({}, { auth: a(33) })],
    ["extra top-level key", { ...SUB_A, x: 1 }],
    ["extra keys key", sub({}, { z: "zzzz" })],
    ["endpoint number", sub({ endpoint: 5 })],
    ["keys null", { ...SUB_A, keys: null }],
    ["expirationTime soon", sub({ expirationTime: "soon" })],
  ];
  for (const [label, body] of invalid) {
    const reply = await ownerSend(request, "PUT", body);
    expect(reply.status, label).toBe(400);
    expect(reply.json, label).toEqual({ error: "invalid" });
    expect(heldEndpoints(), label).toEqual([]);
  }
  const rawReply = await send(request, await ownerCookie(), "PUT", API, undefined, "not json");
  expect(rawReply.status).toBe(400);
  expect(rawReply.json).toEqual({ error: "invalid" });
  expect(heldEndpoints()).toEqual([]);

  const badEndpoints: unknown[] = [
    { endpoint: "https://" },
    { endpoint: "https://" + "a".repeat(2041) },
    { endpoint: "https://a", extra: 1 },
  ];
  for (const method of ["POST", "DELETE"]) {
    for (const body of badEndpoints) {
      const reply = await ownerSend(request, method, body);
      expect(reply.status, method + JSON.stringify(body).slice(0, 40)).toBe(400);
      expect(reply.json).toEqual({ error: "invalid" });
      expect(heldEndpoints()).toEqual([]);
    }
    for (const endpoint of ["https://" + "a".repeat(2040), "https://a"]) {
      const reply = await ownerSend(request, method, { endpoint });
      expect(reply.status, method + " " + endpoint.length).toBe(200);
    }
  }
});

test("E2E-03: every method refuses a visitor and another account before the body and the database", async ({ request }) => {
  const owner = await ownerCookie();
  const put = await send(request, owner, "PUT", API, SUB_A);
  expect(put.status).toBe(200);
  const before = readDbFile();

  const cookies: Array<[string | null, number, string]> = [
    [null, 401, "not-signed-in"],
    [await otherCookie(), 403, "not-allowed"],
  ];
  const bodies: Array<[string, unknown, string | undefined]> = [
    ["valid", { endpoint: SUB_A.endpoint }, undefined],
    ["raw", undefined, "not json"],
  ];
  for (const method of ["GET", "POST", "PUT", "DELETE"]) {
    for (const [flag, set, unset] of [
      ["unreachable", dbBreak, () => dbUnsetFlag("unreachable")],
      ["remindersUnreachable", dbMark, () => dbUnsetFlag("remindersUnreachable")],
    ] as Array<[string, () => void, () => void]>) {
      for (const withFlag of [false, true]) {
        if (withFlag) set();
        for (const [cookie, status, error] of cookies) {
          for (const [kind, data, raw] of bodies) {
            const body = method === "PUT" && kind === "valid" ? SUB_B : data;
            const reply = await send(request, cookie, method, API, body, raw);
            const label = [method, flag, withFlag, cookie === null ? "visitor" : "other", kind].join(" ");
            expect(reply.status, label).toBe(status);
            expect(reply.json, label).toEqual({ error });
          }
        }
        if (withFlag) unset();
      }
    }
  }
  expect(readDbFile()).toEqual(before);
});

test("E2E-04: the key rule, the failing storage and the order of checks in turnOn", async ({ request }) => {
  expect(publicKeyOf(undefined)).toBeNull();
  expect(publicKeyOf("")).toBeNull();
  expect(publicKeyOf("  ")).toBeNull();
  expect(publicKeyOf("B" + "p".repeat(85))).toBeNull();
  expect(publicKeyOf("B" + "p".repeat(87))).toBeNull();
  expect(publicKeyOf("C" + "p".repeat(86))).toBeNull();
  expect(publicKeyOf("B" + "p".repeat(85) + "+")).toBeNull();
  expect(publicKeyOf(" " + KEY + " ")).toBe(KEY);
  expect(publicKeyOf(KEY)).toBe(KEY);
  expect(checkEndpointBody({ endpoint: "https://a" })).toBe("https://a");
  expect(checkEndpointBody({ endpoint: "https://a", x: 1 })).toBeNull();
  expect(checkSubscription(SUB_A)).not.toBeNull();

  const body = { endpoint: SUB_A.endpoint };
  for (const flag of ["remindersUnreachable", "unreachable"]) {
    dbSetFlag(flag);
    for (const method of ["POST", "PUT", "DELETE"]) {
      const reply = await ownerSend(request, method, method === "PUT" ? SUB_A : body);
      expect(reply.status, flag + " " + method).toBe(503);
      expect(reply.json, flag + " " + method).toEqual({ error: "unavailable" });
    }
    const get = await ownerSend(request, "GET");
    expect(get.status, flag + " GET").toBe(200);
    expect((get.json as { configured: boolean }).configured, flag + " GET").toBe(true);
    dbUnsetFlag(flag);
  }

  const text = readSource("src/lib/server/reminderStore.ts");
  const start = text.indexOf("async turnOn(");
  expect(start).toBeGreaterThan(-1);
  const next = text.indexOf("async ", start + "async turnOn(".length);
  const turnOn = text.slice(start, next === -1 ? undefined : next);
  const notConfigured = turnOn.indexOf("not-configured");
  const runs = turnOn.indexOf("runReminders(");
  expect(notConfigured).toBeGreaterThan(-1);
  expect(runs).toBeGreaterThan(-1);
  expect(notConfigured).toBeLessThan(runs);
});

// ---- Step 2 fixtures (copied from the earlier specs, never edited there) ----
const PANEL = "/bright-warm-greenhouse/";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function newOwnerContext(
  browser: Browser,
  width: number,
  options: { light?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height: 800 },
    colorScheme: options.light ? "light" : undefined,
  });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  if (options.light) {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      try {
        localStorage.removeItem("theme");
      } catch {
        /* none */
      }
    });
  }
  return { context, page };
}

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Tasks board"]');
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
async function openTasks(page: Page, width: number): Promise<void> {
  await page.goto(PANEL);
  if (width >= 1000) {
    await btn(adminMenu(page), "Tasks").click();
  } else {
    await btn(mainBar(page), "Menu").click();
    await btn(sheetOf(page), "Tasks").click();
  }
  await expect(screenOf(page)).toBeVisible();
}

async function toTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await btn(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  await expect(html).toHaveAttribute("data-theme", theme);
}
const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);
const rightEdge = (locator: Locator): Promise<number> => locator.first().evaluate((el) => el.getBoundingClientRect().right);

async function contrastOf(locator: Locator): Promise<number> {
  return await locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): [number, number, number, number] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [
        number,
        number,
        number,
        number,
      ];
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg: [number, number, number, number] = [255, 255, 255, 1];
    for (const node of chain.reverse()) bg = over(rgba(getComputedStyle(node).backgroundColor), bg);
    const fg = over(rgba(getComputedStyle(el).color), bg);
    const lum = (c: number[]): number => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

type StubOptions = {
  permission?: "default" | "granted" | "denied"; // what the browser starts with
  grant?: "granted" | "denied" | "default"; // what the prompt answers when asked
  subscribed?: boolean; // the browser starts holding a push subscription
  endpoint?: string; // default SUB_A.endpoint
  subscribeFails?: boolean;
  omit?: Array<"PushManager" | "serviceWorker" | "Notification">;
};
async function stubPush(context: BrowserContext, options: StubOptions = {}): Promise<void> {
  await context.addInitScript((o) => {
    for (const name of o.omit ?? []) Reflect.deleteProperty(name === "serviceWorker" ? Navigator.prototype : window, name);
    const KEY_STATE = "__pushStub";
    let saved: string | null = null;
    try { saved = window.localStorage.getItem(KEY_STATE); } catch { saved = null; }
    const state: { permission: string; sub: boolean } = saved
      ? JSON.parse(saved)
      : { permission: o.subscribed ? "granted" : (o.permission ?? "default"), sub: o.subscribed === true };
    const keep = (): void => { try { window.localStorage.setItem(KEY_STATE, JSON.stringify(state)); } catch { /* an opaque document keeps no state */ } };
    const counts = { requestPermission: 0, subscribe: 0, unsubscribe: 0, notifications: 0 };
    (window as unknown as { __stub: typeof counts }).__stub = counts;
    const made = () => ({
      endpoint: o.endpoint,
      expirationTime: null,
      toJSON: () => ({ endpoint: o.endpoint, expirationTime: null, keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) } }),
      unsubscribe: async () => { counts.unsubscribe += 1; state.sub = false; keep(); return true; },
    });
    if ("Notification" in window) {
      Object.defineProperty(Notification, "permission", { configurable: true, get: () => state.permission });
      Notification.requestPermission = async () => {
        counts.requestPermission += 1;
        if (state.permission === "default") { state.permission = o.grant ?? "granted"; keep(); }
        return state.permission as NotificationPermission;
      };
    }
    if ("PushManager" in window) {
      PushManager.prototype.getSubscription = async () => (state.sub ? (made() as unknown as PushSubscription) : null);
      PushManager.prototype.subscribe = async () => {
        counts.subscribe += 1;
        if (o.subscribeFails) throw new DOMException("push service error", "AbortError");
        state.sub = true; keep();
        return made() as unknown as PushSubscription;
      };
    }
    if ("serviceWorker" in navigator) {
      ServiceWorkerRegistration.prototype.showNotification = async () => { counts.notifications += 1; };
      const realGet = ServiceWorkerContainer.prototype.getRegistration;
      ServiceWorkerContainer.prototype.getRegistration = async function (...args: [string?]) {
        const real = await realGet.apply(this, args);
        if (real || !state.sub || args[0] !== "/bright-warm-greenhouse/") return real;
        return { scope: new URL("/bright-warm-greenhouse/", location.href).href, active: {}, pushManager: { getSubscription: async () => made(), subscribe: async () => made() } } as unknown as ServiceWorkerRegistration;
      };
    }
  }, { ...options, endpoint: options.endpoint ?? SUB_A.endpoint });
}
const stubCounts = (page: Page) => page.evaluate(() => (window as unknown as { __stub?: Record<string, number> }).__stub ?? null);
const toggle = (page: Page): Locator => page.getByRole("group", { name: "Task reminders", exact: true });
const toggleButton = (page: Page): Locator => toggle(page).getByRole("button");
const toggleAlert = (page: Page): Locator => toggle(page).getByRole("alert");
const ON = "Reminders are on in this browser", OFF = "Reminders are off in this browser";
const TURN_ON = "Turn on reminders", TURN_OFF = "Turn off reminders";
const BLOCKED = "This browser is blocking notifications. Allow them in the browser's site settings, then try again.";
const UNSUPPORTED = "Reminders are not supported in this browser.", NOT_SET_UP = "Reminders are not set up for the site yet.";
const ON_FAILED = "Reminders could not be turned on. Try again.", OFF_FAILED = "Reminders could not be turned off. Try again.";
const CHECK_FAILED = "Reminders could not be checked in this browser. Reload the page to try again.";
const CHECKING = "Checking reminders in this browser";

type Seen = { method: string; body: string | null };
function recordApi(page: Page): Seen[] {
  const seen: Seen[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === API) seen.push({ method: req.method(), body: req.postData() });
  });
  return seen;
}
async function ownerAt(browser: Browser, width: number, options: StubOptions = {}): Promise<{ context: BrowserContext; page: Page }> {
  const made = await newOwnerContext(browser, width, { light: true });
  await stubPush(made.context, options);
  return made;
}
async function stubNotSet(page: Page): Promise<void> {
  await page.route("**/api/admin/reminders/", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ configured: false, publicKey: null }) })
      : route.continue(),
  );
}
const stubState = (page: Page) => page.evaluate(() => JSON.parse(window.localStorage.getItem("__pushStub") ?? "null") as { permission: string; sub: boolean } | null);

test("E2E-05: the owner turns reminders on and the choice survives a reload", async ({ browser }) => {
  const { context, page } = await ownerAt(browser, 1280);
  await openTasks(page, 1280);
  await expect(toggle(page)).toContainText(OFF);
  await expect(toggleButton(page)).toHaveAccessibleName(TURN_ON);
  expect(await stubCounts(page)).toMatchObject({ requestPermission: 0, subscribe: 0 });
  const seen = recordApi(page);
  await toggleButton(page).click();
  await expect(toggle(page)).toContainText(ON);
  await expect(toggleButton(page)).toHaveAccessibleName(TURN_OFF);
  expect(await stubCounts(page)).toMatchObject({ requestPermission: 1, subscribe: 1, notifications: 0 });
  const puts = seen.filter((s) => s.method === "PUT");
  expect(puts).toHaveLength(1);
  const sent = checkSubscription(JSON.parse(puts[0].body ?? "null"));
  expect(sent).not.toBeNull();
  expect(sent?.endpoint).toBe(SUB_A.endpoint);
  expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
  await page.reload();
  await btn(adminMenu(page), "Tasks").click();
  await expect(toggle(page)).toContainText(ON);
  await context.close();
});

test("E2E-06: the owner turns reminders off and only this browser is removed", async ({ browser, request }) => {
  expect((await ownerSend(request, "PUT", SUB_A)).status).toBe(200);
  expect((await ownerSend(request, "PUT", SUB_B)).status).toBe(200);
  const { context, page } = await ownerAt(browser, 1280, { subscribed: true });
  await openTasks(page, 1280);
  await expect(toggle(page)).toContainText(ON);
  await expect(toggleButton(page)).toHaveAccessibleName(TURN_OFF);
  await toggleButton(page).click();
  await expect(toggle(page)).toContainText(OFF);
  await expect(toggleButton(page)).toHaveAccessibleName(TURN_ON);
  expect(await stubCounts(page)).toMatchObject({ unsubscribe: 1 });
  expect(heldEndpoints()).toEqual([SUB_B.endpoint]);
  await page.reload();
  await btn(adminMenu(page), "Tasks").click();
  await expect(toggle(page)).toContainText(OFF);
  await context.close();
});

test("E2E-07: a refused or dismissed permission shows the blocked message and stores nothing", async ({ browser }) => {
  const cases: StubOptions[] = [{ grant: "denied" }, { permission: "denied" }, { grant: "default" }];
  for (const options of cases) {
    const { context, page } = await ownerAt(browser, 1280, options);
    await openTasks(page, 1280);
    await expect(toggle(page)).toContainText(OFF);
    await toggleButton(page).click();
    await expect(toggleAlert(page)).toHaveText(BLOCKED);
    await expect(toggle(page)).toContainText(OFF);
    await expect(toggleButton(page)).toHaveAccessibleName(TURN_ON);
    expect(await stubCounts(page)).toMatchObject({ subscribe: 0 });
    expect(heldEndpoints()).toEqual([]);
    await context.close();
  }
  const allowed = await ownerAt(browser, 1280, { permission: "granted" });
  await openTasks(allowed.page, 1280);
  await expect(toggle(allowed.page)).toContainText(OFF);
  await toggleButton(allowed.page).click();
  await expect(toggle(allowed.page)).toContainText(ON);
  await expect(toggleAlert(allowed.page)).toHaveCount(0);
  expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
  await allowed.context.close();
});

test("E2E-08: a browser without push, workers or notifications shows the unsupported line and makes no request", async ({ browser }) => {
  const omits: Array<"PushManager" | "serviceWorker" | "Notification"> = ["PushManager", "serviceWorker", "Notification"];
  for (const omit of omits) {
    const { context, page } = await ownerAt(browser, 375, { omit: [omit] });
    const seen = recordApi(page);
    await openTasks(page, 375);
    await expect(toggle(page)).toContainText(UNSUPPORTED);
    await expect(toggleButton(page)).toHaveCount(0);
    await expect(toggle(page)).not.toContainText(TURN_ON);
    expect(seen, omit).toEqual([]);
    await context.close();
  }
});

test("E2E-09: a site without the key shows the not-set-up line and unsupported wins", async ({ browser }) => {
  const { context, page } = await ownerAt(browser, 1280);
  await stubNotSet(page);
  await openTasks(page, 1280);
  await expect(toggle(page)).toContainText(NOT_SET_UP);
  await expect(toggleButton(page)).toHaveCount(0);
  expect(await stubCounts(page)).toMatchObject({ requestPermission: 0 });
  await expect(screenOf(page)).toBeVisible();
  await expect(screenOf(page).getByRole("heading", { level: 2, name: "Tasks" })).toBeVisible();
  await context.close();

  const second = await ownerAt(browser, 1280, { omit: ["PushManager"] });
  await stubNotSet(second.page);
  await openTasks(second.page, 1280);
  await expect(toggle(second.page)).toContainText(UNSUPPORTED);
  await second.context.close();
});

test("E2E-10: a failed save never shows on and the new subscription is ended", async ({ browser }) => {
  dbMark();
  const first = await ownerAt(browser, 1280);
  await openTasks(first.page, 1280);
  await expect(toggle(first.page)).toContainText(OFF);
  await toggleButton(first.page).click();
  await expect(toggleAlert(first.page)).toHaveText(ON_FAILED);
  await expect(toggle(first.page)).toContainText(OFF);
  expect(await stubCounts(first.page)).toMatchObject({ subscribe: 1, unsubscribe: 1 });
  expect(heldEndpoints()).toEqual([]);
  expect((await stubState(first.page))?.sub).toBe(false);
  await expect(screenOf(first.page)).toBeVisible();
  await expect(toggleButton(first.page)).toHaveAccessibleName(TURN_ON);
  await first.context.close();

  dbUnsetFlag("remindersUnreachable");
  const second = await ownerAt(browser, 1280, { subscribeFails: true });
  await openTasks(second.page, 1280);
  await expect(toggle(second.page)).toContainText(OFF);
  await toggleButton(second.page).click();
  await expect(toggleAlert(second.page)).toHaveText(ON_FAILED);
  await expect(toggle(second.page)).toContainText(OFF);
  expect(heldEndpoints()).toEqual([]);
  await second.context.close();
});

test("E2E-11: a failed removal keeps on, and an unreadable state shows only the alert", async ({ browser, request }) => {
  expect((await ownerSend(request, "PUT", SUB_A)).status).toBe(200);
  const first = await ownerAt(browser, 1280, { subscribed: true });
  await openTasks(first.page, 1280);
  await expect(toggle(first.page)).toContainText(ON);
  dbMark();
  await toggleButton(first.page).click();
  await expect(toggleAlert(first.page)).toHaveText(OFF_FAILED);
  await expect(toggle(first.page)).toContainText(ON);
  expect(await stubCounts(first.page)).toMatchObject({ unsubscribe: 0 });
  expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
  await first.context.close();

  dbUnsetFlag("remindersUnreachable");
  dbBreak();
  const second = await ownerAt(browser, 1280, { subscribed: true });
  await openTasks(second.page, 1280);
  await expect(toggleAlert(second.page)).toHaveText(CHECK_FAILED);
  await expect(toggleButton(second.page)).toHaveCount(0);
  await expect(toggle(second.page)).not.toContainText(ON);
  await expect(toggle(second.page)).not.toContainText(OFF);
  await second.context.close();
});

test("E2E-12: a double click saves once and two saves of one browser hold one entry", async ({ browser, request }) => {
  const { context, page } = await ownerAt(browser, 1280);
  await openTasks(page, 1280);
  await expect(toggle(page)).toContainText(OFF);
  await toggleButton(page).dblclick();
  await expect(toggle(page)).toContainText(ON);
  expect(await stubCounts(page)).toMatchObject({ subscribe: 1 });
  expect(heldEndpoints()).toHaveLength(1);
  await toggleButton(page).filter({ hasText: TURN_OFF }).click();
  await expect(toggle(page)).toContainText(OFF);
  expect(heldEndpoints()).toEqual([]);
  await context.close();

  const both = await Promise.all([ownerSend(request, "PUT", SUB_A), ownerSend(request, "PUT", SUB_A)]);
  expect(both.map((r) => r.status)).toEqual([200, 200]);
  expect(heldEndpoints()).toHaveLength(1);
});

test("E2E-13: on is shown only with permission, a browser subscription and a stored entry", async ({ browser, request }) => {
  const a = await ownerAt(browser, 1280, { subscribed: true });
  await openTasks(a.page, 1280);
  await expect(toggle(a.page)).toContainText(OFF);
  await expect(toggleButton(a.page)).toHaveAccessibleName(TURN_ON);
  await toggleButton(a.page).click();
  await expect(toggle(a.page)).toContainText(ON);
  expect(heldEndpoints()).toHaveLength(1);
  await a.context.close();

  dbReset();
  expect((await ownerSend(request, "PUT", SUB_A)).status).toBe(200);
  const b = await ownerAt(browser, 1280, { permission: "granted" });
  await openTasks(b.page, 1280);
  await expect(toggle(b.page)).toContainText(OFF);
  await expect(toggleButton(b.page)).toHaveAccessibleName(TURN_ON);
  await b.context.close();

  const c = await newOwnerContext(browser, 1280, { light: true });
  await c.context.addInitScript(() => window.localStorage.setItem("__pushStub", JSON.stringify({ permission: "denied", sub: true })));
  await stubPush(c.context, { subscribed: true, permission: "denied" });
  await openTasks(c.page, 1280);
  await expect(toggle(c.page)).toContainText(OFF);
  await expect(toggleButton(c.page)).toHaveAccessibleName(TURN_ON);
  await c.context.close();

  const d = await ownerAt(browser, 1280, { subscribed: true });
  await openTasks(d.page, 1280);
  await expect(toggle(d.page)).toContainText(ON);
  await expect(toggleButton(d.page)).toHaveAccessibleName(TURN_OFF);
  await d.context.close();
});

test("E2E-14: nothing is asked or written until the Tasks section opens", async ({ browser, request }) => {
  expect((await ownerSend(request, "PUT", SUB_A)).status).toBe(200);
  const first = await ownerAt(browser, 1280, { subscribed: true });
  const seen = recordApi(first.page);
  await first.page.goto(PANEL);
  await expect(first.page.getByRole("heading", { level: 2, name: "Overview" })).toBeVisible();
  await expect(first.page.getByText("Loading your tasks")).toHaveCount(0);
  expect(seen).toEqual([]);
  expect(await stubCounts(first.page)).toMatchObject({ requestPermission: 0 });
  await btn(adminMenu(first.page), "Tasks").click();
  await expect(toggle(first.page)).toContainText(ON);
  expect(seen.filter((s) => s.method === "GET")).toHaveLength(1);
  const checks = seen.filter((s) => s.method === "POST");
  expect(checks).toHaveLength(1);
  expect(JSON.parse(checks[0].body ?? "null")).toEqual({ endpoint: SUB_A.endpoint });
  expect(seen.filter((s) => s.method === "PUT" || s.method === "DELETE")).toHaveLength(0);
  await first.context.close();

  dbReset();
  const second = await ownerAt(browser, 1280);
  const seen2 = recordApi(second.page);
  await openTasks(second.page, 1280);
  await expect(toggle(second.page)).toContainText(OFF);
  expect(seen2.filter((s) => s.method === "GET")).toHaveLength(1);
  expect(seen2.filter((s) => s.method === "POST")).toHaveLength(0);
  expect(Object.keys(readDbFile())).not.toContain("push_subscriptions");
  await second.context.close();
});

test("E2E-15: the row is below the board, which never moves, and keeps its height in every state", async ({ browser }) => {
  const first = await ownerAt(browser, 1280);
  await first.page.route("**/api/admin/reminders/", async (route) => {
    if (route.request().method() === "GET") await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await first.page.goto(PANEL);
  await btn(adminMenu(first.page), "Tasks").click();
  await expect(screenOf(first.page)).toBeVisible();
  await expect(toggle(first.page)).toContainText(CHECKING);
  const box = async (page: Page, locator: Locator) => {
    const b = await locator.boundingBox();
    expect(b).not.toBeNull();
    return b!;
  };
  const checking = { screen: await box(first.page, screenOf(first.page)), row: await box(first.page, toggle(first.page)) };
  expect(checking.row.y).toBeGreaterThanOrEqual(checking.screen.y + checking.screen.height - 0.5);
  expect(checking.row.height).toBeGreaterThanOrEqual(62);
  await expect(toggle(first.page)).toContainText(OFF);
  const off = { screen: await box(first.page, screenOf(first.page)), row: await box(first.page, toggle(first.page)) };
  await toggleButton(first.page).click();
  await expect(toggle(first.page)).toContainText(ON);
  const on = { screen: await box(first.page, screenOf(first.page)), row: await box(first.page, toggle(first.page)) };
  for (const state of [off, on]) {
    for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(state.screen[k] - checking.screen[k]), k).toBeLessThanOrEqual(0.5);
    expect(Math.abs(state.row.height - checking.row.height)).toBeLessThanOrEqual(0.5);
  }
  await first.context.close();

  const second = await ownerAt(browser, 1280, { omit: ["PushManager"] });
  await openTasks(second.page, 1280);
  await expect(toggle(second.page)).toContainText(UNSUPPORTED);
  const unsupported = await box(second.page, toggle(second.page));
  expect(Math.abs(unsupported.height - 62)).toBeLessThanOrEqual(0.5);
  await second.context.close();

  const third = await ownerAt(browser, 1280);
  await stubNotSet(third.page);
  await openTasks(third.page, 1280);
  await expect(toggle(third.page)).toContainText(NOT_SET_UP);
  const notSetUp = await box(third.page, toggle(third.page));
  expect(Math.abs(notSetUp.height - 62)).toBeLessThanOrEqual(0.5);
  await third.context.close();
});

test("E2E-16: the row fits 375 px and reads well in both themes", async ({ browser }) => {
  for (const theme of ["light", "dark"] as const) {
    const a = await ownerAt(browser, 375);
    await openTasks(a.page, 375);
    await toTheme(a.page, theme);
    await expect(toggle(a.page)).toContainText(OFF);
    expect(await pageWidth(a.page), theme).toBeLessThanOrEqual(375);
    expect(await rightEdge(toggle(a.page)), theme).toBeLessThanOrEqual(375);
    expect(await contrastOf(toggle(a.page).getByText(OFF, { exact: true })), theme).toBeGreaterThanOrEqual(4.5);
    expect(await contrastOf(toggleButton(a.page)), theme).toBeGreaterThanOrEqual(4.5);
    const box = await toggleButton(a.page).boundingBox();
    expect(box?.height ?? 0, theme).toBeGreaterThanOrEqual(44);
    await expect(toggleButton(a.page)).toHaveAccessibleName(TURN_ON);
    await toggleButton(a.page).click();
    await expect(toggle(a.page)).toContainText(ON);
    await expect(toggleButton(a.page)).toHaveAccessibleName(TURN_OFF);
    expect(await contrastOf(toggle(a.page).getByText(ON, { exact: true })), theme).toBeGreaterThanOrEqual(4.5);
    await a.context.close();

    const b = await ownerAt(browser, 375, { grant: "denied" });
    await openTasks(b.page, 375);
    await toTheme(b.page, theme);
    await expect(toggle(b.page)).toContainText(OFF);
    await toggleButton(b.page).click();
    await expect(toggleAlert(b.page)).toHaveText(BLOCKED);
    expect(await contrastOf(toggleAlert(b.page)), theme).toBeGreaterThanOrEqual(4.5);
    expect(await pageWidth(b.page), theme).toBeLessThanOrEqual(375);
    await b.context.close();
  }
});

test("E2E-17: the keyboard drives the button and it keeps focus", async ({ browser }) => {
  const { context, page } = await ownerAt(browser, 1280);
  await page.route("**/api/admin/reminders/", async (route) => {
    if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 600));
    await route.continue();
  });
  await openTasks(page, 1280);
  await expect(toggle(page)).toContainText(OFF);
  await toggleButton(page).focus();
  await expect(toggleButton(page)).not.toHaveAttribute("disabled", /.*/);
  await expect(toggleButton(page)).not.toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await expect(toggleButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(toggleButton(page)).toBeFocused();
  await expect(toggleButton(page)).not.toHaveAttribute("disabled", /.*/);
  await expect(toggle(page)).toContainText(ON);
  await expect(toggleButton(page)).toBeFocused();
  await expect(toggleButton(page)).not.toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Space");
  await expect(toggle(page)).toContainText(OFF);
  await expect(toggleButton(page)).toBeFocused();
  await expect(toggleButton(page)).not.toHaveAttribute("disabled", /.*/);
  await context.close();
});

test("E2E-18: the worker is a bare file registered only by a click with the panel's scope", async ({ browser, request }) => {
  const res = await request.get("/reminder-worker.js");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("javascript");
  const text = readSource("public/reminder-worker.js");
  for (const needle of ["install", "skipWaiting", "activate", "clients.claim"]) expect(text).toContain(needle);
  for (const needle of ["fetch", "caches", "importScripts", "http", "://", "Notification", "push", "VAPID"]) expect(text).not.toContain(needle);

  const { context, page } = await ownerAt(browser, 1280);
  await openTasks(page, 1280);
  await expect(toggle(page)).toContainText(OFF);
  const before = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration("/bright-warm-greenhouse/");
    return r ? { scope: r.scope } : null;
  });
  expect(before).toBeNull();
  await toggleButton(page).click();
  await expect(toggle(page)).toContainText(ON);
  const regs = await page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).map((r) => ({ scope: r.scope, script: r.active?.scriptURL ?? null })),
  );
  expect(regs).toHaveLength(1);
  expect(regs[0].scope.endsWith("/bright-warm-greenhouse/")).toBe(true);
  expect(regs[0].script?.endsWith("/reminder-worker.js")).toBe(true);
  const root = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration("/");
    return r ? { scope: r.scope } : null;
  });
  expect(root).toBeNull();
  for (const address of ["/", "/blog/"]) {
    await page.goto(address);
    expect(await page.evaluate(() => navigator.serviceWorker.controller), address).toBeNull();
  }
  await context.close();
});

test("E2E-19: no address, key or secret reaches the console, a request address or the page text", async ({ browser }) => {
  const { context, page } = await ownerAt(browser, 1280);
  const consoleTexts: string[] = [];
  const urls: string[] = [];
  const bodies: string[] = [];
  page.on("console", (m) => consoleTexts.push(m.text()));
  page.on("request", (r) => urls.push(r.url()));
  const snap = async (): Promise<void> => {
    bodies.push(await page.locator("body").innerText());
  };
  await openTasks(page, 1280);
  await expect(toggle(page)).toContainText(OFF);
  await snap();
  await toggleButton(page).click();
  await expect(toggle(page)).toContainText(ON);
  await snap();
  await page.reload();
  await btn(adminMenu(page), "Tasks").click();
  await expect(toggle(page)).toContainText(ON);
  await snap();
  await toggleButton(page).click();
  await expect(toggle(page)).toContainText(OFF);
  await snap();
  const secrets = ["push.example.test", "browser-a", "p".repeat(20), "a".repeat(22)];
  for (const secret of secrets) {
    for (const text of [...consoleTexts, ...urls, ...bodies]) expect(text.includes(secret), secret).toBe(false);
  }
  await context.close();
});

// ---- Step 3: isolation, migration and docs ----
// E2E-24 and E2E-25 are manual rows (real Chrome on SIT) and have no test here.

test("E2E-20: no public page and no other section asks, registers or shows anything about reminders", async ({ browser, request }) => {
  const statusBefore = await send(request, await ownerCookie(), "GET", "/api/admin/publish/status/");
  const base = baseUrlOf();
  const forbidden = ["Task reminders", "Turn on reminders", "Reminders are"];

  const visitorContext = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  await stubPush(visitorContext);
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const page = await visitorContext.newPage();
    const seen = recordApi(page);
    await page.goto(url);
    await page.waitForLoadState("load");
    const text = await page.evaluate(() => document.body.innerText + " " + document.documentElement.outerHTML);
    expect(seen, url).toEqual([]);
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), url).toBe(0);
    expect(await stubCounts(page), url).toMatchObject({ requestPermission: 0 });
    for (const word of forbidden) expect(text.includes(word), url + " " + word).toBe(false);
    await page.close();
  }
  await visitorContext.close();

  const owner = await ownerAt(browser, 1280);
  const seen = recordApi(owner.page);
  await owner.page.goto(PANEL);
  await expect(owner.page.getByRole("heading", { level: 2, name: "Overview" })).toBeVisible();
  await owner.page.waitForLoadState("networkidle");
  const overviewText = await owner.page.locator("body").innerText();
  expect(seen).toEqual([]);
  expect(await owner.page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await stubCounts(owner.page)).toMatchObject({ requestPermission: 0 });
  for (const word of forbidden) expect(overviewText.includes(word), "overview " + word).toBe(false);
  await owner.context.close();

  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const res = await request.get(url);
    const text = await res.text();
    for (const word of forbidden) expect(text.includes(word), "get " + url + " " + word).toBe(false);
  }
  const statusAfter = await send(request, await ownerCookie(), "GET", "/api/admin/publish/status/");
  expect(statusAfter.status).toBe(statusBefore.status);
  expect(statusAfter.json).toEqual(statusBefore.json);
});

test("E2E-21: the reminder code has its own importers, one setting reader, no sender, no dependency and no clock", async () => {
  // "only by" is an upper bound: route.ts may import it, the four others must.
  const pureImporters = gitFiles(['@/lib/admin/reminders"', "--", "src"]);
  expect(pureImporters).toEqual(
    expect.arrayContaining([
      "src/app/components/admin/ReminderToggle.tsx",
      "src/lib/admin/remindersBrowser.ts",
      "src/lib/admin/remindersClient.ts",
      "src/lib/server/reminderStore.ts",
    ]),
  );
  for (const file of pureImporters) {
    expect(
      [
        "src/app/api/admin/reminders/route.ts",
        "src/app/components/admin/ReminderToggle.tsx",
        "src/lib/admin/remindersBrowser.ts",
        "src/lib/admin/remindersClient.ts",
        "src/lib/server/reminderStore.ts",
      ],
      file,
    ).toContain(file);
  }
  expect(gitFiles(['@/lib/server/reminderStore"', "--", "src"])).toEqual(["src/app/api/admin/reminders/route.ts"]);
  expect(gitFiles(['@/lib/admin/remindersClient"', "--", "src"])).toEqual(["src/app/components/admin/ReminderToggle.tsx"]);
  expect(gitFiles(['@/lib/admin/remindersBrowser"', "--", "src"])).toEqual(["src/app/components/admin/ReminderToggle.tsx"]);
  expect(gitFiles(["VAPID_PUBLIC_KEY", "--", "src", "playwright.config.ts"])).toEqual(["playwright.config.ts", "src/lib/server/reminderStore.ts"]);
  expect(gitFiles(["VAPID_PRIVATE_KEY", "--", ".", ":(exclude)docs", ":(exclude)e2e"])).toEqual([]);
  expect(gitFiles(["CRON_SECRET", "--", "src", "package.json", "vercel.json"])).toEqual([]);
  expect(gitFiles(["web-push", "--", "src", "package.json", "vercel.json"])).toEqual([]);
  expect(gitFiles(["serviceWorker", "--", "src"])).toEqual(["src/lib/admin/remindersBrowser.ts"]);
  expect(gitFiles(["reminder-worker", "--", "src"])).toEqual(["src/lib/admin/reminders.ts"]);
  expect(
    gitFiles([
      "fetch(",
      "--",
      "src/lib/admin/remindersClient.ts",
      "src/lib/admin/remindersBrowser.ts",
      "src/app/components/admin/ReminderToggle.tsx",
      "src/lib/admin/reminders.ts",
    ]),
  ).toEqual(["src/lib/admin/remindersClient.ts"]);
  expect(gitFiles(["ReminderToggle", "--", "src"])).toEqual(["src/app/components/admin/AdminPanel.tsx", "src/app/components/admin/ReminderToggle.tsx"]);

  const diff = spawnSync("git", ["diff", "--name-only", "HEAD", "--", "package.json", "package-lock.json", "vercel.json", "next.config.ts"], {
    cwd: REPO,
    encoding: "utf8",
  });
  expect(diff.stdout.split("\n").filter((l) => l !== "")).toEqual([]);
  expect(readSource("vercel.json")).not.toContain("crons");

  const files = [
    "src/lib/admin/reminders.ts",
    "src/lib/admin/remindersClient.ts",
    "src/lib/admin/remindersBrowser.ts",
    "src/app/components/admin/ReminderToggle.tsx",
    "src/lib/server/reminderSql.ts",
    "src/lib/server/reminderStore.ts",
    "src/app/api/admin/reminders/route.ts",
  ];
  const forbidden = ["console.", "new Date(", "Date.now", "setTimeout", "setInterval", "localStorage", "sessionStorage", "document.cookie", "rgb(", "hsl(", "oklch(", "lab(", "lch(", "dark:"];
  for (const file of files) {
    const text = readSource(file);
    const modules = [...text.matchAll(/^import\s[^;]*?from\s+"([^"]+)";/gm)].map((m) => m[1]);
    expect(new Set(modules).size, file + " one import per module").toBe(modules.length);
    for (const word of forbidden) {
      if (word === "setTimeout" && file.endsWith("remindersBrowser.ts")) continue;
      expect(text.includes(word), file + " " + word).toBe(false);
    }
    expect(/#[0-9a-fA-F]{3,8}\b/.test(text), file + " hex colour").toBe(false);
  }
  for (const file of ["src/lib/server/reminderStore.ts", "src/lib/server/reminderSql.ts"]) {
    expect(readSource(file).startsWith('import "server-only";'), file).toBe(true);
  }
});

test("E2E-22: the migration and the first-use statements create the same table, with no key, policy or drop", async () => {
  const MIGRATION = "20261209010000_push_subscriptions.sql";
  const migration = readSource("supabase/migrations/" + MIGRATION).toLowerCase();
  const runtime = readSource("src/lib/server/reminderSql.ts").toLowerCase();
  for (const [name, text] of [["migration", migration], ["reminderSql", runtime]] as const) {
    for (const needle of [
      "create table if not exists push_subscriptions",
      "endpoint text primary key",
      "p256dh text not null",
      "auth text not null",
      "created_at timestamptz not null default now()",
      "alter table push_subscriptions enable row level security",
    ]) {
      expect(text.includes(needle), name + " " + needle).toBe(true);
    }
    for (const word of ["references", "foreign key", "create policy", "drop"]) expect(text.includes(word), name + " " + word).toBe(false);
  }
  expect(MIGRATION).toMatch(/^\d{14}_[a-z_]+\.sql$/);
  const list = fs.readdirSync(path.join(REPO, "supabase/migrations")).sort();
  expect(list).toContain(MIGRATION);
  expect(list.indexOf(MIGRATION)).toBeGreaterThan(list.indexOf("20261208110000_task_links.sql"));
});

test("E2E-23: the docs gain the route row, the setting sentence, the storage sentence and the flow lines, and nothing else is edited", async () => {
  const claude = readSource("CLAUDE.md").split("\n");
  const reference = readSource("Reference.md").split("\n");

  const rows = claude.filter((l) => l.startsWith("| `/api/admin/reminders/`"));
  expect(rows).toHaveLength(1);
  for (const word of ["src/app/api/admin/reminders/route.ts", "owner check runs first", "no-store", "409"]) expect(rows[0], word).toContain(word);

  const settings = claude.filter((l) => l.startsWith("**Settings.**"));
  expect(settings).toHaveLength(1);
  expect(settings[0]).toContain("nine settings by name");
  const keyLines = claude.filter((l) => l.includes("VAPID_PUBLIC_KEY"));
  expect(keyLines).toHaveLength(1);
  expect(keyLines[0].startsWith("Reminders read one more")).toBe(true);
  expect(keyLines[0]).toContain("src/lib/server/reminderStore.ts");
  expect(keyLines[0]).toContain("optional");
  expect(keyLines[0]).not.toContain("=");

  const storage = claude.filter((l) => l.startsWith("**Content storage.**"));
  expect(storage).toHaveLength(1);
  const at = storage[0].indexOf("The push subscriptions");
  expect(at).toBeGreaterThan(-1);
  expect(storage[0].indexOf("The push subscriptions", at + 1)).toBe(-1);
  const sentence = storage[0].slice(at);
  for (const word of ["push_subscriptions", "public/reminder-worker.js", "/bright-warm-greenhouse/", "not published", "sends nothing"]) {
    expect(sentence, word).toContain(word);
  }
  expect(sentence).not.toContain("/api/");

  expect(reference.filter((l) => l.startsWith("Reminders: "))).toHaveLength(1);
  for (const file of ["ReminderToggle.tsx", "remindersClient.ts", "remindersBrowser.ts", "reminders.ts"]) {
    expect(reference.filter((l) => l.includes("├── ") && l.includes("src/") && l.includes("/" + file + ")")), file).toHaveLength(1);
  }

  const diff = spawnSync("git", ["diff", "--name-only", "HEAD"], { cwd: REPO, encoding: "utf8" });
  const changed = diff.stdout.split("\n");
  for (const file of ["README.md", ".github/pull_request_template.md", ".claude/repo-profile.md"]) expect(changed, file).not.toContain(file);
});
