import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { commonAssistantViolations } from "./support/assistantLayering";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const ROUTE = "/api/admin/assistant/";
const EXP = "/api/admin/experience/";
const PROJ = "/api/admin/projects/";
const TECH = "/api/admin/tech-stack/";
const CERT = "/api/admin/certifications/";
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
const ownerSend = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);
const ownerPost = async (request: APIRequestContext, body: unknown): Promise<Reply> => ownerSend(request, "POST", ROUTE, body);
const ownerAsk = async (request: APIRequestContext, instruction: string): Promise<Reply> => ownerPost(request, { instruction });

async function seed(request: APIRequestContext, url: string, content: unknown, position: number): Promise<string> {
  const r = await ownerSend(request, "POST", url, { position, content });
  expect(r.status).toBe(200);
  return String((r.json as { id: unknown }).id);
}
const listOf = async (request: APIRequestContext, url: string): Promise<unknown> => (await ownerSend(request, "GET", url)).json;
const EMPTY = { entries: [] };
const asObj = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;

function received(): { body: Record<string, unknown> }[] {
  const file = path.join(ANSWER_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { body: Record<string, unknown> })
    .filter((entry) => entry.body?.model === "claude-sonnet-5-5");
}

const IX = "add a job: Cloud Engineer at Acme Pte Ltd, March 2024 to now";
const DX = "Builds and runs cloud infrastructure for the company's services.";
const RX = {
  kind: "list-add",
  section: "experience",
  fields: { title: "Cloud Engineer", company: "Acme Pte Ltd", start: "2024-03", end: null, current: true, description: DX, details: ["Automates deployments", "Monitors service health"] },
  leftOut: [],
};
const IP = "add a project called Greenhouse Monitor, a Raspberry Pi that logs soil moisture";
const DP = "A Raspberry Pi that logs soil moisture and shows the readings on a small page.";
const RP = {
  kind: "list-add",
  section: "projects",
  fields: { title: "Greenhouse Monitor", description: DP, tech: ["Python", "Raspberry Pi", "SQLite"], github: null, demo: null },
  leftOut: [],
};
const IT = "add a tech stack category Cloud";
const RT = { kind: "list-add", section: "tech-stack", fields: { category: "Cloud", tools: ["AWS", "Azure", "Google Cloud", "Terraform"] }, leftOut: [] };
const IC = "add a certification AWS Cloud Practitioner";
const RC = { kind: "cert-add", name: "AWS Cloud Practitioner", link: null, badge: null, leftOut: [] };
const IA = "add a job: Cloud Engineer at Acme Pte Ltd";
const RA = { ...RX, fields: { ...RX.fields, start: null, current: false, details: [] } };
const RA2 = { ...RA, fields: { ...RA.fields, start: "2024-03" } };
const UNCLEAR = { kind: "message", reason: "unclear", text: "The assistant could not prepare a list change from that. Nothing was changed. Try rewording it." };

const xadd = (fields: Record<string, unknown>) => ({ kind: "list-add", section: "experience", fields, leftOut: [] });
const padd = (fields: Record<string, unknown>) => ({ kind: "list-add", section: "projects", fields, leftOut: [] });
const tadd = (fields: Record<string, unknown>) => ({ kind: "list-add", section: "tech-stack", fields, leftOut: [] });
const askMsg = (text: string) => ({ kind: "message", reason: "ask", text });

async function run(request: APIRequestContext, instruction: string, reply: unknown): Promise<Reply> {
  setReply(reply);
  const r = await ownerAsk(request, instruction);
  expect(r.status, instruction).toBe(200);
  return r;
}
async function allEmpty(request: APIRequestContext): Promise<void> {
  for (const url of [EXP, PROJ, TECH]) expect(await listOf(request, url)).toEqual(EMPTY);
}

test.beforeEach(() => reset());

