"use client";

import { useEffect, useRef } from "react";
import styles from "./formWindow.module.css";

const FOCUSABLE =
  'button:not([disabled]):not([tabindex="-1"]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const TEXT_FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * The shell an opened task lives in: a centred dialog over a scrim. It is rendered where the task's
 * column renders it (a fixed overlay, not a portal), so the task stays inside its column in the page.
 *
 * - Focus moves into the dialog on open, is kept inside while it is open and goes back to where it was.
 * - Escape or a press on the scrim closes it, but only when `canDismiss` is true (a plain view of the task);
 *   a form, a tag editor or a confirmation is never thrown away by a stray press.
 * - Escape typed inside a text field leaves the field alone, so unsent text is not lost.
 */
export default function TaskModal(props: {
  label: string;
  size: "wide" | "narrow";
  canDismiss: boolean;
  onDismiss: () => void;
  onEscape?: () => void;
  sheet?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const { label, size, canDismiss, onDismiss, onEscape, sheet, children } = props;
  const dialogRef = useRef<HTMLDivElement>(null);
  // Whether the press that started on the scrim was allowed to close the dialog when it started.
  const armedRef = useRef(false);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.contains(document.activeElement)) dialog.focus();
    return () => {
      document.body.style.overflow = overflow;
      if (previous !== null && previous.isConnected && previous !== document.body) previous.focus();
    };
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      if (onEscape !== undefined) {
        if (event.defaultPrevented) return;
        event.preventDefault();
        // Stop here so a prompt opened by this Escape does not see the same key on `document` and close at once.
        event.stopPropagation();
        onEscape();
        return;
      }
      if (event.defaultPrevented || !canDismiss) return;
      const target = event.target;
      if (target instanceof HTMLElement && TEXT_FIELDS.has(target.tagName)) return;
      event.preventDefault();
      onDismiss();
      return;
    }
    if (event.key !== "Tab") return;
    const root = dialogRef.current;
    if (root === null) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) {
      event.preventDefault();
      root.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === root || !root.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !root.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      data-task-scrim=""
      data-sheet={sheet ? "true" : undefined}
      className={styles.scrim}
      onPointerDown={(event) => {
        armedRef.current = canDismiss && event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget || !armedRef.current) return;
        armedRef.current = false;
        onDismiss();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-size={size}
        data-sheet={sheet ? "true" : undefined}
        className={styles.modal}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  );
}
