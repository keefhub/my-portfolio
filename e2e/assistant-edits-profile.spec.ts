import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
type ProfileApproveResult = { ok: true } | { ok: false; kind: "not-saved" | "changed" | "gone" };
type ProfileStoreLike = { load(): Promise<Profile | null>; save(content: Profile): Promise<void> };
type ApproveFn = (edit: { before: Profile; after: Profile; note: string | null }, store: ProfileStoreLike) => Promise<ProfileApproveResult>;
// The module is added by this Step; it is loaded at run time so the file compiles before it exists.
const APPROVE_MODULE = "../src/lib/admin/assistantProfileApprove";
const loadApprove = async (): Promise<ApproveFn> => ((await import(APPROVE_MODULE)) as { approveProfileEdit: ApproveFn }).approveProfileEdit;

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
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, and add, change or delete a subscription.";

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

test("E2E-07b: a missing set or leftOut and an unknown top-level key are read as in the spec; the limits hold", async ({ request }) => {
  await seedProfile(request, PR1);
  const ok = async (reply: unknown) => {
    const r = await ask(request, HEAD1, reply);
    expect(r.json, JSON.stringify(reply)).toEqual({ kind: "profile-edit", edit: { before: PR1, after: { ...PR1, headline: "Full-Stack Engineer" }, note: null } });
  };
  await ok({ kind: "profile-edit", set: { headline: "Full-Stack Engineer" } });
  await ok({ kind: "profile-edit", set: { headline: "Full-Stack Engineer" }, leftOut: [], extra: 1 });
  const none = await ask(request, "update my profile", { kind: "profile-edit" });
  expect(none.json).toEqual(message("nothing", NOTHING));
  for (const reply of [
    { kind: "profile-edit", set: [], leftOut: [] },
    { kind: "profile-edit", set: {}, leftOut: "x" },
  ]) {
    expect((await ask(request, HEAD1, reply)).json).toEqual(message("unclear", UNCLEAR));
  }
  const many = (n: number) => Array.from({ length: n }, (_, i) => `x${i}`);
  const typed = many(11).join(" ");
  const limits: [string, unknown][] = [
    [typed, editReply({ addAbout: many(11) })],
    ["add an about paragraph: aaa", editReply({ addAbout: ["a".repeat(2001)] })],
    [typed, editReply({ social: many(11).map((l) => ({ label: l, url: "https://a.test" })) })],
    ["add GitHub https://a.test", editReply({ social: [{ label: "", url: "https://a.test" }] })],
    [`add ${"a".repeat(101)} https://a.test`, editReply({ social: [{ label: "a".repeat(101), url: "https://a.test" }] })],
    [typed, editReply({ removeSocial: many(11) })],
    ["remove my link", editReply({ removeSocial: [""] })],
  ];
  for (const [instruction, reply] of limits) {
    expect((await ask(request, instruction, reply)).json, JSON.stringify(reply).slice(0, 80)).toEqual(message("unclear", UNCLEAR));
  }
  expect(await profileOf(request)).toEqual({ profile: PR1 });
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

// ---- Step 2: the card and the save behind Approve ----
const PANEL = "/bright-warm-greenhouse/";
const PUBLISH = "/api/admin/publish/";
const HIST = "/api/admin/history/profile/";
type Recorded = { method: string; path: string; body: string | null };
async function ownerPage(
  browser: Browser,
  viewport?: { width: number; height: number },
): Promise<{ page: Page; requests: Recorded[]; close: () => Promise<void> }> {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname + u.search, body: r.postData() });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const sub = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path.split("?")[0]);
const visitorText = async (request: APIRequestContext): Promise<string> => (await request.get("/")).text();
const CARD = "Proposed profile change";
async function openCard(browser: Browser, request: APIRequestContext) {
  await seedProfile(request, PR1);
  setReply(HEADREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, HEAD1);
  const group = grp(page, CARD);
  await expect(group).toBeVisible();
  return { page, requests, close, mark, group };
}

test("E2E-13: the card shows each field as Unchanged or Before and After", async ({ browser, request }) => {
  const { page, requests, close, mark, group } = await openCard(browser, request);
  await expect(group).toContainText("Change to the profile");
  await expect(sub(group, "Headline")).toContainText("Before: Software Engineer");
  await expect(sub(group, "Headline")).toContainText("After: Full-Stack Engineer");
  await expect(sub(group, "Name")).toContainText("Unchanged: Keith Lim");
  await expect(sub(group, "About")).toContainText("Unchanged: I build web apps.");
  await expect(sub(group, "Email")).toContainText("Unchanged: keith@example.com");
  await expect(sub(group, "Resume link")).toContainText("Unchanged: /resume.pdf");
  await expect(sub(group, "Social links")).toContainText("Unchanged: GitHub: https://github.com/keith");
  await expect(grp(page, "Photo")).toHaveCount(0);
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  expect(await profileOf(request)).toEqual({ profile: PR1 });
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
  await close();
});

