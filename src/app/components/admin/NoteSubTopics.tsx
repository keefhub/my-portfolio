"use client";

import type { NoteSummary } from "@/lib/admin/notes";
import { subTopicsOf } from "@/lib/admin/noteTopics";
import { buttonProps, buttonClass } from "./formParts";
import styles from "./notes.module.css";

// The sub topics area of an opened main topic: one button per sub topic, or a line saying there are none.
export default function NoteSubTopics(props: {
  notes: readonly NoteSummary[];
  noteId: string;
  busy: boolean;
  onOpen: (id: string) => void;
}): React.JSX.Element {
  const subs = subTopicsOf(props.notes, props.noteId);
  return (
    <div className={styles.field}>
      <h4 className={styles.groupHeading}>Sub topics</h4>
      {subs.length === 0 ? (
        <p className={styles.summary}>No sub topics yet</p>
      ) : (
        <div className={styles.subButtons}>
          {subs.map((note) => (
            <button
              key={note.id}
              type="button"
              {...buttonProps("secondary")}
              className={buttonClass("secondary", styles.titleButton)}
              style={{ padding: "10px 12px", textAlign: "left" }}
              disabled={props.busy}
              onClick={() => props.onOpen(note.id)}
            >
              {note.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
