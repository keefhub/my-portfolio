"use client";

import { useEffect, useRef, useState } from "react";
import {
  createHttpSubscriptionIncomeStore,
  SubscriptionIncomeRejected,
  type SubscriptionIncomeStore,
} from "@/lib/admin/subscriptionIncomeClient";
import { INCOME_MESSAGES, incomeProblemMessage, type Income } from "@/lib/admin/subscriptionIncome";

export type { SubscriptionIncomeStore } from "@/lib/admin/subscriptionIncomeClient";

export type IncomeLoad =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "not-set" }
  | { state: "set"; income: Income };

export function useSubscriptionIncome(store?: SubscriptionIncomeStore): {
  load: IncomeLoad;
  busy: boolean;
  save(amount: number, currency: string): Promise<{ ok: true } | { ok: false; message: string }>;
} {
  const [source] = useState<SubscriptionIncomeStore>(() => store ?? createHttpSubscriptionIncomeStore());
  const [load, setLoad] = useState<IncomeLoad>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    source
      .read()
      .then((value) => {
        if (!live.current) return;
        setLoad(value === null ? { state: "not-set" } : { state: "set", income: value });
      })
      .catch(() => {
        if (live.current) setLoad({ state: "failed" });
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
      if (live.current) setLoad({ state: "set", income: saved });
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

  return { load, busy, save };
}
