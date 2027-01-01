import "server-only";
import { deleteOrphanTaskParts, readTaskForSearch, readTaskSearchStates, writeTaskParts } from "@/lib/server/taskSearchDatabase";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedTexts } from "@/lib/server/embedding";
import { partInput } from "@/lib/server/noteParts";
import { taskHashOf, taskPartsOf } from "@/lib/server/taskSearchText";

// Sets the tasks up for searching at question time: only a task's title, description, checklist items and notes are cut,
// sent and kept. True when every task that needs it is now searchable; false when one could not be set up in time or the
// service refused.

const SETUP_MS = 5000;
const RESERVE_MS = 3500;

export async function readyTaskSearch(deadline: number): Promise<boolean> {
  const states = await readTaskSearchStates(EMBEDDING_MODEL, EMBEDDING_DIMENSIONS);
  await deleteOrphanTaskParts();
  const pending = states.filter((state) => !state.searchable).map((state) => state.id);
  if (pending.length === 0) return true;
  const until = Math.min(deadline - RESERVE_MS, Date.now() + SETUP_MS);
  for (const id of pending) {
    if (until - Date.now() <= 0) return false;
    const task = await readTaskForSearch(id);
    if (task === null) continue;
    const parts = taskPartsOf(task);
    if (parts.length === 0) continue;
    if (until - Date.now() <= 0) return false;
    const embedded = await embedTexts(parts.map(partInput), until - Date.now());
    if (!embedded.ok || embedded.vectors.length !== parts.length) return false;
    await writeTaskParts({
      id,
      hash: taskHashOf(task),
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
