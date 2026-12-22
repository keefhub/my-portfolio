// Managed by ci-cd-blueprint. After a push: wait until the host reports this commit deployed, then request the pages.
// Read-only. The bypass secret is sent to the site's own host only.
import fs from "node:fs";

const config = JSON.parse(fs.readFileSync(".github/cicd/config.json", "utf8"));
const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_REF_NAME, GITHUB_TOKEN, VERCEL_BYPASS_SECRET } = process.env;
const POLL_MS = Number(process.env.SMOKE_POLL_MS ?? 15000);
const WAIT_MS = Number(process.env.SMOKE_WAIT_MS ?? 15 * 60 * 1000);
const site = GITHUB_REF_NAME === config.production ? config.smoke.production : config.smoke.staging;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (message) => {
  console.log(`::error::${message}`);
  process.exit(1);
};
if (!site) fail(`No address is configured for ${GITHUB_REF_NAME}.`);

const deadline = Date.now() + WAIT_MS;
for (;;) {
  let state = "not reported yet";
  let description = "";
  try {
    const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/commits/${GITHUB_SHA}/status?per_page=100`, {
      headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) state = `GitHub answered ${res.status}`;
    else {
      const status = (await res.json()).statuses.find((s) => s.context === config.smoke.statusContext);
      state = status?.state ?? state;
      description = status?.description ?? "";
    }
  } catch (e) {
    state = `GitHub could not be read (${e.message})`;
  }
  console.log(`${config.smoke.statusContext}: ${state}`);
  if (state === "success") {
    // Vercel also reports success when it skips a commit ("Canceled by Ignored Build Step").
    if (/cancel|ignored|skipped/i.test(description)) console.log(`::warning::The host did not deploy this commit (${description}). The pages below are from an earlier one.`);
    break;
  }
  if (state === "failure" || state === "error") fail(`The host reports that this commit did not deploy (${state}).`);
  if (Date.now() >= deadline) fail(`The host did not report a finished deploy of this commit in time (last: ${state}).`);
  await sleep(POLL_MS);
}

const bare = (host) => host.replace(/^www\./, "");
async function check(path) {
  let url = new URL(path, site);
  const home = bare(url.host);
  for (let hop = 0; hop < 6; hop++) {
    const headers = VERCEL_BYPASS_SECRET ? { "x-vercel-protection-bypass": VERCEL_BYPASS_SECRET } : {};
    const res = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(30000) });
    await res.arrayBuffer();
    if (res.status < 300 || res.status >= 400) return res.ok ? null : `answered ${res.status}`;
    const next = new URL(res.headers.get("location") ?? "", url);
    // Following a login redirect to another site would end in a 200 that says nothing about this one.
    if (bare(next.host) !== home) return `redirects to ${next.host}; if that is a login page, set VERCEL_BYPASS_SECRET`;
    if (url.protocol === "https:" && next.protocol !== "https:") return "redirects to an address that is not https";
    url = next;
  }
  return "redirects too many times";
}

let bad = 0;
for (const path of config.smoke.paths) {
  let problem = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    problem = await check(path).catch((e) => e.cause?.message ?? e.message);
    if (!problem) break;
    if (attempt < 3) await sleep(POLL_MS);
  }
  console.log(problem ? `::error::${path} ${problem}` : `OK ${path}`);
  if (problem) bad++;
}
process.exit(bad ? 1 : 0);
