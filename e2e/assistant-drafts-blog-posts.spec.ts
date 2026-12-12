import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

type PostRecordLike = { slug: string; published: boolean; data: Record<string, unknown> };
type ReadPostReply = (
  text: string,
  records: readonly PostRecordLike[],
  context: { instruction: string; today: string },
) => { kind: string; edit?: { problems: Record<string, string> } };
// The module is added by this Step; it is loaded at run time so the file compiles before it exists.
const POSTS_MODULE = "../src/lib/admin/assistantPosts";
const loadReadPostReply = async (): Promise<ReadPostReply> =>
  ((await import(POSTS_MODULE)) as { readPostReply: ReadPostReply }).readPostReply;

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const PROFILE = "/api/admin/profile/";
const POSTS = "/api/admin/blog-posts/";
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

// ---- fixtures (Decision 25) ----
type Wire = Record<string, unknown>;
const P1: Wire = {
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
const P1PUB: Wire = { ...P1, draft: false };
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
const P2: Wire = { ...P1, title: "SIT rollback steps", slug: "sit-rollback-steps" };

const W1 = "write a post titled SIT checks notes about what I verified before release, tag infra";
const ADDREPLY = {
  kind: "post-add",
  title: "SIT checks notes",
  address: null,
  excerpt: "What I verified before release",
  tags: ["infra"],
  date: null,
  body: "What I verified before release.",
  leftOut: [],
};
const ADDCONTENT = {
  title: "SIT checks notes",
  excerpt: "What I verified before release",
  date: "2026-12-11",
  slug: "sit-checks-notes",
  tags: "infra",
  coverImage: "",
  coverAlt: "",
  body: "What I verified before release.",
  featured: false,
  status: "Draft",
};
const E1 = "change the excerpt of SIT checks notes to a one-line summary of the three checks";
const EDITREPLY = {
  kind: "post-edit",
  target: "SIT checks notes",
  set: { excerpt: "A one-line summary of the three checks" },
  leftOut: [],
};
const D1 = "delete the SIT checks notes post";
const DELREPLY = { kind: "post-delete", target: "SIT checks notes" };

const UNCLEAR = "The assistant could not prepare a post change from that. Nothing was changed. Try rewording it.";
const PUBLISHMSG = "The assistant cannot publish or unpublish a post. Publish with the Publish button. Nothing was changed.";
const NOTHING = "That would not change the post. Nothing was changed.";
const CANNOT =
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, and add, change or delete a subscription.";

const message = (reason: string, text: string) => ({ kind: "message", reason, text });

async function seedPost(request: APIRequestContext, wire: Wire): Promise<void> {
  const r = await ownerSend(request, "POST", POSTS, { content: wire, position: 0 });
  expect(r.status, r.text).toBe(200);
}
async function listPosts(request: APIRequestContext): Promise<unknown> {
  const r = await ownerSend(request, "GET", POSTS);
  expect(r.status).toBe(200);
  return (r.json as { entries: unknown }).entries;
}
async function ask(request: APIRequestContext, instruction: string, reply: unknown): Promise<Reply> {
  setReply(reply);
  const r = await ownerPost(request, instruction);
  expect(r.status, instruction).toBe(200);
  return r;
}

test.beforeEach(() => reset());

test("E2E-01 [guard]: the owner check runs before the model is called", async ({ request }) => {
  setReply(ADDREPLY);
  const none = await send(request, null, "POST", ROUTE, { instruction: W1 });
  expect(none.status).toBe(401);
  expect(none.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: W1 });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(received()).toHaveLength(0);
});

test("E2E-02: a new post comes back as a read-only draft proposal", async ({ request }) => {
  const r = await ask(request, W1, ADDREPLY);
  expect(r.headers["cache-control"]).toContain("no-store");
  expect(r.json).toEqual({ kind: "post-add", proposal: { content: ADDCONTENT, problems: {}, note: null } });
  expect(await listPosts(request)).toHaveLength(0);
});

test("E2E-03 [guard]: the model gets the instruction and the date, never a post", async ({ request }) => {
  await seedPost(request, {
    ...P1,
    title: "Quentin Zeppelin tales",
    slug: "quentin-zeppelin-tales",
    excerpt: "Zeppelin excerpt words",
    body: "Hidden body words",
  });
  const instruction = "change the excerpt of Quentin Zeppelin tales to Shorter";
  const r = await ask(request, instruction, {
    kind: "post-edit",
    target: "Quentin Zeppelin tales",
    set: { excerpt: "Shorter" },
    leftOut: [],
  });
  expect((r.json as { kind: string }).kind).toBe("post-edit");
  const got = received();
  expect(got).toHaveLength(1);
  const text = JSON.stringify(got[0].body);
  expect(text).toContain(instruction);
  expect(text).toContain("2026-12-11");
  for (const secret of ["Zeppelin excerpt words", "Hidden body words", "quentin-zeppelin-tales"]) {
    expect(text, secret).not.toContain(secret);
  }
});

