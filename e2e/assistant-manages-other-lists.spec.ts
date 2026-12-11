import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";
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
  "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category.";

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
  expect(c.json).toMatchObject({ kind: "cert-add" });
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

void [EXP, PROJ, seed];
