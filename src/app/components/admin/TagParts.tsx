"use client";

import { useEffect, useId, useRef, useState } from "react";
import { TAG_COLOURS, type TagColour, type TaskTag } from "@/lib/admin/taskTags";
import { buttonStyle, inputStyle, labelStyle, legendStyle } from "./formParts";
import styles from "./taskBoard.module.css";

export function TagChip(props: { tag: TaskTag }): React.JSX.Element {
  return (
    <span className={styles.chip} data-colour={String(props.tag.colour)}>
      {props.tag.name}
    </span>
  );
}

export function TagChips(props: { tags: TaskTag[] }): React.JSX.Element | null {
  if (props.tags.length === 0) return null;
  return (
    <div role="group" aria-label="Tags" className={styles.chipGroup}>
      {props.tags.map((tag) => (
        <TagChip key={tag.id} tag={tag} />
      ))}
    </div>
  );
}

export function TagForm(props: {
  label: "New tag" | "Change tag";
  submitLabel: string;
  initial: { name: string; colour: TagColour };
  busy: boolean;
  error: string | undefined;
  autoFocus: boolean;
  onSubmit: (name: string, colour: TagColour) => void;
  onCancel: (() => void) | undefined;
}): React.JSX.Element {
  const [name, setName] = useState(props.initial.name);
  const [colour, setColour] = useState<TagColour>(props.initial.colour);
  const nameRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const group = useId();

  useEffect(() => {
    if (props.autoFocus) nameRef.current?.focus();
  }, [props.autoFocus]);

  return (
    <form
      noValidate
      aria-label={props.label}
      className={styles.tagForm}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(name, colour);
      }}
    >
      <label htmlFor={fieldId} style={labelStyle}>
        Tag name
        <input
          id={fieldId}
          ref={nameRef}
          type="text"
          value={name}
          style={inputStyle}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <fieldset className={styles.colourRow}>
        <legend style={legendStyle}>Colour</legend>
        {TAG_COLOURS.map((n) => (
          <label key={n} className={styles.colourOption}>
            <input
              type="radio"
              name={group}
              className={styles.colourInput}
              checked={colour === n}
              onChange={() => setColour(n)}
            />
            <span className={styles.visuallyHidden}>{`Colour ${n}`}</span>
            <span className={styles.swatch} data-colour={String(n)} />
          </label>
        ))}
      </fieldset>
      {props.error ? (
        <p role="alert" className={styles.tagAlert}>
          {props.error}
        </p>
      ) : null}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="submit" disabled={props.busy} style={buttonStyle}>
          {props.submitLabel}
        </button>
        {props.onCancel ? (
          <button type="button" style={buttonStyle} onClick={props.onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
