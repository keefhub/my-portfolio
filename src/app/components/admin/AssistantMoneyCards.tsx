"use client";

import { MONEY_MESSAGES as MESSAGES } from "@/lib/admin/assistantMoney";
import type { IncomeEditProposal } from "@/lib/admin/assistantMoney";
import { approveIncome } from "@/lib/admin/assistantMoneyApprove";
import { amountText } from "@/lib/admin/subscriptions";
import { Changed, Field, Line, Problem, changeOutcome } from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";

// The money amount as the card shows it: whole cents when the value passes its check, as typed when it does not.
function shownAmount(currency: string, amount: number, problem: string | undefined): string {
  return problem === undefined ? amountText(currency, Math.round(amount * 100)) : `${currency} ${amount}`;
}

export function incomeSetSpec(edit: IncomeEditProposal): ChangeCardSpec {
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
          <Changed before={beforeText} after={afterText} changed={before === null || before.amount !== after.amount || before.currency !== after.currency} />
          <Problem message={problems.amount} />
        </Field>
        <Field name="Currency">
          <Line text={after.currency} suggested={edit.suggested?.includes("currency") === true} />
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
