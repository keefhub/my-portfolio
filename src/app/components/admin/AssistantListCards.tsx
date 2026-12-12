"use client";

import { approveListAdd, approveListEdit, confirmListDelete } from "@/lib/admin/assistantListApprove";
import { changedRowKeys, sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import { LIST_MESSAGES } from "@/lib/admin/assistantLists";
import type { ListAddReply, ListDeleteReply, ListEditReply } from "@/lib/admin/assistantLists";
import { Changed, Field, Line, Problem, Rows, changeOutcome } from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";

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

export function listAddSpec(reply: ListAddReply): ChangeCardSpec {
  const { section } = reply;
  const { content, problems, duplicates } = reply.proposal;
  const messages = LIST_MESSAGES(section);
  const { noun, rows } = sectionOf(section);
  return {
    label: `Proposed ${noun}`,
    title: addTitle(section, content),
    body: (
      <>
        {rows(content).map((row) => (
          <Field key={row.key} name={row.label}>
            <Line text={row.value} />
            <Problem message={problems[row.key]} />
          </Field>
        ))}
        <Duplicates lines={duplicates} />
      </>
    ),
    approveOff: Object.keys(problems).length > 0,
    declined: { state: "rejected", say: messages.rejected },
    approve: async () => {
      const result = await approveListAdd(section, content);
      return result.ok ? { state: "saved", say: messages.added } : { say: messages.notSaved };
    },
  };
}

export function listEditSpec(reply: ListEditReply): ChangeCardSpec {
  const { section, edit } = reply;
  const messages = LIST_MESSAGES(section);
  const { noun, rows, label, rules } = sectionOf(section);
  const before = rows(edit.before);
  const after = rows(edit.after);
  const changedKeys = changedRowKeys(section, edit.before, edit.after);
  const { problems } = edit;
  return {
    label: `Proposed ${noun} change`,
    title: `Change to the ${noun} "${label(edit.before)}"`,
    body: (
      <>
        {before.map((row, index) => (
          <Field key={row.key} name={row.label}>
            <Changed
              before={row.value}
              after={after[index].value}
              changed={changedKeys.includes(row.key) || (rules.problemMarksChanged === true && problems[row.key] !== undefined)}
              problem={problems[row.key]}
            />
          </Field>
        ))}
        <Duplicates lines={edit.duplicates} />
      </>
    ),
    approveOff: Object.keys(problems).length > 0,
    declined: { state: "rejected", say: messages.rejected },
    approve: async () =>
      changeOutcome(await approveListEdit(section, edit), "saved", {
        done: messages.saved,
        changed: messages.changed,
        gone: messages.gone(label(edit.before)),
        failed: messages.notSaved,
      }),
  };
}

export function listDeleteSpec(reply: ListDeleteReply): ChangeCardSpec {
  const { section, deletion } = reply;
  const messages = LIST_MESSAGES(section);
  const { noun, deletionRows, label: labelOf } = sectionOf(section);
  const label = labelOf(deletion.before);
  return {
    label: `Proposed ${noun} deletion`,
    title: `Delete the ${noun} "${label}"`,
    body: <Rows rows={deletionRows(deletion.before)} />,
    confirm: { question: messages.confirm(label), cancelSay: messages.cancelled },
    declined: { state: "rejected", say: messages.rejectedDelete },
    approve: async () =>
      changeOutcome(await confirmListDelete(section, deletion), "deleted", {
        done: messages.deleted,
        changed: messages.changedDelete,
        gone: messages.goneDelete(label),
        failed: messages.notDeleted,
      }),
  };
}
