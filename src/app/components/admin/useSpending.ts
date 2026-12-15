"use client";

import { useEffect, useRef, useState } from "react";
import {
  createHttpSpendingStore,
  SpendingAmountCardGone,
  SpendingAmountRejected,
  SpendingCardGone,
  SpendingCardRejected,
  type SpendingStore,
} from "@/lib/admin/spendingClient";
import {
  CARD_MESSAGES,
  cardGoneMessage,
  cardProblemMessage,
  SPENDING_MESSAGES,
  spendingProblemMessage,
  type AmountOutcome,
  type CardOutcome,
  type SpendingAmount,
  type SpendingCard,
} from "@/lib/admin/spending";

export type { SpendingStore } from "@/lib/admin/spendingClient";

type YearState = { load: "loading" | "failed" | "ready"; amounts: SpendingAmount[] };

const NOT_ASKED: YearState = { load: "loading", amounts: [] };

type Load = YearState["load"];

// a year as held: the attempt number it was last asked at rides along, so a bump asks it again
type Held = YearState & { asked: number };

export function useSpending(
  store?: SpendingStore,
  years?: readonly number[],
): {
  load: Load;
  cards: SpendingCard[];
  busy: boolean;
  addCard(name: string, currency: string): Promise<CardOutcome>;
  renameCard(id: string, name: string): Promise<CardOutcome>;
  removeCard(id: string): Promise<CardOutcome>;
  amountsOf(year: number): YearState;
  saveAmount(entry: { source: string; month: string; amount: number }): Promise<AmountOutcome>;
  retry(): void;
} {
  const [source] = useState<SpendingStore>(() => store ?? createHttpSpendingStore());
  const [busy, setBusy] = useState(false);
  const [cards, setCards] = useState<SpendingCard[]>([]);
  const [cardsLoad, setCardsLoad] = useState<Load>("loading");
  const [cardsAttempt, setCardsAttempt] = useState(0);
  const [held, setHeld] = useState<Record<number, Held>>({});
  const [yearAttempts, setYearAttempts] = useState<Record<number, number>>({});
  const running = useRef(false);
  const mounted = useRef(true);
  const heldNow = useRef<Record<number, Held>>(held);
  const yearKey = (years ?? []).join(",");

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    heldNow.current = held;
  }, [held]);

  useEffect(() => {
    let live = true;
    source
      .list()
      .then((answer) => {
        if (!live) return;
        setCards(answer);
        setCardsLoad("ready");
      })
      .catch(() => {
        // a failed re-read of loaded cards keeps them; a first read or a retry shows the failure
        if (live) setCardsLoad((prev) => (prev === "ready" ? prev : "failed"));
      });
    return () => {
      live = false;
    };
  }, [source, cardsAttempt]);

  useEffect(() => {
    let live = true;
    const chosen = yearKey.split(",").filter((text) => text !== "").map(Number);
    for (const year of chosen) {
      const attempt = yearAttempts[year] ?? 0;
      const own = heldNow.current[year];
      if (own !== undefined && own.load !== "loading" && own.asked >= attempt) continue;
      source
        .listAmounts(year)
        .then((answer) => {
          if (live) setHeld((prev) => ({ ...prev, [year]: { load: "ready", amounts: answer, asked: attempt } }));
        })
        .catch(() => {
          if (live) setHeld((prev) => ({ ...prev, [year]: { load: "failed", amounts: [], asked: attempt } }));
        });
    }
    return () => {
      live = false;
    };
  }, [source, yearKey, yearAttempts]);

  function retry(): void {
    if (cardsLoad === "failed") {
      setCardsLoad("loading");
      setCardsAttempt((n) => n + 1);
    }
    const failed = Object.entries(held)
      .filter(([, own]) => own.load === "failed")
      .map(([year]) => Number(year));
    if (failed.length === 0) return;
    setHeld((prev) => {
      const next = { ...prev };
      for (const year of failed) next[year] = { load: "loading", amounts: [], asked: prev[year]?.asked ?? 0 };
      return next;
    });
    setYearAttempts((prev) => {
      const next = { ...prev };
      for (const year of failed) next[year] = (prev[year] ?? 0) + 1;
      return next;
    });
  }

  function amountsOf(year: number): YearState {
    const own = held[year] ?? NOT_ASKED;
    const merged: Load =
      cardsLoad === "failed" || own.load === "failed"
        ? "failed"
        : cardsLoad === "loading" || own.load === "loading"
          ? "loading"
          : "ready";
    return { load: merged, amounts: own.amounts };
  }

  async function write(
    busyMessage: string,
    run: () => Promise<CardOutcome>,
  ): Promise<CardOutcome> {
    if (running.current) return { ok: false, message: busyMessage, gone: false };
    running.current = true;
    setBusy(true);
    try {
      return await run();
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const nameOf = (id: string): string => cards.find((card) => card.id === id)?.name ?? "";

  function cardWrite(failure: string, goneName: string, run: () => Promise<void>): Promise<CardOutcome> {
    return write(CARD_MESSAGES.saveFailed, async () => {
      try {
        await run();
        return { ok: true };
      } catch (error) {
        if (error instanceof SpendingCardRejected) {
          return { ok: false, message: cardProblemMessage(error.problem), gone: false };
        }
        if (error instanceof SpendingCardGone) {
          setCardsAttempt((n) => n + 1);
          return { ok: false, message: cardGoneMessage(goneName), gone: true };
        }
        return { ok: false, message: failure, gone: false };
      }
    });
  }

  return {
    load: cardsLoad,
    cards,
    busy,
    amountsOf,
    retry,
    addCard: (name, currency) =>
      cardWrite(CARD_MESSAGES.saveFailed, name, async () => {
        const saved = await source.addCard(name, currency);
        setCards((prev) => [...prev, saved]);
      }),
    renameCard: (id, name) =>
      cardWrite(CARD_MESSAGES.saveFailed, nameOf(id), async () => {
        const saved = await source.renameCard(id, name);
        setCards((prev) => prev.map((card) => (card.id === saved.id ? saved : card)));
      }),
    removeCard: (id) =>
      cardWrite(CARD_MESSAGES.deleteFailed, nameOf(id), async () => {
        await source.removeCard(id);
        setCards((prev) => prev.filter((card) => card.id !== id));
        setHeld((prev) => {
          const next: Record<number, Held> = {};
          for (const [year, own] of Object.entries(prev)) {
            next[Number(year)] = { ...own, amounts: own.amounts.filter((a) => a.source !== id) };
          }
          return next;
        });
      }),
    saveAmount: (entry) =>
      write(SPENDING_MESSAGES.saveFailed, async () => {
        const goneName = nameOf(entry.source);
        const year = Number(entry.month.slice(0, 4));
        try {
          const saved = await source.saveAmount(entry);
          setHeld((prev) => {
            const own: Held = prev[year] ?? { load: "ready", amounts: [], asked: 0 };
            return {
              ...prev,
              [year]: {
                ...own,
                amounts: [
                  ...own.amounts.filter((a) => !(a.source === saved.source && a.month === saved.month)),
                  saved,
                ],
              },
            };
          });
          return { ok: true };
        } catch (error) {
          if (error instanceof SpendingAmountRejected) {
            if (error.problem === "invalid") return { ok: false, message: SPENDING_MESSAGES.saveFailed, gone: false };
            return { ok: false, message: spendingProblemMessage(error.problem), gone: false };
          }
          if (error instanceof SpendingAmountCardGone) {
            setCardsAttempt((n) => n + 1);
            setYearAttempts((prev) => ({ ...prev, [year]: (prev[year] ?? 0) + 1 }));
            return { ok: false, message: cardGoneMessage(goneName), gone: true };
          }
          return { ok: false, message: SPENDING_MESSAGES.saveFailed, gone: false };
        }
      }),
  };
}
