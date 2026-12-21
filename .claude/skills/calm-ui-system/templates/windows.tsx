// Calm UI system: Dialog shell, ConfirmDialog and FormWindow.
// - Focus moves in, is trapped, and returns to the opener on close. The body does not scroll behind.
// - A press on the scrim closes a dialog only when `canDismiss` is true (never for a form).
// - FormWindow asks before discarding changes, and cannot be left while a save is in flight.
// - Below 640 px the window is a bottom sheet (components.css).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "./primitives";
import { CANCEL_LABEL, KEEP_EDITING_LABEL, LEAVE_LABEL, LEAVE_QUESTION, saveLabel, type Thing } from "./words";

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog(props: {
  label: string;
  size?: "narrow" | "wide";
  canDismiss: boolean;
  onDismiss: () => void;
  /** Escape that was not already handled by a control inside. Defaults to onDismiss when canDismiss. */
  onEscape?: () => void;
  initialFocus?: "dialog" | "first";
  children: ReactNode;
}): React.JSX.Element {
  const { canDismiss, onDismiss, onEscape } = props;
  const ref = useRef<HTMLDivElement>(null);
  const pressStartedOnScrim = useRef(false);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const root = ref.current;
    if (root) {
      const first = props.initialFocus === "first" ? root.querySelector<HTMLElement>(FOCUSABLE) : null;
      (first ?? root).focus();
    }
    return () => {
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus();
    };
    // Runs once per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      // A control inside (a dropdown, a date picker) that used Escape itself calls preventDefault.
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (onEscape) onEscape();
      else if (canDismiss) onDismiss();
      return;
    }
    if (event.key !== "Tab" || !ref.current) return;
    const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="scrim"
      onPointerDown={(e) => {
        pressStartedOnScrim.current = e.target === e.currentTarget;
        // A press on the scrim must not pull focus out of the window, or Escape and Tab stop working.
        if (e.target === e.currentTarget) e.preventDefault();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
      onClick={(e) => {
        // Only a press that started and ended on the scrim counts, and only when the dialog may be dismissed.
        if (e.target === e.currentTarget && pressStartedOnScrim.current && canDismiss) onDismiss();
      }}
    >
      <div
        ref={ref}
        className="window"
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        data-size={props.size ?? "narrow"}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {props.children}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog(props: {
  question: string;
  confirmText: string;
  cancelText?: string;
  busy?: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}): React.JSX.Element {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);
  return (
    <Dialog label={props.question} canDismiss={!props.busy} onDismiss={props.onCancel}>
      <div className="windowBody" style={{ paddingTop: "1rem" }}>
        <p style={{ margin: 0 }}>{props.question}</p>
        {props.error && <p role="alert" className="error">{props.error}</p>}
      </div>
      <div className="windowFooter">
        <button ref={cancelRef} type="button" className="btn" data-variant="secondary" disabled={props.busy} onClick={props.onCancel}>
          {props.cancelText ?? CANCEL_LABEL}
        </button>
        <Button kind="primary" disabled={props.busy} onClick={props.onConfirm}>
          {props.confirmText}
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * A create or edit form in a window. The form inside is `<form id={formId} onSubmit=...>`; the footer's
 * Save submits it. Pass `dirty` (any field differs from its value at open) and `busy` (a save is in flight).
 * On a failed save the caller keeps the window open and shows one ErrorMessage inside `children`.
 */
export function FormWindow(props: {
  title: string;
  thing: Thing;
  formId: string;
  dirty: boolean;
  busy: boolean;
  size?: "narrow" | "wide";
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const { dirty, busy, onClose } = props;
  const [asking, setAsking] = useState(false);

  // Leaving the page with unsaved changes asks too.
  useEffect(() => {
    if (!dirty) return;
    const guard = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  function leave(): void {
    if (busy) return;
    if (dirty) setAsking(true);
    else onClose();
  }

  return (
    <>
      <Dialog label={props.title} size={props.size} canDismiss={false} onDismiss={leave} onEscape={leave} initialFocus="first">
        <header className="windowHeader">
          <h3>{props.title}</h3>
          <button type="button" className="btn" data-variant="quiet" aria-label="Close" disabled={busy} onClick={leave}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="windowBody">{props.children}</div>
        <footer className="windowFooter">
          <Button kind="primary" type="submit" form={props.formId} disabled={busy}>
            {saveLabel(props.thing)}
          </Button>
          <Button kind="secondary" disabled={busy} onClick={leave}>
            {CANCEL_LABEL}
          </Button>
        </footer>
      </Dialog>
      {asking && (
        <ConfirmDialog
          question={LEAVE_QUESTION}
          confirmText={LEAVE_LABEL}
          cancelText={KEEP_EDITING_LABEL}
          onConfirm={() => {
            setAsking(false);
            onClose();
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}
