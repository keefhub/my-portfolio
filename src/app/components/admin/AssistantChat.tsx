"use client";

import { useCallback, useRef, useState } from "react";
import { ASSISTANT_INSTRUCTION_LIMIT, ASSISTANT_MESSAGES } from "@/lib/admin/assistant";
import { approveTaskProposal } from "@/lib/admin/assistantApprove";
import { EDIT_MESSAGES } from "@/lib/admin/assistantEdit";
import { approveTaskEdit, confirmTaskDelete } from "@/lib/admin/assistantEditApprove";
import { createHttpAssistantStore } from "@/lib/admin/assistantClient";
import type { AssistantClientReply } from "@/lib/admin/assistantClient";
import { isQuestionReply } from "@/lib/admin/assistantQuestion";
import { keepTurns } from "@/lib/admin/assistantThread";
import type { AssistantTurn } from "@/lib/admin/assistantThread";
import type { ListAddReply, ListDeleteReply, ListEditReply } from "@/lib/admin/assistantLists";
import type { NoteReply } from "@/lib/admin/assistantNotes";
import type { PostReply } from "@/lib/admin/assistantPosts";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import { ChangeCard } from "./AssistantCardParts";
import type { CardState, ChangeCardSpec } from "./AssistantCardParts";
import { proposalSpec, taskDeleteSpec, taskEditSpec } from "./AssistantChangeCards";
import { listAddSpec, listDeleteSpec, listEditSpec } from "./AssistantListCards";
import { noteAddSpec, noteDeleteSpec, noteEditSpec } from "./AssistantNoteCards";
import { postAddSpec, postDeleteSpec, postEditSpec } from "./AssistantPostCards";
import { incomeSetSpec, spendSetSpec } from "./AssistantMoneyCards";
import { profileEditSpec } from "./AssistantProfileCard";
import { useLockedAction } from "./useLockedAction";
import styles from "./panel.module.css";

// Every reply that is not a plain message is shown as one approval card.
type CardReply = Exclude<AssistantClientReply, { kind: "message" }>;
// The approval card of every kind of reply; the switch is exhaustive, so a kind added to the union without a case is a type error.
function specOf(reply: CardReply): ChangeCardSpec {
  switch (reply.kind) {
    case "proposal":
      return proposalSpec(reply.proposal, reply.more, approveTaskProposal, ASSISTANT_MESSAGES, reply.marks);
    case "edit":
      return taskEditSpec(reply.edit, approveTaskEdit, EDIT_MESSAGES, reply.marks);
    case "delete":
      return taskDeleteSpec(reply.deletion, confirmTaskDelete, EDIT_MESSAGES);
    case "list-add":
      return listAddSpec(reply);
    case "list-edit":
      return listEditSpec(reply);
    case "list-delete":
      return listDeleteSpec(reply);
    case "profile-edit":
      return profileEditSpec(reply.edit, reply.marks);
    case "post-add":
      return postAddSpec(reply);
    case "post-edit":
      return postEditSpec(reply);
    case "post-delete":
      return postDeleteSpec(reply);
    case "note-add":
      return noteAddSpec(reply);
    case "note-edit":
      return noteEditSpec(reply);
    case "note-delete":
      return noteDeleteSpec(reply);
    case "income-set":
      return incomeSetSpec(reply.edit, reply.marks);
    case "spend-set":
      return spendSetSpec(reply.edit, reply.marks);
    default: {
      const unreachable: never = reply;
      return unreachable;
    }
  }
}

type NewEntry = { kind: "owner" | "assistant"; text: string } | { kind: "card"; spec: ChangeCardSpec };

type Entry = NewEntry & { id: number };

const store = createHttpAssistantStore();

export default function AssistantChat(): React.JSX.Element {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const nextId = useRef(1);
  const approval = useLockedAction();
  // The open conversation lives in these refs and this state only: the earlier turns and the one open card.
  const turnsRef = useRef<AssistantTurn[]>([]);
  const cardStates = useRef(new Map<number, CardState>());
  const openId = useRef<number | null>(null);
  // True while the last reply was a question, so the next message carries the turns.
  const questionOpen = useRef(false);
  const [replacedIds, setReplacedIds] = useState<ReadonlySet<number>>(new Set());

  const reportState = useCallback((id: number, state: CardState): void => {
    cardStates.current.set(id, state);
    const open = state === "pending" || state === "confirming";
    if (open) openId.current = id;
    else if (openId.current === id) openId.current = null;
  }, []);

  const append = (...items: NewEntry[]): void => {
    const withIds: Entry[] = items.map((item) => ({ ...item, id: nextId.current++ }));
    setEntries((current) => [...current, ...withIds]);
  };

  async function send(): Promise<void> {
    const instruction = text.trim();
    if (instruction === "" || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setText("");
    append({ kind: "owner", text: instruction });
    try {
      const keep = openId.current !== null || questionOpen.current;
      if (!keep) turnsRef.current = [];
      const sentTurns = keep ? turnsRef.current : [];
      const { reply, turn } = await store.send(instruction, sentTurns);
      if (reply.kind === "message") {
        append({ kind: "assistant", text: reply.text });
        if (isQuestionReply(reply)) {
          questionOpen.current = true;
          turnsRef.current = keepTurns(sentTurns, { instruction, reply: turn });
        } else {
          questionOpen.current = false;
        }
      } else {
        questionOpen.current = false;
        const spec = specOf(reply);
        const closing = openId.current;
        if (closing !== null) {
          const id = closing;
          setReplacedIds((current) => new Set(current).add(id));
          openId.current = null;
        }
        turnsRef.current = keepTurns(sentTurns, { instruction, reply: turn });
        append({ kind: "card", spec });
        const note = spec.note ?? null;
        if (note !== null) append({ kind: "assistant", text: note });
      }
    } catch {
      append({ kind: "assistant", text: ASSISTANT_MESSAGES.unavailable });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <section aria-labelledby="assistant-heading" className={styles.assistant}>
      <h3 id="assistant-heading" className={styles.heading}>
        Assistant
      </h3>
      <p className={styles.text}>Describe what to add, change or delete in the panel. Nothing is saved until you approve it.</p>
      <div role="log" aria-label="Assistant chat" className={styles.assistantLog}>
        {entries.map((entry) =>
          entry.kind === "card" ? (
            <ChangeCard
              key={entry.id}
              spec={entry.spec}
              busy={approval.busy || sending}
              replaced={replacedIds.has(entry.id)}
              onState={(state) => reportState(entry.id, state)}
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
      <button type="button" className={styles.cardButton} disabled={text.trim() === "" || sending || approval.busy} onClick={() => void send()}>
        Send
      </button>
    </section>
  );
}
