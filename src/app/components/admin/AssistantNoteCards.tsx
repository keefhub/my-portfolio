"use client";

import { approveNoteAdd, approveNoteEdit, confirmNoteDelete, setUpNoteSearching } from "@/lib/admin/assistantNoteApprove";
import { NOTE_ASSISTANT_MESSAGES as MESSAGES, needsSearchSetUp } from "@/lib/admin/assistantNotes";
import type { NoteReply } from "@/lib/admin/assistantNotes";
import { deleteTopicQuestion } from "@/lib/admin/noteTopics";
import { Changed, Field, Line, changeOutcome, markOf } from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";
import styles from "./panel.module.css";

type Reply<K extends "note-add" | "note-edit" | "note-delete"> = Extract<NoteReply, { kind: K }>;

export function noteAddSpec(reply: Reply<"note-add">): ChangeCardSpec {
  const { content, duplicate, mainTopic, placement } = reply.proposal;
  return {
    label: "Proposed note",
    title: `Add the note "${content.title}" under "${content.course}"`,
    note: reply.proposal.note,
    approveOff: placement !== undefined,
    body: (
      <>
        <Field name="Title">
          <Line
            text={content.title}
            style="wrap"
            suggested={reply.proposal.suggested?.includes("title")}
            worked={markOf(reply.marks, "title")}
          />
        </Field>
        {mainTopic !== undefined && (
          <Field name="Main topic">
            <Line text={mainTopic.title} style="wrap" />
          </Field>
        )}
        <Field name="Course">
          <Line text={content.course} style="wrap" worked={markOf(reply.marks, "course")} />
        </Field>
        <Field name="Text">
          <Line
            text={content.text}
            style="scroll"
            suggested={reply.proposal.suggested?.includes("text")}
            worked={markOf(reply.marks, "text")}
          />
        </Field>
        {duplicate && <Line text={MESSAGES.duplicate(content.title, content.course)} />}
        {placement !== undefined && <Line text={MESSAGES.placement[placement]} />}
      </>
    ),
    declined: { state: "rejected", say: MESSAGES.rejected },
    // "Saved" lands before the search set-up is awaited, so this one applies its first outcome itself.
    approve: async (apply) => {
      const result = await approveNoteAdd(content, undefined, { mainTopic });
      if (!result.ok) return { say: result.kind === "parent-gone" ? MESSAGES.parentGone : MESSAGES.notSaved };
      apply({ state: "saved", say: MESSAGES.saved });
      if ((await setUpNoteSearching(result.id)) === "not-yet") apply({ say: MESSAGES.notSearchable });
    },
  };
}

export function noteEditSpec(reply: Reply<"note-edit">): ChangeCardSpec {
  const { edit } = reply;
  const { before, after, move, placement } = edit;
  return {
    label: "Proposed note change",
    title: `Change to the note "${before.title}" under "${before.course}"`,
    note: edit.note,
    approveOff: placement !== undefined,
    body: (
      <>
        <Field name="Title">
          <Changed before={before.title} after={after.title} style="wrap" worked={markOf(reply.marks, "title")} />
        </Field>
        <Field name="Course">
          <Changed before={before.course} after={after.course} style="wrap" worked={markOf(reply.marks, "course")} />
        </Field>
        {move !== undefined && (
          <Field name="Main topic">
            <Changed before={move.before?.title ?? MESSAGES.noMainTopicShown} after={move.after.title} style="wrap" />
          </Field>
        )}
        <Field name="Text">
          {before.text === after.text ? (
            <Line text={`Unchanged: ${before.text}`} style="scroll" />
          ) : (
            <div className={styles.assistantNoteCompare}>
              <Line text={`Before: ${before.text}`} style="scroll" />
              <Line text={`After: ${after.text}`} style="scroll" worked={markOf(reply.marks, "text")} />
            </div>
          )}
        </Field>
        {placement !== undefined && <Line text={MESSAGES.placement[placement]} />}
      </>
    ),
    declined: { state: "rejected", say: MESSAGES.rejected },
    approve: async (apply) => {
      const result = await approveNoteEdit(edit);
      if (!result.ok && result.kind === "parent-gone") {
        apply({ say: MESSAGES.parentGone });
        return;
      }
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
        <Line text={deleteTopicQuestion(before.title, deletion.subTopics ?? 0)} />
      </>
    ),
    labels: { first: "Delete", second: "Cancel" },
    // A main topic with sub topics asks first, naming how many go with it; a single note deletes as before.
    ...((deletion.subTopics ?? 0) > 0 && {
      confirm: { question: deleteTopicQuestion(before.title, deletion.subTopics ?? 0), cancelSay: MESSAGES.cancelled },
    }),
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
