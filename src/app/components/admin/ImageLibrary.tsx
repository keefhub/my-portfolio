"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ALLOWED_IMAGE_TYPES,
  IMAGE_DASH,
  IMAGE_MESSAGES,
  formatBytes,
  formatDimensions,
  svgDimensions,
  validateImageFile,
  type UploadedImage,
} from "@/lib/admin/images";
import { IMAGE_USAGE_MESSAGES, usageText, type ImageUsage } from "@/lib/admin/imageUsage";
import {
  ImageGoneError,
  deleteImage,
  listImages,
  loadImageUsage,
  uploadImage,
} from "@/lib/admin/imagesClient";
import styles from "./imageGallery.module.css";

type ListState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; images: UploadedImage[] };

type UsageState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "failed" }
  | { kind: "ready"; usage: ImageUsage };

type Message = { kind: "error" | "status"; text: string } | null;

const SVG_READ_LIMIT = 4096;
const PIXEL_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];

const buttonStyle: React.CSSProperties = {
  minHeight: 44,
  background: "var(--surface-alt)",
  border: "1px solid var(--border-strong)",
  color: "var(--foreground)",
  borderRadius: "var(--radius-md)",
  padding: "0 16px",
  cursor: "pointer",
};

function carriesFiles(event: { dataTransfer: DataTransfer | null }): boolean {
  const types = event.dataTransfer?.types;
  return types ? Array.from(types).includes("Files") : false;
}

async function readSvgHead(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { credentials: "omit", signal });
  if (!response.ok) throw new Error("svg fetch failed");
  const reader = response.body?.getReader();
  if (!reader) return (await response.text()).slice(0, SVG_READ_LIMIT);
  const decoder = new TextDecoder();
  let text = "";
  let total = 0;
  while (total < SVG_READ_LIMIT) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return text.slice(0, SVG_READ_LIMIT);
}

type CardProps = {
  record: UploadedImage;
  usageLine: string | null;
  busy: boolean;
  confirming: boolean;
  onCopy: () => void;
  onAskDelete: () => void;
  onConfirm: () => void;
  onCancel: () => void;
};

