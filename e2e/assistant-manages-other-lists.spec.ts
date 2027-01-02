import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { commonAssistantViolations, importsOfModules, assistantServerWriteImports, assistantServerOwnQueries } from "./support/assistantLayering";
import { TECH_MESSAGES, checkTechCategory } from "../src/lib/admin/techstack";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const EXP = "/api/admin/experience/";
const PROJ = "/api/admin/projects/";
const TECH = "/api/admin/tech-stack/";
const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER: Claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };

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

async function seed(request: APIRequestContext, url: string, content: unknown, position: number): Promise<string> {
  const r = await ownerSend(request, "POST", url, { position, content });
  expect(r.status).toBe(200);
  return String((r.json as { id: unknown }).id);
}

const CANNOT =
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, set the monthly income or record a card's or Cash's spending for a month, add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.";

test.beforeEach(() => reset());

test("E2E-20: cannot names the new lists, a task and a certification proposal still work, nothing is published", async ({ request }) => {
  const status = async (): Promise<unknown> => (await ownerSend(request, "GET", "/api/admin/publish/status/")).json;
  const before = await status();
  setReply({ kind: "cannot" });
  const r = await ownerPost(request, "publish the site");
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ kind: "message", reason: "cannot", text: CANNOT });
  setReply({ kind: "task", title: "Finish the SIT checks", description: null, priority: null, points: null, due: null, tags: [], checklist: [], more: false });
  const t = await ownerPost(request, "add a task to finish the SIT checks");
  expect(t.status).toBe(200);
  expect(t.json).toMatchObject({ kind: "proposal", proposal: { title: "Finish the SIT checks" } });
  setReply({ kind: "cert-add", name: "AWS Solutions Architect", link: "https://example.com/aws-sa", badge: "/certs/aws.png", leftOut: [] });
  const c = await ownerPost(request, "Add my AWS Solutions Architect cert, link https://example.com/aws-sa, badge /certs/aws.png");
  expect(c.status).toBe(200);
  expect(c.json).toMatchObject({ kind: "list-add" });
  expect(await status()).toEqual(before);
});

test("E2E-22: the tech stack route saves a tool with an empty icon and still refuses a bad one", async ({ request }) => {
  const first = await ownerSend(request, "POST", TECH, { position: 0, content: { category: "Cloud", tools: [{ name: "Terraform", icon: "" }] } });
  expect(first.status).toBe(200);
  const firstId = String((first.json as { id: unknown }).id);
  const second = await ownerSend(request, "POST", TECH, { position: 1, content: { category: "Cloud 2", tools: [{ name: "Terraform", icon: "   " }] } });
  expect(second.status).toBe(200);
  const secondId = String((second.json as { id: unknown }).id);
  const iconsOf = async (): Promise<Record<string, string>> => {
    const list = (await ownerSend(request, "GET", TECH)).json as { entries: { id: string; content: { tools: { icon: string }[] } }[] };
    return Object.fromEntries(list.entries.map((e) => [e.id, e.content.tools[0].icon]));
  };
  const stored = await iconsOf();
  expect(stored[firstId]).toBe("");
  expect(stored[secondId]).toBe("");

  const put = await ownerSend(request, "PUT", TECH + "?id=" + firstId, { content: { category: "Cloud", tools: [{ name: "Terraform", icon: "/icons/x.png" }] } });
  expect(put.status).toBe(200);
  expect((await iconsOf())[firstId]).toBe("/icons/x.png");

  for (const icon of ["icons/x.png", "https://example.com/x.png"]) {
    const bad = await ownerSend(request, "POST", TECH, { position: 2, content: { category: "Bad", tools: [{ name: "T", icon }] } });
    expect(bad.status, icon).toBe(400);
    expect(bad.json).toEqual({ error: "invalid" });
  }
  const noName = await ownerSend(request, "POST", TECH, { position: 2, content: { category: "Bad", tools: [{ name: "", icon: "" }] } });
  expect(noName.status).toBe(400);

  const list = (await ownerSend(request, "GET", TECH)).json as { entries: unknown[] };
  expect(Array.isArray(list)).toBe(false);
  expect(list.entries).toHaveLength(2);
});

test("E2E-23: checkTechCategory accepts an empty icon and still checks a non-empty one", async () => {
  const check = (category: string, name: string, icon: string) => checkTechCategory({ category, tools: [{ name, icon }] });
  for (const icon of ["", "  "]) {
    const r = check("Cloud", "A", icon);
    expect(r.ok, JSON.stringify(icon)).toBe(true);
    if (r.ok) expect(r.content.tools[0].icon).toBe("");
  }
  const bad = check("Cloud", "A", "icons/x.png");
  expect(bad.ok).toBe(false);
  if (!bad.ok) expect(bad.errors).toEqual({ "tools.0.icon": 'Icon path must start with "/"' });
  expect(TECH_MESSAGES.iconInvalid).toBe('Icon path must start with "/"');
  expect(check("Cloud", "A", "/x").ok).toBe(true);
  const empty = check("", "", "");
  expect(empty.ok).toBe(false);
  if (!empty.ok) {
    expect(empty.errors).toEqual({ category: "Category name is required", "tools.0.name": "Item name is required" });
    expect("tools.0.icon" in empty.errors).toBe(false);
  }
});

test("E2E-24: after Publish a tool with an empty icon shows on the site and one with an invalid icon does not", async ({ request }) => {
  test.setTimeout(120000);
  const content = readDbFile();
  content.tech_categories = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      position: 0,
      data: { category: "Cloud", tools: [{ name: "Terraform", icon: "" }, { name: "Vault", icon: "nope" }] },
    },
  ];
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
  const pub = await ownerSend(request, "POST", "/api/admin/publish/");
  expect(pub.status).toBe(200);
  const visitor = async (): Promise<string> => (await request.get("/")).text();
  await expect.poll(visitor, { timeout: 60000 }).toContain("Terraform");
  const html = await visitor();
  const tech = /<section[^>]*id="tech"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  expect(tech).toContain("Terraform");
  expect(tech).not.toContain('alt="Terraform icon"');
  expect(html).not.toContain("Vault");
});

const OTHER: Claims = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };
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
const listOf = async (request: APIRequestContext, url: string): Promise<unknown> => (await ownerSend(request, "GET", url)).json;
async function ask(request: APIRequestContext, instruction: string, reply: unknown): Promise<Reply> {
  setReply(reply);
  const r = await ownerPost(request, instruction);
  expect(r.status, instruction).toBe(200);
  return r;
}
const asObj = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;

const UNCLEAR = "The assistant could not prepare a list change from that. Nothing was changed. Try rewording it.";
const UNCLEAR_REPLY = { kind: "message", reason: "unclear", text: UNCLEAR };
const X1 = {
  year: "2024",
  title: "Cloud Engineer",
  company: "Acme Pte Ltd",
  duration: "Mar 2024 – present",
  description: "I run the CI pipeline and cut deploy time",
  details: [],
  startMonth: "2024-03",
  endMonth: "",
  current: true,
};
const P1 = { title: "Greenhouse Monitor", shortDesc: "A Raspberry Pi that logs soil moisture.", description: ["Runs on a Pi."], tech: ["Python", "SQLite"], github: "", demo: "" };
const P2 = { title: "Pond Monitor", shortDesc: "Watches the pond level.", description: [], tech: ["Python"], github: "", demo: "" };
const T1 = {
  category: "Cloud",
  tools: [
    { name: "AWS", icon: "/icons/aws.png" },
    { name: "Docker", icon: "/icons/docker.png" },
  ],
};
const XADD1 = "add a job: Cloud Engineer at Acme Pte Ltd, March 2024 to now, I run the CI pipeline and cut deploy time";
const XADDREPLY = {
  kind: "list-add",
  section: "experience",
  fields: { title: "Cloud Engineer", company: "Acme Pte Ltd", start: "2024-03", current: true, description: "I run the CI pipeline and cut deploy time" },
  leftOut: [],
};
const PADD1 = "add a project called Greenhouse Monitor, a Raspberry Pi that logs soil moisture, tech Python and SQLite";
const PADDREPLY = {
  kind: "list-add",
  section: "projects",
  fields: { title: "Greenhouse Monitor", description: "A Raspberry Pi that logs soil moisture.", tech: ["Python", "SQLite"] },
  leftOut: [],
};
const TEDIT1 = "add Terraform to my Cloud tools";
const TEDITREPLY = { kind: "list-edit", section: "tech-stack", target: "Cloud", set: { addTools: ["Terraform"] }, leftOut: [] };
const PEDIT1 = "reword the Greenhouse Monitor description to say it also sends a text alert when soil is dry";
const PEDITREPLY = {
  kind: "list-edit",
  section: "projects",
  target: "Greenhouse Monitor",
  set: { description: "A Raspberry Pi that logs soil moisture and also sends a text alert when soil is dry." },
  leftOut: [],
};
const XDELREPLY = { kind: "list-delete", section: "experience", target: "Acme" };
const PDEL1 = "delete the Greenhouse Monitor project";
const PDELREPLY = { kind: "list-delete", section: "projects", target: "Greenhouse Monitor" };

