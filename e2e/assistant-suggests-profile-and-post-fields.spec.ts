import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { commonAssistantViolations } from "./support/assistantLayering";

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
    [IH, editReply({ headline: "Careful Engineer 🚀" })],
  ];
  for (const [instruction, reply] of rows) {
    const r = await ask(request, instruction, reply);
    expect(r.json, JSON.stringify(reply)).toEqual(UNCLEAR_R);
  }
  const asked: [string, unknown, string][] = [
    ["change my name", editReply({ name: "Keith Tan" }), "What is the name of this profile?"],
    ["change my email", editReply({ email: "keith@example.org" }), "What is the email address of this profile?"],
  ];
  for (const [instruction, reply, text] of asked) {
    const r = await ask(request, instruction, reply);
    expect(r.json, JSON.stringify(reply)).toEqual({ kind: "message", reason: "ask", text });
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

// ---- Step 3: the post reader suggests and marks ----
const BODY1 = "## Why I check\n\n- What goes wrong without checks\n\n## What I check\n\n- The build\n- The tests\n\n## What I do when a check fails\n\n- Stop and look";
const RP = {
  kind: "post-add",
  title: "My pre-release checklist",
  address: null,
  excerpt: "The checks I run before a release goes out.",
  tags: ["release", "testing", "checklist"],
  date: null,
  body: BODY1,
  leftOut: [],
};
const CP = {
  title: "My pre-release checklist",
  excerpt: "The checks I run before a release goes out.",
  date: "2026-12-11",
  slug: "my-pre-release-checklist",
  tags: "release, testing, checklist",
  coverImage: "",
  coverAlt: "",
  body: BODY1,
  featured: false,
  status: "Draft",
};
const POSTS = "/api/admin/blog-posts/";
const P1W = {
  title: "SIT checks notes",
  excerpt: "What I checked before release",
  date: "2026-12-01",
  slug: "sit-checks-notes",
  tags: ["infra"],
  coverImage: "",
  coverAlt: "",
  body: "Three checks before release.",
  featured: false,
  draft: true,
};
const P1C = {
  title: "SIT checks notes",
  excerpt: "What I checked before release",
  date: "2026-12-01",
  slug: "sit-checks-notes",
  tags: "infra",
  coverImage: "",
  coverAlt: "",
  body: "Three checks before release.",
  featured: false,
  status: "Draft",
};
const UNCLEAR_P = { kind: "message", reason: "unclear", text: "The assistant could not prepare a post change from that. Nothing was changed. Try rewording it." };
const IM = "write a post titled Rollback steps about undoing a release, tag infra, dated 2026-12-01, with the address rollback-steps";
const RM = {
  kind: "post-add",
  title: "Rollback steps",
  address: "rollback-steps",
  excerpt: "Undoing a release",
  tags: ["infra"],
  date: "2026-12-01",
  body: "Undoing a release",
  leftOut: [],
};
async function seedPost(request: APIRequestContext, wire: unknown): Promise<void> {
  const r = await ownerSend(request, "POST", POSTS, { content: wire, position: 0 });
  expect(r.status, r.text).toBe(200);
}
async function listPosts(request: APIRequestContext): Promise<unknown> {
  const r = await ownerSend(request, "GET", POSTS);
  expect(r.status).toBe(200);
  return (r.json as { entries: unknown }).entries;
}
type PostAdd = { kind: string; proposal: { content: Record<string, unknown>; problems: unknown; note: string | null; suggested?: string[] } };
const NOTPUB = "The assistant does not publish. This is a draft; publish it with the Publish button.";

test("E2E-08: a post the owner only described comes back as a marked draft", async ({ request }) => {
  setReply(RP);
  const r = await ownerPost(request, IP);
  expect(r.status).toBe(200);
  expect(r.headers["x-assistant-turn"]).toBeTruthy();
  expect(r.json).toEqual({
    kind: "post-add",
    proposal: { content: CP, problems: {}, note: null, suggested: ["title", "slug", "excerpt", "tags", "date", "body"] },
  });
  expect(await listPosts(request)).toEqual([]);
});

test("E2E-09: write and publish gives a draft with the not-published note", async ({ request }) => {
  const reply = {
    kind: "post-add",
    title: "SIT release checks",
    address: null,
    excerpt: "What I check in SIT.",
    tags: ["qa"],
    date: null,
    body: "## SIT checks\n\n- What I check",
    leftOut: [],
  };
  const a = await ask(request, "write and publish a post about my SIT checks", reply);
  const pa = a.json as PostAdd;
  expect(pa.kind).toBe("post-add");
  expect(pa.proposal.content.status).toBe("Draft");
  expect(pa.proposal.content.slug).toBe("sit-release-checks");
  expect(pa.proposal.note).toBe(NOTPUB);
  expect(pa.proposal.suggested).toEqual(["title", "slug", "excerpt", "tags", "date", "body"]);
  expect(await listPosts(request)).toEqual([]);
  const b = await ask(request, "write a post about my SIT checks", reply);
  expect((b.json as PostAdd).proposal.note).toBeNull();
});

test("E2E-10: an excerpt for an existing post is marked and nothing is saved", async ({ request }) => {
  await seedPost(request, P1W);
  const excerpt = "A short look at the checks I run before a release.";
  const r = await ask(request, "write an excerpt for SIT checks notes", {
    kind: "post-edit",
    target: "SIT checks notes",
    set: { excerpt },
    leftOut: [],
  });
  expect(r.json).toEqual({
    kind: "post-edit",
    edit: { entryId: "sit-checks-notes", before: P1C, after: { ...P1C, excerpt }, problems: {}, note: null, suggested: ["excerpt"] },
  });
  const stored = JSON.stringify(await listPosts(request));
  expect(stored).toContain("What I checked before release");
  expect(stored).not.toContain(excerpt);
});

test("E2E-11: only the values the owner did not type are marked on a new post", async ({ request }) => {
  const suggestedOf = async (reply: unknown): Promise<PostAdd> => (await ask(request, IM, reply)).json as PostAdd;
  const a = await suggestedOf(RM);
  expect("suggested" in a.proposal).toBe(false);
  expect((await suggestedOf({ ...RM, tags: ["infra", "ops"] })).proposal.suggested).toEqual(["tags"]);
  const c = await suggestedOf({ ...RM, date: null });
  expect(c.proposal.suggested).toEqual(["date"]);
  expect(c.proposal.content.date).toBe("2026-12-11");
  expect((await suggestedOf({ ...RM, excerpt: "Why undoing a release matters" })).proposal.suggested).toEqual(["excerpt"]);
  expect((await suggestedOf({ ...RM, title: "Undoing releases safely" })).proposal.suggested).toEqual(["title"]);
  expect(await listPosts(request)).toEqual([]);
});

test("E2E-12: the date word is resolved and marked unless the owner typed it", async ({ request }) => {
  const IA = "write a post titled Rollback steps about undoing a release, tag infra, with the address rollback-steps";
  const a = await ask(request, IA, { ...RM, date: "friday" });
  expect((a.json as PostAdd).proposal.content.date).toBe("2026-12-18");
  expect((a.json as PostAdd).proposal.suggested).toEqual(["date"]);
  const b = await ask(request, IA, { ...RM, date: "today" });
  expect((b.json as PostAdd).proposal.content.date).toBe("2026-12-11");
  expect((b.json as PostAdd).proposal.suggested).toEqual(["date"]);
  const c = (await ask(request, IA, { ...RM, date: "tomorrow" })).json as PostAdd;
  expect(c.proposal.content.date).toBe("2026-12-12");
  expect(c.proposal.suggested).toEqual(["date"]);
  const d = (await ask(request, IA, { ...RM, date: "5 December" })).json as PostAdd;
  expect(d.proposal.content.date).toBe("2026-12-11");
  expect(d.proposal.suggested).toEqual(["date"]);
  const e = await ask(request, IA + ", dated friday", { ...RM, date: "friday" });
  expect((e.json as PostAdd).proposal.content.date).toBe("2026-12-18");
  expect("suggested" in (e.json as PostAdd).proposal).toBe(false);
});

test("E2E-13 [guard]: a figure, a link or an address nobody typed is refused", async ({ request }) => {
  const IW = "write a post about undoing a release";
  const base = { ...RM, address: null, date: null };
  const rows: unknown[] = [
    { ...base, title: "Top 5 rollback steps" },
    { ...base, body: "See https://example.com/rollback" },
    { ...base, excerpt: "Done in 3 steps" },
    { ...base, title: "Rollback steps 🚀" },
  ];
  for (const reply of rows) {
    expect((await ask(request, IW, reply)).json, JSON.stringify(reply)).toEqual(UNCLEAR_P);
  }
  const address = (await ask(request, IW, { ...base, address: "other-plan" })).json as PostAdd;
  expect(address.kind).toBe("post-add");
  expect(address.proposal.content.slug).toBe("rollback-steps");
  expect(address.proposal.suggested).toContain("slug");
  const dated = (await ask(request, IW, { ...base, date: "2026-12-01" })).json as PostAdd;
  expect(dated.kind).toBe("post-add");
  expect(dated.proposal.content.date).toBe("2026-12-11");
  expect(dated.proposal.suggested).toContain("date");
  const ok = await ask(request, IW, {
    ...base,
    title: "Rollback steps",
    excerpt: "Undoing a release",
    tags: ["rollback"],
    body: "- Undoing a release",
  });
  const po = ok.json as PostAdd;
  expect(po.kind).toBe("post-add");
  expect(po.proposal.content.status).toBe("Draft");
  expect(po.proposal.content.coverImage).toBe("");
  expect(await listPosts(request)).toEqual([]);
});

test("E2E-14: a title with no usable address leaves a slug problem and is still marked", async ({ request }) => {
  const r = await ask(request, "write a post about my release notes", {
    kind: "post-add",
    title: "???",
    address: null,
    excerpt: "The checks I run.",
    tags: [],
    date: null,
    body: "- The build",
    leftOut: [],
  });
  const p = (r.json as PostAdd).proposal;
  expect((r.json as PostAdd).kind).toBe("post-add");
  expect(p.content.slug).toBe("");
  expect(p.problems).toEqual({ slug: "Enter a slug of lowercase letters, digits and hyphens" });
  expect(p.suggested).toEqual(["title", "excerpt", "date", "body"]);
  expect(await listPosts(request)).toEqual([]);
});

test("E2E-15 [guard]: no post text reaches the model", async ({ request }) => {
  expect((await ownerSend(request, "GET", "/api/admin/tasks/columns/")).status).toBe(200);
  await seedPost(request, {
    title: "Secret Post",
    excerpt: "Secret blurb",
    date: "2026-12-01",
    slug: "secret-post",
    tags: ["secrettag"],
    coverImage: "",
    coverAlt: "",
    body: "Secret body text.",
    featured: false,
    draft: true,
  });
  setReply(RP);
  await ownerPost(request, IP);
  const got = received();
  expect(got).toHaveLength(1);
  const body = got[0].body as { messages: { content: string }[] };
  expect(body.messages[0].content).toBe(
    "Today (Singapore): Friday 2026-12-11\nBoard tags: none\nColumns: To do, In progress, Done\nSprints: none\nRecent tasks: none\n\nInstruction: write a post about what I check before a release",
  );
  const text = JSON.stringify(got[0].body);
  for (const secret of ["Secret Post", "Secret blurb", "secrettag", "Secret body text.", "secret-post"]) {
    expect(text, secret).not.toContain(secret);
  }
});

test("E2E-16 [guard]: a title change and a delete carry no mark, and publish is refused", async ({ request }) => {
  await seedPost(request, P1W);
  const a = await ask(request, "change the title of SIT checks notes to SIT release checks", {
    kind: "post-edit",
    target: "SIT checks notes",
    set: { title: "SIT release checks" },
    leftOut: [],
  });
  expect((a.json as { kind: string }).kind).toBe("post-edit");
  expect(a.text).not.toContain("suggested");
  const b = await ask(request, "delete the SIT checks notes post", { kind: "post-delete", target: "SIT checks notes" });
  expect((b.json as { kind: string }).kind).toBe("post-delete");
  expect(b.text).not.toContain("suggested");
  const c = await ask(request, "publish the SIT checks notes post", { kind: "post-publish" });
  expect(c.json).toEqual({
    kind: "message",
    reason: "cannot",
    text: "The assistant cannot publish or unpublish a post. Publish with the Publish button. Nothing was changed.",
  });
  expect(JSON.stringify(await listPosts(request))).toContain("SIT checks notes");
});

// ---- Step 4: the request, the cards and the documents ----
const PANEL = "/bright-warm-greenhouse/";
const PUBLISH = "/api/admin/publish/";
async function ownerPage(
  browser: Browser,
  viewport?: { width: number; height: number },
): Promise<{ page: Page; close: () => Promise<void> }> {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const sub = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const marks = (scope: Locator): Locator => scope.getByText("Suggested", { exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const PC = "Proposed post";
const REPLY9 = {
  kind: "post-add",
  title: "SIT release checks",
  address: null,
  excerpt: "What I check in SIT.",
  tags: ["qa"],
  date: null,
  body: "## SIT checks\n\n- What I check",
  leftOut: [],
};
const REPLY10 = {
  kind: "post-edit",
  target: "SIT checks notes",
  set: { excerpt: "A short look at the checks I run before a release." },
  leftOut: [],
};
const REPLY14 = { kind: "post-add", title: "???", address: null, excerpt: "The checks I run.", tags: [], date: null, body: "- The build", leftOut: [] };

test("E2E-17: the profile card marks the headline the owner did not write", async ({ browser, request }) => {
  await seedProfile(request, PR1);
  setReply(RH);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IH);
  const group = grp(page, "Proposed profile change");
  await expect(group).toBeVisible();
  await expect(sub(group, "Headline")).toContainText("Before: Software Engineer");
  await expect(sub(group, "Headline")).toContainText("After: Engineer who ships careful, reliable software");
  await expect(sub(group, "Headline")).toContainText("Suggested");
  for (const name of ["Name", "About", "Email", "Resume link", "Social links"]) {
    await expect(sub(group, name)).toContainText("Unchanged:");
    await expect(sub(group, name)).not.toContainText("Suggested");
  }
  await expect(marks(group)).toHaveCount(1);
  expect(await profileOf(request)).toEqual({ profile: PR1 });
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  expect(await profileOf(request)).toEqual({ profile: { ...PR1, headline: "Engineer who ships careful, reliable software" } });
  await close();
});

test("E2E-18: a missing address is asked in the chat and the typed answer gives an unmarked card", async ({ browser, request }) => {
  await seedProfile(request, PR1);
  setReply(RL);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IL);
  await expect(logOf(page)).toContainText("What is the LinkedIn address of this profile?");
  await expect(grp(page, "Proposed profile change")).toHaveCount(0);
  setReply(RL2);
  await sendInstruction(page, UL);
  const group = grp(page, "Proposed profile change");
  await expect(group).toBeVisible();
  await expect(sub(group, "Social links")).toContainText(
    "After: GitHub: https://github.com/keith; LinkedIn: https://www.linkedin.com/in/keith-lim",
  );
  await expect(marks(group)).toHaveCount(0);
  await close();
});

test("E2E-19: a new post card marks every value the owner did not type", async ({ browser, request }) => {
  setReply(RP);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IP);
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  const expected: [string, string][] = [
    ["Title", "My pre-release checklist"],
    ["Address", "my-pre-release-checklist"],
    ["Date", "2026-12-11"],
    ["Status", "Draft"],
    ["Cover image", "none"],
  ];
  for (const [name, value] of expected) await expect(sub(group, name)).toContainText(value);
  for (const name of ["Title", "Address", "Excerpt", "Tags", "Date", "Body"]) await expect(sub(group, name)).toContainText("Suggested");
  for (const name of ["Status", "Cover image"]) await expect(sub(group, name)).not.toContainText("Suggested");
  await expect(marks(group)).toHaveCount(6);
  expect(await listPosts(request)).toEqual([]);
  await close();
});

test("E2E-31: [guard] a saved draft is absent from the public blog after Publish", async ({ browser, request }) => {
  test.setTimeout(180000);
  const blog = async (): Promise<string> => (await request.get("/blog/")).text();
  setReply(RP);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IP);
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const list = (await listPosts(request)) as { id: string; content: { draft: boolean; excerpt: string; tags: string[]; body: string } }[];
  expect(list).toHaveLength(1);
  expect(list[0].id).toBe("my-pre-release-checklist");
  expect(list[0].content.draft).toBe(true);
  expect(list[0].content.excerpt).toBe("The checks I run before a release goes out.");
  expect(list[0].content.tags).toEqual(["release", "testing", "checklist"]);
  expect(list[0].content.body).toBe(BODY1);
  await seedPost(request, {
    title: "Renewal marker post",
    excerpt: "Marker for the renewed copy.",
    date: "2026-12-01",
    slug: "renewal-marker-post",
    tags: ["notes"],
    coverImage: "",
    coverAlt: "",
    body: "Marker body.",
    featured: false,
    draft: false,
  });
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => (await blog()).includes("Renewal marker post"), { timeout: 60000 }).toBe(true);
  await expect.poll(async () => (await blog()).includes("My pre-release checklist"), { timeout: 60000 }).toBe(false);
  for (let i = 0; i < 2; i++) {
    await page.waitForTimeout(2000);
    expect(await blog()).not.toContain("My pre-release checklist");
  }
  await close();
});

