#!/usr/bin/env node
// Installs the CI/CD blueprint into a repository. Shows a plan by default; writes only with --write.
// It never commits, pushes or calls the network, and never replaces a file it did not create. See README.md.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MARK = "Managed by ci-cd-blueprint.";
const die = (message) => {
  console.error(`init: ${message}`);
  process.exit(1);
};

let args;
try {
  args = parseArgs({
    options: {
      target: { type: "string", default: "." },
      write: { type: "boolean", default: false },
      update: { type: "boolean", default: false },
      production: { type: "string" },
      integration: { type: "string" },
      trunk: { type: "boolean" },
      stack: { type: "string" },
      version: { type: "string" },
      check: { type: "string", multiple: true },
      database: { type: "string" },
      "db-image": { type: "string" },
      "env-production": { type: "string" },
      "env-integration": { type: "string" },
      "smoke-production": { type: "string" },
      "smoke-integration": { type: "string" },
      "smoke-path": { type: "string", multiple: true },
      "smoke-status": { type: "string" },
      codeql: { type: "string" },
      "approve-dependencies": { type: "boolean" },
      help: { type: "boolean", default: false },
    },
  }).values;
} catch (e) {
  die(`${e.message}\nSee README.md for the options.`);
}
if (args.help) {
  console.log(fs.readFileSync(path.join(HERE, "README.md"), "utf8"));
  process.exit(0);
}