test("E2E-01: [guard] a signed-out or non-owner request is refused before anything is read or sent", async ({ request }) => {
  await seed(request, EXP, X1, 0);
  setReply(XADDREPLY);
  const before = await listOf(request, EXP);
  const out = await send(request, null, "POST", ROUTE, { instruction: XADD1 });
  expect(out.status).toBe(401);
  expect(out.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: XADD1 });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(fs.existsSync(RECEIVED())).toBe(false);
  expect(await listOf(request, EXP)).toEqual(before);
});

test("E2E-02: an experience add gives a checked list-add proposal and writes nothing", async ({ request }) => {
  setReply(XADDREPLY);
  const r = await ownerPost(request, XADD1);
  expect(r.status).toBe(200);
  expect(r.headers["cache-control"]).toContain("no-store");
  expect(r.json).toEqual({ kind: "list-add", section: "experience", proposal: { content: X1, problems: {}, duplicates: [], note: null } });
  expect(await listOf(request, EXP)).toEqual({ entries: [] });
});

test("E2E-03: a project add gives a list-add proposal, with a duplicate line for the same title", async ({ request }) => {
  await seed(request, PROJ, P1, 0);
  const content = { title: "Greenhouse Monitor", shortDesc: "A Raspberry Pi that logs soil moisture.", description: [], tech: ["Python", "SQLite"], github: "", demo: "" };
  const before = await listOf(request, PROJ);
  const r = await ask(request, PADD1, PADDREPLY);
  expect(r.json).toEqual({
    kind: "list-add",
    section: "projects",
    proposal: { content, problems: {}, duplicates: ['A project named "Greenhouse Monitor" is already in the list.'], note: null, suggested: ["description"] },
  });
  expect(await listOf(request, PROJ)).toEqual(before);
  reset();
  const r2 = await ask(request, PADD1, PADDREPLY);
  expect(r2.json).toEqual({ kind: "list-add", section: "projects", proposal: { content, problems: {}, duplicates: [], note: null, suggested: ["description"] } });
});

test("E2E-04: a tech stack add gives a list-add proposal with icon-less tools", async ({ request }) => {
  const r = await ask(request, "add a tech category Data with Postgres and Redis", {
    kind: "list-add",
    section: "tech-stack",
    fields: { category: "Data", tools: ["Postgres", "Redis"] },
    leftOut: [],
  });
  expect(r.json).toEqual({
    kind: "list-add",
    section: "tech-stack",
    proposal: {
      content: {
        category: "Data",
        tools: [
          { name: "Postgres", icon: "" },
          { name: "Redis", icon: "" },
        ],
      },
      problems: {},
      duplicates: [],
      note: null,
    },
  });
  expect(await listOf(request, TECH)).toEqual({ entries: [] });
});

test("E2E-05: [guard] only the instruction, the tag names and the date go to the answer service", async ({ request }) => {
  expect((await ownerSend(request, "GET", "/api/admin/tasks/columns/")).status).toBe(200);
  expect((await ownerSend(request, "POST", "/api/admin/tasks/tags/", { name: "infra", colour: 1 })).status).toBe(200);
  await seed(request, EXP, { year: "2020", title: "Secret Role", company: "Secret Corp", duration: "2020 - 2021", description: "Secret text", details: [] }, 0);
  await seed(request, PROJ, { title: "Secret Project", shortDesc: "Secret blurb", description: [], tech: ["SecretTech"], github: "https://example.com/secret-link", demo: "" }, 0);
  await seed(request, TECH, { category: "Secret Stack", tools: [{ name: "SecretTool", icon: "/icons/s.png" }] }, 0);
  await ask(request, XADD1, XADDREPLY);
  const lines = received();
  expect(lines).toHaveLength(1);
  const body = lines[0].body as { model: string; stream?: unknown; messages: { content: string }[] };
  expect(body.model).toBe("claude-sonnet-5-5");
  expect(body.stream).toBeUndefined();
  expect(body.messages[0].content).toBe("Today (Singapore): Friday 2026-12-11\nBoard tags: infra\nColumns: To do, In progress, Done\nSprints: none\nRecent tasks: none\n\nInstruction: " + XADD1);
  const all = JSON.stringify(body);
  for (const secret of ["Secret Role", "Secret Corp", "Secret Project", "Secret blurb", "SecretTech", "secret-link", "Secret Stack", "SecretTool", setting("ANTHROPIC_API_KEY")]) {
    expect(all.includes(secret), "must not contain " + secret).toBe(false);
  }
});

test("E2E-06: a tech stack change gives a list-edit proposal and writes nothing", async ({ request }) => {
  const id = await seed(request, TECH, T1, 0);
  const r = await ask(request, TEDIT1, TEDITREPLY);
  expect(r.json).toEqual({
    kind: "list-edit",
    section: "tech-stack",
    edit: {
      entryId: id,
      before: T1,
      after: { category: "Cloud", tools: [...T1.tools, { name: "Terraform", icon: "" }] },
      problems: {},
      duplicates: [],
      note: null,
    },
  });
  const list = (await listOf(request, TECH)) as { entries: { content: unknown }[] };
  expect(list.entries).toHaveLength(1);
  expect(list.entries[0].content).toEqual(T1);
});

test("E2E-07: a project description change goes to the short description and keeps the paragraphs", async ({ request }) => {
  await seed(request, PROJ, P1, 0);
  const before = await listOf(request, PROJ);
  const r = await ask(request, PEDIT1, PEDITREPLY);
  const j = asObj(r.json);
  expect(j.kind).toBe("list-edit");
  expect(j.section).toBe("projects");
  const edit = asObj(j.edit);
  expect(edit.before).toEqual(P1);
  expect(edit.after).toEqual({ ...P1, shortDesc: "A Raspberry Pi that logs soil moisture and also sends a text alert when soil is dry.", description: ["Runs on a Pi."] });
  expect(edit.problems).toEqual({});
  expect(edit.duplicates).toEqual([]);
  expect(edit.note).toBeNull();
  expect(await listOf(request, PROJ)).toEqual(before);
});

test("E2E-08: an experience change keeps months when stored and leaves a legacy entry's year and duration alone", async ({ request }) => {
  await seed(request, EXP, X1, 0);
  await seed(request, EXP, { year: "2019", title: "Support Analyst", company: "Old Co", duration: "2019 - 2021", description: "Helped users", details: [] }, 1);
  const before = await listOf(request, EXP);
  const a = await ask(request, "Set the end of my Acme job to June 2025", { kind: "list-edit", section: "experience", target: "Acme", set: { end: "2025-06", current: false }, leftOut: [] });
  const ea = asObj(asObj(a.json).edit);
  expect(ea.before).toEqual(X1);
  expect(ea.after).toEqual({ ...X1, duration: "Mar 2024 – Jun 2025", endMonth: "2025-06", current: false });
  expect(ea.problems).toEqual({});
  const b = await ask(request, "rename the Old Co job to Support Engineer", { kind: "list-edit", section: "experience", target: "Old Co", set: { title: "Support Engineer" }, leftOut: [] });
  const eb = asObj(asObj(b.json).edit);
  expect(eb.after).toEqual({ year: "2019", title: "Support Engineer", company: "Old Co", duration: "2019 - 2021", description: "Helped users", details: [] });
  expect(eb.problems).toEqual({});
  const c = await ask(request, "my Acme job is over now", { kind: "list-edit", section: "experience", target: "Acme", set: { current: false }, leftOut: [] });
  const ec = asObj(asObj(c.json).edit);
  expect(ec.problems).toEqual({ endMonth: "End month is required" });
  expect(await listOf(request, EXP)).toEqual(before);
});

test("E2E-09: a delete instruction gives a list-delete proposal and deletes nothing", async ({ request }) => {
  const runs = [
    { section: "experience", url: EXP, content: X1, instruction: "delete my Acme job", reply: XDELREPLY },
    { section: "projects", url: PROJ, content: P1, instruction: PDEL1, reply: PDELREPLY },
    { section: "tech-stack", url: TECH, content: T1, instruction: "remove the Cloud category", reply: { kind: "list-delete", section: "tech-stack", target: "Cloud" } },
  ];
  for (const run of runs) {
    reset();
    const id = await seed(request, run.url, run.content, 0);
    const before = await listOf(request, run.url);
    const r = await ask(request, run.instruction, run.reply);
    expect(r.json, run.section).toEqual({ kind: "list-delete", section: run.section, deletion: { entryId: id, before: run.content } });
    expect(await listOf(request, run.url)).toEqual(before);
  }
});

test("E2E-10: several matches or none give a plain message and nothing changes", async ({ request }) => {
  const boards = [
    {
      url: PROJ,
      seeds: [P1, P2],
      reply: { kind: "list-delete", section: "projects", target: "Monitor" },
      instruction: "delete the Monitor project",
      reason: "ambiguous",
      text: 'Which project do you mean: "Greenhouse Monitor" or "Pond Monitor"? Nothing was changed.',
    },
    {
      url: PROJ,
      seeds: [],
      reply: { kind: "list-delete", section: "projects", target: "Pond" },
      instruction: "delete the Pond project",
      reason: "not-found",
      text: 'No project matching "Pond" was found. Nothing was changed.',
    },
    {
      url: EXP,
      seeds: [],
      reply: { kind: "list-delete", section: "experience", target: "Globex" },
      instruction: "delete my Globex job",
      reason: "not-found",
      text: 'No experience entry matching "Globex" was found. Nothing was changed.',
    },
    {
      url: TECH,
      seeds: [],
      reply: { kind: "list-delete", section: "tech-stack", target: "Data" },
      instruction: "remove the Data category",
      reason: "not-found",
      text: 'No tech stack category matching "Data" was found. Nothing was changed.',
    },
  ];
  for (const board of boards) {
    reset();
    for (const [i, content] of board.seeds.entries()) await seed(request, board.url, content, i);
    const before = await listOf(request, board.url);
    const r = await ask(request, board.instruction, board.reply);
    expect(r.json).toEqual({ kind: "message", reason: board.reason, text: board.text });
    expect(await listOf(request, board.url)).toEqual(before);
  }
});

