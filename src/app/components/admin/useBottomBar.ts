"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BottomBarRejected, createHttpBottomBarStore, type BottomBarStore } from "@/lib/admin/bottomBarClient";
import { BAR_MESSAGES, BAR_PROBLEM_MESSAGES, shownBar } from "@/lib/admin/bottomBar";
import type { SectionId } from "@/lib/admin/sections";

export function useBottomBar(store?: BottomBarStore): {
  load: "loading" | "ready" | "failed";
  shown: readonly SectionId[];
  saving: boolean;
  retry(): void;
  save(sections: readonly SectionId[]): Promise<{ ok: true } | { ok: false; message: string }>;
} {
  const [source] = useState<BottomBarStore>(() => store ?? createHttpBottomBarStore());
  const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
  const [saved, setSaved] = useState<SectionId[] | null>(null);
  const [saving, setSaving] = useState(false);
  const running = useRef(false);
  const live = useRef(true);
  const sequence = useRef(0);

  const startRead = useCallback(() => {
    sequence.current += 1;
    const mine = sequence.current;
    source
      .read()
      .then((value) => {
        if (!live.current || sequence.current !== mine) return;
        setSaved(value);
        setLoad("ready");
      })
      .catch(() => {
        if (!live.current || sequence.current !== mine) return;
        setLoad("failed");
      });
  }, [source]);

  useEffect(() => {
    live.current = true;
    startRead();
    return () => {
      live.current = false;
    };
  }, [startRead]);

  function retry(): void {
    setLoad("loading");
    startRead();
  }

  async function save(sections: readonly SectionId[]): Promise<{ ok: true } | { ok: false; message: string }> {
    if (running.current) return { ok: false, message: BAR_MESSAGES.notSaved };
    running.current = true;
    sequence.current += 1;
    const mine = sequence.current;
    setSaving(true);
    try {
      const list = await source.save(sections);
      if (live.current && sequence.current === mine) {
        setSaved(list);
        setLoad("ready");
      } else if (live.current) {
        setSaved(list);
      }
      return { ok: true };
    } catch (error) {
      if (error instanceof BottomBarRejected) return { ok: false, message: BAR_PROBLEM_MESSAGES[error.problem] };
      return { ok: false, message: BAR_MESSAGES.notSaved };
    } finally {
      running.current = false;
      if (live.current) setSaving(false);
    }
  }

  const shown = load === "ready" ? shownBar(saved) : shownBar(null);

  return { load, shown, saving, retry, save };
}
