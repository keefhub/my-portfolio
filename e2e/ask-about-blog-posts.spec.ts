import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file, one stand-in search directory and one
// stand-in answer directory, so every test that uses them starts with freshState(). Never run this file in the same
// command as e2e/ask-notes-with-sources.spec.ts or e2e/ask-within-one-course.spec.ts, which share the same stand-in state.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const ASK_API = "/api/admin/study-notes/ask/";
const POSTS_API = "/api/admin/blog-posts/";

type NoteContent = { title: string; course: string; text: string };
type PostContent = { slug: string; title: string; body: string; draft: boolean; excerpt: string; tags: string[]; coverAlt: string };
type PostInput = Partial<PostContent> & { slug: string; title: string; body: string };

const P_PUB: PostInput = {
  slug: "notes-on-postgres-indexing",
  title: "Notes on Postgres indexing",
  body: "A B-tree index speeds up equality and range lookups",
  draft: false,
};
const P_DRAFT: PostInput = {
  slug: "draft-thoughts-on-caching",
  title: "Draft thoughts on caching",
  body: "Stale-while-revalidate serves the old copy while a new one builds",
  draft: true,
};
const P_FILL: PostInput = {
  slug: "index-fill-factor",
  title: "Index fill factor",
  body: "The default fill factor is 90",
  draft: false,
};
const N_DB: NoteContent = { title: "Index types", course: "Databases", text: "A hash index only supports equality lookups" };
const Q_BTREE = "What does a B-tree index speed up?";
const Q_SWR = "What does stale-while-revalidate serve?";
const Q_FILL = "What is the default fill factor?";
const BUILT_PUB = "From your notes: A B-tree index speeds up equality and range lookups";
const BUILT_DRAFT = "From your notes: Stale-while-revalidate serves the old copy while a new one builds";
const INSTRUCTION = "Given a question about the owner's study notes, retrieve the note passages that answer it";
const PREFIXED = (q: string): string => "Instruct: " + INSTRUCTION + "\nQuery:" + q;

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({
    token: { ...claims },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
}

// Empties and recreates the search and answer stand-in directories.
function resetDirs(): void {
  expect(EMBED_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}

// The last full content the test saved for each post, so editPost can send every field.
const savedPosts = new Map<string, PostContent>();

function freshState(): void {
  dbReset();
  resetDirs();
  savedPosts.clear();
}

function mark(dir: string, name: string, content = ""): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
}

function unmark(dir: string, name: string): void {
  fs.rmSync(path.join(dir, name), { force: true });
}

function linesOf(file: string): unknown[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
}
const embedLines = (): { input: string[] }[] => linesOf(path.join(EMBED_DIR, "received.jsonl")) as { input: string[] }[];
const answerLines = (): { body: Record<string, unknown> }[] =>
  linesOf(path.join(ANSWER_DIR, "received.jsonl")) as { body: Record<string, unknown> }[];

function forget(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) fs.rmSync(path.join(dir, "received.jsonl"), { force: true });
}

function readDbText(): string {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return "";
  return fs.readFileSync(DB_FILE, "utf8");
}

function readDbFile(): Record<string, unknown> {
  const text = readDbText();
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}

function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}

type PostPart = { postSlug: string; ordinal: number; content: string };
const postParts = (): PostPart[] => (readDbFile().post_search_parts ?? []) as PostPart[];

function dbFix(): void {
  const { unreachable: _unreachable, ...rest } = readDbFile();
  void _unreachable;
  writeDbFile(rest);
}

function searchUp(): void {
  const { searchUnreachable: _searchUnreachable, ...rest } = readDbFile();
  void _searchUnreachable;
  writeDbFile(rest);
}

// Leave no switch behind: the markers of both stand-in directories and the two flags of the stand-in database.
test.afterEach(() => {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    if (dir === "") continue;
    for (const name of ["unset", "down", "delay-ms", "reply-text", "stop-reason", "refuse-text"]) unmark(dir, name);
  }
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbFix();
    searchUp();
  }
});

type Reply = { status: number; text: string; json: unknown };