test("E2E-14: Approve saves the profile through the Profile route and records a version", async ({ browser, request }) => {
  const { page, requests, close, mark, group } = await openCard(browser, request);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Profile saved.");
  expect(await profileOf(request)).toEqual({ profile: HEADAFTER });
  const hist = (await ownerSend(request, "GET", HIST)).json as { versions: { title: string; current: boolean }[] };
  expect(hist.versions).toHaveLength(2);
  expect(hist.versions[0]).toMatchObject({ title: "Full-Stack Engineer", current: true });
  expect(hist.versions[1]).toMatchObject({ title: "Software Engineer", current: false });
  const after = requests.slice(mark);
  expect(writes(after)).toEqual(["POST /api/admin/assistant/", "PUT /api/admin/profile/"]);
  const put = after.find((r) => r.method === "PUT");
  expect(JSON.parse(put?.body ?? "null")).toEqual(HEADAFTER);
  await close();
});

test("E2E-15: an approved change is Not live and the visitor page is unchanged", async ({ browser, request }) => {
  test.setTimeout(120000);
  await seedProfile(request, PR1);
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => (await visitorText(request)).includes("Software Engineer"), { timeout: 60000 }).toBe(true);
  setReply(HEADREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, HEAD1);
  const group = grp(page, CARD);
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const text = await visitorText(request);
  expect(text).toContain("Software Engineer");
  expect(text).not.toContain("Full-Stack Engineer");
  const status = (await ownerSend(request, "GET", PUBLISH + "status/")).json as { changes: { section: string }[] };
  expect(status.changes.some((c) => c.section === "profile")).toBe(true);
  await expect(page.getByRole("status").filter({ hasText: "1 change not live" }).first()).toBeVisible();
  expect(requests.filter((r) => r.path.includes(PUBLISH) && !(r.method === "GET" && r.path.includes(PUBLISH + "status/")))).toEqual([]);
  await close();
});

test("E2E-16: Reject changes nothing", async ({ browser, request }) => {
  const { page, requests, close, mark, group } = await openCard(browser, request);
  await btn(group, "Reject").click();
  await expect(group).toContainText("Rejected");
  await expect(logOf(page)).toContainText("Nothing was changed.");
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeDisabled();
  expect(await profileOf(request)).toEqual({ profile: PR1 });
  const hist = (await ownerSend(request, "GET", HIST)).json as { versions: unknown[] };
  expect(hist.versions).toHaveLength(1);
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
  await close();
});

test("E2E-17: a profile that changed since the proposal is not overwritten", async ({ browser, request }) => {
  const { page, requests, close, mark, group } = await openCard(browser, request);
  await seedProfile(request, { ...PR1, headline: "Staff Engineer" });
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText("The profile changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.");
  await expect(group).toContainText("Out of date");
  expect(((await profileOf(request)) as { profile: Profile }).profile.headline).toBe("Staff Engineer");
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
  await close();
});

test("E2E-18: approveProfileEdit decides from a fresh read", async () => {
  const approveProfileEdit = await loadApprove();
  const edit = { before: PR1, after: HEADAFTER, note: null };
  const run = async (load: () => Promise<Profile | null>, failSave = false) => {
    const saved: unknown[] = [];
    const result = await approveProfileEdit(edit, {
      load,
      save: async (content: Profile) => {
        saved.push(content);
        if (failSave) throw new Error("x");
      },
    });
    return { result, saved };
  };
  const a = await run(async () => PR1);
  expect(a.result).toEqual({ ok: true });
  expect(a.saved).toEqual([HEADAFTER]);
  const b = await run(async () => null);
  expect(b.result).toEqual({ ok: false, kind: "gone" });
  expect(b.saved).toHaveLength(0);
  const c = await run(async () => ({ ...PR1, headline: "Staff Engineer" }));
  expect(c.result).toEqual({ ok: false, kind: "changed" });
  expect(c.saved).toHaveLength(0);
  const d = await run(async () => {
    throw new Error("x");
  });
  expect(d.result).toEqual({ ok: false, kind: "not-saved" });
  expect(d.saved).toHaveLength(0);
  const e = await run(async () => PR1, true);
  expect(e.result).toEqual({ ok: false, kind: "not-saved" });
  expect(e.saved).toHaveLength(1);
});

test("E2E-19: a failed save leaves the card pending and a retry saves", async ({ browser, request }) => {
  const { page, close, group } = await openCard(browser, request);
  let failed = false;
  await page.route("**/api/admin/profile/", async (route) => {
    if (route.request().method() === "PUT" && !failed) {
      failed = true;
      await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
    } else {
      await route.continue();
    }
  });
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText("The profile was not saved. Try again.");
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(group).not.toContainText("Saved");
  expect(await profileOf(request)).toEqual({ profile: PR1 });
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  expect(await profileOf(request)).toEqual({ profile: HEADAFTER });
  await close();
});

