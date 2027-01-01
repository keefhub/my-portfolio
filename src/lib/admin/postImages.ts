export const POST_IMAGE_MESSAGES = {
  empty: "No images yet. Upload one in Images.",
  failed: "The images could not be loaded.",
} as const;

export type PostImage = { name: string; url: string };

export type ImageInsertion = { text: string; caret: number };

export type VisualImageTarget = { src: string; alt: string };

export function cleanImageName(name: string): string {
  const cleaned = name.replace(/[\r\n]+/g, " ").trim();
  return cleaned === "" ? "image" : cleaned;
}

export function imageSource(url: string): string {
  return url.trim().replace(/[ \t\n\r\f\v()<>]/g, (ch) => {
    const hex = ch.charCodeAt(0).toString(16).toUpperCase();
    return "%" + (hex.length < 2 ? "0" + hex : hex);
  });
}

export function imageMarkdown(image: PostImage): string {
  const alt = cleanImageName(image.name).replace(/[\\[\]]/g, (ch) => "\\" + ch);
  return "![" + alt + "](" + imageSource(image.url) + ")";
}

export function visualImage(image: PostImage): VisualImageTarget {
  return { src: imageSource(image.url), alt: cleanImageName(image.name) };
}

export function insertImageBlock(text: string, caret: number | null, line: string): ImageInsertion {
  const at = caret === null ? text.length : Math.min(Math.max(caret, 0), text.length);
  const before = text.slice(0, at);
  const after = text.slice(at);
  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after === "" || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  return {
    text: before + lead + line + trail + after,
    caret: before.length + lead.length + line.length,
  };
}
