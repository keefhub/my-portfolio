"use client";

import {
  approvePostAdd,
  approvePostEdit,
  confirmPostDelete,
} from "@/lib/admin/assistantPostApprove";
import { POST_ASSISTANT_MESSAGES } from "@/lib/admin/assistantPosts";
import type { PostReply } from "@/lib/admin/assistantPosts";
import { orNone } from "@/lib/admin/assistantSectionKit";
import type { SectionRow } from "@/lib/admin/assistantSectionKit";
import { BLOG_MESSAGES, blogPostLabel } from "@/lib/admin/blogposts";
import type { BlogPostContent } from "@/lib/admin/blogposts";
import {
  Changed,
  Field,
  Line,
  Problem,
  Rows,
  changeOutcome,
} from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";

type Reply<K extends "post-add" | "post-edit" | "post-delete"> = Extract<
  PostReply,
  { kind: K }
>;

// The key of a row that can carry a problem is the problem's own name; the other rows have a key no problem uses.
function postRows(content: BlogPostContent): SectionRow[] {
  const row = (key: string, label: string, value: string): SectionRow => ({
    key,
    label,
    value,
    raw: value,
  });
  return [
    row("title", "Title", orNone(content.title)),
    row("slug", "Address", orNone(content.slug)),
    row("excerpt", "Excerpt", orNone(content.excerpt)),
    row("tags", "Tags", orNone(content.tags)),
    row("date", "Date", orNone(content.date)),
    row("coverImage", "Cover image", orNone(content.coverImage)),
    row("coverAlt", "Alt text", orNone(content.coverAlt)),
    row("featured", "Featured", content.featured ? "Yes" : "No"),
    row("body", "Body", orNone(content.body)),
    row("status", "Status", content.status),
  ];
}

// The rows an edit and a deletion show are these of the full list.
const CHANGE_KEYS = ["title", "slug", "excerpt", "tags", "date", "status"];

function changeRows(content: BlogPostContent): SectionRow[] {
  return postRows(content).filter((row) => CHANGE_KEYS.includes(row.key));
}

export function postAddSpec(reply: Reply<"post-add">): ChangeCardSpec {
  const { content, problems } = reply.proposal;
  const problemOf: Record<string, string | undefined> = problems;
  return {
    label: "Proposed post",
    title:
      content.title.trim() === ""
        ? "Add a post"
        : `Add the post "${content.title}"`,
    note: reply.proposal.note,
    body: [
      ...postRows(content).map((row) => (
        <Field key={row.label} name={row.label}>
          <Line
            text={row.value}
            style={row.key === "body" ? "pre" : "plain"}
            suggested={reply.proposal.suggested?.includes(row.key) ?? false}
          />
          <Problem message={problemOf[row.key]} />
        </Field>
      )),
      ...(reply.proposal.note?.includes(POST_ASSISTANT_MESSAGES.notPublished)
        ? [
            <Line
              key="not-published"
              text={POST_ASSISTANT_MESSAGES.notPublished}
            />,
          ]
        : []),
    ],
    approveOff: Object.keys(problems).length > 0,
    declined: { state: "rejected", say: POST_ASSISTANT_MESSAGES.rejected },
    approve: async () => {
      const result = await approvePostAdd(content);
      if (result.ok)
        return { state: "saved", say: POST_ASSISTANT_MESSAGES.added };
      return {
        say:
          result.kind === "taken"
            ? POST_ASSISTANT_MESSAGES.taken(content.slug)
            : POST_ASSISTANT_MESSAGES.notSaved,
      };
    },
  };
}

export function postEditSpec(reply: Reply<"post-edit">): ChangeCardSpec {
  const { edit } = reply;
  const problemOf: Record<string, string | undefined> = edit.problems;
  const before = changeRows(edit.before);
  const after = changeRows(edit.after);
  return {
    label: "Proposed post change",
    title: `Change to the post "${edit.before.title}"`,
    note: edit.note,
    body: before.map((row, index) => (
      <Field key={row.label} name={row.label}>
        <Changed
          before={row.value}
          after={after[index].value}
          suggested={edit.suggested?.includes(row.key) ?? false}
        />
        <Problem message={problemOf[row.key]} />
      </Field>
    )),
    approveOff: Object.keys(edit.problems).length > 0,
    declined: { state: "rejected", say: POST_ASSISTANT_MESSAGES.rejected },
    approve: async () => {
      const result = await approvePostEdit(edit);
      if (!result.ok && "kind" in result && result.kind === "tag-required") {
        return { say: BLOG_MESSAGES.tagRequired };
      }
      return changeOutcome(result, "saved", {
        done: POST_ASSISTANT_MESSAGES.saved,
        changed: POST_ASSISTANT_MESSAGES.changed,
        gone: POST_ASSISTANT_MESSAGES.gone,
        failed: POST_ASSISTANT_MESSAGES.notSaved,
      });
    },
  };
}

export function postDeleteSpec(reply: Reply<"post-delete">): ChangeCardSpec {
  const { deletion } = reply;
  const label =
    blogPostLabel(deletion.before).trim() === ""
      ? deletion.before.slug
      : blogPostLabel(deletion.before);
  return {
    label: "Proposed post deletion",
    title: `Delete the post "${label}"`,
    body: (
      <>
        <Rows
          rows={[
            { label: "Address", value: orNone(deletion.before.slug) },
            { label: "Status", value: deletion.before.status },
          ]}
        />
        <Line text={POST_ASSISTANT_MESSAGES.confirm(label)} />
      </>
    ),
    labels: { first: "Delete", second: "Cancel" },
    declined: { state: "cancelled", say: POST_ASSISTANT_MESSAGES.cancelled },
    approve: async () =>
      changeOutcome(await confirmPostDelete(deletion), "deleted", {
        done: POST_ASSISTANT_MESSAGES.deleted,
        changed: POST_ASSISTANT_MESSAGES.changedDelete,
        gone: POST_ASSISTANT_MESSAGES.goneDelete,
        failed: POST_ASSISTANT_MESSAGES.notDeleted,
      }),
  };
}
