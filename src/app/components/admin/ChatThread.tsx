"use client";

import { ASK_MESSAGES, askedAboutLine, isPostSource } from "@/lib/admin/ask";
import { CHAT_MESSAGES } from "@/lib/admin/chats";
import {
  buttonStyle,
  mutedTextStyle,
  plainTextStyle,
  rowStyle,
  softTextStyle,
  tightListStyle,
} from "./formParts";
import type { Outcome, Turn, Writing } from "./useAskChat";

const replyTextStyle: React.CSSProperties = {
  ...plainTextStyle,
  whiteSpace: "pre-wrap",
  minWidth: 0,
  overflowWrap: "anywhere",
};

const boxStyle: React.CSSProperties = {
  ...plainTextStyle,
  display: "flex",
  flexDirection: "column",
  gap: 12,
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-md)",
  padding: 16,
  background: "var(--surface)",
  minWidth: 0,
};

const columnStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 16,
  minWidth: 0,
};

type Source = Extract<Outcome, { kind: "answered" }>["sources"][number];

// One row of a turn's Sources list: a button that opens the note or post, or plain text when it is gone.
function SourceRow(props: {
  source: Source;
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
}): React.JSX.Element {
  const { source } = props;
  const post = isPostSource(source);
  const label = post ? "Post: " + source.status : source.course;
  if (source.available === false) {
    return (
      <li style={rowStyle}>
        <span style={softTextStyle}>{source.title}</span>
        <span style={plainTextStyle}>{label}</span>
        <span style={mutedTextStyle}>
          {CHAT_MESSAGES.sourceGone}
        </span>
      </li>
    );
  }
  return (
    <li style={rowStyle}>
      <button
        type="button"
        style={{
          ...buttonStyle,
          textAlign: "left",
          minWidth: 0,
          overflowWrap: "anywhere",
        }}
        onClick={() =>
          post
            ? props.onOpenPost(source.id)
            : props.onOpenNote(source.id)
        }
      >
        {source.title}
      </button>
      <span style={plainTextStyle}>
        {label}
      </span>
    </li>
  );
}

// The thread: the finished turns and, last, the turn whose reply is being written.
export default function ChatThread(props: {
  turns: Turn[];
  writing: Writing | null;
  newestRef: React.RefObject<HTMLLIElement | null>;
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
}): React.JSX.Element | null {
  const { turns, writing, newestRef } = props;
  if (turns.length === 0 && writing === null) return null;
  return (
    <ol
      aria-label="Chat"
      style={{ ...columnStyle, listStyle: "none", padding: 0, margin: 0 }}
    >
      {turns.map((turn, index) => (
        <li
          key={turn.id}
          ref={
            writing === null && index === turns.length - 1
              ? newestRef
              : undefined
          }
          style={columnStyle}
        >
          {turn.outcome.kind === "answered" ? (
            <>
              <div role="region" aria-label="Answer" style={boxStyle}>
                <p style={softTextStyle}>{turn.question}</p>
                <p style={softTextStyle}>{askedAboutLine(turn.courses)}</p>
                <p style={replyTextStyle}>{turn.outcome.answer}</p>
              </div>
              <h4 style={plainTextStyle}>Sources</h4>
              <ul
                aria-label="Sources"
                style={tightListStyle}
              >
                {turn.outcome.sources.map((source) => (
                  <SourceRow
                    key={(isPostSource(source) ? "post:" : "note:") + source.id}
                    source={source}
                    onOpenNote={props.onOpenNote}
                    onOpenPost={props.onOpenPost}
                  />
                ))}
              </ul>
            </>
          ) : (
            <>
              <p style={softTextStyle}>{turn.question}</p>
              <p style={softTextStyle}>{askedAboutLine(turn.courses)}</p>
              <p role="status" style={mutedTextStyle}>
                {ASK_MESSAGES.notCovered}
              </p>
            </>
          )}
        </li>
      ))}
      {writing !== null ? (
        <li ref={newestRef} style={columnStyle}>
          <p style={softTextStyle}>{writing.question}</p>
          <p style={softTextStyle}>{askedAboutLine(writing.courses)}</p>
          {writing.text !== "" ? (
            <div
              role="region"
              aria-label="Reply being written"
              aria-busy="true"
              style={boxStyle}
            >
              <p style={replyTextStyle}>{writing.text}</p>
            </div>
          ) : null}
        </li>
      ) : null}
    </ol>
  );
}