test("E2E-21: Reject saves nothing", async ({ browser, request }) => {
  setReply(RP);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IP);
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  await btn(group, "Reject").click();
  await expect(logOf(page)).toContainText("Nothing was saved.");
  await expect(group).toContainText("Rejected");
  await expect(btn(group, "Approve")).toBeDisabled();
  expect(await listPosts(request)).toEqual([]);
  await close();
});

test("E2E-22: write and publish shows a draft with the not-published note", async ({ browser, request }) => {
  setReply(REPLY9);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "write and publish a post about my SIT checks");
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  await expect(sub(group, "Status")).toContainText("Draft");
  await expect(group).toContainText(NOTPUB);
  expect(await listPosts(request)).toEqual([]);
  await close();
});

test("E2E-23: the excerpt change card marks only the excerpt", async ({ browser, request }) => {
  await seedPost(request, P1W);
  setReply(REPLY10);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "write an excerpt for SIT checks notes");
  const group = grp(page, "Proposed post change");
  await expect(group).toBeVisible();
  await expect(sub(group, "Excerpt")).toContainText("Before: What I checked before release");
  await expect(sub(group, "Excerpt")).toContainText("After: A short look at the checks I run before a release.");
  await expect(sub(group, "Excerpt")).toContainText("Suggested");
  await expect(sub(group, "Status")).toContainText("Unchanged: Draft");
  await expect(sub(group, "Status")).not.toContainText("Suggested");
  await expect(marks(group)).toHaveCount(1);
  expect(JSON.stringify(await listPosts(request))).toContain("What I checked before release");
  await close();
});

