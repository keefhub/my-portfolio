"use client";

import { PROFILE_ASSISTANT_MESSAGES as MESSAGES } from "@/lib/admin/assistantProfile";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import { approveProfileEdit } from "@/lib/admin/assistantProfileApprove";
import { NONE_TEXT } from "@/lib/admin/list";
import type { ProfileContent } from "@/lib/admin/profile";
import { Buttons, Card, Changed, Field, Settled, changeOutcome, useApprovalCard } from "./AssistantCardParts";
import type { CardContext } from "./AssistantCardParts";

function textOrNone(value: string): string {
  return value === "" ? NONE_TEXT : value;
}

function rowsOf(content: ProfileContent): { label: string; value: string; pre?: boolean }[] {
  return [
    { label: "Name", value: textOrNone(content.name) },
    { label: "Headline", value: textOrNone(content.headline) },
    { label: "About", value: textOrNone(content.about.join("\n\n")), pre: true },
    { label: "Email", value: textOrNone(content.email) },
    { label: "Resume link", value: textOrNone(content.resumeLink) },
    {
      label: "Social links",
      value: textOrNone(content.socialLinks.map((link) => `${link.label}: ${link.url}`).join("; ")),
    },
  ];
}

export function ProfileCard(props: CardContext & { edit: ProfileEditProposal }): React.JSX.Element {
  const { edit, ...context } = props;
  const card = useApprovalCard(context);
  const before = rowsOf(edit.before);
  const after = rowsOf(edit.after);

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await approveProfileEdit(edit);
      return changeOutcome(result, "saved", {
        done: MESSAGES.saved,
        changed: MESSAGES.changed,
        gone: MESSAGES.gone,
        failed: MESSAGES.notSaved,
      });
    });

  return (
    <Card label="Proposed profile change" title="Change to the profile">
      {before.map((row, index) => (
        <Field key={row.label} name={row.label}>
          <Changed before={row.value} after={after[index].value} style="wrap" />
        </Field>
      ))}
      <Settled state={card.state} />
      <Buttons disabled={card.disabled} onFirst={() => void approve()} onSecond={() => card.settle("rejected", MESSAGES.rejected)} />
    </Card>
  );
}
