import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

// Boundaries of docs/requirements/factory-config-seam-design.md. Node only: reads files, no browser, no server.

const ROOT = path.resolve(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");
const exists = (p: string) => fs.existsSync(path.join(ROOT, p));

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git") continue;
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...filesUnder(rel));
    else out.push(rel);
  }
  return out;
}

function settings(): Record<string, unknown> {
  return JSON.parse(read("factory.config.json"));
}

test("DESIGN-B1: only scripts/factory/config.ts and scripts/guard-bash.sh contain the text factory.config.json", () => {
  const holders = filesUnder("scripts").filter((f) => read(f).includes("factory.config.json"));
  const allowed = new Set(["scripts/factory/config.ts", "scripts/guard-bash.sh"]);
  expect(holders.filter((f) => !allowed.has(f))).toEqual([]);
});

test("DESIGN-B2: scripts/factory/config.ts imports only node: built-in modules", () => {
  if (!exists("scripts/factory/config.ts")) return; // nothing to check until the file exists
  const src = read("scripts/factory/config.ts");
  const specs: string[] = [];
  for (const m of src.matchAll(/\bfrom\s*["']([^"']+)["']/g)) specs.push(m[1]);
  for (const m of src.matchAll(/\bimport\s*["']([^"']+)["']/g)) specs.push(m[1]);
  for (const m of src.matchAll(/\b(?:require|import)\s*\(\s*["']([^"']+)["']\s*\)/g)) specs.push(m[1]);
  expect(specs.filter((s) => !s.startsWith("node:"))).toEqual([]);
});

test("DESIGN-B3: guard-bash.sh keeps its fallback text and the single PR_BASE_BRANCH assignment", () => {
  const src = read("scripts/guard-bash.sh");
  expect(src).toContain("develop main master");
  expect(src).toContain("PR_BASE_BRANCH=develop");
  const assigns = src.split("\n").filter((l) => /^\s*(?:export\s+|readonly\s+)?PR_BASE_BRANCH=/.test(l));
  expect(assigns).toHaveLength(1);
  expect(assigns[0]).toMatch(/^\s*PR_BASE_BRANCH=develop\b/);
});

test("DESIGN-B4: check-task.sh and check-spec.sh contain neither jq nor JSON.parse", () => {
  for (const f of ["scripts/check-task.sh", "scripts/check-spec.sh"]) {
    const src = read(f);
    expect(src, f).not.toMatch(/\bjq\b/);
    expect(src, f).not.toContain("JSON.parse");
  }
});

test("DESIGN-B5: factory.config.json, when present, is an object with the required protected branches and prBase", () => {
  if (!exists("factory.config.json")) return; // nothing to check until the file exists
  const cfg = settings();
  expect(cfg !== null && typeof cfg === "object" && !Array.isArray(cfg)).toBe(true);
  if ("protectedBranches" in cfg) {
    expect(cfg.protectedBranches).toEqual(expect.arrayContaining(["develop", "main", "master"]));
  }
  if ("prBase" in cfg) expect(cfg.prBase).toBe("develop");
});

test("DESIGN-B6: no string value in factory.config.json contains a run of 24 or more letters, digits, _ or -", () => {
  if (!exists("factory.config.json")) return; // nothing to check until the file exists
  const strings: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(settings());
  expect(strings.filter((s) => /[A-Za-z0-9_-]{24,}/.test(s))).toEqual([]);
});
