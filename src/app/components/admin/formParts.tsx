"use client";

import { useEffect, useRef } from "react";
import controls from "./controls.module.css";

export type ButtonKind = "primary" | "secondary" | "quiet" | "addRow";

// Radii use the --radius-sm token. The paddings (primary, secondary, addRow) stay raw lengths
// because globals.css has no spacing token with those values.
export const BUTTON_KINDS: Record<ButtonKind, React.CSSProperties> = {
  primary: {
    minHeight: 44,
    background: "var(--foreground)",
    border: "1px solid var(--foreground)",
    color: "var(--background)",
    borderRadius: "var(--radius-sm)",
    padding: "0.5rem 1rem",
    fontWeight: 600,
    cursor: "pointer",
  },
  secondary: {
    minHeight: 44,
    background: "var(--surface-alt)",
    border: "1px solid var(--border-strong)",
    color: "var(--foreground)",
    borderRadius: "var(--radius-md)",
    padding: "0 16px",
    cursor: "pointer",
  },
  quiet: {
    minHeight: 44,
    minWidth: 44,
    background: "transparent",
    border: "none",
    color: "var(--foreground)",
    cursor: "pointer",
  },
  addRow: {
    minHeight: 44,
    width: "100%",
    background: "transparent",
    border: "1px dashed var(--border)",
    color: "var(--foreground)",
    borderRadius: "var(--radius-sm)",
    padding: "0.75rem",
    cursor: "pointer",
  },
};

export const buttonStyle: React.CSSProperties = BUTTON_KINDS.secondary;

export function buttonProps(kind: ButtonKind): { style: React.CSSProperties; "data-variant": ButtonKind } {
  return { style: BUTTON_KINDS[kind], "data-variant": kind };
}

/** One failure message: red text on a tint with a left bar; words come from the caller. */
export function ErrorMessage(props: { text: string; id?: string }): React.JSX.Element {
  return (
    <p role="alert" id={props.id} data-variant="error" className={controls.error}>
      {props.text}
    </p>
  );
}

export const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  minHeight: 44,
  background: "var(--surface-alt)",
  color: "var(--foreground)",
  border: "1px solid var(--border-strong)",
  borderRadius: "var(--radius-md)",
  padding: "8px 12px",
  font: "inherit",
  overflowWrap: "anywhere",
};

export const textareaStyle: React.CSSProperties = { ...inputStyle, minHeight: 88 };

export const labelStyle: React.CSSProperties = {
  color: "var(--foreground)",
  display: "flex",
  flexDirection: "column",
  gap: 4,
  overflowWrap: "anywhere",
};

export const statusStyle: React.CSSProperties = {
  color: "var(--muted)",
  margin: 0,
  overflowWrap: "anywhere",
};

export const successStyle: React.CSSProperties = {
  color: "var(--accent-green)",
  background: "var(--accent-green-subtle)",
  border: "1px solid var(--accent-green)",
  borderRadius: "var(--radius-md)",
  padding: "10px 14px",
  margin: 0,
  display: "flex",
  alignItems: "center",
  gap: 8,
  fontWeight: 600,
  overflowWrap: "anywhere",
};

export type NoticeKind = "status" | "alert" | "success";

/**
 * One feedback line for an editor. "success" is the visible confirmation after a
 * save: green, with a check icon, and scrolled into view so it is seen even when
 * the Save button is far down a long form. The text stays the only text node so
 * the message is read out and matched exactly as before.
 */
export function Notice(props: { kind: NoticeKind; text: string }): React.JSX.Element {
  const ref = useRef<HTMLParagraphElement>(null);
  const { kind, text } = props;

  useEffect(() => {
    if (kind === "success") ref.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [kind, text]);

  if (kind === "alert") {
    return (
      <ErrorMessage text={text} />
    );
  }
  if (kind === "success") {
    return (
      <p ref={ref} role="status" style={successStyle}>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          style={{ flexShrink: 0 }}
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
        {text}
      </p>
    );
  }
  return (
    <p role="status" style={statusStyle}>
      {text}
    </p>
  );
}

export const groupStyle: React.CSSProperties = {
  border: "none",
  margin: 0,
  padding: 0,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

export const legendStyle: React.CSSProperties = {
  color: "var(--foreground)",
  padding: 0,
  marginBottom: 8,
};

export const optionStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 8,
  minWidth: 0,
  minHeight: 44,
  overflowWrap: "anywhere",
  color: "var(--foreground)",
};

export const radioStyle: React.CSSProperties = { flex: "none" };

export const optionTextStyle: React.CSSProperties = { minWidth: 0, overflowWrap: "anywhere" };

export const plainTextStyle: React.CSSProperties = {
  minWidth: 0,
  overflowWrap: "anywhere",
  margin: 0,
  color: "var(--foreground)",
};

export const listStyle: React.CSSProperties = {
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

// Shared layout pieces of the Ask area (tokens only).
export const tightListStyle: React.CSSProperties = {
  listStyle: "none",
  padding: 0,
  margin: 0,
  display: "flex",
  flexDirection: "column",
  gap: 8,
  minWidth: 0,
};

export const rowStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
  alignItems: "center",
  minWidth: 0,
};

export const buttonRowStyle: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8 };

export const fieldStackStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
  minWidth: 0,
};

export const mutedTextStyle: React.CSSProperties = { ...plainTextStyle, color: "var(--muted)" };

export const softTextStyle: React.CSSProperties = {
  ...plainTextStyle,
  color: "var(--foreground-soft)",
  minWidth: 0,
  overflowWrap: "anywhere",
};

export function FieldError(props: { id: string; text: string | undefined }): React.JSX.Element | null {
  if (!props.text) return null;
  return (
    <ErrorMessage id={props.id} text={props.text} />
  );
}

export function fieldProps(
  id: string,
  text: string | undefined,
): { "aria-describedby"?: string; "aria-invalid"?: true } {
  if (!text) return {};
  return { "aria-describedby": id, "aria-invalid": true };
}