test("E2E-04: the address and the date of a new post follow the typed-in rules", async ({ request }) => {
  const rb = (title: string, address: string | null, date: string | null) => ({
    kind: "post-add",
    title,
    address,
    excerpt: "Why it matters",
    tags: [],
    date,
    body: "How to undo it.",
    leftOut: [],
  });
  const I1 = "write a post titled Rollback steps about undoing a release";
  const contentOf = (r: Reply) => (r.json as { proposal: { content: Record<string, unknown> } }).proposal.content;

  const r1 = await ask(request, I1, rb("Rollback steps", null, null));
  expect(contentOf(r1).slug).toBe("rollback-steps");
  expect(contentOf(r1).date).toBe("2026-12-11");

  const r2 = await ask(request, "write a post titled Rollback steps with the address Rollback Plan about undo", rb("Rollback steps", "Rollback Plan", null));
  expect(contentOf(r2).slug).toBe("rollback-plan");

  const r3 = await ask(request, "write a post titled Rollback steps with the address rollback-plan about undo", rb("Rollback steps", "other-plan", null));
  expect(r3.json).toEqual(message("unclear", UNCLEAR));

  const r4 = await ask(request, "write a post titled Rollback steps dated 2026-12-01 about undoing a release", rb("Rollback steps", null, "2026-12-01"));
  expect(contentOf(r4).date).toBe("2026-12-01");

  const r5 = await ask(request, I1, rb("Rollback steps", null, "2026-12-01"));
  expect(r5.json).toEqual(message("unclear", UNCLEAR));

  const r6 = await ask(request, "write a post titled Rollback steps dated 1 December 2026 about undo", rb("Rollback steps", null, "1 December 2026"));
  expect(r6.json).toEqual(message("unclear", UNCLEAR));

  const r7 = await ask(request, "write a post titled C'est la vie about undoing a release", rb("C'est la vie", null, null));
  expect(contentOf(r7).slug).toBe("c-est-la-vie");

  expect(await listPosts(request)).toHaveLength(0);
});

test("E2E-05: every problem the section would report is returned on the proposal", async ({ request }) => {
  const full = (title: string, date: string | null, excerpt: string | null, body: string | null) => ({
    kind: "post-add",
    title,
    address: null,
    excerpt,
    tags: [],
    date,
    body,
    leftOut: [],
  });
  const problemsOf = (r: Reply) => (r.json as { proposal: { problems: unknown } }).proposal.problems;

  const a = await ask(request, "write a post titled Rollback steps about undoing a release", full("Rollback steps", null, null, null));
  expect(problemsOf(a)).toEqual({ excerpt: "Enter an excerpt", body: "Enter the post body" });

  const b = await ask(request, "write a post titled Rollback steps dated 2026-02-30 about undo", full("Rollback steps", "2026-02-30", "Why it matters", "How to undo it."));
  expect(problemsOf(b)).toEqual({ date: "Enter a date as YYYY-MM-DD that is a real day" });

  const c = await ask(request, "write a post titled !!! about undoing a release", full("!!!", null, "Why it matters", "How to undo it."));
  expect(problemsOf(c)).toEqual({ slug: "Enter a slug of lowercase letters, digits and hyphens" });

  const readPostReply = await loadReadPostReply();
  const instruction = "change the title of SIT checks notes to SIT release checks";
  const d = readPostReply(
    JSON.stringify({ kind: "post-edit", target: "SIT checks notes", set: { title: "SIT release checks" } }),
    [
      {
        slug: "sit-checks-notes",
        published: false,
        data: { title: "SIT checks notes", excerpt: "", date: "2026-12-01", tags: [], coverImage: "", coverAlt: "", body: "Three checks.", featured: false },
      },
    ],
    { instruction, today: "2026-12-11" },
  );
  expect(d.kind).toBe("post-edit");
  expect(d.edit?.problems).toEqual({ excerpt: "Enter an excerpt" });

  expect(await listPosts(request)).toHaveLength(0);
});

test("E2E-06: publish and unpublish are refused with a message and change nothing", async ({ request }) => {
  await seedPost(request, P1);
  const before = await listPosts(request);
  for (const instruction of ["publish the SIT checks notes post", "take the SIT checks notes post down"]) {
    const r = await ask(request, instruction, { kind: "post-publish" });
    expect(r.json, instruction).toEqual(message("cannot", PUBLISHMSG));
  }
  expect(await listPosts(request)).toEqual(before);
});

test("E2E-07: a change to a saved post comes back as old and new, a published post stays published", async ({ request }) => {
  await seedPost(request, P1PUB);
  const before = await listPosts(request);
  const r = await ask(request, E1, EDITREPLY);
  expect(r.json).toEqual({
    kind: "post-edit",
    edit: {
      entryId: "sit-checks-notes",
      before: { ...P1C, status: "Published" },
      after: { ...P1C, status: "Published", excerpt: "A one-line summary of the three checks" },
      problems: {},
      note: null,
    },
  });
  expect(await listPosts(request)).toEqual(before);
});