test("E2E-01: an experience add with a suggested description and details is marked", async ({ request }) => {
  setReply(RX);
  const r = await ownerAsk(request, IX);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "list-add",
    section: "experience",
    proposal: {
      content: {
        year: "2024",
        title: "Cloud Engineer",
        company: "Acme Pte Ltd",
        duration: "Mar 2024 – present",
        description: DX,
        details: ["Automates deployments", "Monitors service health"],
        startMonth: "2024-03",
        endMonth: "",
        current: true,
      },
      problems: {},
      duplicates: [],
      note: null,
      suggested: ["description", "details"],
    },
  });
  expect(await listOf(request, EXP)).toEqual(EMPTY);
});

test("E2E-02: a project add with a suggested description and tech is marked", async ({ request }) => {
  setReply(RP);
  const r = await ownerAsk(request, IP);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "list-add",
    section: "projects",
    proposal: {
      content: { title: "Greenhouse Monitor", shortDesc: DP, description: [], tech: ["Python", "Raspberry Pi", "SQLite"], github: "", demo: "" },
      problems: {},
      duplicates: [],
      note: null,
      suggested: ["description", "tech"],
    },
  });
  expect(await listOf(request, PROJ)).toEqual(EMPTY);
});

test("E2E-03: a tech stack add with suggested tools is marked", async ({ request }) => {
  setReply(RT);
  const r = await ownerAsk(request, IT);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "list-add",
    section: "tech-stack",
    proposal: {
      content: {
        category: "Cloud",
        tools: [
          { name: "AWS", icon: "" },
          { name: "Azure", icon: "" },
          { name: "Google Cloud", icon: "" },
          { name: "Terraform", icon: "" },
        ],
      },
      problems: {},
      duplicates: [],
      note: null,
      suggested: ["tools"],
    },
  });
  expect(await listOf(request, TECH)).toEqual(EMPTY);
});

test("E2E-04 [guard]: a certification add is never marked and keeps its two problems", async ({ request }) => {
  setReply(RC);
  const r = await ownerAsk(request, IC);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({
    kind: "list-add",
    section: "certifications",
    proposal: {
      content: { name: "AWS Cloud Practitioner", icon: "", url: "" },
      problems: { icon: "Enter a badge image path that starts with /", url: "Enter a link that starts with https://" },
      duplicates: [],
      note: null,
    },
  });
  expect(r.text).not.toContain("suggested");
  expect(await listOf(request, CERT)).toEqual(EMPTY);
});

test("E2E-05: a missing start month is asked, and the answer gives a marked card", async ({ request }) => {
  setReply(RA);
  const first = await ownerAsk(request, IA);
  expect(first.status).toBe(200);
  expect(first.headers["x-assistant-turn"]).toBeTruthy();
  expect(first.json).toEqual(askMsg('What is the start month of the experience entry "Cloud Engineer"?'));
  expect(await listOf(request, EXP)).toEqual(EMPTY);

  setReply(RA2);
  const second = await ownerPost(request, { instruction: "March 2024", turns: [{ instruction: IA, reply: JSON.stringify(RA) }] });
  expect(second.status).toBe(200);
  const body = asObj(second.json);
  expect(body.kind).toBe("list-add");
  const proposal = asObj(body.proposal);
  expect(asObj(proposal.content).startMonth).toBe("2024-03");
  expect(asObj(proposal.content).title).toBe("Cloud Engineer");
  expect(proposal.suggested).toEqual(["description"]);
  expect(proposal.problems).toEqual({ endMonth: "End month is required" });
  const calls = received();
  const last = calls[calls.length - 1].body as { messages: { content: string }[] };
  expect(last.messages).toHaveLength(3);
  expect(last.messages[2].content.endsWith("Instruction: March 2024")).toBe(true);
});

