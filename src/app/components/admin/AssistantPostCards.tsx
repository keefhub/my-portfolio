"use client";

import { approvePostAdd, approvePostEdit, confirmPostDelete } from "@/lib/admin/assistantPostApprove";
import { POST_ASSISTANT_MESSAGES } from "@/lib/admin/assistantPosts";
import type { PostProblems, PostReply } from "@/lib/admin/assistantPosts";
import { blogPostLabel } from "@/lib/admin/blogposts";
import type { BlogPostContent } from "@/lib/admin/blogposts";
import { NONE_TEXT } from "@/lib/admin/list";
import { Buttons, Card, Changed, Field, Line, Problem, Rows, Settled, changeOutcome, useApprovalCard } from "./AssistantCardParts";
import type { CardContext } from "./AssistantCardParts";

type Reply = Extract<PostReply, { kind: "post-add" | "post-edit" | "post-delete" }>;

type Props<K extends Reply["kind"] = Reply["kind"]> = CardContext & { reply: Extract<Reply, { kind: K }> };

type Row = { key: keyof PostProblems | null; label: string; value: string; pre?: boolean };

function orNone(text: string): string {
  return text.trim() === "" ? NONE_TEXT : text;
}

function addRows(content: BlogPostContent): Row[] {
  return [
    { key: "title", label: "Title", value: orNone(content.title) },
    { key: "slug", label: "Address", value: orNone(content.slug) },
    { key: "excerpt", label: "Excerpt", value: orNone(content.excerpt) },
    { key: null, label: "Tags", value: orNone(content.tags) },
    { key: "date", label: "Date", value: orNone(content.date) },
    { key: null, label: "Cover image", value: orNone(content.coverImage) },
    { key: null, label: "Alt text", value: orNone(content.coverAlt) },
    { key: null, label: "Featured", value: content.featured ? "Yes" : "No" },
    { key: "body", label: "Body", value: orNone(content.body), pre: true },
    { key: null, label: "Status", value: content.status },
  ];
}

function changeRows(content: BlogPostContent): Row[] {
  return [
    { key: "title", label: "Title", value: orNone(content.title) },
    { key: "slug", label: "Address", value: orNone(content.slug) },
    { key: "excerpt", label: "Excerpt", value: orNone(content.excerpt) },
    { key: null, label: "Tags", value: orNone(content.tags) },
    { key: "date", label: "Date", value: orNone(content.date) },
    { key: null, label: "Status", value: content.status },
  ];
}

function AddCard(props: Props<"post-add">): React.JSX.Element {
  const { reply, ...context } = props;
  const { content, problems } = reply.proposal;
  const card = useApprovalCard(context);

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await approvePostAdd(content);
      if (result.ok) return { state: "saved", say: POST_ASSISTANT_MESSAGES.added };
      return { say: result.kind === "taken" ? POST_ASSISTANT_MESSAGES.taken(content.slug) : POST_ASSISTANT_MESSAGES.notSaved };
    });

  return (
    <Card label="Proposed post" title={content.title.trim() === "" ? "Add a post" : `Add the post "${content.title}"`}>
      {addRows(content).map((row) => (
        <Field key={row.label} name={row.label}>
          <Line text={row.value} style={row.pre ? "pre" : "plain"} />
          <Problem message={row.key === null ? undefined : problems[row.key]} />
        </Field>
      ))}
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        approveOff={Object.keys(problems).length > 0}
        onFirst={() => void approve()}
        onSecond={() => card.settle("rejected", POST_ASSISTANT_MESSAGES.rejected)}
      />
    </Card>
  );
}

function EditCard(props: Props<"post-edit">): React.JSX.Element {
  const { reply, ...context } = props;
  const { edit } = reply;
  const card = useApprovalCard(context);
  const before = changeRows(edit.before);
  const after = changeRows(edit.after);

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await approvePostEdit(edit);
      return changeOutcome(result, "saved", {
        done: POST_ASSISTANT_MESSAGES.saved,
        changed: POST_ASSISTANT_MESSAGES.changed,
        gone: POST_ASSISTANT_MESSAGES.gone,
        failed: POST_ASSISTANT_MESSAGES.notSaved,
      });
    });

  return (
    <Card label="Proposed post change" title={`Change to the post "${edit.before.title}"`}>
      {before.map((row, index) => (
        <Field key={row.label} name={row.label}>
          <Changed before={row.value} after={after[index].value} />
          <Problem message={row.key === null ? undefined : edit.problems[row.key]} />
        </Field>
      ))}
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        approveOff={Object.keys(edit.problems).length > 0}
        onFirst={() => void approve()}
        onSecond={() => card.settle("rejected", POST_ASSISTANT_MESSAGES.rejected)}
      />
    </Card>
  );
}

function DeleteCard(props: Props<"post-delete">): React.JSX.Element {
  const { reply, ...context } = props;
  const { deletion } = reply;
  const card = useApprovalCard(context);
  const label = blogPostLabel(deletion.before).trim() === "" ? deletion.before.slug : blogPostLabel(deletion.before);

  const confirm = (): Promise<void> =>
    card.approve(async () => {
      const result = await confirmPostDelete(deletion);
      return changeOutcome(result, "deleted", {
        done: POST_ASSISTANT_MESSAGES.deleted,
        changed: POST_ASSISTANT_MESSAGES.changedDelete,
        gone: POST_ASSISTANT_MESSAGES.goneDelete,
        failed: POST_ASSISTANT_MESSAGES.notDeleted,
      });
    });

  return (
    <Card label="Proposed post deletion" title={`Delete the post "${label}"`}>
      <Rows
        rows={[
          { label: "Address", value: orNone(deletion.before.slug) },
          { label: "Status", value: deletion.before.status },
        ]}
      />
      <Line text={POST_ASSISTANT_MESSAGES.confirm(label)} />
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        first="Delete"
        second="Cancel"
        onFirst={() => void confirm()}
        onSecond={() => card.settle("cancelled", POST_ASSISTANT_MESSAGES.cancelled)}
      />
    </Card>
  );
}

export function PostCard(props: Props): React.JSX.Element {
  const { reply, ...rest } = props;
  if (reply.kind === "post-add") return <AddCard {...rest} reply={reply} />;
  if (reply.kind === "post-edit") return <EditCard {...rest} reply={reply} />;
  return <DeleteCard {...rest} reply={reply} />;
}
