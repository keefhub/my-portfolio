import { createECDH, randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices, type ReporterDescription } from "@playwright/test";

// Tests run against the production build in .next/ served by `next start` — run `npm run build` first
// (or use `npm run test:e2e`, which does). The sign-in settings get fresh random values per run so that no
// value is ever committed; workers inherit the main process's values.
// E2E_PORT and E2E_DIST_DIR are set by `npm run test:e2e` (scripts/e2e-isolated.ts) so that each spec runs on its own
// port against its own copy of the build output; unset, they keep the single shared run on port 3100 and `.next`.
const PORT = Number(process.env.E2E_PORT ?? 3100);
const DIST_DIR = process.env.E2E_DIST_DIR ?? ".next";

if (process.env.TEST_WORKER_INDEX === undefined) {
  process.env.AUTH_SECRET = randomBytes(32).toString("base64");
  process.env.AUTH_GOOGLE_ID = `${randomBytes(8).toString("hex")}.apps.example.test`;
  process.env.AUTH_GOOGLE_SECRET = randomBytes(12).toString("hex");
  process.env.ADMIN_EMAIL = `owner-${randomBytes(4).toString("hex")}@example.test`;
  process.env.POSTGRES_URL = `stand-in:${path.join(os.tmpdir(), "portfolio-standin-" + randomBytes(6).toString("hex") + ".json")}`;
  process.env.SUPABASE_URL = `stand-in:${path.join(os.tmpdir(), "portfolio-standin-storage-" + randomBytes(6).toString("hex"))}`;
  process.env.DEEPINFRA_API_KEY = `stand-in:${path.join(os.tmpdir(), "portfolio-standin-search-" + randomBytes(6).toString("hex"))}`;
  process.env.ANTHROPIC_API_KEY = `stand-in:${path.join(os.tmpdir(), "portfolio-standin-answer-" + randomBytes(6).toString("hex"))}`;
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  process.env.VAPID_PUBLIC_KEY = pair.getPublicKey().toString("base64url");
  process.env.VAPID_PRIVATE_KEY = `stand-in:${path.join(os.tmpdir(), "portfolio-standin-push-" + randomBytes(6).toString("hex"))}`;
  process.env.CRON_SECRET = randomBytes(24).toString("hex");
}

// `npm run verify` sets VERIFY_PLAYWRIGHT_JSON so it can read the result as data; the console report still goes
// to its log. Every other run keeps the list reporter.
const jsonReport = process.env.VERIFY_PLAYWRIGHT_JSON;
const reporter: ReporterDescription[] = jsonReport ? [["list"], ["json", { outputFile: jsonReport }]] : [["list"]];

// Specs that read and write files and run child processes only. When every spec named on the command line is one
// of them, no `next start` is needed, so they run without a build.
const NODE_ONLY_SPECS = ["factory-conveyor.spec.ts"];
const named = process.argv.slice(2).filter((a) => /\.spec\.ts$/.test(a));
const needsServer = named.length === 0 || named.some((a) => !NODE_ONLY_SPECS.some((n) => a.endsWith(n)));

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: needsServer
    ? {
        command: `npx next start -p ${PORT}`,
        env: { ...(process.env as Record<string, string>), NEXT_DIST_DIR: DIST_DIR },
        url: `http://localhost:${PORT}/`,
        reuseExistingServer: false,
        timeout: 120000,
      }
    : undefined,
});
