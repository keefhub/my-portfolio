"use client";

import { PROFILE_ASSISTANT_MESSAGES as MESSAGES } from "@/lib/admin/assistantProfile";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import { approveProfileEdit } from "@/lib/admin/assistantProfileApprove";
import { NONE_TEXT } from "@/lib/admin/list";
import type { ReplyMarks } from "@/lib/admin/assistantWorkedOut";
import type { ProfileContent } from "@/lib/admin/profile";
import { Changed, Field, changeOutcome, markOf } from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";

function textOrNone(value: string): string {
  return value === "" ? NONE_TEXT : value;
}

function rowsOf(content: ProfileContent): { key: string; label: string; value: string }[] {
  return [
    { key: "name", label: "Name", value: textOrNone(content.name) },
    { key: "headline", label: "Headline", value: textOrNone(content.headline) },
    { key: "about", label: "About", value: textOrNone(content.about.join("\n\n")) },
    { key: "email", label: "Email", value: textOrNone(content.email) },
    { key: "resumeLink", label: "Resume link", value: textOrNone(content.resumeLink) },
    {
      key: "socialLinks",
      label: "Social links",
      value: textOrNone(
        content.socialLinks
          .map((link) => `${link.label}: ${link.url}`)
          .join("; "),
      ),
    },
  ];
}

export function profileEditSpec(edit: ProfileEditProposal, marks?: ReplyMarks): ChangeCardSpec {
  const before = rowsOf(edit.before);
  const after = rowsOf(edit.after);
  return {
    label: "Proposed profile change",
    title: "Change to the profile",
    note: edit.note,
    body: before.map((row, index) => (
      <Field key={row.label} name={row.label}>
        <Changed
          before={row.value}
          after={after[index].value}
          style="wrap"
          suggested={edit.suggested?.includes(row.key) ?? false}
          worked={markOf(marks, row.key)}
        />
      </Field>
    )),
    declined: { state: "rejected", say: MESSAGES.rejected },
    approve: async () =>
      changeOutcome(await approveProfileEdit(edit), "saved", {
        done: MESSAGES.saved,
        changed: MESSAGES.changed,
        gone: MESSAGES.gone,
        failed: MESSAGES.notSaved,
      }),
  };
}
