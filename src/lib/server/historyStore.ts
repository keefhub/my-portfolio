import "server-only";

import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  isHistorySection,
  POST_SLUG_PATTERN,
  VERSION_ID_PATTERN,
  type HistorySection,
  type HistoryVersion,
} from "@/lib/admin/history";
import { itemsFromRaw } from "@/lib/admin/search";
import { readVersions, updateListRecord, updatePostRecord, type StoredVersion } from "@/lib/server/database";
import type { HistoryKind } from "@/lib/server/historySql";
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
      const written =
        target.section === "blog-posts"
          ? await updatePostRecord({ slug: target.id, published: version.status === "published", data: version.data })
          : await updateListRecord(KINDS[target.section] as ListTable, target.id, version.data);
      return written ? "restored" : "not-found";
    },
  };
}