test("E2E-08: the named post is found by title or address, or a message says why not", async ({ request }) => {
  const edit = (target: string, set: unknown) => ({ kind: "post-edit", target, set, leftOut: [] });
  const entryOf = (r: Reply) => (r.json as { edit: { entryId: string } }).edit.entryId;

  await seedPost(request, P1);
  await seedPost(request, P2);
  const before2 = await listPosts(request);
  const a = await ask(request, "change the excerpt of Zebra to Short", edit("Zebra", { excerpt: "Short" }));
  expect(a.json).toEqual(message("not-found", 'No post matching "Zebra" was found. Nothing was changed.'));
  const b = await ask(request, "change the excerpt of SIT to Short", edit("SIT", { excerpt: "Short" }));
  expect(b.json).toEqual(
    message(
      "ambiguous",
      'Which post do you mean: "SIT checks notes" (sit-checks-notes) or "SIT rollback steps" (sit-rollback-steps)? Nothing was changed.',
    ),
  );
  expect(await listPosts(request)).toEqual(before2);

  reset();
  await seedPost(request, P1);
  await seedPost(request, { ...P1, title: "SIT checks notes extra", slug: "sit-checks-notes-extra" });
  const before3 = await listPosts(request);
  const c = await ask(request, E1, EDITREPLY);
  expect(entryOf(c)).toBe("sit-checks-notes");
  expect(await listPosts(request)).toEqual(before3);

  reset();
  await seedPost(request, P1);
  const before4 = await listPosts(request);
  const d = await ask(request, "change the excerpt of sit-checks-notes to Short", edit("sit-checks-notes", { excerpt: "Short" }));
  expect(entryOf(d)).toBe("sit-checks-notes");
  const e = await ask(
    request,
    "change the excerpt of SIT checks notes to What I checked before release",
    edit("SIT checks notes", { excerpt: "What I checked before release" }),
  );
  expect(e.json).toEqual(message("nothing", NOTHING));
  const f = await ask(request, E1, edit("SIT checks notes", {}));
  expect(f.json).toEqual(message("nothing", NOTHING));
  expect(await listPosts(request)).toEqual(before4);

  reset();
  const g = await ask(request, E1, EDITREPLY);
  expect(g.json).toEqual(message("not-found", 'No post matching "SIT checks notes" was found. Nothing was changed.'));
});

test("E2E-09: a delete comes back as a proposal and deletes nothing", async ({ request }) => {
  await seedPost(request, P1);
  const before = await listPosts(request);
  const r = await ask(request, D1, DELREPLY);
  expect(r.json).toEqual({ kind: "post-delete", deletion: { entryId: "sit-checks-notes", before: P1C } });
  expect(await listPosts(request)).toEqual(before);
});

test("E2E-10: a reply the owner did not type is unclear, and extra keys never reach a post", async ({ request }) => {
  await seedPost(request, P1);
  const before = await listPosts(request);
  const editBy = (set: unknown, leftOut: unknown[] = []) => ({ kind: "post-edit", target: "SIT checks notes", set, leftOut });
  const rows: [string, unknown][] = [
    ["change the title of SIT checks notes to SIT release checks", editBy({ title: "Staff notes" })],
    ["change the tags of SIT checks notes to ops", editBy({ tags: ["infra"] })],
    ["change the date of SIT checks notes to 2026-12-05", editBy({ date: "2026-12-06" })],
    ["change the date of SIT checks notes to 5 December", editBy({ date: "5 December" })],
    ["change the excerpt of SIT checks notes to short", editBy({ excerpt: "Done in 3 steps" })],
    ["change the excerpt of SIT checks notes to short", editBy({ excerpt: "See https://x.example.com" })],
    [E1, editBy({ excerpt: null })],
    [E1, editBy({ title: 5 })],
    [E1, editBy({ tags: "infra" })],
    [E1, editBy({ excerpt: "A rocket 🚀" })],
    [E1, editBy({ excerpt: "Short" }, ["a", "b", "c", "d", "e", "f"])],
    [E1, editBy({ excerpt: "Short" }, ["my phone number"])],
    [E1, '{"kind":"post-edit","target":"SIT checks notes","set":{"excerpt":"Sho'],
    [E1, { kind: "post-edit", target: 5, set: {} }],
  ];
  for (const [instruction, reply] of rows) {
    const r = await ask(request, instruction, reply);
    expect(r.json, `${instruction} ${JSON.stringify(reply)}`).toEqual(message("unclear", UNCLEAR));
  }
  expect(await listPosts(request)).toEqual(before);

  const extraEdit = await ask(
    request,
    E1,
    editBy({ excerpt: "Short", status: "Published", draft: false, featured: true, slug: "other", coverImage: "/x.png" }),
  );
  expect(extraEdit.json).toMatchObject({
    kind: "post-edit",
    edit: { after: { ...P1C, excerpt: "Short", status: "Draft" } },
  });
  const extraAdd = await ask(request, W1, { ...ADDREPLY, status: "Published", draft: false, featured: true, coverImage: "/x.png" });
  expect((extraAdd.json as { proposal: { content: unknown } }).proposal.content).toEqual(ADDCONTENT);

  const tm = await ask(
    request,
    "change the title of SIT checks notes to SIT ™ checks",
    editBy({ title: "SIT ™ checks" }),
  );
  expect((tm.json as { edit: { after: { title: string } } }).edit.after.title).toBe("SIT ™ checks");
});

