"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  createHttpSpendingStore,
  SpendingAmountCardGone,
  SpendingAmountRejected,
  SpendingCardGone,
  SpendingCardRejected,
  SpendingOffsetCardGone,
  SpendingOffsetGone,
  SpendingOffsetRejected,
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
  type Load,
  type SpendingAmount,
  type SpendingCard,
} from "@/lib/admin/spending";

import {
  OFFSET_MESSAGES,
  offsetProblemMessage,
  type OffsetInput,
  type OffsetOutcome,
  type SpendingOffset,
} from "@/lib/admin/spendingOffsets";

export type { SpendingStore } from "@/lib/admin/spendingClient";

type YearState = { load: Load; amounts: SpendingAmount[] };

const NOT_ASKED: YearState = { load: "loading", amounts: [] };

// the cards as held: `attempt` numbers the reads, `settled` is the attempt that was current when a card write
// last completed, so an answer of an attempt that started before that write never replaces the list
// a year as held; `read` names the read that owns it, so an answer of a read that was since asked again is ignored
type Held = YearState & { read: object };

// the repayments as held, numbered the way the cards are: a completed write settles the attempt then current
type OffsetBoard = { list: SpendingOffset[]; load: Load; attempt: number; settled: number };

type Board = { cards: SpendingCard[]; load: Load; attempt: number; settled: number };

