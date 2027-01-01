"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  CONTENT_CHANGED_EVENT,
  fetchPublishStatus,
  lastPublishedLabel,
  notLiveLabel,
  PUBLISH_STATUS_MESSAGES,
  type PublishStatusState,
} from "@/lib/admin/publishStatus";
import styles from "./panel.module.css";

type PublishStatusValue = { state: PublishStatusState; refresh: () => Promise<void> };

const PublishStatusContext = createContext<PublishStatusValue | null>(null);

export function PublishStatusProvider(props: { children: React.ReactNode }): React.JSX.Element {
  const [state, setState] = useState<PublishStatusState>({ phase: "loading" });
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const again = useRef(false);
  const waiters = useRef<Array<() => void>>([]);
  const requestId = useRef(0);
  const latestApplied = useRef(0);

  const run = useCallback(async (): Promise<void> => {
    if (inFlight.current) {
      again.current = true;
      return new Promise<void>((resolve) => {
        waiters.current.push(resolve);
      });
    }
    inFlight.current = true;
    try {
      let pending = true;
      while (pending) {
        again.current = false;
        const id = ++requestId.current;
        const status = await fetchPublishStatus();
        if (!mounted.current) break;
        if (id >= latestApplied.current && id === requestId.current) {
          latestApplied.current = id;
          setState(status === null ? { phase: "failed" } : { phase: "ready", status });
        }
        pending = again.current;
      }
    } finally {
      inFlight.current = false;
      const done = waiters.current;
      waiters.current = [];
      for (const resolve of done) resolve();
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const onChange = (): void => {
      void run();
    };
    window.addEventListener(CONTENT_CHANGED_EVENT, onChange);
    void run();
    return () => {
      mounted.current = false;
      window.removeEventListener(CONTENT_CHANGED_EVENT, onChange);
    };
  }, [run]);

  const value = useMemo<PublishStatusValue>(() => ({ state, refresh: run }), [state, run]);

  return <PublishStatusContext.Provider value={value}>{props.children}</PublishStatusContext.Provider>;
}

export function usePublishStatus(): PublishStatusValue {
  const value = useContext(PublishStatusContext);
  if (value === null) throw new Error("usePublishStatus must be used inside PublishStatusProvider");
  return value;
}

export function PublishStatusLines(): React.JSX.Element {
  const { state } = usePublishStatus();
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className={styles.publishStatus}>
      {state.phase === "ready" && (
        <>
          <span className={styles.publishStatusCount}>{notLiveLabel(state.status.changes.length)}</span>
          <span className={styles.publishStatusTime}>{lastPublishedLabel(state.status.lastPublishedAt)}</span>
        </>
      )}
      {state.phase === "failed" && (
        <span className={styles.publishStatusFailed}>{PUBLISH_STATUS_MESSAGES.unavailable}</span>
      )}
    </div>
  );
}