test("E2E-11: details a post cannot hold are named in a note or leave nothing to change", async ({ request }) => {
  const a = await ask(
    request,
    "write a post titled SIT checks notes about what I verified, tag infra, make it featured and add a cover image",
    { ...ADDREPLY, leftOut: ["make it featured", "add a cover image"] },
  );
  expect((a.json as { proposal: { note: string } }).proposal.note).toBe(
    "The assistant drafts a post's title, address, excerpt, tags, date and text and changes only a post's title, excerpt, tags and date, so \"make it featured\" and \"add a cover image\" are left out.",
  );

  await seedPost(request, P1);
  const b = await ask(request, "make the SIT checks notes post featured", {
    kind: "post-edit",
    target: "SIT checks notes",
    set: {},
    leftOut: ["featured"],
  });
  expect(b.json).toEqual(message("nothing", NOTHING));
});

test("E2E-12 [guard]: a failed or unset answer service is 503 and nothing is saved", async ({ request }) => {
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const down = await ownerPost(request, W1);
  expect(down.status).toBe(503);
  expect(down.json).toEqual({ error: "unavailable" });
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "");
  const unset = await ownerPost(request, W1);
  expect(unset.status).toBe(503);
  expect(unset.json).toEqual({ error: "unavailable" });
  expect(await listPosts(request)).toHaveLength(0);
});

test("E2E-13: cannot has the new text and the earlier proposals still work", async ({ request }) => {
  const first = await ask(request, "publish the site", { kind: "cannot" });
  expect(first.json).toEqual(message("cannot", CANNOT));
  const second = await ask(request, "add a task called Write notes", {
    kind: "task",
    title: "Write notes",
    description: null,
    priority: null,
    points: null,
    due: null,
    tags: [],
    checklist: [],
    more: false,
  });
  expect((second.json as { kind: string }).kind).toBe("proposal");
  const put = await ownerSend(request, "PUT", PROFILE, {
    name: "Keith Lim",
    headline: "Software Engineer",
    about: ["I build web apps."],
    photo: "/me.png",
    email: "keith@example.com",
    resumeLink: "/resume.pdf",
    socialLinks: [],
  });
  expect(put.status).toBe(200);
  const third = await ask(request, "change my headline to Full-Stack Engineer", {
    kind: "profile-edit",
    set: { headline: "Full-Stack Engineer" },
    leftOut: [],
  });
  expect((third.json as { kind: string }).kind).toBe("profile-edit");
});

test("E2E-14: the route, store and board only read; the answer text names every kind", async () => {
  const read = (p: string): string => fs.readFileSync(path.join(process.cwd(), p), "utf8");
  const route = read("src/app/api/admin/assistant/route.ts");
  const store = read("src/lib/server/assistantStore.ts");
  const board = read("src/lib/server/assistantBoard.ts");
  const answer = read("src/lib/server/answer.ts");

  expect(route).toContain("export async function POST");
  for (const verb of ["GET", "PUT", "PATCH", "DELETE"]) expect(route).not.toMatch(new RegExp(`export\\s+(async\\s+)?(function|const)\\s+${verb}\\b`));
  expect(route.indexOf("refusal()")).toBeGreaterThan(-1);
  expect(route.indexOf("refusal()")).toBeLessThan(route.indexOf("readBody("));

  for (const [name, text] of [["route", route], ["store", store], ["board", board]] as const) {
    for (const banned of [".add(", ".change(", ".remove(", ".update(", ".insert", "setForTask", "revalidate", "publish", "fetch(", "console."]) {
      expect(text, `${name} contains ${banned}`).not.toContain(banned);
    }
  }
  expect(board.startsWith('import "server-only";')).toBe(true);
  expect(board).toContain("readPostsForAssistant");
  expect(board).toContain("readPostRecords");
  expect(board).not.toContain("postStore");
  expect(store).toContain("postKind");

  expect(answer).toContain('export const ANSWER_MODEL = "claude-haiku-5-5"');
  expect(answer.split("claude-sonnet-5-5")).toHaveLength(2);
  for (const kind of ["post-add", "post-edit", "post-delete", "post-publish", "profile-edit", "list-add", "cert-add", "delete"]) {
    expect(answer, kind).toContain(`\\"kind\\":\\"${kind}\\"`);
  }
});

