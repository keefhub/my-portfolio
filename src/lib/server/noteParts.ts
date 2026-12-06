import "server-only";
import { createHash } from "node:crypto";

export const PART_MAX_CHARS = 2000;

export type NotePart = { ordinal: number; headingPath: string; content: string };

const HEADING_LINE = /^#{1,6}[ \t]+\S/;
const HEADING_OPENER = /^#{1,6}[ \t]+/;
const HEADING_CLOSER = /[ \t]+#+[ \t]*$/;
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;
const BLANK_LINE_BREAK = /\n[ \t]*\n/;

export function noteHashOf(title: string, text: string): string {
  return createHash("sha256").update(title + "\n" + text, "utf8").digest("hex");
}

// The title and text of a post, as the search service sees them: anything that is not a string counts as empty. It must
// match the search statements, which read `coalesce(b.data->>'title','')` and the same for the body.
export function postTextOf(data: unknown): { title: string; body: string } {
  const record = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  return {
    title: typeof record.title === "string" ? record.title : "",
    body: typeof record.body === "string" ? record.body : "",
  };
}

export function partInput(part: NotePart): string {
  return part.headingPath + "\n\n" + part.content;
}

function lengthOf(text: string): number {
  return Array.from(text).length;
}

// Cuts one section's content into pieces of at most PART_MAX_CHARS code points: paragraphs are packed in order,
// and a paragraph that is longer than the limit is cut into consecutive slices of its own.
function cutContent(content: string): string[] {
  if (lengthOf(content) <= PART_MAX_CHARS) return [content];
  const pieces: string[] = [];
  let packing: string | null = null;
  for (const paragraph of content.split(BLANK_LINE_BREAK).filter((item) => item !== "")) {
    const points = Array.from(paragraph);
    if (points.length > PART_MAX_CHARS) {
      if (packing !== null) pieces.push(packing);
      packing = null;
      for (let start = 0; start < points.length; start += PART_MAX_CHARS) {
        pieces.push(points.slice(start, start + PART_MAX_CHARS).join(""));
      }
    } else if (packing === null) {
      packing = paragraph;
    } else if (lengthOf(packing + "\n\n" + paragraph) <= PART_MAX_CHARS) {
      packing = packing + "\n\n" + paragraph;
    } else {
      pieces.push(packing);
      packing = paragraph;
    }
  }
  if (packing !== null) pieces.push(packing);
  return pieces;
}

function headingText(line: string): string {
  return line.replace(HEADING_OPENER, "").replace(HEADING_CLOSER, "").trimEnd();
}

export function splitNote(title: string, text: string): NotePart[] {
  if (text.trim() === "") return [];

  const parts: NotePart[] = [];
  const remembered: { level: number; text: string }[] = [];
  let path = title;
  let section: string[] = [];
  let fence: { char: string; size: number } | null = null;

  const flush = (): void => {
    const content = section.join("\n").trim();
    section = [];
    if (content === "") return;
    for (const piece of cutContent(content)) {
      parts.push({ ordinal: parts.length, headingPath: path, content: piece });
    }
  };

  for (const line of text.split(/\r\n|\r|\n/)) {
    if (fence !== null) {
      if (line.startsWith(fence.char.repeat(fence.size))) fence = null;
      section.push(line);
      continue;
    }
    const opener = FENCE_LINE.exec(line);
    if (opener !== null) {
      fence = { char: opener[1][0], size: opener[1].length };
      section.push(line);
      continue;
    }
    if (HEADING_LINE.test(line)) {
      const heading = headingText(line);
      if (heading !== "") {
        const level = /^#+/.exec(line)![0].length;
        flush();
        while (remembered.length > 0 && remembered[remembered.length - 1].level >= level) remembered.pop();
        remembered.push({ level, text: heading });
        path = [title, ...remembered.map((item) => item.text)].join(" > ");
        continue;
      }
    }
    section.push(line);
  }
  flush();

  if (parts.length === 0) {
    return [{ ordinal: 0, headingPath: title, content: text.trim() }];
  }
  return parts;
}
