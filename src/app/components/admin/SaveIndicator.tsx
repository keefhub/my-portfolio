import type React from "react";
import { SAVE_STATE_TEXT, type SaveState } from "@/lib/admin/saveState";

const base: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 28,
  padding: "2px 10px",
  borderRadius: "var(--radius-md)",
  background: "var(--surface-alt)",
  fontSize: "0.875rem",
  overflowWrap: "anywhere",
  minWidth: 0,
  boxSizing: "border-box",
};

const byState: Record<SaveState, React.CSSProperties> = {
  saved: { color: "var(--foreground-soft)", border: "1px solid var(--border-strong)" },
  unsaved: { color: "var(--foreground)", fontWeight: 600, border: "1px solid var(--accent-secondary)" },
};

export function SaveIndicator(props: { state: SaveState }): React.JSX.Element {
  return (
    <span data-save-state={props.state} aria-live="polite" aria-atomic="true" style={{ ...base, ...byState[props.state] }}>
      {SAVE_STATE_TEXT[props.state]}
    </span>
  );
}

export function EditorHeading(props: { heading: string; state: SaveState | null }): React.JSX.Element {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, minWidth: 0 }}>
      <h2 style={{ margin: 0, color: "var(--foreground)" }}>{props.heading}</h2>
      {props.state === null ? null : <SaveIndicator state={props.state} />}
    </div>
  );
}
