import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SEARCH_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const NOTES = "/api/admin/study-notes/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER: Claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const OTHER: Claims = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function readDbFile(): Record<string, unknown> {
  if (!fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function setClock(iso: string): void {
  const content = readDbFile();
  content.taskTimeNow = iso;
  content.taskFinishNow = iso;
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  expect(SEARCH_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  setClock("2026-12-11T02:00:00.000Z");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  fs.mkdirSync(SEARCH_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
  for (const name of ["down", "unset", "received.jsonl"]) fs.rmSync(path.join(SEARCH_DIR, name), { force: true });
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (data !== undefined) {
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
const ownerPost = async (request: APIRequestContext, instruction: string): Promise<Reply> =>
  send(request, await cookieOf(OWNER), "POST", ROUTE, { instruction });
const turnPost = async (request: APIRequestContext, instruction: string, turns: { instruction: string; reply: string }[]): Promise<Reply> =>
  send(request, await cookieOf(OWNER), "POST", ROUTE, { instruction, turns });
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);

const RECEIVED = (): string => path.join(ANSWER_DIR, "received.jsonl");
function received(): { body: { messages: { content: string }[] } & Record<string, unknown> }[] {
  if (!fs.existsSync(RECEIVED())) return [];
  return fs
    .readFileSync(RECEIVED(), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { body: { messages: { content: string }[] } & Record<string, unknown> })
    .filter((entry) => entry.body?.model === "claude-sonnet-5-5");
}

type Note = { title: string; course: string; text: string };
const msg = (reason: string, text: string) => ({ kind: "message", reason, text });
async function seedNote(request: APIRequestContext, note: Note): Promise<void> {
  const r = await ownerSend(request, "POST", NOTES, { note });
  expect(r.status, "seed status").toBe(200);
}
async function listNotes(request: APIRequestContext): Promise<unknown[]> {
  const r = await ownerSend(request, "GET", NOTES);
  return (r.json as { notes: unknown[] }).notes;
}

const TEXT1 = "## Address counts\n\n- A /24 has 256 addresses, 254 usable\n- A /30 has 4 addresses, 2 usable";
const INS1 = "add a note under course Networking: a /24 has 256 addresses, 254 usable; a /30 has 4 addresses, 2 usable";
const REPLY1 = { kind: "note-add", title: "Subnet sizes", course: "Networking", text: TEXT1, leftOut: [] };
const OUTLINE = "## Overview\n\n## Key terms\n\n## Worked examples";
const INS2 = "add a note on subnetting under course Networking";
const REPLY2 = { kind: "note-add", title: "Subnetting overview", course: "Networking", text: OUTLINE, leftOut: [] };
const INS3 = "add a note on subnetting";
const REPLY3 = { ...REPLY2, course: null };
const COURSEQ = 'Which course does this note belong to (your notes use "Databases" and "Networking")?';
const COURSEQ0 = "Which course does this note belong to?";
const S1: Note = { title: "Subnetting basics", course: "Networking", text: "A /24 has 256 addresses, 254 of them usable" };
const S2: Note = { title: "Week 3", course: "Networking", text: "Routing basics for week three" };
const S3: Note = { ...S2, course: "Databases" };
const INS4 = "shorter, and call it Subnetting";
const REPLY4 = { kind: "note-add", title: "Subnetting", course: "Networking", text: "## Overview", leftOut: [] };
const UNCLEAR_N = "The assistant could not prepare a note change from that. Nothing was changed. Try rewording it.";

test.beforeEach(() => reset());

test("E2E-01: a new note's typed figures and suggested heading are proposed with the unsaid parts marked", async ({ request }) => {
  setReply(REPLY1);
  const r = await ownerPost(request, INS1);
  expect(r.status).toBe(200);
  expect(r.headers["x-assistant-turn"]).toBeTruthy();
  expect(r.json).toEqual({
    kind: "note-add",
    proposal: { content: { title: "Subnet sizes", course: "Networking", text: TEXT1 }, duplicate: false, note: null, suggested: ["title", "text"] },
  });
  expect(await listNotes(request)).toEqual([]);
  expect(fs.existsSync(path.join(SEARCH_DIR, "received.jsonl"))).toBe(false);
});

test("E2E-02: an outline with no figure is proposed and marked", async ({ request }) => {
  setReply(REPLY2);
  const r = await ownerPost(request, INS2);
  expect(r.json).toEqual({
    kind: "note-add",
    proposal: { content: { title: "Subnetting overview", course: "Networking", text: OUTLINE }, duplicate: false, note: null, suggested: ["title", "text"] },
  });
  expect((r.json as { proposal: { content: { text: string } } }).proposal.content.text).not.toMatch(/\d/);
  expect(await listNotes(request)).toEqual([]);
});

test("E2E-03: a blank course is asked about, naming the courses in use, and never guessed", async ({ request }) => {
  await seedNote(request, S2);
  await seedNote(request, S3);
  setReply(REPLY3);
  const a = await ownerPost(request, INS3);
  expect(a.json).toEqual(msg("ask", COURSEQ));
  expect(await listNotes(request)).toHaveLength(2);
  setReply(REPLY2);
  const b = await turnPost(request, "Networking", [{ instruction: INS3, reply: JSON.stringify(REPLY3) }]);
  expect(b.status).toBe(200);
  const json = b.json as { kind: string; proposal: { content: unknown; suggested: unknown } };
  expect(json.kind).toBe("note-add");
  expect(json.proposal.content).toEqual({ title: "Subnetting overview", course: "Networking", text: OUTLINE });
  expect(json.proposal.suggested).toEqual(["title", "text"]);
  const calls = received();
  const last = calls[calls.length - 1].body;
  expect(last.messages).toHaveLength(3);
  expect(last.messages[2].content.endsWith("Instruction: Networking")).toBe(true);
  expect(await listNotes(request)).toHaveLength(2);
  reset();
  setReply(REPLY3);
  const c = await ownerPost(request, INS3);
  expect(c.json).toEqual(msg("ask", COURSEQ0));
});

test("E2E-04: an adjusted note marks only what the owner did not say", async ({ request }) => {
  setReply(REPLY2);
  await ownerPost(request, INS2);
  setReply(REPLY4);
  const r = await turnPost(request, INS4, [{ instruction: INS2, reply: JSON.stringify(REPLY2) }]);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "note-add",
    proposal: { content: { title: "Subnetting", course: "Networking", text: "## Overview" }, duplicate: false, note: null, suggested: ["text"] },
  });
  expect(await listNotes(request)).toEqual([]);
});

test("E2E-05: figures, addresses, unsaid words, a wrong course or an emoji are refused", async ({ request }) => {
  const rows: Record<string, unknown>[] = [
    { title: "Subnetting in 5 steps" },
    { text: "## 10 rules" },
    { text: "## Overview\n\nSee https://example.com" },
    { text: "## Overview\n\nSubnets split a network" },
    { course: "Physics" },
    { title: "Subnetting overview \u{1F680}" },
  ];
  for (const [i, o] of rows.entries()) {
    setReply({ ...REPLY2, ...o });
    const r = await ownerPost(request, INS2);
    expect(r.json, "row " + (i + 1)).toEqual(msg("unclear", UNCLEAR_N));
  }
  setReply({ ...REPLY2, text: "## Why masks matter\n\n## Worked examples" });
  const ok = await ownerPost(request, INS2);
  const okJson = ok.json as { kind: string; proposal: { suggested: unknown } };
  expect(okJson.kind).toBe("note-add");
  expect(okJson.proposal.suggested).toEqual(["title", "text"]);

  await seedNote(request, S1);
  const edit = (title: string) => ({ kind: "note-edit", target: "Subnetting basics", targetCourse: null, set: { title }, append: null, leftOut: [] });
  const INSE = "rename Subnetting basics to Basics of subnetting";
  setReply(edit("A brand new name"));
  const bad = await ownerPost(request, INSE);
  expect(bad.json).toEqual(msg("unclear", UNCLEAR_N));
  setReply(edit("Basics of subnetting"));
  const good = await ownerPost(request, INSE);
  expect((good.json as { kind: string }).kind).toBe("note-edit");
  expect(good.text).not.toContain("suggested");
  expect(await listNotes(request)).toHaveLength(1);
});

test("E2E-06: a title over 200 characters is not a card; 200 is", async ({ request }) => {
  setReply({ ...REPLY2, title: "a".repeat(201) });
  const over = await ownerPost(request, INS2);
  expect(over.json).toEqual(msg("unclear", "The note cannot be saved: Enter a title of 200 characters or fewer. Nothing was saved."));
  setReply({ ...REPLY2, title: "a".repeat(200) });
  const ok = await ownerPost(request, INS2);
  const json = ok.json as { kind: string; proposal: { content: { title: string }; suggested: unknown } };
  expect(json.kind).toBe("note-add");
  expect(json.proposal.content.title).toHaveLength(200);
  expect(json.proposal.suggested).toEqual(["title", "text"]);
  expect(await listNotes(request)).toEqual([]);
});

test("E2E-07: [guard] a signed-out or other caller is refused before anything is sent", async ({ request }) => {
  setReply(REPLY1);
  const none = await send(request, null, "POST", ROUTE, { instruction: INS1 });
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: INS1 });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(fs.existsSync(RECEIVED())).toBe(false);
});
