#!/usr/bin/env node
// Sets the GitHub side of the blueprint: branch rules and environments. Shows a plan; changes only with --apply.
// Needs the gh CLI signed in as a repository admin. It creates what is missing and never edits or deletes what exists.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const die = (message) => {
  console.error(`github-setup: ${message}`);
  process.exit(1);
};
let args;
try {
  args = parseArgs({ options: { target: { type: "string", default: "." }, repo: { type: "string" }, apply: { type: "boolean", default: false }, approvals: { type: "string", default: "0" } } }).values;
} catch (e) {
  die(e.message);
}
if (!/^\d$|^10$/.test(args.approvals)) die("--approvals must be a number from 0 to 10");
const repo = args.repo ?? "";
if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo)) die("pass --repo <owner>/<name>; it is never guessed");
const file = path.join(args.target, ".github/cicd/config.json");
if (!fs.existsSync(file)) die(`${file} is missing; run init.mjs first`);
const config = JSON.parse(fs.readFileSync(file, "utf8"));

// Only a real 404 means "missing". Any other failure stops, so nothing is created on a guess.
function api(method, route, body) {
  const run = spawnSync("gh", ["api", "-X", method, `repos/${repo}${route}`, ...(body ? ["--input", "-"] : [])], { input: body ? JSON.stringify(body) : undefined, encoding: "utf8" });
  if (run.error) die(`the gh CLI could not be run (${run.error.message})`);
  if (run.status === 0) return run.stdout.trim() ? JSON.parse(run.stdout) : {};
  if (method === "GET" && /HTTP 404/.test(run.stderr)) return null;
  die(`${method} ${route || "/"} failed: ${run.stderr.trim()}\nWhat was reported as done above stays; fix the cause and run it again. (On a private repository, rules and environments can need a paid GitHub plan.)`);
}

const info = api("GET", "") ?? die(`${repo} was not found, or this sign-in cannot see it`);
if (!info.permissions?.admin) die(`this sign-in is not an admin of ${repo}`);
const branches = [config.staging, config.production];
for (const b of branches) if (!api("GET", `/branches/${encodeURIComponent(b)}`)) die(`the branch ${b} does not exist on ${repo}; create and push it first`);
// Environments come before the first merge: GitHub would otherwise create them itself, open to every branch.
// Rules come after it: rules that require a check no workflow reports would block every pull request.
const rulesReady = Boolean(api("GET", `/contents/.github/workflows/cicd.yml?ref=${encodeURIComponent(branches[0])}`));

const todo = [];
const existing = api("GET", "/rulesets?per_page=100&includes_parents=false") ?? [];
for (const branch of rulesReady ? branches : []) {
  const name = `cicd-protect-${branch}`;
  if (existing.some((r) => r.name === name)) {
    console.log(`keep    ruleset ${name} (exists; not changed)`);
    continue;
  }
  todo.push([`ruleset ${name}: pull request with ${args.approvals} approval(s), "CI passed" required, no deletion, no force push`, () =>
    api("POST", "/rulesets", {
      name,
      target: "branch",
      enforcement: "active",
      bypass_actors: [],
      conditions: { ref_name: { include: [`refs/heads/${branch}`], exclude: [] } },
      rules: [
        { type: "deletion" },
        { type: "non_fast_forward" },
        {
          type: "pull_request",
          parameters: { required_approving_review_count: Number(args.approvals), dismiss_stale_reviews_on_push: Number(args.approvals) > 0, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: false },
        },
        // 15368 is the GitHub Actions app: a status with the same name from anywhere else does not count.
        { type: "required_status_checks", parameters: { strict_required_status_checks_policy: false, required_status_checks: [{ context: "CI passed", integration_id: 15368 }] } },
      ],
    })]);
}
if (existing.length) console.log(`note    rulesets here already: ${existing.map((r) => r.name).join(", ")}`);

// Free on public repositories. GitHub then refuses a push that holds a known kind of key.
const security = info.security_and_analysis ?? {};
if (info.private) console.log("note    this repository is private, so GitHub's own secret blocking is left as it is (it needs a paid add-on)");
else if (security.secret_scanning?.status === "enabled" && security.secret_scanning_push_protection?.status === "enabled") console.log("keep    GitHub's secret blocking (on)");
else todo.push(["GitHub's secret blocking: on", () => api("PATCH", "", { security_and_analysis: { secret_scanning: { status: "enabled" }, secret_scanning_push_protection: { status: "enabled" } } })]);

const missingSecrets = [];
if (config.database === "supabase") {
  for (const [key, branch] of [["staging", config.staging], ["production", config.production]]) {
    const env = key;
    const route = `/environments/${encodeURIComponent(env)}`;
    const addBranch = () => api("POST", `${route}/deployment-branch-policies`, { name: branch, type: "branch" });
    const now = api("GET", route);
    if (!now) {
      todo.push([`environment ${env}: usable from ${branch} only`, () => {
        api("PUT", route, { deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } });
        addBranch();
      }]);
      missingSecrets.push(env);
      continue;
    }
    if (now.deployment_branch_policy?.custom_branch_policies) {
      const names = (api("GET", `${route}/deployment-branch-policies?per_page=100`)?.branch_policies ?? []).map((p) => p.name);
      if (names.includes(branch)) console.log(`keep    environment ${env} (exists; not changed)`);
      else todo.push([`environment ${env}: also allow ${branch}`, addBranch]);
      const extra = names.filter((n) => n !== branch);
      if (extra.length) console.log(`warning environment ${env} can also be used from: ${extra.join(", ")}`);
    } else console.log(`warning environment ${env} exists and is not limited to ${branch}; set that in Settings > Environments`);
    const secrets = api("GET", `${route}/secrets?per_page=100`)?.secrets ?? [];
    if (!secrets.some((s) => s.name === "SUPABASE_DB_URL")) missingSecrets.push(env);
  }
}

for (const [label, act] of todo) {
  if (args.apply) act();
  console.log(`${args.apply ? "created" : "would create"} ${label}`);
}
for (const env of missingSecrets) console.log(`TODO    set the secret SUPABASE_DB_URL on the environment ${env}`);
if (!rulesReady) console.log(`LATER   branch rules: cicd.yml is not on ${branches[0]} yet. Merge the blueprint's pull request, then run this again.`);
if (!todo.length) console.log("Nothing to create.");
else if (!args.apply) console.log("\nThis is the plan; nothing was changed. Run it again with --apply.");
