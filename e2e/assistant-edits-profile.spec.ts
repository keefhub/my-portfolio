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
const HEAD1 = "change my headline to Full-Stack Engineer";
const HEADREPLY = { kind: "profile-edit", set: { headline: "Full-Stack Engineer" }, leftOut: [] };
const HEADAFTER: Profile = { ...PR1, headline: "Full-Stack Engineer" };
const UNCLEAR = "The assistant could not prepare a profile change from that. Nothing was changed. Try rewording it.";
const PHOTO = "The assistant cannot change the profile photo. Choose it in the Profile section. Nothing was changed.";
const DELPROF = "The assistant cannot delete the profile. Use the Profile section. Nothing was changed.";
const NOPROFILE = "There is no saved profile to change, and the assistant cannot create one. Open the Profile section. Nothing was changed.";
const NOTHING = "That would not change the profile. Nothing was changed.";
const CANNOT =
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, and change the profile.";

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
const message = (reason: string, text: string) => ({ kind: "message", reason, text });

test.beforeEach(() => reset());

test("E2E-01 [guard]: the owner check runs before the model is called", async ({ request }) => {
  await seedProfile(request, PR1);
  setReply(HEADREPLY);
  const none = await send(request, null, "POST", ROUTE, { instruction: HEAD1 });
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: HEAD1 });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(received()).toHaveLength(0);
});

test("E2E-02: a headline change comes back as a read-only profile proposal", async ({ request }) => {
  await seedProfile(request, PR1);
  setReply(HEADREPLY);
  const r = await ownerPost(request, HEAD1);
  expect(r.status).toBe(200);
  expect(r.headers["cache-control"]).toContain("no-store");
  expect(r.json).toEqual({ kind: "profile-edit", edit: { before: PR1, after: HEADAFTER, note: null } });
  expect((r.json as { edit: { after: Profile } }).edit.after.photo).toBe("/me.png");
  expect(await profileOf(request)).toEqual({ profile: PR1 });
});

test("E2E-03 [guard]: only the instruction and the date are sent to the model, never the profile", async ({ request }) => {
  await seedProfile(request, { ...PR1, name: "Quentin Zeppelin" });
  setReply(HEADREPLY);
  await ownerPost(request, HEAD1);
  const got = received();
  expect(got).toHaveLength(1);
  const text = JSON.stringify(got[0].body);
  expect(text).toContain("change my headline to Full-Stack Engineer");
  expect(text).toContain("2026-12-11");
  for (const secret of ["Quentin Zeppelin", "keith@example.com", "github.com/keith", "I build web apps.", "/me.png", "/resume.pdf"]) {
    expect(text, secret).not.toContain(secret);
  }
});

test("E2E-04: photo, delete and a photo set are never applied", async ({ request }) => {
  await seedProfile(request, PR1);
  const r1 = await ask(request, "use the picture from my last upload as my profile photo", { kind: "profile-photo" });
  expect(r1.json).toEqual(message("cannot", PHOTO));
  const r2 = await ask(request, "delete my profile", { kind: "profile-delete" });
  expect(r2.json).toEqual(message("cannot", DELPROF));
  const r3 = await ask(request, "set my photo to /x.png", editReply({ photo: "/x.png" }));
  expect(r3.json).toEqual(message("unclear", UNCLEAR));
  expect(await profileOf(request)).toEqual({ profile: PR1 });
  fs.rmSync(DB_FILE, { force: true });
  const r4 = await ask(request, "use the picture from my last upload as my profile photo", { kind: "profile-photo" });
  expect(r4.json).toEqual(message("cannot", PHOTO));
  expect(await profileOf(request)).toEqual({ profile: null });
});

test("E2E-05: a result the Profile section would refuse is a rule message", async ({ request }) => {
  const rows: [string, unknown, string][] = [
    ["change my email to keith at example", { email: "keith at example" }, "The email is not a valid address. Nothing was changed."],
    ["clear my name", { name: "" }, "The name cannot be empty. Nothing was changed."],
    ["clear my headline", { headline: "" }, "The headline cannot be empty. Nothing was changed."],
    ["set my resume link to example.com/cv", { resumeLink: "example.com/cv" }, "The resume link is not a web address or a path starting with /. Nothing was changed."],
    [
      "add Mastodon http://m.test/keith to my links",
      { social: [{ label: "Mastodon", url: "http://m.test/keith" }] },
      'The link "Mastodon" is not a full web address starting with https://. Nothing was changed.',
    ],
  ];
  await seedProfile(request, PR1);
  for (const [instruction, set, text] of rows) {
    const r = await ask(request, instruction, editReply(set));
    expect(r.json, instruction).toEqual(message("rule", text));
    expect(await profileOf(request)).toEqual({ profile: PR1 });
  }
  const email = await ask(request, "clear my email", editReply({ email: "" }));
  expect(email.json).toEqual({ kind: "profile-edit", edit: { before: PR1, after: { ...PR1, email: "" }, note: null } });
  const resume = await ask(request, "clear my resume link", editReply({ resumeLink: "" }));
  expect(resume.json).toEqual({ kind: "profile-edit", edit: { before: PR1, after: { ...PR1, resumeLink: "" }, note: null } });
  expect(await profileOf(request)).toEqual({ profile: PR1 });
});

