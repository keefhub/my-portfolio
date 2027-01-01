"use client";

import { saveLabel } from "@/lib/admin/formWords";
import { useEffect, useRef, useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  checkTagName,
  tagProblemMessage,
  TAG_MESSAGES,
  type TagColour,
  type TaskTag,
} from "@/lib/admin/taskTags";
import { buttonProps, ErrorMessage } from "./formParts";
import { TagChip, TagForm } from "./TagParts";
import styles from "./taskBoard.module.css";

export default function TaskTagsEditor(props: {
  tags: TaskTag[];
  initialTagIds: string[];
  busy: boolean;
  message: string | undefined;
  onCreateTag: (
    name: string,
    colour: TagColour,
  ) => Promise<{ ok: true; tag: TaskTag } | { ok: false; message: string }>;
  onSave: (tagIds: string[]) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const { tags, busy, message } = props;
  const [checked, setChecked] = useState<string[]>(props.initialTagIds);
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [dismissed, setDismissed] = useState(false);
  const [seenMessage, setSeenMessage] = useState(message);
  const [formKey, setFormKey] = useState(0);
  const firstRef = useRef<HTMLInputElement>(null);

  if (seenMessage !== message) {
    setSeenMessage(message);
    setDismissed(false);
  }

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const clear = (): void => {
    setFormError(undefined);
    setDismissed(true);
  };

  const toggle = (id: string, on: boolean): void => {
    clear();
    setChecked((current) =>
      on
        ? current.includes(id)
          ? current
          : [...current, id]
        : current.filter((item) => item !== id),
    );
  };

  const create = async (name: string, colour: TagColour): Promise<void> => {
    clear();
    const result = checkTagName(name, tags);
    if (!result.ok) {
      setFormError(tagProblemMessage(result.problem));
      return;
    }
    const created = await props.onCreateTag(result.name, colour);
    if (created.ok) {
      setChecked((current) =>
        current.includes(created.tag.id)
          ? current
          : [...current, created.tag.id],
      );
      setFormKey((key) => key + 1);
    } else {
      setFormError(created.message);
    }
  };

  const showMessage =
    message !== undefined && !dismissed && formError === undefined;

  return (
    <div role="group" aria-label="Task tags" className={styles.details}>
      {tags.length === 0 ? (
        <p className={styles.detailText}>{TAG_MESSAGES.noTags}</p>
      ) : (
        <div className={styles.chipGroup}>
          {tags.map((tag, index) => (
            <label key={tag.id} className={styles.colourOption}>
              <input
                type="checkbox"
                ref={index === 0 ? firstRef : undefined}
                checked={checked.includes(tag.id)}
                onChange={(event) => toggle(tag.id, event.target.checked)}
              />
              <TagChip tag={tag} />
            </label>
          ))}
        </div>
      )}
      <TagForm
        key={formKey}
        label="New tag"
        submitLabel={saveLabel("tag")}
        initial={{ name: "", colour: 1 }}
        busy={busy}
        error={formError}
        autoFocus={tags.length === 0}
        onSubmit={(name, colour) => void create(name, colour)}
        onCancel={undefined}
      />
      {showMessage ? (
        <ErrorMessage text={message} />
      ) : null}
      <div className={styles.actions}>
        <button
          type="button"
          {...buttonProps("secondary")}
          disabled={busy}
          onClick={() => {
            clear();
            props.onSave(checked);
          }}
        >
          Save tags
        </button>
        <button type="button" {...buttonProps("secondary")} onClick={props.onCancel}>
          {LIST_MESSAGES.cancel}
        </button>
      </div>
    </div>
  );
}
