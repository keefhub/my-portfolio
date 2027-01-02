import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for "the Overview assistant fills in what the owner left out". Ids: §5.n = hard constraint n,
// §6.n = definition-of-done line n of docs/requirements/assistant-fills-missing-fields-intent.md. The answer service
// is the stand-in the slice specs use (scripted replies, recorded requests).
test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const PANEL = "/bright-warm-greenhouse/";
const ROUTE = "/api/admin/assistant/";
const TASKS = "/api/admin/tasks/";
const TAGS = "/api/admin/tasks/tags/";
const CHECKLIST = "/api/admin/tasks/checklist/";
const COLUMNS = "/api/admin/tasks/columns/";
const TASK_NOTES = "/api/admin/tasks/notes/";
const TIME = "/api/admin/tasks/time/";
const CERTS = "/api/admin/certifications/";
const POSTS = "/api/admin/blog-posts/";
const STUDY = "/api/admin/study-notes/";
const SUBS = "/api/admin/subscriptions/";
const EXP = "/api/admin/experience/";
const PROJ = "/api/admin/projects/";
const TECH = "/api/admin/tech-stack/";
const PROFILE = "/api/admin/profile/";
const STATUS = "/api/admin/publish/status/";
const PUBLISH = "/api/admin/publish/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER: Claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const OTHER: Claims = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.writeFileSync(DB_FILE, JSON.stringify({ taskTimeNow: "2026-12-11T02:00:00.000Z", taskFinishNow: "2026-12-11T02:00:00.000Z" }));
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}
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
const textOf = (content: unknown): string =>
  typeof content === "string" ? content : (content as { text?: string }[]).map((c) => c.text ?? "").join("");
const firstUserText = (): string => {
  const calls = received();
  expect(calls).toHaveLength(1);
  return textOf((calls[0].body.messages as { content: unknown }[])[0].content);
};

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown, raw?: string): Promise<Reply> {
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
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);
const ownerPost = (request: APIRequestContext, body: unknown): Promise<Reply> => ownerSend(request, "POST", ROUTE, body);
const ownerAsk = (request: APIRequestContext, instruction: string, turns?: { instruction: string; reply: string }[]): Promise<Reply> =>
  ownerPost(request, turns ? { instruction, turns } : { instruction });
async function ask(request: APIRequestContext, instruction: string, reply: unknown): Promise<Reply> {
  setReply(reply);
  const r = await ownerAsk(request, instruction);
  expect(r.status, instruction).toBe(200);
  return r;
}

// ---- fixtures ----
const I_TASK = "add a task to renew the domain";
const DESC = "Renew the domain registration before it expires and check that the DNS records still point to the site.";
const STEPS = ["Log in to the registrar", "Renew the domain for one year", "Check the DNS records"];
const R_TASK: Record<string, unknown> = {
  kind: "task",
  title: "Renew the domain",
  description: DESC,
  priority: "medium",
  points: 2,
  due: { weekday: "friday" },
  tags: ["admin", "domains"],
  checklist: STEPS,
  more: false,
};
const MARKED = ["description", "priority", "points", "dueDate", "tags", "checklist"];
const UNAVAILABLE_MSG = "The assistant is not available right now. Nothing was changed.";
const UNCLEAR_TASK = "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.";

const CP = { name: "AWS Cloud Practitioner", icon: "/certs/aws-cp.png", url: "https://example.com/old" };
const SA = { name: "AWS Solutions Architect", icon: "/certs/aws.png", url: "https://example.com/aws-sa" };
const LINK_Q = "change the link of the AWS certification to https://example.com/aws-2028";
const R_LINK = { kind: "cert-edit", target: "AWS", set: { link: "https://example.com/aws-2028" }, leftOut: [] };
const QTEXT = 'Which certification do you mean: "AWS Cloud Practitioner" or "AWS Solutions Architect"? Nothing was changed.';

