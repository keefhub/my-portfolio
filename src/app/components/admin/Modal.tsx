"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./formWindow.module.css";

const FOCUSABLE =
  'button:not([disabled]):not([tabindex="-1"]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The neutral dialog shell: a centred dialog (a bottom sheet on a phone when `sheet`) over a scrim, rendered
 * where its caller renders it (a fixed overlay, not a portal).
 *
 * - Focus moves into the dialog on open, is kept inside while it is open (Tab trap) and goes back to where it was.
 * - The page behind does not scroll while it is open.
 * - Escape, unless a nested control already handled it (`defaultPrevented`), is passed to `onEscape`, which decides.
 * - A press that starts and ends on the scrim itself calls `onScrimPress`; with no handler a scrim press does nothing.
 */
export default function Modal(props: {
  label: string;
  size: "wide" | "narrow";
  sheet?: boolean;
  onEscape?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  onScrimPress?: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const { label, size, sheet, onEscape, onScrimPress, children } = props;
  const dialogRef = useRef<HTMLDivElement>(null);
  // Whether the press that started on the scrim was allowed to close the dialog when it started.
  const armedRef = useRef(false);
  // Read during the first render: by the time an effect runs, a child may already have taken the focus.
  const [previous] = useState(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.contains(document.activeElement)) dialog.focus();
    return () => {
      document.body.style.overflow = overflow;
      if (previous !== null && previous.isConnected && previous !== document.body) previous.focus();
    };
  }, [previous]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      if (event.defaultPrevented) return;
      onEscape?.(event);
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
        armedRef.current = onScrimPress !== undefined && event.target === event.currentTarget;
      }}
      onMouseDown={(event) => {
        // A press on the scrim would move the focus to <body>, out of reach of the dialog's keys.
        if (event.target === event.currentTarget) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget || !armedRef.current) return;
        armedRef.current = false;
        onScrimPress?.();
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