async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  const res = await request.fetch(url, {
    method,
    headers: { cookie: await ownerCookie(), ...(data === undefined ? {} : { "content-type": "application/json" }) },
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

async function publicGet(request: APIRequestContext, url: string): Promise<Reply> {
  const res = await request.fetch(url, { method: "GET", maxRedirects: 0 });
  return { status: res.status(), text: await res.text(), json: null };
}

function contentOf(post: PostInput): PostContent {
  return {
    title: post.title,
    excerpt: post.excerpt ?? "Excerpt",
    date: "2026-03-01",
    slug: post.slug,
    tags: post.tags ?? [],
    draft: post.draft ?? false,
    featured: false,
    coverImage: "",
    coverAlt: post.coverAlt ?? "",
    body: post.body,
  } as PostContent;
}

async function savePost(request: APIRequestContext, post: PostInput): Promise<void> {
  const content = contentOf(post);
  const saved = await ownerSend(request, "POST", POSTS_API, { content });
  expect(saved.status, "post save status").toBe(200);
  expect(saved.json).toEqual({ id: post.slug });
  savedPosts.set(post.slug, content);
}

async function editPost(request: APIRequestContext, slug: string, patch: Partial<PostContent>): Promise<Reply> {
  const base = savedPosts.get(slug);
  expect(base, "the post was saved by this test").toBeTruthy();
  const content = { ...(base as PostContent), ...patch };
  const edited = await ownerSend(request, "PUT", POSTS_API + "?id=" + slug, { content });
  expect(edited.status, "post edit status").toBe(200);
  savedPosts.set(slug, content);
  return edited;
}

async function removePost(request: APIRequestContext, slug: string): Promise<void> {
  const removed = await ownerSend(request, "DELETE", POSTS_API + "?id=" + slug);
  expect(removed.status, "post delete status").toBe(200);
  savedPosts.delete(slug);
}

/** The owner `POST` of one note, then its set-up for searching; returns the note id. */
async function seedNote(request: APIRequestContext, note: NoteContent): Promise<string> {
  const saved = await ownerSend(request, "POST", API, { note });
  expect(saved.status, "note save status").toBe(200);
  const id = (saved.json as { id: string }).id;
  expect(id, "note id").toBeTruthy();
  const searching = await ownerSend(request, "POST", SEARCH_API + "?id=" + id);
  expect(searching.status, "set-up status").toBe(200);
  expect(searching.json).toEqual(expect.objectContaining({ searchable: true }));
  return id;
}

/** One request to the ask route with a raw body; `cookie` null sends none. */
async function rawAsk(request: APIRequestContext, cookie: string | null, raw: string): Promise<Reply> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie !== null) headers.cookie = cookie;
  const res = await request.fetch(ASK_API, { method: "POST", headers, data: raw, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

const askAll = async (request: APIRequestContext, question: string): Promise<Reply> =>
  rawAsk(request, await ownerCookie(), JSON.stringify({ question }));
const askAbout = async (request: APIRequestContext, question: string, course: string): Promise<Reply> =>
  rawAsk(request, await ownerCookie(), JSON.stringify({ question, course }));

type AnyAnswer = { status: string; answer: string; sources: { id: string; title: string; course?: string; status?: string }[] };
const titlesOf = (json: unknown): string[] => (json as AnyAnswer).sources.map((source) => source.title).sort();
const sortedById = (json: unknown): AnyAnswer["sources"] =>
  [...(json as AnyAnswer).sources].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** The user message content of the last request that reached the answer service. */
function lastContent(): string {
  const lines = answerLines();
  expect(lines.length, "the answer service got a request").toBeGreaterThan(0);
  const messages = lines[lines.length - 1].body.messages as { role: string; content: string }[];
  return messages[0].content;
}

test("E2E-01: a post is set up at question time, answers an all-courses question as a source with its status, and only its title and body leave", async ({ request }) => {
  freshState();
  await savePost(request, P_PUB);
  await savePost(request, P_DRAFT);
  forget();

  const first = await askAll(request, Q_BTREE);
  expect(first.status).toBe(200);
  expect(first.json).toEqual({
    status: "answered",
    answer: BUILT_PUB,
    sources: [{ id: "notes-on-postgres-indexing", title: "Notes on Postgres indexing", status: "Published" }],
  });
  const firstEmbeds = embedLines();
  expect(firstEmbeds).toHaveLength(3);
  expect(firstEmbeds[0].input).toEqual(["Draft thoughts on caching\n\nStale-while-revalidate serves the old copy while a new one builds"]);
  expect(firstEmbeds[1].input).toEqual(["Notes on Postgres indexing\n\nA B-tree index speeds up equality and range lookups"]);
  expect(firstEmbeds[2].input).toEqual([PREFIXED(Q_BTREE)]);
  const firstAnswers = answerLines();
  expect(firstAnswers).toHaveLength(1);
  const content = lastContent();
  expect(content).toBe(
    "Question: What does a B-tree index speed up?\n\nNotes:\n\n[1] Notes on Postgres indexing\nA B-tree index speeds up equality and range lookups",
  );
  for (const forbidden of ["Excerpt", "2026-03-01", "notes-on-postgres-indexing", "Stale-while-revalidate"]) {
    expect(content, `the answer request holds no ${forbidden}`).not.toContain(forbidden);
  }
  for (const embed of firstEmbeds) {
    for (const input of embed.input) {
      for (const forbidden of ["Excerpt", "2026-03-01", "notes-on-postgres-indexing"]) {
        expect(input, `an embed input holds no ${forbidden}`).not.toContain(forbidden);
      }
    }
  }

  forget();
  const second = await askAll(request, Q_SWR);
  expect(second.status).toBe(200);
  const secondJson = second.json as AnyAnswer;
  expect(secondJson.status).toBe("answered");
  expect(secondJson.answer).toBe(BUILT_DRAFT);
  expect(secondJson.sources).toEqual([{ id: "draft-thoughts-on-caching", title: "Draft thoughts on caching", status: "Draft" }]);
  expect(embedLines()).toHaveLength(1);
  expect(lastContent()).not.toContain("B-tree");
});

test("E2E-02: nothing of a post but its title and body, and nothing of any other section, profile or address, reaches either service", async ({ request }) => {
  freshState();
  const adminEmail = setting("ADMIN_EMAIL");
  expect(adminEmail, "the test run sets ADMIN_EMAIL").not.toBe("");
  await savePost(request, { ...P_PUB, excerpt: "MARK-EXCERPT-7f3a", tags: ["MARK-TAG-7f3a"], coverAlt: "MARK-ALT-7f3a" });
  const profile = await ownerSend(request, "PUT", "/api/admin/profile/", {
    name: "MARK-NAME-7f3a",
    headline: "MARK-HEADLINE-7f3a",
    about: ["MARK-ABOUT-7f3a"],
    photo: "",
    email: "mark-email-7f3a@example.test",
    resumeLink: "",
    socialLinks: [],
  });
  expect(profile.status, "profile save status").toBe(200);
  const experience = await ownerSend(request, "POST", "/api/admin/experience/", {
    position: 0,
    content: { year: "2022", title: "MARK-EXP-7f3a", company: "MARK-EXPCO-7f3a", duration: "2 years", description: "Did the work", details: [] },
  });
  expect(experience.status, "experience save status").toBe(200);
  const project = await ownerSend(request, "POST", "/api/admin/projects/", {
    position: 0,
    content: { title: "MARK-PROJ-7f3a", shortDesc: "x", description: [], tech: [], github: "", demo: "" },
  });
  expect(project.status, "project save status").toBe(200);
  const certification = await ownerSend(request, "POST", "/api/admin/certifications/", {
    position: 0,
    content: { name: "MARK-CERT-7f3a", icon: "/badges/a.png", url: "https://example.test/a" },
  });
  expect(certification.status, "certification save status").toBe(200);
  const stack = await ownerSend(request, "POST", "/api/admin/tech-stack/", {
    position: 0,
    content: { category: "MARK-STACK-7f3a", tools: [{ name: "Tool", icon: "/icons/t.svg" }] },
  });
  expect(stack.status, "tech stack save status").toBe(200);
  forget();

  const reply = await askAll(request, Q_BTREE);
  expect(reply.status).toBe(200);
  expect((reply.json as AnyAnswer).status).toBe("answered");
  expect(reply.text).not.toContain("MARK-");

  const wires: string[] = [];
  for (const embed of embedLines()) wires.push(...embed.input);
  const answers = answerLines();
  expect(answers.length, "the answer service got a request").toBeGreaterThan(0);
  for (const line of answers) wires.push((line.body.messages as { content: string }[])[0].content);
  expect(wires.length).toBeGreaterThan(0);
  for (const wire of wires) {
    for (const forbidden of ["MARK-", "2026-03-01", "Excerpt", "notes-on-postgres-indexing", adminEmail, "mallory", "@"]) {
      expect(wire, `no outside request holds ${forbidden}`).not.toContain(forbidden);
    }
  }
});

test("E2E-03: an edited post is set up again on the next question, and the old text is never used", async ({ request }) => {
  freshState();
  await savePost(request, P_FILL);
  await savePost(request, P_DRAFT);

  const before = await askAll(request, Q_FILL);
  expect(before.status).toBe(200);
  const beforeJson = before.json as AnyAnswer;
  expect(beforeJson.status).toBe("answered");
  expect(beforeJson.answer).toBe("From your notes: The default fill factor is 90");

  forget();
  await editPost(request, "index-fill-factor", { body: "The default fill factor is 100" });

  const after = await askAll(request, Q_FILL);
  expect(after.status).toBe(200);
  const afterJson = after.json as AnyAnswer;
  expect(afterJson.status).toBe("answered");
  expect(afterJson.answer).toBe("From your notes: The default fill factor is 100");
  expect(after.text).not.toContain("90");
  const embeds = embedLines();
  expect(embeds).toHaveLength(2);
  expect(embeds[0].input).toEqual(["Index fill factor\n\nThe default fill factor is 100"]);
  expect(embeds[1].input).toEqual([PREFIXED(Q_FILL)]);
  const content = lastContent();
  expect(content).toContain("100");
  expect(content).not.toContain("90");
  const mine = postParts().filter((part) => part.postSlug === "index-fill-factor");
  expect(mine.some((part) => part.content.includes("90"))).toBe(false);
  expect(mine.some((part) => part.content.includes("100"))).toBe(true);
});

test("E2E-04: a deleted post is never used, named or kept", async ({ request }) => {
  freshState();
  await savePost(request, P_PUB);

  const first = await askAll(request, Q_BTREE);
  expect(first.status).toBe(200);
  const firstJson = first.json as AnyAnswer;
  expect(firstJson.status).toBe("answered");
  expect(firstJson.sources).toHaveLength(1);

  await removePost(request, "notes-on-postgres-indexing");
  forget();

  const second = await askAll(request, Q_BTREE);
  expect(second.status).toBe(200);
  expect(second.json).toEqual({ status: "not-covered" });
  expect(second.json as object).not.toHaveProperty("sources");
  expect(second.text).not.toContain("Notes on Postgres indexing");
  expect(second.text).not.toContain("B-tree");
  expect(answerLines()).toHaveLength(0);
  expect(embedLines()).toHaveLength(1);
  expect(postParts().filter((part) => part.postSlug === "notes-on-postgres-indexing")).toHaveLength(0);
});

test("E2E-05: a one-course question never reads or sets up a post", async ({ request }) => {
  freshState();
  const idDb = await seedNote(request, N_DB);
  await savePost(request, P_PUB);

  const all = await askAll(request, Q_BTREE);
  expect(all.status).toBe(200);
  expect((all.json as AnyAnswer).status).toBe("answered");
  expect(titlesOf(all.json)).toEqual(["Index types", "Notes on Postgres indexing"]);

  await savePost(request, P_DRAFT);
  forget();

  const scoped = await askAbout(request, Q_BTREE, "Databases");
  expect(scoped.status).toBe(200);
  const scopedJson = scoped.json as AnyAnswer;
  expect(scopedJson.status).toBe("answered");
  expect(scopedJson.sources).toEqual([{ id: idDb, title: "Index types", course: "Databases" }]);
  const content = lastContent();
  expect(content).toContain("A hash index only supports equality lookups");
  expect(content.startsWith("Question: " + Q_BTREE + "\n\nNotes:\n")).toBe(true);
  const notesBlock = content.slice(content.indexOf("Notes:"));
  expect(notesBlock).toContain("Index types");
  expect(notesBlock).not.toContain("B-tree");
  expect(notesBlock).not.toContain("Notes on Postgres indexing");
  expect(content).not.toContain("equality and range lookups");
  expect(content).not.toContain("Draft thoughts on caching");
  expect(embedLines()).toHaveLength(1);
  expect([...new Set(postParts().map((part) => part.postSlug))]).toEqual(["notes-on-postgres-indexing"]);
});

test("E2E-06: notes and posts are ranked together, and equal titles or ids never collide", async ({ request }) => {
  freshState();
  const idDb = await seedNote(request, N_DB);
  await savePost(request, P_PUB);

  const first = await askAll(request, Q_BTREE);
  expect(first.status).toBe(200);
  const firstJson = first.json as AnyAnswer;
  expect(firstJson.status).toBe("answered");
  expect(firstJson.sources).toHaveLength(2);
  const byTitle = [...firstJson.sources].sort((a, b) => (a.title < b.title ? -1 : 1));
  expect(byTitle).toEqual([
    { id: idDb, title: "Index types", course: "Databases" },
    { id: "notes-on-postgres-indexing", title: "Notes on Postgres indexing", status: "Published" },
  ]);

  freshState();
  await savePost(request, { slug: "twin-one", title: "Twin post", body: "Twin content about caching layers" });
  await savePost(request, { slug: "twin-two", title: "Twin post", body: "Twin content about caching tiers" });

  const second = await askAll(request, "What is twin content about caching?");
  expect(second.status).toBe(200);
  const secondJson = second.json as AnyAnswer;
  expect(secondJson.status).toBe("answered");
  expect(secondJson.sources).toHaveLength(2);
  expect(sortedById(secondJson)).toEqual([
    { id: "twin-one", title: "Twin post", status: "Published" },
    { id: "twin-two", title: "Twin post", status: "Published" },
  ]);
  const content = lastContent();
  expect(content).toContain("Twin content about caching layers");
  expect(content).toContain("Twin content about caching tiers");
});

test("E2E-07: a post that cannot be set up fails the whole question as unavailable, writes nothing and leaves the post alone", async ({ request }) => {
  const causes: { name: string; set: () => void; clear: () => void }[] = [
    { name: "down", set: () => mark(EMBED_DIR, "down", ""), clear: () => unmark(EMBED_DIR, "down") },
    { name: "unset", set: () => mark(EMBED_DIR, "unset", ""), clear: () => unmark(EMBED_DIR, "unset") },
    { name: "refuse-text", set: () => mark(EMBED_DIR, "refuse-text", "B-tree"), clear: () => unmark(EMBED_DIR, "refuse-text") },
  ];
  type Stored = { slug: string };
  for (const cause of causes) {
    freshState();
    await savePost(request, P_PUB);
    forget();
    const before = readDbFile();
    const storedBefore = ((before.blog_posts ?? []) as Stored[]).find((post) => post.slug === "notes-on-postgres-indexing");
    expect(storedBefore, `the saved post is stored (${cause.name})`).toBeTruthy();

    cause.set();
    const failed = await askAll(request, Q_BTREE);
    expect(failed.status, `status (${cause.name})`).toBe(503);
    expect(failed.json, `body (${cause.name})`).toEqual({ error: "unavailable" });
    for (const word of ["answered", "not-covered", "From your notes", "sources"]) {
      expect(failed.text, `no ${word} (${cause.name})`).not.toContain(word);
    }
    expect(answerLines(), `no answer request (${cause.name})`).toHaveLength(0);
    expect(postParts(), `no stored pieces (${cause.name})`).toHaveLength(0);
    const storedAfter = ((readDbFile().blog_posts ?? []) as Stored[]).find((post) => post.slug === "notes-on-postgres-indexing");
    expect(storedAfter, `the post is untouched (${cause.name})`).toEqual(storedBefore);

    cause.clear();
    const again = await askAll(request, Q_BTREE);
    expect(again.status, `status after the cause is gone (${cause.name})`).toBe(200);
    expect((again.json as AnyAnswer).status).toBe("answered");
    expect(titlesOf(again.json)).toEqual(["Notes on Postgres indexing"]);
  }
});

test("E2E-08: a visitor or a signed-in stranger is refused before any read, and a draft is never public", async ({ request }) => {
  freshState();
  await savePost(request, P_DRAFT);
  forget();
  const before = readDbText();
  const body = '{"question":"What does stale-while-revalidate serve?"}';

  const anonymous = await rawAsk(request, null, body);
  expect(anonymous.status).toBe(401);
  expect(anonymous.json).toEqual({ error: "not-signed-in" });
  const stranger = await rawAsk(request, await otherCookie(), body);
  expect(stranger.status).toBe(403);
  expect(stranger.json).toEqual({ error: "not-allowed" });
  const broken = await rawAsk(request, null, "not json{");
  expect(broken.status).toBe(401);
  expect(broken.json).toEqual({ error: "not-signed-in" });
  for (const reply of [anonymous, stranger, broken]) {
    expect(reply.text).not.toContain("Stale-while-revalidate");
    expect(reply.text).not.toContain("Draft thoughts");
  }
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);
  expect(readDbText()).toBe(before);

  const publicUrls = ["/blog/", "/rss.xml", "/sitemap.xml", "/api/admin/blog-posts/published/"];
  const checkPublic = async (when: string): Promise<void> => {
    for (const url of publicUrls) {
      const reply = await publicGet(request, url);
      expect(reply.text, `${url} ${when} holds no draft title`).not.toContain("Draft thoughts on caching");
      expect(reply.text, `${url} ${when} holds no draft address`).not.toContain("draft-thoughts-on-caching");
    }
  };
  await checkPublic("before the owner's question");
  const owner = await askAll(request, Q_SWR);
  expect(owner.status).toBe(200);
  await checkPublic("after the owner's question");
});

test("E2E-09: a post's label follows its status at once, with no new set-up", async ({ request }) => {
  freshState();
  await savePost(request, P_PUB);

  const published = await askAll(request, Q_BTREE);
  expect(published.status).toBe(200);
  expect((published.json as AnyAnswer).sources.map((source) => source.status)).toEqual(["Published"]);

  forget();
  await editPost(request, "notes-on-postgres-indexing", { draft: true });
  const draft = await askAll(request, Q_BTREE);
  expect(draft.status).toBe(200);
  expect((draft.json as AnyAnswer).sources).toEqual([{ id: "notes-on-postgres-indexing", title: "Notes on Postgres indexing", status: "Draft" }]);
  expect(embedLines()).toHaveLength(1);

  forget();
  await editPost(request, "notes-on-postgres-indexing", { draft: false });
  const again = await askAll(request, Q_BTREE);
  expect(again.status).toBe(200);
  expect((again.json as AnyAnswer).sources.map((source) => source.status)).toEqual(["Published"]);
  expect(embedLines()).toHaveLength(1);
});

test("E2E-10: a post already set up is not sent again, and with no posts nothing is stored", async ({ request }) => {
  freshState();
  await savePost(request, P_PUB);

  const first = await askAll(request, Q_BTREE);
  expect(first.status).toBe(200);
  expect(embedLines()).toHaveLength(2);
  const stored = JSON.stringify(postParts());
  expect(postParts().length).toBeGreaterThan(0);

  forget();
  const second = await askAll(request, Q_BTREE);
  expect(second.status).toBe(200);
  expect((second.json as AnyAnswer).status).toBe("answered");
  const embeds = embedLines();
  expect(embeds).toHaveLength(1);
  expect(embeds[0].input).toEqual([PREFIXED(Q_BTREE)]);
  expect(JSON.stringify(postParts())).toBe(stored);

  freshState();
  forget();
  const empty = await askAll(request, Q_BTREE);
  expect(empty.status).toBe(200);
  expect(empty.json).toEqual({ status: "not-covered" });
  expect(embedLines()).toHaveLength(1);
  expect(readDbFile()).not.toHaveProperty("post_search_parts");
});

test("E2E-11: one post that cannot be set up fails the question, and the posts set up before it stay set up", async ({ request }) => {
  freshState();
  await savePost(request, { slug: "alpha-post", title: "Alpha post", body: "Alpha covers caching layers" });
  await savePost(request, { slug: "beta-post", title: "Beta post", body: "Beta covers caching tiers REFUSEME" });
  mark(EMBED_DIR, "refuse-text", "REFUSEME");
  forget();

  const failed = await askAll(request, "What covers caching?");
  expect(failed.status).toBe(503);
  expect(failed.json).toEqual({ error: "unavailable" });
  const slugs = postParts().map((part) => part.postSlug);
  expect(slugs).toContain("alpha-post");
  expect(slugs).not.toContain("beta-post");

  unmark(EMBED_DIR, "refuse-text");
  forget();
  const retried = await askAll(request, "What covers caching?");
  expect(retried.status).toBe(200);
  const json = retried.json as AnyAnswer;
  expect(json.status).toBe("answered");
  expect(titlesOf(json)).toEqual(["Alpha post", "Beta post"]);
  const embeds = embedLines();
  expect(embeds).toHaveLength(2);
  expect(embeds[0].input).toEqual(["Beta post\n\nBeta covers caching tiers REFUSEME"]);
  expect(embeds[1].input).toEqual([PREFIXED("What covers caching?")]);
  for (const embed of embeds) {
    for (const input of embed.input) expect(input).not.toContain("Alpha covers");
  }
});

test("E2E-12: a slow search service ends the question in a few seconds as unavailable", async ({ request }) => {
  test.setTimeout(60000);
  freshState();
  await savePost(request, P_PUB);
  mark(EMBED_DIR, "delay-ms", "20000");
  forget();

  const started = Date.now();
  const slow = await askAll(request, Q_BTREE);
  const elapsed = Date.now() - started;
  expect(slow.status).toBe(503);
  expect(slow.json).toEqual({ error: "unavailable" });
  expect(elapsed, "the question waited for the set-up budget").toBeGreaterThanOrEqual(3000);
  expect(elapsed, "the question did not wait for the whole delay").toBeLessThanOrEqual(9500);
  expect(answerLines()).toHaveLength(0);

  unmark(EMBED_DIR, "delay-ms");
  const fast = await askAll(request, Q_BTREE);
  expect(fast.status).toBe(200);
  expect((fast.json as AnyAnswer).status).toBe("answered");
});

test("E2E-13: a post whose title and body cut into no pieces is skipped, never sent and never blocking", async ({ request }) => {
  freshState();
  writeDbFile({ ...readDbFile(), blog_posts: [{ slug: "bare-post", status: "draft", data: { title: "Bare post" } }] });
  forget();

  const reply = await askAll(request, "What is a bare post?");
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ status: "not-covered" });
  expect(embedLines()).toHaveLength(1);
  expect(postParts()).toHaveLength(0);
});

