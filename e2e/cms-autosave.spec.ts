import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";

// Named waits for negative assertions (used by later Steps).
export const BEFORE_DUE = 1200;
export const AFTER_DUE = 3500;
export const LATER = 2500;

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const ROOT = process.cwd();
const FILES = {
  state: "src/lib/admin/saveState.ts",
  hook: "src/app/components/admin/useAutosave.ts",
};
const OLD_BACKEND = "fire" + "base";

test("E2E-18: the wait constant and the hook are plain, client-only and used by no public file", async () => {
  const read = (rel: string): string => {
    const full = path.join(ROOT, rel);
    expect(fs.existsSync(full), rel + " must exist").toBe(true);
    return fs.readFileSync(full, "utf8");
  };
  const state = read(FILES.state);
  const hook = read(FILES.hook);

  expect(state).toContain("export const AUTOSAVE_DELAY_MS = 2000;");

  expect(hook.startsWith('"use client"')).toBe(true);
  for (const word of ["useAutosave", "AUTOSAVE_DELAY_MS", "setTimeout", "clearTimeout"]) {
    expect(hook, FILES.hook + " must contain " + word).toContain(word);
  }
  expect(hook).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  for (const word of ["rgb(", "rgba(", "hsl(", "oklch(", "dark:", "<img", "console.", "process.env", "fetch(", "localStorage", "sessionStorage", "indexedDB", "document.cookie"]) {
    expect(hook.includes(word), FILES.hook + " must not contain " + word).toBe(false);
  }
  const lower = hook.toLowerCase();
  for (const word of ["lib/server", "lib/auth", "next-auth", "postgres", "server-only", OLD_BACKEND]) {
    expect(lower.includes(word), FILES.hook + " must not contain " + word).toBe(false);
  }

  const grep = spawnSync(
    "git",
    ["grep", "-n", "-E", "useAutosave|AUTOSAVE_DELAY_MS", "--", "src", ":!src/app/components/admin", ":!src/lib/admin"],
    { cwd: ROOT, encoding: "utf8" },
  );
  expect(grep.stdout).toBe("");
  expect(grep.status).toBe(1);
});