test("E2E-11: an entry is found by name in code, never picked among several", async ({ request }) => {
  const xp = (title: string, company: string) => ({ year: "2020", title, company, duration: "2020 - 2021", description: "x", details: [] });
  const proj = (title: string) => ({ ...P2, title });
  const cat = (category: string) => ({ category, tools: [{ name: "A", icon: "" }] });
  type Case = { section: string; url: string; seeds: unknown[]; target: string; instruction: string; expectIndex?: number; text?: string };
  const cases: Case[] = [];
  const xs = [xp("Cloud Engineer", "Acme Pte Ltd"), xp("Analyst", "Acme Bank")];
  cases.push({ section: "experience", url: EXP, seeds: xs, target: "Acme Pte Ltd", instruction: "delete my Acme Pte Ltd job", expectIndex: 0 });
  cases.push({ section: "experience", url: EXP, seeds: xs, target: "analyst at acme bank", instruction: "delete my analyst at acme bank job", expectIndex: 1 });
  cases.push({ section: "experience", url: EXP, seeds: xs, target: "Cloud Engineer", instruction: "delete my Cloud Engineer job", expectIndex: 0 });
  cases.push({
    section: "experience",
    url: EXP,
    seeds: xs,
    target: "Acme",
    instruction: "delete my Acme job",
    text: 'Which experience entry do you mean: "Cloud Engineer at Acme Pte Ltd" or "Analyst at Acme Bank"? Nothing was changed.',
  });
  const ps = [proj("Greenhouse Monitor"), proj("Pond Monitor"), proj("Pond")];
  cases.push({ section: "projects", url: PROJ, seeds: ps, target: "Pond", instruction: "delete the Pond project", expectIndex: 2 });
  cases.push({ section: "projects", url: PROJ, seeds: ps, target: "pond  monitor", instruction: "delete the pond  monitor project", expectIndex: 1 });
  const cs = [cat("Cloud"), cat("Cloud™ Tools")];
  cases.push({ section: "tech-stack", url: TECH, seeds: cs, target: "Cloud tools", instruction: "remove the Cloud tools category", expectIndex: 1 });
  cases.push({ section: "tech-stack", url: TECH, seeds: cs, target: "Cloud", instruction: "remove the Cloud category", expectIndex: 0 });
  cases.push({
    section: "projects",
    url: PROJ,
    seeds: [proj("Dup"), proj("Dup")],
    target: "Dup",
    instruction: "delete my Dup project",
    text: 'Which project do you mean: "Dup" or "Dup"? Nothing was changed.',
  });
  cases.push({
    section: "projects",
    url: PROJ,
    seeds: [1, 2, 3, 4, 5, 6, 7].map((n) => proj("Cert " + n)),
    target: "Cert",
    instruction: "delete the Cert project",
    text: 'Which project do you mean: "Cert 1", "Cert 2", "Cert 3", "Cert 4", "Cert 5" and 2 more? Nothing was changed.',
  });
  for (const c of cases) {
    reset();
    const ids: string[] = [];
    for (const [i, content] of c.seeds.entries()) ids.push(await seed(request, c.url, content, i));
    const r = await ask(request, c.instruction, { kind: "list-delete", section: c.section, target: c.target });
    if (c.text !== undefined) {
      expect(r.json, c.target).toEqual({ kind: "message", reason: "ambiguous", text: c.text });
    } else {
      expect(r.json, c.target).toEqual({ kind: "list-delete", section: c.section, deletion: { entryId: ids[c.expectIndex ?? 0], before: c.seeds[c.expectIndex ?? 0] } });
    }
  }
});

test("E2E-12: removing a name that is not there is a message, and a name is matched ignoring capitals", async ({ request }) => {
  await seed(request, TECH, T1, 0);
  await seed(request, PROJ, P1, 0);
  const tb = await listOf(request, TECH);
  const pb = await listOf(request, PROJ);
  const r1 = await ask(request, "remove Terraform from my Cloud tools", { kind: "list-edit", section: "tech-stack", target: "Cloud", set: { removeTools: ["Terraform"] }, leftOut: [] });
  expect(r1.json).toEqual({ kind: "message", reason: "not-found", text: '"Terraform" is not in the tech stack category "Cloud". Nothing was changed.' });
  const r2 = await ask(request, "drop Rust from Greenhouse Monitor tech", { kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set: { removeTech: ["Rust"] }, leftOut: [] });
  expect(r2.json).toEqual({ kind: "message", reason: "not-found", text: '"Rust" is not in the project "Greenhouse Monitor". Nothing was changed.' });
  const r3 = await ask(request, "remove docker from my Cloud tools", { kind: "list-edit", section: "tech-stack", target: "Cloud", set: { removeTools: ["docker"] }, leftOut: [] });
  expect(asObj(r3.json).kind).toBe("list-edit");
  expect((asObj(asObj(r3.json).edit).after as { tools: unknown }).tools).toEqual([{ name: "AWS", icon: "/icons/aws.png" }]);
  const r4 = await ask(request, "drop sqlite from Greenhouse Monitor tech", { kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set: { removeTech: ["sqlite"] }, leftOut: [] });
  expect(asObj(r4.json).kind).toBe("list-edit");
  expect((asObj(asObj(r4.json).edit).after as { tech: unknown }).tech).toEqual(["Python"]);
  expect(await listOf(request, TECH)).toEqual(tb);
  expect(await listOf(request, PROJ)).toEqual(pb);
});

test("E2E-13: the section's own check marks the field problems", async ({ request }) => {
  type Case = { id: string; instruction: string; reply: Record<string, unknown>; problems: Record<string, string>; ask?: string };
  const a81 = "a".repeat(81);
  const b81 = "b".repeat(81);
  const xadd = (fields: Record<string, unknown>) => ({ kind: "list-add", section: "experience", fields, leftOut: [] });
  const padd = (fields: Record<string, unknown>) => ({ kind: "list-add", section: "projects", fields, leftOut: [] });
  const tadd = (fields: Record<string, unknown>) => ({ kind: "list-add", section: "tech-stack", fields, leftOut: [] });
  const cases: Case[] = [
    { id: "a", instruction: "add a job: Cloud Engineer at Acme, March 2024 to now", reply: xadd({ title: "Cloud Engineer", company: "Acme", start: "2024-03", current: true }), problems: { description: "Description is required" } },
    { id: "b", instruction: "add a job: Dev at Acme, building tools", reply: xadd({ title: "Dev", company: "Acme", description: "building tools" }), problems: {}, ask: 'What is the start month of the experience entry "Dev"?' },
    { id: "c", instruction: "add a job: Dev at Acme from March 2024, building tools", reply: xadd({ title: "Dev", company: "Acme", start: "2024-03", description: "building tools" }), problems: { endMonth: "End month is required" } },
    { id: "d", instruction: "add a job: Dev at Acme from June 2025 to March 2024, building tools", reply: xadd({ title: "Dev", company: "Acme", start: "2025-06", end: "2024-03", description: "building tools" }), problems: { endMonth: "The end month cannot be before the start" } },
    { id: "e", instruction: "add a job: Dev at Acme from January 2999 to now, building tools", reply: xadd({ title: "Dev", company: "Acme", start: "2999-01", current: true, description: "building tools" }), problems: { startMonth: "Months in the future cannot be chosen" } },
    { id: "f", instruction: "add a job at Acme from March 2024 to now, building tools", reply: xadd({ company: "Acme", start: "2024-03", current: true, description: "building tools" }), problems: {}, ask: "What is the title of this experience entry?" },
    { id: "g", instruction: "add a job: Dev from March 2024 to now, building tools", reply: xadd({ title: "Dev", start: "2024-03", current: true, description: "building tools" }), problems: {}, ask: 'What is the company of the experience entry "Dev"?' },
    { id: "h", instruction: "add a project, building tools", reply: padd({ description: "building tools" }), problems: {}, ask: "What is the title of this project?" },
    {
      id: "i",
      instruction: "add a project Alpha, github ftp://example.com/x, demo example.com/demo",
      reply: padd({ title: "Alpha", github: "ftp://example.com/x", demo: "example.com/demo" }),
      problems: { demo: "Demo link must start with https:// or http://", github: "GitHub link must start with https:// or http://" },
    },
    { id: "j", instruction: "add the category", reply: tadd({ category: "" }), problems: {}, ask: "What is the category name of this tech stack category?" },
    { id: "k", instruction: "add the category " + a81, reply: tadd({ category: a81 }), problems: { category: "Category name must be 80 characters or fewer" } },
    { id: "l", instruction: "add the category Big with the tool " + b81, reply: tadd({ category: "Big", tools: [b81] }), problems: { tools: "Item name must be 80 characters or fewer" } },
    { id: "m", instruction: "add a project Beta, github HTTPS://example.com/x, demo http://example.com/y", reply: padd({ title: "Beta", github: "HTTPS://example.com/x", demo: "http://example.com/y" }), problems: {} },
    { id: "n", instruction: "add the category Tools with Rust", reply: tadd({ category: "Tools", tools: ["Rust"] }), problems: {} },
  ];
  for (const c of cases) {
    const r = await ask(request, c.instruction, c.reply);
    if (c.ask !== undefined) {
      expect(r.json, c.id).toEqual({ kind: "message", reason: "ask", text: c.ask });
      continue;
    }
    const proposal = asObj(asObj(r.json).proposal);
    expect(asObj(r.json).kind, c.id).toBe("list-add");
    expect(proposal.problems, c.id).toEqual(c.problems);
    if (c.id === "n") expect(asObj(proposal.content).tools).toEqual([{ name: "Rust", icon: "" }]);
  }
  for (const url of [EXP, PROJ, TECH]) expect(await listOf(request, url)).toEqual({ entries: [] });
});