test("E2E-24: a slug problem is shown with the title marked and Approve off", async ({ browser }) => {
  setReply(REPLY14);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "write a post about my release notes");
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  await expect(sub(group, "Address")).toContainText("Problem: Enter a slug of lowercase letters, digits and hyphens");
  await expect(sub(group, "Title")).toContainText("Suggested");
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  await close();
});

test("E2E-25: an unavailable answer service saves nothing and shows the plain message", async ({ browser, request }) => {
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const a = await ownerPost(request, "write a post about my SIT checks");
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "write a post about my SIT checks");
  await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
  await expect(grp(page, PC)).toHaveCount(0);
  expect(await listPosts(request)).toEqual([]);
  await close();
});

test("E2E-26: on a phone the card and its marks stay inside the screen", async ({ browser }) => {
  setReply({ ...RP, excerpt: "Checks " + "x".repeat(120) });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, IP);
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  await expect(marks(group).first()).toBeVisible();
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
  const boxes = await marks(group).evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, w: r.width })));
  expect(boxes.length).toBeGreaterThan(0);
  for (const b of boxes) {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w).toBeLessThanOrEqual(375);
  }
  await close();
});

test("E2E-27: a reload drops the proposal and saves nothing", async ({ browser, request }) => {
  setReply(RP);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IP);
  await expect(grp(page, PC)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(grp(page, PC)).toHaveCount(0);
  expect(await listPosts(request)).toEqual([]);
  await close();
});

