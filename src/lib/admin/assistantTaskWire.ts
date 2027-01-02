import { TASK_REPEATS } from "@/lib/admin/taskRepeat";
import { TASK_PRIORITIES } from "@/lib/admin/tasks";
import { isSuggestedKeys } from "@/lib/admin/assistantSuggest";
import { isBoolean, isNumber, isString, isStringList, listOf, nullable, oneOf, shape, type Guard } from "@/lib/admin/wire";

// The shape of a task proposal, a task change and a task deletion as the assistant route answers them.

const proposalTag = shape({ name: isString, isNew: isBoolean });

const PROPOSAL_GUARDS = {
  title: isString,
  description: isString,
  priority: nullable(oneOf(TASK_PRIORITIES)),
  points: nullable(isNumber),
  dueDate: nullable(isString),
  tags: listOf(proposalTag),
  checklist: isStringList,
};

type GuardOf<G> = G extends Guard<infer T> ? T : never;

const unmarkedProposal = shape(PROPOSAL_GUARDS);
const markedProposal = shape({ ...PROPOSAL_GUARDS, suggested: isSuggestedKeys });

// `shape` wants exactly its keys, so a proposal with no marked field has no `suggested` key and a marked one has it.
export const taskProposal: Guard<GuardOf<typeof markedProposal> | GuardOf<typeof unmarkedProposal>> = (
  value,
): value is GuardOf<typeof markedProposal> | GuardOf<typeof unmarkedProposal> => unmarkedProposal(value) || markedProposal(value);

const linkRow = shape({ kind: oneOf(["note", "post"]), targetId: isString, title: isString });

const CORE_GUARDS = {
  title: isString,
  description: isString,
  priority: oneOf(TASK_PRIORITIES),
  dueDate: nullable(isString),
  points: nullable(isNumber),
  columnId: isString,
  finishedOn: nullable(isString),
};

const taskCore = shape(CORE_GUARDS);

const taskState = shape({
  ...CORE_GUARDS,
  tags: isStringList,
  checklist: isStringList,
  sprint: nullable(isString),
  repeats: oneOf(TASK_REPEATS),
  links: listOf(linkRow),
});

const EDIT_GUARDS = { taskId: isString, before: taskState, after: taskState, newTags: isStringList, addLinks: listOf(linkRow) };

const unmarkedEdit = shape(EDIT_GUARDS);
const markedEdit = shape({ ...EDIT_GUARDS, suggested: isSuggestedKeys });

export const taskEdit: Guard<GuardOf<typeof markedEdit> | GuardOf<typeof unmarkedEdit>> = (
  value,
): value is GuardOf<typeof markedEdit> | GuardOf<typeof unmarkedEdit> => unmarkedEdit(value) || markedEdit(value);

export const taskDeletion = shape({ taskId: isString, before: taskCore, columnName: isString });
