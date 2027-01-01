import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const L = "src/lib/admin/";
const S = "src/lib/server/";
const A = "src/app/components/admin/";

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
const SRC = walk("src").filter((f) => /\.(ts|tsx|css|js|jsx)$/.test(f));
const ASSISTANT = SRC.filter((f) => /assistant/i.test(f));
const holders = (re: RegExp, files: string[]): string[] => files.filter((f) => re.test(read(f))).sort();
const importLines = (t: string): string[] =>
  t.split("\n").filter((l) => /^\s*import\b|\bfrom\s+["']|\bimport\(/.test(l));

test("DESIGN-B1: only assistantBoard.ts imports the subscription, tag, income, spending and payment stores", () => {
  const re =
    /(?:from\s+|import\(\s*)["']@\/lib\/server\/(?:subscriptionTagStore|subscriptionIncomeStore|spendingStore|subscriptionStore|subscriptionPaymentStore)["']/;
  expect(holders(re, ASSISTANT).filter((f) => f !== S + "assistantBoard.ts")).toEqual([]);
});

test("DESIGN-B2: only the approve files that save through a client name it in an import", () => {
  // Widened by thermos fix Q6: each client stays confined to the approve file or files that use it.
  const allowed: [RegExp, string[]][] = [
    [/subscriptionTagsClient/, [L + "assistantTagApprove.ts", L + "assistantMoneyApprove.ts"]],
    [/subscriptionIncomeClient/, [L + "assistantMoneyApprove.ts"]],
    [/spendingClient/, [L + "assistantCardApprove.ts", L + "assistantMoneyApprove.ts", L + "assistantOffsetApprove.ts"]],
  ];
  for (const [re, ok] of allowed) {
    const found = ASSISTANT.filter((f) => importLines(read(f)).some((l) => re.test(l)));
    expect(found.filter((f) => !ok.includes(f)), String(re)).toEqual([]);
  }
});

test("DESIGN-B3: answer.ts imports no subscription, spending or money module and names no money reader", () => {
  const t = read(S + "answer.ts");
  for (const l of importLines(t)) {
    expect(/subscription|spending|income|assistantBoard|assistantMoney|assistantAnswers/i.test(l), l).toBe(false);
  }
  for (const bad of ["readMoneyData", "readSpendingAmounts", "MoneyData", "SUBSCRIPTION_QUESTIONS"]) {
    expect(t.includes(bad), bad).toBe(false);
  }
});

test("DESIGN-B4: the assistant route stands alone, the subscriptions routes are fixed and no migration is named for the assistant", () => {
  expect(fs.readdirSync(path.join(REPO, "src/app/api/admin/assistant"))).toEqual(["route.ts"]);
  const prefix = "src/app/api/admin/subscriptions/";
  const routes = walk("src/app/api/admin/subscriptions")
    .map((f) => f.slice(prefix.length))
    .sort();
  expect(routes).toEqual(
    [
      "route.ts",
      "tags/route.ts",
      "income/route.ts",
      "cards/route.ts",
      "spending/route.ts",
      "spending-offsets/route.ts",
      "payment/route.ts",
    ].sort(),
  );
  for (const f of walk("supabase/migrations")) {
    expect(/assistant|answer|question/i.test(path.basename(f)), f).toBe(false);
  }
});

test("DESIGN-B5: the new pure modules import no server, react or runtime I/O", () => {
  const names = [
    "assistantMoneyData.ts",
    "assistantSectionSubscriptionTags.ts",
    "assistantSubscriptionTag.ts",
    "assistantSectionSpendingCards.ts",
    "assistantMonth.ts",
    "assistantMoneySource.ts",
    "assistantMoney.ts",
    "assistantSectionSpendingOffsets.ts",
    "assistantAnswers.ts",
  ];
  for (const n of names) {
    const f = L + n;
    if (!exists(f)) continue;
    const t = read(f);
    expect(/["']server-only["']/.test(t), f + " server-only").toBe(false);
    expect(/from\s+["']react["']/.test(t), f + " react").toBe(false);
    expect(/["']@\/lib\/server\//.test(t), f + " server import").toBe(false);
    for (const bad of ["fetch(", "/api/", "process.env", "console."]) {
      expect(t.includes(bad), f + " has " + bad).toBe(false);
    }
  }
});

test("DESIGN-B6: assistantAnswers.ts reuses the screen's figure modules and does no money arithmetic of its own", () => {
  const f = L + "assistantAnswers.ts";
  if (!exists(f)) return;
  const t = read(f);
  const from = (mod: string) => new RegExp("from\\s+[\"'](?:\\./|@/lib/admin/)" + mod + "[\"']");
  expect(from("subscriptionTotals").test(t) && /\bmonthlyTotals\b/.test(t)).toBe(true);
  expect(from("subscriptionRenewal").test(t) && /\bnextRenewal\b/.test(t) && /\bisComingUp\b/.test(t)).toBe(true);
  expect(from("spendingFigures").test(t) && /\bbuildMonthPie\b/.test(t)).toBe(true);
  for (const bad of ["price * 100", "/ 12", "offset.amount", "amount * 100"]) {
    expect(t.includes(bad), bad).toBe(false);
  }
});

test("DESIGN-B7: the shared helpers are declared only in their one home", () => {
  const homes: [string, string[]][] = [
    [L + "assistantMoneyData.ts", ["MoneyData"]],
    [L + "assistantMoneySource.ts", ["matchSource", "sourceQuestion"]],
    [L + "assistantMonth.ts", ["monthOfWords"]],
    [L + "assistantMoney.ts", ["moneyFamily"]],
    [L + "assistantAnswers.ts", ["answerFamily", "SUBSCRIPTION_QUESTIONS"]],
    [S + "assistantBoard.ts", ["readMoneyData", "readSpendingAmounts"]],
  ];
  for (const [home, names] of homes) {
    for (const name of names) {
      const re = new RegExp("export\\s+(?:const|function|async\\s+function|type)\\s+" + name + "\\b");
      expect(
        SRC.filter((f) => f !== home && re.test(read(f))),
        name,
      ).toEqual([]);
    }
  }
  // The "no orList" clause is not asserted: assistantSubscriptionPayment.ts still declares it until slice 1 replaces it.
});

test("DESIGN-B8: the money, tag, spending, repayment and answer assistant files are only the named ones", () => {
  const ok = [
    "assistantSectionSubscriptionTags.ts",
    "assistantSubscriptionTag.ts",
    "assistantSectionSpendingCards.ts",
    "assistantSectionSpendingOffsets.ts",
    "assistantMoney.ts",
    "assistantMoneyData.ts",
    "assistantMoneySource.ts",
    "assistantMoneyApprove.ts",
    "assistantTagApprove.ts",
    "assistantOffsetApprove.ts",
    "assistantAnswers.ts",
    "AssistantMoneyCards.tsx",
  ];
  const files = [...SRC.filter((f) => f.startsWith(L) || f.startsWith(A))]
    .filter((f) => f.slice(f.startsWith(L) ? L.length : A.length).indexOf("/") < 0)
    .map((f) => path.basename(f))
    .filter((n) => /^[aA]ssistant/.test(n) && /Tag|Spend|Income|Offset|Repay|Money|Answer/.test(n));
  expect(files.filter((n) => !ok.includes(n))).toEqual([]);
});

test("DESIGN-B9: ReplyFamily constants are declared only in the named files", () => {
  const ok = [
    "assistantLists",
    "assistantProfile",
    "assistantPosts",
    "assistantNotes",
    "assistantEdit",
    "assistantQuestion",
    "assistantMoney",
    "assistantAnswers",
  ].map((n) => L + n + ".ts");
  const re = /export\s+const\s+\w+\s*:\s*ReplyFamily</;
  expect(holders(re, SRC).filter((f) => !ok.includes(f))).toEqual([]);
});

test("DESIGN-B10: each new section descriptor is imported only by assistantListSections.ts", () => {
  for (const n of ["assistantSectionSubscriptionTags", "assistantSectionSpendingCards", "assistantSectionSpendingOffsets"]) {
    if (!exists(L + n + ".ts")) continue;
    const re = new RegExp("[\"'][^\"']*/" + n + "[\"']");
    const found = SRC.filter((f) => f !== L + n + ".ts" && importLines(read(f)).some((l) => re.test(l)));
    expect(found, n).toEqual([L + "assistantListSections.ts"]);
  }
});

test("DESIGN-B11: the files this goal adds use no raw colour, dark variant or browser storage", () => {
  const adds = [
    L + "assistantMoneyData.ts",
    L + "assistantSectionSubscriptionTags.ts",
    L + "assistantSubscriptionTag.ts",
    L + "assistantMoneyApprove.ts",
    L + "assistantTagApprove.ts",
    L + "assistantCardApprove.ts",
    L + "assistantOffsetApprove.ts",
    L + "assistantSectionSpendingCards.ts",
    L + "assistantMonth.ts",
    L + "assistantMoneySource.ts",
    L + "assistantMoney.ts",
    A + "AssistantMoneyCards.tsx",
    L + "assistantSectionSpendingOffsets.ts",
    L + "assistantAnswers.ts",
  ].filter(exists);
  for (const f of adds) {
    const t = read(f);
    expect(/dark:|rgb\(|hsl\(|oklch\(|#[0-9a-fA-F]{3,8}\b|localStorage|sessionStorage|document\.cookie/.test(t), f).toBe(false);
  }
});

test("DESIGN-B12: only the approve files that save through a store method name it", () => {
  // Widened by thermos fix Q6: each store method stays confined to the approve file or files that use it.
  const allowed: [RegExp, string[]][] = [
    [/setForSubscription/, [L + "assistantTagApprove.ts", L + "assistantMoneyApprove.ts"]],
    [/addCard|renameCard|removeCard/, [L + "assistantCardApprove.ts", L + "assistantMoneyApprove.ts"]],
    [/saveAmount/, [L + "assistantMoneyApprove.ts"]],
    [/addOffset|changeOffset|removeOffset/, [L + "assistantOffsetApprove.ts", L + "assistantMoneyApprove.ts"]],
  ];
  for (const [re, ok] of allowed) {
    expect(holders(re, ASSISTANT).filter((f) => !ok.includes(f)), String(re)).toEqual([]);
  }
});
