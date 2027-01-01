export type ImageUseSection =
  | "profile"
  | "experience"
  | "projects"
  | "certifications"
  | "tech-stack"
  | "blog-posts";

export type ImageUse = { section: ImageUseSection; title: string; draft: boolean };

export type ImageUsage = Record<string, ImageUse[]>;

export type UsageSource = { section: ImageUseSection; title: string; draft: boolean; text: string };

export const IMAGE_USAGE_MESSAGES = {
  notUsed: "Not used",
  unavailable: "Usage unavailable",
  loadFailed: "Where images are used could not be loaded.",
  checking: "Checking use…",
};

const SECTIONS: readonly string[] = [
  "profile",
  "experience",
  "projects",
  "certifications",
  "tech-stack",
  "blog-posts",
];

export function usageFromSources(imageIds: readonly string[], sources: readonly UsageSource[]): ImageUsage {
  const usage: ImageUsage = {};
  for (const id of imageIds) {
    usage[id] = sources
      .filter((source) => source.text.includes(id))
      .map((source) => ({ section: source.section, title: source.title, draft: source.draft }));
  }
  return usage;
}

function label(use: ImageUse): string {
  if (use.section === "profile") return "Profile photo";
  const title = use.title === "" ? "Untitled" : use.title;
  switch (use.section) {
    case "experience":
      return `Experience "${title}"`;
    case "projects":
      return `Project "${title}"`;
    case "certifications":
      return `Certification "${title}"`;
    case "tech-stack":
      return `Tech stack "${title}"`;
    default:
      return `Post "${title}"${use.draft ? " (draft)" : ""}`;
  }
}

export function usageText(uses: readonly ImageUse[]): string {
  if (uses.length === 0) return IMAGE_USAGE_MESSAGES.notUsed;
  return "Used in: " + uses.map(label).join("; ");
}

function isUse(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const use = value as Record<string, unknown>;
  return (
    typeof use.section === "string" &&
    SECTIONS.includes(use.section) &&
    typeof use.title === "string" &&
    typeof use.draft === "boolean"
  );
}

export function isImageUsage(value: unknown): value is ImageUsage {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((uses) => Array.isArray(uses) && uses.every(isUse));
}
