"use client";

import { useEffect, useState } from "react";
import { ASK_MESSAGES, courseEmptyMessage } from "@/lib/admin/ask";
import { groupNotes, NOTE_MESSAGES, type CourseGroup } from "@/lib/admin/notes";
import { createHttpNotesStore } from "@/lib/admin/notesClient";
import {
  buttonRowStyle,
  buttonStyle,
  fieldStackStyle,
  FieldError,
  fieldProps,
  inputStyle,
  labelStyle,
  mutedTextStyle,
  Notice,
  plainTextStyle,
} from "./formParts";
import ChatList from "./ChatList";
import ChatThread from "./ChatThread";
import CoursePicker from "./CoursePicker";
import { EditorHeading } from "./SaveIndicator";
import { chatsStore, useAskChat } from "./useAskChat";

const notesStore = createHttpNotesStore();

type Courses =
  | { kind: "loading" }
  | { kind: "ready"; groups: CourseGroup[] }
  | { kind: "failed" };

const columnStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 16,
  minWidth: 0,
};

export default function AskPanel(props: {
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
  onAnswered: () => void;
}): React.JSX.Element {
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [courses, setCourses] = useState<Courses>({ kind: "loading" });
  const [picked, setPicked] = useState<string[]>([]);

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

  const groups = courses.kind === "ready" ? courses.groups : [];
  const labels: string[] = picked.flatMap((key) => {
    const group = groups.find((entry) => entry.key === key);
    return group ? [group.label] : [];
  });

  const chat = useAskChat({
    text,
    setText,
    setFieldError,
    labels,
    onAnswered: props.onAnswered,
  });
  const { shown, busy } = chat;

  return (
    <section
      aria-label="Ask your notes"
      style={columnStyle}
    >
      <EditorHeading heading="Knowledge base" state={null} />
      <h3 style={plainTextStyle}>Ask your notes</h3>
      <div style={buttonRowStyle}>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy}
          onClick={chat.newChat}
        >
          New chat
        </button>
        <ChatList
          store={chatsStore}
          disabled={busy}
          refreshKey={chat.refreshKey}
          onOpen={(id) => void chat.openChat(id)}
          onDeleted={(id) => {
            if (id === chat.chatId) chat.resetChat();
          }}
        />
      </div>
      <ChatThread
        turns={chat.turns}
        writing={chat.writing}
        newestRef={chat.newestRef}
        onOpenNote={props.onOpenNote}
        onOpenPost={props.onOpenPost}
      />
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
        onSubmit={(event) => void chat.submit(event)}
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
          <CoursePicker
            groups={groups}
            picked={picked}
            onChange={setPicked}
            disabled={busy}
          />
        )}
        <div
          style={fieldStackStyle}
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
        <div style={buttonRowStyle}>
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