test("E2E-14: a value the owner never typed gives the unclear message", async ({ request }) => {
  await seed(request, EXP, X1, 0);
  await seed(request, PROJ, P1, 0);
  const befores = [await listOf(request, EXP), await listOf(request, PROJ)];
  const xfields = { title: "Dev", company: "Acme", start: "2024-03", description: "building tools" };
  const asks = (text: string) => ({ kind: "message", reason: "ask", text });
  const runs: { instruction: string; reply: unknown; expected: unknown }[] = [
    {
      instruction: "add a project Alpha",
      reply: { kind: "list-add", section: "projects", fields: { title: "Alpha", github: "https://invented.example/a" }, leftOut: [] },
      expected: asks('What is the GitHub link of the project "Alpha"?'),
    },
    {
      instruction: "add a project Alpha",
      reply: { kind: "list-add", section: "projects", fields: { title: "Other Name" }, leftOut: [] },
      expected: asks("What is the title of this project?"),
    },
    {
      instruction: "delete my Acme job",
      reply: { kind: "list-delete", section: "experience", target: "Globex" },
      expected: asks("What is the name of this experience entry?"),
    },
    {
      instruction: "add a job: Dev at Acme from March 2024 to now, building tools",
      reply: { kind: "list-add", section: "experience", fields: { ...xfields, start: "2023-03", current: true }, leftOut: [] },
      expected: asks('What is the start month of the experience entry "Dev"?'),
    },
    {
      instruction: "add a job: Dev at Acme from March 2024 to now, building tools",
      reply: { kind: "list-add", section: "experience", fields: { ...xfields, end: "2025-06", current: false }, leftOut: [] },
      expected: asks('What is the end month of the experience entry "Dev"?'),
    },
    {
      instruction: "add a job: Dev at Acme from March 2024, building tools",
      reply: { kind: "list-add", section: "experience", fields: { ...xfields, current: true }, leftOut: [] },
      expected: asks('What is the end month of the experience entry "Dev"?'),
    },
    {
      instruction: "add a job: Dev at Acme from March 2024 to June 2025, building tools",
      reply: { kind: "list-add", section: "experience", fields: { ...xfields, start: "2025-03", end: "2025-06", current: false }, leftOut: [] },
      expected: asks('What is the start month of the experience entry "Dev"?'),
    },
    {
      instruction: "add a project Alpha, a thing",
      reply: { kind: "list-add", section: "projects", fields: { title: "Alpha", description: "A thing built in 1999" }, leftOut: [] },
      expected: UNCLEAR_REPLY,
    },
    {
      instruction: "add a project Alpha, a thing",
      reply: { kind: "list-add", section: "projects", fields: { title: "Alpha", description: "See https://example.com/x" }, leftOut: [] },
      expected: UNCLEAR_REPLY,
    },
    {
      instruction: "change the Greenhouse Monitor description to a robot",
      reply: { kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set: { description: "A robot used by 40 farms" }, leftOut: [] },
      expected: UNCLEAR_REPLY,
    },
  ];
  for (const run of runs) {
    const r = await ask(request, run.instruction, run.reply);
    expect(r.json, JSON.stringify(run.reply)).toEqual(run.expected);
  }
  // A left-out detail the owner never typed is dropped, not a refusal.
  const dropped = await ask(request, "add a project Alpha", { kind: "list-add", section: "projects", fields: { title: "Alpha" }, leftOut: ["issued 1999"] });
  expect(dropped.json).toMatchObject({ kind: "list-add", proposal: { content: { title: "Alpha" }, note: null } });
  expect(JSON.stringify(dropped.json)).not.toContain("1999");
  expect(await listOf(request, EXP)).toEqual(befores[0]);
  expect(await listOf(request, PROJ)).toEqual(befores[1]);
  const control = await ask(request, "change the Greenhouse Monitor description to say it runs daily", {
    kind: "list-edit",
    section: "projects",
    target: "Greenhouse Monitor",
    set: { description: "A Raspberry Pi that logs soil moisture and runs daily." },
    leftOut: [],
  });
  expect(asObj(control.json).kind).toBe("list-edit");
  expect((asObj(asObj(control.json).edit).after as { shortDesc: string }).shortDesc).toBe("A Raspberry Pi that logs soil moisture and runs daily.");
});

test("E2E-15: a malformed list reply is unclear, and the marks (c) (r) (tm) are accepted", async ({ request }) => {
  await seed(request, PROJ, P1, 0);
  const before = await listOf(request, PROJ);
  const robot = "change the Greenhouse Monitor description to a robot";
  const edit = (set: unknown) => ({ kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set });
  const runs: { instruction: string; reply: unknown }[] = [
    { instruction: robot, reply: { kind: "list-edit", section: "cloud", target: "Greenhouse Monitor", set: { description: "a robot" } } },
    { instruction: robot, reply: edit({ notes: "x" }) },
    { instruction: robot, reply: edit({ addTools: ["x"] }) },
    { instruction: robot, reply: edit({ description: null }) },
    { instruction: robot, reply: edit([]) },
    { instruction: robot, reply: { kind: "list-edit", section: "projects", set: { description: "a robot" } } },
    { instruction: robot, reply: { kind: "list-delete", section: "projects" } },
    { instruction: robot, reply: { kind: "list-add", section: "projects" } },
    { instruction: robot, reply: { kind: "list-add", section: "projects", fields: { title: 5 } } },
    { instruction: "add a project Alpha", reply: { kind: "list-add", section: "projects", fields: { title: "Alpha ✅" }, leftOut: [] } },
    { instruction: "add a project Alpha", reply: { kind: "list-add", section: "projects", fields: { title: "Alpha" }, leftOut: "x" } },
  ];
  for (const run of runs) {
    const r = await ask(request, run.instruction, run.reply);
    expect(r.json, JSON.stringify(run.reply)).toEqual(UNCLEAR_REPLY);
  }
  // A month in words is read, so the company the owner left out is asked about.
  const worded = await ask(request, "add a job Dev, March 2024", { kind: "list-add", section: "experience", fields: { title: "Dev", start: "March 2024" } });
  expect(worded.json).toEqual({ kind: "message", reason: "ask", text: 'What is the company of the experience entry "Dev"?' });
  const a = await ask(request, "add Microsoft Azure Fundamentals as a category", {
    kind: "list-add",
    section: "tech-stack",
    fields: { category: "Microsoft® Azure Fundamentals", tools: [] },
    leftOut: [],
  });
  expect(asObj(a.json).kind).toBe("list-add");
  expect(asObj(asObj(asObj(a.json).proposal).content).category).toBe("Microsoft® Azure Fundamentals");
  const b = await ask(request, "add a project Alpha™ and Beta©", { kind: "list-add", section: "projects", fields: { title: "Alpha™ and Beta©" }, leftOut: [] });
  expect(asObj(b.json).kind).toBe("list-add");
  expect(asObj(asObj(asObj(b.json).proposal).content).title).toBe("Alpha™ and Beta©");
  expect(await listOf(request, PROJ)).toEqual(before);
});

test("E2E-16: a change that does nothing is a message, and a repeated name is a duplicate line", async ({ request }) => {
  await seed(request, PROJ, P1, 0);
  await seed(request, EXP, X1, 0);
  await seed(request, TECH, T1, 0);
  const befores = [await listOf(request, PROJ), await listOf(request, EXP), await listOf(request, TECH)];
  const nothing = { kind: "message", reason: "nothing", text: "That would not change the project. Nothing was changed." };
  const r1 = await ask(request, "clear the GitHub link of Greenhouse Monitor", { kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set: { github: "" }, leftOut: [] });
  expect(r1.json).toEqual(nothing);
  const r2 = await ask(request, "change Greenhouse Monitor", { kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set: {}, leftOut: [] });
  expect(r2.json).toEqual(nothing);
  const r3 = await ask(request, "add python to Greenhouse Monitor tech", { kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set: { addTech: ["python"] }, leftOut: [] });
  const e3 = asObj(asObj(r3.json).edit);
  expect(e3.duplicates).toEqual(['The tech name "python" is already in the project.']);
  expect((e3.after as { tech: unknown }).tech).toEqual(["Python", "SQLite", "python"]);
  const r4 = await ask(request, "add docker to my Cloud tools", { kind: "list-edit", section: "tech-stack", target: "Cloud", set: { addTools: ["docker"] }, leftOut: [] });
  const e4 = asObj(asObj(r4.json).edit);
  expect(e4.duplicates).toEqual(['The tool "docker" is already in the category.']);
  expect((e4.after as { tools: unknown[] }).tools.at(-1)).toEqual({ name: "docker", icon: "" });
  const r5 = await ask(request, "rename my Acme job to cloud engineer", { kind: "list-edit", section: "experience", target: "Acme", set: { title: "cloud engineer" }, leftOut: [] });
  const e5 = asObj(asObj(r5.json).edit);
  expect((e5.before as { title: string }).title).toBe("Cloud Engineer");
  expect((e5.after as { title: string }).title).toBe("cloud engineer");
  expect(await listOf(request, PROJ)).toEqual(befores[0]);
  expect(await listOf(request, EXP)).toEqual(befores[1]);
  expect(await listOf(request, TECH)).toEqual(befores[2]);
});