test("E2E-06: a missing needed fact is asked in the section's words", async ({ request }) => {
  const cases: { instruction: string; reply: unknown; text: string }[] = [
    {
      instruction: "add a job at Acme, I fix servers",
      reply: xadd({ company: "Acme", start: null, end: null, current: false, description: "I fix servers" }),
      text: "What are the title and start month of this experience entry?",
    },
    { instruction: "add a job", reply: xadd({ description: "Does server work" }), text: "What are the title, company and start month of this experience entry?" },
    {
      instruction: "add a job: Dev, March 2024 to now, building tools",
      reply: xadd({ title: "Dev", start: "2024-03", end: null, current: true, description: "building tools" }),
      text: 'What is the company of the experience entry "Dev"?',
    },
    { instruction: "add a project, it logs soil moisture", reply: padd({ description: "It logs soil moisture." }), text: "What is the title of this project?" },
    { instruction: "add a tech stack category", reply: tadd({ category: "", tools: ["AWS"] }), text: "What is the category name of this tech stack category?" },
  ];
  for (const c of cases) {
    const r = await run(request, c.instruction, c.reply);
    expect(r.json, c.instruction).toEqual(askMsg(c.text));
  }
  await allEmpty(request);
  const control = await run(request, "add a project called Alpha", padd({ title: "Alpha", github: null, demo: null }));
  expect(asObj(control.json).kind).toBe("list-add");
});

test("E2E-07: an invented fact or address still gives unclear", async ({ request }) => {
  const bad: { instruction: string; reply: unknown; expected: unknown }[] = [
    { instruction: IA, reply: RA2, expected: askMsg('What is the start month of the experience entry "Cloud Engineer"?') },
    {
      instruction: IX,
      reply: { ...RX, fields: { ...RX.fields, company: "Globex" } },
      expected: askMsg('What is the company of the experience entry "Cloud Engineer"?'),
    },
    { instruction: IX, reply: { ...RX, fields: { ...RX.fields, title: "Cloud Architect" } }, expected: askMsg("What is the title of this experience entry?") },
    {
      instruction: "add a project called Alpha",
      reply: padd({ title: "Alpha", github: "https://invented.example/a" }),
      expected: askMsg('What is the GitHub link of the project "Alpha"?'),
    },
    { instruction: "add a project called Alpha", reply: padd({ title: "Alpha", description: "Used by 40 farms." }), expected: UNCLEAR },
    { instruction: "add a project called Alpha", reply: padd({ title: "Alpha", tech: ["https://invented.example/lib"] }), expected: UNCLEAR },
  ];
  for (const b of bad) {
    const r = await run(request, b.instruction, b.reply);
    expect(r.json, JSON.stringify(b.reply)).toEqual(b.expected);
  }
  const notJson = await run(request, IP, "this is not json");
  expect(notJson.json).toEqual({ kind: "message", reason: "unclear", text: "The assistant could not prepare a task from that. Nothing was changed. Try rewording it." });
  const control = await run(request, "add a project called Alpha", padd({ title: "Alpha", tech: ["EC2", "S3"] }));
  expect(asObj(control.json).kind).toBe("list-add");
  const proposal = asObj(asObj(control.json).proposal);
  expect(asObj(proposal.content).tech).toEqual(["EC2", "S3"]);
  expect(proposal.suggested).toEqual(["tech"]);
  await allEmpty(request);
});

