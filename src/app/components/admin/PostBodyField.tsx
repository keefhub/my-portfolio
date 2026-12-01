"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  POST_BODY_MESSAGES,
  bodyHasRawHtml,
  bodyRenderMatches,
  type BodyView,
} from "@/lib/admin/postBody";
import {
  FieldError,
  buttonStyle,
  errorStyle,
  fieldProps,
  labelStyle,
  statusStyle,
  textareaStyle,
} from "./formParts";
import { imageMarkdown, insertImageBlock, visualImage } from "@/lib/admin/postImages";
import PostImagePicker from "./PostImagePicker";
import pickerStyles from "./picker.module.css";
import styles from "./postEditor.module.css";

type VisualModule = typeof import("./PostBodyVisual");
type VisualHandle = import("./PostBodyVisual").VisualHandle;

export type BodyMemory = {
  view: BodyView | null;
  failedBody: string | null;
  previewing: boolean;
};

// Keeps the chosen view and the body that failed to round-trip across entries
// within one editor, because this component remounts for each opened post.
function remember(memory: BodyMemory, patch: Partial<BodyMemory>): void {
  Object.assign(memory, patch);
}

type Props = {
  value: string;
  onChange: (body: string) => void;
  disabled: boolean;
  error: string | undefined;
  memory: BodyMemory;
};