test("E2E-06: no profile, nothing to change and a stored profile that fails its own check", async ({ request }) => {
  const a = await ask(request, HEAD1, HEADREPLY);
  expect(a.json).toEqual(message("not-found", NOPROFILE));
  expect(await profileOf(request)).toEqual({ profile: null });

  await seedProfile(request, PR1);
  const b = await ask(request, "change my headline to Software Engineer", editReply({ headline: "Software Engineer" }));
  expect(b.json).toEqual(message("nothing", NOTHING));
  const c = await ask(request, "update my profile", editReply({}));
  expect(c.json).toEqual(message("nothing", NOTHING));

  const content = readDbFile();
  content.profile = { ...PR1, email: "not-an-email" };
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
  const d = await ask(request, HEAD1, HEADREPLY);
  expect(d.json).toEqual(message("rule", "The email is not a valid address. Nothing was changed."));
  expect(((await profileOf(request)) as { profile: Profile }).profile.email).toBe("not-an-email");
});

test("E2E-07: a value the owner did not type, a wrong shape or a cut-off reply is unclear", async ({ request }) => {
  await seedProfile(request, PR1);
  const rows: [string, unknown][] = [
    [HEAD1, editReply({ headline: "Staff Engineer" })],
    ["change my email to keith@example.org", editReply({ email: "keith@example.net" })],
    ["set my resume link to /cv.pdf", editReply({ resumeLink: "/other.pdf" })],
    ["add LinkedIn https://linkedin.com/in/keith", editReply({ social: [{ label: "LinkedIn", url: "https://linkedin.com/in/other" }] })],
    ["add an about paragraph: I love testing", editReply({ addAbout: ["I love testing and have 10 years of it"] })],
    ["add an about line, see the blog", editReply({ addAbout: ["See https://blog.example.com"] })],
    [HEAD1, editReply({ photo: "/x.png" })],
    [HEAD1, editReply({ headline: null })],
    [HEAD1, editReply({ headline: 5 })],
    [HEAD1, editReply({ nickname: "K" })],
    [HEAD1, editReply({ headline: "Full-Stack Engineer 🚀" })],
    [HEAD1, editReply({ headline: "Full-Stack Engineer" }, ["a", "b", "c", "d", "e", "f"])],
    [HEAD1, editReply({ headline: "Full-Stack Engineer" }, ["my phone number"])],
    [HEAD1, '{"kind":"profile-edit","set":{"headline":"Full-Stack Eng'],
  ];
  for (const [instruction, reply] of rows) {
    const r = await ask(request, instruction, reply);
    expect(r.json, JSON.stringify(reply)).toEqual(message("unclear", UNCLEAR));
    expect(await profileOf(request)).toEqual({ profile: PR1 });
  }
  const tm = await ask(request, "change my headline to Engineer ™ Lead", editReply({ headline: "Engineer ™ Lead" }));
  expect(tm.json).toMatchObject({ kind: "profile-edit", edit: { after: { headline: "Engineer ™ Lead" } } });
});

