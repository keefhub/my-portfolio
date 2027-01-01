export type SectionId =
  | "overview"
  | "profile"
  | "experience"
  | "projects"
  | "certifications"
  | "tech-stack"
  | "blog-posts"
  | "images"
  | "knowledge-base"
  | "tasks"
  | "subscriptions";

export type CountedId = "experience" | "projects" | "certifications" | "tech-stack" | "blog-posts";

export const SECTION_GROUPS = [
  { id: "site", heading: "Site content" },
  { id: "personal", heading: "Personal" },
] as const;

export type SectionGroupId = (typeof SECTION_GROUPS)[number]["id"];

export type AdminSection = {
  id: SectionId;
  group: SectionGroupId;
  label: string;
  counted: boolean;
  onBar: boolean;
  description: string;
};

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { id: "overview", group: "site", label: "Overview", counted: false, onBar: true, description: "" },
  { id: "profile", group: "site", label: "Profile", counted: false, onBar: true, description: "Your name, photo, about text and links." },
  { id: "experience", group: "site", label: "Experience", counted: true, onBar: false, description: "Roles on your timeline." },
  { id: "projects", group: "site", label: "Projects", counted: true, onBar: false, description: "Projects shown on your home page." },
  { id: "certifications", group: "site", label: "Certifications", counted: true, onBar: false, description: "Badges and credentials." },
  { id: "tech-stack", group: "site", label: "Tech stack", counted: true, onBar: false, description: "Tools grouped by category." },
  { id: "blog-posts", group: "site", label: "Posts", counted: true, onBar: true, description: "Blog posts, drafts and published." },
  { id: "images", group: "site", label: "Images", counted: false, onBar: true, description: "Uploaded pictures for your content." },
  { id: "knowledge-base", group: "personal", label: "Knowledge base", counted: false, onBar: false, description: "Your study notes, grouped by course." },
  { id: "tasks", group: "personal", label: "Tasks", counted: false, onBar: false, description: "Your to-dos on a board of columns." },
  { id: "subscriptions", group: "personal", label: "Subscriptions", counted: false, onBar: false, description: "Your paid subscriptions and when they renew." },
];

export function groupedSections(
  sections: readonly AdminSection[],
): { group: (typeof SECTION_GROUPS)[number]; sections: AdminSection[] }[] {
  return SECTION_GROUPS.map((group) => ({
    group,
    sections: sections.filter((s) => s.group === group.id),
  }));
}

export const DEFAULT_SECTION: SectionId = "overview";

export type MenuCountId = CountedId | "images";

export function hasMenuCount(id: SectionId): id is MenuCountId {
  return id === "images" || isCounted(id);
}

export function isCounted(id: SectionId): id is CountedId {
  return ADMIN_SECTIONS.some((section) => section.id === id && section.counted);
}
