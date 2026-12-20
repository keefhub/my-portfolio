"use client";

import type { NoteSummary } from "@/lib/admin/notes";
import { topicChoices } from "@/lib/admin/noteTopics";
import { inputStyle, labelStyle } from "./formParts";
import styles from "./notes.module.css";

const NONE_LABEL = "None \u2014 this is a main topic";

// The "Main topic" select of the note form: every main topic except the note itself, never a sub topic.
export default function NoteTopicChoice(props: {
  notes: readonly NoteSummary[];
  noteId: string | null;
  parentId: string | null;
  disabled: boolean;
  reason?: string;
  onChange: (parentId: string | null) => void;
}): React.JSX.Element {
  const { notes, noteId, parentId, disabled } = props;
  const choices = topicChoices(notes, noteId);
  return (
    <div className={styles.field}>
      <label htmlFor="note-main-topic" className={styles.label} style={labelStyle}>
        Main topic
      </label>
      <select
        id="note-main-topic"
        className={styles.select}
        value={parentId ?? ""}
        disabled={disabled}
        style={inputStyle}
        onChange={(event) => props.onChange(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">{NONE_LABEL}</option>
        {choices.map((note) => (
          <option key={note.id} value={note.id}>
            {`${note.title} (${note.course})`}
          </option>
        ))}
        {parentId !== null && !choices.some((note) => note.id === parentId) ? (
          <option value={parentId}>{notes.find((note) => note.id === parentId)?.title ?? parentId}</option>
        ) : null}
      </select>
      {props.reason === undefined ? null : (
        <p role="note" className={styles.reason}>
          {props.reason}
        </p>
      )}
    </div>
  );
}
