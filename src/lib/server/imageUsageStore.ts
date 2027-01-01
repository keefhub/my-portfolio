import "server-only";
import { usageFromSources, type ImageUsage, type UsageSource } from "@/lib/admin/imageUsage";
import {
  listImageRecords,
  readListRecords,
  readPostRecords,
  readProfileRecord,
  type StoredListRecord,
} from "@/lib/server/database";

function field(data: unknown, key: string): string {
  if (typeof data !== "object" || data === null) return "";
  const value = (data as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function fromList(
  records: StoredListRecord[],
  section: UsageSource["section"],
  key: string,
): UsageSource[] {
  return records.map((record) => ({
    section,
    title: field(record.data, key),
    draft: false,
    text: JSON.stringify(record.data),
  }));
}

export async function readImageUsage(): Promise<ImageUsage> {
  const [images, profile, experience, projects, certifications, tech, posts] = await Promise.all([
    listImageRecords(),
    readProfileRecord(),
    readListRecords("experience"),
    readListRecords("projects"),
    readListRecords("certifications"),
    readListRecords("tech_categories"),
    readPostRecords(false),
  ]);

  const sources: UsageSource[] = [];
  if (typeof profile === "object" && profile !== null) {
    const photo = (profile as Record<string, unknown>).photo;
    if (typeof photo === "string") {
      sources.push({ section: "profile", title: "", draft: false, text: photo });
    }
  }
  sources.push(
    ...fromList(experience, "experience", "title"),
    ...fromList(projects, "projects", "title"),
    ...fromList(certifications, "certifications", "name"),
    ...fromList(tech, "tech-stack", "category"),
  );
  for (const post of posts) {
    const title = field(post.data, "title");
    sources.push({
      section: "blog-posts",
      title: title === "" ? post.slug : title,
      draft: !post.published,
      text: JSON.stringify(post.data),
    });
  }
  return usageFromSources(
    images.map((image) => image.id),
    sources,
  );
}