test("E2E-14: an edit saved while the search service is down is kept, and the next question that can reach it uses the new text", async ({ request }) => {
  freshState();
  await savePost(request, P_FILL);
  const first = await askAll(request, Q_FILL);
  expect((first.json as AnyAnswer).status).toBe("answered");

  mark(EMBED_DIR, "down", "");
  const edited = await editPost(request, "index-fill-factor", { body: "The default fill factor is 100" });
  expect(edited.status).toBe(200);
  const stored = await ownerSend(request, "GET", POSTS_API + "?slug=index-fill-factor");
  expect(stored.status).toBe(200);
  expect(stored.text).toContain("The default fill factor is 100");

  forget();
  const failed = await askAll(request, Q_FILL);
  expect(failed.status).toBe(503);
  expect(failed.json).toEqual({ error: "unavailable" });
  expect(failed.text).not.toContain("90");
  expect(failed.text).not.toContain("100");
  expect(answerLines()).toHaveLength(0);

  unmark(EMBED_DIR, "down");
  const recovered = await askAll(request, Q_FILL);
  expect(recovered.status).toBe(200);
  const json = recovered.json as AnyAnswer;
  expect(json.status).toBe("answered");
  expect(json.answer).toBe("From your notes: The default fill factor is 100");
});

test("E2E-15: the note searching status and the rebuild stay notes-only", async ({ request }) => {
  freshState();
  const idDb = await seedNote(request, N_DB);
  await savePost(request, P_PUB);
  forget();

  const status = await ownerSend(request, "GET", SEARCH_API);
  expect(status.status).toBe(200);
  expect(status.text).toContain(idDb);
  expect(status.text).not.toContain("notes-on-postgres-indexing");

  const rebuild = await ownerSend(request, "POST", SEARCH_API);
  expect(rebuild.status).toBe(200);
  const embeds = embedLines();
  expect(embeds.length).toBeGreaterThanOrEqual(1);
  for (const embed of embeds) {
    for (const input of embed.input) expect(input, "a rebuild sends only note text").not.toContain("B-tree");
  }
  expect(readDbFile()).not.toHaveProperty("post_search_parts");
});