const I_EXP = "add a job: Cloud Engineer at Acme Pte Ltd, March 2024 to now";
const DX = "Builds and runs cloud infrastructure for the company's services.";
const R_EXP = {
  kind: "list-add",
  section: "experience",
  fields: { title: "Cloud Engineer", company: "Acme Pte Ltd", start: "2024-03", end: null, current: true, description: DX, details: ["Automates deployments", "Monitors service health"] },
  leftOut: [],
};
const I_PROJ = "add a project called Greenhouse Monitor, a Raspberry Pi that logs soil moisture";
const R_PROJ = {
  kind: "list-add",
  section: "projects",
  fields: {
    title: "Greenhouse Monitor",
    description: "A Raspberry Pi that logs soil moisture and shows the readings on a small page.",
    tech: ["Python", "Raspberry Pi", "SQLite"],
    github: null,
    demo: null,
  },
  leftOut: [],
};
const I_TECH = "add a tech stack category Cloud";
const R_TECH = { kind: "list-add", section: "tech-stack", fields: { category: "Cloud", tools: ["AWS", "Azure", "Google Cloud", "Terraform"] }, leftOut: [] };
const I_CERT = "add a certification AWS Cloud Practitioner";
const R_CERT = { kind: "cert-add", name: "AWS Cloud Practitioner", link: null, badge: null, leftOut: [] };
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
const I_HEAD = "make my headline stronger";
const R_HEAD = { kind: "profile-edit", set: { headline: "Engineer who ships careful, reliable software" }, leftOut: [] };
const I_POST = "write a post about what I check before a release";
const BODY1 = "## Why I check\n\n- What goes wrong without checks\n\n## What I check\n\n- The build\n- The tests";
const R_POST = {
  kind: "post-add",
  title: "My pre-release checklist",
  address: null,
  excerpt: "The checks I run before a release goes out.",
  tags: ["release", "testing"],
  date: null,
  body: BODY1,
  leftOut: [],
};
const I_NOTE = "add a note under course Networking: a /24 has 256 addresses, 254 usable; a /30 has 4 addresses, 2 usable";
const R_NOTE = {
  kind: "note-add",
  title: "Subnet sizes",
  course: "Networking",
  text: "## Address counts\n\n- A /24 has 256 addresses, 254 usable\n- A /30 has 4 addresses, 2 usable",
  leftOut: [],
};
const subReply = (o: Record<string, unknown>) => ({ kind: "sub-add", name: "Netflix", price: null, currency: null, period: null, day: null, month: null, leftOut: [], ...o });
const I_SUB = "add spotify, SGD 9.99, renews on the 5th";
const R_SUB = subReply({ name: "Spotify", price: 9.99, currency: "SGD", period: "monthly", day: 5 });

// ---- helpers over the app's own routes ----
async function board(request: APIRequestContext, tags: string[] = ["admin", "infra"]): Promise<void> {
  expect((await ownerSend(request, "GET", COLUMNS)).status).toBe(200);
  for (const name of tags) expect((await ownerSend(request, "POST", TAGS, { name, colour: 1 })).status).toBe(200);
}
async function firstColumn(request: APIRequestContext): Promise<string> {
  return ((await ownerSend(request, "GET", COLUMNS)).json as { columns: { id: string }[] }).columns[0].id;
}
async function seedTask(request: APIRequestContext, title: string, extra: Record<string, unknown> = {}): Promise<string> {
  const r = await ownerSend(request, "POST", TASKS, { columnId: await firstColumn(request), title, description: "", priority: "medium", dueDate: null, ...extra });
  expect(r.status).toBe(200);
  return (r.json as { task: { id: string } }).task.id;
}
async function seedList(request: APIRequestContext, url: string, content: unknown, position: number): Promise<string> {
  const r = await ownerSend(request, "POST", url, { position, content });
  expect(r.status, r.text).toBe(200);
  return String((r.json as { id: unknown }).id);
}
const tasksOf = async (request: APIRequestContext): Promise<{ id: string; title: string; priority: string; points: number | null; dueDate: string | null; description: string }[]> =>
  ((await ownerSend(request, "GET", TASKS)).json as { tasks: never[] }).tasks;
const tagNames = async (request: APIRequestContext): Promise<string[]> =>
  ((await ownerSend(request, "GET", TAGS)).json as { tags: { name: string }[] }).tags.map((t) => t.name);
const itemsOf = async (request: APIRequestContext, taskId: string): Promise<string[]> =>
  ((await ownerSend(request, "GET", CHECKLIST)).json as { items: { taskId: string; text: string }[] }).items.filter((i) => i.taskId === taskId).map((i) => i.text);
const subsOf = async (request: APIRequestContext): Promise<unknown[]> => ((await ownerSend(request, "GET", SUBS)).json as { subscriptions: unknown[] }).subscriptions;
async function everything(request: APIRequestContext): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const url of [TASKS, TAGS, CHECKLIST, CERTS, POSTS, STUDY, SUBS, EXP, PROJ, TECH, PROFILE, STATUS]) out.push((await ownerSend(request, "GET", url)).json);
  return out;
}

type Recorded = { method: string; path: string; host: string; body: string | null };
async function ownerPage(browser: Browser, viewport?: { width: number; height: number }) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname + u.search, host: u.host, body: r.postData() });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, context, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const sub = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const marks = (scope: Locator): Locator => scope.getByText("Suggested", { exact: true });
const valueOf = (group: Locator, label: string): Locator =>
  group.locator("dt", { hasText: new RegExp("^" + label + "$") }).locator("xpath=following-sibling::dd[1]");
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const routePosts = (requests: Recorded[]): Recorded[] => requests.filter((r) => r.method === "POST" && r.path === ROUTE);
const writesOutsideRoute = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET" && r.path !== ROUTE).map((r) => r.method + " " + r.path.split("?")[0]);

test.beforeEach(() => reset());

// ------------------------------------------------------------------ §6 definition of done

