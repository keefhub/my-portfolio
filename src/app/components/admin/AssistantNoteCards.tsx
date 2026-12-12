"use client";

import { approveNoteAdd, approveNoteEdit, confirmNoteDelete, setUpNoteSearching } from "@/lib/admin/assistantNoteApprove";
import { NOTE_ASSISTANT_MESSAGES as MESSAGES, needsSearchSetUp } from "@/lib/admin/assistantNotes";
import type { NoteReply } from "@/lib/admin/assistantNotes";
import { deleteQuestion } from "@/lib/admin/list";
import { Buttons, Card, Changed, Field, Line, Settled, changeOutcome, useApprovalCard } from "./AssistantCardParts";
import type { CardContext } from "./AssistantCardParts";

type Reply = Extract<NoteReply, { kind: "note-add" | "note-edit" | "note-delete" }>;

type Props<K extends Reply["kind"] = Reply["kind"]> = CardContext & { reply: Extract<Reply, { kind: K }> };

function AddCard(props: Props<"note-add">): React.JSX.Element {
  const { reply, ...context } = props;
  const { content, duplicate } = reply.proposal;
  const card = useApprovalCard(context);

  const approve = (): Promise<void> =>
    card.approve(async (apply) => {
      const result = await approveNoteAdd(content);
      if (!result.ok) return { say: MESSAGES.notSaved };
      apply({ state: "saved", say: MESSAGES.saved });
      if ((await setUpNoteSearching(result.id)) === "not-yet") apply({ say: MESSAGES.notSearchable });
    });

  return (
    <Card label="Proposed note" title={`Add the note "${content.title}" under "${content.course}"`}>
      <Field name="Title">
        <Line text={content.title} style="wrap" />
      </Field>
      <Field name="Course">
        <Line text={content.course} style="wrap" />
      </Field>
      <Field name="Text">
        <Line text={content.text} style="scroll" />
      </Field>
      {duplicate && <Line text={MESSAGES.duplicate(content.title, content.course)} />}
      <Settled state={card.state} />
      <Buttons disabled={card.disabled} onFirst={() => void approve()} onSecond={() => card.settle("rejected", MESSAGES.rejected)} />
    </Card>
  );
}

function EditCard(props: Props<"note-edit">): React.JSX.Element {
  const { reply, ...context } = props;
  const { edit } = reply;
  const { before, after } = edit;
  const card = useApprovalCard(context);

  const approve = (): Promise<void> =>
    card.approve(async (apply) => {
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
    });

  return (
    <Card label="Proposed note change" title={`Change to the note "${before.title}" under "${before.course}"`}>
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
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(14rem, 1fr))", gap: "0.5rem" }}>
            <Line text={`Before: ${before.text}`} style="scroll" />
            <Line text={`After: ${after.text}`} style="scroll" />
          </div>
        )}
      </Field>
      <Settled state={card.state} />
      <Buttons disabled={card.disabled} onFirst={() => void approve()} onSecond={() => card.settle("rejected", MESSAGES.rejected)} />
    </Card>
  );
}

function DeleteCard(props: Props<"note-delete">): React.JSX.Element {
  const { reply, ...context } = props;
  const { deletion } = reply;
  const { before } = deletion;
  const card = useApprovalCard(context);

  const confirm = (): Promise<void> =>
    card.approve(async () => {
      const result = await confirmNoteDelete(deletion);
      return changeOutcome(result, "deleted", {
        done: MESSAGES.deleted,
        changed: MESSAGES.changedDelete,
        gone: MESSAGES.goneDelete,
        failed: MESSAGES.notDeleted,
      });
    });

  return (
    <Card label="Proposed note deletion" title={`Delete the note "${before.title}" under "${before.course}"`}>
      <Field name="Title">
        <Line text={before.title} style="wrap" />
      </Field>
      <Field name="Course">
        <Line text={before.course} style="wrap" />
      </Field>
      <Line text={deleteQuestion(before.title)} />
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        first="Delete"
        second="Cancel"
        onFirst={() => void confirm()}
        onSecond={() => card.settle("cancelled", MESSAGES.cancelled)}
      />
    </Card>
  );
}

export function NoteCard(props: Props): React.JSX.Element {
  const { reply, ...rest } = props;
  if (reply.kind === "note-add") return <AddCard {...rest} reply={reply} />;
  if (reply.kind === "note-edit") return <EditCard {...rest} reply={reply} />;
  return <DeleteCard {...rest} reply={reply} />;
}
