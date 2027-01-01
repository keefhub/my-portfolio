import "server-only";
import { readNoteRecord, readNoteSearchStates, type StoredNoteSummary } from "@/lib/server/noteDatabase";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "@/lib/server/embedding";
import { splitNote } from "@/lib/server/noteParts";
import { MAX_NOTES, type Passage } from "@/lib/server/passages";

// The passages of the most recent searchable notes among `notes` (already newest first), at most MAX_NOTES notes.
// A note that is not searchable (its stored parts do not match its current text) is never used.
export async function recentSearchablePassages(notes: readonly StoredNoteSummary[]): Promise<Passage[]> {
  const states = await readNoteSearchStates(EMBEDDING_MODEL, EMBEDDING_DIMENSIONS);
  const searchable = new Set(states.filter((state) => state.searchable).map((state) => state.id));
  const chosen = notes.filter((note) => searchable.has(note.id)).slice(0, MAX_NOTES);
  const passages: Passage[] = [];
  for (const note of chosen) {
    const record = await readNoteRecord(note.id);
    if (record === null) continue;
    for (const part of splitNote(record.title, record.body)) {
      passages.push({
        key: "n:" + record.id,
        id: record.id,
        title: record.title,
        course: record.course,
        headingPath: part.headingPath,
        content: part.content,
      });
    }
  }
  return passages;
}
