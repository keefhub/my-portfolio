"use client";

import { useEffect, useRef, useState } from "react";
import {
  ASK_MESSAGES,
  askedAboutLine,
  checkQuestion,
  courseEmptyMessage,
  isPostSource,
  type AskSource,
} from "@/lib/admin/ask";
import { createHttpAskStore } from "@/lib/admin/askClient";
import {
  courseKey,
  groupNotes,
  NOTE_MESSAGES,
  type CourseGroup,
} from "@/lib/admin/notes";
import { createHttpNotesStore } from "@/lib/admin/notesClient";
import {
  buttonStyle,
  FieldError,
  fieldProps,
  groupStyle,
  inputStyle,
  labelStyle,
  legendStyle,
  Notice,
  optionStyle,
  optionTextStyle,
  plainTextStyle,
  radioStyle,
} from "./formParts";
import { EditorHeading } from "./SaveIndicator";

const store = createHttpAskStore();
const notesStore = createHttpNotesStore();

type Courses =
  | { kind: "loading" }
  | { kind: "ready"; groups: CourseGroup[] }
  | { kind: "failed" };

type Shown =
  | { kind: "none" }
  | { kind: "waiting" }
  | {
      kind: "answered";
      question: string;
      courses: string[];
      answer: string;
      sources: AskSource[];
    }
  | { kind: "not-covered" }
  | { kind: "course-empty"; courses: string[] }
  | { kind: "failed" };

