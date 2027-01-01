"use client";

import { useCallback, useState } from "react";
import { CHECKLIST_MESSAGES, checklistProblemMessage, type ChecklistItem } from "@/lib/admin/taskChecklist";
import { TaskChecklistRejected } from "@/lib/admin/taskChecklistClient";
import { duplicateMessage, LINK_MESSAGES, type LinkChoice, type TaskLink } from "@/lib/admin/taskLinks";
import { TaskLinksRejected } from "@/lib/admin/taskLinksClient";
import { NOTE_MESSAGES, noteProblemMessage, type TaskNote } from "@/lib/admin/taskNotes";
import { TaskNotesRejected } from "@/lib/admin/taskNotesClient";
import { checklistStore, linksStore, notesStore, timeStore } from "@/lib/admin/taskStores";
import {
  TIME_MESSAGES,
  placeEntry,
  timeProblemMessage,
  type TaskTimer,
  type TimeClock,
  type TimeEntry,
} from "@/lib/admin/taskTime";
import { TaskTimeRejected } from "@/lib/admin/taskTimeClient";
import type { LockedAction, Outcome } from "./useLockedAction";

type TimeData = { entries: TimeEntry[]; timers: TaskTimer[]; now: string };

// Links the server could not read are null; the details then say so instead of showing none.
export type TaskLinksState = TaskLink[] | null;

export type DetailLoad = {
  items: ChecklistItem[];
  notes: TaskNote[];
  time: TimeData;
  links: TaskLinksState;
};

const OK: Outcome = { ok: true };

