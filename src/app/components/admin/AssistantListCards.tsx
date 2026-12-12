"use client";

import { approveListAdd, approveListEdit, confirmListDelete } from "@/lib/admin/assistantListApprove";
import { changedRowKeys, sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import { LIST_MESSAGES } from "@/lib/admin/assistantLists";
import type { ListAddReply, ListDeleteReply, ListEditReply } from "@/lib/admin/assistantLists";
import { Buttons, Card, Changed, ConfirmDelete, Field, Line, Problem, Rows, Settled, changeOutcome, useApprovalCard } from "./AssistantCardParts";
import type { CardContext } from "./AssistantCardParts";

type Props<R> = CardContext & { reply: R };

function addTitle(section: ListSection, content: SectionContent): string {
  const { noun, article, name, label } = sectionOf(section);
  if (name(content).trim() === "") return `Add ${article} ${noun}`;
  return `Add the ${noun} "${label(content)}"`;
}

function Duplicates(props: { lines: readonly string[] }): React.JSX.Element {
  return (
    <>
      {props.lines.map((line, index) => (
        <Line key={index} text={line} />
      ))}
    </>
  );
}

function AddCard(props: Props<ListAddReply>): React.JSX.Element {
  const { reply, ...context } = props;
  const { section } = reply;
  const { content, problems, duplicates } = reply.proposal;
  const messages = LIST_MESSAGES(section);
  const { noun, rows } = sectionOf(section);
  const card = useApprovalCard(context);

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await approveListAdd(section, content);
      return result.ok ? { state: "saved", say: messages.added } : { say: messages.notSaved };
    });

  return (
    <Card label={`Proposed ${noun}`} title={addTitle(section, content)}>
      {rows(content).map((row) => (
        <Field key={row.key} name={row.label}>
          <Line text={row.value} />
          <Problem message={problems[row.key]} />
        </Field>
      ))}
      <Duplicates lines={duplicates} />
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        approveOff={Object.keys(problems).length > 0}
        onFirst={() => void approve()}
        onSecond={() => card.settle("rejected", messages.rejected)}
      />
    </Card>
  );
}

function EditCard(props: Props<ListEditReply>): React.JSX.Element {
  const { reply, ...context } = props;
  const { section, edit } = reply;
  const messages = LIST_MESSAGES(section);
  const { noun, rows, label, rules } = sectionOf(section);
  const card = useApprovalCard(context);
  const before = rows(edit.before);
  const after = rows(edit.after);
  const changedKeys = changedRowKeys(section, edit.before, edit.after);
  const { problems } = edit;

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await approveListEdit(section, edit);
      return changeOutcome(result, "saved", {
        done: messages.saved,
        changed: messages.changed,
        gone: messages.gone(label(edit.before)),
        failed: messages.notSaved,
      });
    });

  return (
    <Card label={`Proposed ${noun} change`} title={`Change to the ${noun} "${label(edit.before)}"`}>
      {before.map((row, index) => {
        const next = after[index];
        return (
          <Field key={row.key} name={row.label}>
            <Changed before={row.value} after={next.value} changed={changedKeys.includes(row.key) || (rules.problemMarksChanged === true && problems[row.key] !== undefined)} problem={problems[row.key]} />
          </Field>
        );
      })}
      <Duplicates lines={edit.duplicates} />
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        approveOff={Object.keys(problems).length > 0}
        onFirst={() => void approve()}
        onSecond={() => card.settle("rejected", messages.rejected)}
      />
    </Card>
  );
}

function DeleteCard(props: Props<ListDeleteReply>): React.JSX.Element {
  const { reply, ...context } = props;
  const { section, deletion } = reply;
  const messages = LIST_MESSAGES(section);
  const { noun, deletionRows, label: labelOf } = sectionOf(section);
  const label = labelOf(deletion.before);
  const card = useApprovalCard(context);

  const confirm = (): Promise<void> =>
    card.approve(async () => {
      const result = await confirmListDelete(section, deletion);
      return changeOutcome(result, "deleted", {
        done: messages.deleted,
        changed: messages.changedDelete,
        gone: messages.goneDelete(label),
        failed: messages.notDeleted,
      });
    });

  return (
    <Card label={`Proposed ${noun} deletion`} title={`Delete the ${noun} "${label}"`}>
      <Rows rows={deletionRows(deletion.before)} />
      {card.state === "confirming" && (
        <ConfirmDelete
          question={messages.confirm(label)}
          busy={context.busy}
          onConfirm={() => void confirm()}
          onCancel={() => card.settle("cancelled", messages.cancelled)}
        />
      )}
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        onFirst={() => card.settle("confirming")}
        onSecond={() => card.settle("rejected", messages.rejectedDelete)}
      />
    </Card>
  );
}

export function ListCard(props: Props<ListAddReply | ListEditReply | ListDeleteReply>): React.JSX.Element {
  const { reply, ...rest } = props;
  if (reply.kind === "list-add") return <AddCard {...rest} reply={reply} />;
  if (reply.kind === "list-edit") return <EditCard {...rest} reply={reply} />;
  return <DeleteCard {...rest} reply={reply} />;
}
