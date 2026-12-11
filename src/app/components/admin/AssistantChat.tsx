"use client";

import { useRef, useState } from "react";
import { ASSISTANT_INSTRUCTION_LIMIT, ASSISTANT_MESSAGES } from "@/lib/admin/assistant";
import type { TaskProposal } from "@/lib/admin/assistant";
import { approveTaskProposal } from "@/lib/admin/assistantApprove";
import { createHttpAssistantStore } from "@/lib/admin/assistantClient";
import { formatDay } from "@/lib/admin/calendar";
import { PRIORITY_LABELS } from "@/lib/admin/tasks";
import { useLockedAction } from "./useLockedAction";
import styles from "./panel.module.css";

type CardState = "pending" | "added" | "rejected" | "partial";

type NewEntry =
  | { kind: "owner" | "assistant"; text: string }
  | { kind: "card"; proposal: TaskProposal; state: CardState };

type Entry = NewEntry & { id: number };

const STATE_TEXT: Record<Exclude<CardState, "pending">, string> = {
  added: "Added",
  rejected: "Rejected",
  partial: "Saved without all its parts",
};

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
