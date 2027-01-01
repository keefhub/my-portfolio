"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import styles from "./picker.module.css";

export type PickerCloseReason = "escape" | "outside" | "scrim";

export type PickerStep = { label: string; onStep: () => void; double?: boolean };

const FOCUSABLE =
  'button:not([disabled]):not([tabindex="-1"]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export default function PickerSurface(props: {
  open: boolean;
  label: string;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: (reason: PickerCloseReason) => void;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const { open, label, anchorRef, onClose, children } = props;
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent): void {
      const target = event.target as Node | null;
      if (target === null) return;
      if (dialogRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      closeRef.current("outside");
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, anchorRef]);

  if (!open) return null;

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose("escape");
      return;
    }
    if (event.key !== "Tab") return;
    const root = dialogRef.current;
    if (root === null) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !root.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !root.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <>
      <div data-picker-scrim="" className={styles.scrim} aria-hidden="true" onClick={() => onClose("scrim")} />
      <div ref={dialogRef} role="dialog" aria-label={label} className={styles.dialog} onKeyDown={onKeyDown}>
        {children}
      </div>
    </>
  );
}

function StepButton(props: { step: PickerStep; side: "before" | "after" }): React.JSX.Element {
  const { step, side } = props;
  const Icon =
    side === "before" ? (step.double ? ChevronsLeft : ChevronLeft) : step.double ? ChevronsRight : ChevronRight;
  return (
    <button type="button" className={styles.step} aria-label={step.label} onClick={step.onStep}>
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}

export function PickerHeader(props: {
  title: string;
  before: PickerStep[];
  after: PickerStep[];
}): React.JSX.Element {
  return (
    <div className={styles.header}>
      {props.before.map((step) => (
        <StepButton key={step.label} step={step} side="before" />
      ))}
      <div className={styles.title} aria-live="polite" aria-atomic="true">
        {props.title}
      </div>
      {props.after.map((step) => (
        <StepButton key={step.label} step={step} side="after" />
      ))}
    </div>
  );
}
