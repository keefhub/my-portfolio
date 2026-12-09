"use client";

import { useCallback, useEffect, useRef } from "react";
import type { BoardOpen, FocusTarget } from "./boardTypes";

// Focus moves through refs after a render in which the target exists and is enabled.
export function useBoardFocus(open: BoardOpen, busy: boolean) {
  const pendingRef = useRef<FocusTarget | null>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const editTagsRef = useRef<HTMLButtonElement>(null);
  const moveToRef = useRef<HTMLButtonElement>(null);
  const addSprintRef = useRef<HTMLButtonElement>(null);
  const addTaskRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const doneRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const request = useCallback((target: FocusTarget | null): void => {
    pendingRef.current = target;
  }, []);

  useEffect(() => {
    const target = pendingRef.current;
    if (target === null || busy) return;
    switch (target.kind) {
      case "cancel":
        if (open?.kind !== "delete" || cancelRef.current === null) return;
        cancelRef.current.focus();
        break;
      case "add-sprint":
        if (open?.kind === "add-sprint" || open?.kind === "delete-sprint" || addSprintRef.current === null) return;
        if (addSprintRef.current.disabled) return;
        addSprintRef.current.focus();
        break;
      case "edit-tags":
        if (open?.kind !== "task" || editTagsRef.current === null) return;
        editTagsRef.current.focus();
        break;
      case "move-to":
        if (open?.kind !== "task") {
          pendingRef.current = null;
          return;
        }
        if (moveToRef.current === null) return;
        moveToRef.current.focus();
        break;
      case "delete":
        if (open?.kind === "delete" || deleteRef.current === null) return;
        deleteRef.current.focus();
        break;
      case "done":
        doneRefs.current[target.columnId]?.focus();
        break;
      case "add-task":
        if (open?.kind === "delete") return;
        addTaskRefs.current[target.columnId]?.focus();
        break;
    }
    pendingRef.current = null;
  });

  // Ref callbacks that file a column's buttons by the column's id.
  const addTaskRef = (columnId: string) => (element: HTMLButtonElement | null): void => {
    addTaskRefs.current[columnId] = element;
  };
  const doneRef = (columnId: string) => (element: HTMLButtonElement | null): void => {
    doneRefs.current[columnId] = element;
  };

  return { request, deleteRef, cancelRef, editTagsRef, moveToRef, addSprintRef, addTaskRef, doneRef };
}