test("E2E-08: only what the owner did not type is marked", async ({ request }) => {
  const same = "add a project Alpha, description: Logs soil moisture, tech Python and SQLite";
  const suggestedOf = async (instruction: string, reply: unknown): Promise<unknown> => {
    const r = await run(request, instruction, reply);
    expect(asObj(r.json).kind, instruction).toBe("list-add");
    return asObj(asObj(r.json).proposal).suggested;
  };
  const a = await run(request, same, padd({ title: "Alpha", description: "Logs soil moisture", tech: ["Python", "SQLite"] }));
  expect(asObj(a.json).kind).toBe("list-add");
  expect("suggested" in asObj(asObj(a.json).proposal)).toBe(false);
  expect(await suggestedOf(same, padd({ title: "Alpha", description: "Logs soil moisture", tech: ["Python", "SQLite", "Flask"] }))).toEqual(["tech"]);
  expect(await suggestedOf(same, padd({ title: "Alpha", description: "Logs soil moisture every hour", tech: ["Python", "SQLite"] }))).toEqual(["description"]);
  expect(await suggestedOf("add a project Alpha", padd({ title: "Alpha", description: "Logs soil moisture", tech: [] }))).toEqual(["description"]);
  expect(
    await suggestedOf("add a job: Cloud Engineer at Acme Pte Ltd, March 2024 to now, I run the CI pipeline and cut deploy time", {
      ...RX,
      fields: { ...RX.fields, description: "I run the CI pipeline and cut deploy time" },
    }),
  ).toEqual(["details"]);
});

test("E2E-09 [guard]: an edit and a delete are never marked", async ({ request }) => {
  await seed(request, PROJ, { title: "Greenhouse Monitor", shortDesc: "A Raspberry Pi that logs soil moisture.", description: [], tech: ["Python", "SQLite"], github: "", demo: "" }, 0);
  const edit = await run(request, "add Flask to the Greenhouse Monitor tech", {
    kind: "list-edit",
    section: "projects",
    target: "Greenhouse Monitor",
    set: { addTech: ["Flask"] },
    leftOut: [],
  });
  expect(asObj(edit.json).kind).toBe("list-edit");
  expect(edit.text).not.toContain("suggested");
  const del = await run(request, "delete the Greenhouse Monitor project", { kind: "list-delete", section: "projects", target: "Greenhouse Monitor" });
  expect(asObj(del.json).kind).toBe("list-delete");
  expect(del.text).not.toContain("suggested");
  expect(((await listOf(request, PROJ)) as { entries: unknown[] }).entries).toHaveLength(1);
});

test("E2E-10 [guard]: no stored entry reaches the model", async ({ request }) => {
  expect((await ownerSend(request, "GET", "/api/admin/tasks/columns/")).status).toBe(200);
  await seed(request, EXP, { year: "2020", title: "Secret Role", company: "Secret Corp", duration: "2020 - 2021", description: "Secret text", details: [] }, 0);
  await seed(request, PROJ, { title: "Secret Project", shortDesc: "Secret blurb", description: [], tech: ["SecretTech"], github: "https://example.com/secret-link", demo: "" }, 0);
  await seed(request, TECH, { category: "Secret Stack", tools: [{ name: "SecretTool", icon: "/icons/s.png" }] }, 0);
  await seed(request, CERT, { name: "Secret Cert", icon: "/certs/secret.png", url: "https://example.com/secret-cert" }, 0);
  await run(request, "add a project called Greenhouse Monitor", padd({ title: "Greenhouse Monitor", description: "Logs readings.", tech: ["Python"] }));
  const lines = received();
  expect(lines).toHaveLength(1);
  const body = lines[0].body as { messages: { content: string }[] };
  expect(body.messages[0].content).toBe(
    "Today (Singapore): Friday 2026-12-11\nBoard tags: none\nColumns: To do, In progress, Done\nSprints: none\nRecent tasks: none\n\nInstruction: add a project called Greenhouse Monitor",
  );
  const all = JSON.stringify(body);
  for (const secret of ["Secret Role", "Secret Corp", "Secret text", "Secret Project", "Secret blurb", "SecretTech", "secret-link", "Secret Stack", "SecretTool", "/icons/s.png", "Secret Cert", "secret-cert", "/certs/secret.png", setting("ANTHROPIC_API_KEY")]) {
    expect(all.includes(secret), "must not contain " + secret).toBe(false);
  }
});

