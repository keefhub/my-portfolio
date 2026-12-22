"use client";

import { useEffect, useRef, useState } from "react";
import { REMINDER_TEXTS, viewLine, viewOffer, type ReminderView } from "@/lib/admin/reminders";
import {
  askPermission,
  currentPermission,
  currentSubscription,
  pushSupported,
  subscribeHere,
  unsubscribeHere,
} from "@/lib/admin/remindersBrowser";
import { createHttpRemindersStore } from "@/lib/admin/remindersClient";
import { ErrorMessage } from "./formParts";
import styles from "./panel.module.css";

const store = createHttpRemindersStore();

type Loaded = { view: ReminderView; endpoint: string | null; publicKey: string | null };

async function load(): Promise<Loaded> {
  if (!pushSupported()) return { view: "unsupported", endpoint: null, publicKey: null };
  const settings = await store.settings();
  if (!settings.configured || settings.publicKey === null) {
    return { view: "not-set-up", endpoint: null, publicKey: null };
  }
  const permission = currentPermission();
  const subscription = await currentSubscription();
  const endpoint = subscription ? subscription.endpoint : null;
  if (permission === "granted" && endpoint !== null && (await store.isOn(endpoint))) {
    return { view: "on", endpoint, publicKey: settings.publicKey };
  }
  return { view: "off", endpoint, publicKey: settings.publicKey };
}

export default function ReminderToggle(): React.JSX.Element {
  const [view, setView] = useState<ReminderView>("checking");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const endpointRef = useRef<string | null>(null);
  const keyRef = useRef<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    let live = true;
    load().then(
      (loaded) => {
        if (!live) return;
        endpointRef.current = loaded.endpoint;
        keyRef.current = loaded.publicKey;
        setView(loaded.view);
      },
      () => {
        if (!live) return;
        setView("check-failed");
        setMessage(REMINDER_TEXTS.checkFailed);
      },
    );
    return () => {
      live = false;
    };
  }, []);

  async function turnOn(): Promise<void> {
    const publicKey = keyRef.current;
    if (publicKey === null) return;
    if ((await askPermission()) !== "granted") {
      setMessage(REMINDER_TEXTS.blocked);
      return;
    }
    try {
      const subscription = await subscribeHere(publicKey);
      endpointRef.current = subscription.endpoint;
      await store.turnOn(subscription.toJSON());
      setView("on");
    } catch {
      await unsubscribeHere();
      setMessage(REMINDER_TEXTS.onFailed);
      setView("off");
    }
  }

  async function turnOff(): Promise<void> {
    const endpoint = endpointRef.current;
    try {
      if (endpoint === null) throw new Error("no endpoint");
      await store.turnOff(endpoint);
    } catch {
      setMessage(REMINDER_TEXTS.offFailed);
      return;
    }
    await unsubscribeHere();
    setView("off");
  }

  async function onClick(): Promise<void> {
    if (busyRef.current) return;
    const offer = viewOffer(view);
    if (offer === null) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      if (offer === "turn-on") await turnOn();
      else await turnOff();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const offer = viewOffer(view);
  return (
    <div role="group" aria-label="Task reminders" className={styles.reminderRow}>
      <p aria-live="polite">{viewLine(view)}</p>
      {offer !== null && (
        <button
          type="button"
          className={styles.cardButton}
          aria-disabled={busy ? "true" : undefined}
          onClick={() => void onClick()}
        >
          {offer === "turn-on" ? REMINDER_TEXTS.turnOn : REMINDER_TEXTS.turnOff}
        </button>
      )}
      {message !== null && (
        <ErrorMessage text={message} />
      )}
    </div>
  );
}
