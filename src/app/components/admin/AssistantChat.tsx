"use client";

import { useRef, useState } from "react";
import { ASSISTANT_INSTRUCTION_LIMIT, ASSISTANT_MESSAGES } from "@/lib/admin/assistant";
import type { TaskProposal } from "@/lib/admin/assistant";
import { approveTaskProposal } from "@/lib/admin/assistantApprove";
import { EDIT_MESSAGES } from "@/lib/admin/assistantEdit";
import type { TaskDeletion, TaskEdit } from "@/lib/admin/assistantEdit";
import { CERT_ASSISTANT_MESSAGES } from "@/lib/admin/assistantCert";
import type { ListAddReply, ListDeleteReply, ListEditReply } from "@/lib/admin/assistantLists";
import type { CertAddProposal, CertDeletion, CertEditProposal } from "@/lib/admin/assistantCert";
import { approveCertAdd, approveCertEdit, confirmCertDelete } from "@/lib/admin/assistantCertApprove";
import { approveTaskEdit, confirmTaskDelete } from "@/lib/admin/assistantEditApprove";
import { createHttpAssistantStore } from "@/lib/admin/assistantClient";
import type { AssistantClientReply } from "@/lib/admin/assistantClient";
import { formatDay } from "@/lib/admin/calendar";
import { PRIORITY_LABELS } from "@/lib/admin/tasks";
import { DeleteCard, EditCard } from "./AssistantChangeCards";
import { CertAddCard, CertDeleteCard, CertEditCard } from "./AssistantCertCards";
import { ListCard } from "./AssistantListCards";
import { NoteCard } from "./AssistantNoteCards";
import { PostCard } from "./AssistantPostCards";
import { SubscriptionCard } from "./AssistantSubscriptionCards";
import type { SubscriptionReply } from "@/lib/admin/assistantSubscriptions";
import type { NoteReply } from "@/lib/admin/assistantNotes";
import type { PostReply } from "@/lib/admin/assistantPosts";
import { ProfileCard } from "./AssistantProfileCard";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import { useLockedAction } from "./useLockedAction";
import styles from "./panel.module.css";

type SectionReply =
  | Extract<PostReply, { kind: "post-add" | "post-edit" | "post-delete" }>
  | Extract<NoteReply, { kind: "note-add" | "note-edit" | "note-delete" }>
  | Extract<SubscriptionReply, { kind: "sub-add" | "sub-edit" | "sub-delete" }>;

type SectionCardProps = {
  reply: SectionReply;
  busy: boolean;
  run: ReturnType<typeof useLockedAction>["run"];
  say: (line: string) => void;
};

function isSectionReply(reply: AssistantClientReply): reply is SectionReply {
  switch (reply.kind) {
    case "post-add":
    case "post-edit":
    case "post-delete":
    case "note-add":
    case "note-edit":
    case "note-delete":
    case "sub-add":
    case "sub-edit":
    case "sub-delete":
      return true;
    default:
      return false;
  }
}

function sectionNote(reply: SectionReply): string | null {
  switch (reply.kind) {
    case "post-add":
    case "note-add":
    case "sub-add":
      return reply.proposal.note;
    case "post-edit":
    case "note-edit":
    case "sub-edit":
      return reply.edit.note;
    case "post-delete":
    case "note-delete":
    case "sub-delete":
      return null;
    default: {
      const unreachable: never = reply;
      return unreachable;
    }
  }
}

type CardState = "pending" | "added" | "rejected" | "partial";

type EditCardState = "pending" | "saved" | "rejected" | "partial" | "stale";
type DeleteCardState = "pending" | "deleted" | "cancelled" | "stale";

type CertAddState = "pending" | "added" | "rejected";
type CertEditState = "pending" | "saved" | "rejected" | "stale";
type CertDeleteState = "pending" | "confirming" | "deleted" | "cancelled" | "rejected" | "stale";

type NewEntry =
  | { kind: "owner" | "assistant"; text: string }
  | { kind: "card"; proposal: TaskProposal; state: CardState }
  | { kind: "edit"; edit: TaskEdit; state: EditCardState }
  | { kind: "delete"; deletion: TaskDeletion; state: DeleteCardState }
  | { kind: "cert-add"; proposal: CertAddProposal; state: CertAddState }
  | { kind: "cert-edit"; edit: CertEditProposal; state: CertEditState }
  | { kind: "cert-delete"; deletion: CertDeletion; state: CertDeleteState }
  | { kind: "list"; reply: ListAddReply | ListEditReply | ListDeleteReply }
  | { kind: "profile"; edit: ProfileEditProposal }
  | { kind: "section"; reply: SectionReply };