// ---- Step 2: the cards and the saves behind Approve and Delete ----
const PANEL = "/bright-warm-greenhouse/";
const PUBLISH = "/api/admin/publish/";
const HIST = "/api/admin/history/";
const BLOG = "/blog/";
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
const blogText = async (request: APIRequestContext): Promise<string> => (await request.get(BLOG)).text();
const ADDED_WIRE = {
  title: "SIT checks notes",
  excerpt: "What I verified before release",
  date: "2026-12-11",
  slug: "sit-checks-notes",
  tags: ["infra"],
  draft: true,
  featured: false,
  coverImage: "",
  coverAlt: "",
  body: "What I verified before release.",
};
const PC = "Proposed post";
async function addCard(browser: Browser) {
  setReply(ADDREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, W1);
  const group = grp(o.page, PC);
  await expect(group).toBeVisible();
  return { ...o, mark, group };
}
async function editCard(browser: Browser, request: APIRequestContext, wire: Wire = P1) {
  await seedPost(request, wire);
  setReply(EDITREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, E1);
  const group = grp(o.page, "Proposed post change");
  await expect(group).toBeVisible();
  return { ...o, mark, group };
}
async function deleteCard(browser: Browser, request: APIRequestContext) {
  await seedPost(request, P1);
  setReply(DELREPLY);
  const o = await ownerPage(browser);
  const mark = o.requests.length;
  await sendInstruction(o.page, D1);
  const group = grp(o.page, "Proposed post deletion");
  await expect(group).toBeVisible();
  return { ...o, mark, group };
}

test("E2E-15: a new post shows as a draft card with every field and saves nothing yet", async ({ browser, request }) => {
  const { requests, close, mark, group } = await addCard(browser);
  await expect(group).toContainText('Add the post "SIT checks notes"');
  const expected: [string, string][] = [
    ["Title", "SIT checks notes"],
    ["Address", "sit-checks-notes"],
    ["Tags", "infra"],
    ["Date", "2026-12-11"],
    ["Cover image", "none"],
    ["Alt text", "none"],
    ["Featured", "No"],
    ["Status", "Draft"],
    ["Body", "What I verified before release."],
  ];
  for (const [name, value] of expected) await expect(sub(group, name)).toContainText(value);
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  expect(await listPosts(request)).toHaveLength(0);
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/"]);
  await close();
});

test("E2E-16: Approve saves the post as a draft through the Posts route", async ({ browser, request }) => {
  const { page, requests, close, mark, group } = await addCard(browser);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Post saved as a draft.");
  const list = (await listPosts(request)) as { id: string; content: unknown }[];
  expect(list).toHaveLength(1);
  expect(list[0].id).toBe("sit-checks-notes");
  expect(list[0].content).toEqual(ADDED_WIRE);
  await page.getByRole("button", { name: "Posts", exact: true }).click();
  await expect(page.getByText("SIT checks notes").first()).toBeVisible();
  const postRow = page
    .getByRole("table", { name: "Blog posts list" })
    .locator("tbody > tr")
    .filter({ hasText: "SIT checks notes" });
  expect((await postRow.locator("th, td").nth(2).textContent())?.trim()).toBe("Draft");
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/", "POST /api/admin/blog-posts/"]);
  await close();
});

test("E2E-17: a saved draft is not on the public blog, also after Publish", async ({ browser, request }) => {
  test.setTimeout(180000);
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => (await blogText(request)).includes("SIT checks notes"), { timeout: 60000 }).toBe(false);
  const { page, close, group } = await addCard(browser);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Post saved as a draft.");
  const first = await blogText(request);
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await page.waitForTimeout(3000);
  const second = await blogText(request);
  await page.waitForTimeout(2000);
  const third = await blogText(request);
  for (const text of [first, second, third]) expect(text).not.toContain("SIT checks notes");
  await close();
});

test("E2E-18: a change of a published post keeps it published, is versioned and never publishes", async ({ browser, request }) => {
  test.setTimeout(180000);
  await seedPost(request, P1PUB);
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => (await blogText(request)).includes("What I checked before release"), { timeout: 60000 }).toBe(true);
  setReply(EDITREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, E1);
  const group = grp(page, "Proposed post change");
  await expect(group).toBeVisible();
  await expect(group).toContainText('Change to the post "SIT checks notes"');
  await expect(sub(group, "Excerpt")).toContainText("Before: What I checked before release");
  await expect(sub(group, "Excerpt")).toContainText("After: A one-line summary of the three checks");
  await expect(sub(group, "Title")).toContainText("Unchanged: SIT checks notes");
  await expect(sub(group, "Status")).toContainText("Unchanged: Published");
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  await expect(logOf(page)).toContainText("Post saved.");
  const got = (await ownerSend(request, "GET", POSTS + "?slug=sit-checks-notes")).json as {
    entry: { content: { excerpt: string; draft: boolean } };
  };
  expect(got.entry.content.excerpt).toBe("A one-line summary of the three checks");
  expect(got.entry.content.draft).toBe(false);
  const hist = (await ownerSend(request, "GET", HIST + "?section=blog-posts&id=sit-checks-notes")).json as {
    versions: { id: string; current: boolean }[];
  };
  expect(hist.versions).toHaveLength(2);
  expect(hist.versions[0].current).toBe(true);
  expect(hist.versions[1].current).toBe(false);
  expect(writes(requests.slice(mark))).toEqual(["POST /api/admin/assistant/", "PUT /api/admin/blog-posts/"]);
  const restore = await ownerSend(request, "POST", HIST, { section: "blog-posts", id: "sit-checks-notes", versionId: hist.versions[1].id });
  expect(restore.status).toBe(200);
  const restored = (await ownerSend(request, "GET", POSTS + "?slug=sit-checks-notes")).json as { entry: { content: { excerpt: string } } };
  expect(restored.entry.content.excerpt).toBe("What I checked before release");
  for (let i = 0; i < 2; i += 1) {
    const text = await blogText(request);
    expect(text).toContain("What I checked before release");
    expect(text).not.toContain("A one-line summary of the three checks");
    await page.waitForTimeout(2000);
  }
  expect(requests.slice(mark).filter((r) => r.method === "POST" && r.path === PUBLISH)).toEqual([]);
  await close();
});

