import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { WEB_PUSH_LOCK_KEYS } from "./support/dependencySet";

test.describe.configure({ mode: "default" });

const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");
const gitShow = (spec: string): string => {
  const res = spawnSync("git", ["show", spec], { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  expect(res.status, res.stderr).toBe(0);
  return res.stdout;
};

type PackageJson = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
type LockJson = { packages: Record<string, { version?: string }> };

test("E2E-14: web-push 4.0.0 is the only dependency added, with its 15 lock keys", () => {
  const basePkg = JSON.parse(gitShow("4eaa656:package.json")) as PackageJson;
  const baseLock = JSON.parse(gitShow("4eaa656:package-lock.json")) as LockJson;
  const pkg = JSON.parse(readSource("package.json")) as PackageJson;
  const lock = JSON.parse(readSource("package-lock.json")) as LockJson;

  expect(pkg.dependencies).toEqual({ ...basePkg.dependencies, "web-push": "4.0.0" });
  expect(pkg.devDependencies).toEqual(basePkg.devDependencies);

  const baseKeys = Object.keys(baseLock.packages);
  const nowKeys = new Set(Object.keys(lock.packages));
  const added = Object.keys(lock.packages)
    .filter((k) => !baseKeys.includes(k))
    .sort();
  expect(added).toEqual([...WEB_PUSH_LOCK_KEYS].sort());
  expect(lock.packages["node_modules/web-push"]?.version).toBe("4.0.0");
  expect(baseKeys.filter((k) => !nowKeys.has(k))).toEqual([]);
});
