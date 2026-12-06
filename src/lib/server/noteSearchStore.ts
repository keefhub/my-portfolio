import "server-only";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import type { NoteSearchState, RebuildOutcome, SetUpOutcome } from "@/lib/admin/noteSearch";
import { readNoteRecord, readNoteSearchStates, writeNoteParts } from "@/lib/server/noteDatabase";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedTexts, rebuildBudgetMs } from "@/lib/server/embedding";
import { noteHashOf, partInput, splitNote } from "@/lib/server/noteParts";

export type NoteSearchService = {
  states(): Promise<NoteSearchState[]>;
  setUp(id: unknown): Promise<SetUpOutcome | "invalid" | "not-found">;
  rebuild(): Promise<RebuildOutcome>;
};

const SET_UP_ATTEMPTS = 3;
const SET_UP_EMBED_BUDGET_MS = 45000;
const REBUILD_HARD_LIMIT_MS = 55000;

type Attempt =
  | { kind: "searchable" }
  | { kind: "not-found" }
  | { kind: "changed" }
  | { kind: "failed"; failure: "not-set-up" | "unreachable" | "refused" };

// One read, cut, embed and guarded write of a note.
async function attemptOnce(id: string, embedBudgetMs: number): Promise<Attempt> {
  const note = await readNoteRecord(id);
  if (note === null) return { kind: "not-found" };
  const parts = splitNote(note.title, note.body);
  // Nothing to search is a failure of this note only, so a rebuild goes on past it.
  if (parts.length === 0) return { kind: "failed", failure: "refused" };
  const embedded = await embedTexts(parts.map(partInput), embedBudgetMs);
  if (!embedded.ok) return { kind: "failed", failure: embedded.kind };
  const written = await writeNoteParts({
    id,
    title: note.title,
    body: note.body,
    hash: noteHashOf(note.title, note.body),
    model: EMBEDDING_MODEL,
    dimensions: EMBEDDING_DIMENSIONS,
    parts: parts.map((part, index) => ({
      ordinal: part.ordinal,
      headingPath: part.headingPath,
      content: part.content,
      embedding: embedded.vectors[index],
    })),
  });
  return written === "written" ? { kind: "searchable" } : { kind: "changed" };
}

function reported(failure: "not-set-up" | "unreachable" | "refused"): "not-set-up" | "unreachable" {
  return failure === "not-set-up" ? "not-set-up" : "unreachable";
}

export function createNoteSearchService(): NoteSearchService {
  async function states(): Promise<NoteSearchState[]> {
    const rows = await readNoteSearchStates(EMBEDDING_MODEL, EMBEDDING_DIMENSIONS);
    return rows.map((row) => ({ id: row.id, searchable: row.searchable }));
  }

  async function setUp(id: unknown): Promise<SetUpOutcome | "invalid" | "not-found"> {
    if (typeof id !== "string" || !LIST_ID_PATTERN.test(id)) return "invalid";
    for (let attempt = 0; attempt < SET_UP_ATTEMPTS; attempt += 1) {
      const result = await attemptOnce(id, SET_UP_EMBED_BUDGET_MS);
      if (result.kind === "not-found") return "not-found";
      if (result.kind === "searchable") return { searchable: true };
      if (result.kind === "failed") return { searchable: false, cause: reported(result.failure) };
    }
    return { searchable: false, cause: "changed" };
  }

  async function rebuild(): Promise<RebuildOutcome> {
    const before = await states();
    if (before.length === 0) return { rebuilt: 0, failed: 0, complete: true, states: [] };
    const ordered = [...before.filter((item) => !item.searchable), ...before.filter((item) => item.searchable)];
    const started = Date.now();
    const budget = await rebuildBudgetMs();
    let rebuilt = 0;
    let failed = 0;
    let complete = true;
    let cause: "not-set-up" | "unreachable" | undefined;
    for (const item of ordered) {
      const elapsed = Date.now() - started;
      if (elapsed >= budget) {
        complete = false;
        break;
      }
      const result = await attemptOnce(item.id, Math.min(SET_UP_EMBED_BUDGET_MS, REBUILD_HARD_LIMIT_MS - elapsed));
      if (result.kind === "searchable") {
        rebuilt += 1;
      } else if (result.kind === "failed") {
        if (result.failure === "not-set-up") {
          failed = ordered.length - rebuilt;
          cause = "not-set-up";
          break;
        }
        failed += 1;
        cause = "unreachable";
        if (result.failure === "unreachable") {
          complete = false;
          break;
        }
      }
    }
    const outcome: RebuildOutcome = { rebuilt, failed, complete, states: await states() };
    if (failed > 0 && cause !== undefined) outcome.cause = cause;
    return outcome;
  }

  return { states, setUp, rebuild };
}
