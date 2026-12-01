"use client";

import { useEffect, useRef, useState } from "react";
import {
  Editor,
  commandsCtx,
  defaultValueCtx,
  editorViewCtx,
  editorViewOptionsCtx,
  rootCtx,
  serializerCtx,
} from "@milkdown/core";
import {
  commonmark,
  isMarkSelectedCommand,
  inlineCodeSchema,
  linkSchema,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleLinkCommand,
  toggleStrongCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
} from "@milkdown/preset-commonmark";
import { history } from "@milkdown/plugin-history";
import { $prose, callCommand } from "@milkdown/utils";
import { Plugin } from "@milkdown/prose/state";
import { POST_BODY_MESSAGES, isSafeLinkAddress } from "@/lib/admin/postBody";
import { buttonStyle, inputStyle } from "./formParts";
import styles from "./postEditor.module.css";

type Props = {
  markdown: string;
  onChange: (markdown: string) => void;
  onReady: (writtenBack: string, loaded: string) => void;
  onFail: () => void;
  disabled: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  reloadKey: number;
};

const TOOLBAR = [
  "Heading",
  "Bold",
  "Italic",
  "Bulleted list",
  "Numbered list",
  "Link",
  "Code",
];

export default function PostBodyVisual(props: Props): React.JSX.Element {
  const { markdown, disabled, invalid, describedBy, reloadKey } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const markdownRef = useRef<string>(markdown);
  const onChangeRef = useRef(props.onChange);
  const onReadyRef = useRef(props.onReady);
  const onFailRef = useRef(props.onFail);
  const disabledRef = useRef<boolean>(disabled);
  const [created, setCreated] = useState<boolean>(false);
  const [linkOpen, setLinkOpen] = useState<boolean>(false);
  const [address, setAddress] = useState<string>("");
  const [linkError, setLinkError] = useState<string>("");

  useEffect(() => {
    markdownRef.current = markdown;
    onChangeRef.current = props.onChange;
    onReadyRef.current = props.onReady;
    onFailRef.current = props.onFail;
    disabledRef.current = disabled;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let live = false;
    const loaded = markdownRef.current;

    const emitter = $prose((ctx) => {
      return new Plugin({
        props: {
          handleTextInput: (view, from, to, text) => {
            const code = inlineCodeSchema.type(ctx);
            const stored = view.state.storedMarks;
            if (!stored || !code.isInSet(stored)) return false;
            const tr = view.state.tr.insertText(text, from, to);
            tr.addMark(from, from + text.length, code.create());
            tr.setStoredMarks([code.create()]);
            view.dispatch(tr);
            return true;
          },
        },
        view: () => ({
          update: (view, prevState) => {
            if (!live || prevState.doc.eq(view.state.doc)) return;
            onChangeRef.current(ctx.get(serializerCtx)(view.state.doc));
          },
        }),
      });
    });

    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, container);
        ctx.set(defaultValueCtx, loaded);
        ctx.update(editorViewOptionsCtx, (prev) => ({
          ...prev,
          editable: () => !disabledRef.current,
          attributes: {
            role: "textbox",
            "aria-multiline": "true",
            "aria-label": "Post text",
            class: `${styles.surface} prose max-w-none`,
          },
        }));
      })
      .use(commonmark)
      .use(history)
      .use(emitter);

    async function start(): Promise<void> {
      try {
        await editor.create();
      } catch {
        if (!cancelled) onFailRef.current();
        return;
      }
      if (cancelled) {
        await editor.destroy();
        return;
      }
      editorRef.current = editor;
      const written = editor.action((ctx) =>
        ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc),
      );
      live = true;
      setCreated(true);
      onReadyRef.current(written, loaded);
    }
    void start();

    return () => {
      cancelled = true;
      live = false;
      if (editorRef.current === editor) {
        editorRef.current = null;
        void editor.destroy();
      }
      setCreated(false);
    };
  }, [reloadKey]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!created || !editor) return;
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const dom = view.dom;
    if (disabled) dom.setAttribute("aria-disabled", "true");
    else dom.removeAttribute("aria-disabled");
    view.setProps({ editable: () => !disabledRef.current });
    if (invalid) dom.setAttribute("aria-invalid", "true");
    else dom.removeAttribute("aria-invalid");
    if (describedBy) dom.setAttribute("aria-describedby", describedBy);
    else dom.removeAttribute("aria-describedby");
  }, [created, invalid, describedBy, disabled]);

  function focusSurface(): void {
    editorRef.current?.action((ctx) => ctx.get(editorViewCtx).focus());
  }

  function runCommand(key: Parameters<typeof callCommand>[0], payload?: unknown): void {
    const editor = editorRef.current;
    if (!editor) return;
    editor.action(callCommand(key as never, payload as never));
    focusSurface();
  }

  function toggleHeading(): void {
    const editor = editorRef.current;
    if (!editor) return;
    editor.action((ctx) => {
      const { $from } = ctx.get(editorViewCtx).state.selection;
      const node = $from.parent;
      const isLevelTwo = node.type.name === "heading" && node.attrs.level === 2;
      ctx.get(commandsCtx).call(wrapInHeadingCommand.key, isLevelTwo ? 0 : 2);
    });
    focusSurface();
  }

  function removeLink(ctx: Parameters<Parameters<Editor["action"]>[0]>[0]): void {
    const view = ctx.get(editorViewCtx);
    const type = linkSchema.type(ctx);
    const { from, to, $from, empty } = view.state.selection;
    let start = from;
    let end = to;
    if (empty) {
      const parent = $from.parent;
      const base = $from.start();
      const cursor = $from.parentOffset;
      const spans: { from: number; to: number; href: unknown }[] = [];
      parent.forEach((child, offset) => {
        const mark = child.marks.find((m) => m.type === type);
        spans.push({
          from: offset,
          to: offset + child.nodeSize,
          href: mark ? mark.attrs.href : null,
        });
      });
      const index = spans.findIndex((s) => s.href !== null && s.from <= cursor && cursor <= s.to);
      if (index < 0) return;
      let first = index;
      let last = index;
      while (first > 0 && spans[first - 1].href === spans[index].href) first -= 1;
      while (last < spans.length - 1 && spans[last + 1].href === spans[index].href) last += 1;
      start = base + spans[first].from;
      end = base + spans[last].to;
    }
    view.dispatch(view.state.tr.removeMark(start, end, type));
  }

  function pressLink(): void {
    const editor = editorRef.current;
    if (!editor) return;
    const inLink = editor.action((ctx) =>
      ctx.get(commandsCtx).call(isMarkSelectedCommand.key, linkSchema.type(ctx)),
    );
    if (inLink) {
      editor.action((ctx) => removeLink(ctx));
      focusSurface();
      return;
    }
    setAddress("");
    setLinkError("");
    setLinkOpen(true);
  }

  function closeLink(): void {
    setLinkOpen(false);
    setLinkError("");
    focusSurface();
  }

  function applyLink(): void {
    if (!isSafeLinkAddress(address)) {
      setLinkError(
        address.trim() === ""
          ? POST_BODY_MESSAGES.linkRequired
          : POST_BODY_MESSAGES.linkUnsafe,
      );
      return;
    }
    runCommand(toggleLinkCommand.key, { href: address.trim() });
    setLinkOpen(false);
    setLinkError("");
  }

  function pressCode(): void {
    const editor = editorRef.current;
    if (!editor) return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { state } = view;
      if (!state.selection.empty) {
        ctx.get(commandsCtx).call(toggleInlineCodeCommand.key);
        return;
      }
      const type = inlineCodeSchema.type(ctx);
      const marks = state.storedMarks ?? state.selection.$from.marks();
      view.dispatch(
        type.isInSet(marks)
          ? state.tr.removeStoredMark(type)
          : state.tr.addStoredMark(type.create()),
      );
    });
    focusSurface();
  }

  function press(label: string): void {
    if (label === "Heading") toggleHeading();
    else if (label === "Bold") runCommand(toggleStrongCommand.key);
    else if (label === "Italic") runCommand(toggleEmphasisCommand.key);
    else if (label === "Bulleted list") runCommand(wrapInBulletListCommand.key);
    else if (label === "Numbered list") runCommand(wrapInOrderedListCommand.key);
    else if (label === "Link") pressLink();
    else if (label === "Code") pressCode();
  }

  return (
    <div className={styles.wrapper}>
      <div role="toolbar" aria-label="Formatting" className={styles.toolbar}>
        {TOOLBAR.map((label) => (
          <button
            key={label}
            type="button"
            title={label}
            style={buttonStyle}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => press(label)}
          >
            {label}
          </button>
        ))}
      </div>
      {linkOpen && (
        <div role="group" aria-label="Link" className={styles.linkForm}>
          <input
            type="text"
            aria-label="Link address"
            className={styles.linkInput}
            style={inputStyle}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              } else if (e.key === "Escape") {
                e.preventDefault();
                closeLink();
              }
            }}
          />
          <button type="button" style={buttonStyle} onClick={applyLink}>
            Apply link
          </button>
          <button type="button" style={buttonStyle} onClick={closeLink}>
            Cancel link
          </button>
          {linkError && (
            <p role="alert" className={styles.linkError}>
              {linkError}
            </p>
          )}
        </div>
      )}
      <div ref={containerRef} />
    </div>
  );
}
