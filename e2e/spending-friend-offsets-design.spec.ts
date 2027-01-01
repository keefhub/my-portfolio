import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const L = "src/lib/admin/";
const S = "src/lib/server/";
const A = "src/app/components/admin/";
const DESIGN = "docs/requirements/spending-friend-offsets-design.md";
const ROUTE = "src/app/api/admin/subscriptions/spending-offsets/route.ts";
const MIGRATION = "supabase/migrations/20261218010000_spending_offsets.sql";
const RULES = L + "spendingOffsets.ts";
const FORM = A + "SpendingOffsets.tsx";
const SQL = S + "spendingSql.ts";
const FIGURES = L + "spendingFigures.ts";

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

test("DESIGN-B1: the offsets route is owner-only, dynamic, reads no environment and imports two server modules", () => {
  if (!exists(ROUTE)) return;
  const t = read(ROUTE);
  const refusalAt = t.indexOf("ownerRefusal(getPanelState)");
  const firstExport = t.search(/export\s+(?:async\s+)?function\s+(?:GET|PUT|POST|DELETE|PATCH)\b|export\s+const\s+(?:GET|PUT|POST|DELETE|PATCH)\b/);
  expect(refusalAt).toBeGreaterThanOrEqual(0);
  expect(refusalAt).toBeLessThan(firstExport);
  const handlers = [...t.matchAll(/export\s+(?:async\s+)?function\s+(?:GET|PUT|POST|DELETE|PATCH)\b[^{]*\{\s*([^\n]*)/g)];
  for (const h of handlers) expect(h[1]).toContain("const refused = await refusal();");
  expect(t).toContain('export const dynamic = "force-dynamic"');
  for (const bad of ["process.env", "answer", "publish", "embedding"]) expect(t, bad).not.toContain(bad);
  const server = [...t.matchAll(/from\s+["']@\/lib\/server\/([^"']+)["']/g)].map((m) => m[1]);
  expect(server.filter((s) => s !== "adminRoute" && s !== "spendingStore")).toEqual([]);
});

test("DESIGN-B2: the table name and the route text appear only in their own files", () => {
  only(usersOf(/spending_offsets/, SRC_AND_PUBLIC), [SQL, S + "spendingStore.ts"], "table name users");
  only(usersOf(/spending-offsets/, SRC_AND_PUBLIC), [L + "spendingClient.ts", L + "assistantSuggest.ts", L + "assistantMoneyApprove.ts", L + "assistantOffsetApprove.ts", L + "assistantListSections.ts", L + "assistantSectionSpendingOffsets.ts", S + "assistantBoard.ts"], "route text users");
});

test("DESIGN-B3: the offset rules are client-safe and each named helper is declared only there", () => {
  if (exists(RULES)) {
    const t = read(RULES);
    expect(t).not.toMatch(/from\s+["'](?:server-only|react)["']|import\s+["']server-only["']/);
    expect(t).not.toMatch(/from\s+["']@\/lib\/server\//);
    for (const bad of ["fetch(", "/api/", "process.env"]) expect(t, bad).not.toContain(bad);
    expect(t).toMatch(/import[^;]*\bcheckMoneyAmount\b[^;]*from\s+["'](?:\.\/|@\/lib\/admin\/)moneyAmount["']/);
    expect(t).toMatch(/import[^;]*\bcheckTagName\b[^;]*from\s+["'](?:\.\/|@\/lib\/admin\/)taskTags["']/);
  }
  for (const name of ["OFFSET_NOTE_LIMIT", "OFFSET_PROBLEMS", "checkOffset", "offsetsOfMonth", "offsetCents", "OFFSET_MESSAGES"]) {
    const declared = usersOf(new RegExp("export\\s+(?:const|function|type)\\s+" + name + "\\b"));
    only(declared, [RULES], name + " declarations");
  }
});

test("DESIGN-B4: no offset SQL text touches the amounts or changes the cards", () => {
  if (!exists(SQL)) return;
  const t = read(SQL);
  const parts = t.split(/^(?=export const )/m).filter((p) => /^export const \w*OFFSET\w*/.test(p));
  for (const p of parts) {
    for (const bad of ["spending_amounts", "update spending_cards", "delete from spending_cards"]) {
      expect(p, bad).not.toContain(bad);
    }
  }
});

test("DESIGN-B5: the repayments area fetches nothing and imports no client, hook, chart or server module", () => {
  if (!exists(FORM)) return;
  const t = read(FORM);
  expect(t).not.toMatch(/spendingClient|\.\/useSpending|recharts|next\/dynamic|@\/lib\/server\//);
  expect(t).not.toContain("fetch(");
});

test("DESIGN-B6: the repayment words appear only in files the design lists", () => {
  // Widened by the assistant-manages-friend-repayments feature, which names these files.
  const widened = [L + "assistantSectionSpendingOffsets.ts", L + "assistantMoneyApprove.ts", L + "assistantOffsetApprove.ts", L + "assistantListSections.ts", S + "assistantBoard.ts", L + "assistantSuggest.ts", S + "answer.ts", L + "assistant.ts", L + "assistantAnswers.ts",
    // Widened by the admin panel redesign (admin-form-window), whose shared form words name the repayment form's Save button.
    L + "formWords.ts"];
  const allowed = [...listed(["Adds", "Changes"]), ...widened];
  expect(allowed.length).toBeGreaterThan(0);
  only(usersOf(/repayment|spendingOffset|spending_offsets|spending-offsets/i, SRC_AND_PUBLIC), allowed, "repayment users");
});

test("DESIGN-B7: the assistant, the answer service and the subscription charts stay clear of offsets", () => {
  const files = [
    ...SRC.filter(
      (f) =>
        /assistant/i.test(f) &&
        /\.(ts|tsx|css|js|jsx)$/.test(f) &&
        ![L + "assistantMoneyData.ts", L + "assistantSectionSpendingCards.ts", L + "assistantSectionSpendingOffsets.ts", L + "assistantMoneyApprove.ts", L + "assistantOffsetApprove.ts", L + "assistantListSections.ts", L + "assistantSuggest.ts", L + "assistant.ts", L + "assistantAnswers.ts", S + "assistantBoard.ts"].includes(f),
    ),
    L + "subscriptionTotals.ts",
    L + "subscriptionBudget.ts",
    A + "SubscriptionBudget.tsx",
    A + "SubscriptionTotals.tsx",
  ].filter(exists);
  const bad = files.filter((f) => /repayment|spendingOffset|offsetCents|spending_offsets|spending-offsets/i.test(read(f)));
  expect(bad).toEqual([]);
});

test("DESIGN-B8: the migration only creates the offsets table, with row level security and cascade", () => {
  if (!exists(MIGRATION)) return;
  const raw = read(MIGRATION);
  expect(raw).toContain("create table if not exists spending_offsets");
  expect(raw).toContain("references spending_cards (id) on delete cascade");
  expect(raw).toContain("enable row level security");
  const code = raw
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .toLowerCase();
  for (const bad of ["insert into", "delete from", "update ", "drop ", "truncate", "alter table spending_amounts"]) {
    expect(code, bad).not.toContain(bad);
  }
});

test("DESIGN-B9: the figures sum offsets only through offsetCents", () => {
  if (!exists(FIGURES)) return;
  const t = read(FIGURES);
  if (!/offset/i.test(t)) return;
  expect(t).toMatch(/import[^;]*\boffsetCents\b[^;]*from\s+["'](?:\.\/|@\/lib\/admin\/)spendingOffsets["']/);
  expect(t).not.toContain("offsets.reduce");
  expect(t).not.toContain("offset.amount");
});

test("DESIGN-B10: files the design adds carry no dark variant, raw colour, console or browser storage", () => {
  const files = listed(["Adds"]).filter((f) => /\.(ts|tsx|css)$/.test(f) && exists(f));
  for (const f of files) {
    expect(read(f), f).not.toMatch(/dark:|rgb\(|hsl\(|oklch\(|#[0-9a-fA-F]{3,8}\b|console\.|localStorage|sessionStorage/);
  }
});
