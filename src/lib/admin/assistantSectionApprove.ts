import { approveAdd, approveEdit, confirmDelete } from "./assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "./assistantApproveCore";

// How one list section approves a change: its store as the approve core reads it, and what it compares a stored entry
// with. Relative imports only and no runtime import of a client store: the specs load this module in plain Node.

export type SectionApprove<C> = {
  store: ApproveStore<C>;
  // Whether the stored entry still reads as the one the card showed.
  same(stored: C, before: C): boolean;
  // A section whose saved values must pass its rules re-checks them before anything is read or sent.
  saveable?(content: C): boolean;
  // What is saved after the entry itself was: a throw there leaves the entry saved and the result partial.
  followUp?: {
    add(id: string, content: C): Promise<void>;
    change(id: string, before: C, after: C): Promise<void>;
  };
};

const REFUSED = { ok: false, kind: "not-saved" } as const;
const PARTIAL = { ok: false, kind: "partial" } as const;

export function approveSectionAdd<C>(approve: SectionApprove<C>, content: C): Promise<AddResult> {
  if (approve.saveable !== undefined && !approve.saveable(content)) return Promise.resolve(REFUSED);
  return approveAdd(approve.store, content).then(async (result) => {
    if (!result.ok || approve.followUp === undefined) return result;
    try {
      await approve.followUp.add(result.id, content);
    } catch {
      return PARTIAL;
    }
    return result;
  });
}

export function approveSectionEdit<C>(approve: SectionApprove<C>, edit: { entryId: string; before: C; after: C }): Promise<EditResult> {
  if (approve.saveable !== undefined && !approve.saveable(edit.after)) return Promise.resolve(REFUSED);
  return approveEdit(approve.store, edit.entryId, edit.before, edit.after, approve.same).then(async (result) => {
    if (!result.ok || approve.followUp === undefined) return result;
    try {
      await approve.followUp.change(edit.entryId, edit.before, edit.after);
    } catch {
      return PARTIAL;
    }
    return result;
  });
}

export function confirmSectionDelete<C>(approve: SectionApprove<C>, deletion: { entryId: string; before: C }): Promise<DeleteResult> {
  return confirmDelete(approve.store, deletion.entryId, deletion.before, approve.same);
}
