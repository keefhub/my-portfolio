import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const PROFILE = "/api/admin/profile/";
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
  fs.rmSync(DB_FILE, { force: true });
  setClock("2026-12-11T02:00:00.000Z");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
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
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);

const RECEIVED = (): string => path.join(ANSWER_DIR, "received.jsonl");
function received(): { body: Record<string, unknown> }[] {
  if (!fs.existsSync(RECEIVED())) return [];
  return fs
    .readFileSync(RECEIVED(), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { body: Record<string, unknown> })
    .filter((entry) => entry.body?.model === "claude-sonnet-5-5");
}

type Profile = { name: string; headline: string; about: string[]; photo: string; email: string; resumeLink: string; socialLinks: { label: string; url: string }[] };
const PR1: Profile = {
  name: "Keith Lim",
  headline: "Software Engineer",
  about: ["I build web apps."],
  photo: "/me.png",
  email: "keith@example.com",
  resumeLink: "/resume.pdf",
  socialLinks: [{ label: "GitHub", url: "https://github.com/keith" }],
};
const NOPROFILE = "There is no saved profile to change, and the assistant cannot create one. Open the Profile section. Nothing was changed.";
const IH = "make my headline stronger";
const RH = { kind: "profile-edit", set: { headline: "Engineer who ships careful, reliable software" }, leftOut: [] };
const IL = "add my LinkedIn to my profile";
const RL = { kind: "profile-edit", set: { social: [{ label: "LinkedIn", url: null }] }, leftOut: [] };
const RL2 = { kind: "profile-edit", set: { social: [{ label: "LinkedIn", url: "https://www.linkedin.com/in/keith-lim" }] }, leftOut: [] };
const UL = "https://www.linkedin.com/in/keith-lim";
const IP = "write a post about what I check before a release";
const UNCLEAR_R = { kind: "message", reason: "unclear", text: "The assistant could not prepare a profile change from that. Nothing was changed. Try rewording it." };

async function seedProfile(request: APIRequestContext, content: unknown): Promise<void> {
  const r = await ownerSend(request, "PUT", PROFILE, content);
  expect(r.status).toBe(200);
}
const profileOf = async (request: APIRequestContext): Promise<unknown> => (await ownerSend(request, "GET", PROFILE)).json;
async function ask(request: APIRequestContext, instruction: string, reply: unknown): Promise<Reply> {
  setReply(reply);
  const r = await ownerPost(request, instruction);
  expect(r.status, instruction).toBe(200);
  return r;
}
const editReply = (set: unknown, leftOut: string[] = []) => ({ kind: "profile-edit", set, leftOut });
type Suggested = { edit: { suggested: string[] } };

test.beforeEach(() => reset());

test("E2E-01: a headline the owner did not write comes back as a marked proposal", async ({ request }) => {
  await seedProfile(request, PR1);
  setReply(RH);
  const r = await ownerPost(request, IH);
  expect(r.status).toBe(200);
  expect(r.headers["x-assistant-turn"]).toBeTruthy();
  expect(r.json).toEqual({
    kind: "profile-edit",
    edit: { before: PR1, after: { ...PR1, headline: "Engineer who ships careful, reliable software" }, note: null, suggested: ["headline"] },
  });
  expect(await profileOf(request)).toEqual({ profile: PR1 });
});

test("E2E-02: a missing address is asked about, and the typed answer is not marked", async ({ request }) => {
  await seedProfile(request, PR1);
  const a = await ask(request, IL, RL);
  expect(a.json).toEqual({ kind: "message", reason: "ask", text: "What is the LinkedIn address of this profile?" });
  expect(await profileOf(request)).toEqual({ profile: PR1 });
  setReply(RL2);
  const b = await send(request, await cookieOf(OWNER), "POST", ROUTE, { instruction: UL, turns: [{ instruction: IL, reply: JSON.stringify(RL) }] });
  expect(b.status).toBe(200);
  const json = b.json as { kind: string; edit: { after: Profile } };
  expect(json.kind).toBe("profile-edit");
  expect(json.edit.after.socialLinks).toEqual([
    { label: "GitHub", url: "https://github.com/keith" },
    { label: "LinkedIn", url: "https://www.linkedin.com/in/keith-lim" },
  ]);
  expect(b.text).not.toContain("suggested");
  const calls = received();
  const last = calls[calls.length - 1].body as { messages: { content: string }[] };
  expect(last.messages).toHaveLength(3);
  expect(last.messages[2].content.endsWith("Instruction: " + UL)).toBe(true);
  expect(await profileOf(request)).toEqual({ profile: PR1 });
});

