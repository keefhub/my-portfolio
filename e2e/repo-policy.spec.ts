import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { claudeSettings } from "./support/claudeSettings";
import { SITE_URL } from "../src/lib/site";

// Living repository policy: static checks that read the repository. They hold for every future change unless a rule
// is broken. Adding a dependency, a devDependency or a workflow needs the owner's approval and an entry in
// docs/approved-dependencies.json. Adding a setting needs the owner's approval and a name in CLAUDE.md § Settings.

const ROOT = process.cwd();
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");

function trackedFiles(...paths: string[]): string[] {
  const run = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...paths], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  expect(run.status, "git ls-files: " + run.stderr).toBe(0);
  return run.stdout.split("\0").filter((f) => f !== "" && fs.existsSync(path.join(ROOT, f)));
}

type Approved = {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  workflows: string[];
  frameworkEnv: string[];
};
const approved = (): Approved => JSON.parse(read("docs/approved-dependencies.json")) as Approved;

test("E2E-01: every dependency and devDependency is approved at the approved version range", () => {
  const pkg = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const ok = approved();
  const problems: string[] = [];
  for (const group of ["dependencies", "devDependencies"] as const) {
    for (const [name, range] of Object.entries(pkg[group] ?? {})) {
      const want = ok[group][name];
      if (want === undefined) problems.push(`${group}: ${name}@${range} is not in docs/approved-dependencies.json (needs the owner's approval)`);
      else if (want !== range) problems.push(`${group}: ${name} is ${range} but the approved range is ${want}`);
    }
  }
  expect(problems, "unapproved dependencies").toEqual([]);
});

test("E2E-02: the workflow files are exactly the approved list", () => {
  const dir = path.join(ROOT, ".github/workflows");
  const present = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  const want = [...approved().workflows].sort();
  expect(present.filter((f) => !want.includes(f)), "workflow files not approved").toEqual([]);
  expect(want.filter((f) => !present.includes(f)), "approved workflow files missing").toEqual([]);
});