test("E2E-17: details the entry cannot hold are named in a note and left out", async ({ request }) => {
  const exp = (leftOut: string[]) => ({
    kind: "list-add",
    section: "experience",
    fields: { title: "Dev", company: "Acme", start: "2024-03", current: true, description: "building tools" },
    leftOut,
  });
  const base = "add a job: Dev at Acme, March 2024 to now, building tools, based in Singapore";
  const r1 = await ask(request, base, exp(["based in Singapore"]));
  const p1 = asObj(asObj(r1.json).proposal);
  expect(p1.note).toBe('An experience entry holds only its title, company, months, description and detail lines, so "based in Singapore" is left out.');
  expect(JSON.stringify(p1.content)).not.toContain("Singapore");
  const r2 = await ask(request, base + ", salary 5000", exp(["based in Singapore", "salary 5000"]));
  expect(asObj(asObj(r2.json).proposal).note).toBe(
    'An experience entry holds only its title, company, months, description and detail lines, so "based in Singapore" and "salary 5000" are left out.',
  );
  const r3 = await ask(request, "add a project Alpha, red, blue", { kind: "list-add", section: "projects", fields: { title: "Alpha" }, leftOut: ["red"] });
  expect(asObj(asObj(r3.json).proposal).note).toBe('A project holds only its title, short description, tech names and two links, so "red" is left out.');
  const r4 = await ask(request, "add the category Tools, red", { kind: "list-add", section: "tech-stack", fields: { category: "Tools", tools: [] }, leftOut: ["red"] });
  expect(asObj(asObj(r4.json).proposal).note).toBe('A tech stack category holds only a category name and tool names, so "red" is left out.');
  for (const url of [EXP, PROJ, TECH]) expect(await listOf(request, url)).toEqual({ entries: [] });
});

test("E2E-18: [guard] an unavailable answer service gives 503 and changes nothing", async ({ request }) => {
  await seed(request, EXP, X1, 0);
  setReply(XADDREPLY);
  const before = await listOf(request, EXP);
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "1");
  const a = await ownerPost(request, XADD1);
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  fs.rmSync(path.join(ANSWER_DIR, "down"), { force: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "unset"), "1");
  const b = await ownerPost(request, XADD1);
  expect(b.status).toBe(503);
  expect(b.json).toEqual({ error: "unavailable" });
  expect(await listOf(request, EXP)).toEqual(before);
});

test("E2E-19: the route is owner-first POST only, the store and the board read only, and the prompt names the list kinds", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const route = read("src/app/api/admin/assistant/route.ts");
  const store = read("src/lib/server/assistantStore.ts");
  const board = read("src/lib/server/assistantBoard.ts");
  const answer = read("src/lib/server/answer.ts");
  expect(route).toContain("export async function POST");
  for (const verb of ["GET", "PUT", "PATCH", "DELETE"]) expect(route).not.toContain("export async function " + verb);
  expect(route.indexOf("refusal()")).toBeGreaterThanOrEqual(0);
  expect(route.indexOf("refusal()")).toBeLessThan(route.indexOf("readBody("));
  for (const [name, text] of [["route", route], ["store", store], ["board", board]] as const) {
    for (const bad of [".add(", ".change(", ".remove(", ".update(", ".insert", "setForTask", "revalidate", "publish", "fetch(", "console."]) {
      expect(text.includes(bad), name + " must not contain " + bad).toBe(false);
    }
  }
  expect(board.startsWith('import "server-only";')).toBe(true);
  expect(assistantServerWriteImports()).toEqual([]);
  expect(assistantServerOwnQueries()).toEqual([]);
  expect(answer).toContain('export const ANSWER_MODEL = "claude-haiku-5-5"');
  expect(answer.split("claude-sonnet-5-5").length - 1).toBe(1);
  for (const kind of ["list-add", "list-edit", "list-delete", "cert-add", "delete"]) expect(answer).toContain('\\"kind\\":\\"' + kind + '\\"');
});

test("E2E-21: [guard] a list proposal changes nothing and publishes nothing", async ({ request }) => {
  await seed(request, EXP, X1, 0);
  await seed(request, PROJ, P1, 0);
  await seed(request, TECH, T1, 0);
  const snapshot = async (): Promise<string[]> => [
    (await ownerSend(request, "GET", "/api/admin/publish/status/")).text,
    (await ownerSend(request, "GET", EXP)).text,
    (await ownerSend(request, "GET", PROJ)).text,
    (await ownerSend(request, "GET", TECH)).text,
  ];
  const before = await snapshot();
  await ask(request, XADD1, XADDREPLY);
  await ask(request, PADD1, PADDREPLY);
  await ask(request, TEDIT1, TEDITREPLY);
  expect(await snapshot()).toEqual(before);
  expect(received()).toHaveLength(3);
});

// ---- Step 3: the cards and the saves behind their buttons ----
const PANEL = "/bright-warm-greenhouse/";
const PUBLISH = "/api/admin/publish/";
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
type ListEntry = { id: string; position: number; content: Record<string, unknown> };
const entriesOf = async (request: APIRequestContext, url: string): Promise<ListEntry[]> =>
  ((await listOf(request, url)) as { entries: ListEntry[] }).entries;
function versionsOf(table: string, id: string): { data: Record<string, unknown> }[] {
  const history = readDbFile().entryHistory as Record<string, Record<string, { data: Record<string, unknown> }[]>> | undefined;
  return history?.[table]?.[id] ?? [];
}
const visitorText = async (request: APIRequestContext): Promise<string> => (await request.get("/")).text();
const LM = (noun: string, Noun: string) => ({
  added: Noun + " added.",
  saved: Noun + " saved.",
  deleted: Noun + " deleted.",
  changed: "The " + noun + " changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  gone: "The " + noun + " no longer exists. Nothing was saved.",
  changedDelete: "The " + noun + " changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.",
  goneDelete: "The " + noun + " no longer exists. Nothing was deleted.",
  notSaved: "The " + noun + " was not saved. Try again.",
  notDeleted: "The " + noun + " was not deleted. Try again.",
});
const XM = LM("experience entry", "Experience entry");
const PM = LM("project", "Project");
const TM = LM("tech stack category", "Tech stack category");
const XADD_GROUP = "Proposed experience entry";
const downReply = { status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) };

test("E2E-25: an experience add shows a card and writes nothing", async ({ browser, request }) => {
  setReply(XADDREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, XADD1);
  const group = grp(page, XADD_GROUP);
  await expect(group).toBeVisible();
  await expect(group).toContainText('Add the experience entry "Cloud Engineer at Acme Pte Ltd"');
  const rows: [string, string][] = [
    ["Title", "Cloud Engineer"],
    ["Company", "Acme Pte Ltd"],
    ["Start month", "Mar 2024"],
    ["End month", "none"],
    ["Current job", "yes"],
    ["Description", "I run the CI pipeline and cut deploy time"],
    ["Detail lines", "none"],
  ];
  for (const [name, text] of rows) await expect(sub(group, name)).toContainText(text);
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  await expect(logOf(page)).toContainText(XADD1);
  expect(await listOf(request, EXP)).toEqual({ entries: [] });
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-26: a project add shows a card and writes nothing", async ({ browser, request }) => {
  setReply(PADDREPLY);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, PADD1);
  const group = grp(page, "Proposed project");
  await expect(group).toBeVisible();
  await expect(group).toContainText('Add the project "Greenhouse Monitor"');
  await expect(sub(group, "Short description")).toContainText("A Raspberry Pi that logs soil moisture.");
  await expect(sub(group, "Tech")).toContainText("Python, SQLite");
  await expect(sub(group, "GitHub link")).toContainText("none");
  await expect(sub(group, "Demo link")).toContainText("none");
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  expect(await listOf(request, PROJ)).toEqual({ entries: [] });
  await close();
});

test("E2E-27: Approve of an experience add saves one entry at the bottom", async ({ browser, request }) => {
  const legacy = { year: "2020", title: "Analyst", company: "Beta", duration: "2020 - 2021", description: "x", details: [] };
  await seed(request, EXP, legacy, 0);
  setReply(XADDREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, XADD1);
  const group = grp(page, XADD_GROUP);
  await expect(group).toBeVisible();
  const mark = requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(XM.added);
  await expect(group).toContainText("Saved");
  const entries = await entriesOf(request, EXP);
  expect(entries).toHaveLength(2);
  expect(entries[0].position).toBe(0);
  expect(entries[0].content).toMatchObject({ title: "Analyst", company: "Beta" });
  expect(entries[1].position).toBe(1);
  expect(entries[1].content).toEqual(X1);
  const after = requests.slice(mark).filter((r) => r.method !== "GET");
  expect(after.map((r) => r.method + " " + r.path)).toEqual(["POST " + EXP]);
  expect(JSON.parse(after[0].body ?? "null")).toEqual({ content: X1, position: 1 });
  expect(requests.some((r) => r.path.includes(PUBLISH) && r.method !== "GET")).toBe(false);
  await close();
});

