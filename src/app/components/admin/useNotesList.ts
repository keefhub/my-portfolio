"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NoteSummary } from "@/lib/admin/notes";
import { createHttpNotesStore, createHttpSearchStore } from "@/lib/admin/notesClient";
import type { SearchMap } from "./NoteList";

const store = createHttpNotesStore();
const searchStore = createHttpSearchStore();

export type NotesListPhase = "loading" | "failed" | "ready";

// The one load of the Knowledge base list. Only the newest started read is applied, and nothing after unmount.
export function useNotesList(): {
  phase: NotesListPhase;
  notes: NoteSummary[];
  setNotes: React.Dispatch<React.SetStateAction<NoteSummary[]>>;
  searchStates: SearchMap;
  setSearchStates: React.Dispatch<React.SetStateAction<SearchMap>>;
  reload: () => void;
} {
  const [phase, setPhase] = useState<NotesListPhase>("loading");
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [searchStates, setSearchStates] = useState<SearchMap>({});
  const sequenceRef = useRef(0);
  const aliveRef = useRef(false);

  const reload = useCallback((): void => {
    sequenceRef.current += 1;
    const mine = sequenceRef.current;
    const fresh = (): boolean => aliveRef.current && sequenceRef.current === mine;
    Promise.all([store.list(), searchStore.states()]).then(
      ([loaded, loadedStates]) => {
        if (!fresh()) return;
        const map: SearchMap = {};
        for (const item of loadedStates) map[item.id] = item.searchable ? "searchable" : "not";
        setNotes(loaded);
        setSearchStates(map);
        setPhase("ready");
      },
      () => {
        if (fresh()) setPhase("failed");
      },
    );
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    reload();
    return () => {
      aliveRef.current = false;
    };
  }, [reload]);

  return { phase, notes, setNotes, searchStates, setSearchStates, reload };
}