test("E2E-ACC-01: a one-line task instruction shows a proposal with suggested description, priority, points, checklist and existing tags, and after Approve the board holds them (§6.1)", async ({ browser, request }) => {
  await board(request);
  setReply(R_TASK);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, I_TASK);
  const card = grp(page, "Proposed task");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Renew the domain");
  for (const label of ["Description", "Priority", "Points", "Due date", "Tags", "Checklist"]) await expect(valueOf(card, label)).toContainText("Suggested");
  await expect(marks(card)).toHaveCount(6);
  await expect(valueOf(card, "Tags")).toContainText("admin");
  expect(await tasksOf(request)).toEqual([]);
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText("Task added to the Tasks board.");
  const tasks = await tasksOf(request);
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({ title: "Renew the domain", description: DESC, priority: "medium", points: 2, dueDate: "2026-12-18" });
  expect((await itemsOf(request, tasks[0].id)).sort()).toEqual([...STEPS].sort());
  const tj = (await ownerSend(request, "GET", TAGS)).json as { tags: { id: string; name: string }[]; links: { taskId: string; tagId: string }[] };
  expect(tj.links.filter((l) => l.taskId === tasks[0].id).map((l) => tj.tags.find((t) => t.id === l.tagId)?.name)).toEqual(["admin"]);
  await close();
});

test("E2E-ACC-02: replying 'make it urgent and drop the checklist' updates the same proposal, and nothing is saved until Approve (§6.2)", async ({ browser, request }) => {
  await board(request);
  setReply(R_TASK);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, I_TASK);
  await expect(grp(page, "Proposed task")).toHaveCount(1);
  setReply({ ...R_TASK, priority: "urgent", checklist: [] });
  await sendInstruction(page, "make it urgent and drop the checklist");
  const cards = grp(page, "Proposed task");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("Replaced");
  await expect(cards.first().getByRole("button")).toHaveCount(0);
  const last = cards.last();
  await expect(valueOf(last, "Priority")).toContainText("Urgent");
  await expect(valueOf(last, "Priority")).not.toContainText("Suggested");
  await expect(last.locator("dt", { hasText: /^Checklist$/ })).toHaveCount(0);
  await expect(last).toContainText("Renew the domain");
  expect(await tasksOf(request)).toEqual([]);
  expect(writesOutsideRoute(requests)).toEqual([]);
  // the follow-up carried the first exchange back to the model
  const calls = received();
  expect(calls).toHaveLength(2);
  const m = calls[1].body.messages as { role: string; content: unknown }[];
  expect(m).toHaveLength(3);
  expect(textOf(m[1].content)).toBe(JSON.stringify(R_TASK));
  expect(textOf(m[2].content).endsWith("Instruction: make it urgent and drop the checklist")).toBe(true);
  await btn(last, "Approve").click();
  await expect(logOf(page)).toContainText("Task added to the Tasks board.");
  const tasks = await tasksOf(request);
  expect(tasks).toHaveLength(1);
  expect(tasks[0].priority).toBe("urgent");
  expect(await itemsOf(request, tasks[0].id)).toEqual([]);
  await close();
});

test("E2E-ACC-03: an add for experience, project, tech stack, profile, blog draft, study note and subscription shows its fields filled and marked, and a certification add shows only what was typed (§6.3)", async ({ browser, request }) => {
  await seedList(request, PROJ, { title: "Seed project", shortDesc: "x", description: ["y"], tech: ["Go"], github: "", demo: "" }, 0);
  expect((await ownerSend(request, "PUT", PROFILE, PR1)).status).toBe(200);
  const before = await everything(request);
  const { page, close } = await ownerPage(browser);
  const cases: { instruction: string; reply: unknown; name: string; rows: string[] }[] = [
    { instruction: I_EXP, reply: R_EXP, name: "Proposed experience entry", rows: [DX, "Automates deployments"] },
    { instruction: I_PROJ, reply: R_PROJ, name: "Proposed project", rows: ["Greenhouse Monitor", "Raspberry Pi"] },
    { instruction: I_TECH, reply: R_TECH, name: "Proposed tech stack category", rows: ["Terraform"] },
    { instruction: I_HEAD, reply: R_HEAD, name: "Proposed profile change", rows: ["Engineer who ships careful, reliable software"] },
    { instruction: I_POST, reply: R_POST, name: "Proposed post", rows: ["My pre-release checklist", "Draft"] },
    { instruction: I_NOTE, reply: R_NOTE, name: "Proposed note", rows: ["Subnet sizes", "Networking"] },
    { instruction: I_SUB, reply: R_SUB, name: "Proposed subscription", rows: ["Spotify", "Monthly"] },
  ];
  for (const c of cases) {
    setReply(c.reply);
    await sendInstruction(page, c.instruction);
    const card = grp(page, c.name);
    await expect(card, c.name).toBeVisible();
    for (const text of c.rows) await expect(card, c.name + " " + text).toContainText(text);
    await expect(marks(card), c.name).not.toHaveCount(0);
  }
  // the facts the owner typed are not marked
  const subCard = grp(page, "Proposed subscription");
  for (const row of ["Price", "Currency", "Renewal day"]) await expect(sub(subCard, row)).not.toContainText("Suggested");
  await expect(sub(grp(page, "Proposed note"), "Course")).not.toContainText("Suggested");
  await expect(sub(grp(page, "Proposed experience entry"), "Company")).not.toContainText("Suggested");
  // a certification add (all facts) shows only what was typed
  setReply(R_CERT);
  await sendInstruction(page, I_CERT);
  const cert = grp(page, "Proposed certification");
  await expect(cert).toBeVisible();
  await expect(cert).toContainText("AWS Cloud Practitioner");
  await expect(marks(cert)).toHaveCount(0);
  expect(await everything(request)).toEqual(before);
  await close();
});