export function useSpending(
  store?: SpendingStore,
  years?: readonly number[],
  months?: readonly string[],
): {
  load: Load;
  cards: SpendingCard[];
  busy: boolean;
  addCard(name: string, currency: string): Promise<CardOutcome>;
  renameCard(id: string, name: string): Promise<CardOutcome>;
  removeCard(id: string): Promise<CardOutcome>;
  offsets: { load: Load; list: SpendingOffset[] };
  retryOffsets(): void;
  addOffset(input: OffsetInput): Promise<OffsetOutcome>;
  changeOffset(id: string, input: OffsetInput): Promise<OffsetOutcome>;
  removeOffset(id: string): Promise<OffsetOutcome>;
  amountsOf(year: number): YearState;
  saveAmount(entry: { source: string; month: string; amount: number }): Promise<AmountOutcome>;
} {
  const [source] = useState<SpendingStore>(() => store ?? createHttpSpendingStore());
  const [busy, setBusy] = useState(false);
  const [board, setBoard] = useState<Board>({ cards: [], load: "loading", attempt: 0, settled: -1 });
  const [offsetBoard, setOffsetBoard] = useState<OffsetBoard>({ list: [], load: "loading", attempt: 0, settled: -1 });
  const [held, setHeld] = useState<Record<number, Held>>({});
  const running = useRef(false);
  const mounted = useRef(true);
  const yearKey = (years ?? []).join(",");
  const choiceKey = yearKey + "|" + (months ?? []).join(",");
  const [yearsAttempt, setYearsAttempt] = useState(0);
  const [seenChoice, setSeenChoice] = useState(choiceKey);
  const cardsLoad = board.load;
  const cards = board.cards;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // a changed choice of months or years asks a failed cards read and every failed year again
  if (seenChoice !== choiceKey) {
    setSeenChoice(choiceKey);
    if (board.load === "failed") setBoard({ ...board, load: "loading", attempt: board.attempt + 1 });
    if (Object.values(held).some((own) => own.load === "failed")) setYearsAttempt((n) => n + 1);
  }

  useEffect(() => {
    let live = true;
    const attempt = board.attempt;
    source
      .list()
      .then((answer) => {
        if (!live) return;
        setBoard((prev) =>
          prev.settled >= attempt ? prev : { ...prev, cards: answer, load: "ready" },
        );
      })
      .catch(() => {
        // a failed re-read of loaded cards keeps them; a first read or a retry shows the failure
        if (live) setBoard((prev) => (prev.load === "ready" ? prev : { ...prev, load: "failed" }));
      });
    return () => {
      live = false;
    };
  }, [source, board.attempt]);

  useEffect(() => {
    let live = true;
    const attempt = offsetBoard.attempt;
    source
      .listOffsets()
      .then((answer) => {
        if (!live) return;
        setOffsetBoard((prev) => (prev.settled >= attempt ? prev : { ...prev, list: answer, load: "ready" }));
      })
      .catch(() => {
        if (live) setOffsetBoard((prev) => (prev.load === "ready" ? prev : { ...prev, load: "failed" }));
      });
    return () => {
      live = false;
    };
  }, [source, offsetBoard.attempt]);

  const yearsHeld = useEffectEvent(() => held);

  useEffect(() => {
    const read = {};
    const asked = yearKey
      .split(",")
      .filter((text) => text !== "")
      .map(Number)
      .filter((year) => yearsHeld()[year]?.load !== "ready");
    if (asked.length === 0) return;
    // written when the reads start (a microtask later, so no state is set inside the effect body)
    void Promise.resolve().then(() =>
      setHeld((prev) => {
        const next = { ...prev };
        for (const year of asked) if (next[year]?.load !== "ready") next[year] = { ...NOT_ASKED, read };
        return next;
      }),
    );
    const answer = (year: number, entry: YearState): void =>
      setHeld((prev) => (prev[year]?.read === read ? { ...prev, [year]: { ...entry, read } } : prev));
    for (const year of asked) {
      source
        .listAmounts(year)
        .then((amounts) => answer(year, { load: "ready", amounts }))
        .catch(() => answer(year, { load: "failed", amounts: [] }));
    }
  }, [source, yearKey, yearsAttempt]);

  function amountsOf(year: number): YearState {
    const own: YearState = held[year] ?? NOT_ASKED;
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

  const bump = (): void => setBoard((prev) => ({ ...prev, attempt: prev.attempt + 1 }));
  const settle = (change: (list: SpendingCard[]) => SpendingCard[]): void =>
    setBoard((prev) => ({ ...prev, cards: change(prev.cards), settled: prev.attempt }));

  const bumpOffsets = (): void => setOffsetBoard((prev) => ({ ...prev, attempt: prev.attempt + 1 }));
  const settleOffsets = (change: (list: SpendingOffset[]) => SpendingOffset[]): void =>
    setOffsetBoard((prev) => ({ ...prev, list: change(prev.list), settled: prev.attempt }));

  function retryOffsets(): void {
    setOffsetBoard((prev) => ({ ...prev, load: "loading", attempt: prev.attempt + 1 }));
    if (board.load === "failed") setBoard((prev) => ({ ...prev, load: "loading", attempt: prev.attempt + 1 }));
  }

  function offsetWrite(failure: string, source: string, run: () => Promise<void>): Promise<OffsetOutcome> {
    const goneName = cards.find((card) => card.id === source)?.name ?? "";
    return write(failure, async () => {
      try {
        await run();
        return { ok: true };
      } catch (error) {
        if (error instanceof SpendingOffsetRejected) {
          if (error.problem === "invalid") return { ok: false, message: failure, gone: false };
          return { ok: false, message: offsetProblemMessage(error.problem), gone: false };
        }
        if (error instanceof SpendingOffsetCardGone) {
          bump();
          return { ok: false, message: cardGoneMessage(goneName), gone: true };
        }
        if (error instanceof SpendingOffsetGone) {
          bumpOffsets();
          return { ok: false, message: OFFSET_MESSAGES.goneMessage, gone: true };
        }
        return { ok: false, message: failure, gone: false };
      }
    });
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
          bump();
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
    offsets: { load: offsetBoard.load, list: offsetBoard.list },
    retryOffsets,
    addOffset: (input) =>
      offsetWrite(OFFSET_MESSAGES.saveFailed, input.source, async () => {
        const saved = await source.addOffset(input);
        settleOffsets((prev) => [...prev, saved]);
      }),
    changeOffset: (id, input) =>
      offsetWrite(OFFSET_MESSAGES.saveFailed, input.source, async () => {
        const saved = await source.changeOffset(id, input);
        settleOffsets((prev) => prev.map((offset) => (offset.id === saved.id ? saved : offset)));
      }),
    removeOffset: (id) =>
      offsetWrite(OFFSET_MESSAGES.deleteFailed, "", async () => {
        await source.removeOffset(id);
        settleOffsets((prev) => prev.filter((offset) => offset.id !== id));
      }),
    addCard: (name, currency) =>
      cardWrite(CARD_MESSAGES.saveFailed, name, async () => {
        const saved = await source.addCard(name, currency);
        settle((prev) => [...prev, saved]);
      }),
    renameCard: (id, name) =>
      cardWrite(CARD_MESSAGES.saveFailed, nameOf(id), async () => {
        const saved = await source.renameCard(id, name);
        settle((prev) => prev.map((card) => (card.id === saved.id ? saved : card)));
      }),
    removeCard: (id) =>
      cardWrite(CARD_MESSAGES.deleteFailed, nameOf(id), async () => {
        await source.removeCard(id);
        settle((prev) => prev.filter((card) => card.id !== id));
        setOffsetBoard((prev) => ({ ...prev, list: prev.list.filter((offset) => offset.source !== id) }));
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
            const own: Held = prev[year] ?? { load: "ready", amounts: [], read: {} };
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
            bump();
            setHeld((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => Number(key) !== year)));
            setYearsAttempt((n) => n + 1);
            return { ok: false, message: cardGoneMessage(goneName), gone: true };
          }
          return { ok: false, message: SPENDING_MESSAGES.saveFailed, gone: false };
        }
      }),
  };
}
