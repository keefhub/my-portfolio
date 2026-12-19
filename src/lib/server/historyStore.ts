import "server-only";

import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  isHistorySection,
  POST_SLUG_PATTERN,
  VERSION_ID_PATTERN,
  type HistorySection,
  type HistoryVersion,
} from "@/lib/admin/history";
import { blogPostFromData, missingPublishTag } from "@/lib/admin/blogposts";
import { checkNote, noteShape } from "@/lib/admin/notes";
import { itemsFromRaw } from "@/lib/admin/search";
import { profileFromData } from "@/lib/admin/profile";
import {
  readVersions,
  updateListRecord,
  updatePostRecord,
  writeProfileRecord,
  type StoredVersion,
} from "@/lib/server/database";
import { updateNoteRecord } from "@/lib/server/noteDatabase";
import { PROFILE_HISTORY_ITEM, type HistoryKind } from "@/lib/server/historySql";
import type { ListTable } from "@/lib/server/listSql";

export type HistoryService = {
  list(section: unknown, id: unknown): Promise<{ versions: HistoryVersion[] } | "invalid">;
  restore(section: unknown, id: unknown, versionId: unknown): Promise<"restored" | "invalid" | "not-found">;
};

const KINDS: Record<HistorySection, HistoryKind> = {
  experience: "experience",
  projects: "projects",
  certifications: "certifications",
  "tech-stack": "tech_categories",
  "blog-posts": "blog_posts",
};

function validTarget(section: unknown, id: unknown): { section: HistorySection; id: string } | null {
  if (!isHistorySection(section) || typeof id !== "string") return null;
  const pattern = section === "blog-posts" ? POST_SLUG_PATTERN : LIST_ID_PATTERN;
  return pattern.test(id) ? { section, id } : null;
}

function describe(
  section: HistorySection,
  id: string,
  version: StoredVersion,
): { title: string; status: "Draft" | "Published" | null } {
  const data = version.data;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { title: "", status: null };
  const content =
    section === "blog-posts"
      ? { ...(data as Record<string, unknown>), slug: id, draft: version.status !== "published" }
      : data;
  const items = itemsFromRaw(section, [{ id, position: 0, content }]);
  const item = items?.[0];
  return item ? { title: item.title, status: item.status } : { title: "", status: null };
}

export function createHistoryService(): HistoryService {
  return {
    async list(section, id) {
      const target = validTarget(section, id);
      if (target === null) return "invalid";
      const stored = await readVersions(KINDS[target.section], target.id);
      return {
        versions: stored.map((version, index) => ({
          id: version.id,
          savedAt: version.savedAt,
          ...describe(target.section, target.id, version),
          current: index === 0,
        })),
      };
    },
    async restore(section, id, versionId) {
      const target = validTarget(section, id);
      if (target === null || typeof versionId !== "string" || !VERSION_ID_PATTERN.test(versionId)) return "invalid";
      const stored = await readVersions(KINDS[target.section], target.id);
      const index = stored.findIndex((version) => version.id === versionId);
      if (index === -1) return "not-found";
      if (index === 0) return "invalid";
      const version = stored[index];
      if (
        target.section === "blog-posts" &&
        typeof version.data === "object" &&
        version.data !== null &&
        !Array.isArray(version.data) &&
        missingPublishTag(
          blogPostFromData({ ...(version.data as Record<string, unknown>), slug: target.id, draft: version.status !== "published" }),
        )
      ) {
        return "invalid";
      }
      const written =
        target.section === "blog-posts"
          ? await updatePostRecord({ slug: target.id, published: version.status === "published", data: version.data })
          : await updateListRecord(KINDS[target.section] as ListTable, target.id, version.data);
      return written ? "restored" : "not-found";
    },
  };
}

export type ProfileHistoryService = {
  list(): Promise<{ versions: HistoryVersion[] }>;
  restore(versionId: unknown): Promise<"restored" | "invalid" | "not-found">;
};

function headlineOf(data: unknown): string {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return "";
  return profileFromData(data).headline;
}

export function createProfileHistoryService(): ProfileHistoryService {
  return {
    async list() {
      const stored = await readVersions("profile", PROFILE_HISTORY_ITEM);
      return {
        versions: stored.map((version, index) => ({
          id: version.id,
          savedAt: version.savedAt,
          title: headlineOf(version.data),
          status: null,
          current: index === 0,
        })),
      };
    },
    async restore(versionId) {
      if (typeof versionId !== "string" || !VERSION_ID_PATTERN.test(versionId)) return "invalid";
      const stored = await readVersions("profile", PROFILE_HISTORY_ITEM);
      const index = stored.findIndex((version) => version.id === versionId);
      if (index === -1) return "not-found";
      if (index === 0) return "invalid";
      await writeProfileRecord(profileFromData(stored[index].data));
      return "restored";
    },
  };
}

export type NoteHistoryService = {
  list(id: unknown): Promise<{ versions: HistoryVersion[] } | "invalid">;
  restore(id: unknown, versionId: unknown): Promise<"restored" | "invalid" | "not-found">;
};

function noteTitleOf(data: unknown): string {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return "";
  const title = (data as Record<string, unknown>).title;
  return typeof title === "string" ? title : "";
}

export function createNoteHistoryService(): NoteHistoryService {
  return {
    async list(id) {
      if (typeof id !== "string" || !LIST_ID_PATTERN.test(id)) return "invalid";
      const stored = await readVersions("study_notes", id);
      return {
        versions: stored.map((version, index) => ({
          id: version.id,
          savedAt: version.savedAt,
          title: noteTitleOf(version.data),
          status: null,
          current: index === 0,
        })),
      };
    },
    async restore(id, versionId) {
      if (typeof id !== "string" || !LIST_ID_PATTERN.test(id)) return "invalid";
      if (typeof versionId !== "string" || !VERSION_ID_PATTERN.test(versionId)) return "invalid";
      const stored = await readVersions("study_notes", id);
      const index = stored.findIndex((version) => version.id === versionId);
      if (index === -1) return "not-found";
      if (index === 0) return "invalid";
      const shaped = noteShape(stored[index].data);
      if (shaped === null) return "invalid";
      const checked = checkNote(shaped);
      if (!checked.ok) return "invalid";
      const content = checked.content;
      const written = await updateNoteRecord({ id, title: content.title, course: content.course, body: content.text });
      return written ? "restored" : "not-found";
    },
  };
}