test("E2E-11 [guard]: a signed-out or other caller is refused before anything is sent", async ({ request }) => {
  setReply(RP);
  const out = await send(request, null, "POST", ROUTE, { instruction: IP });
  expect(out.status).toBe(401);
  expect(out.json).toEqual({ error: "not-signed-in" });
  const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, { instruction: IP });
  expect(other.status).toBe(403);
  expect(other.json).toEqual({ error: "not-allowed" });
  expect(fs.existsSync(path.join(ANSWER_DIR, "received.jsonl"))).toBe(false);
  expect(await listOf(request, PROJ)).toEqual(EMPTY);
});

test("E2E-12: a marked row can still carry its own problem", async ({ request }) => {
  const r = await run(request, "add the category Big", tadd({ category: "Big", tools: ["b".repeat(81)] }));
  expect(asObj(r.json).kind).toBe("list-add");
  const proposal = asObj(asObj(r.json).proposal);
  expect(proposal.problems).toEqual({ tools: "Item name must be 80 characters or fewer" });
  expect(proposal.suggested).toEqual(["tools"]);
  expect(await listOf(request, TECH)).toEqual(EMPTY);
});

// ---- Step 3: the model is asked, the card shows the mark, the documents ----
const PANEL = "/bright-warm-greenhouse/";
async function ownerPage(browser: Browser, viewport?: { width: number; height: number }): Promise<{ page: Page; close: () => Promise<void> }> {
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
type ListEntry = { id: string; position: number; content: Record<string, unknown> };
const entriesOf = async (request: APIRequestContext, url: string): Promise<ListEntry[]> =>
  ((await listOf(request, url)) as { entries: ListEntry[] }).entries;

test("E2E-13: an experience card marks only the suggested rows, and Approve saves without publishing", async ({ browser, request }) => {
  test.setTimeout(120000);
  // The kept public page outlives the database reset: an earlier spec in the same run may have published this title.
  expect((await ownerSend(request, "POST", "/api/admin/publish/")).status).toBe(200);
  await expect.poll(async () => (await (await request.get("/")).text()).includes("Cloud Engineer"), { timeout: 60000 }).toBe(false);
  setReply(RX);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IX);
  const group = grp(page, "Proposed experience entry");
  await expect(group).toBeVisible();
  for (const [name, text] of [["Title", "Cloud Engineer"], ["Company", "Acme Pte Ltd"], ["Start month", "Mar 2024"], ["Current job", "yes"]]) {
    await expect(sub(group, name)).toContainText(text);
    await expect(sub(group, name)).not.toContainText("Suggested");
  }
  await expect(sub(group, "Description")).toContainText(DX);
  await expect(sub(group, "Description")).toContainText("Suggested");
  await expect(sub(group, "Detail lines")).toContainText("Automates deployments");
  await expect(sub(group, "Detail lines")).toContainText("Suggested");
  await expect(marks(group)).toHaveCount(2);
  expect(await listOf(request, EXP)).toEqual(EMPTY);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const entries = await entriesOf(request, EXP);
  expect(entries).toHaveLength(1);
  expect(entries[0].content.title).toBe("Cloud Engineer");
  expect(entries[0].content.startMonth).toBe("2024-03");
  expect(entries[0].content.current).toBe(true);
  expect(entries[0].content.description).toBe(DX);
  const status = await ownerSend(request, "GET", "/api/admin/publish/status/");
  expect(JSON.stringify(status.json)).toContain("Cloud Engineer");
  expect(await (await request.get("/")).text()).not.toContain("Cloud Engineer");
  await close();
});

