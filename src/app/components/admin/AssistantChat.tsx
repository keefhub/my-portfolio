"use client";

import { useRef, useState } from "react";
import { ASSISTANT_INSTRUCTION_LIMIT, ASSISTANT_MESSAGES } from "@/lib/admin/assistant";
import { approveTaskProposal } from "@/lib/admin/assistantApprove";
import { EDIT_MESSAGES } from "@/lib/admin/assistantEdit";
import { approveTaskEdit, confirmTaskDelete } from "@/lib/admin/assistantEditApprove";
import { createHttpAssistantStore } from "@/lib/admin/assistantClient";
import type { AssistantClientReply } from "@/lib/admin/assistantClient";
import type { ListAddReply, ListDeleteReply, ListEditReply } from "@/lib/admin/assistantLists";
import type { NoteReply } from "@/lib/admin/assistantNotes";
import type { PostReply } from "@/lib/admin/assistantPosts";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import { ChangeCard } from "./AssistantCardParts";
import type { CardContext, ChangeCardSpec } from "./AssistantCardParts";
import { proposalSpec, taskDeleteSpec, taskEditSpec } from "./AssistantChangeCards";
import { listAddSpec, listDeleteSpec, listEditSpec } from "./AssistantListCards";
import { noteAddSpec, noteDeleteSpec, noteEditSpec } from "./AssistantNoteCards";
import { postAddSpec, postDeleteSpec, postEditSpec } from "./AssistantPostCards";
import { profileEditSpec } from "./AssistantProfileCard";
import { useLockedAction } from "./useLockedAction";
import styles from "./panel.module.css";

// Every reply that is not a plain message is shown as one approval card.
type CardReply =
  | Extract<AssistantClientReply, { kind: "proposal" | "edit" | "delete" }>
  | ListAddReply
  | ListEditReply
  | ListDeleteReply
  | { kind: "profile-edit"; edit: ProfileEditProposal }
  | Extract<PostReply, { kind: "post-add" | "post-edit" | "post-delete" }>
  | Extract<NoteReply, { kind: "note-add" | "note-edit" | "note-delete" }>;
// One approval card for every kind of reply; the switch is exhaustive, so a kind added to the union without a case is a type error.
function ReplyCard(props: CardContext & { reply: CardReply }): React.JSX.Element {
  const { reply, ...context } = props;
  const card = (spec: ChangeCardSpec): React.JSX.Element => <ChangeCard {...context} spec={spec} />;
  switch (reply.kind) {
    case "proposal":
      return card(proposalSpec(reply.proposal, approveTaskProposal, ASSISTANT_MESSAGES));
    case "edit":
      return card(taskEditSpec(reply.edit, approveTaskEdit, EDIT_MESSAGES));
    case "delete":
      return card(taskDeleteSpec(reply.deletion, confirmTaskDelete, EDIT_MESSAGES));
    case "list-add":
      return card(listAddSpec(reply));
    case "list-edit":
      return card(listEditSpec(reply));
    case "list-delete":
      return card(listDeleteSpec(reply));
    case "profile-edit":
      return card(profileEditSpec(reply.edit));
    case "post-add":
      return card(postAddSpec(reply));
    case "post-edit":
      return card(postEditSpec(reply));
    case "post-delete":
      return card(postDeleteSpec(reply));
    case "note-add":
      return card(noteAddSpec(reply));
    case "note-edit":
      return card(noteEditSpec(reply));
    case "note-delete":
      return card(noteDeleteSpec(reply));
    default: {
      const unreachable: never = reply;
      return unreachable;
    }
  }
}

// The line the chat shows beside a card: the "only the first task" note, or the note the reply carries.
function noteOf(reply: CardReply): string | null {
  switch (reply.kind) {
    case "proposal":
      return reply.more ? ASSISTANT_MESSAGES.more : null;
    case "list-add":
    case "post-add":
    case "note-add":
      return reply.proposal.note;
    case "list-edit":
    case "profile-edit":
    case "post-edit":
    case "note-edit":
      return reply.edit.note;
    case "edit":
    case "delete":
    case "list-delete":
    case "post-delete":
    case "note-delete":
      return null;
    default: {
      const unreachable: never = reply;
      return unreachable;
    }
  }
}

type NewEntry = { kind: "owner" | "assistant"; text: string } | { kind: "card"; reply: CardReply };

type Entry = NewEntry & { id: number };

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

  async function send(): Promise<void> {
    const instruction = text.trim();
    if (instruction === "" || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setText("");
    append({ kind: "owner", text: instruction });
    try {
      const reply = await store.send(instruction);
      if (reply.kind === "message") {
        append({ kind: "assistant", text: reply.text });
      } else {
        append({ kind: "card", reply });
        const note = noteOf(reply);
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
      <p className={styles.text}>Describe a task to add. Nothing is saved until you approve it.</p>
      <div role="log" aria-label="Assistant chat" className={styles.assistantLog}>
        {entries.map((entry) =>
          entry.kind === "card" ? (
            <ReplyCard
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