const root = path.resolve(args.target);
const at = (rel) => path.join(root, rel);
const has = (rel) => fs.existsSync(at(rel));
const text = (rel) => fs.readFileSync(at(rel), "utf8");
const git = (...a) => {
  try {
    return execFileSync("git", ["-C", root, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};
if (!has(".")) die(`${root} does not exist`);
const top = git("rev-parse", "--show-toplevel");
if (!top) die(`${root} is not a git repository (run git init first)`);
if (fs.realpathSync(top) !== fs.realpathSync(root)) die(`run it on the repository root, ${top}`);

const notes = [];
const old = has(".github/cicd/config.json") ? JSON.parse(text(".github/cicd/config.json")) : {};
const pick = (flag, saved, fallback) => args[flag] ?? saved ?? fallback;
const oneOf = (name, value, allowed) => (allowed.includes(value) ? value : die(`--${name} must be one of ${allowed.join(", ")} (got "${value}")`));

// Branches. The production branch is never guessed: it decides what goes live.
const remoteHead = git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
const production = pick("production", old.production, remoteHead) || die("the production branch is not known; pass --production <branch>");
if (args.trunk && args.integration) die("--trunk and --integration cannot be used together");
const integration = args.trunk ? null : (args.integration ?? (old.production ? old.integration : "develop"));
const REF = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
for (const b of [production, integration]) if (b && (!REF.test(b) || b.includes(".."))) die(`"${b}" is not a branch name this blueprint accepts`);
if (production === integration) die("the production and integration branches must differ (use --trunk for one branch)");

// Stack, toolchain and checks.
const detected = has("package.json") ? "node" : has("go.mod") ? "go" : has("pyproject.toml") || has("requirements.txt") ? "python" : "other";
const stack = oneOf("stack", pick("stack", old.stack, detected), ["node", "python", "go", "other"]);
let version = pick("version", old.version, null);
if (version !== null && !/^[0-9]+(\.[0-9x]+){0,2}$/.test(version)) die(`--version "${version}" is not a version such as 24 or 3.13`);
const setup = [];
let checks = [];
let audit = null;
const addAction = (action, inputs) => setup.push(`      - uses: ${action}`, ...(inputs.length ? ["        with:", ...inputs.map((i) => `          ${i}`)] : []));
const run = (command) => setup.push(`      - run: ${command}`);
let auditSetup = [];

if (stack === "node") {
  if (!has("package.json")) die("--stack node needs a package.json in the repository root");
  const pkg = JSON.parse(text("package.json"));
  const locks = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"].filter(has);
  if (locks.length === 0) die("no lockfile in the repository root; run your package manager's install and commit the lockfile first");
  if (locks.length > 1) die(`more than one lockfile (${locks.join(", ")}); keep the one you use`);
  if (locks[0].startsWith("bun")) die("bun is not supported; use --stack other with --check commands");
  if (git("check-ignore", locks[0])) die(`${locks[0]} is ignored by git, so CI would not have it`);
  const pm = { "package-lock.json": "npm", "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn" }[locks[0]];
  const berry = pm === "yarn" && /^__metadata:/m.test(text("yarn.lock"));
  const pinned = typeof pkg.packageManager === "string" && pkg.packageManager.startsWith(`${pm}@`);
  if (pm === "pnpm" && !pinned) die('pnpm needs a "packageManager": "pnpm@<version>" field in package.json, so CI uses your version');
  if (berry && !pinned) die('this yarn version needs a "packageManager": "yarn@<version>" field in package.json, so CI uses your version');
  const versionFile = [".nvmrc", ".node-version"].find(has);
  if (!version && !versionFile) {
    if (pkg.engines?.node) notes.push(`Node comes from engines.node in package.json (${pkg.engines.node}).`);
    else {
      version = "24";
      notes.push("No Node version was found in the repository, so 24 is used. Pass --version to change it.");
    }
  }
  const node = [version ? `node-version: "${version}"` : `node-version-file: ${versionFile ?? "package.json"}`];
  const NODE = "actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0";
  if (pm === "pnpm") addAction("pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1", []);
  addAction(NODE, [...node, ...(berry ? ["package-manager-cache: false"] : [`cache: ${pm}`])]);
  if (berry) run("corepack enable");
  auditSetup = [...setup];
  run({ npm: "npm ci", pnpm: "pnpm install --frozen-lockfile", yarn: berry ? "yarn install --immutable" : "yarn install --frozen-lockfile" }[pm]);
  if (pm === "npm") audit = "npm audit --audit-level=high";
  if (pm === "pnpm") audit = "pnpm audit --audit-level high";
  if (!audit) auditSetup = [];
  const scripts = pkg.scripts ?? {};
  for (const group of [["typecheck", "type-check"], ["lint"], ["test"], ["build"]]) {
    const name = group.find((n) => scripts[n]);
    if (!name || (name === "test" && /no test specified/.test(scripts.test))) continue;
    checks.push(`${pm} run ${name}`);
  }
  notes.push("If your lint or format check covers the whole repository, exclude .github/cicd and .github/workflows/cicd*.yml from it.");
}
if (stack === "python") {
  const versionFile = [".python-version", "pyproject.toml"].find((f) => has(f) && (f !== "pyproject.toml" || /^\s*requires-python\s*=/m.test(text(f))));
  if (!version && !versionFile) die("no Python version was found; pass --version, for example --version 3.13");
  addAction("actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0 # v7.1.0", [version ? `python-version: "${version}"` : `python-version-file: ${versionFile}`]);
}
if (stack === "go") {
  if (!has("go.mod")) die("--stack go needs a go.mod in the repository root");
  addAction("actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5 # v7.1.0", [version ? `go-version: "${version}"` : "go-version-file: go.mod"]);
  checks = ["go vet ./...", "go build ./...", "go test ./..."];
}
checks = args.check ?? old.checks ?? checks;
if (!checks.length) die("no check to run was found; pass one --check \"<command>\" for each (install steps too, except for Node)");
for (const c of checks) if (!c.trim() || /[\r\n]/.test(c) || c.includes("${{")) die(`--check "${c}" must be one non-empty line without \${{ }}`);

// Database.
const database = oneOf("database", pick("database", old.database, has("supabase/migrations") ? "supabase" : "none"), ["supabase", "none"]);
const db = database === "supabase";
const dbImage = pick("db-image", old.dbImage, "pgvector/pgvector:pg17");
if (!/^[a-z0-9][a-z0-9._/:@-]*$/.test(dbImage)) die(`--db-image "${dbImage}" is not an image name`);
if (db) {
  const sql = has("supabase/migrations") ? fs.readdirSync(at("supabase/migrations")).filter((f) => f.endsWith(".sql")) : [];
  if (!sql.length) die("--database supabase needs at least one migration in supabase/migrations/; add it, then run init again");
  notes.push("Before the first merge, compare the pending list with each real database (README, step 3). A database whose tables were made by hand would get every migration.");
}
const environments = { production: pick("env-production", old.environments?.production, "production"), integration: integration ? pick("env-integration", old.environments?.integration, "staging") : null };
for (const e of Object.values(environments)) if (e !== null && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(e)) die(`"${e}" is not an environment name this blueprint accepts`);
if (environments.production === environments.integration) die("the two environments must have different names, or both branches would use one database");

// Check after a deploy.
const smoke = {
  production: pick("smoke-production", old.smoke?.production, null),
  integration: pick("smoke-integration", old.smoke?.integration, null),
  paths: pick("smoke-path", old.smoke?.paths, ["/"]),
  statusContext: pick("smoke-status", old.smoke?.statusContext, "Vercel"),
};
if (smoke.integration && !integration) die("--smoke-integration needs an integration branch");
for (const key of ["production", "integration"]) {
  if (!smoke[key]) continue;
  const url = URL.canParse(smoke[key]) ? new URL(smoke[key]) : null;
  if (url?.protocol !== "https:" || url.username || url.pathname !== "/" || url.search || url.hash) die(`--smoke-${key} must be an https address with no path, such as https://example.com`);
  smoke[key] = url.origin;
}
for (const p of smoke.paths) if (!/^\/(?!\/)[^\s\\]*$/.test(p)) die(`--smoke-path "${p}" must start with one /`);
const smokeOn = Boolean(smoke.production || smoke.integration);

// Security scan.
const LANGUAGES = ["javascript-typescript", "python", "go", "java-kotlin", "csharp", "ruby", "rust", "actions"];
const byStack = { node: "javascript-typescript", python: "python", go: "go" }[stack];
const codeql = args.codeql === undefined ? (old.codeql ?? (byStack ? [byStack] : [])) : args.codeql === "none" ? [] : args.codeql.split(",");
for (const l of codeql) oneOf("codeql", l, LANGUAGES);
if (codeql.length) notes.push("CodeQL is free for public repositories only. For a private one without GitHub Code Security, pass --codeql none. If CodeQL default setup is on, turn it off first.");
const approveDependencies = pick("approve-dependencies", old.approveDependencies, false);
if (approveDependencies && !has("package.json")) die("--approve-dependencies needs a package.json");

const config = { blueprint: "1.0.0", production, integration, stack, version, checks, database, dbImage, environments, smoke, codeql, approveDependencies, policyIgnore: old.policyIgnore ?? [] };

// Rendering: whole-line ##if/##end blocks and %%NAME%% values.
const branches = [production, integration].filter(Boolean);
const flags = { integration: !!integration, db, smoke: smokeOn, codeql: codeql.length > 0, audit: !!audit };
const values = {
  BRANCHES: branches.map((b) => `"${b}"`).join(", "),
  PRODUCTION: production,
  INTEGRATION: integration ?? "",
  SETUP: setup.join("\n"),
  CHECKS: checks.map((c) => `      - name: ${JSON.stringify(c)}\n        run: |\n          ${c.trim()}`).join("\n"),
  DB_IMAGE: dbImage,
  SUPABASE_CLI: "3.5.0",
  GATE_NEEDS: [integration && "source", "verify", "policy", db && "migrations"].filter(Boolean).join(", "),
  ENVIRONMENT: integration ? `\${{ github.ref_name == '${production}' && '${environments.production}' || '${environments.integration}' }}` : environments.production,
  SMOKE_NEEDS: db ? "gate, migrate" : "gate",
  SMOKE_IF: `needs.gate.result == 'success'${db ? " && needs.migrate.result == 'success'" : ""}`,
  SMOKE_BRANCHES: JSON.stringify([smoke.production && production, smoke.integration && integration].filter(Boolean)),
  CODEQL_MATRIX: codeql.map((l) => `          - language: ${l}\n            build-mode: ${l === "go" ? "autobuild" : "none"}`).join("\n"),
  AUDIT_SETUP: auditSetup.join("\n"),
  AUDIT: audit ?? "",
};
function render(name) {
  const out = [];
  const stackOn = [];
  for (const line of fs.readFileSync(path.join(HERE, "templates", name), "utf8").split("\n")) {
    const open = line.match(/^##if (\w+)$/);
    if (open) {
      if (!(open[1] in flags)) die(`template ${name}: unknown block ${open[1]}`);
      stackOn.push(flags[open[1]]);
    } else if (line === "##end") stackOn.pop();
    else if (stackOn.every(Boolean)) {
      const filled = line.replace(/%%([A-Z_]+)%%/g, (_, key) => values[key] ?? die(`template ${name}: unknown value ${key}`));
      if (filled !== "" || line === "") out.push(filled);
    }
  }
  if (stackOn.length) die(`template ${name}: a block is not closed`);
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

const planned = [
  [".github/workflows/cicd.yml", render("cicd.yml")],
  [".github/cicd/policy.mjs", render("policy.mjs")],
];
if (codeql.length || audit) planned.push([".github/workflows/cicd-security.yml", render("cicd-security.yml")], [".github/workflows/cicd-security-weekly.yml", render("cicd-security-weekly.yml")]);
if (db) planned.push([".github/cicd/prelude.sql", render("prelude.sql")]);
if (smokeOn) planned.push([".github/cicd/smoke.mjs", render("smoke.mjs")]);

const actions = [];
const conflicts = [];
for (const [rel, body] of planned) {
  if (!has(rel)) actions.push(["create", rel, body]);
  else if (text(rel) === body) actions.push(["same", rel]);
  else if (!text(rel).includes(MARK)) conflicts.push(`${rel} exists and was not made by this blueprint`);
  else if (!args.update) conflicts.push(`${rel} differs from this version; pass --update to replace it (your edits to it would be lost)`);
  else if (git("status", "--porcelain", "--", rel)) conflicts.push(`${rel} has uncommitted changes; commit them first, so nothing is lost`);
  else actions.push(["update", rel, body]);
}
const managed = [".github/workflows/cicd.yml", ".github/workflows/cicd-security.yml", ".github/workflows/cicd-security-weekly.yml", ".github/cicd/prelude.sql", ".github/cicd/smoke.mjs"];
for (const rel of managed) if (has(rel) && !planned.some(([p]) => p === rel) && text(rel).includes(MARK)) notes.push(`${rel} is no longer used by these options; delete it by hand.`);
// Files that belong to the repository once created.
const configBody = JSON.stringify(config, null, 2) + "\n";
actions.push([!has(".github/cicd/config.json") ? "create" : text(".github/cicd/config.json") === configBody ? "same" : "update", ".github/cicd/config.json", configBody]);
if (approveDependencies && !has(".github/cicd/approved-dependencies.json")) {
  const pkg = JSON.parse(text("package.json"));
  const list = Object.fromEntries(["dependencies", "devDependencies", "optionalDependencies"].map((g) => [g, pkg[g] ?? {}]));
  actions.push(["create", ".github/cicd/approved-dependencies.json", JSON.stringify(list, null, 2) + "\n"]);
}
const prTemplates = [".github/pull_request_template.md", ".github/PULL_REQUEST_TEMPLATE.md", ".github/PULL_REQUEST_TEMPLATE", "pull_request_template.md", "PULL_REQUEST_TEMPLATE.md", "docs/pull_request_template.md", "docs/PULL_REQUEST_TEMPLATE.md"];
if (!prTemplates.some(has)) actions.push(["create", ".github/pull_request_template.md", render("pull_request_template.md")]);

const others = has(".github/workflows") ? fs.readdirSync(at(".github/workflows")).filter((f) => /\.ya?ml$/.test(f) && !managed.includes(`.github/workflows/${f}`)) : [];
if (others.length) notes.push(`Other workflows are here already: ${others.join(", ")}. They are left alone. Remove any that build, migrate or deploy the same thing, or it will happen twice.`);
for (const [, rel] of actions) if (git("check-ignore", rel)) conflicts.push(`${rel} is ignored by git, so it would not reach GitHub`);

console.log(`Branches     ${integration ? `${integration} -> ${production}` : `${production} only`}`);
console.log(`Stack        ${stack}`);
console.log(`Checks       ${checks.join("\n             ")}`);
console.log(`Database     ${db ? `supabase (${Object.values(environments).filter(Boolean).join(", ")})` : "none"}`);
console.log(`After deploy ${smokeOn ? `${[smoke.integration, smoke.production].filter(Boolean).join(", ")} (${smoke.paths.join(" ")})` : "not checked"}`);
console.log(`Security     ${[...codeql.map((l) => `CodeQL ${l}`), audit].filter(Boolean).join(", ") || "none"}\n`);
for (const [verb, rel] of actions) console.log(`${verb.padEnd(7)} ${rel}`);
for (const n of notes) console.log(`\nNOTE  ${n}`);
if (conflicts.length) {
  for (const c of conflicts) console.error(`\nSTOP  ${c}`);
  die("nothing was written");
}
if (!args.write) {
  console.log("\nThis is the plan; nothing was written. Run it again with --write.");
  process.exit(0);
}
for (const [verb, rel, body] of actions) {
  if (verb === "same") continue;
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), body);
}
console.log("\nWritten. Next: README.md, step 2.");
