"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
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
  imageSchema,
  inlineCodeSchema,
  linkSchema,
  paragraphSchema,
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
import { Plugin, Selection, TextSelection } from "@milkdown/prose/state";
import { POST_BODY_MESSAGES, isSafeLinkAddress } from "@/lib/admin/postBody";
import type { VisualImageTarget } from "@/lib/admin/postImages";
import { buttonStyle, inputStyle } from "./formParts";
import styles from "./postEditor.module.css";

export type VisualHandle = {
  insertImage: (image: VisualImageTarget) => boolean;
};

type Props = {
  ref?: React.Ref<VisualHandle>;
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
  const {
    ref: handleRef,
    markdown,
    disabled,
    invalid,
    describedBy,
    reloadKey,
    onChange,
    onReady,
    onFail,
  } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const markdownRef = useRef<string>(markdown);
  const onChangeRef = useRef(onChange);
  const onReadyRef = useRef(onReady);
  const onFailRef = useRef(onFail);
  const disabledRef = useRef<boolean>(disabled);
  const touchedRef = useRef<boolean>(false);
  const [created, setCreated] = useState<boolean>(false);
  const [linkOpen, setLinkOpen] = useState<boolean>(false);
  const [address, setAddress] = useState<string>("");
  const [linkError, setLinkError] = useState<string>("");

  useEffect(() => {
    markdownRef.current = markdown;
    onChangeRef.current = onChange;
    onReadyRef.current = onReady;
    onFailRef.current = onFail;
    disabledRef.current = disabled;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let live = false;
    touchedRef.current = false;
    const loaded = markdownRef.current;

    const emitter = $prose((ctx) => {
      return new Plugin({
        props: {
          handleDOMEvents: {
            focus: () => {
              touchedRef.current = true;
              return false;
            },
          },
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

  useImperativeHandle(
    handleRef,
    () => ({
      insertImage(image: VisualImageTarget): boolean {
        const editor = editorRef.current;
        if (!editor || disabledRef.current) return false;
        return editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const { state } = view;
          const target = touchedRef.current
            ? state.selection.to
            : Selection.atEnd(state.doc).to;
          const $t = state.doc.resolve(target);
          const imageNode = imageSchema
            .type(ctx)
            .create({ src: image.src, alt: image.alt, title: "" });
          const block = paragraphSchema.type(ctx).create(null, imageNode);
          const tr = state.tr;
          let at: number;
          if ($t.depth === 0) {
            at = target;
            tr.insert(at, block);
          } else if ($t.depth === 1 && $t.parent.type === block.type) {
            if ($t.parent.content.size === 0) {
              at = $t.before(1);
              tr.replaceWith(at, $t.after(1), block);
            } else if ($t.parentOffset === 0) {
              at = $t.before(1);
              tr.insert(at, block);
            } else if ($t.parentOffset === $t.parent.content.size) {
              at = $t.after(1);
              tr.insert(at, block);
            } else {
              tr.split(target);
              at = target + 1;
              tr.insert(at, block);
            }
          } else {
            at = $t.after(1);
            tr.insert(at, block);
          }
          tr.setSelection(
            TextSelection.near(tr.doc.resolve(at + block.nodeSize - 1)),
          );
          view.dispatch(tr.scrollIntoView());
          view.focus();
          return true;
        });
      },
    }),
    [],
  );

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
