"use client";

import { useEffect, useRef, useState } from "react";
import {
  BAR_MESSAGES,
  BAR_PROBLEM_MESSAGES,
  canAdd,
  checkBarChoice,
  moveInBar,
} from "@/lib/admin/bottomBar";
import { ADMIN_SECTIONS, groupedSections, type SectionId } from "@/lib/admin/sections";
import styles from "./panel.module.css";

function labelOf(id: SectionId): string {
  return ADMIN_SECTIONS.find((s) => s.id === id)?.label ?? id;
}

export default function BottomBarPicker(props: {
  shown: readonly SectionId[];
  load: "loading" | "ready" | "failed";
  saving: boolean;
  onSave(sections: SectionId[]): Promise<{ ok: true } | { ok: false; message: string }>;
  onClose(): void;
  onRetry(): void;
}): React.JSX.Element {
  const { shown, load, saving, onSave, onClose, onRetry } = props;
  // Null until the owner changes the picks; then the picks follow the shown bar.
  const [touched, setTouched] = useState<SectionId[] | null>(null);
  const choice: SectionId[] = touched ?? [...shown];
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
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

  const change = (next: SectionId[]): void => {
    setTouched(next);
    setProblem(null);
  };

  const save = async (): Promise<void> => {
    const checked = checkBarChoice(choice);
    if (!checked.ok) {
      setProblem(BAR_PROBLEM_MESSAGES[checked.problem]);
      return;
    }
    setProblem(null);
    setFailure(null);
    const result = await onSave(checked.sections);
    if (!result.ok) setFailure(result.message);
  };

  const offered = ADMIN_SECTIONS.filter((s) => !choice.includes(s.id));
  const groups = groupedSections(offered);

  return (
    <>
      <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-label="Customize bottom bar" className={styles.sheet}>
        <button type="button" ref={closeRef} className={styles.sheetClose} onClick={onClose}>
          Close
        </button>
        <ol aria-label="Bottom bar sections" className={styles.pickerList}>
          {choice.map((id, index) => {
            const label = labelOf(id);
            return (
              <li key={id} className={styles.pickerRow}>
                <span className={styles.pickerLabel}>{label}</span>
                <button
                  type="button"
                  className={styles.pickerButton}
                  aria-label={`Move ${label} up`}
                  disabled={index === 0}
                  onClick={() => change(moveInBar(choice, index, -1))}
                >
                  Up
                </button>
                <button
                  type="button"
                  className={styles.pickerButton}
                  aria-label={`Move ${label} down`}
                  disabled={index === choice.length - 1}
                  onClick={() => change(moveInBar(choice, index, 1))}
                >
                  Down
                </button>
                <button
                  type="button"
                  className={styles.pickerButton}
                  aria-label={`Remove ${label}`}
                  onClick={() => change(choice.filter((c) => c !== id))}
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ol>
        {!canAdd(choice) && <p className={styles.pickerNote}>{BAR_MESSAGES.limitReached}</p>}
        {canAdd(choice) &&
          groups.map(({ group, sections }) => (
            <div key={group.id}>
              <h3 className={styles.menuGroupHeading}>{group.heading}</h3>
              <ul aria-label={group.heading} className={styles.pickerList}>
                {sections.map((s) => (
                  <li key={s.id} className={styles.pickerRow}>
                    <button
                      type="button"
                      className={styles.pickerButton}
                      onClick={() => change([...choice, s.id])}
                    >
                      Add {s.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        {problem !== null && <p className={styles.pickerNote}>{problem}</p>}
        {failure !== null && (
          <p role="alert" className={styles.pickerNote}>
            {failure}
          </p>
        )}
        {load === "failed" && (
          <>
            <p role="status" className={styles.pickerNote}>
              The saved bottom bar could not be loaded.
            </p>
            <button type="button" className={styles.pickerButton} onClick={onRetry}>
              Retry
            </button>
          </>
        )}
        <button type="button" className={styles.sheetClose} disabled={saving || load !== "ready"} onClick={() => void save()}>
          Save
        </button>
      </div>
    </>
  );
}