test("E2E-14: a project card marks the description and tech, and Approve saves them", async ({ browser, request }) => {
  setReply(RP);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IP);
  const group = grp(page, "Proposed project");
  await expect(group).toBeVisible();
  await expect(sub(group, "Title")).toContainText("Greenhouse Monitor");
  await expect(sub(group, "GitHub link")).toContainText("none");
  await expect(sub(group, "Demo link")).toContainText("none");
  for (const name of ["Title", "GitHub link", "Demo link"]) await expect(sub(group, name)).not.toContainText("Suggested");
  await expect(sub(group, "Short description")).toContainText("Suggested");
  await expect(sub(group, "Tech")).toContainText("Suggested");
  await expect(marks(group)).toHaveCount(2);
  expect(await listOf(request, PROJ)).toEqual(EMPTY);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const entries = await entriesOf(request, PROJ);
  expect(entries).toHaveLength(1);
  expect(entries[0].content.github).toBe("");
  expect(entries[0].content.demo).toBe("");
  expect(entries[0].content.tech).toEqual(["Python", "Raspberry Pi", "SQLite"]);
  await close();
});

test("E2E-15: a tech stack card marks the tools, and Approve saves them without icons", async ({ browser, request }) => {
  setReply(RT);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IT);
  const group = grp(page, "Proposed tech stack category");
  await expect(group).toBeVisible();
  await expect(sub(group, "Category")).toContainText("Cloud");
  await expect(sub(group, "Category")).not.toContainText("Suggested");
  await expect(sub(group, "Tools")).toContainText("AWS, Azure, Google Cloud, Terraform");
  await expect(sub(group, "Tools")).toContainText("Suggested");
  await expect(marks(group)).toHaveCount(1);
  await btn(group, "Approve").click();
  await expect(group).toContainText("Saved");
  const entries = await entriesOf(request, TECH);
  expect(entries).toHaveLength(1);
  expect(entries[0].content.category).toBe("Cloud");
  const tools = entries[0].content.tools as { name: string; icon: string }[];
  expect(tools).toHaveLength(4);
  for (const t of tools) expect(t.icon).toBe("");
  await close();
});

test("E2E-16: [guard] a certification card is never marked and Approve stays off", async ({ browser, request }) => {
  setReply(RC);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IC);
  const group = grp(page, "Proposed certification");
  await expect(group).toBeVisible();
  await expect(marks(group)).toHaveCount(0);
  await expect(group).toContainText("Enter a badge image path that starts with /");
  await expect(group).toContainText("Enter a link that starts with https://");
  await expect(group.getByText("none", { exact: true })).toHaveCount(2);
  await expect(btn(group, "Approve")).toBeDisabled();
  expect(await listOf(request, CERT)).toEqual(EMPTY);
  await close();
});

test("E2E-17: a missing start month is asked in the chat, then the card is marked", async ({ browser, request }) => {
  const { page, close } = await ownerPage(browser);
  setReply(RA);
  await sendInstruction(page, IA);
  await expect(logOf(page)).toContainText('What is the start month of the experience entry "Cloud Engineer"?');
  await expect(page.getByRole("group", { name: /^Proposed/ })).toHaveCount(0);
  expect(await listOf(request, EXP)).toEqual(EMPTY);
  setReply(RA2);
  await sendInstruction(page, "March 2024");
  const group = grp(page, "Proposed experience entry");
  await expect(group).toBeVisible();
  await expect(sub(group, "Start month")).toContainText("Mar 2024");
  await expect(sub(group, "Start month")).not.toContainText("Suggested");
  await expect(sub(group, "Description")).toContainText("Suggested");
  await expect(group).toContainText("Problem: End month is required");
  await expect(btn(group, "Approve")).toBeDisabled();
  await close();
});

test("E2E-18: a marked tools row shows its own problem and Approve is off", async ({ browser }) => {
  setReply(tadd({ category: "Big", tools: ["b".repeat(81)] }));
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, "add the category Big");
  const group = grp(page, "Proposed tech stack category");
  await expect(group).toBeVisible();
  await expect(sub(group, "Tools")).toContainText("Problem: Item name must be 80 characters or fewer");
  await expect(sub(group, "Tools")).toContainText("Suggested");
  await expect(btn(group, "Approve")).toBeDisabled();
  await expect(btn(group, "Reject")).toBeEnabled();
  await close();
});

