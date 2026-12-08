"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  LINK_MESSAGES,
  choiceKey,
  choiceLabel,
  filterChoices,
  kindLabel,
  removeQuestion,
  type LinkChoice,
  type TaskLink,
} from "@/lib/admin/taskLinks";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  buttonRowStyle,
  buttonStyle,
  errorStyle,
  groupStyle,
  inputStyle,
  labelStyle,
  legendStyle,
  optionStyle,
  optionTextStyle,
  plainTextStyle,
  radioStyle,
  tightListStyle,
} from "./formParts";
import styles from "./taskBoard.module.css";

type Outcome = { ok: true } | { ok: false; message: string };

type Props = {
  links: TaskLink[] | null;
  busy: boolean;
  onLoadChoices: () => Promise<LinkChoice[]>;
  onAdd: (choice: LinkChoice) => Promise<Outcome>;
  onRemove: (id: string) => Promise<Outcome>;
  onOpen: (link: TaskLink) => void;
};

type Choices = "loading" | "failed" | LinkChoice[];

type FocusTarget = { kind: "add" } | { kind: "confirmCancel" } | { kind: "remove"; id: string };

const itemStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
  minWidth: 0,
};

const titleButtonStyle: React.CSSProperties = { ...buttonStyle, minWidth: 0, overflowWrap: "anywhere", textAlign: "left" };

const confirmWrapStyle: React.CSSProperties = { flexBasis: "100%", minWidth: 0 };

