import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const A = "src/app/components/admin/";
const L = "src/lib/admin/";
const S = "src/lib/server/";
const CARDS_ROUTE = "src/app/api/admin/subscriptions/cards/route.ts";
const SPENDING_ROUTE = "src/app/api/admin/subscriptions/spending/route.ts";
const OFFSETS_ROUTE = "src/app/api/admin/subscriptions/spending-offsets/route.ts";

const ADDS = [
  "supabase/migrations/20261215010000_spending_cards.sql",
  L + "spending.ts",
  L + "spendingClient.ts",
  S + "spendingSql.ts",
  S + "spendingStore.ts",
  CARDS_ROUTE,
  A + "useSpending.ts",
  A + "SpendingCards.tsx",
  "supabase/migrations/20261215020000_spending_amounts.sql",
  L + "moneyAmount.ts",
  SPENDING_ROUTE,
  A + "MonthlySpending.tsx",
  L + "spendingFigures.ts",
  A + "MonthlyBudget.tsx",
  A + "MonthlyBudgetPie.tsx",
  A + "YearlySpending.tsx",
  A + "YearlySpendingBars.tsx",
  // Owner ruling 2026-12-15: the shared budget kit and the spending area (the files may not exist yet).
  L + "budgetSlices.ts",
  A + "BudgetSwatchList.tsx",
  A + "SpendingArea.tsx",
];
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

