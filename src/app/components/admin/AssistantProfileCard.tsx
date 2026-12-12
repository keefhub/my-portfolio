"use client";

import { useState } from "react";
import { PROFILE_ASSISTANT_MESSAGES as MESSAGES } from "@/lib/admin/assistantProfile";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import { approveProfileEdit } from "@/lib/admin/assistantProfileApprove";
import { NONE_TEXT } from "@/lib/admin/list";
import type { ProfileContent } from "@/lib/admin/profile";
import type { useLockedAction } from "./useLockedAction";
import styles from "./panel.module.css";

type CardState = "pending" | "saved" | "rejected" | "stale";

const STATE_TEXT: Record<Exclude<CardState, "pending">, string> = {
  saved: "Saved",
  rejected: "Rejected",
  stale: "Out of date",
};

type Props = {
  edit: ProfileEditProposal;
  busy: boolean;
  run: ReturnType<typeof useLockedAction>["run"];
  say(text: string): void;
};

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

export function ProfileCard(props: Props): React.JSX.Element {
  const { edit, busy, run, say } = props;
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";
  const before = rowsOf(edit.before);
  const after = rowsOf(edit.after);
  const wrap = { whiteSpace: "pre-wrap" as const, overflowWrap: "anywhere" as const };

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approveProfileEdit(edit);
      if (result.ok) {
        setState("saved");
        say(MESSAGES.saved);
      } else if (result.kind === "changed") {
        setState("stale");
        say(MESSAGES.changed);
      } else if (result.kind === "gone") {
        setState("stale");
        say(MESSAGES.gone);
      } else {
        say(MESSAGES.notSaved);
      }
    });

  return (
    <div role="group" aria-label="Proposed profile change" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>Change to the profile</p>
      {before.map((row, index) => {
        const next = after[index];
        const changed = row.value !== next.value;
        return (
          <div key={row.label} role="group" aria-label={row.label} className={styles.assistantCertField}>
            {changed ? (
              <>
                <p className={styles.assistantFieldLine} style={wrap}>{`Before: ${row.value}`}</p>
                <p className={styles.assistantFieldLine} style={wrap}>{`After: ${next.value}`}</p>
              </>
            ) : (
              <p className={styles.assistantFieldLine} style={wrap}>{`Unchanged: ${row.value}`}</p>
            )}
          </div>
        );
      })}
      {settled && <p className={styles.text}>{STATE_TEXT[state as keyof typeof STATE_TEXT]}</p>}
      <div className={styles.assistantActions}>
        <button type="button" className={styles.cardButton} disabled={busy || settled} onClick={() => void approve()}>
          Approve
        </button>
        <button
          type="button"
          className={styles.cardButton}
          disabled={busy || settled}
          onClick={() => {
            setState("rejected");
            say(MESSAGES.rejected);
          }}
        >
          Reject
        </button>
      </div>
    </div>
  );
}
