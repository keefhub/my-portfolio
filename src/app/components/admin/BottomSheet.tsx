"use client";

import { useEffect, useRef } from "react";
import styles from "./panel.module.css";

export default function BottomSheet(props: {
  label: string;
  closeText: string;
  onClose: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const { label, closeText, onClose, children } = props;
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-label={label} className={styles.sheet}>
        <button type="button" ref={closeRef} className={styles.sheetClose} onClick={onClose}>
          {closeText}
        </button>
        {children}
      </div>
    </>
  );
}
