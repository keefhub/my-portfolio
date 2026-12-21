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
  onSubmit: (typed: string) => void | Promise<void>;
  onCancel: () => void;
  formId?: string;
  onDirtyChange?: (dirty: boolean) => void;
  label?: string;
  ariaLabel?: string;
  inputId?: string;
  errorSlot?: React.ReactNode;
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
      aria-label={props.ariaLabel}
      noValidate
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void props.onSubmit(typed);
      }}
    >
      <label htmlFor={props.inputId ?? fieldId} className={styles.label} style={labelStyle}>
        {props.label ?? "Column name"}
      </label>
      {props.errorSlot === undefined ? <FieldError id={errorId} text={props.message} /> : null}
      <input
        ref={inputRef}
        id={props.inputId ?? fieldId}
        type="text"
        className={styles.input}
        style={inputStyle}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        {...(props.errorSlot === undefined ? fieldProps(errorId, props.message) : {})}
      />
      {props.errorSlot}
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
