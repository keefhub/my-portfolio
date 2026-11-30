"use client";

import { useEffect, useId, useRef, useState } from "react";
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
  const wrapRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;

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

  const pick = (item: SearchItem): void => {
    onPick(item);
    setText("");
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className={styles.wrap}>
      <input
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
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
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
              {outcome.results.map((item) => (
                <li
                  key={`${item.section}-${item.id}`}
                  id={`${baseId}-${item.section}-${item.id}`}
                  role="option"
                  aria-selected={false}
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
  );
}
