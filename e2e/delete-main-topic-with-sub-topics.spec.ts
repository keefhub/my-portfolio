import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
test.use({ actionTimeout: 15_000 });

// Shares one stand-in database file and one stand-in search directory with the older note specs: never run in parallel with them.

const STAND_IN_PREFIX = "stand-in:";
const DB_URL = process.env.POSTGRES_URL ?? "";
const DB_FILE = DB_URL.startsWith(STAND_IN_PREFIX) ? DB_URL.slice(STAND_IN_PREFIX.length) : "";
const SEARCH_SETTING = process.env.DEEPINFRA_API_KEY ?? "";
const SEARCH_DIR = SEARCH_SETTING.startsWith(STAND_IN_PREFIX) ? SEARCH_SETTING.slice(STAND_IN_PREFIX.length) : "";

const NOTES = "/api/admin/study-notes/";
const SEARCH = "/api/admin/study-notes/searching/";
const HISTORY = "/api/admin/history/study-notes/";
const UNKNOWN = "99999999-9999-4999-8999-999999999999";

type NoteContent = { title: string; course: string; text: string };
const NETWORKING: NoteContent = { title: "Networking", course: "CS101", text: "Networks connect machines." };
const TCP: NoteContent = { title: "TCP", course: "CS101", text: "Segments carry ports." };
const DNS: NoteContent = { title: "DNS", course: "CS101", text: "Names map to addresses." };
const UDP: NoteContent = { title: "UDP", course: "CS101", text: "Datagrams are unordered." };
const DATABASES: NoteContent = { title: "Databases", course: "DB201", text: "Tables hold rows." };

const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
async function cookieFor(email: string, sub: string): Promise<string> {
  const token = await encode({
    token: { sub, email, name: "Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieFor(setting("ADMIN_EMAIL"), "owner-1");
const otherCookie = (): Promise<string> => cookieFor("mallory@example.test", "other-1");

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
  expect(SEARCH_DIR, "stand-in search directory").not.toBe("");
  fs.rmSync(SEARCH_DIR, { recursive: true, force: true });
  fs.mkdirSync(SEARCH_DIR, { recursive: true });
}

type Sent = { status: number; json: unknown };
async function send(request: APIRequestContext, method: string, url: string, cookie: string | null, data?: unknown): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, { method, headers, data: data === undefined ? undefined : JSON.stringify(data), maxRedirects: 0 });
  let json: unknown = null;
  try {
    json = JSON.parse(await res.text());
  } catch {
    json = null;
  }
  return { status: res.status(), json };
}
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Sent> =>
  send(request, method, url, await ownerCookie(), data);

async function create(request: APIRequestContext, note: NoteContent, parentId?: string | null): Promise<string> {
  const res = await ownerSend(request, "POST", NOTES, parentId === undefined ? { note } : { note, parentId });
  expect(res.status, "create status").toBe(200);
  return (res.json as { id: string }).id;
}

async function versionCount(request: APIRequestContext, id: string): Promise<number> {
  const res = await ownerSend(request, "GET", HISTORY + "?id=" + id);
  return res.status === 200 ? (res.json as { versions: unknown[] }).versions.length : 0;
}

async function searchableIds(request: APIRequestContext): Promise<string[]> {
  const res = await ownerSend(request, "GET", SEARCH);
  expect(res.status, "states status").toBe(200);
  return (res.json as { states: { id: string }[] }).states.map((s) => s.id);
}

test("E2E-02: the owner confirms deleting a main topic that holds sub topics", async ({ request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const dns = await create(request, DNS, main);
  const udp = await create(request, UDP, main);
  const db = await create(request, DATABASES);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + tcp, { note: { ...TCP, text: "Segments carry ports and flags." } })).status).toBe(200);
  expect(await versionCount(request, tcp)).toBe(2);
  expect(await versionCount(request, db)).toBe(1);
  expect((await ownerSend(request, "POST", SEARCH + "?id=" + main)).status).toBe(200);
  expect((await ownerSend(request, "POST", SEARCH + "?id=" + tcp)).status).toBe(200);
  expect(await searchableIds(request)).toEqual(expect.arrayContaining([main, tcp]));

  const del = await ownerSend(request, "DELETE", NOTES + "?id=" + main + "&subTopics=3");
  expect(del.status).toBe(200);
  expect(del.json).toEqual({ deleted: true });

  for (const id of [main, tcp, dns, udp]) {
    expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status, "note gone").toBe(404);
    expect(await versionCount(request, id), "versions gone").toBe(0);
  }
  const states = await searchableIds(request);
  expect(states).not.toContain(main);
  expect(states).not.toContain(tcp);
  expect((await ownerSend(request, "GET", NOTES + "?id=" + db)).status).toBe(200);
  expect(await versionCount(request, db)).toBe(1);
});

