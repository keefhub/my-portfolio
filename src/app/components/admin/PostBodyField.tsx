"use client";

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  POST_BODY_MESSAGES,
  bodyHasRawHtml,
  bodyRenderMatches,
  type BodyView,
} from "@/lib/admin/postBody";
import {
  FieldError,
  buttonStyle,
  fieldProps,
  labelStyle,
  statusStyle,
  textareaStyle,
} from "./formParts";
import styles from "./postEditor.module.css";

const PostBodyVisual = lazy(() => import("./PostBodyVisual"));

export type BodyMemory = { view: BodyView | null; failedBody: string | null };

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
  const [failedBody, setFailedBody] = useState<string | null>(memory.failedBody);
  const loadCounter = useRef<number>(0);
  const loadTextRef = useRef<string>(value);
  const decided = useRef<boolean>(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const focusMarkdown = useRef<boolean>(false);

  useEffect(() => {
    remember(memory, { view });
  }, [memory, view]);

  useEffect(() => {
    const box = textareaRef.current;
    if (view !== "markdown" || !focusMarkdown.current || !box) return;
    focusMarkdown.current = false;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, [view]);

  function chooseMarkdown(): void {
    focusMarkdown.current = true;
    setView("markdown");
  }

  function chooseVisual(): void {
    if (view === "visual") return;
    loadCounter.current += 1;
    loadTextRef.current = value;
    decided.current = false;
    setLoadText(value);
    setReady(false);
    setView("visual");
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

  return (
    <div style={labelStyle}>
      <div role="group" aria-label="Body view" className={styles.toolbar}>
        <button
          type="button"
          style={buttonStyle}
          aria-pressed={view === "visual"}
          disabled={visualBlocked}
          onClick={chooseVisual}
        >
          Visual
        </button>
        <button
          type="button"
          style={buttonStyle}
          aria-pressed={view === "markdown"}
          onClick={chooseMarkdown}
        >
          Markdown
        </button>
      </div>
      {visualBlocked && (
        <p role="status" style={statusStyle}>
          {POST_BODY_MESSAGES.markdownOnly}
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
            <Suspense fallback={null}>
              <PostBodyVisual
                markdown={loadText}
                onChange={onChange}
                onReady={handleReady}
                reloadKey={0}
                disabled={disabled}
                invalid={Boolean(error)}
                describedBy={error ? "blog-body-error" : undefined}
              />
            </Suspense>
          </div>
        </>
      )}
      <FieldError id="blog-body-error" text={error} />
    </div>
  );
}
