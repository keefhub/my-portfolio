import "server-only";
import { deleteOrphanPostParts, readPostRecord, readPostSearchStates, writePostParts } from "@/lib/server/database";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedTexts } from "@/lib/server/embedding";
import { noteHashOf, partInput, splitNote } from "@/lib/server/noteParts";

// Sets the posts up for searching at question time: only a post's title and text are cut, sent and kept. True when
// every post that needs it is now searchable; false when one could not be set up in time or the service refused.

const SETUP_MS = 5000;
const RESERVE_MS = 3500;

export async function readyPostSearch(deadline: number): Promise<boolean> {
  const states = await readPostSearchStates(EMBEDDING_MODEL, EMBEDDING_DIMENSIONS);
  await deleteOrphanPostParts();
  const pending = states.filter((state) => !state.searchable).map((state) => state.slug);
  if (pending.length === 0) return true;
  const until = Math.min(deadline - RESERVE_MS, Date.now() + SETUP_MS);
  for (const slug of pending) {
    if (until - Date.now() <= 0) return false;
    const record = await readPostRecord(slug, false);
    if (record === null) continue;
    const data =
      typeof record.data === "object" && record.data !== null && !Array.isArray(record.data)
        ? (record.data as Record<string, unknown>)
        : {};
    const title = typeof data.title === "string" ? data.title : "";
    const body = typeof data.body === "string" ? data.body : "";
    const parts = splitNote(title, body);
    if (parts.length === 0) continue;
    if (until - Date.now() <= 0) return false;
    const embedded = await embedTexts(parts.map(partInput), until - Date.now());
    if (!embedded.ok || embedded.vectors.length !== parts.length) return false;
    await writePostParts({
      slug,
      hash: noteHashOf(title, body),
      model: EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      parts: parts.map((part, index) => ({
        ordinal: part.ordinal,
        headingPath: part.headingPath,
        content: part.content,
        embedding: embedded.vectors[index],
      })),
    });
  }
  return true;
}
