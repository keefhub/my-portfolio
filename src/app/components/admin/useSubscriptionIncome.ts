"use client";

import { useEffect, useRef, useState } from "react";
import {
  createHttpSubscriptionIncomeStore,
  SubscriptionIncomeRejected,
  type SubscriptionIncomeStore,
} from "@/lib/admin/subscriptionIncomeClient";
import { INCOME_MESSAGES, incomeProblemMessage, type Income } from "@/lib/admin/subscriptionIncome";

export type { SubscriptionIncomeStore } from "@/lib/admin/subscriptionIncomeClient";

export function useSubscriptionIncome(store?: SubscriptionIncomeStore): {
  load: "loading" | "failed" | "not-set" | "set";
  income: Income | null;
  busy: boolean;
  save(amount: number, currency: string): Promise<{ ok: true } | { ok: false; message: string }>;
} {
  const [source] = useState<SubscriptionIncomeStore>(() => store ?? createHttpSubscriptionIncomeStore());
  const [load, setLoad] = useState<"loading" | "failed" | "not-set" | "set">("loading");
  const [income, setIncome] = useState<Income | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    source
      .read()
      .then((value) => {
        if (!live.current) return;
        setIncome(value);
        setLoad(value === null ? "not-set" : "set");
      })
      .catch(() => {
        if (live.current) setLoad("failed");
      });
    return () => {
      live.current = false;
    };
  }, [source]);

  async function save(amount: number, currency: string): Promise<{ ok: true } | { ok: false; message: string }> {
    if (running.current) return { ok: false, message: INCOME_MESSAGES.saveFailed };
    running.current = true;
    setBusy(true);
    try {
      const saved = await source.save(amount, currency);
      if (live.current) {
        setIncome(saved);
        setLoad("set");
      }
      return { ok: true };
    } catch (error) {
      if (error instanceof SubscriptionIncomeRejected) {
        return { ok: false, message: incomeProblemMessage(error.problem) };
      }
      return { ok: false, message: INCOME_MESSAGES.saveFailed };
    } finally {
      running.current = false;
      if (live.current) setBusy(false);
    }
  }

  return { load, income, busy, save };
}
