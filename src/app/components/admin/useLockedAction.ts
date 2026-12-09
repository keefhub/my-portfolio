"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Outcome = { ok: true } | { ok: false; message: string };

type Run = {
  (action: () => Promise<void>): Promise<void>;
  <T>(action: () => Promise<T>, whenLocked: T): Promise<T>;
};

// One request at a time: while an action is in flight a second one is refused (it returns `whenLocked`)
// and `busy` is true, so a double click cannot send twice.
export function useLockedAction(): {
  busy: boolean;
  run: Run;
  isLocked: () => boolean;
  isMounted: () => boolean;
} {
  const lockRef = useRef(false);
  const mountedRef = useRef(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(async (action: () => Promise<unknown>, whenLocked?: unknown): Promise<unknown> => {
    if (lockRef.current) return whenLocked;
    lockRef.current = true;
    setBusy(true);
    try {
      return await action();
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, []) as Run;

  const isLocked = useCallback((): boolean => lockRef.current, []);
  const isMounted = useCallback((): boolean => mountedRef.current, []);

  return { busy, run, isLocked, isMounted };
}

export type LockedAction = ReturnType<typeof useLockedAction>;