const mutedTextStyle: React.CSSProperties = {
  ...plainTextStyle,
  color: "var(--muted)",
};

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
  const [picked, setPicked] = useState<string[]>([]);
  const [filter, setFilter] = useState("");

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

  const submit = async (
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    if (busyRef.current) return;
    const check = checkQuestion(text);
    if (!check.ok) {
      if (check.reason === "too-long") setFieldError(ASK_MESSAGES.tooLong);
      return;
    }
    const question = check.question;
    const labels: string[] =
      courses.kind === "ready"
        ? picked.flatMap((key) => {
            const group = courses.groups.find((entry) => entry.key === key);
            return group ? [group.label] : [];
          })
        : [];
    setFieldError(undefined);
    setShown({ kind: "waiting" });
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await store.ask(question, labels);
      if (result.kind === "answered" || result.kind === "not-covered")
        props.onAnswered();
      if (!mountedRef.current) return;
      if (result.kind === "answered") {
        setShown({
          kind: "answered",
          question,
          courses: labels,
          answer: result.answer,
          sources: result.sources,
        });
      } else if (result.kind === "course-empty") {
        setShown({ kind: "course-empty", courses: labels });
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

  const groups = courses.kind === "ready" ? courses.groups : [];
  const filterKey = courseKey(filter);
  const visible = groups.filter((group) => group.key.includes(filterKey));

  return (
    <section
      aria-label="Ask your notes"
      style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}
    >
      <EditorHeading heading="Knowledge base" state={null} />
      <h3 style={plainTextStyle}>Ask your notes</h3>
      <form
        noValidate
        onSubmit={(event) => void submit(event)}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          minWidth: 0,
        }}
      >
        {courses.kind === "failed" ? (
          <Notice kind="alert" text={NOTE_MESSAGES.loadFailed} />
        ) : (
          <fieldset disabled={busy} style={groupStyle}>
            <legend style={legendStyle}>Courses</legend>
            {groups.length > 0 ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  minWidth: 0,
                }}
              >
                <label htmlFor="ask-course-filter" style={labelStyle}>
                  Filter courses
                </label>
                <input
                  id="ask-course-filter"
                  type="text"
                  autoComplete="off"
                  value={filter}
                  style={inputStyle}
                  onChange={(event) => setFilter(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                />
              </div>
            ) : null}
            {picked.length > 0 ? (
              <>
                <ul
                  aria-label="Picked courses"
                  style={{
                    listStyle: "none",
                    padding: 0,
                    margin: 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    minWidth: 0,
                  }}
                >
                  {picked.map((key) => {
                    const label =
                      groups.find((group) => group.key === key)?.label ?? key;
                    return (
                      <li
                        key={key}
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: 8,
                          alignItems: "center",
                          minWidth: 0,
                        }}
                      >
                        <span
                          style={{
                            ...optionTextStyle,
                            minWidth: 0,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {label}
                        </span>
                        <button
                          type="button"
                          style={buttonStyle}
                          onClick={() =>
                            setPicked((current) =>
                              current.filter((entry) => entry !== key),
                            )
                          }
                        >
                          {"Remove " + label}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div style={{ minWidth: 0 }}>
                  <button
                    type="button"
                    style={buttonStyle}
                    onClick={() => setPicked([])}
                  >
                    Clear
                  </button>
                </div>
              </>
            ) : (
              <p style={mutedTextStyle}>
                No course picked: every note and post is searched.
              </p>
            )}
            {groups.length > 0 ? (
              <ul
                aria-label="Course options"
                style={{
                  listStyle: "none",
                  padding: 0,
                  margin: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  minWidth: 0,
                }}
              >
                {visible.map((group) => (
                  <li key={group.key} style={{ minWidth: 0 }}>
                    <label style={{ ...optionStyle, minWidth: 0 }}>
                      <input
                        type="checkbox"
                        checked={picked.includes(group.key)}
                        onChange={() =>
                          setPicked((current) =>
                            current.includes(group.key)
                              ? current.filter((entry) => entry !== group.key)
                              : [...current, group.key],
                          )
                        }
                        style={radioStyle}
                      />
                      <span
                        style={{
                          ...optionTextStyle,
                          minWidth: 0,
                          overflowWrap: "anywhere",
                        }}
                      >
                        {group.label}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}
            {filterKey !== "" && visible.length === 0 ? (
              <p role="status" style={mutedTextStyle}>
                No course matches
              </p>
            ) : null}
          </fieldset>
        )}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            minWidth: 0,
          }}
        >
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
          <button
            type="submit"
            style={buttonStyle}
            disabled={busy || courses.kind === "failed" || text.trim() === ""}
          >
            Ask
          </button>
        </div>
      </form>
      {shown.kind === "waiting" ? (
        <p role="status" style={mutedTextStyle}>
          {ASK_MESSAGES.waiting}
        </p>
      ) : null}
      {shown.kind === "not-covered" ? (
        <p role="status" style={mutedTextStyle}>
          {ASK_MESSAGES.notCovered}
        </p>
      ) : null}
      {shown.kind === "course-empty" ? (
        <p role="status" style={mutedTextStyle}>
          {courseEmptyMessage(shown.courses)}
        </p>
      ) : null}
      {shown.kind === "failed" ? (
        <Notice kind="alert" text={ASK_MESSAGES.unavailable} />
      ) : null}
      {shown.kind === "answered" ? (
        <>
          <div
            role="region"
            aria-label="Answer"
            style={{
              ...plainTextStyle,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              padding: 16,
              background: "var(--surface)",
            }}
          >
            <p style={{ ...plainTextStyle, color: "var(--foreground-soft)" }}>
              {shown.question}
            </p>
            <p style={{ ...plainTextStyle, color: "var(--foreground-soft)" }}>
              {askedAboutLine(shown.courses)}
            </p>
            <p style={{ ...plainTextStyle, whiteSpace: "pre-wrap" }}>
              {shown.answer}
            </p>
          </div>
          <h4 style={plainTextStyle}>Sources</h4>
          <ul
            aria-label="Sources"
            style={{
              listStyle: "none",
              padding: 0,
              margin: 0,
              display: "flex",
              flexDirection: "column",
              gap: 8,
              minWidth: 0,
            }}
          >
            {shown.sources.map((source) => {
              const post = isPostSource(source);
              return (
                <li
                  key={(post ? "post:" : "note:") + source.id}
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 8,
                    alignItems: "center",
                    minWidth: 0,
                  }}
                >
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
                    {post ? "Post: " + source.status : source.course}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