test("E2E-05 [guard]: the owner deletes a single sub topic and its main topic stays", async ({ request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const dns = await create(request, DNS, main);
  expect((await ownerSend(request, "PUT", NOTES + "?id=" + main, { note: { ...NETWORKING, text: "Networks connect many machines." } })).status).toBe(200);
  expect(await versionCount(request, main)).toBe(2);

  expect((await ownerSend(request, "DELETE", NOTES + "?id=" + tcp)).status).toBe(200);

  const mainRead = await ownerSend(request, "GET", NOTES + "?id=" + main);
  expect(mainRead.status).toBe(200);
  expect((mainRead.json as { note: { parentId: string | null } }).note.parentId).toBeNull();
  const dnsRead = await ownerSend(request, "GET", NOTES + "?id=" + dns);
  expect(dnsRead.status).toBe(200);
  expect((dnsRead.json as { note: { parentId: string | null } }).note.parentId).toBe(main);
  expect(await versionCount(request, main)).toBe(2);
});

test("E2E-09: another sub topic was added after the delete question was shown", async ({ request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const ids = [main, tcp, await create(request, DNS, main), await create(request, UDP, main), await create(request, { ...TCP, title: "ICMP" }, main)];
  const del = (query: string): Promise<Sent> => ownerSend(request, "DELETE", NOTES + "?id=" + query);
  const allRead = async (): Promise<void> => {
    for (const id of ids) expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status, "still there").toBe(200);
  };

  for (const q of [main + "&subTopics=3", main, tcp + "&subTopics=2"]) {
    const res = await del(q);
    expect(res.status, q).toBe(409);
    expect(res.json).toEqual({ error: "sub-topics-changed" });
  }
  for (const bad of ["", "abc", "-1", "1.5", "051", "51"]) {
    const res = await del(main + "&subTopics=" + bad);
    expect(res.status, "subTopics=" + bad).toBe(400);
    expect(res.json).toEqual({ error: "invalid" });
  }
  const missing = await del(UNKNOWN + "&subTopics=2");
  expect(missing.status).toBe(404);
  expect(missing.json).toEqual({ error: "not-found" });
  await allRead();

  expect((await del(main + "&subTopics=4")).status).toBe(200);
  for (const id of ids) expect((await ownerSend(request, "GET", NOTES + "?id=" + id)).status).toBe(404);
});

test("E2E-11 [guard]: someone who is not the owner tries to delete a main topic", async ({ request }) => {
  dbReset();
  const main = await create(request, NETWORKING);
  const tcp = await create(request, TCP, main);
  const url = NOTES + "?id=" + main + "&subTopics=1";
  expect((await send(request, "DELETE", url, null)).status).toBe(401);
  expect((await send(request, "DELETE", url, await otherCookie())).status).toBe(403);
  expect((await ownerSend(request, "GET", NOTES + "?id=" + main)).status).toBe(200);
  expect((await ownerSend(request, "GET", NOTES + "?id=" + tcp)).status).toBe(200);
});
