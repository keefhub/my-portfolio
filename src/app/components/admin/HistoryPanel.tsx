"use client";

import { useEffect, useRef, useState } from "react";
import {
  HISTORY_MESSAGES,
  PROFILE_HISTORY_MESSAGES,
  savedAtLabel,
  type HistoryTarget,
  type HistoryVersion,
} from "@/lib/admin/history";
import { loadHistory, loadNoteHistory, loadProfileHistory } from "@/lib/admin/historyClient";
import { buttonStyle, errorStyle, statusStyle } from "./formParts";

type LoadState = "loading" | "failed" | "ready";

const listStyle: React.CSSProperties = {
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: 8,
  minWidth: 0,
};

const rowStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
  minWidth: 0,
  overflowWrap: "anywhere",
  padding: "8px 12px",
  border: "1px solid var(--border-strong)",
  borderRadius: "var(--radius-md)",
  background: "var(--surface-alt)",
  color: "var(--foreground)",
};

const textStyle: React.CSSProperties = {
  color: "var(--foreground)",
  minWidth: 0,
  overflowWrap: "anywhere",
};

const tagStyle: React.CSSProperties = {
  color: "var(--foreground-soft)",
  fontSize: "0.875rem",
  minWidth: 0,
  overflowWrap: "anywhere",
};

export default function HistoryPanel(props: {
  section: HistoryTarget;
  entryId: string;
  refreshKey: number;
  unsaved: boolean;
  busy: boolean;
  onRestore: (versionId: string) => Promise<boolean>;
}): React.JSX.Element {
  const { section, entryId, refreshKey, unsaved, busy, onRestore } = props;
  const [state, setState] = useState<LoadState>("loading");
  const [versions, setVersions] = useState<HistoryVersion[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const requestRef = useRef(0);

  useEffect(() => {
    requestRef.current += 1;
    const mine = requestRef.current;
    const request =
      section === "profile"
        ? loadProfileHistory()
        : section === "study-notes"
          ? loadNoteHistory(entryId)
          : loadHistory(section, entryId);
    request.then(
      (loaded) => {
        if (requestRef.current !== mine) return;
        setVersions(loaded);
        setState("ready");
      },
      () => {
        if (requestRef.current !== mine) return;
        setState("failed");
      },
    );
  }, [section, entryId, refreshKey]);

  useEffect(() => {
    return () => {
      requestRef.current += 1;
    };
  }, []);

  async function confirm(versionId: string): Promise<void> {
    setWorking(true);
    try {
      await onRestore(versionId);
    } finally {
      setWorking(false);
      setAsking(null);
    }
  }

  let content: React.JSX.Element;
  if (state === "loading") {
    content = (
      <p role="status" style={statusStyle}>
        {HISTORY_MESSAGES.loading}
      </p>
    );
  } else if (state === "failed") {
    content = (
      <p role="alert" style={errorStyle}>
        {HISTORY_MESSAGES.loadFailed}
      </p>
    );
  } else if (versions.length === 0) {
    content = <p style={statusStyle}>
        {section === "profile" ? PROFILE_HISTORY_MESSAGES.empty : HISTORY_MESSAGES.empty}
      </p>;
  } else {
    content = (
      <ul aria-label={HISTORY_MESSAGES.listLabel} style={listStyle}>
        {versions.map((version) => (
          <li key={version.id} style={rowStyle}>
            <time dateTime={version.savedAt} style={textStyle}>
              {savedAtLabel(version.savedAt)}
            </time>
            <span style={textStyle}>{version.title}</span>
            {version.status !== null && (
              <span style={tagStyle}>{version.status}</span>
            )}
            {version.current ? (
              <span style={tagStyle}>{HISTORY_MESSAGES.current}</span>
            ) : (
              <button
                type="button"
                style={buttonStyle}
                disabled={busy || working}
                onClick={() => setAsking(version.id)}
              >
                {HISTORY_MESSAGES.restore}
              </button>
            )}
            {asking === version.id && !version.current && (
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 8,
                  minWidth: 0,
                  flexBasis: "100%",
                }}
              >
                <p style={{ ...textStyle, margin: 0 }}>
                  {section === "profile"
                    ? PROFILE_HISTORY_MESSAGES.restoreQuestion(unsaved)
                    : HISTORY_MESSAGES.restoreQuestion(unsaved)}
                </p>
                <button
                  type="button"
                  style={buttonStyle}
                  disabled={busy || working}
                  onClick={() => void confirm(version.id)}
                >
                  {HISTORY_MESSAGES.confirmRestore}
                </button>
                <button
                  type="button"
                  style={buttonStyle}
                  disabled={busy || working}
                  onClick={() => setAsking(null)}
                >
                  {HISTORY_MESSAGES.cancelRestore}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section
      role="region"
      aria-label={HISTORY_MESSAGES.region}
      style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}
    >
      {content}
    </section>
  );
}