test("E2E-19: a taken address leaves the card pending and saves nothing", async ({ browser, request }) => {
  await seedPost(request, P1);
  setReply({
    kind: "post-add",
    title: "Rollback steps",
    address: "sit-checks-notes",
    excerpt: "Why it matters",
    tags: [],
    date: null,
    body: "How to undo it.",
    leftOut: [],
  });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "write a post with the address sit-checks-notes about rollback steps");
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText('A post with the address "sit-checks-notes" is already taken. Nothing was saved.');
  await expect(group).not.toContainText("Saved");
  await expect(btn(group, "Approve")).toBeEnabled();
  const list = (await listPosts(request)) as { content: unknown }[];
  expect(list).toHaveLength(1);
  expect(list[0].content).toEqual(P1);
  await close();
});

test("E2E-20: Delete asks first, then removes the post once", async ({ browser, request }) => {
  const { page, requests, close, mark, group } = await deleteCard(browser, request);
  await expect(group).toContainText('Delete the post "SIT checks notes"');
  await expect(group).toContainText("Draft");
  await expect(group).toContainText("sit-checks-notes");
  await expect(group).toContainText('Delete "SIT checks notes"? This cannot be undone.');
  expect(await listPosts(request)).toHaveLength(1);
  await btn(group, "Delete").dblclick();
  await expect(group).toContainText("Deleted");
  await expect(logOf(page)).toContainText("Post deleted.");
  expect(await listPosts(request)).toHaveLength(0);
  expect(requests.slice(mark).filter((r) => r.method === "DELETE" && r.path.split("?")[0] === POSTS)).toHaveLength(1);
  await close();
});

test("E2E-21: Reject and Cancel save and delete nothing", async ({ browser, request }) => {
  await seedPost(request, P1);
  const before = await listPosts(request);
  setReply({ kind: "post-edit", target: "SIT checks notes", set: { title: "SIT release checks" }, leftOut: [] });
  const a = await ownerPage(browser);
  const markA = a.requests.length;
  await sendInstruction(a.page, 'change the title of SIT checks notes to "SIT release checks"');
  const groupA = grp(a.page, "Proposed post change");
  await expect(groupA).toBeVisible();
  await btn(groupA, "Reject").click();
  await expect(groupA).toContainText("Rejected");
  await expect(logOf(a.page)).toContainText("Nothing was saved.");
  await expect(btn(groupA, "Approve")).toBeDisabled();
  await expect(btn(groupA, "Reject")).toBeDisabled();
  expect(await listPosts(request)).toEqual(before);
  expect(writes(a.requests.slice(markA))).toEqual(["POST /api/admin/assistant/"]);
  await a.close();

  reset();
  const b = await deleteCard(browser, request);
  const before2 = await listPosts(request);
  await btn(b.group, "Cancel").click();
  await expect(b.group).toContainText("Cancelled");
  await expect(logOf(b.page)).toContainText("Nothing was saved. The post was not deleted.");
  await expect(btn(b.group, "Delete")).toBeDisabled();
  await expect(btn(b.group, "Cancel")).toBeDisabled();
  expect(await listPosts(request)).toEqual(before2);
  expect(writes(b.requests.slice(b.mark))).toEqual(["POST /api/admin/assistant/"]);
  await b.close();
});

test("E2E-22: a post that changed or vanished since the proposal is not overwritten or deleted", async ({ browser, request }) => {
  const a = await editCard(browser, request);
  const put = await ownerSend(request, "PUT", POSTS + "?id=sit-checks-notes", {
    content: { ...P1, excerpt: "Newer excerpt", draft: true },
  });
  expect(put.status, put.text).toBe(200);
  await btn(a.group, "Approve").click();
  await expect(logOf(a.page)).toContainText("The post changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.");
  await expect(a.group).toContainText("Out of date");
  const stored = (await ownerSend(request, "GET", POSTS + "?slug=sit-checks-notes")).json as { entry: { content: { excerpt: string } } };
  expect(stored.entry.content.excerpt).toBe("Newer excerpt");
  expect(writes(a.requests.slice(a.mark))).toEqual(["POST /api/admin/assistant/"]);
  await a.close();

  reset();
  const b = await deleteCard(browser, request);
  const del = await ownerSend(request, "DELETE", POSTS + "?id=sit-checks-notes");
  expect(del.status, del.text).toBe(200);
  await btn(b.group, "Delete").click();
  await expect(logOf(b.page)).toContainText("The post no longer exists. Nothing was deleted.");
  await expect(b.group).toContainText("Out of date");
  expect(writes(b.requests.slice(b.mark))).toEqual(["POST /api/admin/assistant/"]);
  await b.close();
});