test("E2E-ACC-04: adding a subscription without a price makes the assistant ask for it, the chat answer completes the proposal, and no price is guessed (§6.4)", async ({ browser, request }) => {
  const first = subReply({ currency: "SGD", period: "monthly", day: 14 });
  const second = { ...first, price: 15.9 };
  const instruction = "add netflix, SGD, monthly, renews on the 14th";
  setReply(first);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, instruction);
  await expect(logOf(page)).toContainText('What is the price of the subscription "Netflix"?');
  await expect(grp(page, "Proposed subscription")).toHaveCount(0);
  await expect(btn(page.locator("body"), "Approve")).toHaveCount(0);
  expect(await subsOf(request)).toEqual([]);
  setReply(second);
  await sendInstruction(page, "15.90");
  const card = grp(page, "Proposed subscription");
  await expect(card).toBeVisible();
  await expect(sub(card, "Price")).toContainText("15.90");
  await expect(sub(card, "Price")).not.toContainText("Suggested");
  await expect(btn(card, "Approve")).toBeEnabled();
  expect(await subsOf(request)).toEqual([]);
  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  const saved = (await subsOf(request)) as { name: string; price: number; currency: string; period: string; day: number }[];
  expect(saved.map((s) => [s.name, s.price, s.currency, s.period, s.day])).toEqual([["Netflix", 15.9, "SGD", "monthly", 14]]);
  await close();
});

test("E2E-ACC-05: a certification add without a link gives a proposal with no link, badge or date, and Approve stays off (§6.5)", async ({ browser, request }) => {
  setReply(R_CERT);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, I_CERT);
  const card = grp(page, "Proposed certification");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Enter a link that starts with https://");
  await expect(card).toContainText("Enter a badge image path that starts with /");
  await expect(card.getByText("none", { exact: true })).toHaveCount(2);
  await expect(btn(card, "Approve")).toBeDisabled();
  expect(await ownerSend(request, "GET", CERTS)).toMatchObject({ json: { entries: [] } });
  await close();
});

test("E2E-ACC-06: a change instruction matching two entries asks which one, the reply picks it, and only that entry changes after Approve (§6.6)", async ({ browser, request }) => {
  const cpId = await seedList(request, CERTS, CP, 0);
  const saId = await seedList(request, CERTS, SA, 1);
  setReply(R_LINK);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, LINK_Q);
  await expect(logOf(page)).toContainText(QTEXT);
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await sendInstruction(page, "the second one");
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  const urls = async (): Promise<Record<string, string>> => {
    const list = (await ownerSend(request, "GET", CERTS)).json as { entries: { id: string; content: { url: string } }[] };
    return Object.fromEntries(list.entries.map((e) => [e.id, e.content.url]));
  };
  expect(await urls()).toEqual({ [cpId]: CP.url, [saId]: SA.url });
  expect(writesOutsideRoute(requests)).toEqual([]);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect.poll(async () => (await urls())[saId]).toBe("https://example.com/aws-2028");
  expect((await urls())[cpId]).toBe(CP.url);
  await close();
});

test("E2E-ACC-07: Reject, a reload and closing the page mid-conversation all leave every entry unchanged (§6.7)", async ({ browser, request }) => {
  await board(request);
  await seedList(request, CERTS, CP, 0);
  await seedList(request, CERTS, SA, 1);
  const before = await everything(request);
  const first = await ownerPage(browser);
  setReply(R_TASK);
  await sendInstruction(first.page, I_TASK);
  const card = grp(first.page, "Proposed task");
  await expect(card).toBeVisible();
  await btn(card, "Reject").click();
  await expect(card).toContainText("Rejected");
  await expect(btn(card, "Approve")).toBeDisabled();
  // an open question, then a reload
  setReply(R_LINK);
  await sendInstruction(first.page, LINK_Q);
  await expect(logOf(first.page)).toContainText(QTEXT);
  await first.page.reload();
  await expect(first.page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(logOf(first.page)).not.toContainText("Which certification");
  // an open proposal, then the page is closed
  setReply(R_TASK);
  await sendInstruction(first.page, I_TASK);
  await expect(grp(first.page, "Proposed task")).toBeVisible();
  await first.close();
  expect(await everything(request)).toEqual(before);
  expect(writesOutsideRoute(first.requests)).toEqual([]);
});

test("E2E-ACC-08: a suggested task tag is always one that is already on the board (§6.8)", async ({ browser, request }) => {
  await board(request, ["admin"]);
  setReply({ ...R_TASK, tags: ["admin", "domains", "Release"] });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, I_TASK);
  const card = grp(page, "Proposed task");
  await expect(card).toBeVisible();
  await expect(valueOf(card, "Tags")).toContainText("admin");
  await expect(valueOf(card, "Tags")).not.toContainText("domains");
  await expect(valueOf(card, "Tags")).not.toContainText("Release");
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText("Task added to the Tasks board.");
  expect(await tagNames(request)).toEqual(["admin"]);
  await close();
});

