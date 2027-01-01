"use client";

import React from "react";
import { LEAVE_MESSAGES } from "@/lib/admin/saveState";
import { buttonProps } from "./formParts";

export type LeaveGuard = {
  reportDirty: (dirty: boolean) => void;
  isDirty: () => boolean;
  confirmLeave: (proceed: () => void) => void;
  promptOpen: boolean;
};

export const LeaveGuardContext = React.createContext<LeaveGuard>({
  reportDirty: () => {},
  isDirty: () => false,
  confirmLeave: (proceed) => proceed(),
  promptOpen: false,
});

export function useLeaveGuard(): LeaveGuard {
  return React.useContext(LeaveGuardContext);
}

// The prompt offers two buttons: "Stay" and "Leave without saving" (wording in LEAVE_MESSAGES).
type Pending = { proceed: () => void; opener: Element | null };

export function LeaveGuardProvider(props: { children: React.ReactNode }): React.JSX.Element {
  const dirtyRef = React.useRef(false);
  const openRef = React.useRef(false);
  const [pending, setPending] = React.useState<Pending | null>(null);
  const stayRef = React.useRef<HTMLButtonElement | null>(null);
  const leaveRef = React.useRef<HTMLButtonElement | null>(null);
  const titleId = React.useId();
  const bodyId = React.useId();

  const reportDirty = React.useCallback((dirty: boolean): void => {
    dirtyRef.current = dirty;
  }, []);
  const isDirty = React.useCallback((): boolean => dirtyRef.current, []);
  const confirmLeave = React.useCallback((proceed: () => void): void => {
    if (!dirtyRef.current) {
      proceed();
      return;
    }
    if (openRef.current) return;
    openRef.current = true;
    setPending({ proceed, opener: document.activeElement });
  }, []);

  const promptOpen = pending !== null;
  const opener = pending === null ? null : pending.opener;

  const stay = React.useCallback((): void => {
    openRef.current = false;
    setPending(null);
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  }, [opener]);

  const leave = (): void => {
    if (pending === null) return;
    const proceed = pending.proceed;
    dirtyRef.current = false;
    openRef.current = false;
    setPending(null);
    proceed();
  };

  React.useEffect(() => {
    const onUnload = (event: BeforeUnloadEvent): void => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  React.useEffect(() => {
    if (!promptOpen) return;
    stayRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        stay();
        return;
      }
      if (event.key !== "Tab") return;
      event.preventDefault();
      const stayButton = stayRef.current;
      const leaveButton = leaveRef.current;
      if (stayButton === null || leaveButton === null) return;
      const active = document.activeElement;
      if (active === stayButton) {
        leaveButton.focus();
      } else if (active === leaveButton) {
        stayButton.focus();
      } else {
        stayButton.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [promptOpen, stay]);

  const value = React.useMemo<LeaveGuard>(
    () => ({ reportDirty, isDirty, confirmLeave, promptOpen }),
    [reportDirty, isDirty, confirmLeave, promptOpen],
  );

  return (
    <LeaveGuardContext.Provider value={value}>
      {props.children}
      {promptOpen ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 60,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            background: "color-mix(in srgb, var(--foreground) 40%, transparent)",
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            style={{
              width: "100%",
              maxWidth: "26rem",
              boxSizing: "border-box",
              background: "var(--surface)",
              color: "var(--foreground)",
              border: "1px solid var(--border-strong)",
              borderRadius: "var(--radius-xl)",
              boxShadow: "var(--shadow-md)",
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <p id={titleId} style={{ margin: 0, fontWeight: 600 }}>
              {LEAVE_MESSAGES.title}
            </p>
            <p id={bodyId} style={{ margin: 0, color: "var(--foreground-soft)" }}>
              {LEAVE_MESSAGES.body}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button type="button" ref={stayRef} {...buttonProps("secondary")} onClick={stay}>
                {LEAVE_MESSAGES.stay}
              </button>
              <button type="button" ref={leaveRef} {...buttonProps("secondary")} onClick={leave}>
                {LEAVE_MESSAGES.leave}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </LeaveGuardContext.Provider>
  );
}
