import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const A = "src/app/components/admin/";
const L = "src/lib/admin/";
const S = "src/lib/server/";

const ADDS = [
  "supabase/migrations/20261213010000_subscription_tags.sql",
  L + "subscriptionTags.ts",
  L + "subscriptionTagsClient.ts",
  S + "subscriptionTagSql.ts",
  S + "subscriptionTagStore.ts",
  "src/app/api/admin/subscriptions/tags/route.ts",
  A + "useSubscriptionTags.ts",
  A + "SubscriptionTagManager.tsx",
  "supabase/migrations/20261213020000_subscription_tag_links.sql",
  A + "SubscriptionTagChoice.tsx",
  L + "subscriptionFilter.ts",
  A + "SubscriptionTagFilter.tsx",
  "supabase/migrations/20261213030000_subscription_income.sql",
  L + "subscriptionIncome.ts",
  L + "subscriptionIncomeClient.ts",
  S + "subscriptionIncomeSql.ts",
  S + "subscriptionIncomeStore.ts",
  "src/app/api/admin/subscriptions/income/route.ts",
  A + "useSubscriptionIncome.ts",
  A + "SubscriptionIncome.tsx",
  L + "subscriptionBudget.ts",
  A + "SubscriptionBudget.tsx",
  A + "SubscriptionPie.tsx",
];
// The files of assistant-manages-subscription-tags that name a tag store, a tag client or the word subscriptionTag.
const ASSISTANT_TAG_FILES = [L + "assistantMoneyData.ts", S + "assistantBoard.ts", L + "assistantSectionSubscriptionTags.ts", L + "assistantMoneyApprove.ts", L + "assistantTagApprove.ts", L + "assistantListSections.ts", L + "assistantSubscriptionTag.ts", L + "assistantSectionSubscriptions.ts", L + "assistantSubscriptionStore.ts", L + "assistantMoney.ts", L + "assistantAnswers.ts"];
const MIGRATIONS = ADDS.filter((f) => f.endsWith(".sql"));
const exists = (f: string): boolean => fs.existsSync(path.join(REPO, f));
const read = (f: string): string => fs.readFileSync(path.join(REPO, f), "utf8");

const walk = (dir: string): string[] => {
  const abs = path.join(REPO, dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = dir + "/" + e.name;
    if (e.isDirectory()) out.push(...walk(rel));
    else out.push(rel);
  }
  return out;
};
const SRC = walk("src");
const SRC_CODE = SRC.filter((f) => /\.(ts|tsx|css|js|jsx)$/.test(f));

const importersOf = (needle: RegExp, files = SRC_CODE): string[] => files.filter((f) => needle.test(read(f))).sort();
const allowedOnly = (found: string[], allowed: string[], label: string): void => {
  const extra = found.filter((f) => !allowed.includes(f));
  expect(extra, label).toEqual([]);
};

