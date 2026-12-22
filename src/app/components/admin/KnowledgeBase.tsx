"use client";

import { useState } from "react";
import AskPanel from "./AskPanel";
import { useLeaveGuard } from "./LeaveGuard";
import NotesEditor from "./NotesEditor";
import StudyPanel from "./StudyPanel";
import styles from "./notes.module.css";
import UsageLine from "./UsageLine";

type Area = "notes" | "ask" | "study";

const AREAS: { area: Area; label: string }[] = [
  { area: "notes", label: "Notes" },
  { area: "ask", label: "Ask" },
  { area: "study", label: "Study" },
];

export default function KnowledgeBase(props: { onOpenPost: (slug: string) => void; onOpenTask: (id: string) => void; openNoteId?: string | null }): React.JSX.Element {
  const { confirmLeave } = useLeaveGuard();
  const [area, setArea] = useState<Area>("notes");
  const [usageVersion, setUsageVersion] = useState(0);
  const [notes, setNotes] = useState<{ key: number; openId: string | null }>({ key: 0, openId: props.openNoteId ?? null });

  const choose = (next: Area): void => {
    if (area === next) return;
    if (next === "notes") {
      setNotes((previous) => ({ key: previous.key + 1, openId: null }));
      setArea("notes");
    } else {
      confirmLeave(() => setArea(next));
    }
  };

  const openNote = (id: string): void => {
    setNotes((previous) => ({ key: previous.key + 1, openId: id }));
    setArea("notes");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
      <UsageLine refreshKey={usageVersion} />
      <div role="group" aria-label="Knowledge base areas" className={styles.segmented}>
        {AREAS.map((entry) => (
          <button
            key={entry.area}
            type="button"
            aria-pressed={area === entry.area}
            className={styles.segment}
            onClick={() => choose(entry.area)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {area === "notes" ? (
        <NotesEditor key={notes.key} openNoteId={notes.openId} />
      ) : area === "ask" ? (
        <AskPanel onOpenNote={openNote} onOpenPost={props.onOpenPost} onOpenTask={props.onOpenTask} onAnswered={() => setUsageVersion((version) => version + 1)} />
      ) : (
        <StudyPanel onOpenNote={openNote} onGenerated={() => setUsageVersion((version) => version + 1)} />
      )}
    </div>
  );
}
