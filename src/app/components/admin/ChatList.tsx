"use client";

import { useEffect, useRef, useState } from "react";
import { CHAT_MESSAGES, type ChatSummary } from "@/lib/admin/chats";
import type { ChatsStore } from "@/lib/admin/chatsClient";
import { deleteQuestion, LIST_MESSAGES } from "@/lib/admin/list";
import { Notice } from "./formParts";
import styles from "./ask.module.css";

// The "Past chats" button and, when open, the list of saved chats. The list is closed at mount and read again on every opening.
export default function ChatList(props: {
  store: ChatsStore;
  disabled: boolean;
  refreshKey: number;
  onOpen: (id: string) => void;
  onDeleted: (id: string) => void;
}): React.JSX.Element {
  const { store, disabled, refreshKey } = props;
  const [open, setOpen] = useState(false);
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const deletingRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    store
      .list()
      .then((list) => {
        if (!active) return;
        setChats(list);
        setLoadFailed(false);
      })
      .catch(() => {
        if (!active) return;
        setChats(null);
        setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [open, refreshKey, store]);

  const toggle = (): void => {
    if (open) {
      setOpen(false);
      return;
    }
    setChats(null);
    setLoadFailed(false);
    setConfirmId(null);
    setDeleteFailed(false);
    setOpen(true);
  };

  const confirmDelete = async (id: string): Promise<void> => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await store.remove(id);
      if (!mountedRef.current) return;
      setChats((current) => (current === null ? current : current.filter((chat) => chat.id !== id)));
      setConfirmId(null);
      props.onDeleted(id);
    } catch {
      if (mountedRef.current) setDeleteFailed(true);
    } finally {
      deletingRef.current = false;
      if (mountedRef.current) setDeleting(false);
    }
  };

  return (
    <>
      <button type="button" className={styles.ghostButton} aria-expanded={open} disabled={disabled} onClick={toggle}>
        {CHAT_MESSAGES.listButton}
      </button>
      {open ? (
        <div className={styles.chatsPanel}>
          {chats === null && !loadFailed ? <p className={styles.panelNote}>Loading…</p> : null}
          {loadFailed ? <Notice kind="alert" text={CHAT_MESSAGES.loadFailed} /> : null}
          {chats !== null && chats.length === 0 ? (
            <p role="status" className={styles.panelNote}>
              {CHAT_MESSAGES.empty}
            </p>
          ) : null}
          {chats !== null && chats.length > 0 ? (
            <ul aria-label="Past chats" className={styles.chatsList}>
              {chats.map((chat) => (
                <li key={chat.id} className={styles.chatRow}>
                  <button
                    type="button"
                    className={styles.chatName}
                    disabled={disabled}
                    onClick={() => {
                      setOpen(false);
                      props.onOpen(chat.id);
                    }}
                  >
                    {chat.title}
                  </button>
                  <button
                    type="button"
                    className={styles.chatDelete}
                    disabled={disabled}
                    onClick={() => {
                      setDeleteFailed(false);
                      setConfirmId(chat.id);
                    }}
                  >
                    Delete
                  </button>
                  {confirmId === chat.id ? (
                    <div role="group" aria-label="Confirm delete" className={styles.confirm}>
                      <p className={styles.status}>{deleteQuestion(chat.title)}</p>
                      {deleteFailed ? <Notice kind="alert" text={CHAT_MESSAGES.deleteFailed} /> : null}
                      <div className={styles.headerActions}>
                        <button
                          type="button"
                          className={styles.ghostButton}
                          disabled={disabled || deleting}
                          onClick={() => void confirmDelete(chat.id)}
                        >
                          {LIST_MESSAGES.confirmDelete}
                        </button>
                        <button
                          type="button"
                          className={styles.ghostButton}
                          disabled={disabled || deleting}
                          onClick={() => {
                            setConfirmId(null);
                            setDeleteFailed(false);
                          }}
                        >
                          {LIST_MESSAGES.cancel}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