test("E2E-23: approvePostEdit, approvePostAdd and confirmPostDelete decide from a fresh read", async () => {
  type Mod = {
    approvePostAdd: (c: unknown, s?: unknown) => Promise<unknown>;
    approvePostEdit: (e: unknown, s?: unknown) => Promise<unknown>;
    confirmPostDelete: (d: unknown, s?: unknown) => Promise<unknown>;
  };
  const APPROVE_MODULE = "../src/lib/admin/assistantPostApprove";
  const CLIENT_MODULE = "../src/lib/admin/listClient";
  const mod = (await import(APPROVE_MODULE)) as Mod;
  const { ListConflictError } = (await import(CLIENT_MODULE)) as { ListConflictError: new () => Error };
  const ID = "sit-checks-notes";
  const after = { ...P1C, excerpt: "New" };
  const edit = { entryId: ID, before: P1C, after, problems: {}, note: null };
  const deletion = { entryId: ID, before: P1C };
  const entry = (content: unknown) => [{ id: ID, position: 0, content }];
  const fake = (load: () => Promise<unknown>, fail: "update" | "remove" | "add" | null = null, failWith?: Error) => {
    const calls = { add: [] as unknown[][], update: [] as unknown[][], remove: [] as unknown[][] };
    const boom = (): Promise<never> => Promise.reject(failWith ?? new Error("x"));
    const store = {
      load,
      add: async (...a: unknown[]) => {
        calls.add.push(a);
        if (fail === "add") return boom();
        return { id: ID, position: 0, content: a[0] };
      },
      update: async (...a: unknown[]) => {
        calls.update.push(a);
        if (fail === "update") return boom();
        return { id: ID, position: 0, content: a[1] };
      },
      remove: async (...a: unknown[]) => {
        calls.remove.push(a);
        if (fail === "remove") return boom();
        return undefined;
      },
    };
    return { store, calls };
  };
  const ok = async () => entry(P1C);

  let f = fake(ok);
  expect(await mod.approvePostEdit(edit, f.store)).toEqual({ ok: true });
  expect(f.calls.update).toEqual([[ID, after]]);
  f = fake(async () => []);
  expect(await mod.approvePostEdit(edit, f.store)).toEqual({ ok: false, kind: "gone" });
  expect(f.calls.update).toHaveLength(0);
  f = fake(async () => entry({ ...P1C, excerpt: "Other" }));
  expect(await mod.approvePostEdit(edit, f.store)).toEqual({ ok: false, kind: "changed" });
  expect(f.calls.update).toHaveLength(0);
  f = fake(async () => {
    throw new Error("x");
  });
  expect(await mod.approvePostEdit(edit, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.update).toHaveLength(0);
  f = fake(ok, "update");
  expect(await mod.approvePostEdit(edit, f.store)).toEqual({ ok: false, kind: "not-saved" });
  expect(f.calls.update).toHaveLength(1);
  f = fake(ok, "add", new ListConflictError());
  expect(await mod.approvePostAdd(P1C, f.store)).toEqual({ ok: false, kind: "taken" });
  expect(f.calls.add).toHaveLength(1);
  f = fake(ok);
  expect(await mod.confirmPostDelete(deletion, f.store)).toEqual({ ok: true });
  expect(f.calls.remove).toEqual([[ID]]);
  f = fake(async () => entry({ ...P1C, excerpt: "Other" }));
  expect(await mod.confirmPostDelete(deletion, f.store)).toEqual({ ok: false, kind: "changed" });
  expect(f.calls.remove).toHaveLength(0);
  f = fake(ok, "remove");
  expect(await mod.confirmPostDelete(deletion, f.store)).toEqual({ ok: false, kind: "not-deleted" });
  expect(f.calls.remove).toHaveLength(1);
});

test("E2E-24: a failed save or delete leaves the card pending and a retry works", async ({ browser, request }) => {
  const a = await addCard(browser);
  let failedA = false;
  await a.page.route("**/api/admin/blog-posts/", async (route) => {
    if (route.request().method() === "POST" && !failedA) {
      failedA = true;
      await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
    } else {
      await route.continue();
    }
  });
  await btn(a.group, "Approve").click();
  await expect(logOf(a.page)).toContainText("The post was not saved. Try again.");
  await expect(btn(a.group, "Approve")).toBeEnabled();
  await expect(a.group).not.toContainText("Saved");
  expect(await listPosts(request)).toHaveLength(0);
  await btn(a.group, "Approve").click();
  await expect(a.group).toContainText("Saved");
  expect(await listPosts(request)).toHaveLength(1);
  await a.close();

  reset();
  const b = await deleteCard(browser, request);
  let failedB = false;
  await b.page.route("**/api/admin/blog-posts/**", async (route) => {
    if (route.request().method() === "DELETE" && !failedB) {
      failedB = true;
      await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
    } else {
      await route.continue();
    }
  });
  await btn(b.group, "Delete").click();
  await expect(logOf(b.page)).toContainText("The post was not deleted. Try again.");
  await expect(btn(b.group, "Delete")).toBeEnabled();
  expect(await listPosts(request)).toHaveLength(1);
  await btn(b.group, "Delete").click();
  await expect(b.group).toContainText("Deleted");
  expect(await listPosts(request)).toHaveLength(0);
  await b.close();
});

test("E2E-25: a malformed proposal is unavailable and a proposal is not stored in the browser", async ({ browser }) => {
  const a = await ownerPage(browser);
  await a.page.route("**/api/admin/assistant/", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        kind: "post-add",
        proposal: {
          content: { title: "T", excerpt: "E", date: "2026-12-11", slug: "t", tags: "", coverImage: "", coverAlt: "", body: "B", featured: false, status: "Published" },
          problems: {},
          note: null,
        },
      }),
    }),
  );
  await sendInstruction(a.page, W1);
  await expect(logOf(a.page)).toContainText("The assistant is not available right now. Nothing was changed.");
  await expect(grp(a.page, PC)).toHaveCount(0);
  await a.close();

  setReply(ADDREPLY);
  const b = await ownerPage(browser);
  await sendInstruction(b.page, W1);
  await expect(grp(b.page, PC)).toBeVisible();
  await b.page.reload();
  await expect(grp(b.page, PC)).toHaveCount(0);
  const stored = await b.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(stored).not.toContain("SIT checks notes");
  await b.close();
});

