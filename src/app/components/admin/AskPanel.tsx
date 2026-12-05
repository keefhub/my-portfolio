"use client";

import { useEffect, useRef, useState } from "react";
import { ASK_MESSAGES, checkQuestion, type AskSource } from "@/lib/admin/ask";
import { createHttpAskStore } from "@/lib/admin/askClient";
import { buttonStyle, FieldError, fieldProps, inputStyle, labelStyle, Notice } from "./formParts";
import { EditorHeading } from "./SaveIndicator";

const store = createHttpAskStore();

type Shown =
  | { kind: "none" }
  | { kind: "waiting" }
  | { kind: "answered"; question: string; answer: string; sources: AskSource[] }
  | { kind: "not-covered" }
  | { kind: "failed" };

const textStyle: React.CSSProperties = { minWidth: 0, overflowWrap: "anywhere", margin: 0, color: "var(--foreground)" };

export default function AskPanel(props: { onOpenNote: (id: string) => void }): React.JSX.Element {
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState<Shown>({ kind: "none" });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busyRef.current) return;
    const check = checkQuestion(text);
    if (!check.ok) {
      if (check.reason === "too-long") setFieldError(ASK_MESSAGES.tooLong);
      return;
    }
    const question = check.question;
    setFieldError(undefined);
    setShown({ kind: "waiting" });
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await store.ask(question);
      if (!mountedRef.current) return;
      setShown(
        result.kind === "answered"
          ? { kind: "answered", question, answer: result.answer, sources: result.sources }
          : { kind: "not-covered" },
      );
    } catch {
      if (mountedRef.current) setShown({ kind: "failed" });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <section aria-label="Ask your notes" style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
      <EditorHeading heading="Knowledge base" state={null} />
      <h3 style={{ ...textStyle }}>Ask your notes</h3>
      <form noValidate onSubmit={(event) => void submit(event)} style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <label htmlFor="ask-question" style={labelStyle}>
            Your question
          </label>
          <textarea
            id="ask-question"
            rows={3}
            value={text}
            disabled={busy}
            style={{ ...inputStyle, resize: "vertical" }}
            onChange={(event) => setText(event.target.value)}
            {...fieldProps("ask-question-error", fieldError)}
          />
          <FieldError id="ask-question-error" text={fieldError} />
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button type="submit" style={buttonStyle} disabled={busy || text.trim() === ""}>
            Ask
          </button>
        </div>
      </form>
      {shown.kind === "waiting" ? (
        <p role="status" style={{ ...textStyle, color: "var(--muted)" }}>
          {ASK_MESSAGES.waiting}
        </p>
      ) : null}
      {shown.kind === "not-covered" ? (
        <p role="status" style={{ ...textStyle, color: "var(--muted)" }}>
          {ASK_MESSAGES.notCovered}
        </p>
      ) : null}
      {shown.kind === "failed" ? <Notice kind="alert" text={ASK_MESSAGES.unavailable} /> : null}
      {shown.kind === "answered" ? (
        <>
          <div
            role="region"
            aria-label="Answer"
            style={{
              ...textStyle,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              padding: 16,
              background: "var(--surface)",
            }}
          >
            <p style={{ ...textStyle, color: "var(--foreground-soft)" }}>{shown.question}</p>
            <p style={{ ...textStyle, whiteSpace: "pre-wrap" }}>{shown.answer}</p>
          </div>
          <h4 style={textStyle}>Sources</h4>
          <ul
            aria-label="Sources"
            style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}
          >
            {shown.sources.map((source) => (
              <li key={source.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", minWidth: 0 }}>
                <button
                  type="button"
                  style={{ ...buttonStyle, textAlign: "left", minWidth: 0, overflowWrap: "anywhere" }}
                  onClick={() => props.onOpenNote(source.id)}
                >
                  {source.title}
                </button>
                <span style={{ ...textStyle, color: "var(--foreground)" }}>{source.course}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
