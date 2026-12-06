"use client";

import { useEffect, useRef, useState } from "react";
import { ASK_MESSAGES, checkQuestion, type AskSource } from "@/lib/admin/ask";
import { createHttpAskStore } from "@/lib/admin/askClient";
import {
  CHAT_MESSAGES,
  ChatNotFoundError,
  type SavedTurn,
  type ShownTurn,
} from "@/lib/admin/chats";
import { createHttpChatsStore } from "@/lib/admin/chatsClient";

const store = createHttpAskStore();
export const chatsStore = createHttpChatsStore();

export type Outcome =
  | { kind: "answered"; answer: string; sources: (AskSource & { available?: boolean })[] }
  | { kind: "not-covered" };

// A finished turn of the chat; it lives in this hook's state only.
export type Turn = { id: number; question: string; courses: string[]; outcome: Outcome };

// The turn whose answer is being written: the text received so far.
export type Writing = { question: string; courses: string[]; text: string };

export type Shown =
  | { kind: "none" }
  | { kind: "waiting" }
  | { kind: "course-empty"; courses: string[] }
  | { kind: "unavailable" }
  | { kind: "unfinished" }
  | { kind: "alert"; text: string };

function asTurnAnswer(outcome: Outcome): string {
  return outcome.kind === "answered" ? outcome.answer : ASK_MESSAGES.notCovered;
}

export type AskChat = {
  turns: Turn[];
  writing: Writing | null;
  shown: Shown;
  busy: boolean;
  chatId: string | null;
  refreshKey: number;
  newestRef: React.RefObject<HTMLLIElement | null>;
  newChat: () => void;
  openChat: (id: string) => Promise<void>;
  resetChat: (next?: Shown) => void;
  submit: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
};

// The chat's state and actions. The question box and its error stay with the panel;
// the hook reads the text, the picked course labels and empties the box after the save attempt.
export function useAskChat(input: {
  text: string;
  setText: (text: string) => void;
  setFieldError: (error: string | undefined) => void;
  labels: string[];
  onAnswered: () => void;
}): AskChat {
  const [shown, setShown] = useState<Shown>({ kind: "none" });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [writing, setWriting] = useState<Writing | null>(null);
  const [busy, setBusy] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const nextIdRef = useRef(0);
  const newestRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const writingShown = writing !== null;
  useEffect(() => {
    newestRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length, writingShown]);

  // Empties the thread; `next` is what the area shows afterwards (left alone when omitted).
  const resetChat = (next?: Shown): void => {
    setTurns([]);
    setWriting(null);
    setChatId(null);
    if (next) setShown(next);
  };

  const newChat = (): void => {
    if (busyRef.current) return;
    resetChat({ kind: "none" });
  };

  const goneChat = (): void => {
    resetChat({ kind: "alert", text: CHAT_MESSAGES.notFound });
    setRefreshKey((key) => key + 1);
  };

  const openChat = async (id: string): Promise<void> => {
    if (busyRef.current) return;
    try {
      const chat = await chatsStore.get(id);
      if (!mountedRef.current) return;
      setTurns(
        chat.turns.map((turn: ShownTurn): Turn => {
          const turnId = nextIdRef.current;
          nextIdRef.current += 1;
          const outcome: Outcome =
            turn.status === "answered"
              ? { kind: "answered", answer: turn.answer, sources: turn.sources }
              : { kind: "not-covered" };
          return { id: turnId, question: turn.question, courses: turn.courses, outcome };
        }),
      );
      setWriting(null);
      setChatId(chat.id);
      setShown({ kind: "none" });
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof ChatNotFoundError) goneChat();
      else setShown({ kind: "alert", text: CHAT_MESSAGES.loadFailed });
    }
  };

  const submit = async (
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    if (busyRef.current) return;
    const check = checkQuestion(input.text);
    if (!check.ok) {
      if (check.reason === "too-long") input.setFieldError(ASK_MESSAGES.tooLong);
      return;
    }
    const question = check.question;
    const labels = input.labels;
    input.setFieldError(undefined);
    setShown({ kind: "waiting" });
    setWriting({ question, courses: labels, text: "" });
    busyRef.current = true;
    setBusy(true);
    let textArrived = false;
    // Whether the question box is emptied once the save attempt is over.
    let boxAfter: "clear" | "keep" = "keep";
    try {
      const result = await store.ask(question, {
        courses: labels,
        chatId,
        turns: turns.map((turn) => ({
          question: turn.question,
          answer: asTurnAnswer(turn.outcome),
        })),
        onText: (piece) => {
          if (!mountedRef.current) return;
          if (!textArrived) {
            textArrived = true;
            setShown({ kind: "none" });
          }
          setWriting((current) =>
            current === null ? current : { ...current, text: current.text + piece },
          );
        },
      });
      if (result.kind === "answered" || result.kind === "not-covered")
        input.onAnswered();
      if (!mountedRef.current) return;
      setWriting(null);
      if (result.kind === "course-empty") {
        setShown({ kind: "course-empty", courses: labels });
        return;
      }
      const outcome: Outcome =
        result.kind === "answered"
          ? { kind: "answered", answer: result.answer, sources: result.sources }
          : { kind: "not-covered" };
      const id = nextIdRef.current;
      nextIdRef.current += 1;
      setTurns((current) => [
        ...current,
        { id, question, courses: labels, outcome },
      ]);
      setShown({ kind: "none" });
      const saved: SavedTurn =
        result.kind === "answered"
          ? {
              question,
              courses: labels,
              status: "answered",
              answer: result.answer,
              sources: result.sources,
            }
          : { question, courses: labels, status: "not-covered" };
      try {
        const savedId = await chatsStore.save(chatId, saved);
        if (mountedRef.current) {
          setChatId(savedId);
          setRefreshKey((key) => key + 1);
        }
        boxAfter = "clear";
      } catch (error) {
        if (error instanceof ChatNotFoundError) {
          if (mountedRef.current) goneChat();
        } else {
          if (mountedRef.current) setShown({ kind: "alert", text: CHAT_MESSAGES.saveFailed });
          boxAfter = "clear";
        }
      }
    } catch (error) {
      if (mountedRef.current) {
        setWriting(null);
        if (error instanceof ChatNotFoundError) goneChat();
        else setShown({ kind: textArrived ? "unfinished" : "unavailable" });
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        if (boxAfter === "clear") input.setText("");
        setBusy(false);
      }
    }
  };

  return { turns, writing, shown, busy, chatId, refreshKey, newestRef, newChat, openChat, resetChat, submit };
}
