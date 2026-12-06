"use client";

import { useEffect, useRef, useState } from "react";
import { ASK_MESSAGES, askedAboutLine, checkQuestion, courseEmptyMessage, isPostSource, type AskSource } from "@/lib/admin/ask";
import { createHttpAskStore } from "@/lib/admin/askClient";
import { groupNotes, NOTE_MESSAGES, type CourseGroup } from "@/lib/admin/notes";
import { createHttpNotesStore } from "@/lib/admin/notesClient";
import { buttonStyle, FieldError, fieldProps, groupStyle, inputStyle, labelStyle, legendStyle, Notice } from "./formParts";
import { EditorHeading } from "./SaveIndicator";

const store = createHttpAskStore();
const notesStore = createHttpNotesStore();

type Courses = { kind: "loading" } | { kind: "ready"; groups: CourseGroup[] } | { kind: "failed" };

type Shown =
  | { kind: "none" }
  | { kind: "waiting" }
  | { kind: "answered"; question: string; course: string; answer: string; sources: AskSource[] }
  | { kind: "not-covered" }
  | { kind: "course-empty"; course: string }
  | { kind: "failed" };

const textStyle: React.CSSProperties = { minWidth: 0, overflowWrap: "anywhere", margin: 0, color: "var(--foreground)" };

const optionStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 8,
  minWidth: 0,
  minHeight: 44,
  overflowWrap: "anywhere",
  color: "var(--foreground)",
};
const radioStyle: React.CSSProperties = { flex: "none" };
const optionTextStyle: React.CSSProperties = { minWidth: 0, overflowWrap: "anywhere" };

export default function AskPanel(props: {
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
  onAnswered: () => void;
}): React.JSX.Element {
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState<Shown>({ kind: "none" });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const [courses, setCourses] = useState<Courses>({ kind: "loading" });
  const [selected, setSelected] = useState("");

  useEffect(() => {
    let active = true;
    notesStore
      .list()
      .then((notes) => {
        if (active) setCourses({ kind: "ready", groups: groupNotes(notes) });
      })
      .catch(() => {
        if (active) setCourses({ kind: "failed" });
      });
    return () => {
      active = false;
    };
  }, []);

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
    const group = courses.kind === "ready" ? courses.groups.find((entry) => entry.key === selected) : undefined;
    const label = group?.label;
    const course = label ?? ASK_MESSAGES.allCourses;
    setFieldError(undefined);
    setShown({ kind: "waiting" });
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await store.ask(question, label);
      if (result.kind === "answered" || result.kind === "not-covered") props.onAnswered();
      if (!mountedRef.current) return;
      if (result.kind === "answered") {
        setShown({ kind: "answered", question, course, answer: result.answer, sources: result.sources });
      } else if (result.kind === "course-empty") {
        setShown({ kind: "course-empty", course });
      } else {
        setShown({ kind: "not-covered" });
      }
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
        {courses.kind === "failed" ? (
          <Notice kind="alert" text={NOTE_MESSAGES.loadFailed} />
        ) : (
          <fieldset disabled={busy} style={groupStyle}>
            <legend style={legendStyle}>Course</legend>
            <label style={optionStyle}>
              <input
                type="radio"
                name="ask-course"
                value=""
                checked={selected === ""}
                onChange={() => setSelected("")}
                style={radioStyle}
              />
              <span style={optionTextStyle}>{ASK_MESSAGES.allCourses}</span>
            </label>
            {courses.kind === "ready"
              ? courses.groups.map((group) => (
                  <label key={group.key} style={optionStyle}>
                    <input
                      type="radio"
                      name="ask-course"
                      value={group.key}
                      checked={selected === group.key}
                      onChange={() => setSelected(group.key)}
                      style={radioStyle}
                    />
                    <span style={optionTextStyle}>{group.label}</span>
                  </label>
                ))
              : null}
          </fieldset>
        )}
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
          <button type="submit" style={buttonStyle} disabled={busy || courses.kind === "failed" || text.trim() === ""}>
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
      {shown.kind === "course-empty" ? (
        <p role="status" style={{ ...textStyle, color: "var(--muted)" }}>
          {courseEmptyMessage(shown.course)}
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
            <p style={{ ...textStyle, color: "var(--foreground-soft)" }}>{askedAboutLine(shown.course)}</p>
            <p style={{ ...textStyle, whiteSpace: "pre-wrap" }}>{shown.answer}</p>
          </div>
          <h4 style={textStyle}>Sources</h4>
          <ul
            aria-label="Sources"
            style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}
          >
            {shown.sources.map((source) =>
              isPostSource(source) ? (
                <li
                  key={"post:" + source.id}
                  style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", minWidth: 0 }}
                >
                  <button
                    type="button"
                    style={{ ...buttonStyle, textAlign: "left", minWidth: 0, overflowWrap: "anywhere" }}
                    onClick={() => props.onOpenPost(source.id)}
                  >
                    {source.title}
                  </button>
                  <span style={{ ...textStyle, color: "var(--foreground)" }}>{"Post: " + source.status}</span>
                </li>
              ) : (
                <li
                  key={"note:" + source.id}
                  style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", minWidth: 0 }}
                >
                  <button
                    type="button"
                    style={{ ...buttonStyle, textAlign: "left", minWidth: 0, overflowWrap: "anywhere" }}
                    onClick={() => props.onOpenNote(source.id)}
                  >
                    {source.title}
                  </button>
                  <span style={{ ...textStyle, color: "var(--foreground)" }}>{source.course}</span>
                </li>
              ),
            )}
          </ul>
        </>
      ) : null}
    </section>
  );
}
