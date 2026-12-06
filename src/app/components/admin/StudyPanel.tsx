"use client";

import { useEffect, useRef, useState } from "react";
import { groupNotes, NOTE_MESSAGES, type CourseGroup } from "@/lib/admin/notes";
import { createHttpNotesStore } from "@/lib/admin/notesClient";
import {
  checkTopic,
  STUDY_KIND_LABELS,
  STUDY_KINDS,
  STUDY_MESSAGES,
  type StudyItem,
  type StudyKind,
  type StudySource,
} from "@/lib/admin/study";
import { createHttpStudyStore, StudyNotSetUpError } from "@/lib/admin/studyClient";
import { SUMMARY_MESSAGES } from "@/lib/admin/summary";
import { createHttpSummaryStore, SummaryNotSetUpError } from "@/lib/admin/summaryClient";
import { buttonStyle, FieldError, fieldProps, groupStyle, inputStyle, labelStyle, legendStyle, Notice } from "./formParts";
import { EditorHeading } from "./SaveIndicator";
import SummaryView from "./SummaryView";

const store = createHttpStudyStore();
const summaryStore = createHttpSummaryStore();
const notesStore = createHttpNotesStore();

const ALL_COURSES = "All courses";

type Courses = { kind: "loading" } | { kind: "ready"; groups: CourseGroup[] } | { kind: "failed" };

type Shown =
  | { kind: "none" }
  | { kind: "waiting" }
  | { kind: "generated"; mode: StudyKind; items: StudyItem[] }
  | { kind: "not-covered" }
  | { kind: "not-set-up" }
  | { kind: "failed" };

type SummaryShown =
  | { kind: "none" }
  | { kind: "waiting" }
  | { kind: "summary"; text: string; sources: StudySource[] }
  | { kind: "not-covered" }
  | { kind: "not-set-up" }
  | { kind: "failed" };

type Running = "none" | "quiz" | "summary";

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
const wrapButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  font: "inherit",
  textAlign: "left",
  minWidth: 0,
  overflowWrap: "anywhere",
};

function StudyItemRow(props: { item: StudyItem; onOpenNote: (id: string) => void }): React.JSX.Element {
  const { item } = props;
  const [open, setOpen] = useState(false);
  return (
    <li
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        minWidth: 0,
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-md)",
        padding: 16,
        background: "var(--surface)",
      }}
    >
      <p style={textStyle}>{item.prompt}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, minWidth: 0 }}>
        <button type="button" aria-expanded={open} style={wrapButtonStyle} onClick={() => setOpen((value) => !value)}>
          {open ? "Hide answer" : "Show answer"}
        </button>
      </div>
      {open ? <p style={{ ...textStyle, whiteSpace: "pre-wrap" }}>{item.answer}</p> : null}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", minWidth: 0 }}>
        <button type="button" style={wrapButtonStyle} onClick={() => props.onOpenNote(item.source.id)}>
          {item.source.title}
        </button>
        <span style={textStyle}>{item.source.course}</span>
      </div>
    </li>
  );
}

