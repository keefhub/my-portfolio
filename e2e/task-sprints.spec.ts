import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const SPRINTS = "/api/admin/tasks/sprints/";
const CHECK = "/api/admin/tasks/checklist/";
const GONE = "99999999-9999-4999-8999-999999999999";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
const fileText = (): string => (fs.existsSync(DB_FILE) ? fs.readFileSync(DB_FILE, "utf8") : "");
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
const dbMark = (): void => dbSetFlag("tasksUnreachable");
const dbUnmark = (): void => dbUnsetFlag("tasksUnreachable");

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("tasksUnreachable");
    dbUnsetFlag("taskFinishNow");
  }
});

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

type Sprint = { id: string; name: string; startDate: string; endDate: string };
const postSprint = (request: APIRequestContext, owner: string, name: string, startDate: string, endDate: string): Promise<Reply> =>
  send(request, owner, "POST", SPRINTS, { name, startDate, endDate });
const sprintOf = (reply: Reply): Sprint => (reply.json as { sprint: Sprint }).sprint;

const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const listOf = (key: string): unknown[] => (readDbFile()[key] as unknown[] | undefined) ?? [];
const namesOf = (reply: Reply): string[] => (reply.json as { sprints: Sprint[] }).sprints.map((s) => s.name);

test("E2E-01: only the owner reads sprints, the owner check comes first, and the list is read safely", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();

  // (1)
  const before = fileText();
  const probes: [string, string, unknown?][] = [
    ["GET", SPRINTS],
    ["POST", SPRINTS, { name: "Secret Sprint", startDate: "2026-12-14", endDate: "2026-12-27" }],
    ["DELETE", SPRINTS + "?id=" + GONE],
  ];
  const texts: string[] = [];
  for (const [method, url, data] of probes) {
    const anon = await send(request, null, method, url, data);
    expect([anon.status, anon.json]).toEqual([401, { error: "not-signed-in" }]);
    texts.push(anon.text);
    const intruder = await send(request, other, method, url, data);
    expect([intruder.status, intruder.json]).toEqual([403, { error: "not-allowed" }]);
    texts.push(intruder.text);
  }
  for (const text of texts) {
    expect(text).not.toContain("Sprint");
    expect(text).not.toContain("taskId");
  }
  expect(fileText()).toBe(before);

  // (2)
  const empty = await send(request, owner, "GET", SPRINTS);
  expect(empty.status).toBe(200);
  expect(empty.text).toBe('{"sprints":[],"links":[]}');
  expect(empty.headers["cache-control"]).toContain("no-store");

  // (3)
  writeDbFile({
    task_sprints: [
      { id: S1, name: "Sprint 1", key: "sprint 1", startDate: "2026-12-14", endDate: "2026-12-27" },
      "not an object",
      { id: 5, name: "Bad id", startDate: "2026-01-01", endDate: "2026-01-02" },
      { id: "33333333-3333-4333-8333-333333333333", name: "Bad day", startDate: "2026-02-31", endDate: "2026-03-02" },
      { id: S2, name: "Sprint 2", startDate: "2026-12-28", endDate: "2026-12-28" },
    ],
    task_sprint_links: [
      { taskId: "t1", sprintId: S1 },
      { taskId: "t2", sprintId: "99999999-9999-4999-8999-999999999999" },
      "bad",
      { taskId: 3, sprintId: S1 },
    ],
  });
  const stored = await send(request, owner, "GET", SPRINTS);
  expect(stored.status).toBe(200);
  expect((stored.json as { sprints: unknown }).sprints).toEqual([
    { id: S2, name: "Sprint 2", startDate: "2026-12-28", endDate: "2026-12-28" },
    { id: S1, name: "Sprint 1", startDate: "2026-12-14", endDate: "2026-12-27" },
  ]);
  expect((stored.json as { links: unknown }).links).toEqual([{ taskId: "t1", sprintId: S1 }]);

  // (4)
  dbMark();
  const down = await send(request, owner, "GET", SPRINTS);
  expect([down.status, down.json]).toEqual([503, { error: "unavailable" }]);
  expect(down.text).not.toContain("ECONNREFUSED");
  expect(down.text).not.toContain("password");
  const check = await send(request, owner, "GET", CHECK);
  expect(check.status).toBe(200);
  dbUnmark();
  const back = await send(request, owner, "GET", SPRINTS);
  expect(back.status).toBe(200);

  // (5)
  const source = readSource("src/app/api/admin/tasks/sprints/route.ts");
  const names = [...source.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((m) => m[1]).sort();
  expect(names).toEqual(["DELETE", "GET", "POST", "dynamic"]);
  expect(source.indexOf("refusal(")).not.toBe(-1);
  expect(source.indexOf("service.")).not.toBe(-1);
  expect(source.indexOf("refusal(")).toBeLessThan(source.indexOf("service."));
});

