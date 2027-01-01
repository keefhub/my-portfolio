"use client";

import { useEffect, useRef, useState } from "react";
import { ASK_MESSAGES, courseEmptyMessage } from "@/lib/admin/ask";
import { groupNotes, NOTE_MESSAGES, type CourseGroup } from "@/lib/admin/notes";
import { createHttpNotesStore } from "@/lib/admin/notesClient";
import { FieldError, fieldProps, Notice } from "./formParts";
import styles from "./ask.module.css";
import ChatList from "./ChatList";
import ChatThread from "./ChatThread";
import CoursePicker from "./CoursePicker";
import { chatsStore, useAskChat } from "./useAskChat";

const notesStore = createHttpNotesStore();

type Courses =
  | { kind: "loading" }
  | { kind: "ready"; groups: CourseGroup[] }
  | { kind: "failed" };

// True on a touch screen, where Enter adds a new line and the Ask button sends.
function coarsePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}

export default function AskPanel(props: {
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
  onOpenTask: (id: string) => void;
  onAnswered: () => void;
}): React.JSX.Element {
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [courses, setCourses] = useState<Courses>({ kind: "loading" });
  const [picked, setPicked] = useState<string[]>([]);
  const formRef = useRef<HTMLFormElement | null>(null);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);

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

  // The question box grows with its text, up to the height the stylesheet allows.
  useEffect(() => {
    const box = boxRef.current;
    if (box === null) return;
    box.style.height = "auto";
    box.style.height = box.scrollHeight + 2 + "px";
  }, [text]);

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
  const canSend = !busy && courses.kind !== "failed" && text.trim() !== "";

  return (
    <section aria-label="Ask your notes" className={styles.screen}>
      <div className={styles.header}>
        <h3 className={styles.title}>Ask your notes</h3>
        <button type="button" className={styles.ghostButton} disabled={busy} onClick={chat.newChat}>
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
        onOpenTask={props.onOpenTask}
      />
      {shown.kind === "waiting" ? (
        <p role="status" className={styles.status}>
          {ASK_MESSAGES.waiting}
        </p>
      ) : null}
      {shown.kind === "course-empty" ? (
        <p role="status" className={styles.status}>
          {courseEmptyMessage(shown.courses)}
        </p>
      ) : null}
      {shown.kind === "unavailable" ? <Notice kind="alert" text={ASK_MESSAGES.unavailable} /> : null}
      {shown.kind === "unfinished" ? <Notice kind="alert" text={ASK_MESSAGES.unfinished} /> : null}
      {shown.kind === "alert" ? <Notice kind="alert" text={shown.text} /> : null}
      <form ref={formRef} noValidate onSubmit={(event) => void chat.submit(event)} className={styles.composer}>
        {courses.kind === "failed" ? (
          <Notice kind="alert" text={NOTE_MESSAGES.loadFailed} />
        ) : (
          <CoursePicker groups={groups} picked={picked} onChange={setPicked} disabled={busy} />
        )}
        <div className={styles.inputRow}>
          <label htmlFor="ask-question" className={styles.questionLabel}>
            Your question
          </label>
          <textarea
            ref={boxRef}
            id="ask-question"
            rows={1}
            value={text}
            disabled={busy}
            placeholder={chat.turns.length > 0 ? "Ask a follow-up…" : "Ask a question about your notes…"}
            className={styles.textarea}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || coarsePointer()) return;
              event.preventDefault();
              if (canSend) formRef.current?.requestSubmit();
            }}
            {...fieldProps("ask-question-error", fieldError)}
          />
          <button type="submit" className={styles.send} disabled={!canSend}>
            Ask
          </button>
        </div>
        <FieldError id="ask-question-error" text={fieldError} />
        <p className={styles.hint}>Enter to ask · Shift+Enter for a new line</p>
      </form>
    </section>
  );
}
