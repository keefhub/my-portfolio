"use client";

import { approveSubscriptionAdd, approveSubscriptionEdit, confirmSubscriptionDelete } from "@/lib/admin/assistantSubscriptionApprove";
import { SUBSCRIPTION_ASSISTANT_MESSAGES as MESSAGES, subscriptionRows } from "@/lib/admin/assistantSubscriptions";
import type { SubscriptionReply } from "@/lib/admin/assistantSubscriptions";
import { subscriptionDeleteQuestion } from "@/lib/admin/subscriptions";
import { Buttons, Card, Changed, ConfirmDelete, Field, Line, Problem, Rows, Settled, changeOutcome, useApprovalCard } from "./AssistantCardParts";
import type { CardContext } from "./AssistantCardParts";

type Reply = Extract<SubscriptionReply, { kind: "sub-add" | "sub-edit" | "sub-delete" }>;
type Props<K extends Reply["kind"] = Reply["kind"]> = CardContext & { reply: Extract<Reply, { kind: K }> };

function AddCard(props: Props<"sub-add">): React.JSX.Element {
  const { reply, ...context } = props;
  const { content, problems, duplicate } = reply.proposal;
  const card = useApprovalCard(context);
  const name = content.name.trim();

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await approveSubscriptionAdd(content);
      return result.ok ? { state: "saved", say: MESSAGES.added } : { say: MESSAGES.notSaved };
    });

  return (
    <Card label="Proposed subscription" title={name === "" ? "Add a subscription" : `Add the subscription "${name}"`}>
      {subscriptionRows(content).map((row) => (
        <Field key={row.key} name={row.label}>
          <Line text={row.value} />
          <Problem message={problems[row.key]} />
        </Field>
      ))}
      {duplicate && <Line text={MESSAGES.duplicate(name)} />}
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        approveOff={Object.keys(problems).length > 0}
        onFirst={() => void approve()}
        onSecond={() => card.settle("rejected", MESSAGES.rejected)}
      />
    </Card>
  );
}

function EditCard(props: Props<"sub-edit">): React.JSX.Element {
  const { reply, ...context } = props;
  const { edit } = reply;
  const card = useApprovalCard(context);
  const before = subscriptionRows(edit.before);
  const after = subscriptionRows(edit.after);
  const { problems } = edit;

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await approveSubscriptionEdit(edit);
      return changeOutcome(result, "saved", {
        done: MESSAGES.saved,
        changed: MESSAGES.changed,
        gone: MESSAGES.gone(edit.before.name),
        failed: MESSAGES.notSaved,
      });
    });

  return (
    <Card label="Proposed subscription change" title={`Change to the subscription "${edit.before.name}"`}>
      {before.map((row, index) => {
        const next = after[index];
        return (
          <Field key={row.key} name={row.label}>
            <Changed
              before={row.value}
              after={next.value}
              changed={row.value !== next.value || problems[row.key] !== undefined}
              problem={problems[row.key]}
            />
          </Field>
        );
      })}
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        approveOff={Object.keys(problems).length > 0}
        onFirst={() => void approve()}
        onSecond={() => card.settle("rejected", MESSAGES.rejected)}
      />
    </Card>
  );
}

function DeleteCard(props: Props<"sub-delete">): React.JSX.Element {
  const { reply, ...context } = props;
  const { deletion } = reply;
  const name = deletion.before.name;
  const card = useApprovalCard(context);
  const rows = subscriptionRows(deletion.before).filter((row) => row.key !== "month" || deletion.before.month !== null);

  const confirm = (): Promise<void> =>
    card.approve(async () => {
      const result = await confirmSubscriptionDelete(deletion);
      return changeOutcome(result, "deleted", {
        done: MESSAGES.deleted,
        changed: MESSAGES.changedDelete,
        gone: MESSAGES.goneDelete(name),
        failed: MESSAGES.notDeleted,
      });
    });

  return (
    <Card label="Proposed subscription deletion" title={`Delete the subscription "${name}"`}>
      <Rows rows={rows} />
      {card.state === "confirming" && (
        <ConfirmDelete
          question={subscriptionDeleteQuestion(name)}
          busy={context.busy}
          onConfirm={() => void confirm()}
          onCancel={() => card.settle("cancelled", MESSAGES.cancelled)}
        />
      )}
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        onFirst={() => card.settle("confirming")}
        onSecond={() => card.settle("rejected", MESSAGES.rejectedDelete)}
      />
    </Card>
  );
}

export function SubscriptionCard(props: Props): React.JSX.Element {
  const { reply, ...rest } = props;
  if (reply.kind === "sub-add") return <AddCard {...rest} reply={reply} />;
  if (reply.kind === "sub-edit") return <EditCard {...rest} reply={reply} />;
  return <DeleteCard {...rest} reply={reply} />;
}