test("E2E-28: Approve of a project add saves one project", async ({ browser, request }) => {
  setReply(PADDREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, PADD1);
  const group = grp(page, "Proposed project");
  await expect(group).toBeVisible();
  const mark = requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(PM.added);
  await expect(group).toContainText("Saved");
  const entries = await entriesOf(request, PROJ);
  expect(entries.map((e) => [e.position, e.content])).toEqual([
    [0, { title: "Greenhouse Monitor", shortDesc: "A Raspberry Pi that logs soil moisture.", description: [], tech: ["Python", "SQLite"], github: "", demo: "" }],
  ]);
  expect(writes(requests.slice(mark))).toEqual(["POST " + PROJ]);
  await close();
});

test("E2E-29: an approved add is Not live and the visitor page is unchanged", async ({ browser, request }) => {
  test.setTimeout(120000);
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => (await visitorText(request)).includes("Cloud Engineer"), { timeout: 60000 }).toBe(false);
  setReply(XADDREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, XADD1);
  const group = grp(page, XADD_GROUP);
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  expect(await visitorText(request)).not.toContain("Cloud Engineer");
  const id = (await entriesOf(request, EXP))[0].id;
  const status = (await ownerSend(request, "GET", PUBLISH + "status/")).json as { changes: { section: string; id: string }[] };
  expect(status.changes.some((c) => c.section === "experience" && c.id === id)).toBe(true);
  await expect(page.getByRole("status").filter({ hasText: "1 change not live" }).first()).toBeVisible();
  expect(requests.filter((r) => r.path.includes(PUBLISH) && !(r.method === "GET" && r.path.includes(PUBLISH + "status/")))).toEqual([]);
  await close();
});

test("E2E-30: a tech stack change shows a before and after card and writes nothing", async ({ browser, request }) => {
  await seed(request, TECH, T1, 0);
  setReply(TEDITREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, TEDIT1);
  const group = grp(page, "Proposed tech stack category change");
  await expect(group).toBeVisible();
  await expect(group).toContainText('Change to the tech stack category "Cloud"');
  await expect(sub(group, "Tools")).toContainText("Before: AWS, Docker");
  await expect(sub(group, "Tools")).toContainText("After: AWS, Docker, Terraform");
  await expect(sub(group, "Category")).toContainText("Unchanged: Cloud");
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  expect((await entriesOf(request, TECH))[0].content.tools).toHaveLength(2);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-31: Approve of a tech stack change saves one update with a saved version", async ({ browser, request }) => {
  const id = await seed(request, TECH, T1, 0);
  await seed(request, TECH, { category: "Data", tools: [{ name: "Postgres", icon: "/icons/pg.png" }] }, 1);
  setReply(TEDITREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, TEDIT1);
  const group = grp(page, "Proposed tech stack category change");
  await expect(group).toBeVisible();
  const mark = requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(TM.saved);
  await expect(group).toContainText("Saved");
  const entries = await entriesOf(request, TECH);
  expect(entries[0].content).toEqual({ category: "Cloud", tools: [...T1.tools, { name: "Terraform", icon: "" }] });
  expect(entries[1].content).toEqual({ category: "Data", tools: [{ name: "Postgres", icon: "/icons/pg.png" }] });
  expect(versionsOf("tech_categories", id).map((v) => (v.data.tools as unknown[]).length)).toEqual([2, 3]);
  const after = requests.slice(mark).filter((r) => r.method !== "GET");
  expect(after.map((r) => r.method + " " + r.path)).toEqual(["PUT " + TECH + "?id=" + id]);
  await close();
});

test("E2E-32: a project change shows a before and after card and writes nothing", async ({ browser, request }) => {
  await seed(request, PROJ, P1, 0);
  setReply(PEDITREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, PEDIT1);
  const group = grp(page, "Proposed project change");
  await expect(group).toBeVisible();
  await expect(group).toContainText('Change to the project "Greenhouse Monitor"');
  await expect(sub(group, "Short description")).toContainText("Before: A Raspberry Pi that logs soil moisture.");
  await expect(sub(group, "Short description")).toContainText("After: A Raspberry Pi that logs soil moisture and also sends a text alert when soil is dry.");
  await expect(sub(group, "Title")).toContainText("Unchanged: Greenhouse Monitor");
  await expect(sub(group, "Tech")).toContainText("Unchanged: Python, SQLite");
  await expect(sub(group, "GitHub link")).toContainText("Unchanged: none");
  await expect(sub(group, "Demo link")).toContainText("Unchanged: none");
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  expect((await entriesOf(request, PROJ))[0].content.shortDesc).toBe(P1.shortDesc);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-33: Approve of a project change saves one update and keeps the paragraphs", async ({ browser, request }) => {
  const id = await seed(request, PROJ, P1, 0);
  await seed(request, PROJ, P2, 1);
  setReply(PEDITREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, PEDIT1);
  const group = grp(page, "Proposed project change");
  await expect(group).toBeVisible();
  const mark = requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(page)).toContainText(PM.saved);
  await expect(group).toContainText("Saved");
  const newDesc = "A Raspberry Pi that logs soil moisture and also sends a text alert when soil is dry.";
  const entries = await entriesOf(request, PROJ);
  expect(entries[0].content).toEqual({ ...P1, shortDesc: newDesc });
  expect(entries[1].content).toEqual(P2);
  expect(versionsOf("projects", id).map((v) => v.data.shortDesc)).toEqual([P1.shortDesc, newDesc]);
  const after = requests.slice(mark).filter((r) => r.method !== "GET");
  expect(after.map((r) => r.method + " " + r.path)).toEqual(["PUT " + PROJ + "?id=" + id]);
  await close();
});

test("E2E-34: a deletion card deletes nothing, and Approve only opens the confirmation", async ({ browser, request }) => {
  await seed(request, EXP, X1, 0);
  setReply(XDELREPLY);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, "delete my Acme job");
  const group = grp(page, "Proposed experience entry deletion");
  await expect(group).toBeVisible();
  await expect(group).toContainText('Delete the experience entry "Cloud Engineer at Acme Pte Ltd"');
  await expect(group).toContainText("Company");
  await expect(group).toContainText("Acme Pte Ltd");
  await expect(group).toContainText("Period");
  await expect(group).toContainText("Mar 2024 – present");
  await expect(group).toContainText("Description");
  await expect(group).toContainText("I run the CI pipeline and cut deploy time");
  await expect(btn(group, "Approve")).toBeEnabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  await expect(btn(page.locator("body"), "Confirm delete")).toHaveCount(0);
  await expect(grp(page, "Confirm deletion")).toHaveCount(0);
  expect(await entriesOf(request, EXP)).toHaveLength(1);
  await btn(group, "Approve").click();
  const confirm = sub(group, "Confirm deletion");
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Delete "Cloud Engineer at Acme Pte Ltd"? This cannot be undone.');
  await expect(btn(confirm, "Confirm delete")).toBeEnabled();
  await expect(btn(confirm, "Cancel")).toBeEnabled();
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeDisabled();
  expect(await entriesOf(request, EXP)).toHaveLength(1);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  await close();
});

test("E2E-35: Confirm delete deletes one entry and the visitor page is unchanged", async ({ browser, request }) => {
  test.setTimeout(120000);
  const id = await seed(request, EXP, X1, 0);
  expect((await ownerSend(request, "POST", PUBLISH)).status).toBe(200);
  await expect.poll(async () => (await visitorText(request)).includes("Cloud Engineer"), { timeout: 60000 }).toBe(true);
  setReply(XDELREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, "delete my Acme job");
  const group = grp(page, "Proposed experience entry deletion");
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  const mark = requests.length;
  await btn(sub(group, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(page)).toContainText(XM.deleted);
  await expect(group).toContainText("Deleted");
  expect(await listOf(request, EXP)).toEqual({ entries: [] });
  expect(requests.slice(mark).filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path)).toEqual(["DELETE " + EXP + "?id=" + id]);
  expect(await visitorText(request)).toContain("Cloud Engineer");
  await close();
});

test("E2E-36: Reject and Cancel change nothing", async ({ browser, request }) => {
  await seed(request, PROJ, P1, 0);
  const expBefore = await listOf(request, EXP);
  const projBefore = await listOf(request, PROJ);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  setReply(XADDREPLY);
  await sendInstruction(page, XADD1);
  const add = grp(page, XADD_GROUP);
  await expect(add).toBeVisible();
  await btn(add, "Reject").click();
  await expect(add).toContainText("Rejected");
  setReply(PEDITREPLY);
  await sendInstruction(page, PEDIT1);
  const edit = grp(page, "Proposed project change");
  await expect(edit).toBeVisible();
  await btn(edit, "Reject").click();
  await expect(edit).toContainText("Rejected");
  setReply(PDELREPLY);
  await sendInstruction(page, PDEL1);
  const del = grp(page, "Proposed project deletion");
  await expect(del).toBeVisible();
  await btn(del, "Approve").click();
  await btn(sub(del, "Confirm deletion"), "Cancel").click();
  await expect(del).toContainText("Cancelled");
  for (const g of [add, edit, del]) {
    await expect(btn(g, "Approve")).toBeDisabled();
    await expect(btn(g, "Reject")).toBeDisabled();
  }
  await expect(logOf(page).getByText("Nothing was changed.", { exact: true })).toHaveCount(2);
  await expect(logOf(page).getByText("Nothing was deleted.", { exact: true })).toHaveCount(1);
  expect(await listOf(request, EXP)).toEqual(expBefore);
  expect(await listOf(request, PROJ)).toEqual(projBefore);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE, "POST " + ROUTE, "POST " + ROUTE]);
  await close();
});

