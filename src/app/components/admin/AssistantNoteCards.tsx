"use client";

import { approveNoteAdd, approveNoteEdit, confirmNoteDelete, setUpNoteSearching } from "@/lib/admin/assistantNoteApprove";
import { NOTE_ASSISTANT_MESSAGES as MESSAGES, needsSearchSetUp } from "@/lib/admin/assistantNotes";
import type { NoteReply } from "@/lib/admin/assistantNotes";
import { deleteQuestion } from "@/lib/admin/list";
import { Changed, Field, Line, changeOutcome } from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";
import styles from "./panel.module.css";

type Reply<K extends "note-add" | "note-edit" | "note-delete"> = Extract<NoteReply, { kind: K }>;

export function noteAddSpec(reply: Reply<"note-add">): ChangeCardSpec {
  const { content, duplicate } = reply.proposal;
  return {
    label: "Proposed note",
    title: `Add the note "${content.title}" under "${content.course}"`,
    note: reply.proposal.note,
    body: (
      <>
        <Field name="Title">
          <Line text={content.title} style="wrap" suggested={reply.proposal.suggested?.includes("title")} />
        </Field>
        <Field name="Course">
          <Line text={content.course} style="wrap" />
        </Field>
        <Field name="Text">
          <Line text={content.text} style="scroll" suggested={reply.proposal.suggested?.includes("text")} />
        </Field>
        {duplicate && <Line text={MESSAGES.duplicate(content.title, content.course)} />}
      </>
    ),
    declined: { state: "rejected", say: MESSAGES.rejected },
    // "Saved" lands before the search set-up is awaited, so this one applies its first outcome itself.
    approve: async (apply) => {
      const result = await approveNoteAdd(content);
      if (!result.ok) return { say: MESSAGES.notSaved };
      apply({ state: "saved", say: MESSAGES.saved });
      if ((await setUpNoteSearching(result.id)) === "not-yet") apply({ say: MESSAGES.notSearchable });
    },
  };
}

export function noteEditSpec(reply: Reply<"note-edit">): ChangeCardSpec {
  const { edit } = reply;
  const { before, after } = edit;
  return {
    label: "Proposed note change",
    title: `Change to the note "${before.title}" under "${before.course}"`,
    note: edit.note,
    body: (
      <>
        <Field name="Title">
          <Changed before={before.title} after={after.title} style="wrap" />
        </Field>
        <Field name="Course">
          <Changed before={before.course} after={after.course} style="wrap" />
        </Field>
        <Field name="Text">
          {before.text === after.text ? (
            <Line text={`Unchanged: ${before.text}`} style="scroll" />
          ) : (
            <div className={styles.assistantNoteCompare}>
              <Line text={`Before: ${before.text}`} style="scroll" />
              <Line text={`After: ${after.text}`} style="scroll" />
            </div>
          )}
        </Field>
      </>
    ),
    declined: { state: "rejected", say: MESSAGES.rejected },
    approve: async (apply) => {
      const result = await approveNoteEdit(edit);
      apply(
        changeOutcome(result, "saved", {
          done: MESSAGES.saved,
          changed: MESSAGES.changed,
          gone: MESSAGES.gone,
          failed: MESSAGES.notSaved,
        }),
      );
      if (result.ok && needsSearchSetUp(before, after) && (await setUpNoteSearching(edit.entryId)) === "not-yet") {
        apply({ say: MESSAGES.notSearchable });
      }
    },
  };
}

export function noteDeleteSpec(reply: Reply<"note-delete">): ChangeCardSpec {
  const { deletion } = reply;
  const { before } = deletion;
  return {
    label: "Proposed note deletion",
    title: `Delete the note "${before.title}" under "${before.course}"`,
    body: (
      <>
        <Field name="Title">
          <Line text={before.title} style="wrap" />
        </Field>
        <Field name="Course">
          <Line text={before.course} style="wrap" />
        </Field>
        <Line text={deleteQuestion(before.title)} />
      </>
    ),
    labels: { first: "Delete", second: "Cancel" },
    declined: { state: "cancelled", say: MESSAGES.cancelled },
    approve: async () =>
      changeOutcome(await confirmNoteDelete(deletion), "deleted", {
        done: MESSAGES.deleted,
        changed: MESSAGES.changedDelete,
        gone: MESSAGES.goneDelete,
        failed: MESSAGES.notDeleted,
      }),
  };
}