test("E2E-02: the owner adds sprints, they list newest start first and are stored in creation order", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const A = await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27");
  const B = await postSprint(request, owner, "  Sprint 2  ", "2026-12-28", "2026-12-28");
  const longName = "N".repeat(100);
  const N = await postSprint(request, owner, longName, "2025-01-01", "2025-01-31");
  const C = await postSprint(request, owner, "Overlap", "2026-12-20", "2026-12-30");
  const D = await postSprint(request, owner, "Tie B", "2026-12-14", "2026-12-14");

  const posted: [Reply, string, string, string][] = [
    [A, "Sprint 1", "2026-12-14", "2026-12-27"],
    [B, "Sprint 2", "2026-12-28", "2026-12-28"],
    [N, longName, "2025-01-01", "2025-01-31"],
    [C, "Overlap", "2026-12-20", "2026-12-30"],
    [D, "Tie B", "2026-12-14", "2026-12-14"],
  ];
  for (const [reply, name, startDate, endDate] of posted) {
    expect(reply.status).toBe(200);
    const sprint = sprintOf(reply);
    expect(Object.keys(sprint).sort()).toEqual(["endDate", "id", "name", "startDate"]);
    expect(sprint.id).toMatch(UUID);
    expect(sprint.name).toBe(name);
    expect(sprint.startDate).toBe(startDate);
    expect(sprint.endDate).toBe(endDate);
  }
  expect(sprintOf(B).name).toBe("Sprint 2");
  expect(sprintOf(N).name).toHaveLength(100);

  const list = await send(request, owner, "GET", SPRINTS);
  expect(list.status).toBe(200);
  expect(namesOf(list)).toEqual(["Sprint 2", "Overlap", "Sprint 1", "Tie B", longName]);
  expect((list.json as { links: unknown }).links).toEqual([]);
  for (const sprint of (list.json as { sprints: Sprint[] }).sprints) {
    expect(Object.keys(sprint).sort()).toEqual(["endDate", "id", "name", "startDate"]);
  }

  const storedList = listOf("task_sprints") as { name: string; key: string }[];
  expect(storedList.map((s) => s.name)).toEqual(["Sprint 1", "Sprint 2", longName, "Overlap", "Tie B"]);
  for (const s of storedList) expect(s.key).toBe(s.name.trim().toLowerCase());
});

test("E2E-03: a bad sprint is refused with its own problem and nothing is stored", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27");
  const before = (await send(request, owner, "GET", SPRINTS)).text;
  const days = { startDate: "2026-12-14", endDate: "2026-12-27" };
  const rows: [unknown, number, string][] = [
    [{ name: "   ", ...days }, 400, "name-required"],
    [{ name: "N".repeat(101), ...days }, 400, "name-too-long"],
    [{ name: "sprint 1", ...days }, 409, "duplicate"],
    [{ name: "  SPRINT 1  ", ...days }, 409, "duplicate"],
    [{ name: "A", startDate: "", endDate: "2026-12-27" }, 400, "start-required"],
    [{ name: "A", startDate: "2026-02-31", endDate: "2026-12-27" }, 400, "start-invalid"],
    [{ name: "A", startDate: "31 Feb 2026", endDate: "2026-12-27" }, 400, "start-invalid"],
    [{ name: "A", startDate: "2026-13-01", endDate: "2026-12-27" }, 400, "start-invalid"],
    [{ name: "A", startDate: "2026-12-14", endDate: "" }, 400, "end-required"],
    [{ name: "A", startDate: "2026-12-14", endDate: "2026-02-30" }, 400, "end-invalid"],
    [{ name: "A", startDate: "2026-12-14", endDate: "2026-12-13" }, 400, "end-before-start"],
    [{ name: "A\u0000B", ...days }, 400, "name-bad-character"],
    [{ name: "", startDate: "", endDate: "" }, 400, "name-required"],
    [{ name: "A", startDate: "2026-12-14" }, 400, "invalid"],
    [{ name: "A", ...days, colour: "red" }, 400, "invalid"],
    [{ name: 5, ...days }, 400, "invalid"],
    [{ name: "A", startDate: null, endDate: "2026-12-27" }, 400, "invalid"],
    [["A"], 400, "invalid"],
  ];
  for (const [body, status, error] of rows) {
    const reply = await send(request, owner, "POST", SPRINTS, body);
    expect([JSON.stringify(body), reply.status, reply.json]).toEqual([JSON.stringify(body), status, { error }]);
  }
  const raw = await send(request, owner, "POST", SPRINTS, undefined, "not json");
  expect([raw.status, raw.json]).toEqual([400, { error: "invalid" }]);

  const after = await send(request, owner, "GET", SPRINTS);
  expect(after.text).toBe(before);
  expect(namesOf(after)).toEqual(["Sprint 1"]);
  expect(listOf("task_sprints")).toHaveLength(1);
});

test("E2E-04: the owner deletes a sprint, a missing or bad id is refused and the name is free again", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const A = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  await postSprint(request, owner, "Sprint 2", "2026-12-28", "2027-01-10");

  // (1)
  const first = await send(request, owner, "DELETE", SPRINTS + "?id=" + A.id);
  expect([first.status, first.json]).toEqual([200, { deleted: true }]);
  const list = await send(request, owner, "GET", SPRINTS);
  expect(namesOf(list)).toEqual(["Sprint 2"]);
  const stored = listOf("task_sprints") as { id: string }[];
  expect(stored).toHaveLength(1);
  expect(stored.some((s) => s.id === A.id)).toBe(false);

  // (2)
  const again = await send(request, owner, "DELETE", SPRINTS + "?id=" + A.id);
  expect([again.status, again.json]).toEqual([404, { error: "not-found" }]);

  // (3)
  const noId = await send(request, owner, "DELETE", SPRINTS);
  expect([noId.status, noId.json]).toEqual([400, { error: "invalid" }]);
  const badId = await send(request, owner, "DELETE", SPRINTS + "?id=not-an-id");
  expect([badId.status, badId.json]).toEqual([400, { error: "invalid" }]);
  const gone = await send(request, owner, "DELETE", SPRINTS + "?id=" + GONE);
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);
  expect(namesOf(await send(request, owner, "GET", SPRINTS))).toEqual(["Sprint 2"]);

  // (4)
  const reuse = await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27");
  expect(reuse.status).toBe(200);
});
