import "server-only";

import type { CountedId } from "@/lib/admin/sections";
import { PROFILE_DOC_ID } from "@/lib/admin/profile";
import type { NotLiveChange, PublishStatus } from "@/lib/admin/publishStatus";
import { itemsFromRaw } from "@/lib/admin/search";
import {
  readChangedListRecords,
  readChangedPostRecords,
  readProfileChanged,
  readPublishTime,
  writePublishTime,
} from "@/lib/server/database";
import type { ListTable } from "@/lib/server/listSql";

const LIST_GROUPS: { table: ListTable; section: CountedId }[] = [
  { table: "experience", section: "experience" },
  { table: "projects", section: "projects" },
  { table: "certifications", section: "certifications" },
  { table: "tech_categories", section: "tech-stack" },
];

function objectOf(data: unknown): Record<string, unknown> {
  return typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
}

function titleOf(section: CountedId, id: string, position: number, content: Record<string, unknown>): string {
  const items = itemsFromRaw(section, [{ id, position, content }]);
  return items?.[0]?.title ?? "";
}

export async function recordPublish(): Promise<void> {
  await writePublishTime();
}

export async function loadPublishStatus(): Promise<PublishStatus> {
  const lastPublishedAt = await readPublishTime();
  const changes: NotLiveChange[] = [];
  if (await readProfileChanged()) {
    changes.push({ section: "profile", id: PROFILE_DOC_ID, title: "Profile" });
  }
  for (const group of LIST_GROUPS) {
    for (const record of await readChangedListRecords(group.table)) {
      changes.push({
        section: group.section,
        id: record.id,
        title: titleOf(group.section, record.id, record.position, objectOf(record.data)),
      });
    }
  }
  for (const post of await readChangedPostRecords()) {
    const content = { ...objectOf(post.data), slug: post.slug, draft: !post.published };
    changes.push({ section: "blog-posts", id: post.slug, title: titleOf("blog-posts", post.slug, 0, content) });
  }
  return { lastPublishedAt, changes };
}