test("E2E-03: a name, email, resume link or address named with null is asked about", async ({ request }) => {
  await seedProfile(request, PR1);
  const rows: [string, unknown, string][] = [
    ["change my email", { email: null }, "What is the email address of this profile?"],
    ["change my resume link", { resumeLink: null }, "What is the resume link of this profile?"],
    ["change my name", { name: null }, "What is the name of this profile?"],
    [
      "add my LinkedIn and Twitter to my profile",
      { social: [{ label: "LinkedIn", url: null }, { label: "Twitter", url: null }] },
      "What are the LinkedIn address and Twitter address of this profile?",
    ],
  ];
  for (const [instruction, set, text] of rows) {
    const r = await ask(request, instruction, editReply(set));
    expect(r.json, instruction).toEqual({ kind: "message", reason: "ask", text });
  }
  expect(await profileOf(request)).toEqual({ profile: PR1 });
  reset();
  const e = await ask(request, IL, RL);
  expect(e.json).toEqual({ kind: "message", reason: "not-found", text: NOPROFILE });
});

test("E2E-04: only the headline and about words the owner did not type are marked", async ({ request }) => {
  await seedProfile(request, PR1);
  const a = await ask(request, "change my headline to Full-Stack Engineer", editReply({ headline: "Full-Stack Engineer" }));
  expect((a.json as { kind: string }).kind).toBe("profile-edit");
  expect(a.text).not.toContain("suggested");
  const b = await ask(request, "write a short about paragraph for my profile", editReply({ addAbout: ["I build and test web apps with care."] }));
  expect((b.json as Suggested).edit.suggested).toEqual(["about"]);
  const c = await ask(
    request,
    "add two about paragraphs: I test web apps. And I write about it.",
    editReply({ addAbout: ["I test web apps.", "Something I did not say."] }),
  );
  expect((c.json as Suggested).edit.suggested).toEqual(["about"]);
  const d = await ask(request, IH, editReply({ headline: "Engineer who ships careful, reliable software", addAbout: ["I build and test web apps with care."] }));
  expect((d.json as Suggested).edit.suggested).toEqual(["headline", "about"]);
  expect(await profileOf(request)).toEqual({ profile: PR1 });
});

test("E2E-05 [guard]: a figure, a link or a value nobody typed is refused", async ({ request }) => {
  await seedProfile(request, PR1);
  const rows: [string, unknown][] = [
    [IH, editReply({ headline: "Engineer with 10 years of experience" })],
    [IH, editReply({ headline: "See https://example.com" })],
    ["write a short about paragraph for my profile", editReply({ addAbout: ["I have shipped for 12 years."] })],
    ["write a short about paragraph for my profile", editReply({ addAbout: ["Read https://example.com/me"] })],
    ["change my name", editReply({ name: "Keith Tan" })],
    ["change my email", editReply({ email: "keith@example.org" })],
    [IH, editReply({ headline: "Careful Engineer 🚀" })],
  ];
  for (const [instruction, reply] of rows) {
    const r = await ask(request, instruction, reply);
    expect(r.json, JSON.stringify(reply)).toEqual(UNCLEAR_R);
  }
  const c = await ask(request, IH, editReply({ headline: "   " }));
  expect(c.json).toEqual({ kind: "message", reason: "rule", text: "The headline cannot be empty. Nothing was changed." });
  expect(await profileOf(request)).toEqual({ profile: PR1 });
});

test("E2E-06 [guard]: only the instruction and the date reach the model", async ({ request }) => {
  await seedProfile(request, PR1);
  expect((await ownerSend(request, "GET", "/api/admin/tasks/columns/")).status).toBe(200);
  setReply(RH);
  await ownerPost(request, IH);
  const got = received();
  expect(got).toHaveLength(1);
  const body = got[0].body as { messages: { content: string }[] };
  expect(body.messages[0].content).toBe(
    "Today (Singapore): Friday 2026-12-11\nBoard tags: none\nColumns: To do, In progress, Done\nSprints: none\nRecent tasks: none\n\nInstruction: make my headline stronger",
  );
  const text = JSON.stringify(got[0].body);
  for (const secret of ["Software Engineer", "I build web apps.", "keith@example.com", "github.com/keith", "/resume.pdf", "/me.png", ANSWER_DIR]) {
    expect(text, secret).not.toContain(secret);
  }
});

test("E2E-07 [guard]: the owner check runs before the model is called", async ({ request }) => {
  setReply(RH);
  for (const instruction of [IH, IP]) {
    const r = await send(request, null, "POST", ROUTE, { instruction });
    expect(r.status).toBe(401);
    expect(r.json).toEqual({ error: "not-signed-in" });
  }
  for (const instruction of [IH, IP]) {
    const r = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction });
    expect(r.status).toBe(403);
    expect(r.json).toEqual({ error: "not-allowed" });
  }
  expect(fs.existsSync(RECEIVED())).toBe(false);
});
