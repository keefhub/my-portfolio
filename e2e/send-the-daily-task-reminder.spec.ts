import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { WEB_PUSH_LOCK_KEYS } from "./support/dependencySet";
import { bearerOf, dueItemsOf, payloadOf, privateKeyOf, secretOf, shortTitle } from "../src/lib/admin/dailyReminder";
import type { Task } from "../src/lib/admin/tasks";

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

test("E2E-08: the rules pick, shorten and check what the reminder needs", () => {
  const task = (title: string, columnId: string, dueDate: string | null, finishedOn: string | null = null): Task => ({
    id: "t",
    columnId,
    title,
    description: "",
    priority: "medium",
    dueDate,
    points: null,
    finishedOn,
  });
  const tasks: Task[] = [
    task("B", "c1", "2026-12-09"),
    task("A", "c1", "2026-12-08"),
    task("Later", "c1", "2026-12-10"),
    task("None", "c1", null),
    task("Done col", "d", "2026-12-01"),
    task("Fin", "c1", "2026-12-01", "2026-12-05"),
  ];
  expect(dueItemsOf(tasks, "d", "2026-12-09")).toEqual([
    { title: "A", dueDate: "2026-12-08" },
    { title: "B", dueDate: "2026-12-09" },
  ]);
  expect(payloadOf([])).toBeNull();

  expect(shortTitle("  a \n\t b  ")).toBe("a b");
  expect(shortTitle("x".repeat(60))).toBe("x".repeat(60));
  expect(shortTitle("x".repeat(61))).toBe("x".repeat(59) + "\u2026");
  expect(shortTitle("**bold** <b>x</b>")).toBe("**bold** <b>x</b>");

  expect(secretOf(undefined)).toBeNull();
  expect(secretOf("a".repeat(15))).toBeNull();
  expect(secretOf("  " + "a".repeat(16) + " ")).toBe("a".repeat(16));

  expect(bearerOf("Bearer abc")).toBe("abc");
  expect(bearerOf("Basic abc")).toBeNull();
  expect(bearerOf("Bearer ")).toBeNull();
  expect(bearerOf(null)).toBeNull();

  expect(privateKeyOf("a".repeat(43))).toBe("a".repeat(43));
  expect(privateKeyOf("a".repeat(42))).toBeNull();
  expect(privateKeyOf("a".repeat(42) + "=")).toBeNull();
});
