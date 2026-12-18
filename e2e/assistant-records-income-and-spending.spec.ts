import { expect, test } from "@playwright/test";

type Loose = Record<string, (...args: unknown[]) => unknown>;
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const TODAY = "2026-12-12";

test("E2E-01: monthOfWords, monthWordTyped and monthText read and show months", async () => {
  const m = await load("assistantMonth");
  const of = (value: string, today = TODAY) => m.monthOfWords(value, today);
  expect(of("November")).toBe("2026-11");
  expect(of("nov")).toBe("2026-11");
  expect(of("december")).toBe("2026-12");
  expect(of("January")).toBe("2026-01");
  expect(of("11")).toBe("2026-11");
  expect(of("2026-03")).toBe("2026-03");
  expect(of("March 2025")).toBe("2025-03");
  expect(of("November 1999")).toBe("1999-11");
  expect(of("Smarch")).toBeNull();
  expect(of("13")).toBeNull();
  expect(of("")).toBeNull();
  expect(of("December", "2026-01-05")).toBe("2025-12");
  expect(m.monthText("2026-11")).toBe("November 2026");
  expect(m.monthText("1999-12")).toBe("December 1999");
  expect(m.monthWordTyped("November", "Visa spent 420 in November")).toBe(true);
  expect(m.monthWordTyped("November", "Visa spent 420")).toBe(false);
  expect(m.monthWordTyped("nov", "spent in Nov")).toBe(true);
});

test("E2E-02: matchSource finds a card or Cash and sourceQuestion names them", async () => {
  const s = await load("assistantMoneySource");
  const cards = [
    { id: "c1", name: "Visa", currency: "SGD" },
    { id: "c2", name: "Amex", currency: "USD" },
    { id: "c3", name: "Visa Debit", currency: "SGD" },
  ];
  const match = (typed: string) => s.matchSource(typed, cards) as { kind: string; item?: unknown; labels?: string[] };
  expect(match("amex")).toMatchObject({ kind: "one", item: { source: "c2", label: "Amex", currency: "USD" } });
  expect(match("Visa")).toMatchObject({ kind: "one", item: { source: "c1", label: "Visa", currency: "SGD" } });
  expect(match("debit")).toMatchObject({ kind: "one", item: { source: "c3" } });
  expect(match("cash")).toMatchObject({ kind: "one", item: { source: "cash", label: "Cash", currency: null } });
  expect(match("Mastercard").kind).toBe("none");
  expect(match("").kind).toBe("none");
  const many = match("a");
  expect(many.kind).toBe("many");
  expect(many.labels).toEqual(["Visa", "Amex", "Visa Debit", "Cash"]);
  expect(s.sourceQuestion("spending amount", null, cards)).toBe("What is the card (Visa, Amex, Visa Debit or Cash) of this spending amount?");
  expect(s.sourceQuestion("spending amount", null, [])).toBe("What is the card (Cash) of this spending amount?");
});
