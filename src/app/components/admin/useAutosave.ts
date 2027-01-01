"use client";

import { useCallback, useEffect, useRef } from "react";
import { AUTOSAVE_DELAY_MS } from "@/lib/admin/saveState";

type Options = {
  enabled: boolean;
  version: unknown;
  onDue: () => void;
};

export function useAutosave({ enabled, version, onDue }: Options): { cancel: () => void } {
  const onDueRef = useRef(onDue);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    onDueRef.current = onDue;
  });

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      onDueRef.current();
    }, AUTOSAVE_DELAY_MS);
    return cancel;
  }, [enabled, version, cancel]);

  return { cancel };
}