test("E2E-ACC-09: the request to the answer service carries at most 30 task summaries and never a task's description, notes, checklist, time or link (§6.9)", async ({ request }) => {
  await board(request);
  const columnId = await firstColumn(request);
  const ids: string[] = [];
  for (let n = 1; n <= 35; n++) {
    const nn = String(n).padStart(2, "0");
    const made = await ownerSend(request, "POST", TASKS, { columnId, title: "Task " + nn, description: "secret description " + nn, priority: "medium", dueDate: null });
    expect(made.status).toBe(200);
    ids.push((made.json as { task: { id: string } }).task.id);
  }
  const last = ids[34];
  expect((await ownerSend(request, "POST", CHECKLIST, { taskId: last, text: "secret checklist" })).status).toBe(200);
  expect((await ownerSend(request, "POST", TASK_NOTES, { taskId: last, text: "secret note" })).status).toBe(200);
  expect((await ownerSend(request, "POST", TIME, { taskId: last, minutes: 15, date: "2026-12-10" })).status).toBe(200);
  const study = await ownerSend(request, "POST", STUDY, { note: { title: "secret linked note", course: "COMP101", text: "Body" } });
  expect(study.status).toBe(200);
  expect((await ownerSend(request, "POST", "/api/admin/tasks/links/", { taskId: last, kind: "note", targetId: (study.json as { id: string }).id })).status).toBe(200);
  setReply(R_TASK);
  expect((await ownerAsk(request, I_TASK)).status).toBe(200);
  const text = firstUserText();
  expect(text.split("\n").filter((l) => l.startsWith("- Task "))).toHaveLength(30);
  expect(text).toContain("- Task 35 |");
  expect(text).not.toContain("- Task 05 |");
  const all = JSON.stringify(received()[0].body);
  for (const forbidden of ["secret description", "secret checklist", "secret note", "secret linked note", "COMP101"]) expect(all).not.toContain(forbidden);
});

test("E2E-ACC-10: a signed-out or non-owner request to the assistant route is refused and nothing is sent to the answer service (§6.10, §5.6)", async ({ request }) => {
  setReply(R_TASK);
  await board(request);
  const turns = [{ instruction: I_TASK, reply: JSON.stringify(R_TASK) }];
  const bodies: { data?: unknown; raw?: string }[] = [
    { data: { instruction: I_TASK } },
    { data: { instruction: "make it urgent", turns } },
    { data: { instruction: "x", turns: Array.from({ length: 11 }, () => turns[0]) } },
    { raw: "not json" },
  ];
  const before = fs.readFileSync(DB_FILE, "utf8");
  for (const b of bodies) {
    const out = await send(request, null, "POST", ROUTE, b.data, b.raw);
    expect(out.status).toBe(401);
    expect(out.json).toEqual({ error: "not-signed-in" });
    const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, b.data, b.raw);
    expect(other.status).toBe(403);
    expect(other.json).toEqual({ error: "not-allowed" });
  }
  expect(fs.existsSync(RECEIVED())).toBe(false);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);
  expect(await tasksOf(request)).toEqual([]);
});

test("E2E-ACC-11: with the answer service unavailable or answering badly, the chat shows a plain message, no card appears and nothing changes (§6.11, §5.9)", async ({ browser, request }) => {
  await board(request);
  const before = await everything(request);
  const { page, close } = await ownerPage(browser);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  await sendInstruction(page, I_TASK);
  await expect(logOf(page)).toContainText(UNAVAILABLE_MSG);
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "");
  await sendInstruction(page, I_TASK);
  await expect(logOf(page)).toContainText(UNAVAILABLE_MSG);
  fs.rmSync(path.join(ANSWER_DIR, "unset"), { force: true });
  setReply("this is not json");
  await sendInstruction(page, I_TASK);
  await expect(logOf(page)).toContainText(UNCLEAR_TASK);
  await expect(page.getByRole("group", { name: /^Proposed/ })).toHaveCount(0);
  expect(await everything(request)).toEqual(before);
  // the route's own answers
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  const r = await ownerAsk(request, I_TASK);
  expect(r.status).toBe(503);
  expect(r.json).toEqual({ error: "unavailable" });
  await close();
});

