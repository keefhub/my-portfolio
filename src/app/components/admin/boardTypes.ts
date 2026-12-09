import type { Dispatch, SetStateAction } from "react";
import type { LockedAction } from "./useLockedAction";

export type NoticeState = { kind: "success" | "alert"; text: string } | null;

// What is open on the board right now; only one thing is open at a time.
export type BoardOpen =
  | { kind: "add" }
  | { kind: "rename"; id: string }
  | { kind: "remove"; id: string }
  | { kind: "add-task"; columnId: string }
  | { kind: "task"; id: string; editing: boolean }
  | { kind: "delete"; id: string }
  | { kind: "task-tags"; id: string }
  | { kind: "add-sprint" }
  | { kind: "delete-sprint"; id: string }
  | null;

// The id of the task an open state is about, or null when none is.
export function openTaskId(open: BoardOpen): string | null {
  return open !== null && (open.kind === "task" || open.kind === "delete" || open.kind === "task-tags") ? open.id : null;
}

export type FailureKey = "move" | "done" | "delete" | "sprintDelete";
export type Failures = Record<FailureKey, boolean>;
export const NO_FAILURES: Failures = { move: false, done: false, delete: false, sprintDelete: false };

// Where focus goes once the render that needs it has settled.
export type FocusTarget =
  | { kind: "cancel" }
  | { kind: "delete" }
  | { kind: "edit-tags" }
  | { kind: "move-to" }
  | { kind: "add-sprint" }
  | { kind: "done"; columnId: string }
  | { kind: "add-task"; columnId: string };

// What the parts of the board hooks share.
export type BoardContext = {
  lock: LockedAction;
  setOpen: Dispatch<SetStateAction<BoardOpen>>;
  setNotice: (notice: NoticeState) => void;
  setFailure: (key: FailureKey, value: boolean) => void;
  focus: (target: FocusTarget) => void;
};