test("E2E-37: [guard] several matches show a message and no card", async ({ browser, request }) => {
  await seed(request, PROJ, P1, 0);
  await seed(request, PROJ, P2, 1);
  setReply({ kind: "list-delete", section: "projects", target: "Monitor" });
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendInstruction(page, "delete the Monitor project");
  await expect(logOf(page)).toContainText('Which project do you mean: "Greenhouse Monitor" or "Pond Monitor"? Nothing was changed.');
  await expect(page.getByRole("group", { name: /^Proposed/ })).toHaveCount(0);
  expect(writes(requests.slice(mark))).toEqual(["POST " + ROUTE]);
  expect(await entriesOf(request, PROJ)).toHaveLength(2);
  await close();
});

test("E2E-38: field problems show on the card and block Approve", async ({ browser, request }) => {
  const { page, close } = await ownerPage(browser);
  setReply({ kind: "list-add", section: "experience", fields: { title: "Dev", company: "Acme", start: "2024-03", current: true }, leftOut: [] });
  await sendInstruction(page, "add a job: Dev at Acme, March 2024 to now");
  const first = grp(page, XADD_GROUP);
  await expect(first).toBeVisible();
  await expect(sub(first, "Description")).toContainText("none");
  await expect(sub(first, "Description")).toContainText("Problem: Description is required");
  await expect(sub(first, "Title")).not.toContainText("Problem:");
  await expect(btn(first, "Approve")).toBeDisabled();
  await expect(btn(first, "Reject")).toBeEnabled();
  await btn(first, "Reject").click();
  await expect(first).toContainText("Rejected");
  expect(await listOf(request, EXP)).toEqual({ entries: [] });
  setReply(XADDREPLY);
  await sendInstruction(page, XADD1);
  const second = grp(page, XADD_GROUP).last();
  await expect(second).toContainText('Add the experience entry "Cloud Engineer at Acme Pte Ltd"');
  await expect(btn(second, "Approve")).toBeEnabled();
  await expect(second).not.toContainText("Problem:");
  setReply({
    kind: "list-add",
    section: "experience",
    fields: { title: "Dev", company: "Acme", start: "2025-06", end: "2024-03", description: "building tools" },
    leftOut: [],
  });
  await sendInstruction(page, "add a job: Dev at Acme from June 2025 to March 2024, building tools");
  const third = grp(page, XADD_GROUP).last();
  await expect(third).toContainText("Problem: The end month cannot be before the start");
  await expect(btn(third, "Approve")).toBeDisabled();
  expect(await listOf(request, EXP)).toEqual({ entries: [] });
  await close();
});

test("E2E-39: a left-out note follows the card and the card does not hold it", async ({ browser }) => {
  setReply({
    kind: "list-add",
    section: "experience",
    fields: { title: "Dev", company: "Acme", start: "2024-03", current: true, description: "building tools" },
    leftOut: ["based in Singapore"],
  });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "add a job: Dev at Acme, March 2024 to now, building tools, based in Singapore");
  const group = grp(page, XADD_GROUP);
  await expect(group).toBeVisible();
  const note = 'An experience entry holds only its title, company, months, description and detail lines, so "based in Singapore" is left out.';
  await expect(logOf(page)).toContainText(note);
  await expect(group).not.toContainText("Singapore");
  const text = (await logOf(page).innerText()).replace(/\s+/g, " ");
  expect(text.indexOf("Add the experience entry")).toBeGreaterThanOrEqual(0);
  expect(text.indexOf(note)).toBeGreaterThan(text.indexOf("Add the experience entry"));
  await close();
});

test("E2E-40: a stale or vanished entry refuses Approve and Confirm delete", async ({ browser, request }) => {
  const techContent = { category: "Cloud", tools: [{ name: "AWS", icon: "/icons/aws.png" }] };
  // 1: changed after the proposal
  let id = await seed(request, TECH, T1, 0);
  setReply(TEDITREPLY);
  let ui = await ownerPage(browser);
  await sendInstruction(ui.page, TEDIT1);
  let group = grp(ui.page, "Proposed tech stack category change");
  await expect(group).toBeVisible();
  expect((await ownerSend(request, "PUT", TECH + "?id=" + id, { content: techContent })).status).toBe(200);
  let mark = ui.requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(ui.page)).toContainText(TM.changed);
  await expect(group).toContainText("Out of date");
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeDisabled();
  expect((await entriesOf(request, TECH))[0].content.tools).toHaveLength(1);
  expect(writes(ui.requests.slice(mark))).toEqual([]);
  await ui.close();

  // 2: gone
  reset();
  id = await seed(request, TECH, T1, 0);
  setReply(TEDITREPLY);
  ui = await ownerPage(browser);
  await sendInstruction(ui.page, TEDIT1);
  group = grp(ui.page, "Proposed tech stack category change");
  await expect(group).toBeVisible();
  expect((await ownerSend(request, "DELETE", TECH + "?id=" + id)).status).toBe(200);
  mark = ui.requests.length;
  await btn(group, "Approve").click();
  await expect(logOf(ui.page)).toContainText(TM.gone);
  expect(await listOf(request, TECH)).toEqual({ entries: [] });
  expect(ui.requests.slice(mark).some((r) => r.method === "POST" && r.path.startsWith(TECH))).toBe(false);
  await ui.close();

  // 3: delete, changed
  reset();
  id = await seed(request, PROJ, P1, 0);
  setReply(PDELREPLY);
  ui = await ownerPage(browser);
  await sendInstruction(ui.page, PDEL1);
  group = grp(ui.page, "Proposed project deletion");
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  expect((await ownerSend(request, "PUT", PROJ + "?id=" + id, { content: { ...P1, demo: "https://example.com/demo" } })).status).toBe(200);
  mark = ui.requests.length;
  await btn(sub(group, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(ui.page)).toContainText(PM.changedDelete);
  await expect(group).toContainText("Out of date");
  expect(await entriesOf(request, PROJ)).toHaveLength(1);
  expect(ui.requests.slice(mark).some((r) => r.method === "DELETE")).toBe(false);
  await ui.close();

  // 4: delete, gone
  reset();
  id = await seed(request, PROJ, P1, 0);
  setReply(PDELREPLY);
  ui = await ownerPage(browser);
  await sendInstruction(ui.page, PDEL1);
  group = grp(ui.page, "Proposed project deletion");
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  expect((await ownerSend(request, "DELETE", PROJ + "?id=" + id)).status).toBe(200);
  mark = ui.requests.length;
  await btn(sub(group, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(ui.page)).toContainText(PM.goneDelete);
  expect(ui.requests.slice(mark).some((r) => r.method === "DELETE")).toBe(false);
  await ui.close();
});

test("E2E-41: a failed save or delete leaves the card pending and a retry works", async ({ browser, request }) => {
  const failing = (method: string) => async (route: import("@playwright/test").Route) => {
    if (route.request().method() === method) await route.fulfill(downReply);
    else await route.continue();
  };
  // add
  setReply(XADDREPLY);
  let ui = await ownerPage(browser);
  await sendInstruction(ui.page, XADD1);
  let group = grp(ui.page, XADD_GROUP);
  await expect(group).toBeVisible();
  await ui.page.route("**/api/admin/experience/**", failing("POST"));
  await btn(group, "Approve").click();
  await expect(logOf(ui.page)).toContainText(XM.notSaved);
  expect(await listOf(request, EXP)).toEqual({ entries: [] });
  await expect(group).toBeVisible();
  await expect(btn(group, "Approve")).toBeEnabled();
  await ui.page.unrouteAll();
  await btn(group, "Approve").click();
  await expect(logOf(ui.page)).toContainText(XM.added);
  expect(await entriesOf(request, EXP)).toHaveLength(1);
  await ui.close();

  // change
  reset();
  await seed(request, TECH, T1, 0);
  setReply(TEDITREPLY);
  ui = await ownerPage(browser);
  await sendInstruction(ui.page, TEDIT1);
  group = grp(ui.page, "Proposed tech stack category change");
  await expect(group).toBeVisible();
  await ui.page.route("**/api/admin/tech-stack/**", failing("PUT"));
  await btn(group, "Approve").click();
  await expect(logOf(ui.page)).toContainText(TM.notSaved);
  await expect(btn(group, "Approve")).toBeEnabled();
  expect((await entriesOf(request, TECH))[0].content.tools).toHaveLength(2);
  await ui.page.unrouteAll();
  await btn(group, "Approve").click();
  await expect(logOf(ui.page)).toContainText(TM.saved);
  expect((await entriesOf(request, TECH))[0].content.tools).toHaveLength(3);
  await ui.close();

  // delete
  reset();
  await seed(request, PROJ, P1, 0);
  setReply(PDELREPLY);
  ui = await ownerPage(browser);
  await sendInstruction(ui.page, PDEL1);
  group = grp(ui.page, "Proposed project deletion");
  await expect(group).toBeVisible();
  await btn(group, "Approve").click();
  await ui.page.route("**/api/admin/projects/**", failing("DELETE"));
  await btn(sub(group, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(ui.page)).toContainText(PM.notDeleted);
  expect(await entriesOf(request, PROJ)).toHaveLength(1);
  await expect(btn(sub(group, "Confirm deletion"), "Confirm delete")).toBeEnabled();
  await ui.page.unrouteAll();
  await btn(sub(group, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(ui.page)).toContainText(PM.deleted);
  expect(await listOf(request, PROJ)).toEqual({ entries: [] });
  await ui.close();
});

test("E2E-42: a double press saves once", async ({ browser, request }) => {
  setReply(XADDREPLY);
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, XADD1);
  const group = grp(page, XADD_GROUP);
  await expect(group).toBeVisible();
  await page.route("**/api/admin/experience/**", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const mark = requests.length;
  await btn(group, "Approve").dblclick();
  await expect(group).toContainText("Saved");
  expect(requests.slice(mark).filter((r) => r.method === "POST" && r.path.startsWith(EXP))).toHaveLength(1);
  await expect(logOf(page).getByText(XM.added, { exact: true })).toHaveCount(1);
  expect(await entriesOf(request, EXP)).toHaveLength(1);
  await close();
});

test("E2E-43: a reload drops the cards and the chat, and nothing is stored in the browser", async ({ browser, request }) => {
  setReply(XADDREPLY);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, XADD1);
  await expect(grp(page, XADD_GROUP)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(page.getByRole("group", { name: /^Proposed/ })).toHaveCount(0);
  expect(await page.getByText(XADD1).count()).toBe(0);
  const stored = await page.evaluate(() => {
    const out: string[] = [];
    for (const store of [window.localStorage, window.sessionStorage]) {
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i) ?? "";
        out.push(key, store.getItem(key) ?? "");
      }
    }
    return out;
  });
  for (const text of stored) {
    expect(text.toLowerCase()).not.toContain("assistant");
    expect(text).not.toContain("Acme");
  }
  expect(await listOf(request, EXP)).toEqual({ entries: [] });
  await close();
});

test("E2E-44: the cards fit a 375 px phone", async ({ browser, request }) => {
  const a60 = "a".repeat(60);
  await seed(request, PROJ, { ...P1, title: a60, shortDesc: "s".repeat(80), github: "https://example.com/" + "c".repeat(80) }, 0);
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  const fits = async (): Promise<void> => {
    const result = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth <= window.innerWidth;
      const bad: string[] = [];
      for (const b of Array.from(document.querySelectorAll('[role="log"] button'))) {
        const r = b.getBoundingClientRect();
        if (r.width > 0 && (r.x < 0 || r.x + r.width > 375)) bad.push((b.textContent ?? "") + ":" + r.x + ":" + r.width);
      }
      return { wide, bad };
    });
    expect(result.wide).toBe(true);
    expect(result.bad).toEqual([]);
  };
  setReply({ kind: "list-edit", section: "projects", target: a60, set: { github: "https://example.com/" + "d".repeat(80) }, leftOut: [] });
  await sendInstruction(page, "change the GitHub link of " + a60 + " to https://example.com/" + "d".repeat(80));
  const edit = grp(page, "Proposed project change");
  await expect(edit).toBeVisible();
  await edit.scrollIntoViewIfNeeded();
  await fits();
  setReply({ kind: "list-delete", section: "projects", target: a60 });
  await sendInstruction(page, "delete " + a60);
  const del = grp(page, "Proposed project deletion");
  await expect(del).toBeVisible();
  await btn(del, "Approve").click();
  await expect(btn(sub(del, "Confirm deletion"), "Confirm delete")).toBeVisible();
  await del.scrollIntoViewIfNeeded();
  await fits();
  setReply({
    kind: "list-add",
    section: "experience",
    fields: { title: "Dev", company: a60, start: "2024-03", current: true, description: "building tools" },
    leftOut: [],
  });
  await sendInstruction(page, "add a job: Dev at " + a60 + ", March 2024 to now, building tools");
  await expect(grp(page, XADD_GROUP)).toBeVisible();
  await fits();
  await close();
});

