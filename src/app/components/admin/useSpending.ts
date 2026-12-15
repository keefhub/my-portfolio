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

export function useSpending(
  store?: SpendingStore,
  years?: readonly number[],
  choices?: readonly (string | number)[],
): {
  load: "loading" | "failed" | "ready";
  cards: SpendingCard[];
  busy: boolean;
  addCard(name: string, currency: string): Promise<CardOutcome>;
  renameCard(id: string, name: string): Promise<CardOutcome>;
  removeCard(id: string): Promise<CardOutcome>;
  amountsOf(year: number): YearState;
  saveAmount(entry: { source: string; month: string; amount: number }): Promise<AmountOutcome>;
} {
  const [source] = useState<SpendingStore>(() => store ?? createHttpSpendingStore());
  const [load, setLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [cards, setCards] = useState<SpendingCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [yearStates, setYearStates] = useState<Record<number, YearState>>({});
  const running = useRef(false);
  const live = useRef(true);
  const held = useRef<SpendingCard[]>([]);
  const heldYears = useRef<Record<number, YearState>>({});
  const yearReads = useRef<Record<number, number>>({});
  const cardReads = useRef(0);
  const loadRef = useRef<"loading" | "failed" | "ready">("loading");
  const choicesRan = useRef(false);
  const yearKey = (years ?? []).join(",");
  const choiceKey = (choices ?? []).join(",");

  function hold(next: SpendingCard[]): void {
    held.current = next;
    setCards(next);
  }

  const holdYear = useCallback((year: number, state: YearState): void => {
    heldYears.current = { ...heldYears.current, [year]: state };
    setYearStates(heldYears.current);
  }, []);

  const readYear = useCallback(
    (year: number): Promise<void> => {
      const mine = (yearReads.current[year] ?? 0) + 1;
      yearReads.current[year] = mine;
      const latest = (): boolean => live.current && yearReads.current[year] === mine;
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
    cardReads.current += 1;
    const mine = cardReads.current;
    const latest = (): boolean => live.current && cardReads.current === mine;
    source
      .list()
      .then((answer) => {
        if (!latest()) return;
        held.current = answer;
        setCards(answer);
        loadRef.current = "ready";
        setLoad("ready");
      })
      .catch(() => {
        if (!latest()) return;
        loadRef.current = "failed";
        setLoad("failed");
      });
  }, [source]);

  useEffect(() => {
    live.current = true;
    readCards();
    return () => {
      live.current = false;
    };
  }, [readCards]);

  useEffect(() => {
    if (!choicesRan.current) {
      choicesRan.current = true;
      return;
    }
    if (loadRef.current !== "failed") return;
    loadRef.current = "loading";
    setLoad("loading");
    readCards();
  }, [choiceKey, yearKey, readCards]);

  useEffect(() => {
    live.current = true;
    for (const text of yearKey.split(",")) {
      if (text === "") continue;
      const year = Number(text);
      const heldState = heldYears.current[year];
      if (heldState !== undefined && heldState.load !== "failed") continue;
      holdYear(year, NOT_ASKED);
      void readYear(year);
    }
    return () => {
      live.current = false;
      // a year still loading when the effect ends is asked again by the next run
      for (const [year, state] of Object.entries(heldYears.current)) {
        if (state.load === "loading") {
          const rest = { ...heldYears.current };
          delete rest[Number(year)];
          heldYears.current = rest;
        }
      }
    };
  }, [source, yearKey, holdYear, readYear]);

  async function rereadCards(): Promise<void> {
    try {
      const answer = await source.list();
      if (live.current) hold(answer);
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
      if (live.current) setBusy(false);
    }
  }

  const nameOf = (id: string): string => held.current.find((card) => card.id === id)?.name ?? "";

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
    load,
    cards,
    busy,
    amountsOf: (year) => yearStates[year] ?? NOT_ASKED,
    addCard: (name, currency) =>
      cardWrite(CARD_MESSAGES.saveFailed, name, async () => {
        const saved = await source.addCard(name, currency);
        if (live.current) hold([...held.current, saved]);
      }),
    renameCard: (id, name) =>
      cardWrite(CARD_MESSAGES.saveFailed, nameOf(id), async () => {
        const saved = await source.renameCard(id, name);
        if (live.current) hold(held.current.map((card) => (card.id === saved.id ? saved : card)));
      }),
    removeCard: (id) =>
      cardWrite(CARD_MESSAGES.deleteFailed, nameOf(id), async () => {
        await source.removeCard(id);
        if (!live.current) return;
        hold(held.current.filter((card) => card.id !== id));
        const next: Record<number, YearState> = {};
        for (const [year, state] of Object.entries(heldYears.current)) {
          next[Number(year)] = { ...state, amounts: state.amounts.filter((a) => a.source !== id) };
        }
        heldYears.current = next;
        setYearStates(next);
      }),
    saveAmount: (entry) =>
      write(SPENDING_MESSAGES.saveFailed, async () => {
        const goneName = nameOf(entry.source);
        const year = Number(entry.month.slice(0, 4));
        try {
          const saved = await source.saveAmount(entry);
          if (live.current) {
            const state = heldYears.current[year] ?? { load: "ready", amounts: [] };
            holdYear(year, {
              ...state,
              amounts: [
                ...state.amounts.filter((a) => !(a.source === saved.source && a.month === saved.month)),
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
            if (live.current) await readYear(year);
            return { ok: false, message: cardGoneMessage(goneName), gone: true };
          }
          return { ok: false, message: SPENDING_MESSAGES.saveFailed, gone: false };
        }
      }),
  };
}