type Entry = NewEntry & { id: number };

const STATE_TEXT: Record<Exclude<CardState, "pending">, string> = {
  added: "Added",
  rejected: "Rejected",
  partial: "Saved without all its parts",
};

function SectionCard(props: SectionCardProps): React.JSX.Element {
  const { reply, ...rest } = props;
  switch (reply.kind) {
    case "post-add":
    case "post-edit":
    case "post-delete":
      return <PostCard {...rest} reply={reply} />;
    case "note-add":
    case "note-edit":
    case "note-delete":
      return <NoteCard {...rest} reply={reply} />;
    case "sub-add":
    case "sub-edit":
    case "sub-delete":
      return <SubscriptionCard {...rest} reply={reply} />;
    default: {
      const unreachable: never = reply;
      return unreachable;
    }
  }
}

const store = createHttpAssistantStore();

export default function AssistantChat(): React.JSX.Element {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const nextId = useRef(1);
  const approval = useLockedAction();

  const append = (...items: NewEntry[]): void => {
    const withIds: Entry[] = items.map((item) => ({ ...item, id: nextId.current++ }));
    setEntries((current) => [...current, ...withIds]);
  };

  const setCardState = (id: number, state: CardState): void => {
    setEntries((current) => current.map((entry) => (entry.id === id && entry.kind === "card" ? { ...entry, state } : entry)));
  };

  const setEditState = (id: number, state: EditCardState): void => {
    setEntries((current) => current.map((entry) => (entry.id === id && entry.kind === "edit" ? { ...entry, state } : entry)));
  };

  const setDeleteState = (id: number, state: DeleteCardState): void => {
    setEntries((current) => current.map((entry) => (entry.id === id && entry.kind === "delete" ? { ...entry, state } : entry)));
  };

  const setCertState = (id: number, kind: "cert-add" | "cert-edit" | "cert-delete", state: string): void => {
    setEntries((current) => current.map((entry) => (entry.id === id && entry.kind === kind ? ({ ...entry, state } as Entry) : entry)));
  };

  async function send(): Promise<void> {
    const instruction = text.trim();
    if (instruction === "" || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setText("");
    append({ kind: "owner", text: instruction });
    try {
      const reply = await store.send(instruction);
      if (reply.kind === "proposal") {
        append({ kind: "card", proposal: reply.proposal, state: "pending" });
        if (reply.more) append({ kind: "assistant", text: ASSISTANT_MESSAGES.more });
      } else if (reply.kind === "edit") {
        append({ kind: "edit", edit: reply.edit, state: "pending" });
      } else if (reply.kind === "delete") {
        append({ kind: "delete", deletion: reply.deletion, state: "pending" });
      } else if (reply.kind === "cert-add") {
        append({ kind: "cert-add", proposal: reply.proposal, state: "pending" });
        if (reply.proposal.note !== null) append({ kind: "assistant", text: reply.proposal.note });
      } else if (reply.kind === "cert-edit") {
        append({ kind: "cert-edit", edit: reply.edit, state: "pending" });
        if (reply.edit.note !== null) append({ kind: "assistant", text: reply.edit.note });
      } else if (reply.kind === "cert-delete") {
        append({ kind: "cert-delete", deletion: reply.deletion, state: "pending" });
      } else if (reply.kind === "list-add" || reply.kind === "list-edit" || reply.kind === "list-delete") {
        append({ kind: "list", reply });
        const note = reply.kind === "list-add" ? reply.proposal.note : reply.kind === "list-edit" ? reply.edit.note : null;
        if (note !== null) append({ kind: "assistant", text: note });
      } else if (reply.kind === "profile-edit") {
        append({ kind: "profile", edit: reply.edit });
        if (reply.edit.note !== null) append({ kind: "assistant", text: reply.edit.note });
      } else if (isSectionReply(reply)) {
        append({ kind: "section", reply });
        const note = sectionNote(reply);
        if (note !== null) append({ kind: "assistant", text: note });
      } else {
        append({ kind: "assistant", text: reply.text });
      }
    } catch {
      append({ kind: "assistant", text: ASSISTANT_MESSAGES.unavailable });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function approve(id: number, proposal: TaskProposal): Promise<void> {
    await approval.run(async () => {
      const result = await approveTaskProposal(proposal);
      if (result.ok) {
        setCardState(id, "added");
        append({ kind: "assistant", text: ASSISTANT_MESSAGES.added });
      } else if (result.kind === "partial") {
        setCardState(id, "partial");
        append({ kind: "assistant", text: ASSISTANT_MESSAGES.partial });
      } else {
        append({ kind: "assistant", text: ASSISTANT_MESSAGES.notSaved });
      }
    });
  }

  async function approveEdit(id: number, edit: TaskEdit): Promise<void> {
    await approval.run(async () => {
      const result = await approveTaskEdit(edit);
      if (result.ok) {
        setEditState(id, "saved");
        append({ kind: "assistant", text: EDIT_MESSAGES.saved });
      } else if (result.kind === "partial") {
        setEditState(id, "partial");
        append({ kind: "assistant", text: EDIT_MESSAGES.partial });
      } else if (result.kind === "changed") {
        setEditState(id, "stale");
        append({ kind: "assistant", text: EDIT_MESSAGES.changed });
      } else if (result.kind === "gone") {
        setEditState(id, "stale");
        append({ kind: "assistant", text: EDIT_MESSAGES.gone });
      } else {
        append({ kind: "assistant", text: EDIT_MESSAGES.notSaved });
      }
    });
  }

  async function confirmDelete(id: number, deletion: TaskDeletion): Promise<void> {
    await approval.run(async () => {
      const result = await confirmTaskDelete(deletion);
      if (result.ok) {
        setDeleteState(id, "deleted");
        append({ kind: "assistant", text: EDIT_MESSAGES.deleted });
      } else if (result.kind === "changed") {
        setDeleteState(id, "stale");
        append({ kind: "assistant", text: EDIT_MESSAGES.changedDelete });
      } else if (result.kind === "gone") {
        setDeleteState(id, "stale");
        append({ kind: "assistant", text: EDIT_MESSAGES.goneDelete });
      } else {
        append({ kind: "assistant", text: EDIT_MESSAGES.notDeleted });
      }
    });
  }

  async function approveCert(id: number, proposal: CertAddProposal): Promise<void> {
    await approval.run(async () => {
      const result = await approveCertAdd(proposal.content);
      if (result.ok) {
        setCertState(id, "cert-add", "added");
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.added });
      } else {
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.notSaved });
      }
    });
  }

  async function approveCertChange(id: number, edit: CertEditProposal): Promise<void> {
    await approval.run(async () => {
      const result = await approveCertEdit(edit);
      if (result.ok) {
        setCertState(id, "cert-edit", "saved");
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.saved });
      } else if (result.kind === "changed") {
        setCertState(id, "cert-edit", "stale");
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.changed });
      } else if (result.kind === "gone") {
        setCertState(id, "cert-edit", "stale");
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.gone });
      } else {
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.notSaved });
      }
    });
  }

  async function confirmCert(id: number, deletion: CertDeletion): Promise<void> {
    await approval.run(async () => {
      const result = await confirmCertDelete(deletion);
      if (result.ok) {
        setCertState(id, "cert-delete", "deleted");
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.deleted });
      } else if (result.kind === "changed") {
        setCertState(id, "cert-delete", "stale");
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.changedDelete });
      } else if (result.kind === "gone") {
        setCertState(id, "cert-delete", "stale");
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.goneDelete });
      } else {
        append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.notDeleted });
      }
    });
  }

  return (
    <section aria-labelledby="assistant-heading" className={styles.assistant}>
      <h3 id="assistant-heading" className={styles.heading}>
        Assistant
      </h3>
      <p className={styles.text}>Describe a task to add. Nothing is saved until you approve it.</p>
      <div role="log" aria-label="Assistant chat" className={styles.assistantLog}>
        {entries.map((entry) =>
          entry.kind === "card" ? (
            <ProposalCard
              key={entry.id}
              proposal={entry.proposal}
              state={entry.state}
              busy={approval.busy}
              onApprove={() => void approve(entry.id, entry.proposal)}
              onReject={() => setCardState(entry.id, "rejected")}
            />
          ) : entry.kind === "edit" ? (
            <EditCard
              key={entry.id}
              edit={entry.edit}
              state={entry.state}
              busy={approval.busy}
              onApprove={() => void approveEdit(entry.id, entry.edit)}
              onReject={() => {
                setEditState(entry.id, "rejected");
                append({ kind: "assistant", text: EDIT_MESSAGES.rejected });
              }}
            />
          ) : entry.kind === "delete" ? (
            <DeleteCard
              key={entry.id}
              deletion={entry.deletion}
              state={entry.state}
              busy={approval.busy}
              onConfirm={() => void confirmDelete(entry.id, entry.deletion)}
              onCancel={() => {
                setDeleteState(entry.id, "cancelled");
                append({ kind: "assistant", text: EDIT_MESSAGES.cancelled });
              }}
            />
          ) : entry.kind === "cert-add" ? (
            <CertAddCard
              key={entry.id}
              proposal={entry.proposal}
              state={entry.state}
              busy={approval.busy}
              onApprove={() => void approveCert(entry.id, entry.proposal)}
              onReject={() => {
                setCertState(entry.id, "cert-add", "rejected");
                append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.rejected });
              }}
            />
          ) : entry.kind === "cert-edit" ? (
            <CertEditCard
              key={entry.id}
              edit={entry.edit}
              state={entry.state}
              busy={approval.busy}
              onApprove={() => void approveCertChange(entry.id, entry.edit)}
              onReject={() => {
                setCertState(entry.id, "cert-edit", "rejected");
                append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.rejected });
              }}
            />
          ) : entry.kind === "cert-delete" ? (
            <CertDeleteCard
              key={entry.id}
              deletion={entry.deletion}
              state={entry.state}
              busy={approval.busy}
              onApprove={() => setCertState(entry.id, "cert-delete", "confirming")}
              onReject={() => {
                setCertState(entry.id, "cert-delete", "rejected");
                append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.rejectedDelete });
              }}
              onConfirm={() => void confirmCert(entry.id, entry.deletion)}
              onCancel={() => {
                setCertState(entry.id, "cert-delete", "cancelled");
                append({ kind: "assistant", text: CERT_ASSISTANT_MESSAGES.cancelled });
              }}
            />
          ) : entry.kind === "list" ? (
            <ListCard
              key={entry.id}
              reply={entry.reply}
              busy={approval.busy}
              run={approval.run}
              say={(line) => append({ kind: "assistant", text: line })}
            />
          ) : entry.kind === "profile" ? (
            <ProfileCard
              key={entry.id}
              edit={entry.edit}
              busy={approval.busy}
              run={approval.run}
              say={(line) => append({ kind: "assistant", text: line })}
            />
          ) : entry.kind === "section" ? (
            <SectionCard
              key={entry.id}
              reply={entry.reply}
              busy={approval.busy}
              run={approval.run}
              say={(line) => append({ kind: "assistant", text: line })}
            />
          ) : (
            <p key={entry.id} className={entry.kind === "owner" ? styles.assistantOwner : styles.assistantReply}>
              {entry.text}
            </p>
          ),
        )}
      </div>
      {sending && (
        <p role="status" className={styles.text}>
          {ASSISTANT_MESSAGES.working}
        </p>
      )}
      <label className={styles.assistantLabel}>
        Instruction
        <textarea
          className={styles.assistantInput}
          value={text}
          maxLength={ASSISTANT_INSTRUCTION_LIMIT}
          rows={3}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <button type="button" className={styles.cardButton} disabled={text.trim() === "" || sending} onClick={() => void send()}>
        Send
      </button>
    </section>
  );
}

