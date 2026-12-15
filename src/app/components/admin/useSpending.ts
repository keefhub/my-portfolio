"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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

type Store = {
  live: boolean;
  cards: SpendingCard[];
  cardsLoad: Load;
  cardReads: number;
  years: Record<number, YearState>;
  yearReads: Record<number, number>;
  unchosen: Set<number>;
  chosen: Set<number>;
};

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
  const [initial] = useState<Store>(() => ({
    live: true,
    cards: [],
    cardsLoad: "loading",
    cardReads: 0,
    years: {},
    yearReads: {},
    unchosen: new Set(),
    chosen: new Set(),
  }));
  const [state, setState] = useState<Store>(initial);
  const running = useRef(false);
  const kept = useRef<Store>(initial);
  const yearKey = (years ?? []).join(",");

  const change = useCallback((patch: Partial<Store>): void => {
    Object.assign(kept.current, patch);
    setState({ ...kept.current });
  }, []);

  const holdYear = useCallback(
    (year: number, next: YearState): void => {
      if (next.load !== "loading") kept.current.unchosen.delete(year);
      change({ years: { ...kept.current.years, [year]: next } });
    },
    [change],
  );

  const readYear = useCallback(
    (year: number): Promise<void> => {
      const mine = (kept.current.yearReads[year] ?? 0) + 1;
      kept.current.yearReads[year] = mine;
      const latest = (): boolean => kept.current.live && kept.current.yearReads[year] === mine;
      return source
        .listAmounts(year)
        .then((answer) => {
          if (latest()) holdYear(year, { load: "ready", amounts: answer });
        })
        .catch(() => {
          if (latest()) holdYear(year, { load: "failed", amounts: [] });
        });
    },
    [source, holdYear],
  );

  const readCards = useCallback((): void => {
    kept.current.cardReads += 1;
    const mine = kept.current.cardReads;
    const latest = (): boolean => kept.current.live && kept.current.cardReads === mine;
    source
      .list()
      .then((answer) => {
        if (latest()) change({ cards: answer, cardsLoad: "ready" });
      })
      .catch(() => {
        if (latest()) change({ cardsLoad: "failed" });
      });
  }, [source, change]);

  useEffect(() => {
    const box = kept.current;
    box.live = true;
    readCards();
    return () => {
      box.live = false;
    };
  }, [readCards]);

  useEffect(() => {
    const box = kept.current;
    const now = new Set(yearKey.split(",").filter((text) => text !== "").map(Number));
    // a year still loading when it is no longer chosen is asked again when it is chosen again
    for (const year of box.chosen) {
      if (!now.has(year) && box.years[year]?.load === "loading") box.unchosen.add(year);
    }
    box.chosen = now;
    for (const year of now) {
      const heldState = box.years[year];
      const reask = heldState?.load === "loading" && box.unchosen.has(year);
      if (heldState !== undefined && heldState.load !== "failed" && !reask) continue;
      box.unchosen.delete(year);
      holdYear(year, NOT_ASKED);
      void readYear(year);
    }
  }, [source, yearKey, holdYear, readYear]);

  function retry(): void {
    if (kept.current.cardsLoad === "failed") {
      change({ cardsLoad: "loading" });
      readCards();
    }
    for (const [year, held] of Object.entries(kept.current.years)) {
      if (held.load !== "failed") continue;
      holdYear(Number(year), NOT_ASKED);
      void readYear(Number(year));
    }
  }

  function amountsOf(year: number): YearState {
    const own = state.years[year] ?? NOT_ASKED;
    const merged: Load =
      state.cardsLoad === "failed" || own.load === "failed"
        ? "failed"
        : state.cardsLoad === "loading" || own.load === "loading"
          ? "loading"
          : "ready";
    return { load: merged, amounts: own.amounts };
  }

  async function rereadCards(): Promise<void> {
    try {
      const answer = await source.list();
      if (kept.current.live) change({ cards: answer });
    } catch {
      // a failed re-read is ignored
    }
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
      if (kept.current.live) setBusy(false);
    }
  }

  const nameOf = (id: string): string => kept.current.cards.find((card) => card.id === id)?.name ?? "";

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
          await rereadCards();
          return { ok: false, message: cardGoneMessage(goneName), gone: true };
        }
        return { ok: false, message: failure, gone: false };
      }
    });
  }

  return {
    load: state.cardsLoad,
    cards: state.cards,
    busy,
    amountsOf,
    retry,
    addCard: (name, currency) =>
      cardWrite(CARD_MESSAGES.saveFailed, name, async () => {
        const saved = await source.addCard(name, currency);
        if (kept.current.live) change({ cards: [...kept.current.cards, saved] });
      }),
    renameCard: (id, name) =>
      cardWrite(CARD_MESSAGES.saveFailed, nameOf(id), async () => {
        const saved = await source.renameCard(id, name);
        if (kept.current.live) change({ cards: kept.current.cards.map((card) => (card.id === saved.id ? saved : card)) });
      }),
    removeCard: (id) =>
      cardWrite(CARD_MESSAGES.deleteFailed, nameOf(id), async () => {
        await source.removeCard(id);
        if (!kept.current.live) return;
        const next: Record<number, YearState> = {};
        for (const [year, held] of Object.entries(kept.current.years)) {
          next[Number(year)] = { ...held, amounts: held.amounts.filter((a) => a.source !== id) };
        }
        change({ cards: kept.current.cards.filter((card) => card.id !== id), years: next });
      }),
    saveAmount: (entry) =>
      write(SPENDING_MESSAGES.saveFailed, async () => {
        const goneName = nameOf(entry.source);
        const year = Number(entry.month.slice(0, 4));
        try {
          const saved = await source.saveAmount(entry);
          if (kept.current.live) {
            const held: YearState = kept.current.years[year] ?? { load: "ready", amounts: [] };
            holdYear(year, {
              ...held,
              amounts: [
                ...held.amounts.filter((a) => !(a.source === saved.source && a.month === saved.month)),
                saved,
              ],
            });
          }
          return { ok: true };
        } catch (error) {
          if (error instanceof SpendingAmountRejected) {
            if (error.problem === "invalid") return { ok: false, message: SPENDING_MESSAGES.saveFailed, gone: false };
            return { ok: false, message: spendingProblemMessage(error.problem), gone: false };
          }
          if (error instanceof SpendingAmountCardGone) {
            await rereadCards();
            if (kept.current.live) await readYear(year);
            return { ok: false, message: cardGoneMessage(goneName), gone: true };
          }
          return { ok: false, message: SPENDING_MESSAGES.saveFailed, gone: false };
        }
      }),
  };
}
