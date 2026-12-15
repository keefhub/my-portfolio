"use client";

import { useEffect, useRef, useState } from "react";
import {
  createHttpSpendingStore,
  SpendingCardGone,
  SpendingCardRejected,
  type SpendingStore,
} from "@/lib/admin/spendingClient";
import { CARD_MESSAGES, cardGoneMessage, cardProblemMessage, type CardOutcome, type SpendingCard } from "@/lib/admin/spending";

export type { SpendingStore } from "@/lib/admin/spendingClient";

export function useSpending(store?: SpendingStore): {
  load: "loading" | "failed" | "ready";
  cards: SpendingCard[];
  busy: boolean;
  addCard(name: string, currency: string): Promise<CardOutcome>;
  renameCard(id: string, name: string): Promise<CardOutcome>;
  removeCard(id: string): Promise<CardOutcome>;
} {
  const [source] = useState<SpendingStore>(() => store ?? createHttpSpendingStore());
  const [load, setLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [cards, setCards] = useState<SpendingCard[]>([]);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const live = useRef(true);
  const held = useRef<SpendingCard[]>([]);

  function hold(next: SpendingCard[]): void {
    held.current = next;
    setCards(next);
  }

  useEffect(() => {
    live.current = true;
    source
      .list()
      .then((answer) => {
        if (!live.current) return;
        hold(answer);
        setLoad("ready");
      })
      .catch(() => {
        if (live.current) setLoad("failed");
      });
    return () => {
      live.current = false;
    };
  }, [source]);

  async function write(failure: string, goneName: string, run: () => Promise<void>): Promise<CardOutcome> {
    if (running.current) return { ok: false, message: CARD_MESSAGES.saveFailed, gone: false };
    running.current = true;
    setBusy(true);
    try {
      await run();
      return { ok: true };
    } catch (error) {
      if (error instanceof SpendingCardRejected) {
        return { ok: false, message: cardProblemMessage(error.problem), gone: false };
      }
      if (error instanceof SpendingCardGone) {
        try {
          const answer = await source.list();
          if (live.current) hold(answer);
        } catch {
          // a failed re-read is ignored
        }
        return { ok: false, message: cardGoneMessage(goneName), gone: true };
      }
      return { ok: false, message: failure, gone: false };
    } finally {
      running.current = false;
      if (live.current) setBusy(false);
    }
  }

  const nameOf = (id: string): string => held.current.find((card) => card.id === id)?.name ?? "";

  return {
    load,
    cards,
    busy,
    addCard: (name, currency) =>
      write(CARD_MESSAGES.saveFailed, name, async () => {
        const saved = await source.addCard(name, currency);
        if (live.current) hold([...held.current, saved]);
      }),
    renameCard: (id, name) =>
      write(CARD_MESSAGES.saveFailed, nameOf(id), async () => {
        const saved = await source.renameCard(id, name);
        if (live.current) hold(held.current.map((card) => (card.id === saved.id ? saved : card)));
      }),
    removeCard: (id) =>
      write(CARD_MESSAGES.deleteFailed, nameOf(id), async () => {
        await source.removeCard(id);
        if (live.current) hold(held.current.filter((card) => card.id !== id));
      }),
  };
}
