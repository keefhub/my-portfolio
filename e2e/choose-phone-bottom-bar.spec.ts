import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/bottom-bar/";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const cookieOf = async (claims: Claims): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(claims));
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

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

const codeOf = (reply: Reply): unknown => (reply.json as { error?: unknown } | null)?.error;

test("E2E-01: the owner reads null at first, replaces the whole choice on each save, and every reply is no-store", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const put = (sections: unknown): Promise<Reply> => send(request, owner, "PUT", API, { sections });
  const get = (): Promise<Reply> => send(request, owner, "GET", API);
  const noStore = (r: Reply): void => expect(r.headers["cache-control"] ?? "").toContain("no-store");

  const first = await get();
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ sections: null });
  noStore(first);

  const one = await put(["tasks"]);
  expect(one.status).toBe(200);
  expect(one.json).toEqual({ sections: ["tasks"] });
  noStore(one);

  const four = ["subscriptions", "overview", "tasks", "images"];
  const two = await put(four);
  expect(two.status).toBe(200);
  expect(two.json).toEqual({ sections: four });
  noStore(two);
  const g1 = await get();
  expect(g1.json).toEqual({ sections: four });
  noStore(g1);

  const three = await put(["profile"]);
  expect(three.status).toBe(200);
  expect(three.json).toEqual({ sections: ["profile"] });
  noStore(three);
  const g2 = await get();
  expect(g2.json).toEqual({ sections: ["profile"] });
  noStore(g2);
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["profile"] }]);

  const ids = ["overview", "profile", "experience", "projects", "certifications", "tech-stack", "blog-posts", "images", "knowledge-base", "tasks", "subscriptions"];
  for (const id of ids) {
    const r = await put([id]);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ sections: [id] });
    noStore(r);
  }
  expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: ["subscriptions"] }]);
});

test("E2E-02: every bad choice is refused with one code and the saved choice is untouched", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const seeded = await send(request, owner, "PUT", API, { sections: ["tasks", "subscriptions"] });
  expect(seeded.status).toBe(200);
  const SAVED = ["tasks", "subscriptions"];

  const bad: Array<[unknown, string | undefined, string]> = [
    [{ sections: [] }, undefined, "bar-empty"],
    [{ sections: ["overview", "profile", "blog-posts", "images", "tasks"] }, undefined, "bar-too-many"],
    [{ sections: ["nope"] }, undefined, "invalid"],
    [{ sections: ["tasks", "tasks"] }, undefined, "invalid"],
    [{ sections: ["tasks", 5] }, undefined, "invalid"],
    [{ sections: ["Tasks"] }, undefined, "invalid"],
    [{ sections: ["menu"] }, undefined, "invalid"],
    [{ sections: ["a", "b", "c", "d", "e"] }, undefined, "invalid"],
    [{ sections: "tasks" }, undefined, "invalid"],
    [{ sections: null }, undefined, "invalid"],
    [{}, undefined, "invalid"],
    [{ sections: ["tasks"], extra: 1 }, undefined, "invalid"],
    [[], undefined, "invalid"],
    [undefined, "not json", "invalid"],
  ];
  for (const [data, raw, code] of bad) {
    const r = await send(request, owner, "PUT", API, data, raw);
    expect([r.status, codeOf(r)]).toEqual([400, code]);
    const g = await send(request, owner, "GET", API);
    expect(g.json).toEqual({ sections: SAVED });
    expect(readDbFile()["admin_bottom_bar"]).toEqual([{ sections: SAVED }]);
  }

  for (const method of ["POST", "DELETE", "PATCH"]) {
    const r = await send(request, owner, method, API, { sections: ["tasks"] });
    expect(r.status).toBe(405);
    const g = await send(request, owner, "GET", API);
    expect(g.json).toEqual({ sections: SAVED });
  }
});

test("E2E-03: a stored value is cleaned on read: unknown and repeated ids dropped, cut to 4, nothing usable is null", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const stored: Array<[unknown, unknown]> = [
    [{ sections: ["tasks", "gone-section", "subscriptions", "tasks"] }, ["tasks", "subscriptions"]],
    [{ sections: ["overview", "profile", "experience", "projects", "certifications", "tech-stack"] }, ["overview", "profile", "experience", "projects"]],
    [{ sections: ["gone-section"] }, null],
    [{ sections: "tasks" }, null],
    [{}, null],
    [{ sections: [] }, null],
  ];
  let last: unknown = null;
  for (const [row, expected] of stored) {
    writeDbFile({ admin_bottom_bar: [row] });
    last = row;
    const g = await send(request, owner, "GET", API);
    expect(g.status).toBe(200);
    expect(g.json).toEqual({ sections: expected });
  }
  writeDbFile({ admin_bottom_bar: [last] });
  const p = await send(request, owner, "PUT", API, { sections: ["images"] });
  expect(p.status).toBe(200);
  expect(p.json).toEqual({ sections: ["images"] });
  const g = await send(request, owner, "GET", API);
  expect(g.json).toEqual({ sections: ["images"] });
});

test("E2E-04: only the owner reads or saves the choice; others are refused and the public pages never mention it", async ({ request }) => {
  dbReset();
  const none = { name: "no cookie", cookie: null as string | null, status: 401, code: "not-signed-in" };
  const other = { name: "other account", cookie: await otherCookie(), status: 403, code: "not-allowed" };
  const refuse = async (): Promise<void> => {
    for (const who of [none, other]) {
      for (const method of ["GET", "PUT"]) {
        const r = await send(request, who.cookie, method, API, method === "PUT" ? { sections: ["images"] } : undefined);
        expect([who.name, method, r.status]).toEqual([who.name, method, who.status]);
        expect(r.json).toEqual({ error: who.code });
      }
    }
  };
  await refuse();
  expect(readDbFile()).not.toHaveProperty("admin_bottom_bar");

  const owner = await ownerCookie();
  const saved = await send(request, owner, "PUT", API, { sections: ["tasks"] });
  expect(saved.status).toBe(200);
  await refuse();
  const g = await send(request, owner, "GET", API);
  expect(g.json).toEqual({ sections: ["tasks"] });

  for (const url of ["/", "/blog/"]) {
    const page = await send(request, null, "GET", url);
    expect(page.status).toBe(200);
    for (const word of ["bottom-bar", "Customize bottom bar", "admin_bottom_bar"]) {
      expect(page.text).not.toContain(word);
    }
  }
});
