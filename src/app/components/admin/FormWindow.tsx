"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CANCEL_LABEL, saveLabel, type FormThing } from "@/lib/admin/formWords";
import { buttonProps } from "./formParts";
import { useLeaveGuard } from "./LeaveGuard";
import Modal from "./Modal";
import styles from "./formWindow.module.css";

/**
 * A create or change form in a window (a bottom sheet on a phone). The form inside keeps its own
 * `<form id={formId}>`; the foot's Save button submits it. A press on the scrim never closes the window;
 * Close, Cancel and Escape do, asking first when a field differs from its value when the window opened.
 * While a save is in flight (`busy`) the window cannot be left: Close and Cancel are disabled and Escape does nothing.
 */
export default function FormWindow(props: {
  title: string;
  thing: FormThing;
  formId: string;
  /** For a host that works dirtiness out from its own fields; it takes precedence over the form's report. */
  dirty?: boolean;
  busy: boolean;
  size?: "wide" | "narrow";
  hideActions?: boolean;
  onClose: () => void;
  children: (window: { formId: string; onDirtyChange: (dirty: boolean) => void }) => React.ReactNode;
}): React.JSX.Element {
  const { title, thing, formId, busy, hideActions, onClose } = props;
  const [reported, setReported] = useState(false);
  const dirty = props.dirty ?? reported;
  const { reportDirty, confirmLeave } = useLeaveGuard();

  // A layout effect, so the guard knows before the next key press arrives.
  useLayoutEffect(() => {
    reportDirty(dirty);
  }, [dirty, reportDirty]);
  useEffect(() => () => reportDirty(false), [reportDirty]);

  const leave = (): void => {
    if (!busy) confirmLeave(onClose);
  };

  // Portalled to the body: the window is never inside its host's column or list, so no transform there can trap it.
  return createPortal(
    <Modal
      label={title}
      size={props.size ?? "narrow"}
      sheet
      onEscape={(event) => {
        event.preventDefault();
        // Stop here so a prompt opened by this Escape does not see the same key on `document` and close at once.
        event.stopPropagation();
        leave();
      }}
    >
      <div className={styles.modalGroup}>
        <header className={styles.modalHeader}>
          <h3 className={styles.modalTitle}>{title}</h3>
          <button type="button" aria-label="Close" className={styles.modalClose} onClick={leave} disabled={busy}>
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <div className={styles.modalBody}>{props.children({ formId, onDirtyChange: setReported })}</div>
        {hideActions ? null : (
          <footer className={styles.modalFooter}>
            <button type="submit" form={formId} disabled={busy} {...buttonProps("primary")}>
              {saveLabel(thing)}
            </button>
            <button type="button" onClick={leave} disabled={busy} {...buttonProps("secondary")}>
              {CANCEL_LABEL}
            </button>
          </footer>
        )}
      </div>
    </Modal>,
    document.body,
  );
}
