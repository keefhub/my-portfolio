import { sameSectionContent } from "@/lib/admin/assistantListSections";
import type { ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import type { ListDeletion, ListEditProposal } from "@/lib/admin/assistantLists";
import { certificationFromData, certificationToData } from "@/lib/admin/certifications";
import type { CertificationContent } from "@/lib/admin/certifications";
import { experienceFromData, experienceToData } from "@/lib/admin/experience";
import type { ExperienceContent } from "@/lib/admin/experience";
import { bottomPosition } from "@/lib/admin/list";
import type { ListStore } from "@/lib/admin/list";
import { createHttpListStore, ListNotFoundError } from "@/lib/admin/listClient";
import { projectFromData, projectToData } from "@/lib/admin/projects";
import type { ProjectContent } from "@/lib/admin/projects";
import { techFromData, techToData } from "@/lib/admin/techstack";
import type { TechCategoryContent } from "@/lib/admin/techstack";

export type ListAddResult = { ok: true } | { ok: false; kind: "not-saved" };
export type ListEditResult = { ok: true } | { ok: false; kind: "not-saved" | "changed" | "gone" };
export type ListDeleteResult = { ok: true } | { ok: false; kind: "not-deleted" | "changed" | "gone" };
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

export async function approveListAdd(
  section: ListSection,
  content: SectionContent,
  store: ListStoreOf = defaultStore(section),
): Promise<ListAddResult> {
  try {
    const entries = await store.load();
    await store.add(content, bottomPosition(entries));
    return { ok: true };
  } catch {
    return { ok: false, kind: "not-saved" };
  }
}

export async function approveListEdit(
  section: ListSection,
  edit: ListEditProposal,
  store: ListStoreOf = defaultStore(section),
): Promise<ListEditResult> {
  try {
    const entries = await store.load();
    const entry = entries.find((item) => item.id === edit.entryId);
    if (entry === undefined) return { ok: false, kind: "gone" };
    if (!sameSectionContent(section, entry.content, edit.before)) return { ok: false, kind: "changed" };
    await store.update(edit.entryId, edit.after);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: error instanceof ListNotFoundError ? "gone" : "not-saved" };
  }
}

export async function confirmListDelete(
  section: ListSection,
  deletion: ListDeletion,
  store: ListStoreOf = defaultStore(section),
): Promise<ListDeleteResult> {
  try {
    const entries = await store.load();
    const entry = entries.find((item) => item.id === deletion.entryId);
    if (entry === undefined) return { ok: false, kind: "gone" };
    if (!sameSectionContent(section, entry.content, deletion.before)) return { ok: false, kind: "changed" };
    await store.remove(deletion.entryId);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: error instanceof ListNotFoundError ? "gone" : "not-deleted" };
  }
}