test("E2E-16: asking changes no saved post, no edit time, no saved version and no publish record", async ({ request }) => {
  freshState();
  await savePost(request, P_PUB);
  await savePost(request, P_DRAFT);
  await editPost(request, "notes-on-postgres-indexing", { excerpt: "Edited" });

  const { post_search_parts: _parts, ...stateBefore } = readDbFile();
  void _parts;
  const postsBefore = await ownerSend(request, "GET", POSTS_API);
  const publishBefore = await ownerSend(request, "GET", "/api/admin/publish/status/");
  expect(postsBefore.status).toBe(200);
  expect(publishBefore.status).toBe(200);

  const first = await askAll(request, Q_BTREE);
  expect((first.json as AnyAnswer).status).toBe("answered");
  const second = await askAll(request, Q_SWR);
  expect((second.json as AnyAnswer).status).toBe("answered");

  const { post_search_parts: _partsAfter, ...stateAfter } = readDbFile();
  void _partsAfter;
  expect(stateAfter).toEqual(stateBefore);
  const postsAfter = await ownerSend(request, "GET", POSTS_API);
  const publishAfter = await ownerSend(request, "GET", "/api/admin/publish/status/");
  expect(postsAfter.text).toBe(postsBefore.text);
  expect(publishAfter.text).toBe(publishBefore.text);
});