// The checklist items, notes, links and time of the board's tasks, and the actions that change them.
export function useTaskDetailData(lock: LockedAction, begin: () => void) {
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [notes, setNotes] = useState<TaskNote[]>([]);
  const [timeEntries, setTimeEntries] = useState<TimeEntry[]>([]);
  const [timers, setTimers] = useState<TaskTimer[]>([]);
  const [taskLinks, setTaskLinks] = useState<TaskLinksState>([]);
  const [clock, setClock] = useState<TimeClock>(() => {
    const n = Date.now();
    return { serverMs: n, clientMs: n };
  });

  const applyTime = useCallback((data: TimeData): void => {
    setTimeEntries(data.entries);
    setTimers(data.timers);
    setClock({ serverMs: Date.parse(data.now), clientMs: Date.now() });
  }, []);

  const hydrate = useCallback(
    (data: DetailLoad): void => {
      setItems(data.items);
      setNotes(data.notes);
      applyTime(data.time);
      setTaskLinks(data.links);
    },
    [applyTime],
  );

  const forgetTask = (taskId: string): void => {
    setTaskLinks((current) => (current === null ? current : current.filter((link) => link.taskId !== taskId)));
    setItems((current) => current.filter((item) => item.taskId !== taskId));
    setNotes((current) => current.filter((note) => note.taskId !== taskId));
    setTimeEntries((current) => current.filter((entry) => entry.taskId !== taskId));
    setTimers((current) => current.filter((timer) => timer.taskId !== taskId));
  };

  // One locked action: the failure message comes from `describe`, a locked call answers `whenLocked`.
  const runDetail = (
    action: () => Promise<void>,
    describe: (error: unknown) => string,
    whenLocked: Outcome,
  ): Promise<Outcome> =>
    lock.run(async () => {
      begin();
      try {
        await action();
        return OK;
      } catch (error) {
        return { ok: false, message: describe(error) } as Outcome;
      }
    }, whenLocked);

  const runItem = (failure: string, action: () => Promise<void>): Promise<Outcome> =>
    runDetail(
      action,
      (error) => (error instanceof TaskChecklistRejected ? checklistProblemMessage(error.problem) : failure),
      { ok: false, message: CHECKLIST_MESSAGES.saveFailed },
    );

  const runNote = (failure: string, action: () => Promise<void>): Promise<Outcome> =>
    runDetail(
      action,
      (error) => (error instanceof TaskNotesRejected ? noteProblemMessage(error.problem) : failure),
      { ok: false, message: NOTE_MESSAGES.saveFailed },
    );

  const runTime = (failure: string, action: () => Promise<void>): Promise<Outcome> =>
    runDetail(
      action,
      (error) => (error instanceof TaskTimeRejected ? timeProblemMessage(error.problem) : failure),
      { ok: false, message: failure },
    );

  const checklist = {
    onAdd: (taskId: string, text: string): Promise<Outcome> =>
      runItem(CHECKLIST_MESSAGES.saveFailed, async () => {
        const item = await checklistStore.add(taskId, text);
        if (lock.isMounted()) setItems((current) => [...current, item]);
      }),
    onSetDone: (id: string, done: boolean): Promise<Outcome> =>
      runItem(CHECKLIST_MESSAGES.saveFailed, async () => {
        const item = await checklistStore.setDone(id, done);
        if (lock.isMounted()) setItems((current) => current.map((entry) => (entry.id === id ? item : entry)));
      }),
    onChangeText: (id: string, text: string): Promise<Outcome> =>
      runItem(CHECKLIST_MESSAGES.saveFailed, async () => {
        const item = await checklistStore.changeText(id, text);
        if (lock.isMounted()) setItems((current) => current.map((entry) => (entry.id === id ? item : entry)));
      }),
    onRemove: (id: string): Promise<Outcome> =>
      runItem(CHECKLIST_MESSAGES.removeFailed, async () => {
        await checklistStore.remove(id);
        if (lock.isMounted()) setItems((current) => current.filter((entry) => entry.id !== id));
      }),
  };

  const noteActions = {
    onAdd: (taskId: string, text: string): Promise<Outcome> =>
      runNote(NOTE_MESSAGES.saveFailed, async () => {
        const note = await notesStore.add(taskId, text);
        if (lock.isMounted()) setNotes((current) => [note, ...current]);
      }),
    onChangeText: (id: string, text: string): Promise<Outcome> =>
      runNote(NOTE_MESSAGES.saveFailed, async () => {
        const note = await notesStore.changeText(id, text);
        if (lock.isMounted()) setNotes((current) => current.map((entry) => (entry.id === id ? note : entry)));
      }),
    onRemove: (id: string): Promise<Outcome> =>
      runNote(NOTE_MESSAGES.deleteFailed, async () => {
        await notesStore.remove(id);
        if (lock.isMounted()) setNotes((current) => current.filter((entry) => entry.id !== id));
      }),
  };

  const linkActions = {
    onAdd: (taskId: string, choice: LinkChoice): Promise<Outcome> =>
      runDetail(
        async () => {
          const link = await linksStore.add(taskId, choice);
          if (lock.isMounted()) setTaskLinks((current) => (current === null ? current : [...current, link]));
        },
        (error) => {
          if (error instanceof TaskLinksRejected && error.problem === "duplicate") return duplicateMessage(choice.title);
          if (error instanceof TaskLinksRejected && error.problem === "too-many") return LINK_MESSAGES.tooMany;
          return LINK_MESSAGES.saveFailed;
        },
        OK,
      ),
    onRemove: (id: string): Promise<Outcome> =>
      runDetail(
        async () => {
          await linksStore.remove(id);
          if (lock.isMounted()) setTaskLinks((current) => (current === null ? current : current.filter((link) => link.id !== id)));
        },
        () => LINK_MESSAGES.removeFailed,
        OK,
      ),
  };

  // After a failed start or stop the screen re-reads once, inside the lock; a failed re-read changes nothing.
  const rereadTime = (): Promise<void> =>
    timeStore
      .list()
      .then((data) => {
        if (lock.isMounted()) applyTime(data);
      })
      .catch(() => {
        // a failed re-read changes nothing
      });

  const time = {
    onStart: (taskId: string): Promise<Outcome> =>
      runTime(TIME_MESSAGES.saveFailed, async () => {
        try {
          const started = await timeStore.start(taskId);
          if (!lock.isMounted()) return;
          setTimers((current) => [...current.filter((timer) => timer.taskId !== taskId), started.timer]);
          setClock({ serverMs: Date.parse(started.now), clientMs: Date.now() });
        } catch (error) {
          await rereadTime();
          throw error;
        }
      }),
    onStop: (taskId: string): Promise<Outcome> =>
      runTime(TIME_MESSAGES.saveFailed, async () => {
        try {
          const entry = await timeStore.stop(taskId);
          if (!lock.isMounted()) return;
          setTimers((current) => current.filter((timer) => timer.taskId !== taskId));
          setTimeEntries((current) => placeEntry(current, entry));
        } catch (error) {
          await rereadTime();
          throw error;
        }
      }),
    onAdd: (taskId: string, minutes: number, date: string): Promise<Outcome> =>
      runTime(TIME_MESSAGES.saveFailed, async () => {
        const entry = await timeStore.add(taskId, minutes, date);
        if (lock.isMounted()) setTimeEntries((current) => placeEntry(current, entry));
      }),
    onRemove: (id: string): Promise<Outcome> =>
      runTime(TIME_MESSAGES.deleteFailed, async () => {
        await timeStore.remove(id);
        if (lock.isMounted()) setTimeEntries((current) => current.filter((entry) => entry.id !== id));
      }),
  };

  return {
    items,
    notes,
    timeEntries,
    timers,
    taskLinks,
    clock,
    setItems,
    setTaskLinks,
    hydrate,
    forgetTask,
    checklist,
    noteActions,
    linkActions,
    time,
  };
}
