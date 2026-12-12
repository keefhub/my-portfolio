import { expect, test } from "@playwright/test";
import * as reminder from "../src/lib/admin/dailyReminder";
import type { DueItem, ReminderPayload } from "../src/lib/admin/dailyReminder";
import type { Subscription } from "../src/lib/admin/subscriptions";

type RenewalItem = { name: string; inDays: 0 | 3 };
// The two renewal exports do not exist before the Change; a namespace import keeps the file type-checking until they do.
const { payloadOf } = reminder;
const { renewalsDueOf, reminderPayloadOf } = reminder as unknown as {
  renewalsDueOf: (subscriptions: readonly Subscription[], today: string) => RenewalItem[];
  reminderPayloadOf: (items: readonly DueItem[], renewals: readonly RenewalItem[]) => ReminderPayload | null;
};

test.describe.configure({ mode: "default" });

const BOARD_URL = "/bright-warm-greenhouse/";

function sub(id: string, name: string, period: "monthly" | "yearly", day: number, month: number | null = null): Subscription {
  return { id, name, price: 15.99, currency: "SGD", period, day, month };
}

test("E2E-12: the renewal rule and the combined notification text", () => {
  const netflix = [sub("s1", "Netflix", "monthly", 15)];
  expect(renewalsDueOf(netflix, "2026-03-12")).toEqual([{ name: "Netflix", inDays: 3 }]);
  expect(renewalsDueOf(netflix, "2026-03-15")).toEqual([{ name: "Netflix", inDays: 0 }]);
  expect(renewalsDueOf(netflix, "2026-03-13")).toEqual([]);
  expect(renewalsDueOf(netflix, "2026-03-16")).toEqual([]);

  expect(
    renewalsDueOf([sub("b", "Bravo", "monthly", 15), sub("a1", "Alpha", "monthly", 12), sub("a2", "Alpha", "monthly", 12)], "2026-03-12"),
  ).toEqual([
    { name: "Alpha", inDays: 0 },
    { name: "Alpha", inDays: 0 },
    { name: "Bravo", inDays: 3 },
  ]);

  expect(renewalsDueOf([sub("d", "Domain", "yearly", 29, 2)], "2027-02-25")).toEqual([{ name: "Domain", inDays: 3 }]);

  const payloads: Array<{ title: string; body: string; url: string } | null> = [];

  const none = reminderPayloadOf([], []);
  expect(none).toBeNull();
  payloads.push(none);

  const hosting = [{ title: "Pay hosting", dueDate: "2026-03-10" }];
  const tasksOnly = reminderPayloadOf(hosting, []);
  expect(tasksOnly).toEqual(payloadOf(hosting));
  expect(tasksOnly).toEqual({ title: "1 task overdue or due today", body: "Pay hosting (due 10 Mar 2026)", url: BOARD_URL });
  payloads.push(tasksOnly);

  const long = reminderPayloadOf([], [{ name: "x".repeat(70), inDays: 0 }]);
  expect(long?.body).toBe("x".repeat(59) + "… renews today");
  payloads.push(long);

  const seven = Array.from({ length: 7 }, (_, i) => ({ title: "T" + (i + 1), dueDate: "2026-03-10" }));
  const both = reminderPayloadOf(seven, [{ name: "Gym", inDays: 0 }]);
  expect(both).toEqual({
    title: "7 tasks overdue or due today and 1 subscription renewing",
    body: [
      "T1 (due 10 Mar 2026)",
      "T2 (due 10 Mar 2026)",
      "T3 (due 10 Mar 2026)",
      "T4 (due 10 Mar 2026)",
      "T5 (due 10 Mar 2026)",
      "and 2 more are due",
      "Gym renews today",
    ].join("\n"),
    url: BOARD_URL,
  });
  payloads.push(both);

  for (const p of payloads) {
    if (p !== null) expect(Object.keys(p)).toEqual(["title", "body", "url"]);
  }
});
