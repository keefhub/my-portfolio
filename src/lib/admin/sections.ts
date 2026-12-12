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

export type AdminSection = {
  id: SectionId;
  label: string;
  counted: boolean;
  onBar: boolean;
  description: string;
};

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { id: "overview", label: "Overview", counted: false, onBar: true, description: "" },
  { id: "profile", label: "Profile", counted: false, onBar: true, description: "Your name, photo, about text and links." },
  { id: "experience", label: "Experience", counted: true, onBar: false, description: "Roles on your timeline." },
  { id: "projects", label: "Projects", counted: true, onBar: false, description: "Projects shown on your home page." },
  { id: "certifications", label: "Certifications", counted: true, onBar: false, description: "Badges and credentials." },
  { id: "tech-stack", label: "Tech stack", counted: true, onBar: false, description: "Tools grouped by category." },
  { id: "blog-posts", label: "Posts", counted: true, onBar: true, description: "Blog posts, drafts and published." },
  { id: "images", label: "Images", counted: false, onBar: true, description: "Uploaded pictures for your content." },
  { id: "knowledge-base", label: "Knowledge base", counted: false, onBar: false, description: "Your study notes, grouped by course." },
  { id: "tasks", label: "Tasks", counted: false, onBar: false, description: "Your to-dos on a board of columns." },
  { id: "subscriptions", label: "Subscriptions", counted: false, onBar: false, description: "Your paid subscriptions and when they renew." },
];

export const DEFAULT_SECTION: SectionId = "overview";

export type MenuCountId = CountedId | "images";

export function hasMenuCount(id: SectionId): id is MenuCountId {
  return id === "images" || isCounted(id);
}

export function isCounted(id: SectionId): id is CountedId {
  return ADMIN_SECTIONS.some((section) => section.id === id && section.counted);
}