test("E2E-20: a double click on Approve saves once", async ({ browser, request }) => {
  const { requests, close, mark, group } = await openCard(browser, request);
  await btn(group, "Approve").dblclick();
  await expect(group).toContainText("Saved");
  expect(requests.slice(mark).filter((r) => r.method === "PUT" && r.path === PROFILE)).toHaveLength(1);
  await close();
});

test("E2E-21: a malformed proposal is unavailable and a proposal is not stored in the browser", async ({ browser, request }) => {
  await seedProfile(request, PR1);
  const a = await ownerPage(browser);
  await a.page.route("**/api/admin/assistant/", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"kind":"profile-edit","edit":{"before":{},"after":{},"note":null}}' }),
  );
  await sendInstruction(a.page, HEAD1);
  await expect(logOf(a.page)).toContainText("The assistant is not available right now. Nothing was changed.");
  await expect(grp(a.page, CARD)).toHaveCount(0);
  await a.close();
  setReply(HEADREPLY);
  const b = await ownerPage(browser);
  await sendInstruction(b.page, HEAD1);
  await expect(grp(b.page, CARD)).toBeVisible();
  await b.page.reload();
  await expect(grp(b.page, CARD)).toHaveCount(0);
  const stored = await b.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(stored).not.toContain("Full-Stack");
  await b.close();
});

test("E2E-22: the card fits a 375 px phone", async ({ browser, request }) => {
  await seedProfile(request, { ...PR1, about: ["x".repeat(400)] });
  setReply(HEADREPLY);
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, HEAD1);
  const group = grp(page, CARD);
  await expect(group).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await group.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(375);
  await close();
});

// ---- Step 3: the standing documents and the isolation ----
test("E2E-23: the standing documents name the profile change", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  expect(claude).toContain("change the profile");
  expect(claude).toContain("assistantProfile");
  expect(claude).toContain("the saved profile is read on the server and none of it is sent to Anthropic");
  const row = claude.split("\n").find((l) => l.startsWith("| `/api/admin/assistant/`")) ?? "";
  expect(row).not.toBe("");
  expect(row).toContain("change the profile");
  const line = read("Reference.md").split("\n").find((l) => l.includes("AssistantChat")) ?? "";
  expect(line).not.toBe("");
  for (const name of ["AssistantProfileCard.tsx", "assistantProfile.ts", "assistantProfileApprove.ts"]) expect(line, name).toContain(name);
});

test("E2E-24: the profile assistant files stay isolated", async () => {
  const root = process.cwd();
  const text = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir + "/" + entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name)) text.set(rel, fs.readFileSync(path.join(root, rel), "utf8"));
    }
  };
  walk("src");
  const NEW = [
    "src/lib/admin/assistantProfile.ts",
    "src/lib/admin/assistantProfileApprove.ts",
    "src/app/components/admin/AssistantProfileCard.tsx",
  ];
  const having = (needle: string): string[] => [...text.entries()].filter(([, t]) => t.includes(needle)).map(([f]) => f).sort();
  expect(having('@/lib/admin/assistantProfile"')).toEqual([
    "src/app/components/admin/AssistantChat.tsx",
    "src/app/components/admin/AssistantProfileCard.tsx",
    "src/lib/admin/assistantClient.ts",
    "src/lib/admin/assistantProfileApprove.ts",
    "src/lib/server/assistantStore.ts",
  ]);
  expect(having('@/lib/admin/assistantProfileApprove"')).toEqual(["src/app/components/admin/AssistantProfileCard.tsx"]);
  expect(having('./AssistantProfileCard"')).toEqual(["src/app/components/admin/AssistantChat.tsx"]);
  const importsOf = (f: string): string[] =>
    ((text.get(f) ?? "").match(/from\s+"[^"]+"/g) ?? []).map((i) => i.replace(/^from\s+"|"$/g, ""));
  expect([...new Set(importsOf("src/lib/admin/assistantProfile.ts"))].sort()).toEqual(["@/lib/admin/assistantText", "@/lib/admin/profile", "@/lib/admin/wire"]);
  expect([...new Set(importsOf("src/lib/admin/assistantProfileApprove.ts"))].sort()).toEqual([
    "@/lib/admin/assistantProfile",
    "@/lib/admin/profile",
    "@/lib/admin/publishStatus",
    "@/lib/admin/restClient",
  ]);
  for (const f of NEW) {
    const t = text.get(f) ?? "";
    expect(t, f + " exists").not.toBe("");
    expect(/anthropic/i.test(t), f + " provider name").toBe(false);
    expect(t.includes("console."), f + " console").toBe(false);
  }
  const outside = [...text.entries()]
    .filter(
      ([f, t]) =>
        f.startsWith("src/app/") &&
        !f.startsWith("src/app/components/admin/") &&
        !f.startsWith("src/app/api/admin/assistant/") &&
        (t.includes("assistantProfile") || t.includes("AssistantProfileCard") || t.includes("assistantText")),
    )
    .map(([f]) => f);
  expect(outside).toEqual([]);
});
