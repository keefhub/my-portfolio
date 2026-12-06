"use client";

import { useState } from "react";
import AskPanel from "./AskPanel";
import { buttonStyle } from "./formParts";
import { useLeaveGuard } from "./LeaveGuard";
import NotesEditor from "./NotesEditor";
import UsageLine from "./UsageLine";

type Area = "notes" | "ask";

const pressedStyle: React.CSSProperties = {
  ...buttonStyle,
  background: "var(--accent-primary)",
  color: "var(--on-accent-primary)",
  borderColor: "var(--accent-primary)",
};

export default function KnowledgeBase(props: { onOpenPost: (slug: string) => void }): React.JSX.Element {
  const { confirmLeave } = useLeaveGuard();
  const [area, setArea] = useState<Area>("notes");
  const [usageVersion, setUsageVersion] = useState(0);
  const [notes, setNotes] = useState<{ key: number; openId: string | null }>({ key: 0, openId: null });

  const chooseNotes = (): void => {
    if (area === "notes") return;
    setNotes((previous) => ({ key: previous.key + 1, openId: null }));
    setArea("notes");
  };

  const chooseAsk = (): void => {
    if (area === "ask") return;
    confirmLeave(() => setArea("ask"));
  };

  const openNote = (id: string): void => {
    setNotes((previous) => ({ key: previous.key + 1, openId: id }));
    setArea("notes");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
      <UsageLine refreshKey={usageVersion} />
      <div role="group" aria-label="Knowledge base areas" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="button" aria-pressed={area === "notes"} style={area === "notes" ? pressedStyle : buttonStyle} onClick={chooseNotes}>
          Notes
        </button>
        <button type="button" aria-pressed={area === "ask"} style={area === "ask" ? pressedStyle : buttonStyle} onClick={chooseAsk}>
          Ask
        </button>
      </div>
      {area === "notes" ? <NotesEditor key={notes.key} openNoteId={notes.openId} /> : (
        <AskPanel onOpenNote={openNote} onOpenPost={props.onOpenPost} onAnswered={() => setUsageVersion((version) => version + 1)} />
      )}
    </div>
  );
}