test("DESIGN-B1: recharts, next/dynamic and ./SubscriptionPie are imported only by the named chart and panel files", () => {
  allowedOnly(importersOf(/from\s+["']recharts["']|require\(["']recharts["']\)|import\(["']recharts["']\)/), [A + "BurndownChart.tsx", A + "MonthlyBudgetPie.tsx", A + "SubscriptionPie.tsx", A + "YearlySpendingBars.tsx"], "recharts importers");
  allowedOnly(importersOf(/["']next\/dynamic["']/), [A + "BurndownPanel.tsx", A + "MonthlyBudget.tsx", A + "SubscriptionBudget.tsx", A + "YearlySpending.tsx"], "next/dynamic importers");
  allowedOnly(importersOf(/["']\.\/SubscriptionPie["']|@\/app\/components\/admin\/SubscriptionPie["']/), [A + "SubscriptionBudget.tsx"], "SubscriptionPie importers");
});

test("DESIGN-B2: the new stores and clients have exactly one importer each", () => {
  const cases: [RegExp, ...string[]][] = [
    [/@\/lib\/server\/subscriptionTagStore["']/, "src/app/api/admin/subscriptions/tags/route.ts", S + "assistantBoard.ts"],
    [/@\/lib\/server\/subscriptionIncomeStore["']/, "src/app/api/admin/subscriptions/income/route.ts", S + "assistantBoard.ts"],
    [/@\/lib\/admin\/subscriptionTagsClient["']/, A + "useSubscriptionTags.ts", L + "assistantTagApprove.ts"],
    [/@\/lib\/admin\/subscriptionIncomeClient["']/, A + "useSubscriptionIncome.ts", L + "assistantMoneyApprove.ts"],
  ];
  for (const [re, ...only] of cases) allowedOnly(importersOf(re), only, String(re));
});

test("DESIGN-B3: the feature's words appear only in the design's own files and the two changed components", () => {
  const re = /subscriptionTag|subscriptionIncome|subscriptionBudget|subscriptionFilter|SubscriptionPie|subscriptions\/tags|subscriptions\/income/i;
  const allowed = [...ADDS, A + "SubscriptionsSection.tsx", A + "SubscriptionEntry.tsx", ...ASSISTANT_TAG_FILES];
  const files = [...SRC, ...walk("public")].filter((f) => !/\.(png|jpe?g|webp|gif|ico|woff2?|ttf|svg|pdf)$/i.test(f));
  allowedOnly(files.filter((f) => re.test(read(f))).sort(), allowed, "files holding the words");
});

test("DESIGN-B4: the new table names appear only in the four SQL and store files", () => {
  const allowed = [S + "subscriptionTagSql.ts", S + "subscriptionTagStore.ts", S + "subscriptionIncomeSql.ts", S + "subscriptionIncomeStore.ts"];
  allowedOnly(importersOf(/subscription_tags|subscription_tag_links|subscription_income/, SRC), allowed, "table name users");
});

test("DESIGN-B5: the new routes are owner-only, dynamic and read no environment", () => {
  for (const f of ["src/app/api/admin/subscriptions/tags/route.ts", "src/app/api/admin/subscriptions/income/route.ts"]) {
    if (!exists(f)) continue;
    const t = read(f);
    const guard = t.indexOf("ownerRefusal(getPanelState)");
    expect(guard, f + " guard").toBeGreaterThanOrEqual(0);
    const firstHandler = t.search(/export\s+(async\s+function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/);
    expect(firstHandler === -1 || guard < firstHandler, f + " guard before handlers").toBe(true);
    const re = /export\s+(?:async\s+function\s+(?:GET|POST|PUT|PATCH|DELETE)\b[^{]*\{|const\s+(?:GET|POST|PUT|PATCH|DELETE)\s*=[^{]*\{)\s*/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      expect(t.slice(m.index + m[0].length).startsWith("const refused = await refusal();"), f + " handler starts with refusal").toBe(true);
    }
    expect(t).toContain('export const dynamic = "force-dynamic"');
    expect(t).not.toContain("process.env");
  }
});

test("DESIGN-B6: the existing subscriptions modules stay free of tag and income, and no later migration alters the table", () => {
  for (const f of [L + "subscriptionsClient.ts", S + "subscriptionStore.ts", S + "subscriptionSql.ts", "src/app/api/admin/subscriptions/route.ts"]) {
    if (!exists(f)) continue;
    const t = read(f).toLowerCase();
    expect(t.includes("tag"), f + " tag").toBe(false);
    expect(t.includes("income"), f + " income").toBe(false);
  }
  for (const f of walk("supabase/migrations").filter((x) => x.endsWith(".sql"))) {
    if (path.basename(f) === "20261212000000_subscriptions.sql") continue;
    expect(read(f).toLowerCase().includes("alter table subscriptions "), f).toBe(false);
  }
});

test("DESIGN-B7: the filter and the budget files do no fetching and keep no browser storage", () => {
  const files = [L + "subscriptionFilter.ts", A + "SubscriptionTagFilter.tsx", L + "subscriptionBudget.ts", A + "SubscriptionBudget.tsx", A + "SubscriptionPie.tsx"];
  for (const f of files.filter(exists)) {
    const t = read(f);
    for (const bad of ["fetch(", "/api/", "process.env", "localStorage", "sessionStorage", 'Client"']) expect(t.includes(bad), f + " has " + bad).toBe(false);
  }
});

test("DESIGN-B8: TAG_NAME_LIMIT is defined only in taskTags.ts and subscriptionTags.ts reuses checkTagName", () => {
  const definers = SRC_CODE.filter((f) => /export\s+const\s+TAG_NAME_LIMIT\b/.test(read(f)));
  expect(definers).toEqual([L + "taskTags.ts"]);
  if (exists(L + "subscriptionTags.ts")) {
    expect(read(L + "subscriptionTags.ts")).toMatch(/import\s*\{[^}]*\bcheckTagName\b[^}]*\}\s*from\s*["'](?:@\/lib\/admin\/taskTags|\.\/taskTags)["']/);
  }
});

test("DESIGN-B9: the budget model takes its monthly amount from monthlyCents", () => {
  const f = L + "subscriptionBudget.ts";
  if (!exists(f)) return;
  // The monthlyCents import may sit in subscriptionBudget.ts or in the shared budgetSlices.ts (owner ruling 2026-12-15).
  const t = [f, L + "budgetSlices.ts"].filter(exists).map(read).join("\n");
  expect(t).toMatch(/import\s*\{[^}]*\bmonthlyCents\b[^}]*\}\s*from\s*["'](?:@\/lib\/admin\/subscriptionTotals|\.\/subscriptionTotals)["']/);
  expect(t).not.toContain("price * 100");
  expect(t).not.toContain("/ 12");
});

test("DESIGN-B10: the added files use no dark: variant, raw colour or console call", () => {
  const colour = /dark:|rgb\(|hsl\(|oklch\(|#[0-9a-fA-F]{3,8}\b/;
  for (const f of ADDS.filter((x) => /\.(ts|tsx|css)$/.test(x) && exists(x))) {
    const t = read(f);
    expect(colour.test(t), f + " colour").toBe(false);
    expect(t.includes("console."), f + " console").toBe(false);
  }
});

test("DESIGN-B11: each added migration is create-only with row level security", () => {
  for (const f of MIGRATIONS.filter(exists)) {
    const code = read(f).split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n").toLowerCase();
    expect(code, f).toContain("create table if not exists");
    expect(code, f).toContain("enable row level security");
    expect(code, f).not.toMatch(/insert\s+into/);
    expect(code, f).not.toMatch(/delete\s+from/);
    expect(code, f).not.toMatch(/\bdrop\s/);
    expect(code, f).not.toContain("truncate");
  }
});