// Every environment variable name a source text reads: process.env.X, process.env["X"], process.env['X'] and
// destructuring (const { X, Y: z } = process.env).
function envNamesRead(text: string): string[] {
  const names: string[] = [];
  for (const m of text.matchAll(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g)) names.push(m[1]);
  for (const m of text.matchAll(/process\.env\[\s*(["'`])([^"'`]+)\1\s*\]/g)) names.push(m[2]);
  for (const m of text.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b(?!\s*[.\[])/g)) {
    for (const part of m[1].split(",")) {
      if (part.trim().startsWith("...")) continue; // a rest element names no variable
      const key = part.trim().split(/[:=]/)[0].trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) names.push(key);
    }
  }
  return names;
}

test("E2E-03: every environment variable the code reads is a setting named in CLAUDE.md or a framework name", () => {
  const settings = claudeSettings();
  const allowed = new Set([...settings, ...approved().frameworkEnv]);

  // The detection can fail: each way of reading a variable is found.
  const probe = envNamesRead(
    "process.env.DOT_ONE; process.env[\"DOUBLE_ONE\"]; process.env['SINGLE_ONE']; const { DESTRUCT_ONE, B: renamed = 1, ...rest } = process.env;",
  );
  expect(probe.sort(), "the detection must find every way of reading a variable").toEqual(["B", "DESTRUCT_ONE", "DOT_ONE", "DOUBLE_ONE", "SINGLE_ONE"]);

  const offenders: string[] = [];
  const files = trackedFiles("src", "next.config.ts").filter((f) => /\.(ts|tsx|mjs|js)$/.test(f));
  expect(files.length, "source files scanned").toBeGreaterThan(50);
  for (const file of files) {
    for (const name of envNamesRead(read(file))) {
      if (!allowed.has(name)) offenders.push(`${file}: process.env ${name}`);
    }
  }
  expect(offenders, "environment variables that are not a documented setting").toEqual([]);
});

// Secret-shaped text. The prefixes are written in pieces so this file never holds them literally.
const SECRET_SHAPES: Array<[string, RegExp]> = [
  ["an Anthropic key", new RegExp("sk" + "-ant-")],
  ["a private key block", new RegExp("-----" + "BEGIN [A-Z ]*PRIVATE KEY")],
  ["an AWS access key", /AKIA[0-9A-Z]{16}/],
  ["a Google OAuth client secret", new RegExp("GOCSP" + "X-")],
  ["a JWT-shaped service key", /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./],
];
// Files that hold a secret shape only as the text of a scan pattern (not a value).
const SECRET_SHAPE_FIXTURES = new Set([
  "docs/features/retire-firebase/spec.md", // lists the Google client secret prefix as a scan pattern
  "e2e/hosting-and-backend-migration-acceptance.spec.ts", // its SECRET_SHAPES scan list
  "e2e/knowledge-base-acceptance.spec.ts", // its key-shape scan pattern
  "e2e/retire-firebase.spec.ts", // its SECRET_SHAPES scan list
]);

test("E2E-04: no environment file is tracked and no tracked file holds a key-shaped value", () => {
  const all = trackedFiles();
  expect(all.filter((f) => /(^|\/)\.env/.test(f)), "tracked environment files").toEqual([]);
  const hits: string[] = [];
  for (const file of all) {
    if (file.startsWith("node_modules/") || SECRET_SHAPE_FIXTURES.has(file)) continue;
    const bytes = fs.readFileSync(path.join(ROOT, file));
    if (bytes.includes(0)) continue; // binary
    const text = bytes.toString("utf8");
    for (const [label, pattern] of SECRET_SHAPES) if (pattern.test(text)) hits.push(`${file}: ${label}`);
  }
  expect(hits, "key-shaped text in tracked files").toEqual([]);
});

// What CLAUDE.md § Conventions ("Admin modules") lets a public file import from the server and admin folders.
const PUBLIC_PAGE_READS = ["publicProfile", "publicExperience", "publicTechStack", "publicProjects", "publicCertifications"];
const PUBLIC_BLOG_READS = ["publicPosts"];

function allowedServerModules(file: string): string[] {
  if (file === "src/app/page.tsx") return [...PUBLIC_PAGE_READS, "keptRead"];
  if (file.startsWith("src/app/blog/") || file.startsWith("src/app/rss.xml/") || file === "src/app/sitemap.ts") return [...PUBLIC_BLOG_READS, "keptRead"];
  return [];
}

function importSpecifiers(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^"'`;]*?\bfrom\s*["']([^"']+)["']/g)) found.push(m[1]);
  for (const m of text.matchAll(/(?:^|\n)\s*import\s*["']([^"']+)["']/g)) found.push(m[1]);
  for (const m of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) found.push(m[1]);
  return found;
}

test("E2E-05: public files import no sign-in, admin or server module beyond the public reads CLAUDE.md permits", () => {
  const publicFiles = trackedFiles("src/app", "src/lib").filter((f) => {
    if (!/\.(ts|tsx)$/.test(f)) return false;
    if (f.startsWith("src/app/components/admin/")) return false;
    if (/^src\/app\/(api|bright-warm-greenhouse)\//.test(f)) return false;
    return (
      f === "src/app/page.tsx" ||
      f === "src/app/layout.tsx" ||
      f === "src/app/sitemap.ts" ||
      f === "src/app/robots.ts" ||
      f.startsWith("src/app/blog/") ||
      f.startsWith("src/app/rss.xml/") ||
      f.startsWith("src/app/components/")
    );
  });
  expect(publicFiles.length, "public files found").toBeGreaterThan(10);
  const offenders: string[] = [];
  for (const file of publicFiles) {
    for (const spec of importSpecifiers(read(file))) {
      if (spec === "@/lib/auth" || spec.startsWith("@/lib/auth/") || spec === "next-auth" || spec.startsWith("next-auth/")) offenders.push(`${file} imports ${spec}`);
      else if (spec === "@/lib/admin" || spec.startsWith("@/lib/admin/")) offenders.push(`${file} imports ${spec}`);
      else if (spec === "@/lib/server" || spec.startsWith("@/lib/server/")) {
        const name = spec.slice("@/lib/server/".length);
        if (!allowedServerModules(file).includes(name)) offenders.push(`${file} imports ${spec}`);
      }
    }
  }
  expect(offenders, "public files with a forbidden import").toEqual([]);
});

test("E2E-06: no client component imports the blog barrel", () => {
  const offenders: string[] = [];
  let clientFiles = 0;
  for (const file of trackedFiles("src").filter((f) => /\.(ts|tsx)$/.test(f))) {
    const text = read(file);
    const firstStatement = text.replace(/^(?:\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/)*\s*/, "");
    if (!/^["']use client["']/.test(firstStatement)) continue;
    clientFiles++;
    for (const spec of importSpecifiers(text)) {
      if (spec === "@/lib/blog" || spec === "@/lib/blog/" || spec === "@/lib/blog/index") offenders.push(`${file} imports ${spec}`);
    }
  }
  expect(clientFiles, "client components found").toBeGreaterThan(10);
  expect(offenders, "client components importing the blog barrel").toEqual([]);
});

test("E2E-07: no spec file silences a test", () => {
  // The markers are written in pieces so this file never holds them literally.
  const marker = new RegExp("\\b(?:test|it|describe)(?:\\.\\w+)*\\.(?:" + ["sk" + "ip", "fix" + "me", "on" + "ly"].join("|") + ")\\b");
  const offenders = trackedFiles("e2e")
    .filter((f) => f.endsWith(".spec.ts") && f !== "e2e/repo-policy.spec.ts")
    .filter((f) => marker.test(read(f)));
  expect(offenders, "spec files that silence a test").toEqual([]);
});

test("E2E-08: the security headers let the image library reach storage, name the site's own address and keep the protections", () => {
  const vercel = JSON.parse(read("vercel.json")) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const rules = vercel.headers.filter((rule) => rule.source === "/(.*)");
  expect(rules, "one rule for every route").toHaveLength(1);
  const valueOf = (key: string): string => rules[0].headers.find((h) => h.key === key)?.value ?? "";

  const policy = new Map(
    valueOf("Content-Security-Policy")
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .map(([name, ...sources]) => [name, sources] as const),
  );
  // The browser sends an uploaded image straight to Supabase Storage and shows it from there. The whole list is
  // pinned on purpose: any other address the browser may connect to is a decision, not a drive-by.
  expect(policy.get("connect-src")).toEqual(["'self'", "https://*.supabase.co", "https://vercel.live"]);
  expect(policy.get("img-src")).toContain("https://*.supabase.co");

  expect(valueOf("Access-Control-Allow-Origin")).toBe(SITE_URL);

  expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
  expect(policy.get("object-src")).toEqual(["'none'"]);
  expect(valueOf("X-Frame-Options")).toBe("DENY");
  expect(valueOf("X-Content-Type-Options")).toBe("nosniff");
  expect(valueOf("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
});
