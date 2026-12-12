import { approveAdd, approveEdit, confirmDelete } from "@/lib/admin/assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "@/lib/admin/assistantApproveCore";
import { sameSectionContent } from "@/lib/admin/assistantListSections";
import type { ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import type { ListDeletion, ListEditProposal } from "@/lib/admin/assistantLists";
import { certificationFromData, certificationToData } from "@/lib/admin/certifications";
import type { CertificationContent } from "@/lib/admin/certifications";
import { experienceFromData, experienceToData } from "@/lib/admin/experience";
import type { ExperienceContent } from "@/lib/admin/experience";
import { bottomPosition } from "@/lib/admin/list";
import type { ListStore } from "@/lib/admin/list";
import { createHttpListStore } from "@/lib/admin/listClient";
import { projectFromData, projectToData } from "@/lib/admin/projects";
import type { ProjectContent } from "@/lib/admin/projects";
import { techFromData, techToData } from "@/lib/admin/techstack";
import type { TechCategoryContent } from "@/lib/admin/techstack";

export type ListStoreOf = Pick<ListStore<SectionContent>, "load" | "add" | "update" | "remove">;

function defaultStore(section: ListSection): ListStoreOf {
  if (section === "experience") {
    return createHttpListStore<SectionContent>("/api/admin/experience/", experienceFromData, (content) => experienceToData(content as ExperienceContent));
  }
  if (section === "certifications") {
    return createHttpListStore<SectionContent>("/api/admin/certifications/", certificationFromData, (content) => certificationToData(content as CertificationContent));
  }
  if (section === "projects") {
    return createHttpListStore<SectionContent>("/api/admin/projects/", projectFromData, (content) => projectToData(content as ProjectContent));
  }
  return createHttpListStore<SectionContent>("/api/admin/tech-stack/", techFromData, (content) => techToData(content as TechCategoryContent));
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
