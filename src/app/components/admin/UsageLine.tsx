"use client";

import { useEffect, useState } from "react";
import { figureText, USAGE_LABELS, USAGE_MESSAGES, type UsageFigures } from "@/lib/admin/usage";
import { createHttpUsageStore } from "@/lib/admin/usageClient";
import { Notice } from "./formParts";

const store = createHttpUsageStore();

type Shown = { kind: "loading" } | { kind: "ready"; figures: UsageFigures } | { kind: "failed" };

const regionStyle: React.CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-sm)",
  padding: 16,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

const rowStyle: React.CSSProperties = { display: "flex", flexWrap: "wrap", columnGap: 16, rowGap: 4, margin: 0, minWidth: 0 };

const figureStyle: React.CSSProperties = { color: "var(--foreground)", fontSize: 16, overflowWrap: "anywhere", minWidth: 0 };

export default function UsageLine(props: { refreshKey: number }): React.JSX.Element {
  const [shown, setShown] = useState<Shown>({ kind: "loading" });
  const { refreshKey } = props;

  useEffect(() => {
    let active = true;
    store
      .read()
      .then((figures) => {
        if (active) setShown({ kind: "ready", figures });
      })
      .catch(() => {
        if (active) setShown({ kind: "failed" });
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  return (
    <section aria-label="Usage" style={regionStyle}>
      {shown.kind === "loading" ? (
        <p style={{ ...rowStyle, color: "var(--foreground)" }}>{USAGE_MESSAGES.loading}</p>
      ) : null}
      {shown.kind === "failed" ? <Notice kind="alert" text={USAGE_MESSAGES.loadFailed} /> : null}
      {shown.kind === "ready" ? (
        <>
          <p style={rowStyle}>
            <span style={figureStyle}>{figureText(USAGE_LABELS.questionsToday, shown.figures.questions.today)}</span>
            <span style={figureStyle}>{figureText(USAGE_LABELS.questionsMonth, shown.figures.questions.month)}</span>
          </p>
          <p style={rowStyle}>
            <span style={figureStyle}>{figureText(USAGE_LABELS.studyToday, shown.figures.study.today)}</span>
            <span style={figureStyle}>{figureText(USAGE_LABELS.studyMonth, shown.figures.study.month)}</span>
          </p>
        </>
      ) : null}
    </section>
  );
}
