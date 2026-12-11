import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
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
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, and draft, change or delete a blog post.";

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