test("DESIGN-B1: recharts, next/dynamic and the two new chart files are imported only by the named files", () => {
  allowedOnly(
    importersOf(/from\s+["']recharts["']|require\(["']recharts["']\)|import\(["']recharts["']\)/),
    [A + "BurndownChart.tsx", A + "SubscriptionPie.tsx", A + "MonthlyBudgetPie.tsx", A + "YearlySpendingBars.tsx"],
    "recharts importers",
  );
  allowedOnly(
    importersOf(/["']next\/dynamic["']/),
    [A + "BurndownPanel.tsx", A + "SubscriptionBudget.tsx", A + "MonthlyBudget.tsx", A + "YearlySpending.tsx"],
    "next/dynamic importers",
  );
  allowedOnly(importersOf(/["']\.\/MonthlyBudgetPie["']|@\/app\/components\/admin\/MonthlyBudgetPie["']/), [A + "MonthlyBudget.tsx"], "MonthlyBudgetPie importers");
  allowedOnly(importersOf(/["']\.\/YearlySpendingBars["']|@\/app\/components\/admin\/YearlySpendingBars["']/), [A + "YearlySpending.tsx"], "YearlySpendingBars importers");
});

test("DESIGN-B2: the spending store, client and hook have exactly the named importers", () => {
  allowedOnly(importersOf(/@\/lib\/server\/spendingStore["']/), [CARDS_ROUTE, SPENDING_ROUTE, OFFSETS_ROUTE, S + "subscriptionPaymentStore.ts", S + "assistantBoard.ts"], "spendingStore importers");
  allowedOnly(importersOf(/@\/lib\/admin\/spendingClient["']|["']\.\/spendingClient["']/), [A + "useSpending.ts", L + "assistantMoneyApprove.ts", L + "assistantCardApprove.ts", L + "assistantOffsetApprove.ts"], "spendingClient importers");
  allowedOnly(
    importersOf(/["']\.\/useSpending["']|@\/app\/components\/admin\/useSpending["']/),
    [A + "SubscriptionsSection.tsx", A + "SpendingArea.tsx"],
    "useSpending importers",
  );
});

test("DESIGN-B3: the table names and the route texts appear only in their own files", () => {
  allowedOnly(importersOf(/spending_cards|spending_amounts/, SRC), [S + "spendingSql.ts", S + "spendingStore.ts"], "table name users");
  allowedOnly(importersOf(/subscriptions\/cards|subscriptions\/spending/, SRC), [L + "spendingClient.ts", L + "assistantMoneyApprove.ts", L + "assistantCardApprove.ts", L + "assistantOffsetApprove.ts"], "route text users");
});

test("DESIGN-B4: the new routes are owner-only, dynamic, read no environment and import only two server modules", () => {
  for (const f of [CARDS_ROUTE, SPENDING_ROUTE, OFFSETS_ROUTE].filter(exists)) {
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
    const serverImports = [...t.matchAll(/from\s+["']@\/lib\/server\/([^"']+)["']/g)].map((x) => x[1]).sort();
    for (const i of serverImports) expect(["adminRoute", "spendingStore"], f + " imports " + i).toContain(i);
  }
});

test("DESIGN-B5: the word spending appears only in the design's own files and the three named existing files", () => {
  const allowed = [...ADDS, L + "assistantSubscriptionPayment.ts", S + "assistantBoard.ts", L + "assistantMoneyData.ts", L + "assistantSuggest.ts", L + "spendingOffsets.ts", OFFSETS_ROUTE, A + "SpendingOffsets.tsx", S + "subscriptionPaymentStore.ts", L + "subscriptionPayment.ts", A + "SubscriptionsSection.tsx", A + "subscriptions.module.css", L + "subscriptionBudget.ts", L + "assistantListSections.ts", L + "assistantMoneyApprove.ts", L + "assistantCardApprove.ts", L + "assistantOffsetApprove.ts", L + "assistantSectionSpendingCards.ts", L + "assistantSectionSpendingOffsets.ts", A + "AssistantMoneyCards.tsx", L + "assistantMonth.ts", L + "assistantFamily.ts", S + "assistantStore.ts", L + "assistantMoneySource.ts", L + "assistantMoney.ts", L + "assistant.ts", S + "answer.ts", L + "assistantAnswers.ts",
    // Widened by the admin panel redesign (admin-subscriptions-layout), whose month choice of the yearly spending chart names it.
    A + "YearMonthChoice.tsx"];
  const files = [...SRC, ...walk("public")].filter((f) => !/\.(png|jpe?g|webp|gif|ico|woff2?|ttf|svg|pdf)$/i.test(f));
  allowedOnly(files.filter((f) => /spending/i.test(read(f))).sort(), allowed, "files holding the word");
});

test("DESIGN-B6: the new files stay free of the earlier subscriptions goal's modules", () => {
  const re = /subscriptionTag|subscriptionIncome|subscriptionBudget|subscriptionFilter|SubscriptionPie|subscriptions\/tags|subscriptions\/income/i;
  for (const f of ADDS.filter((x) => /\.(ts|tsx|css|sql)$/.test(x) && exists(x))) {
    expect(re.test(read(f)), f).toBe(false);
  }
});

test("DESIGN-B7: the added files use no dark: variant, raw colour, console call or browser storage", () => {
  const colour = /dark:|rgb\(|hsl\(|oklch\(|#[0-9a-fA-F]{3,8}\b/;
  for (const f of ADDS.filter((x) => /\.(ts|tsx|css)$/.test(x) && exists(x))) {
    const t = read(f);
    expect(colour.test(t), f + " colour").toBe(false);
    for (const bad of ["console.", "localStorage", "sessionStorage"]) expect(t.includes(bad), f + " has " + bad).toBe(false);
  }
});

test("DESIGN-B8: the rule and figures modules are client-safe and the figures reuse monthlyCents", () => {
  for (const f of [L + "spending.ts", L + "moneyAmount.ts", L + "spendingFigures.ts", L + "budgetSlices.ts"].filter(exists)) {
    const t = read(f);
    expect(t, f).not.toMatch(/from\s+["']server-only["']|import\s+["']server-only["']/);
    expect(t, f).not.toMatch(/from\s+["']react["']/);
    expect(t, f).not.toMatch(/["']@\/lib\/server\//);
    for (const bad of ["fetch(", "/api/", "process.env"]) expect(t.includes(bad), f + " has " + bad).toBe(false);
  }
  // The monthlyCents import may sit in spendingFigures.ts or in the shared budgetSlices.ts (owner ruling 2026-12-15).
  const figFiles = [L + "spendingFigures.ts", L + "budgetSlices.ts"].filter(exists);
  if (figFiles.length > 0) {
    const t = figFiles.map(read).join("\n");
    expect(t).toMatch(/import\s*\{[^}]*\bmonthlyCents\b[^}]*\}\s*from\s*["'](?:@\/lib\/admin\/subscriptionTotals|\.\/subscriptionTotals)["']/);
    expect(t).not.toContain("price * 100");
    expect(t).not.toContain("/ 12");
  }
});

test("DESIGN-B9: each shared name is declared in one file only, and spending.ts reuses checkTagName", () => {
  const owners: Record<string, string[]> = {
    [L + "moneyAmount.ts"]: ["MONEY_LIMIT", "checkMoneyAmount", "parseMoneyText"],
    [L + "spending.ts"]: ["CARD_NAME_LIMIT", "CASH_SOURCE", "checkCard", "checkSpendingEntry", "isSpendingMonth", "currentSpendingMonth", "cashCurrency"],
    [L + "spendingFigures.ts"]: ["buildMonthPie", "buildYearBars"],
  };
  for (const [file, names] of Object.entries(owners)) {
    for (const name of names) {
      const re = new RegExp("export\\s+(?:const|function|type)\\s+" + name + "\\b");
      const definers = SRC_CODE.filter((f) => re.test(read(f)));
      allowedOnly(definers, [file], name + " declarers");
    }
  }
  // SOURCE_KINDS and SPENDING_NOTES: declared in spendingFigures.ts or in the shared budgetSlices.ts (owner ruling 2026-12-15), in one of the two only.
  for (const name of ["SOURCE_KINDS", "SPENDING_NOTES"]) {
    const re = new RegExp("export\\s+(?:const|function|type)\\s+" + name + "\\b");
    const definers = SRC_CODE.filter((f) => re.test(read(f)));
    expect(definers.length, name + " declarers").toBe(1);
    allowedOnly(definers, [L + "spendingFigures.ts", L + "budgetSlices.ts"], name + " declarers");
  }
  if (exists(L + "spending.ts")) {
    expect(read(L + "spending.ts")).toMatch(/import\s*\{[^}]*\bcheckTagName\b[^}]*\}\s*from\s*["'](?:@\/lib\/admin\/taskTags|\.\/taskTags)["']/);
  }
});

test("DESIGN-B10: each added migration is create-only with row level security", () => {
  for (const f of MIGRATIONS.filter(exists)) {
    const code = read(f).split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n").toLowerCase();
    expect(code, f).toContain("create table if not exists");
    expect(code, f).toContain("enable row level security");
    expect(code, f).not.toMatch(/insert\s+into/);
    expect(code, f).not.toMatch(/delete\s+from/);
    expect(code, f).not.toMatch(/\bdrop\s/);
    expect(code, f).not.toContain("truncate");
    expect(code, f).not.toContain("alter table subscription");
  }
});