test("E2E-28: the instruction text tells the model what it may write", async ({ request }) => {
  setReply(RH);
  await ownerPost(request, IH);
  const got = received();
  expect(got).toHaveLength(1);
  const body = got[0].body as { system?: unknown; max_tokens?: number };
  const system = typeof body.system === "string" ? body.system : JSON.stringify(body.system);
  for (const part of [
    "write it yourself from the owner's own words only",
    "the address of a social link",
    "reply with the post-add kind: the program saves only a draft",
    "Never ask about a missing detail",
  ]) {
    expect(system, part).toContain(part);
  }
  for (const part of ["never invent a name, headline, email, link or number", "Give a date only in the form YYYY-MM-DD and only when the owner wrote it"]) {
    expect(system, part).not.toContain(part);
  }
  expect(body.max_tokens).toBe(1536);
});

test("E2E-29: the standing documents describe the suggestions", async () => {
  const claude = fs.readFileSync("CLAUDE.md", "utf8");
  for (const part of [
    "a profile headline and about paragraph the owner asks to be written or reworded",
    "a post's title, address, date, excerpt, tags and outline body",
    "nothing from the saved profile or from a post is sent for these suggestions",
  ]) {
    expect(claude, part).toContain(part);
  }
  const lines = fs.readFileSync("Reference.md", "utf8").split("\n");
  expect(lines.some((l) => l.includes("AssistantChat") && l.includes("profile") && l.includes("post") && l.includes("suggested"))).toBe(true);
});

test("E2E-30: the mark stays in its two files and the policy table keeps its rules", async () => {
  expect(commonAssistantViolations()).toEqual({});
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = dir + "/" + entry.name;
      if (entry.isDirectory()) walk(full);
      else if (fs.readFileSync(full, "utf8").includes("Suggested")) found.push(full);
    }
  };
  walk("src/app/components");
  expect(found.sort()).toEqual(["src/app/components/admin/AssistantCardParts.tsx", "src/app/components/admin/panel.module.css"]);
  const suggest = fs.readFileSync("src/lib/admin/assistantSuggest.ts", "utf8");
  expect(suggest).not.toContain("server-only");
  expect(suggest).not.toContain("@/lib/server");
  const block = (name: string): string => {
    const start = suggest.indexOf("  " + name + ": {");
    expect(start).toBeGreaterThanOrEqual(0);
    return suggest.slice(start, suggest.indexOf("\n  },", start));
  };
  expect(block("post")).toContain('status: "rule"');
  expect(block("post")).toContain('coverImage: "fact"');
  for (const line of block("profile").split("\n")) {
    if (/email|resumeLink|socialLinks/.test(line)) expect(line).not.toMatch(/"judgement"|"worded"/);
  }
});
