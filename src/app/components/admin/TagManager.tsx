"use client";

import { useRef, useState } from "react";
import { addLabel, saveLabel } from "@/lib/admin/formWords";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  checkTagName,
  tagDeleteQuestion,
  tagProblemMessage,
  TAG_MESSAGES,
  taskCountOfTag,
  type TagColour,
  type TaskTag,
  type TaskTagLink,
} from "@/lib/admin/taskTags";
import { buttonProps, ErrorMessage } from "./formParts";
import FormWindow from "./FormWindow";
import { useFormWindow } from "./useFormWindow";
import { TagChip, TagForm } from "./TagParts";
import styles from "./taskBoard.module.css";

type Outcome = { ok: true } | { ok: false; message: string };
type OpenPart = { kind: "new" } | { kind: "change"; id: string } | { kind: "delete"; id: string } | null;

export default function TagManager(props: {
  tags: TaskTag[];
  links: TaskTagLink[];
  busy: boolean;
  onCreate: (name: string, colour: TagColour) => Promise<Outcome>;
  onChange: (id: string, name: string, colour: TagColour) => Promise<Outcome>;
  onDelete: (id: string) => Promise<Outcome>;
}): React.JSX.Element {
  const [open, setOpen] = useState<OpenPart>(null);
  const [message, setMessage] = useState<string | undefined>(undefined);
  const newWindow = useFormWindow("add-tag", { open: open?.kind === "new" });
  const editWindow = useFormWindow("edit-tag", { open: open?.kind === "change" });
  const newRef = useRef<HTMLButtonElement>(null);

  const show = (next: OpenPart): void => {
    setMessage(undefined);
    setOpen(next);
  };

  const changing = open?.kind === "change" ? props.tags.find((tag) => tag.id === open.id) : undefined;

  const closeNew = (): void => {
    show(null);
    newRef.current?.focus();
  };

  const submit = async (name: string, colour: TagColour, selfId: string | undefined): Promise<void> => {
    const checked = checkTagName(name, props.tags, selfId);
    if (!checked.ok) {
      setMessage(tagProblemMessage(checked.problem));
      return;
    }
    setMessage(undefined);
    const outcome =
      selfId === undefined ? await props.onCreate(checked.name, colour) : await props.onChange(selfId, checked.name, colour);
    if (outcome.ok) {
      if (selfId === undefined) closeNew();
      else show(null);
    } else {
      setMessage(outcome.message);
    }
  };

  const confirm = async (id: string): Promise<void> => {
    setMessage(undefined);
    const outcome = await props.onDelete(id);
    if (outcome.ok) show(null);
    else setMessage(outcome.message);
  };

  return (
    <div role="group" aria-label="Manage tags" className={styles.tagForm}>
      <div className={styles.actions}>
        <button type="button" ref={newRef} {...buttonProps("secondary")} onClick={() => show({ kind: "new" })}>
          {addLabel("tag")}
        </button>
      </div>
      {open?.kind === "new" ? (
        <FormWindow title="Add tag" thing="tag" formId={newWindow.formId} dirty={newWindow.dirty} busy={props.busy} onClose={closeNew}>
          <TagForm
            label="New tag"
            submitLabel={saveLabel("tag")}
            formId={newWindow.formId}
            onDirtyChange={newWindow.onDirtyChange}
            initial={{ name: "", colour: 1 }}
            busy={props.busy}
            error={message}
            autoFocus
            onSubmit={(name, colour) => void submit(name, colour, undefined)}
            onCancel={closeNew}
          />
        </FormWindow>
      ) : null}
      {changing ? (
        <FormWindow
          title="Edit tag"
          thing="tag"
          formId={editWindow.formId}
          dirty={editWindow.dirty}
          busy={props.busy}
          onClose={() => show(null)}
        >
          <TagForm
            label="Change tag"
            submitLabel={saveLabel("tag")}
            formId={editWindow.formId}
            onDirtyChange={editWindow.onDirtyChange}
            initial={{ name: changing.name, colour: changing.colour }}
            busy={props.busy}
            error={message}
            autoFocus
            onSubmit={(name, colour) => void submit(name, colour, changing.id)}
            onCancel={() => show(null)}
          />
        </FormWindow>
      ) : null}
      {props.tags.length === 0 ? (
        <p className={styles.note}>{TAG_MESSAGES.noTags}</p>
      ) : (
        <ul aria-label="All tags" className={styles.tagList}>
          {props.tags.map((tag) => {
            const count = taskCountOfTag(props.links, tag.id);
            return (
              <li key={tag.id}>
                <div className={styles.tagRow}>
                  <TagChip tag={tag} />
                  <span>{count === 1 ? "On 1 task" : `On ${count} tasks`}</span>
                  <button
                    type="button"
                    {...buttonProps("secondary")}
                    aria-label={`Edit tag ${tag.name}`}
                    onClick={() => show({ kind: "change", id: tag.id })}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    {...buttonProps("secondary")}
                    aria-label={`Delete tag ${tag.name}`}
                    onClick={() => show({ kind: "delete", id: tag.id })}
                  >
                    Delete
                  </button>
                </div>
                {open?.kind === "delete" && open.id === tag.id ? (
                  <div role="group" aria-label="Confirm tag delete" className={styles.confirm}>
                    <p className={styles.question}>{tagDeleteQuestion(tag.name, count)}</p>
                    {message ? (
                      <ErrorMessage text={message} />
                    ) : null}
                    <div className={styles.actions}>
                      <button type="button" {...buttonProps("secondary")} onClick={() => show(null)}>
                        {LIST_MESSAGES.cancel}
                      </button>
                      <button
                        type="button"
                        {...buttonProps("secondary")}
                        disabled={props.busy}
                        onClick={() => void confirm(tag.id)}
                      >
                        Confirm delete tag
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