// ------------------------------------------------------------------ §5 hard constraints

test("E2E-ACC-12: nothing is created, changed or deleted before Approve on that exact proposal, a replaced card cannot be approved, and a delete needs its separate confirmation (§5.1)", async ({ browser, request }) => {
  await board(request);
  const id = await seedTask(request, "Old cleanup task");
  setReply(R_TASK);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, I_TASK);
  setReply({ ...R_TASK, priority: "high" });
  await sendInstruction(page, "make it high priority");
  const cards = grp(page, "Proposed task");
  await expect(cards).toHaveCount(2);
  await expect(cards.first().getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(1);
  expect(writesOutsideRoute(requests)).toEqual([]);
  expect((await tasksOf(request)).map((t) => t.title)).toEqual(["Old cleanup task"]);
  await btn(cards.last(), "Approve").click();
  await expect(cards.last()).toContainText("Added");
  const created = (await tasksOf(request)).filter((t) => t.id !== id);
  expect(created).toHaveLength(1);
  expect(created[0].priority).toBe("high");
  // a delete: Cancel keeps the task, Approve alone does not delete, Confirm delete does
  setReply({ kind: "delete", name: "Old cleanup task" });
  await sendInstruction(page, "delete the Old cleanup task");
  const del = grp(page, "Proposed deletion").last();
  await expect(del).toContainText('Delete the task "Old cleanup task"');
  await btn(del, "Cancel").click();
  await expect(del).toContainText("Cancelled");
  expect(requests.filter((r) => r.method === "DELETE")).toEqual([]);
  await sendInstruction(page, "delete the Old cleanup task");
  await expect(grp(page, "Proposed deletion")).toHaveCount(2);
  const del2 = grp(page, "Proposed deletion").last();
  await expect(del2).toBeVisible();
  expect(requests.filter((r) => r.method === "DELETE")).toEqual([]);
  expect((await tasksOf(request)).some((t) => t.id === id)).toBe(true);
  await btn(del2, "Confirm delete").click();
  await expect(del2).toContainText("Deleted");
  expect(requests.filter((r) => r.method === "DELETE").map((r) => r.path)).toEqual([TASKS + "?id=" + id]);
  await close();
});

test("E2E-ACC-13: a value the owner typed is never marked as suggested, and a value they did not type always is (§5.2)", async ({ request }) => {
  await board(request);
  const typed = await ask(request, "add a task to renew the domain, high priority, 3 points", { ...R_TASK, priority: "high", points: 3 });
  const p = (typed.json as { proposal: { suggested: string[] } }).proposal;
  expect(p.suggested).toEqual(["description", "dueDate", "tags", "checklist"]);
  // a model value that only looks like the owner's words (30 is not 3) is still a suggestion
  const near = await ask(request, "add a task to renew the domain, 30 points", { ...R_TASK, points: 3 });
  expect((near.json as { proposal: { suggested: string[] } }).proposal.suggested).toEqual(MARKED);
  const bare = await ask(request, I_TASK, R_TASK);
  expect((bare.json as { proposal: { suggested: string[] } }).proposal.suggested).toEqual(MARKED);
  // another section: the typed price, currency and day are not marked, the name and the default period are
  const subRes = await ask(request, I_SUB, R_SUB);
  expect((subRes.json as { proposal: { suggested: string[] } }).proposal.suggested).toEqual(["name", "period"]);
  expect(await tasksOf(request)).toEqual([]);
});