test("E2E-19: [guard] an unavailable assistant shows the failure and no card", async ({ browser, request }) => {
  fs.writeFileSync(path.join(ANSWER_DIR, "down"), "");
  const a = await ownerAsk(request, IP);
  expect(a.status).toBe(503);
  expect(a.json).toEqual({ error: "unavailable" });
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IP);
  await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
  await expect(page.getByRole("group", { name: /^Proposed/ })).toHaveCount(0);
  expect(await listOf(request, PROJ)).toEqual(EMPTY);
  await close();
});

test("E2E-20: the marked card fits a 375 px phone", async ({ browser }) => {
  setReply({ ...RX, fields: { ...RX.fields, description: "Builds " + "x".repeat(120) } });
  const { page, close } = await ownerPage(browser, { width: 375, height: 812 });
  await sendInstruction(page, IX);
  const group = grp(page, "Proposed experience entry");
  await expect(group).toBeVisible();
  await expect(marks(group)).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const boxes = await marks(group).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, w: r.width })));
  for (const b of boxes) {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w).toBeLessThanOrEqual(375);
  }
  await close();
});

test("E2E-21: a reload drops the marked card and saves nothing", async ({ browser, request }) => {
  setReply(RX);
  const { page, close } = await ownerPage(browser);
  await sendInstruction(page, IX);
  await expect(grp(page, "Proposed experience entry")).toBeVisible();
  await expect(marks(grp(page, "Proposed experience entry"))).toHaveCount(2);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(page.getByRole("group", { name: /^Proposed/ })).toHaveCount(0);
  expect(await listOf(request, EXP)).toEqual(EMPTY);
  await close();
});

test("E2E-22: the model is told to suggest descriptive fields only", async ({ request }) => {
  setReply(RP);
  const r = await ownerAsk(request, IP);
  expect(r.status).toBe(200);
  const calls = received();
  expect(calls).toHaveLength(1);
  const system = JSON.stringify(calls[0].body.system);
  expect(system).toContain("fill in the descriptive fields the instruction leaves out");
  expect(system).toContain("the start month of an experience entry, which the program asks about");
  expect(system).toContain("A certification holds nothing to suggest");
  expect(system).toContain("Never ask about a missing detail");
  expect(system).not.toContain("never invent a link, a month, a name or a number");
  expect(calls[0].body.max_tokens).toBe(1536);
});

test("E2E-23: the standing documents describe the list suggestions", async () => {
  const claude = fs.readFileSync("CLAUDE.md", "utf8");
  for (const t of ["an experience entry's description and detail lines", "a project's short description and tech names", "a tech stack category's tool names", "a certification add shows only what the owner typed"]) {
    expect(claude).toContain(t);
  }
  const reference = fs.readFileSync("Reference.md", "utf8");
  expect(reference).toContain("missingQuestion");
  expect(reference).toContain("missingFacts");
});

test("E2E-24: [guard] the word Suggested stays in the card parts and the certification policy is facts only", async () => {
  expect(commonAssistantViolations()).toEqual({});
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const holders = walk("src/app/components")
    .filter((f) => /\.(tsx?|css)$/.test(f))
    .filter((f) => fs.readFileSync(f, "utf8").includes("Suggested"))
    .map((f) => f.split(path.sep).join("/"))
    .sort();
  expect(holders).toEqual(["src/app/components/admin/AssistantCardParts.tsx", "src/app/components/admin/panel.module.css"]);
  const suggest = fs.readFileSync("src/lib/admin/assistantSuggest.ts", "utf8");
  expect(suggest).not.toContain("server-only");
  expect(suggest).not.toContain("@/lib/server");
  const start = suggest.indexOf("certifications: {");
  expect(start).toBeGreaterThan(-1);
  const block = suggest.slice(start, suggest.indexOf("}", start));
  expect(block).not.toContain('"judgement"');
  expect(block).not.toContain('"worded"');
});
