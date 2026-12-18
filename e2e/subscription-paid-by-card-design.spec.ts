import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const A = "src/app/components/admin/";
const L = "src/lib/admin/";
const S = "src/lib/server/";
const DESIGN = "docs/requirements/subscription-paid-by-card-design.md";
const ROUTE = "src/app/api/admin/subscriptions/payment/route.ts";
const MIGRATION = "supabase/migrations/20261215030000_subscription_payments.sql";
const PAYMENT_RULES = L + "subscriptionPayment.ts";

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
const SRC_AND_PUBLIC = [...SRC, ...walk("public")];
const SRC_CODE = SRC.filter((f) => /\.(ts|tsx|css|js|jsx)$/.test(f));

const usersOf = (needle: RegExp, files: string[] = SRC_CODE): string[] => files.filter((f) => needle.test(read(f))).sort();
const only = (found: string[], allowed: string[], label: string): void => {
  expect(
    found.filter((f) => !allowed.includes(f)),
    label,
  ).toEqual([]);
};

/** Files listed under `Adds:` / `Changes:` of the design's Slices section. */
const listed = (kinds: string[]): string[] => {
  const slices = read(DESIGN).split(/^## Slices\s*$/m)[1] ?? "";
  const out: string[] = [];
  let on = false;
  for (const line of slices.split("\n")) {
    const head = /^(Adds|Changes|Uses|Notes for the spec):/.exec(line);
    if (head) on = kinds.includes(head[1]);
    else if (/^###? /.test(line)) on = false;
    else if (on) {
      const m = /^- `([^`]+)`/.exec(line);
      if (m) out.push(m[1]);
    }
  }
  return out;
};

test("DESIGN-B1: the payment store, client and hook have exactly the named importers", () => {
  only(
    usersOf(/@\/lib\/server\/subscriptionPaymentStore["']/),
    [ROUTE, S + "assistantBoard.ts"],
    "subscriptionPaymentStore importers",
  );
  only(
    usersOf(/(?:@\/lib\/admin\/|\.\/)subscriptionPaymentClient["']/),
    [A + "useSubscriptionPayments.ts", L + "assistantSubscriptionStore.ts"],
    "subscriptionPaymentClient importers",
  );
  only(
    usersOf(/(?:\.\/|@\/app\/components\/admin\/)useSubscriptionPayments["']/),
    [A + "SubscriptionsSection.tsx"],
    "useSubscriptionPayments importers",
  );
});

test("DESIGN-B2: the table name and the route text appear only in their own files", () => {
  only(usersOf(/subscription_payments/, SRC_AND_PUBLIC), [S + "spendingSql.ts", S + "subscriptionPaymentStore.ts"], "table name users");
  only(usersOf(/subscriptions\/payment/, SRC_AND_PUBLIC), [L + "subscriptionPaymentClient.ts"], "route text users");
});

test("DESIGN-B3: the payment route is owner-only, dynamic, reads no environment and imports two server modules", () => {
  if (!exists(ROUTE)) return;
  const t = read(ROUTE);
  const refusalAt = t.indexOf("ownerRefusal(getPanelState)");
  const firstExport = t.search(/export\s+(?:async\s+)?function\s+(?:GET|PUT|POST|DELETE|PATCH)\b|export\s+const\s+(?:GET|PUT|POST|DELETE|PATCH)\b/);
  expect(refusalAt).toBeGreaterThanOrEqual(0);
  expect(refusalAt).toBeLessThan(firstExport);
  const handlers = [...t.matchAll(/export\s+(?:async\s+)?function\s+(?:GET|PUT|POST|DELETE|PATCH)\b[^{]*\{\s*([^\n]*)/g)];
  for (const h of handlers) expect(h[1]).toContain("const refused = await refusal();");
  expect(t).toContain('export const dynamic = "force-dynamic"');
  expect(t).not.toContain("process.env");
  const server = [...t.matchAll(/from\s+["']@\/lib\/server\/([^"']+)["']/g)].map((m) => m[1]).sort();
  expect(server.filter((s) => s !== "adminRoute" && s !== "subscriptionPaymentStore")).toEqual([]);
});

test("DESIGN-B4: no earlier subscription, tag, card or chart file mentions a payment or payer", () => {
  const files = [
    L + "subscriptionsClient.ts",
    S + "subscriptionStore.ts",
    S + "subscriptionSql.ts",
    "src/app/api/admin/subscriptions/route.ts",
    S + "subscriptionTagStore.ts",
    L + "subscriptionTagsClient.ts",
    "src/app/api/admin/subscriptions/tags/route.ts",
    S + "spendingStore.ts",
    L + "spendingClient.ts",
    "src/app/api/admin/subscriptions/cards/route.ts",
    L + "subscriptionBudget.ts",
    A + "SubscriptionBudget.tsx",
    A + "SubscriptionTotals.tsx",
    L + "subscriptionFilter.ts",
  ].filter(exists);
  const bad = files.filter((f) => /payment|payer/i.test(read(f)));
  expect(bad).toEqual([]);
});

test("DESIGN-B5: the migration only creates the link table, with row level security and cascade", () => {
  if (!exists(MIGRATION)) return;
  const raw = read(MIGRATION);
  expect(raw).toContain("create table if not exists subscription_payments");
  expect(raw).toContain("enable row level security");
  expect(raw).toContain("on delete cascade");
  const code = raw
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .toLowerCase();
  for (const bad of ["insert into", "delete from", "drop ", "truncate", "alter table subscriptions"]) {
    expect(code, bad).not.toContain(bad);
  }
});

test("DESIGN-B6: the payment rules are client-safe and each named helper is declared only where designed", () => {
  if (exists(PAYMENT_RULES)) {
    const t = read(PAYMENT_RULES);
    expect(t).not.toMatch(/from\s+["'](?:server-only|react)["']|import\s+["']server-only["']/);
    expect(t).not.toMatch(/from\s+["']@\/lib\/server\//);
    expect(t).not.toContain("fetch(");
    expect(t).not.toContain("/api/");
    expect(t).not.toContain("process.env");
  }
  const declared = (name: string): string[] => usersOf(new RegExp("export\\s+(?:const|function)\\s+" + name + "\\b"));
  for (const name of ["payerChoices", "checkPayer", "paymentLabel", "payerAfterCurrency", "matchPayer"]) {
    only(declared(name), [PAYMENT_RULES], name + " declarations");
  }
  only(declared("chargeCents"), [L + "subscriptionTotals.ts"], "chargeCents declarations");
});

test("DESIGN-B7: the charts keep one price-to-month rule and use chargeCents when they know payers", () => {
  for (const f of [L + "spendingFigures.ts", L + "budgetSlices.ts"].filter(exists)) {
    const t = read(f);
    expect(t, f).not.toContain("price * 100");
    expect(t, f).not.toContain("price*100");
    expect(t, f).not.toContain("/ 12");
  }
  if (exists(L + "spendingFigures.ts")) {
    const t = read(L + "spendingFigures.ts");
    if (/payer|payments/.test(t)) {
      expect(t).toMatch(/import[^;]*\bchargeCents\b[^;]*from\s+["'](?:\.\/|@\/lib\/admin\/)subscriptionTotals["']/);
    }
  }
});

test("DESIGN-B8: the answer service, the assistant route and the assistant files stay clear of payment and spending internals", () => {
  for (const f of [S + "answer.ts", "src/app/api/admin/assistant/route.ts"].filter(exists)) {
    expect(/subscriptionPayment|PayerCard|readPayers/i.test(read(f)), f).toBe(false);
  }
  const assistant = SRC.filter((f) => /assistant/i.test(f) && /\.(ts|tsx|css|js|jsx)$/.test(f));
  const bad = assistant.filter((f) => {
    const text = read(f);
    if (/spendingSql|useSpending|spending_cards|spending_amounts|subscription_payments/.test(text)) return true;
    if (f !== S + "assistantBoard.ts" && /spendingStore/.test(text)) return true;
    return ![L + "assistantMoneyApprove.ts", L + "assistantCardApprove.ts", L + "assistantOffsetApprove.ts"].includes(f) && /spendingClient/.test(text);
  });
  expect(bad).toEqual([]);
});

test("DESIGN-B9: files the design adds carry no dark variant, raw colour, console or browser storage", () => {
  const files = listed(["Adds"]).filter((f) => /\.(ts|tsx|css)$/.test(f) && exists(f));
  for (const f of files) {
    expect(read(f), f).not.toMatch(/dark:|rgb\(|hsl\(|oklch\(|#[0-9a-fA-F]{3,8}\b|console\.|localStorage|sessionStorage/);
  }
});

test("DESIGN-B10: the word subscriptionPayment appears only in files the design lists", () => {
  const allowed = listed(["Adds", "Changes"]);
  expect(allowed.length).toBeGreaterThan(0);
  only(usersOf(/subscriptionPayment/i, SRC_AND_PUBLIC), allowed, "subscriptionPayment users");
});
