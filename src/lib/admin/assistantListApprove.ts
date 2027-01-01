import type { ApproveStore } from "@/lib/admin/assistantApproveCore";
import type { AddResult, DeleteResult, EditResult } from "@/lib/admin/assistantApproveCore";
import { sameSectionContent, sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import type { ListDeletion, ListEditProposal } from "@/lib/admin/assistantLists";
import { approveSectionAdd, approveSectionEdit, confirmSectionDelete } from "@/lib/admin/assistantSectionApprove";
import type { SectionApprove } from "@/lib/admin/assistantSectionApprove";
import { bottomPosition } from "@/lib/admin/list";
import { createHttpListStore } from "@/lib/admin/listClient";

// Every section approves through the approve core. A section with a route of its own supplies its own store and compare
// (the descriptor's approve); the rest save through their position-based list route.

function listApprove(section: ListSection): SectionApprove<SectionContent> {
  const { endpoint, fromData, toData } = sectionOf(section);
  const store = createHttpListStore<SectionContent>(endpoint, fromData, toData);
  const adapted: ApproveStore<SectionContent> = {
    load: () => store.load(),
    add: async (content) => store.add(content, bottomPosition(await store.load())),
    change: (id, content) => store.update(id, content),
    remove: (id) => store.remove(id),
  };
  return { store: adapted, same: (stored, before) => sameSectionContent(section, stored, before) };
}

function approveOf(section: ListSection): SectionApprove<SectionContent> {
  return sectionOf(section).approve?.() ?? listApprove(section);
}

export function approveListAdd(section: ListSection, content: SectionContent, approve: SectionApprove<SectionContent> = approveOf(section)): Promise<AddResult> {
  return approveSectionAdd(approve, content);
}

export function approveListEdit(section: ListSection, edit: ListEditProposal, approve: SectionApprove<SectionContent> = approveOf(section)): Promise<EditResult> {
  return approveSectionEdit(approve, edit);
}

export function confirmListDelete(section: ListSection, deletion: ListDeletion, approve: SectionApprove<SectionContent> = approveOf(section)): Promise<DeleteResult> {
  return confirmSectionDelete(approve, deletion);
}
