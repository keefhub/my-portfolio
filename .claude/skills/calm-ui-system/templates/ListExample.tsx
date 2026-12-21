// Calm UI system: one worked screen. A list that stays on screen, with Add and Edit in a FormWindow,
// a confirmed Delete, an empty state, a failed save that keeps the window open, and the shared words.
// Replace `save` and `remove` with the app's own data calls.
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button, Card, EmptyState, ErrorMessage, Field } from "./primitives";
import { ConfirmDialog, FormWindow } from "./windows";
import { addLabel, deleteLabel, deleteQuestion, emptySentence, failedSentence } from "./words";

type Note = { id: string; title: string; body: string };
type Draft = { title: string; body: string };
type Open = { mode: "add" } | { mode: "edit"; note: Note } | null;

export function NotesList(props: {
  notes: Note[];
  save: (draft: Draft, id?: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}): React.JSX.Element {
  const [open, setOpen] = useState<Open>(null);
  const [deleting, setDeleting] = useState<Note | null>(null);
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const [deleteBusy, setDeleteBusy] = useState(false);

  return (
    <section data-app-shell aria-labelledby="notes-title" style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
        <h2 id="notes-title">Notes</h2>
        <Button kind="primary" icon={Plus} onClick={() => setOpen({ mode: "add" })}>
          {addLabel("note")}
        </Button>
      </header>

      {props.notes.length === 0 ? (
        <EmptyState sentence={emptySentence("notes")} />
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {props.notes.map((note) => (
            <li key={note.id}>
              <Card label={note.title}>
                <span>{note.title}</span>
                <div style={{ display: "flex", gap: "0.25rem" }}>
                  <Button kind="quiet" onClick={() => setOpen({ mode: "edit", note })}>Edit</Button>
                  <Button kind="quiet" onClick={() => setDeleting(note)}>Delete</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <NoteWindow
          key={open.mode === "edit" ? open.note.id : "add"}
          initial={open.mode === "edit" ? { title: open.note.title, body: open.note.body } : { title: "", body: "" }}
          title={open.mode === "edit" ? `Edit ${open.note.title}` : addLabel("note")}
          onSave={(draft) => props.save(draft, open.mode === "edit" ? open.note.id : undefined)}
          onClose={() => setOpen(null)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          question={deleteQuestion(deleting.title)}
          confirmText={deleteLabel("note")}
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => {
            setDeleting(null);
            setDeleteError(undefined);
          }}
          onConfirm={async () => {
            setDeleteBusy(true);
            try {
              await props.remove(deleting.id);
              setDeleting(null);
              setDeleteError(undefined);
            } catch {
              setDeleteError(failedSentence("the note", "deleted"));
            } finally {
              setDeleteBusy(false);
            }
          }}
        />
      )}
    </section>
  );
}

function NoteWindow(props: {
  initial: Draft;
  title: string;
  onSave: (draft: Draft) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState<Draft>(props.initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [titleError, setTitleError] = useState<string | undefined>();
  const dirty = draft.title !== props.initial.title || draft.body !== props.initial.body;

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (draft.title.trim() === "") {
      setTitleError("Give the note a title.");
      return;
    }
    setTitleError(undefined);
    setBusy(true);
    setError(undefined);
    try {
      await props.onSave({ title: draft.title.trim(), body: draft.body });
      props.onClose();
    } catch {
      // The window stays open with everything typed; Save can be pressed again.
      setError(failedSentence("the note", "saved"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormWindow title={props.title} thing="note" formId="note-form" dirty={dirty} busy={busy} size="wide" onClose={props.onClose}>
      {error && <ErrorMessage text={error} />}
      <form id="note-form" onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <Field label="Title" required value={draft.title} error={titleError} disabled={busy} onChange={(title) => setDraft({ ...draft, title })} />
        <Field label="Text" multiline value={draft.body} disabled={busy} onChange={(body) => setDraft({ ...draft, body })} />
      </form>
    </FormWindow>
  );
}
