import "server-only";
import type { CertEntry } from "@/lib/admin/assistantCert";
import type { ListItem, ListSection } from "@/lib/admin/assistantListSections";
import type { BoardData } from "@/lib/admin/assistantEdit";
import {
  certificationFromData,
  certificationShape,
  certificationToData,
  checkCertification,
  type CertificationContent,
} from "@/lib/admin/certifications";
import {
  checkExperience,
  experienceFromData,
  experienceShape,
  experienceToData,
  type ExperienceContent,
} from "@/lib/admin/experience";
import { checkProject, projectFromData, projectShape, projectToData, type ProjectContent } from "@/lib/admin/projects";
import {
  checkTechCategory,
  techFromData,
  techShape,
  techToData,
  type TechCategoryContent,
} from "@/lib/admin/techstack";
import type { ProfileContent } from "@/lib/admin/profile";
import { readPostRecords, type StoredPost } from "@/lib/server/database";
import { loadProfile } from "@/lib/server/profile";
import { createListService } from "@/lib/server/listStore";
import { createTaskChecklistService } from "@/lib/server/taskChecklistStore";
import { createTaskColumnService } from "@/lib/server/taskColumnStore";
import { createTaskLinkService } from "@/lib/server/taskLinkStore";
import { createTaskRepeatService } from "@/lib/server/taskRepeatStore";
import { createTaskSprintService } from "@/lib/server/taskSprintStore";
import { createTaskService } from "@/lib/server/taskStore";
import { createTaskTagService } from "@/lib/server/taskTagStore";

// The board as the assistant reads it to find one task. Read-only: it holds no write call.

export async function readBoard(withChoices: boolean): Promise<BoardData> {
  const links = createTaskLinkService();
  const [tasks, columns, tagData, items, sprintData, repeats, linkRows, choices] = await Promise.all([
    createTaskService().list(),
    createTaskColumnService().list(),
    createTaskTagService().list(),
    createTaskChecklistService().list(),
    createTaskSprintService().list(),
    createTaskRepeatService().list(),
    links.list(),
    withChoices ? links.choices() : Promise.resolve([]),
  ]);
  return {
    tasks,
    columns,
    tags: tagData.tags,
    tagLinks: tagData.links,
    items,
    sprints: sprintData.sprints,
    sprintLinks: sprintData.links,
    repeats,
    links: linkRows,
    choices,
  };
}

const certifications = createListService<CertificationContent>({
  table: "certifications",
  shape: certificationShape,
  check: checkCertification,
  fromData: certificationFromData,
  toData: certificationToData,
});

// The Certifications list in its order, read only.
export async function readCertifications(): Promise<CertEntry[]> {
  const entries = await certifications.list();
  return entries.map((entry) => ({ id: entry.id, content: entry.content }));
}

const experience = createListService<ExperienceContent>({
  table: "experience",
  shape: experienceShape,
  check: checkExperience,
  fromData: experienceFromData,
  toData: experienceToData,
});

const projects = createListService<ProjectContent>({
  table: "projects",
  shape: projectShape,
  check: checkProject,
  fromData: projectFromData,
  toData: projectToData,
});

const techCategories = createListService<TechCategoryContent>({
  table: "tech_categories",
  shape: techShape,
  check: checkTechCategory,
  fromData: techFromData,
  toData: techToData,
});

// One list section's entries in its order, read only.
export async function readListEntries(section: ListSection): Promise<ListItem[]> {
  const entries =
    section === "experience"
      ? await experience.list()
      : section === "projects"
        ? await projects.list()
        : await techCategories.list();
  return entries.map((entry) => ({ id: entry.id, content: entry.content }));
}

// The saved profile, read only, to build a proposal's old and new values.
export async function readProfileForAssistant(): Promise<ProfileContent | null> {
  return loadProfile();
}

export async function readPostsForAssistant(): Promise<StoredPost[]> {
  return readPostRecords(false);
}