function GalleryCard(props: CardProps): React.JSX.Element {
  const { record, usageLine, busy, confirming } = props;
  const [dimensions, setDimensions] = useState("\u2026");

  useEffect(() => {
    if (record.contentType !== "image/svg+xml") return;
    const controller = new AbortController();
    readSvgHead(record.url, controller.signal)
      .then((markup) => {
        if (controller.signal.aborted) return;
        const size = svgDimensions(markup);
        setDimensions(size ? formatDimensions(size.width, size.height) : IMAGE_DASH);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setDimensions(IMAGE_DASH);
      });
    return () => controller.abort();
  }, [record.url, record.contentType]);

  const measured = PIXEL_TYPES.includes(record.contentType);

  return (
    <li className={styles.card}>
      <Image
        src={record.url}
        alt={record.name}
        width={160}
        height={160}
        unoptimized
        loading="eager"
        className={styles.preview}
        onLoad={
          measured
            ? (event) => {
                const target = event.currentTarget as HTMLImageElement;
                setDimensions(formatDimensions(target.naturalWidth, target.naturalHeight));
              }
            : undefined
        }
        onError={measured ? () => setDimensions(IMAGE_DASH) : undefined}
      />
      <span className={styles.name}>{record.name}</span>
      <span className={styles.muted}>{formatBytes(record.size)}</span>
      <span className={styles.muted}>{dimensions}</span>
      {usageLine !== null && <span className={styles.muted}>{usageLine}</span>}
      <div className={styles.actions}>
        <button type="button" style={buttonStyle} disabled={busy} onClick={props.onCopy}>
          Copy address
        </button>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy || confirming}
          onClick={props.onAskDelete}
        >
          Delete
        </button>
      </div>
      {confirming && (
        <div role="group" aria-label="Confirm delete" className={styles.confirm}>
          <p className={styles.confirmText}>
            {`Delete "${record.name}"? Records that still use this image will show a broken image.`}
          </p>
          <div className={styles.actions}>
            <button type="button" style={buttonStyle} disabled={busy} onClick={props.onConfirm}>
              Confirm
            </button>
            <button type="button" style={buttonStyle} disabled={busy} onClick={props.onCancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function ImageLibrary(props: { onCount?: (count: number) => void }): React.JSX.Element {
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [usage, setUsage] = useState<UsageState>({ kind: "idle" });
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const readSeq = useRef(0);
  const onCountRef = useRef(props.onCount);

  useEffect(() => {
    onCountRef.current = props.onCount;
  });

  const load = useCallback(async (): Promise<void> => {
    readSeq.current += 1;
    const seq = readSeq.current;
    let images: UploadedImage[];
    try {
      images = await listImages();
    } catch {
      if (!mounted.current || seq !== readSeq.current) return;
      setConfirming(null);
      setUsage({ kind: "idle" });
      setList({ kind: "failed" });
      return;
    }
    if (!mounted.current || seq !== readSeq.current) return;
    setConfirming(null);
    setList({ kind: "ready", images });
    onCountRef.current?.(images.length);
    if (images.length === 0) {
      setUsage({ kind: "idle" });
      return;
    }
    setUsage({ kind: "checking" });
    try {
      const read = await loadImageUsage();
      if (!mounted.current || seq !== readSeq.current) return;
      setUsage({ kind: "ready", usage: read });
    } catch {
      if (!mounted.current || seq !== readSeq.current) return;
      setUsage({ kind: "failed" });
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void Promise.resolve().then(load);
    return () => {
      mounted.current = false;
    };
  }, [load]);

  useEffect(() => {
    function cancelFileDrag(event: DragEvent): void {
      if (carriesFiles(event)) event.preventDefault();
    }
    window.addEventListener("dragover", cancelFileDrag);
    window.addEventListener("drop", cancelFileDrag);
    return () => {
      window.removeEventListener("dragover", cancelFileDrag);
      window.removeEventListener("drop", cancelFileDrag);
    };
  }, []);

  function show(kind: "error" | "status", text: string): void {
    setMessage({ kind, text });
  }

  async function startUpload(files: File[]): Promise<void> {
    if (busyRef.current) return;
    if (files.length === 0) {
      show("error", IMAGE_MESSAGES.noFile);
      return;
    }
    if (files.length > 1) {
      show("error", IMAGE_MESSAGES.oneAtATime);
      return;
    }
    const file = files[0];
    const refusal = validateImageFile(file);
    if (refusal) {
      show("error", refusal);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    show("status", IMAGE_MESSAGES.uploading);
    try {
      await uploadImage(file);
      if (!mounted.current) return;
      setMessage(null);
      busyRef.current = false;
      setBusy(false);
      await load();
    } catch {
      if (!mounted.current) return;
      show("error", IMAGE_MESSAGES.uploadFailed);
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    if (files.length === 0) return;
    void startUpload(files);
    input.value = "";
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    void startUpload(Array.from(event.dataTransfer.files));
  }

  function handleDragOver(event: React.DragEvent<HTMLDivElement>): void {
    if (!carriesFiles(event) || busyRef.current) return;
    event.preventDefault();
    setDragging(true);
  }

  function handleDragLeave(event: React.DragEvent<HTMLDivElement>): void {
    const next = event.relatedTarget;
    if (next instanceof Node && areaRef.current?.contains(next)) return;
    setDragging(false);
  }

  async function handleCopy(record: UploadedImage): Promise<void> {
    setMessage(null);
    try {
      await navigator.clipboard.writeText(record.url);
      show("status", IMAGE_MESSAGES.copied);
    } catch {
      show("error", IMAGE_MESSAGES.copyFailed);
    }
  }

  async function handleConfirm(record: UploadedImage): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    show("status", IMAGE_MESSAGES.deleting);
    let reload = false;
    try {
      await deleteImage(record.id);
      setMessage(null);
      reload = true;
    } catch (err) {
      if (err instanceof ImageGoneError) {
        show("error", IMAGE_MESSAGES.alreadyDeleted);
        reload = true;
      } else {
        show("error", IMAGE_MESSAGES.deleteFailed);
        setConfirming(null);
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
    if (reload && mounted.current) await load();
  }

  function usageLineOf(record: UploadedImage): string | null {
    if (usage.kind === "checking") return IMAGE_USAGE_MESSAGES.checking;
    if (usage.kind === "failed") return IMAGE_USAGE_MESSAGES.unavailable;
    if (usage.kind === "ready") return usageText(usage.usage[record.id] ?? []);
    return null;
  }

  let area: React.JSX.Element;
  if (list.kind === "loading") {
    area = (
      <p role="status" style={{ margin: 0, color: "var(--muted)" }}>
        {IMAGE_MESSAGES.loading}
      </p>
    );
  } else if (list.kind === "failed") {
    area = (
      <p role="alert" style={{ margin: 0, color: "var(--accent-secondary-ink)" }}>
        {IMAGE_MESSAGES.loadFailed}
      </p>
    );
  } else if (list.images.length === 0) {
    area = <p style={{ margin: 0, color: "var(--muted)" }}>{IMAGE_MESSAGES.emptyList}</p>;
  } else {
    area = (
      <>
        {usage.kind === "failed" && (
          <p role="status" className={styles.notice}>
            {IMAGE_USAGE_MESSAGES.loadFailed}
          </p>
        )}
        <ul aria-label="Uploaded images" className={styles.list}>
          {list.images.map((record) => (
            <GalleryCard
              key={record.id}
              record={record}
              usageLine={usageLineOf(record)}
              busy={busy}
              confirming={confirming === record.id}
              onCopy={() => void handleCopy(record)}
              onAskDelete={() => setConfirming(record.id)}
              onConfirm={() => void handleConfirm(record)}
              onCancel={() => setConfirming(null)}
            />
          ))}
        </ul>
      </>
    );
  }

  return (
    <section
      aria-label="Image library"
      style={{ display: "flex", flexDirection: "column", gap: 12, color: "var(--foreground)" }}
    >
      <h2 style={{ margin: 0 }}>Images</h2>
      <p style={{ margin: 0, color: "var(--muted)" }}>PNG, JPEG, WebP or SVG, up to 5 MB.</p>
      <div
        ref={areaRef}
        role="group"
        aria-label="Drop area"
        className={dragging && !busy ? `${styles.dropArea} ${styles.dropActive}` : styles.dropArea}
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <span>Drop an image here or</span>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          Browse
        </button>
        <input
          ref={inputRef}
          type="file"
          aria-label="Image file"
          accept={ALLOWED_IMAGE_TYPES.join(",")}
          disabled={busy}
          className={styles.hiddenField}
          onChange={handleChange}
        />
      </div>
      {message ? (
        message.kind === "error" ? (
          <p role="alert" style={{ margin: 0, color: "var(--accent-secondary-ink)", overflowWrap: "anywhere" }}>
            {message.text}
          </p>
        ) : (
          <p role="status" style={{ margin: 0, color: "var(--muted)" }}>
            {message.text}
          </p>
        )
      ) : (
        <p style={{ margin: 0 }} />
      )}
      {area}
    </section>
  );
}
