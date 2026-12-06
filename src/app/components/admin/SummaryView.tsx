"use client";

import type { StudySource } from "@/lib/admin/study";
import { buttonStyle } from "./formParts";

const textStyle: React.CSSProperties = { minWidth: 0, overflowWrap: "anywhere", margin: 0, color: "var(--foreground)" };

const sourceButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  font: "inherit",
  textAlign: "left",
  minWidth: 0,
  overflowWrap: "anywhere",
};

export default function SummaryView(props: {
  text: string;
  sources: StudySource[];
  onOpenNote: (id: string) => void;
}): React.JSX.Element {
  return (
    <article
      aria-label="Summary"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        minWidth: 0,
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-md)",
        padding: 16,
        background: "var(--surface)",
      }}
    >
      <p style={{ ...textStyle, whiteSpace: "pre-wrap" }}>{props.text}</p>
      <h4 style={textStyle}>Sources</h4>
      <ul
        aria-label="Sources"
        style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}
      >
        {props.sources.map((source) => (
          <li key={source.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", minWidth: 0 }}>
            <button type="button" style={sourceButtonStyle} onClick={() => props.onOpenNote(source.id)}>
              {source.title}
            </button>
            <span style={textStyle}>{source.course}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}
