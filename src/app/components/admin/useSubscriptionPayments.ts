"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createHttpSubscriptionPaymentStore,
  type SubscriptionPaymentStore,
} from "@/lib/admin/subscriptionPaymentClient";
import type { PayerCard, SubscriptionPayment } from "@/lib/admin/subscriptionPayment";

export type { SubscriptionPaymentStore } from "@/lib/admin/subscriptionPaymentClient";

export function useSubscriptionPayments(store?: SubscriptionPaymentStore): {
  load: "loading" | "failed" | "ready";
  payments: SubscriptionPayment[];
  cards: PayerCard[];
  busy: boolean;
  retry(): void;
  reload(): void;
  setPayment(subscriptionId: string, payer: string | null): Promise<{ ok: true } | { ok: false }>;
} {
  const [source] = useState<SubscriptionPaymentStore>(() => store ?? createHttpSubscriptionPaymentStore());
  const [load, setLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [payments, setPayments] = useState<SubscriptionPayment[]>([]);
  const [cards, setCards] = useState<PayerCard[]>([]);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const live = useRef(true);
  const counter = useRef(0);

  const read = useCallback((): void => {
    const mine = ++counter.current;
    source
      .list()
      .then((answer) => {
        if (!live.current || mine !== counter.current) return;
        setPayments(answer.payments);
        setCards(answer.cards);
        setLoad("ready");
      })
      .catch(() => {
        if (live.current && mine === counter.current) setLoad("failed");
      });
  }, [source]);

  useEffect(() => {
    live.current = true;
    read();
    return () => {
      live.current = false;
      counter.current += 1;
    };
  }, [read]);

  async function setPayment(subscriptionId: string, payer: string | null): Promise<{ ok: true } | { ok: false }> {
    if (running.current) return { ok: false };
    running.current = true;
    setBusy(true);
    // A save overtakes any read in flight.
    counter.current += 1;
    try {
      const saved = await source.set(subscriptionId, payer);
      if (live.current) {
        setPayments((current) => {
          const rest = current.filter((one) => one.subscriptionId !== subscriptionId);
          return saved === null ? rest : [...rest, { subscriptionId, payer: saved }];
        });
      }
      return { ok: true };
    } catch {
      if (live.current) read();
      return { ok: false };
    } finally {
      running.current = false;
      if (live.current) setBusy(false);
    }
  }

  return {
    load,
    payments,
    cards,
    busy,
    retry: () => {
      setLoad("loading");
      read();
    },
    reload: read,
    setPayment,
  };
}