test("E2E-08: several fields, a link replaced, a link removed and a link not found", async ({ request }) => {
  await seedProfile(request, PR1);
  const a = await ask(
    request,
    "change my headline to Full-Stack Engineer, add an about paragraph: I also write about cloud, and add LinkedIn https://linkedin.com/in/keith",
    editReply({
      headline: "Full-Stack Engineer",
      addAbout: ["I also write about cloud."],
      social: [{ label: "LinkedIn", url: "https://linkedin.com/in/keith" }],
    }),
  );
  expect((a.json as { kind: string }).kind).toBe("profile-edit");
  expect((a.json as { edit: { after: unknown } }).edit.after).toEqual({
    ...PR1,
    headline: "Full-Stack Engineer",
    about: ["I build web apps.", "I also write about cloud."],
    socialLinks: [
      { label: "GitHub", url: "https://github.com/keith" },
      { label: "LinkedIn", url: "https://linkedin.com/in/keith" },
    ],
  });
  expect(await profileOf(request)).toEqual({ profile: PR1 });
  const b = await ask(request, "change my github link to https://github.com/keith-lim", editReply({ social: [{ label: "github", url: "https://github.com/keith-lim" }] }));
  expect((b.json as { edit: { after: Profile } }).edit.after.socialLinks).toEqual([{ label: "GitHub", url: "https://github.com/keith-lim" }]);
  const c = await ask(request, "remove my GitHub link", editReply({ removeSocial: ["github"] }));
  expect((c.json as { edit: { after: Profile } }).edit.after.socialLinks).toEqual([]);
  const d = await ask(request, "remove my Twitter link", editReply({ removeSocial: ["Twitter"] }));
  expect(d.json).toEqual(message("not-found", '"Twitter" is not among the social links. Nothing was changed.'));
  expect(await profileOf(request)).toEqual({ profile: PR1 });
});

test("E2E-09: what the profile cannot hold is named in the note", async ({ request }) => {
  await seedProfile(request, PR1);
  const a = await ask(
    request,
    "change my headline to Full-Stack Engineer; also my phone number and my address",
    editReply({ headline: "Full-Stack Engineer" }, ["my phone number", "my address"]),
  );
  expect((a.json as { edit: { note: string } }).edit.note).toBe(
    'The assistant changes only the name, headline, about text, email, resume link and social links, so "my phone number" and "my address" are left out.',
  );
  const b = await ask(request, "update my phone number", editReply({}, ["my phone number"]));
  expect(b.json).toEqual(message("nothing", NOTHING));
});

test("E2E-10 [guard]: a failed or unset answer service is 503 and the profile is unchanged", async ({ request }) => {
  await seedProfile(request, PR1);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const a = await ownerPost(request, HEAD1);
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "");
  const b = await ownerPost(request, HEAD1);
  expect(b.status).toBe(503);
  expect(b.json).toEqual({ error: "unavailable" });
  expect(await profileOf(request)).toEqual({ profile: PR1 });
});

test("E2E-11: cannot names the profile and the earlier proposals still work", async ({ request }) => {
  const a = await ask(request, "publish the site", { kind: "cannot" });
  expect(a.json).toEqual(message("cannot", CANNOT));
  const b = await ask(request, "add a task called Write notes", {
    kind: "task", title: "Write notes", description: null, priority: null, points: null, due: null, tags: [], checklist: [], more: false,
  });
  expect((b.json as { kind: string }).kind).toBe("proposal");
  const c = await ask(request, "add my AWS Cloud Practitioner cert", { kind: "cert-add", name: "AWS Cloud Practitioner", link: null, badge: null, leftOut: [] });
  expect((c.json as { kind: string }).kind).toBe("cert-add");
});

test("E2E-12: the route, store and board only read; the answer text names every kind", async () => {
  const read = (p: string): string => fs.readFileSync(path.join(process.cwd(), p), "utf8");
  const route = read("src/app/api/admin/assistant/route.ts");
  const store = read("src/lib/server/assistantStore.ts");
  const board = read("src/lib/server/assistantBoard.ts");
  const answer = read("src/lib/server/answer.ts");
  expect(route).toContain("export async function POST");
  for (const verb of ["GET", "PUT", "PATCH", "DELETE"]) expect(route).not.toContain("export async function " + verb);
  expect(route.indexOf("refusal()")).toBeGreaterThan(-1);
  expect(route.indexOf("refusal()")).toBeLessThan(route.indexOf("readBody("));
  for (const [name, text] of [["route", route], ["store", store], ["board", board]] as const) {
    for (const banned of [".add(", ".change(", ".remove(", ".update(", ".insert", "setForTask", "revalidate", "publish", "fetch(", "console."]) {
      expect(text.includes(banned), name + " contains " + banned).toBe(false);
    }
  }
  expect(board.startsWith('import "server-only";')).toBe(true);
  expect(board).toContain("readProfileForAssistant");
  expect(store).toContain("profileKind");
  expect(answer).toContain('export const ANSWER_MODEL = "claude-haiku-5-5"');
  expect(answer.split("claude-sonnet-5-5")).toHaveLength(2);
  for (const kind of ["profile-edit", "profile-photo", "profile-delete", "list-add", "cert-add", "delete"]) {
    expect(answer, kind).toContain('\\"kind\\":\\"' + kind + '\\"');
  }
});
