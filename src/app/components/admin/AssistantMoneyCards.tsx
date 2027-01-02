"use client";

import { MONEY_MESSAGES as MESSAGES } from "@/lib/admin/assistantMoney";
import type { IncomeEditProposal, SpendEditProposal } from "@/lib/admin/assistantMoney";
import { monthText } from "@/lib/admin/assistantMonth";
import { approveIncome, approveSpending } from "@/lib/admin/assistantMoneyApprove";
import { amountText } from "@/lib/admin/subscriptions";
import type { ReplyMarks } from "@/lib/admin/assistantWorkedOut";
import { Changed, Field, Line, Problem, changeOutcome, markOf } from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";

// The money amount as the card shows it: whole cents when the value passes its check, as typed when it does not.
function shownAmount(currency: string, amount: number, problem: string | undefined): string {
  return problem === undefined ? amountText(currency, Math.round(amount * 100)) : `${currency} ${amount}`;
}

export function incomeSetSpec(edit: IncomeEditProposal, marks?: ReplyMarks): ChangeCardSpec {
  const { before, after, problems } = edit;
  const afterText = shownAmount(after.currency, after.amount, problems.amount);
  const beforeText = before === null ? "Not set" : amountText(before.currency, Math.round(before.amount * 100));
  return {
    label: "Proposed income change",
    title: "Change to the monthly income",
    body: (
      <>
        <Line text="Proposed income change" />
        <Field name="Monthly income">
          <Changed
              before={beforeText}
              after={afterText}
              changed={before === null || before.amount !== after.amount || before.currency !== after.currency}
              worked={markOf(marks, "amount")}
            />
          <Problem message={problems.amount} />
        </Field>
        <Field name="Currency">
          <Line text={after.currency} suggested={edit.suggested?.includes("currency") === true} worked={markOf(marks, "currency")} />
          <Problem message={problems.currency} />
        </Field>
      </>
    ),
    approveOff: problems.amount !== undefined || problems.currency !== undefined,
    declined: { state: "rejected", say: MESSAGES.incomeRejected },
    approve: async () =>
      changeOutcome(await approveIncome({ before, after }), "saved", {
        done: MESSAGES.incomeSaved,
        changed: MESSAGES.incomeChanged,
        gone: MESSAGES.incomeNotSaved,
        failed: MESSAGES.incomeNotSaved,
      }),
  };
}

export function spendSetSpec(edit: SpendEditProposal, marks?: ReplyMarks): ChangeCardSpec {
  const { source, sourceLabel, month, currency, before, after, problems } = edit;
  const afterText = shownAmount(currency, after, problems.amount);
  const beforeText = before === null ? "None recorded" : amountText(currency, Math.round(before * 100));
  return {
    label: "Proposed spending",
    title: `Spending for ${sourceLabel} in ${monthText(month)}`,
    body: (
      <>
        <Line text="Proposed spending" />
        <Field name="Card">
          <Line text={sourceLabel} />
        </Field>
        <Field name="Month">
          <Line text={monthText(month)} suggested={edit.suggested?.includes("month") === true} worked={markOf(marks, "month")} />
          <Problem message={problems.month} />
        </Field>
        <Field name="Amount">
          <Changed
              before={beforeText}
              after={afterText}
              changed={before === null || before !== after}
              worked={[...markOf(marks, "amount"), ...markOf(marks, "currency")]}
            />
          <Problem message={problems.amount} />
        </Field>
      </>
    ),
    approveOff: problems.amount !== undefined || problems.month !== undefined,
    declined: { state: "rejected", say: MESSAGES.incomeRejected },
    approve: async () =>
      changeOutcome(await approveSpending({ source, month, before, after }), "saved", {
        done: MESSAGES.spendingSaved,
        changed: MESSAGES.spendingChanged,
        gone: MESSAGES.cardGone,
        failed: MESSAGES.spendingNotSaved,
      }),
  };
}
