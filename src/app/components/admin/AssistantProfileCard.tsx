"use client";

import { PROFILE_ASSISTANT_MESSAGES as MESSAGES } from "@/lib/admin/assistantProfile";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import { approveProfileEdit } from "@/lib/admin/assistantProfileApprove";
import { NONE_TEXT } from "@/lib/admin/list";
import type { ProfileContent } from "@/lib/admin/profile";
import { Changed, Field, changeOutcome } from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";

function textOrNone(value: string): string {
  return value === "" ? NONE_TEXT : value;
}

function rowsOf(content: ProfileContent): { label: string; value: string }[] {
  return [
    { label: "Name", value: textOrNone(content.name) },
    { label: "Headline", value: textOrNone(content.headline) },
    { label: "About", value: textOrNone(content.about.join("\n\n")) },
    { label: "Email", value: textOrNone(content.email) },
    { label: "Resume link", value: textOrNone(content.resumeLink) },
    {
      label: "Social links",
      value: textOrNone(
        content.socialLinks
          .map((link) => `${link.label}: ${link.url}`)
          .join("; "),
      ),
    },
  ];
}

export function profileEditSpec(edit: ProfileEditProposal): ChangeCardSpec {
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
          suggested={
            (row.label === "Headline" &&
              edit.suggested?.includes("headline")) ||
            (row.label === "About" && edit.suggested?.includes("about")) ||
            false
          }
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
