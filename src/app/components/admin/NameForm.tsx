"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import { saveLabel } from "@/lib/admin/formWords";
import { buttonProps, fieldProps, FieldError, inputStyle, labelStyle } from "./formParts";
import styles from "./taskBoard.module.css";

export default function NameForm(props: {
  initial: string;
  busy: boolean;
  message: string | undefined;
  onSubmit: (typed: string) => void;
  onCancel: () => void;
  formId?: string;
  onDirtyChange?: (dirty: boolean) => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState(props.initial);
  const fieldId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const { onDirtyChange, initial } = props;
  useLayoutEffect(() => {
    onDirtyChange?.(typed !== initial);
  }, [typed, initial, onDirtyChange]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <form
      id={props.formId}
      noValidate
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(typed);
      }}
    >
      <label htmlFor={fieldId} className={styles.label} style={labelStyle}>
        Column name
      </label>
      <FieldError id={errorId} text={props.message} />
      <input
        ref={inputRef}
        id={fieldId}
        type="text"
        className={styles.input}
        style={inputStyle}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        {...fieldProps(errorId, props.message)}
      />
      {props.formId === undefined ? (
        <div className={styles.actions}>
          <button type="submit" {...buttonProps("secondary")} disabled={props.busy}>
            {saveLabel("column")}
          </button>
          <button type="button" {...buttonProps("secondary")} onClick={props.onCancel}>
            {LIST_MESSAGES.cancel}
          </button>
        </div>
      ) : null}
    </form>
  );
}