export default function PostBodyField(props: Props): React.JSX.Element {
  const { value, onChange, disabled, error, memory } = props;
  const rawHtml = useMemo(() => bodyHasRawHtml(value), [value]);
  const [view, setView] = useState<BodyView>(() =>
    bodyHasRawHtml(value) || value === memory.failedBody
      ? "markdown"
      : (memory.view ?? "visual"),
  );
  const [ready, setReady] = useState<boolean>(false);
  const [loadText, setLoadText] = useState<string>(value);
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [visual, setVisual] = useState<{
    Component: VisualModule["default"];
  } | null>(null);
  const [loadFailed, setLoadFailed] = useState<boolean>(false);
  const [syncedValue, setSyncedValue] = useState<string>(value);
  const [failedBody, setFailedBody] = useState<string | null>(
    memory.failedBody,
  );
  const loadCounter = useRef<number>(0);
  const loadTextRef = useRef<string>(value);
  const decided = useRef<boolean>(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const focusMarkdown = useRef<boolean>(false);
  const insertRef = useRef<HTMLButtonElement | null>(null);
  const visualRef = useRef<VisualHandle | null>(null);
  const caretRef = useRef<number | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);

  useEffect(() => {
    remember(memory, { view });
  }, [memory, view]);

  // The view memory survives only a trip through Preview; any other unmount resets it.
  useEffect(() => {
    return () => {
      if (!memory.previewing)
        remember(memory, { view: null, failedBody: null });
    };
  }, [memory]);

  useEffect(() => {
    if (view !== "visual" || visual) return;
    let cancelled = false;
    import("./PostBodyVisual").then(
      (module) => {
        if (!cancelled) setVisual({ Component: module.default });
      },
      () => {
        if (cancelled) return;
        setLoadFailed(true);
        setReady(false);
        setView("markdown");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [view, visual]);

  // A reload (an outside change) starts a new load: the editor reports it back through onReady.
  useEffect(() => {
    if (reloadKey === 0) return;
    loadCounter.current += 1;
    loadTextRef.current = loadText;
    decided.current = false;
  }, [reloadKey, loadText]);

  useEffect(() => {
    const box = textareaRef.current;
    if (view !== "markdown" || !focusMarkdown.current || !box) return;
    focusMarkdown.current = false;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, [view]);

  useEffect(() => {
    const box = textareaRef.current;
    const at = pendingCaret.current;
    if (view !== "markdown" || at === null || !box) return;
    pendingCaret.current = null;
    box.focus();
    box.setSelectionRange(at, at);
  }, [value, view]);

  function pickImage(image: { name: string; url: string }): void {
    if (view === "visual") {
      const done = visualRef.current?.insertImage(
        visualImage({ name: image.name, url: image.url }),
      );
      if (done) setPickerOpen(false);
      return;
    }
    const result = insertImageBlock(
      value,
      caretRef.current,
      imageMarkdown({ name: image.name, url: image.url }),
    );
    caretRef.current = result.caret;
    pendingCaret.current = result.caret;
    setPickerOpen(false);
    onChange(result.text);
  }

  function closePicker(
    reason: "escape" | "outside" | "scrim" | "button",
  ): void {
    setPickerOpen(false);
    if (reason === "escape" || reason === "button") insertRef.current?.focus();
  }

  function chooseMarkdown(): void {
    setPickerOpen(false);
    caretRef.current = null;
    focusMarkdown.current = true;
    setView("markdown");
  }

  function chooseVisual(): void {
    if (view === "visual") return;
    setPickerOpen(false);
    loadCounter.current += 1;
    loadTextRef.current = value;
    decided.current = false;
    setSyncedValue(value);
    setLoadFailed(false);
    setLoadText(value);
    setReady(false);
    setView("visual");
  }

  function handleChange(body: string): void {
    setSyncedValue(body);
    onChange(body);
  }

  function handleFail(): void {
    loadCounter.current += 1;
    setLoadFailed(true);
    setReady(false);
    setView("markdown");
  }

  function handleReady(writtenBack: string, loaded: string): void {
    if (decided.current || loaded !== loadTextRef.current) return;
    const id = loadCounter.current;
    async function decide(): Promise<void> {
      let same = false;
      try {
        same = await bodyRenderMatches(loaded, writtenBack);
      } catch {
        same = false;
      }
      if (id !== loadCounter.current) return;
      decided.current = true;
      if (same) {
        setReady(true);
        return;
      }
      remember(memory, { failedBody: loaded });
      setFailedBody(loaded);
      setView("markdown");
    }
    void decide();
  }

  const visualBlocked = rawHtml || value === failedBody;

  // An outside change (a history restore) reloads the editor from the new text;
  // a value the editor itself reported never does.
  if (view === "visual" && value !== syncedValue) {
    setSyncedValue(value);
    setReady(false);
    if (visualBlocked) {
      setView("markdown");
    } else {
      setLoadText(value);
      setReloadKey(reloadKey + 1);
    }
  }

  return (
    <div style={labelStyle}>
      <div className={`${styles.bodyBar} ${pickerStyles.wrap}`}>
        <div role="group" aria-label="Body view" className={styles.toolbar}>
          <button
            type="button"
            style={buttonStyle}
            aria-pressed={view === "visual"}
            disabled={disabled || visualBlocked}
            onClick={chooseVisual}
          >
            Visual
          </button>
          <button
            type="button"
            style={buttonStyle}
            aria-pressed={view === "markdown"}
            disabled={disabled}
            onClick={chooseMarkdown}
          >
            Markdown
          </button>
        </div>
        <button
          type="button"
          ref={insertRef}
          style={buttonStyle}
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          disabled={disabled || (view === "visual" && !ready)}
          onClick={() => setPickerOpen((open) => !open)}
        >
          Insert image
        </button>
        <PostImagePicker
          open={pickerOpen}
          anchorRef={insertRef}
          disabled={disabled}
          onPick={pickImage}
          onClose={closePicker}
        />
      </div>
      {visualBlocked && (
        <p role="status" style={statusStyle}>
          {POST_BODY_MESSAGES.markdownOnly}
        </p>
      )}
      {view === "markdown" && loadFailed && (
        <p role="alert" style={errorStyle}>
          {POST_BODY_MESSAGES.loadFailed}
        </p>
      )}
      {view === "markdown" ? (
        <>
          <label htmlFor="blog-body">Body</label>
          <textarea
            id="blog-body"
            ref={textareaRef}
            style={{ ...textareaStyle, minHeight: 240, resize: "vertical" }}
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            onSelect={(e) => {
              caretRef.current = e.currentTarget.selectionEnd;
            }}
            onBlur={(e) => {
              caretRef.current = e.currentTarget.selectionEnd;
            }}
            {...fieldProps("blog-body-error", error)}
          />
        </>
      ) : (
        <>
          {!ready && (
            <p role="status" style={statusStyle}>
              {POST_BODY_MESSAGES.loading}
            </p>
          )}
          <div style={ready ? undefined : { display: "none" }}>
            <span>Body</span>
            {visual && (
              <visual.Component
                ref={visualRef}
                markdown={loadText}
                onChange={handleChange}
                onReady={handleReady}
                onFail={handleFail}
                reloadKey={reloadKey}
                disabled={disabled}
                invalid={Boolean(error)}
                describedBy={error ? "blog-body-error" : undefined}
              />
            )}
          </div>
        </>
      )}
      <FieldError id="blog-body-error" text={error} />
    </div>
  );
}
