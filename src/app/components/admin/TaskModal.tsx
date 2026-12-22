"use client";

import Modal from "./Modal";

const TEXT_FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * The shell an opened task lives in: a centred dialog over a scrim (the neutral `Modal`), rendered where the
 * task's column renders it, so the task stays inside its column in the page.
 *
 * - Escape or a press on the scrim closes it, but only when `canDismiss` is true (a plain view of the task);
 *   a form, a tag editor or a confirmation is never thrown away by a stray press.
 * - Escape typed inside a text field leaves the field alone, so unsent text is not lost.
 */
export default function TaskModal(props: {
  label: string;
  size: "wide" | "narrow";
  canDismiss: boolean;
  onDismiss: () => void;
  sheet?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const { label, size, canDismiss, onDismiss, sheet, children } = props;

  return (
    <Modal
      label={label}
      size={size}
      sheet={sheet}
      onEscape={(event) => {
        if (!canDismiss) return;
        const target = event.target;
        if (target instanceof HTMLElement && TEXT_FIELDS.has(target.tagName)) return;
        event.preventDefault();
        onDismiss();
      }}
      onScrimPress={canDismiss ? onDismiss : undefined}
    >
      {children}
    </Modal>
  );
}
