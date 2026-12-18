import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "default" });

// Loaded by a computed path so the file type-checks before the exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.writeFileSync(DB_FILE, JSON.stringify({ taskTimeNow: "2026-12-12T02:00:00.000Z", taskFinishNow: "2026-12-12T02:00:00.000Z" }));
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}

test.beforeEach(() => reset());

test("E2E-01: a repayment with no month named gets the month marked, and the missing facts are the needed ones", async () => {
  const mod = (await load("assistantSuggest")) as unknown as {
    missingFacts(subject: string, values: unknown, among?: string[]): string[];
    suggestedKeys(subject: string, values: unknown, words: string): string[];
    isSuggestedKeys(keys: unknown): boolean;
  };
  expect(
    mod.suggestedKeys("spending-offsets", { note: "Alex", amount: 80, source: "Visa", month: "2026-12" }, "Alex paid me back 80 on Visa"),
  ).toEqual(["month"]);
  expect(
    mod.suggestedKeys("spending-offsets", { note: "Alex", amount: 80, source: "Visa", month: "November" }, "Alex paid me back 80 on Visa in November"),
  ).toEqual([]);
  expect(mod.missingFacts("spending-offsets", { note: "", amount: null, source: null, month: null }, ["note", "amount"])).toEqual([
    "note",
    "amount",
  ]);
  expect(mod.missingFacts("spending-offsets", { note: "Alex", amount: 80, source: null, month: null })).toEqual(["source"]);
  expect(mod.isSuggestedKeys(["month"])).toBe(true);
});
