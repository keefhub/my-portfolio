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
  CHAT_MESSAGES,
  ChatNotFoundError,
  type SavedTurn,
  type ShownTurn,
} from "@/lib/admin/chats";
import { createHttpChatsStore } from "@/lib/admin/chatsClient";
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
import ChatList from "./ChatList";
import { EditorHeading } from "./SaveIndicator";

const store = createHttpAskStore();
const notesStore = createHttpNotesStore();
const chatsStore = createHttpChatsStore();

type Courses =
  | { kind: "loading" }
  | { kind: "ready"; groups: CourseGroup[] }
  | { kind: "failed" };

type Outcome =
  | { kind: "answered"; answer: string; sources: (AskSource & { available?: boolean })[] }
  | { kind: "not-covered" };

// A finished turn of the chat; it lives in this component's state only.
type Turn = { id: number; question: string; courses: string[]; outcome: Outcome };

// The turn whose answer is being written: the text received so far.
type Writing = { question: string; courses: string[]; text: string };

type Shown =
  | { kind: "none" }
  | { kind: "waiting" }
  | { kind: "course-empty"; courses: string[] }
  | { kind: "unavailable" }
  | { kind: "unfinished" }
  | { kind: "alert"; text: string };

const mutedTextStyle: React.CSSProperties = {
  ...plainTextStyle,
  color: "var(--muted)",
};

const softTextStyle: React.CSSProperties = {
  ...plainTextStyle,
  color: "var(--foreground-soft)",
  minWidth: 0,
  overflowWrap: "anywhere",
};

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

function asTurnAnswer(outcome: Outcome): string {
  return outcome.kind === "answered" ? outcome.answer : ASK_MESSAGES.notCovered;
}

export default function AskPanel(props: {
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
  onAnswered: () => void;
}): React.JSX.Element {
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState<Shown>({ kind: "none" });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [writing, setWriting] = useState<Writing | null>(null);
  const [busy, setBusy] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const nextIdRef = useRef(0);
  const newestRef = useRef<HTMLLIElement | null>(null);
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

  const writingShown = writing !== null;
  useEffect(() => {
    newestRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length, writingShown]);

  const newChat = (): void => {
    if (busyRef.current) return;
    setTurns([]);
    setWriting(null);
    setChatId(null);
    setShown({ kind: "none" });
  };

  const goneChat = (): void => {
    setTurns([]);
    setWriting(null);
    setChatId(null);
    setShown({ kind: "alert", text: CHAT_MESSAGES.notFound });
    setRefreshKey((key) => key + 1);
  };

  const openChat = async (id: string): Promise<void> => {
    if (busyRef.current) return;
    try {
      const chat = await chatsStore.get(id);
      if (!mountedRef.current) return;
      setTurns(
        chat.turns.map((turn: ShownTurn): Turn => {
          const turnId = nextIdRef.current;
          nextIdRef.current += 1;
          const outcome: Outcome =
            turn.status === "answered"
              ? { kind: "answered", answer: turn.answer, sources: turn.sources }
              : { kind: "not-covered" };
          return { id: turnId, question: turn.question, courses: turn.courses, outcome };
        }),
      );
      setWriting(null);
      setChatId(chat.id);
      setShown({ kind: "none" });
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof ChatNotFoundError) goneChat();
      else setShown({ kind: "alert", text: CHAT_MESSAGES.loadFailed });
    }
  };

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
    setWriting({ question, courses: labels, text: "" });
    busyRef.current = true;
    setBusy(true);
    let textArrived = false;
    let clearText = false;
    let keepText = false;
    try {
      const result = await store.ask(question, {
        courses: labels,
        chatId,
        turns: turns.map((turn) => ({
          question: turn.question,
          answer: asTurnAnswer(turn.outcome),
        })),
        onText: (piece) => {
          if (!mountedRef.current) return;
          if (!textArrived) {
            textArrived = true;
            setShown({ kind: "none" });
          }
          setWriting((current) =>
            current === null ? current : { ...current, text: current.text + piece },
          );
        },
      });
      if (result.kind === "answered" || result.kind === "not-covered")
        props.onAnswered();
      if (!mountedRef.current) return;
      setWriting(null);
      if (result.kind === "course-empty") {
        setShown({ kind: "course-empty", courses: labels });
        return;
      }
      const outcome: Outcome =
        result.kind === "answered"
          ? { kind: "answered", answer: result.answer, sources: result.sources }
          : { kind: "not-covered" };
      const id = nextIdRef.current;
      nextIdRef.current += 1;
      setTurns((current) => [
        ...current,
        { id, question, courses: labels, outcome },
      ]);
      setShown({ kind: "none" });
      const saved: SavedTurn =
        result.kind === "answered"
          ? {
              question,
              courses: labels,
              status: "answered",
              answer: result.answer,
              sources: result.sources,
            }
          : { question, courses: labels, status: "not-covered" };
      try {
        const savedId = await chatsStore.save(chatId, saved);
        if (mountedRef.current) {
          setChatId(savedId);
          setRefreshKey((key) => key + 1);
        }
      } catch (error) {
        if (mountedRef.current) {
          if (error instanceof ChatNotFoundError) {
            keepText = true;
            goneChat();
          } else setShown({ kind: "alert", text: CHAT_MESSAGES.saveFailed });
        }
      }
      clearText = !keepText;
    } catch (error) {
      if (mountedRef.current) {
        setWriting(null);
        if (error instanceof ChatNotFoundError) goneChat();
        else setShown({ kind: textArrived ? "unfinished" : "unavailable" });
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        if (clearText) setText("");
        setBusy(false);
      }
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
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy}
          onClick={newChat}
        >
          New chat
        </button>
        <ChatList
          store={chatsStore}
          disabled={busy}
          refreshKey={refreshKey}
          onOpen={(id) => void openChat(id)}
          onDeleted={(id) => {
            if (id === chatId) {
              setTurns([]);
              setWriting(null);
              setChatId(null);
            }
          }}
        />
      </div>
      {turns.length > 0 || writing !== null ? (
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
                    {turn.outcome.sources.map((source) => {
                      const post = isPostSource(source);
                      const label = post ? "Post: " + source.status : source.course;
                      if (source.available === false) {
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
                            <span style={softTextStyle}>{source.title}</span>
                            <span style={plainTextStyle}>{label}</span>
                            <span style={mutedTextStyle}>
                              {CHAT_MESSAGES.sourceGone}
                            </span>
                          </li>
                        );
                      }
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
                            {label}
                          </span>
                        </li>
                      );
                    })}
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
      ) : null}
      {shown.kind === "waiting" ? (
        <p role="status" style={mutedTextStyle}>
          {ASK_MESSAGES.waiting}
        </p>
      ) : null}
      {shown.kind === "course-empty" ? (
        <p role="status" style={mutedTextStyle}>
          {courseEmptyMessage(shown.courses)}
        </p>
      ) : null}
      {shown.kind === "unavailable" ? (
        <Notice kind="alert" text={ASK_MESSAGES.unavailable} />
      ) : null}
      {shown.kind === "unfinished" ? (
        <Notice kind="alert" text={ASK_MESSAGES.unfinished} />
      ) : null}
      {shown.kind === "alert" ? (
        <Notice kind="alert" text={shown.text} />
      ) : null}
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
    </section>
  );
}
