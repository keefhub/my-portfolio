"use client";

import { ASK_MESSAGES, TASK_SOURCE_LABEL, askedAboutLine, isPostSource, isTaskSource } from "@/lib/admin/ask";
import { CHAT_MESSAGES } from "@/lib/admin/chats";
import styles from "./ask.module.css";
import type { Outcome, Turn, Writing } from "./useAskChat";

type Source = Extract<Outcome, { kind: "answered" }>["sources"][number];

// One source chip: a button that opens the note or post, or plain text when it is gone.
function SourceRow(props: {
  source: Source;
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
  onOpenTask: (id: string) => void;
}): React.JSX.Element {
  const { source } = props;
  const post = isPostSource(source);
  const task = isTaskSource(source);
  const label = task ? TASK_SOURCE_LABEL : isPostSource(source) ? "Post: " + source.status : source.course;
  if (source.available === false) {
    return (
      <li className={styles.source}>
        <span className={styles.sourceGone}>{source.title}</span>
        <span className={styles.sourceLabel}>{label}</span>
        <span className={styles.sourceLabel}>{CHAT_MESSAGES.sourceGone}</span>
      </li>
    );
  }
  return (
    <li className={styles.source}>
      <button
        type="button"
        className={styles.sourceButton}
        onClick={() => (task ? props.onOpenTask(source.id) : post ? props.onOpenPost(source.id) : props.onOpenNote(source.id))}
      >
        {source.title}
      </button>
      <span className={styles.sourceLabel}>{label}</span>
    </li>
  );
}

// The asker's side of a turn: the question and the courses it was asked about.
function Question(props: { question: string; courses: string[] }): React.JSX.Element {
  return (
    <div className={styles.question}>
      <p className={styles.questionText}>{props.question}</p>
      <p className={styles.meta}>{askedAboutLine(props.courses)}</p>
    </div>
  );
}

// The thread: the finished turns and, last, the turn whose reply is being written.
export default function ChatThread(props: {
  turns: Turn[];
  writing: Writing | null;
  newestRef: React.RefObject<HTMLLIElement | null>;
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
  onOpenTask: (id: string) => void;
}): React.JSX.Element {
  const { turns, writing, newestRef } = props;
  if (turns.length === 0 && writing === null) {
    return (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>Ask anything about your notes</p>
        <p className={styles.emptyText}>
          Every note and post is searched. Pick courses below to keep the answer to those notes.
        </p>
      </div>
    );
  }
  return (
    <ol aria-label="Chat" className={styles.thread}>
      {turns.map((turn, index) => (
        <li
          key={turn.id}
          ref={writing === null && index === turns.length - 1 ? newestRef : undefined}
          className={styles.turn}
        >
          <Question question={turn.question} courses={turn.courses} />
          {turn.outcome.kind === "answered" ? (
            <div role="region" aria-label="Answer" className={styles.answer}>
              <p className={styles.answerText}>{turn.outcome.answer}</p>
              <h4 className={styles.sourcesHeading}>Sources</h4>
              <ul aria-label="Sources" className={styles.sources}>
                {turn.outcome.sources.map((source) => (
                  <SourceRow
                    key={(isTaskSource(source) ? "task:" : isPostSource(source) ? "post:" : "note:") + source.id}
                    source={source}
                    onOpenNote={props.onOpenNote}
                    onOpenPost={props.onOpenPost}
                    onOpenTask={props.onOpenTask}
                  />
                ))}
              </ul>
            </div>
          ) : (
            <p role="status" className={styles.notCovered}>
              {ASK_MESSAGES.notCovered}
            </p>
          )}
        </li>
      ))}
      {writing !== null ? (
        <li ref={newestRef} className={styles.turn}>
          <Question question={writing.question} courses={writing.courses} />
          {writing.text !== "" ? (
            <div role="region" aria-label="Reply being written" aria-busy="true" className={styles.answer}>
              <p className={styles.answerText}>{writing.text}</p>
            </div>
          ) : null}
        </li>
      ) : null}
    </ol>
  );
}
