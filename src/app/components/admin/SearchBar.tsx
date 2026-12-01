"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";
import {
  runSearch,
  SEARCH_LIMIT,
  SEARCH_MESSAGES,
  type SearchIndex,
  type SearchItem,
} from "@/lib/admin/search";
import styles from "./searchBar.module.css";

export default function SearchBar(props: {
  index: SearchIndex;
  onPick: (item: SearchItem) => void;
  shortcutEnabled?: boolean;
}): React.JSX.Element {
  const { index, onPick } = props;
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [fieldOpen, setFieldOpen] = useState(false);
  const [focusNonce, setFocusNonce] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const fieldId = `${baseId}-field`;
  const shortcutEnabled = props.shortcutEnabled !== false;

  useEffect(() => {
    if (focusNonce > 0) inputRef.current?.focus();
  }, [focusNonce]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "/" || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey || !shortcutEnabled) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]') !== null
      ) {
        return;
      }
      event.preventDefault();
      setFieldOpen(true);
      setOpen(true);
      setFocusNonce((n) => n + 1);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [shortcutEnabled]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Node && wrapRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const showResults = open && text.trim() !== "";
  const loading = index.phase === "loading";
  const outcome = index.phase === "ready" ? runSearch(index.lists, text) : null;
  const listShown = showResults && outcome !== null && outcome.results.length > 0;

  const results = listShown && outcome !== null ? outcome.results : [];
  const activeItem = active !== null && active < results.length ? results[active] : null;
  const optionId = (item: SearchItem): string => `${baseId}-${item.section}-${item.id}`;

  const pick = (item: SearchItem): void => {
    onPick(item);
    setText("");
    setOpen(false);
    setActive(null);
    setFieldOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!showResults) {
        setOpen(true);
        return;
      }
      if (results.length === 0) return;
      setActive(activeItem === null ? 0 : Math.min(active! + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (activeItem === null) return;
      setActive(active! === 0 ? null : active! - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeItem !== null) pick(activeItem);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setText("");
      setOpen(false);
      setActive(null);
      if (window.matchMedia("(max-width: 767.98px)").matches) {
        setFieldOpen(false);
        buttonRef.current?.focus();
      }
    }
  };

  return (
    <div ref={wrapRef} className={styles.wrap}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.openButton}
        aria-label={SEARCH_MESSAGES.openButton}
        aria-expanded={fieldOpen}
        aria-controls={fieldId}
        onClick={() => {
          if (fieldOpen) {
            setFieldOpen(false);
          } else {
            setFieldOpen(true);
            setFocusNonce((n) => n + 1);
          }
        }}
      >
        <Search size={20} aria-hidden="true" />
      </button>
      <div id={fieldId} className={fieldOpen ? `${styles.field} ${styles.fieldOpen}` : styles.field}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        className={styles.input}
        aria-label={SEARCH_MESSAGES.label}
        placeholder={SEARCH_MESSAGES.label}
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={listShown}
        aria-controls={listId}
        aria-activedescendant={activeItem !== null ? optionId(activeItem) : undefined}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setActive(null);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onFocus={() => setOpen(true)}
      />
      {showResults && (
        <div className={styles.results}>
          {loading && (
            <p role="status" className={styles.message}>
              {SEARCH_MESSAGES.searching}
            </p>
          )}
          {outcome !== null && outcome.unavailable.length > 0 && (
            <p role="alert" className={styles.alert}>
              {SEARCH_MESSAGES.unavailable(outcome.unavailable)}
            </p>
          )}
          {outcome !== null && outcome.results.length > 0 && (
            <ul
              role="listbox"
              id={listId}
              aria-label={SEARCH_MESSAGES.resultsLabel}
              className={styles.list}
            >
              {outcome.results.map((item, i) => (
                <li
                  key={`${item.section}-${item.id}`}
                  id={optionId(item)}
                  role="option"
                  aria-selected={activeItem !== null && i === active}
                  className={styles.option}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(item)}
                >
                  <span className={styles.optionTitle}>{item.title}</span>
                  <span className={styles.optionMeta}>{item.sectionLabel}</span>
                  {item.status !== null && <span className={styles.optionMeta}>{item.status}</span>}
                </li>
              ))}
            </ul>
          )}
          {outcome !== null && outcome.total > SEARCH_LIMIT && (
            <p role="status" className={styles.message}>
              {SEARCH_MESSAGES.narrow}
            </p>
          )}
          {outcome !== null && outcome.total === 0 && outcome.unavailable.length === 0 && (
            <p role="status" className={styles.message}>
              {SEARCH_MESSAGES.noMatch(outcome.query)}
            </p>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