export default function StudyPanel(props: { onOpenNote: (id: string) => void; onGenerated: () => void }): React.JSX.Element {
  const [kind, setKind] = useState<StudyKind>("quiz");
  const [selected, setSelected] = useState("");
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState<Shown>({ kind: "none" });
  const [summaryShown, setSummaryShown] = useState<SummaryShown>({ kind: "none" });
  const [running, setRunning] = useState<Running>("none");
  const busy = running !== "none";
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const [courses, setCourses] = useState<Courses>({ kind: "loading" });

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

  // The checks of "Generate" and "Summarise" are the same: a topic that fits, and a course or a topic.
  const readInput = (): { course?: string; topic?: string } | null => {
    const check = checkTopic(text);
    if (!check.ok) {
      setFieldError(check.reason === "too-long" ? STUDY_MESSAGES.topicTooLong : STUDY_MESSAGES.needInput);
      return null;
    }
    const group = courses.kind === "ready" ? courses.groups.find((entry) => entry.key === selected) : undefined;
    const label = group?.label;
    if (check.topic === null && label === undefined) {
      setFieldError(STUDY_MESSAGES.needInput);
      return null;
    }
    const input: { course?: string; topic?: string } = {};
    if (label !== undefined) input.course = label;
    if (check.topic !== null) input.topic = check.topic;
    setFieldError(undefined);
    return input;
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busyRef.current) return;
    const input = readInput();
    if (input === null) return;
    const request: { kind: StudyKind; course?: string; topic?: string } = { kind, ...input };
    setSummaryShown({ kind: "none" });
    setShown({ kind: "waiting" });
    busyRef.current = true;
    setRunning("quiz");
    try {
      const result = await store.generate(request);
      props.onGenerated();
      if (!mountedRef.current) return;
      if (result.kind === "generated") {
        setShown({ kind: "generated", mode: result.mode, items: result.items });
      } else {
        setShown({ kind: "not-covered" });
      }
    } catch (error) {
      if (mountedRef.current) setShown({ kind: error instanceof StudyNotSetUpError ? "not-set-up" : "failed" });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setRunning("none");
    }
  };

  const summarise = async (): Promise<void> => {
    if (busyRef.current) return;
    const input = readInput();
    if (input === null) return;
    setShown({ kind: "none" });
    setSummaryShown({ kind: "waiting" });
    busyRef.current = true;
    setRunning("summary");
    try {
      const result = await summaryStore.summarise(input);
      props.onGenerated();
      if (!mountedRef.current) return;
      if (result.kind === "summary") {
        setSummaryShown({ kind: "summary", text: result.text, sources: result.sources });
      } else {
        setSummaryShown({ kind: "not-covered" });
      }
    } catch (error) {
      if (mountedRef.current) setSummaryShown({ kind: error instanceof SummaryNotSetUpError ? "not-set-up" : "failed" });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setRunning("none");
    }
  };

  return (
    <>
      <section aria-label="Study from your notes" style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
        <EditorHeading heading="Knowledge base" state={null} />
        <h3 style={textStyle}>Study from your notes</h3>
        <form
          noValidate
          onSubmit={(event) => void submit(event)}
          style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}
        >
          <fieldset disabled={busy} style={groupStyle}>
            <legend style={legendStyle}>Kind</legend>
            {STUDY_KINDS.map((one) => (
              <label key={one} style={optionStyle}>
                <input type="radio" name="study-kind" value={one} checked={kind === one} onChange={() => setKind(one)} style={radioStyle} />
                <span style={optionTextStyle}>{STUDY_KIND_LABELS[one]}</span>
              </label>
            ))}
          </fieldset>
          {courses.kind === "failed" ? (
            <Notice kind="alert" text={NOTE_MESSAGES.loadFailed} />
          ) : (
            <fieldset disabled={busy} style={groupStyle}>
              <legend style={legendStyle}>Course</legend>
              <label style={optionStyle}>
                <input
                  type="radio"
                  name="study-course"
                  value=""
                  checked={selected === ""}
                  onChange={() => setSelected("")}
                  style={radioStyle}
                />
                <span style={optionTextStyle}>{ALL_COURSES}</span>
              </label>
              {courses.kind === "ready"
                ? courses.groups.map((group) => (
                    <label key={group.key} style={optionStyle}>
                      <input
                        type="radio"
                        name="study-course"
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
            <label htmlFor="study-topic" style={{ ...labelStyle, font: "inherit" }}>
              Topic
            </label>
            <input
              id="study-topic"
              type="text"
              value={text}
              disabled={busy}
              style={inputStyle}
              onChange={(event) => setText(event.target.value)}
              {...fieldProps("study-topic-error", fieldError)}
            />
            <FieldError id="study-topic-error" text={fieldError} />
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="submit" style={{ ...buttonStyle, font: "inherit" }} disabled={busy || courses.kind === "failed"}>
              {running === "quiz" ? "Generating" : "Generate"}
            </button>
          </div>
        </form>
        {shown.kind === "waiting" ? (
          <p role="status" style={{ ...textStyle, color: "var(--muted)" }}>
            {STUDY_MESSAGES.waiting}
          </p>
        ) : null}
        {shown.kind === "not-covered" ? (
          <p role="status" style={{ ...textStyle, color: "var(--muted)" }}>
            {STUDY_MESSAGES.notCovered}
          </p>
        ) : null}
        {shown.kind === "not-set-up" ? <Notice kind="alert" text={STUDY_MESSAGES.notSetUp} /> : null}
        {shown.kind === "failed" ? <Notice kind="alert" text={STUDY_MESSAGES.failed} /> : null}
        {shown.kind === "generated" ? (
          <ul
            aria-label={STUDY_KIND_LABELS[shown.mode]}
            style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}
          >
            {shown.items.map((item, index) => (
              <StudyItemRow key={index} item={item} onOpenNote={props.onOpenNote} />
            ))}
          </ul>
        ) : null}
      </section>
      <section aria-label="Summarise from your notes" style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
        <h3 style={textStyle}>Summarise from your notes</h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            style={{ ...buttonStyle, font: "inherit" }}
            disabled={busy || courses.kind === "failed"}
            onClick={() => void summarise()}
          >
            {running === "summary" ? "Summarising" : "Summarise"}
          </button>
        </div>
        {summaryShown.kind === "waiting" ? (
          <p role="status" style={{ ...textStyle, color: "var(--muted)" }}>
            {SUMMARY_MESSAGES.waiting}
          </p>
        ) : null}
        {summaryShown.kind === "not-covered" ? (
          <p role="status" style={{ ...textStyle, color: "var(--muted)" }}>
            {SUMMARY_MESSAGES.notCovered}
          </p>
        ) : null}
        {summaryShown.kind === "not-set-up" ? <Notice kind="alert" text={SUMMARY_MESSAGES.notSetUp} /> : null}
        {summaryShown.kind === "failed" ? <Notice kind="alert" text={SUMMARY_MESSAGES.failed} /> : null}
        {summaryShown.kind === "summary" ? (
          <SummaryView text={summaryShown.text} sources={summaryShown.sources} onOpenNote={props.onOpenNote} />
        ) : null}
      </section>
    </>
  );
}