test("E2E-ACC-14: an invented link, price, currency, renewal day, date, email, or name is refused or asked about, never saved (§5.3)", async ({ request }) => {
  expect((await ownerSend(request, "PUT", PROFILE, PR1)).status).toBe(200);
  const before = await everything(request);
  const unclear = (what: string) => ({ kind: "message", reason: "unclear", text: `The assistant could not prepare a ${what} change from that. Nothing was changed. Try rewording it.` });
  const rows: { ins: string; reply: unknown; expected: unknown }[] = [
    { ins: "add spotify", reply: subReply({ name: "Spotify", price: 9.99 }), expected: { kind: "message", reason: "ask", text: 'What are the price and renewal day of the subscription "Spotify"?' } },
    { ins: "add spotify, SGD 9.99", reply: subReply({ name: "Spotify", price: 9.99, currency: "SGD", day: 5 }), expected: { kind: "message", reason: "ask", text: 'What is the renewal day of the subscription "Spotify"?' } },
    { ins: "add spotify, SGD 9.99, renews on the 5th", reply: subReply({ name: "Spotify", price: 9.99, currency: "SGD", period: "yearly", day: 5, month: 3 }), expected: { kind: "message", reason: "ask", text: 'What are the billing period and renewal month of the subscription "Spotify"?' } },
    { ins: I_EXP, reply: { ...R_EXP, fields: { ...R_EXP.fields, company: "Globex" } }, expected: { kind: "message", reason: "ask", text: 'What is the company of the experience entry "Cloud Engineer"?' } },
    { ins: "add a project called Alpha", reply: { kind: "list-add", section: "projects", fields: { title: "Alpha", github: "https://invented.example/a" }, leftOut: [] }, expected: { kind: "message", reason: "ask", text: 'What is the GitHub link of the project "Alpha"?' } },
    { ins: "change my email", reply: { kind: "profile-edit", set: { email: "keith@example.org" }, leftOut: [] }, expected: { kind: "message", reason: "ask", text: "What is the email address of this profile?" } },
    { ins: "write a post about undoing a release", reply: { ...R_POST, date: "2026-12-01" }, expected: expect.objectContaining({ kind: "post-add", proposal: expect.objectContaining({ content: expect.objectContaining({ date: "2026-12-11" }), suggested: expect.arrayContaining(["date"]) }) }) },
    { ins: "write a post about undoing a release", reply: { ...R_POST, body: "See https://example.com/rollback" }, expected: unclear("post") },
  ];
  for (const row of rows) {
    const r = await ask(request, row.ins, row.reply);
    expect(r.json, row.ins + " " + JSON.stringify(row.reply)).toEqual(row.expected);
  }
  // a certification the owner named without a link never gets one, even when the model supplies one
  const cert = await ask(request, I_CERT, { ...R_CERT, link: "https://invented.example/cert", badge: "/invented.png" });
  expect(cert.text).not.toContain("invented");
  // a missing needed fact is asked about, not guessed
  const missing = await ask(request, "add a job at Acme, I fix servers", {
    kind: "list-add",
    section: "experience",
    fields: { company: "Acme", start: null, end: null, current: false, description: "I fix servers" },
    leftOut: [],
  });
  expect(missing.json).toMatchObject({ kind: "message", reason: "ask" });
  expect(await everything(request)).toEqual(before);
});

test("E2E-ACC-15: a tag that is not on the board, or whose capitals differ, is never created or suggested as new (§5.4)", async ({ request }) => {
  const empty = await ask(request, I_TASK, { ...R_TASK, tags: ["admin"] });
  const p = (empty.json as { proposal: { tags: unknown[]; suggested: string[] } }).proposal;
  expect(p.tags).toEqual([]);
  expect(p.suggested).not.toContain("tags");
  expect(await tagNames(request)).toEqual([]);
  await board(request, ["admin"]);
  const mixed = await ask(request, I_TASK, { ...R_TASK, tags: ["ADMIN", "Release"] });
  expect((mixed.json as { proposal: { tags: unknown[] } }).proposal.tags).toEqual([{ name: "admin", isNew: false }]);
  expect(await tagNames(request)).toEqual(["admin"]);
});

