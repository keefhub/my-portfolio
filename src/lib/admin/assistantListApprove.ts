import { approveAdd, approveEdit, confirmDelete } from "@/lib/admin/assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "@/lib/admin/assistantApproveCore";
import { sameSectionContent, sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import type { ListDeletion, ListEditProposal } from "@/lib/admin/assistantLists";
import { bottomPosition } from "@/lib/admin/list";
import type { ListStore } from "@/lib/admin/list";
import { createHttpListStore } from "@/lib/admin/listClient";

export type ListStoreOf = Pick<ListStore<SectionContent>, "load" | "add" | "update" | "remove">;

function defaultStore(section: ListSection): ListStoreOf {
  const { endpoint, fromData, toData } = sectionOf(section);
  return createHttpListStore<SectionContent>(endpoint, fromData, toData);
}

function adapt(store: ListStoreOf): ApproveStore<SectionContent> {
  return {
    load: () => store.load(),
    add: async (content) => store.add(content, bottomPosition(await store.load())),
    change: (id, content) => store.update(id, content),
    remove: (id) => store.remove(id),
  };
}

export function approveListAdd(section: ListSection, content: SectionContent, store: ListStoreOf = defaultStore(section)): Promise<AddResult> {
  return approveAdd(adapt(store), content);
}

export function approveListEdit(section: ListSection, edit: ListEditProposal, store: ListStoreOf = defaultStore(section)): Promise<EditResult> {
  return approveEdit(adapt(store), edit.entryId, edit.before, edit.after, (stored, before) => sameSectionContent(section, stored, before));
}

export function confirmListDelete(section: ListSection, deletion: ListDeletion, store: ListStoreOf = defaultStore(section)): Promise<DeleteResult> {
  return confirmDelete(adapt(store), deletion.entryId, deletion.before, (stored, before) => sameSectionContent(section, stored, before));
}