function gitGrep(args: string[]): string[] {
  const result = spawnSync("git", ["grep", "--untracked", ...args], { cwd: process.cwd(), encoding: "utf8" });
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .sort();
}

test("E2E-17: the post set-up and the combined read sit in the named files, with the owner check first and the outside services reached from their own modules only", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");

  const store = read("src/lib/server/postSearchStore.ts");
  expect(store.trimStart().startsWith('import "server-only";')).toBe(true);
  for (const needed of [
    "export async function readyPostSearch",
    "splitNote(",
    "partInput",
    "noteHashOf(",
    "embedTexts(",
    "@/lib/server/database",
    "@/lib/server/embedding",
    "@/lib/server/noteParts",
  ]) {
    expect(store, `postSearchStore.ts holds ${needed}`).toContain(needed);
  }
  for (const forbidden of ["fetch(", "process.env", "console.", 'from "postgres"', "maxDuration"]) {
    expect(store, `postSearchStore.ts holds no ${forbidden}`).not.toContain(forbidden);
  }
  for (const forbidden of ["anthropic", "deepinfra"]) {
    expect(store.toLowerCase(), `postSearchStore.ts names no ${forbidden}`).not.toContain(forbidden);
  }

  const ask = read("src/lib/server/askStore.ts");
  expect(ask.trimStart().startsWith('import "server-only";')).toBe(true);
  for (const needed of ["readyPostSearch(", "includePosts", "courseKey(", "checkCourse(", "noteIds", "course-empty"]) {
    expect(ask, `askStore.ts holds ${needed}`).toContain(needed);
  }
  const embedAt = ask.indexOf("await embedQuestion(");
  expect(embedAt).toBeGreaterThan(-1);
  expect(ask.indexOf("await readyPostSearch(")).toBeGreaterThan(-1);
  expect(ask.indexOf("await readyPostSearch(")).toBeLessThan(embedAt);
  expect(ask.indexOf("await readNoteSummaries(")).toBeGreaterThan(-1);
  expect(ask.indexOf("await readNoteSummaries(")).toBeLessThan(embedAt);
  for (const forbidden of ["fetch(", "process.env", "console.", "writeFile", "appendFile", "Anthropic"]) {
    expect(ask, `askStore.ts holds no ${forbidden}`).not.toContain(forbidden);
  }

  const sql = read("src/lib/server/noteSearchSql.ts");
  expect(sql.trimStart().startsWith('import "server-only";')).toBe(true);
  const seven = "$7::text is null or n.id in (select jsonb_array_elements_text($7::text::jsonb))";
  expect(sql).toContain(seven);
  expect(sql.indexOf(seven)).toBeLessThan(sql.indexOf("p.note_hash = encode("));
  for (const needed of ["$8::boolean", "union all", "post_search_parts", "limit $6"]) {
    expect(sql, `noteSearchSql.ts holds ${needed}`).toContain(needed);
  }

  const database = read("src/lib/server/database.ts");
  const from = database.indexOf("async function ensureSchema");
  const to = database.indexOf("async function run<T>");
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  const schemaPart = database.slice(from, to);
  for (const forbidden of ["NOTE_SEARCH", "study_note_parts", "POST_SEARCH", "post_search_parts"]) {
    expect(schemaPart, `ensureSchema holds no ${forbidden}`).not.toContain(forbidden);
  }
  for (const needed of ["readPostSearchStates", "deleteOrphanPostParts", "writePostParts", "includePosts", "PUBLISH_SCHEMA_STATEMENTS", "noteIds"]) {
    expect(database, `database.ts holds ${needed}`).toContain(needed);
  }

  const route = read("src/app/api/admin/study-notes/ask/route.ts");
  expect(route).toContain('export const dynamic = "force-dynamic"');
  expect(route).toMatch(/export\s+(?:async\s+)?function\s+POST\b/);
  expect(route.indexOf("getPanelState(")).toBeGreaterThan(-1);
  expect(route.indexOf("getPanelState(")).toBeLessThan(route.indexOf("request.json("));
  for (const forbidden of ["GET", "PUT", "PATCH", "DELETE", "maxDuration", "preferredRegion", "fetch(", "console.", "blog", "postSearch"]) {
    expect(route, `the ask route holds no ${forbidden}`).not.toContain(forbidden);
  }

  expect(gitGrep(["-l", "post_search_parts", "--", "src"])).toEqual(["src/lib/server/database.ts", "src/lib/server/noteSearchSql.ts"]);
  expect(gitGrep(["-il", "anthropic", "--", "src"])).toEqual(["src/lib/server/answer.ts"]);
  expect(gitGrep(["-il", "deepinfra", "--", "src"])).toEqual(["src/lib/server/embedding.ts"]);
  expect(gitGrep(["-n", "maxDuration", "--", "src"])).toEqual([]);
  const consoleFiles = gitGrep(["-l", "console\\.", "--", "src"]);
  for (const file of consoleFiles) {
    expect(["src/lib/auth.ts", "src/lib/server/database.ts", "src/lib/server/storage.ts"], `${file} may use console.`).toContain(file);
  }
  expect(gitGrep(["-l", 'from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);
});

test("E2E-18: one new migration creates the post table, safe to run twice, with no link to the posts table", async () => {
  const dir = path.join(process.cwd(), "supabase/migrations");
  const names = fs.readdirSync(dir);
  const postMigrations = names.filter((name) => /^\d{14}_post_search_parts\.sql$/.test(name));
  expect(postMigrations).toHaveLength(1);
  expect(postMigrations[0] > "20261206000000_note_search_parts.sql").toBe(true);
  expect(names.filter((name) => name.endsWith("_note_search_parts.sql"))).toHaveLength(1);

  const migration = fs.readFileSync(path.join(dir, postMigrations[0]), "utf8");
  const lower = migration.toLowerCase();
  expect(lower).toContain("create extension if not exists vector");
  expect(lower).toContain("create table if not exists post_search_parts (");
  expect(lower).toContain("enable row level security");
  const code = lower
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  for (const forbidden of ["references", "foreign key", "drop ", "delete ", "alter table blog_posts", "create index", "blog_posts"]) {
    expect(code, `the migration holds no ${forbidden}`).not.toContain(forbidden);
  }

  const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
  const start = migration.indexOf("create table if not exists post_search_parts");
  expect(start).toBeGreaterThan(-1);
  const statement = collapse(migration.slice(start, migration.indexOf(";", start)));

  const sql = fs.readFileSync(path.join(process.cwd(), "src/lib/server/noteSearchSql.ts"), "utf8");
  const sqlStart = sql.indexOf("create table if not exists post_search_parts");
  expect(sqlStart).toBeGreaterThan(-1);
  const sqlEnd = sql.slice(sqlStart).search(/["'`]/);
  expect(sqlEnd).toBeGreaterThan(-1);
  expect(statement).toBe(collapse(sql.slice(sqlStart, sqlStart + sqlEnd)));

  const workflow = fs.readFileSync(path.join(process.cwd(), ".github/workflows/database.yml"), "utf8");
  expect(workflow).toContain("pgvector/pgvector:pg17");
});