function ProposalCard(props: {
  proposal: TaskProposal;
  state: CardState;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}): React.JSX.Element {
  const { proposal, state, busy, onApprove, onReject } = props;
  const settled = state !== "pending";
  const rows: Array<{ label: string; value: React.ReactNode }> = [];
  if (proposal.dueDate !== null) rows.push({ label: "Due date", value: formatDay(proposal.dueDate) });
  if (proposal.priority !== null) rows.push({ label: "Priority", value: PRIORITY_LABELS[proposal.priority] });
  if (proposal.points !== null) rows.push({ label: "Points", value: String(proposal.points) });
  if (proposal.tags.length > 0) {
    rows.push({ label: "Tags", value: proposal.tags.map((tag) => (tag.isNew ? `${tag.name} (new)` : tag.name)).join(", ") });
  }
  if (proposal.description !== "") rows.push({ label: "Description", value: proposal.description });
  if (proposal.checklist.length > 0) {
    rows.push({
      label: "Checklist",
      value: (
        <ul className={styles.assistantChecklist}>
          {proposal.checklist.map((item, index) => (
            <li key={index}>
              <label>
                <input type="checkbox" disabled checked={false} readOnly /> {item}
              </label>
            </li>
          ))}
        </ul>
      ),
    });
  }
  return (
    <div role="group" aria-label="Proposed task" className={styles.assistantCard}>
      <p className={styles.assistantCardTitle}>{proposal.title}</p>
      {rows.length > 0 && (
        <dl className={styles.assistantRows}>
          {rows.map((row) => (
            <div key={row.label} className={styles.assistantRow}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {settled && <p className={styles.text}>{STATE_TEXT[state]}</p>}
      <div className={styles.assistantActions}>
        <button type="button" className={styles.cardButton} disabled={busy || settled} onClick={onApprove}>
          Approve
        </button>
        <button type="button" className={styles.cardButton} disabled={busy || settled} onClick={onReject}>
          Reject
        </button>
      </div>
    </div>
  );
}