test("E2E-ACC-16: only the task summary, the board names, the date and the owner's own messages reach the answer service, never stored entries from any section (§5.5)", async ({ request }) => {
  await board(request);
  await seedTask(request, "Visible task title", { description: "ZZSECRET-task-description" });
  await seedList(request, CERTS, { name: "ZZSECRET-cert", icon: "/certs/zz.png", url: "https://example.com/zzsecret-cert" }, 0);
  await seedList(request, EXP, { title: "ZZSECRET-job", company: "ZZSECRET-company", startMonth: "2020-01", endMonth: "", current: true, description: "ZZSECRET-exp", details: ["ZZSECRET-detail"] }, 0);
  await seedList(request, PROJ, { title: "ZZSECRET-project", shortDesc: "ZZSECRET-short", description: ["ZZSECRET-long"], tech: ["ZZSECRET-tech"], github: "", demo: "" }, 0);
  await seedList(request, POSTS, { title: "ZZSECRET-post", excerpt: "ZZSECRET-excerpt", date: "2026-12-01", slug: "zzsecret-post", tags: ["zz"], coverImage: "", coverAlt: "", body: "ZZSECRET-body", featured: false, draft: true }, 0);
  expect((await ownerSend(request, "POST", STUDY, { note: { title: "ZZSECRET-note", course: "ZZSECRET-course", text: "ZZSECRET-note-text" } })).status).toBe(200);
  expect((await ownerSend(request, "POST", SUBS, { name: "ZZSECRET-sub", price: 7.77, currency: "SGD", period: "monthly", day: 3, month: null })).status).toBe(200);
  expect((await ownerSend(request, "PUT", PROFILE, { ...PR1, about: ["ZZSECRET-about"] })).status).toBe(200);
  const rows: [string, unknown][] = [
    [I_TASK, R_TASK],
    [I_EXP, R_EXP],
    [I_POST, R_POST],
    [I_NOTE, R_NOTE],
    [I_SUB, R_SUB],
    [I_HEAD, R_HEAD],
    ["change the link of my ZZSECRET-cert certification to https://example.com/new", { kind: "cert-edit", target: "ZZSECRET-cert", set: { link: "https://example.com/new" }, leftOut: [] }],
  ];
  for (const [ins, reply] of rows) {
    setReply(reply);
    expect((await ownerAsk(request, ins)).status, ins).toBe(200);
  }
  // a follow-up carries only the owner's messages and the model's own earlier reply
  const turns = [{ instruction: I_TASK, reply: JSON.stringify(R_TASK) }];
  setReply({ ...R_TASK, priority: "urgent" });
  expect((await ownerAsk(request, "make it urgent", turns)).status).toBe(200);
  const calls = received();
  expect(calls).toHaveLength(rows.length + 1);
  const outbound = calls.map((c) => JSON.stringify(c.body)).join("\n");
  expect(outbound).not.toContain("ZZSECRET-task-description");
  expect(outbound).not.toContain("ZZSECRET-job");
  expect(outbound).not.toContain("ZZSECRET-exp");
  expect(outbound).not.toContain("ZZSECRET-project");
  expect(outbound).not.toContain("ZZSECRET-post");
  expect(outbound).not.toContain("ZZSECRET-body");
  expect(outbound).not.toContain("ZZSECRET-note");
  expect(outbound).not.toContain("ZZSECRET-sub");
  expect(outbound).not.toContain("ZZSECRET-about");
  expect(outbound).not.toContain("zzsecret-cert");
  expect(outbound).not.toContain("/certs/zz.png");
  // the task summary is the one place a stored title goes
  expect(textOf((calls[0].body.messages as { content: unknown }[])[0].content)).toContain("- Visible task title | medium | none | none");
  const follow = calls[calls.length - 1].body.messages as { role: string; content: unknown }[];
  expect(follow.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  expect(textOf(follow[0].content)).toBe("Instruction: " + I_TASK);
  expect(textOf(follow[1].content)).toBe(JSON.stringify(R_TASK));
});

test("E2E-ACC-17: the assistant never publishes, and a blog post it adds is a draft that stays off the public blog (§5.7)", async ({ browser, request }) => {
  const statusBefore = (await ownerSend(request, "GET", STATUS)).json;
  setReply({ ...R_POST, title: "Rollback steps for releases", excerpt: "Undoing a release.", tags: [], body: "- Undoing a release" });
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, "write and publish a post about undoing a release");
  const card = grp(page, "Proposed post");
  await expect(card).toBeVisible();
  await expect(sub(card, "Status")).toContainText("Draft");
  await expect(card).toContainText("publish it with the Publish button");
  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  const list = (await ownerSend(request, "GET", POSTS)).json as { entries: { content: { title: string; draft: boolean } }[] };
  expect(list.entries).toHaveLength(1);
  expect(list.entries[0].content).toMatchObject({ title: "Rollback steps for releases", draft: true });
  expect(requests.some((r) => r.path.startsWith(PUBLISH) && r.method !== "GET" && !r.path.startsWith(STATUS))).toBe(false);
  expect((await request.get("/blog/")).status()).toBe(200);
  expect(await (await request.get("/blog/")).text()).not.toContain("Rollback steps for releases");
  // the only change the public-site tracking sees is the saved draft, not a publish
  const statusAfter = JSON.stringify((await ownerSend(request, "GET", STATUS)).json);
  expect(statusAfter).toContain("Rollback steps for releases");
  expect(JSON.stringify(statusBefore)).not.toContain("Rollback steps for releases");
  await close();
});

test("E2E-ACC-18: the chat is kept only in the open page: nothing is stored in the database, the browser or any section after a conversation (§5.8)", async ({ browser, request }) => {
  await board(request);
  const instruction = "add a task to renew the domain, ZZCHATMARK please";
  const before = await everything(request);
  setReply(R_TASK);
  const { page, requests, context, close } = await ownerPage(browser);
  await sendInstruction(page, instruction);
  await expect(grp(page, "Proposed task")).toBeVisible();
  setReply({ ...R_TASK, priority: "low" });
  await sendInstruction(page, "make it low ZZCHATMARK2");
  await expect(grp(page, "Proposed task")).toHaveCount(2);
  expect(fs.readFileSync(DB_FILE, "utf8")).not.toContain("ZZCHATMARK");
  expect(await everything(request)).toEqual(before);
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(stored).not.toContain("ZZCHATMARK");
  expect(JSON.stringify(await context.cookies())).not.toContain("ZZCHATMARK");
  // no request other than the assistant's own route carries the chat anywhere
  for (const r of requests.filter((x) => x.method !== "GET" && x.path !== ROUTE)) expect(r.body ?? "").not.toContain("ZZCHATMARK");
  // a reload starts an empty chat that knows nothing of the earlier one
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(logOf(page)).not.toContainText("ZZCHATMARK");
  setReply(R_TASK);
  const mark = routePosts(requests).length;
  await sendInstruction(page, I_TASK);
  await expect.poll(() => routePosts(requests).length).toBe(mark + 1);
  expect(JSON.parse(routePosts(requests)[mark].body ?? "{}")).toEqual({ instruction: I_TASK, turns: [] });
  await close();
});
