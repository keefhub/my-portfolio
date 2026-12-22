"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { IMAGE_MESSAGES, type UploadedImage } from "@/lib/admin/images";
import { listImages } from "@/lib/admin/imagesClient";
import { POST_IMAGE_MESSAGES } from "@/lib/admin/postImages";
import { ErrorMessage } from "./formParts";
import PickerSurface from "./PickerSurface";
import styles from "./imagePicker.module.css";

export type PostImagePickerProps = {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  disabled: boolean;
  onPick: (image: UploadedImage) => void;
  onClose: (reason: "escape" | "outside" | "scrim" | "button") => void;
};

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; images: UploadedImage[] };

export default function PostImagePicker(props: PostImagePickerProps): React.JSX.Element {
  const { open, anchorRef, disabled, onPick, onClose } = props;
  return (
    <PickerSurface open={open} label="Choose an image" anchorRef={anchorRef} onClose={onClose}>
      <PickerBody disabled={disabled} onPick={onPick} onClose={onClose} />
    </PickerSurface>
  );
}

// Mounted only while the dialog is open, so every opening starts one read and one pick.
function PickerBody(props: {
  disabled: boolean;
  onPick: PostImagePickerProps["onPick"];
  onClose: PostImagePickerProps["onClose"];
}): React.JSX.Element {
  const { disabled, onPick, onClose } = props;
  const [state, setState] = useState<State>({ kind: "loading" });
  const picked = useRef<boolean>(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let current = true;
    closeRef.current?.focus();
    listImages().then(
      (images) => {
        if (current) setState({ kind: "ready", images });
      },
      () => {
        if (current) setState({ kind: "failed" });
      },
    );
    return () => {
      current = false;
    };
  }, []);

  function handlePick(image: UploadedImage): void {
    if (picked.current) return;
    picked.current = true;
    onPick(image);
  }

  return (
    <>
      <p className={styles.title}>Choose an image</p>
      {state.kind === "loading" && (
        <p role="status" className={styles.state}>
          {IMAGE_MESSAGES.loading}
        </p>
      )}
      {state.kind === "failed" && (
        <ErrorMessage text={POST_IMAGE_MESSAGES.failed} />
      )}
      {state.kind === "ready" && state.images.length === 0 && (
        <p role="status" className={styles.state}>
          {POST_IMAGE_MESSAGES.empty}
        </p>
      )}
      {state.kind === "ready" && state.images.length > 0 && (
        <ul aria-label="Library images" className={styles.list}>
          {state.images.map((image) => (
            <li key={image.id} className={styles.item}>
              <button
                type="button"
                className={styles.pick}
                disabled={disabled}
                onClick={() => handlePick(image)}
              >
                <Image
                  src={image.url}
                  alt=""
                  width={48}
                  height={48}
                  unoptimized
                  className={styles.preview}
                />
                <span className={styles.name}>{image.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" ref={closeRef} className={styles.close} onClick={() => onClose("button")}>
        Close picker
      </button>
    </>
  );
}