test("E2E-45: a name already in the list is a duplicate line and does not block Approve", async ({ browser, request }) => {
  await seed(request, PROJ, P1, 0);
  await seed(request, TECH, T1, 0);
  setReply({ kind: "list-add", section: "projects", fields: { title: "greenhouse monitor" }, leftOut: [] });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "add a project greenhouse monitor");
  const add = grp(page, "Proposed project");
  await expect(add).toBeVisible();
  await expect(add).toContainText('A project named "greenhouse monitor" is already in the list.');
  await expect(btn(add, "Approve")).toBeEnabled();
  await btn(add, "Approve").click();
  await expect(add).toContainText("Saved");
  expect((await entriesOf(request, PROJ)).map((e) => e.content.title)).toEqual(["Greenhouse Monitor", "greenhouse monitor"]);
  setReply({ kind: "list-edit", section: "tech-stack", target: "Cloud", set: { addTools: ["docker"] }, leftOut: [] });
  await sendInstruction(page, "add docker to my Cloud tools");
  const edit = grp(page, "Proposed tech stack category change");
  await expect(edit).toBeVisible();
  await expect(edit).toContainText('The tool "docker" is already in the category.');
  await expect(btn(edit, "Approve")).toBeEnabled();
  await close();
});

test("E2E-48: a list edit card decides changed from the values, not the displayed text", async ({ browser, request }) => {
  // A project with no tech shows "none"; adding a tech named "none" shows "none" too, but stores a value.
  const id = await seed(request, PROJ, { ...P1, tech: [] }, 0);
  setReply({ kind: "list-edit", section: "projects", target: "Greenhouse Monitor", set: { addTech: ["none"] }, leftOut: [] });
  const { page, requests, close } = await ownerPage(browser);
  await sendInstruction(page, "add none to the Greenhouse Monitor tech");
  const group = grp(page, "Proposed project change");
  await expect(group).toBeVisible();
  await expect(sub(group, "Tech")).toContainText("Before: none");
  await expect(sub(group, "Tech")).toContainText("After: none");
  await expect(sub(group, "Tech")).not.toContainText("Unchanged");
  await expect(sub(group, "Title")).toContainText("Unchanged: Greenhouse Monitor");
  const mark = requests.length;
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  expect((await entriesOf(request, PROJ))[0].content.tech).toEqual(["none"]);
  expect(requests.slice(mark).filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path)).toEqual(["PUT " + PROJ + "?id=" + id]);
  await close();
});

test("E2E-46: the standing documents name the list kinds", async () => {
  const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const claude = read("CLAUDE.md");
  const row = claude.split("\n").find((l) => l.startsWith("| `/api/admin/assistant/`")) ?? "";
  expect(row).not.toBe("");
  for (const phrase of [
    "change one named task",
    "delete one named task",
    "add, change or delete one named certification",
    "add, change or delete one named experience entry, project or tech stack category",
  ]) expect(row).toContain(phrase);
  const para = claude.split("\n").find((l) => l.startsWith("The Overview assistant")) ?? "";
  expect(para).not.toBe("");
  for (const phrase of ["to find the task by its title", "no task description, note, checklist item", "Certifications list", "Experience, Projects and Tech stack lists"]) expect(para).toContain(phrase);
  expect(claude).toContain("claude-sonnet-5-5");
  expect(claude).toContain("claude-haiku-5-5");
  expect(read("Reference.md").split("\n").some((l) => l.includes("AssistantListCards"))).toBe(true);
});

test("E2E-47: [guard] the list assistant files stay isolated", async () => {
  expect(commonAssistantViolations()).toEqual({});
  const leaves = ["src/lib/admin/assistantLists.ts", "src/lib/admin/assistantListSections.ts"];
  expect(importsOfModules(leaves, ["src/lib/admin/assistant", "src/lib/admin/assistantEdit", "src/lib/admin/assistantCert"])).toEqual([]);
});

test("E2E-49: a stored certification name with stray spaces is kept as stored when only its link is edited", async ({ request }) => {
  const stored = { name: " AWS Cloud Practitioner ", icon: "/certs/aws.png", url: "https://example.com/old" };
  // The route trims on save, so the stored value with spaces is written straight into the stand-in database.
  const id = await seed(request, "/api/admin/certifications/", { ...stored, name: "AWS Cloud Practitioner" }, 0);
  const file = readDbFile();
  const records = file.certifications as { id: string; data: Record<string, unknown> }[];
  records.find((record) => record.id === id)!.data.name = stored.name;
  fs.writeFileSync(DB_FILE, JSON.stringify(file));
  const r = await ask(request, "change the link of AWS Cloud Practitioner to https://example.com/new", {
    kind: "cert-edit",
    target: "AWS Cloud Practitioner",
    set: { link: "https://example.com/new" },
  });
  const edit = asObj(asObj(r.json).edit);
  expect(asObj(r.json).kind).toBe("list-edit");
  expect(edit.entryId).toBe(id);
  expect(edit.before).toEqual(stored);
  expect(edit.after).toEqual({ ...stored, url: "https://example.com/new" });
  expect(edit.problems).toEqual({});
});