export default function TaskLinks(props: Props): React.JSX.Element {
  const { links, busy, onLoadChoices, onAdd, onRemove, onOpen } = props;
  const headingId = useId();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [choices, setChoices] = useState<Choices>("loading");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [alertText, setAlertText] = useState<string | null>(null);

  const pending = useRef(false);
  const loadToken = useRef(0);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const [removeNodes] = useState(() => new Map<string, HTMLButtonElement>());

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null || busy) return;
    let element: HTMLElement | null | undefined = null;
    switch (target.kind) {
      case "add":
        element = addRef.current;
        break;
      case "confirmCancel":
        element = confirmCancelRef.current;
        break;
      case "remove":
        element = removeNodes.get(target.id);
        break;
    }
    if (!element || (element as HTMLButtonElement).disabled) return;
    pendingFocus.current = null;
    element.focus();
  }, [busy, links, pickerOpen, removing, choices, alertText, removeNodes]);

  function openPicker(): void {
    if (busy || pickerOpen) return;
    setAlertText(null);
    setRemoving(null);
    setSearch("");
    setSelected(null);
    setChoices("loading");
    setPickerOpen(true);
    const token = ++loadToken.current;
    void (async () => {
      let next: Choices;
      try {
        next = await onLoadChoices();
      } catch {
        next = "failed";
      }
      if (loadToken.current === token) setChoices(next);
    })();
  }

  function closePicker(): void {
    loadToken.current += 1;
    setAlertText(null);
    setPickerOpen(false);
    pendingFocus.current = { kind: "add" };
  }

  async function save(): Promise<void> {
    if (busy || pending.current || selected === null || !Array.isArray(choices)) return;
    const choice = choices.find((entry) => choiceKey(entry) === selected);
    if (choice === undefined) return;
    pending.current = true;
    setAlertText(null);
    try {
      const result = await onAdd(choice);
      if (result.ok) closePicker();
      else setAlertText(result.message);
    } finally {
      pending.current = false;
    }
  }

  function openRemove(link: TaskLink): void {
    if (busy) return;
    loadToken.current += 1;
    setAlertText(null);
    setPickerOpen(false);
    setRemoving(link.id);
    pendingFocus.current = { kind: "confirmCancel" };
  }

  function cancelRemove(id: string): void {
    if (busy) return;
    setAlertText(null);
    setRemoving(null);
    pendingFocus.current = { kind: "remove", id };
  }

  async function confirmRemove(id: string): Promise<void> {
    if (busy || pending.current) return;
    pending.current = true;
    setAlertText(null);
    try {
      const result = await onRemove(id);
      if (result.ok) {
        pendingFocus.current = { kind: "add" };
        setRemoving(null);
      } else {
        setAlertText(result.message);
      }
    } finally {
      pending.current = false;
    }
  }

  function bind(id: string): (node: HTMLButtonElement | null) => void {
    return (node) => {
      if (node) removeNodes.set(id, node);
      else removeNodes.delete(id);
    };
  }

  function renderPicker(): React.JSX.Element {
    const cancel = (
      <button type="button" style={buttonStyle} onClick={closePicker}>
        {LIST_MESSAGES.cancel}
      </button>
    );
    let content: React.ReactNode;
    if (choices === "loading") {
      content = (
        <>
          <p role="status" style={plainTextStyle}>
            {LINK_MESSAGES.loading}
          </p>
          <div style={buttonRowStyle}>{cancel}</div>
        </>
      );
    } else if (choices === "failed") {
      content = (
        <>
          <p role="alert" style={errorStyle}>
            {LINK_MESSAGES.choicesFailed}
          </p>
          <div style={buttonRowStyle}>{cancel}</div>
        </>
      );
    } else if (choices.length === 0) {
      content = (
        <>
          <p style={plainTextStyle}>{LINK_MESSAGES.noChoices}</p>
          <div style={buttonRowStyle}>{cancel}</div>
        </>
      );
    } else {
      const shown = filterChoices(choices, search);
      content = (
        <>
          <label style={labelStyle}>
            Search notes and posts
            <input type="text" style={inputStyle} value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <fieldset role="radiogroup" style={groupStyle}>
            <legend style={legendStyle}>Notes and posts to link</legend>
            {shown.length === 0 ? <p style={plainTextStyle}>{LINK_MESSAGES.noMatch}</p> : null}
            {shown.map((choice) => {
              const key = choiceKey(choice);
              return (
                <label key={key} style={optionStyle}>
                  <input
                    type="radio"
                    name="link-choice"
                    style={radioStyle}
                    checked={selected === key}
                    onChange={() => setSelected(key)}
                  />
                  <span style={optionTextStyle}>{choiceLabel(choice)}</span>
                </label>
              );
            })}
          </fieldset>
          {alertText !== null ? (
            <p role="alert" style={errorStyle}>
              {alertText}
            </p>
          ) : null}
          <div style={buttonRowStyle}>
            <button
              type="button"
              style={buttonStyle}
              disabled={busy || selected === null}
              onClick={() => void save()}
            >
              Save link
            </button>
            {cancel}
          </div>
        </>
      );
    }
    return (
      <div role="group" aria-label="Link picker" className={styles.confirm}>
        {content}
      </div>
    );
  }

  function renderLink(link: TaskLink): React.JSX.Element {
    return (
      <li key={link.id} style={itemStyle}>
        <span style={plainTextStyle}>{kindLabel(link.kind)}</span>
        {link.available ? (
          <button type="button" style={titleButtonStyle} onClick={() => onOpen(link)}>
            {link.title}
          </button>
        ) : (
          <>
            <span style={plainTextStyle}>{link.title}</span>
            <span style={plainTextStyle}>{LINK_MESSAGES.gone}</span>
          </>
        )}
        <button
          ref={bind(link.id)}
          type="button"
          style={buttonStyle}
          aria-label={`Remove link ${link.title}`}
          disabled={busy}
          onClick={() => openRemove(link)}
        >
          Remove
        </button>
        {removing === link.id ? (
          <div
            role="group"
            aria-label="Confirm remove link"
            className={styles.confirm}
            style={confirmWrapStyle}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !busy) {
                event.stopPropagation();
                cancelRemove(link.id);
              }
            }}
          >
            <p style={plainTextStyle}>{removeQuestion(link.title)}</p>
            {alertText !== null ? (
              <p role="alert" style={errorStyle}>
                {alertText}
              </p>
            ) : null}
            <div style={buttonRowStyle}>
              <button
                ref={confirmCancelRef}
                type="button"
                style={buttonStyle}
                onClick={() => cancelRemove(link.id)}
              >
                {LIST_MESSAGES.cancel}
              </button>
              <button type="button" style={buttonStyle} disabled={busy} onClick={() => void confirmRemove(link.id)}>
                Confirm remove link
              </button>
            </div>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div role="group" aria-labelledby={headingId} className={styles.notes}>
      <p id={headingId} style={plainTextStyle}>
        Links
      </p>
      {links === null ? (
        <p style={plainTextStyle}>{LINK_MESSAGES.loadFailed}</p>
      ) : (
        <>
          {links.length === 0 ? (
            <p style={plainTextStyle}>{LINK_MESSAGES.none}</p>
          ) : (
            <ul aria-label="Task links" style={tightListStyle}>
              {links.map(renderLink)}
            </ul>
          )}
          {pickerOpen ? renderPicker() : null}
          <div style={buttonRowStyle}>
            <button
              ref={addRef}
              type="button"
              style={buttonStyle}
              disabled={busy || pickerOpen}
              onClick={openPicker}
            >
              Add link
            </button>
          </div>
        </>
      )}
    </div>
  );
}
