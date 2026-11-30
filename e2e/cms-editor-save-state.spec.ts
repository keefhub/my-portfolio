import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const ROOT = process.cwd();
const FILES = {
  state: "src/lib/admin/saveState.ts",
  indicator: "src/app/components/admin/SaveIndicator.tsx",
  guard: "src/app/components/admin/LeaveGuard.tsx",
};
const OLD_BACKEND = "fire" + "base";

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

test("E2E-25: the new modules are token-styled, client-safe and imported by no page outside the admin folders", () => {
  const sources = Object.values(FILES).map((rel) => ({ rel, text: read(rel) }));

  const forbidden: RegExp[] = [
    /#[0-9a-fA-F]{3,8}\b/,
    /\b(rgb|rgba|hsl|hsla|oklch)\(/,
    /dark:/,
    /<img/,
    /console\./,
    /process\.env/,
    /fetch\(/,
    /localStorage|sessionStorage|indexedDB|document\.cookie/,
  ];
  for (const { rel, text } of sources) {
    for (const pattern of forbidden) {
      expect(text.match(pattern), rel + " must not match " + String(pattern)).toBeNull();
    }
    const lower = text.toLowerCase();
    for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only", OLD_BACKEND]) {
      expect(lower.includes(word), rel + " must not contain " + word).toBe(false);
    }
  }

  const byRel = (rel: string): string => sources.find((s) => s.rel === rel)?.text ?? "";
  expect(byRel(FILES.state)).not.toContain('from "react"');

  const guard = byRel(FILES.guard);
  expect(guard.startsWith('"use client"')).toBe(true);
  expect(guard).toContain("alertdialog");
  expect(guard).toContain("beforeunload");
  expect(guard).toContain("Stay");
  expect(guard).toContain("Leave without saving");

  expect(byRel(FILES.indicator)).toContain('aria-live="polite"');

  const grep = spawnSync(
    "git",
    ["grep", "-n", "-E", "LeaveGuard|SaveIndicator|admin/saveState", "--", "src", ":!src/app/components/admin", ":!src/lib/admin"],
    { cwd: ROOT, encoding: "utf8" },
  );
  expect(grep.stdout).toBe("");
  expect(grep.status).toBe(1);
});