test("E2E-26: the card fits a 375 px phone", async ({ browser }) => {
  setReply({ ...ADDREPLY, body: "x".repeat(400) });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, W1);
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await group.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(375);
  await close();
});

test("E2E-27: a new post with no excerpt or body shows the section's problems and cannot be approved", async ({ browser }) => {
  setReply({ kind: "post-add", title: "Rollback steps", address: null, excerpt: null, tags: [], date: null, body: null, leftOut: [] });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "write a post titled Rollback steps about undoing a release");
  const group = grp(page, PC);
  await expect(group).toBeVisible();
  await expect(sub(group, "Excerpt")).toContainText("Problem: Enter an excerpt");
  await expect(sub(group, "Body")).toContainText("Problem: Enter the post body");
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  await close();
});

// ---- Step 3: the standing documents and the isolation ----
test("E2E-28: the standing documents name the blog post change", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  expect(claude).toContain("blog post");
  expect(claude).toContain("assistantPosts");
  expect(claude).toContain("none of the post text is sent to Anthropic");
  const row = claude.split("\n").find((l) => l.startsWith("| `/api/admin/assistant/`")) ?? "";
  expect(row).not.toBe("");
  expect(row).toContain("blog post");
  const line = read("Reference.md").split("\n").find((l) => l.includes("AssistantChat")) ?? "";
  expect(line).not.toBe("");
  for (const name of ["AssistantPostCards.tsx", "assistantPosts.ts", "assistantPostApprove.ts"]) expect(line, name).toContain(name);
});

test("E2E-29: the blog post assistant files stay isolated", async () => {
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
    "src/lib/admin/assistantPosts.ts",
    "src/lib/admin/assistantPostApprove.ts",
    "src/app/components/admin/AssistantPostCards.tsx",
  ];
  const having = (needle: string): string[] => [...text.entries()].filter(([, t]) => t.includes(needle)).map(([f]) => f).sort();
  expect(having('@/lib/admin/assistantPosts"')).toEqual([
    "src/app/components/admin/AssistantChat.tsx",
    "src/app/components/admin/AssistantPostCards.tsx",
    "src/lib/admin/assistantClient.ts",
    "src/lib/admin/assistantPostApprove.ts",
    "src/lib/server/assistantStore.ts",
  ]);
  expect(having('@/lib/admin/assistantPostApprove"')).toEqual(["src/app/components/admin/AssistantPostCards.tsx"]);
  expect(having('./AssistantPostCards"')).toEqual(["src/app/components/admin/AssistantChat.tsx"]);
  const importsOf = (f: string): string[] =>
    ((text.get(f) ?? "").match(/from\s+"[^"]+"/g) ?? []).map((i) => i.replace(/^from\s+"|"$/g, ""));
  expect([...new Set(importsOf("src/lib/admin/assistantPosts.ts"))].sort()).toEqual([
    "@/lib/admin/blogposts",
    "@/lib/admin/list",
    "@/lib/admin/wire",
  ]);
  expect([...new Set(importsOf("src/lib/admin/assistantPostApprove.ts"))].sort()).toEqual([
    "@/lib/admin/assistantPosts",
    "@/lib/admin/blogposts",
    "@/lib/admin/list",
    "@/lib/admin/listClient",
  ]);
  expect(having('@/lib/server/postStore"')).toEqual([
    "src/app/api/admin/blog-posts/published/route.ts",
    "src/app/api/admin/blog-posts/route.ts",
    "src/lib/server/taskLinkStore.ts",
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
        (t.includes("assistantPosts") || t.includes("assistantPostApprove") || t.includes("AssistantPostCards") || t.includes("assistantText")),
    )
    .map(([f]) => f);
  expect(outside).toEqual([]);
});
