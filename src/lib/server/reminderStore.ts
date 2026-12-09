import "server-only";
import { checkEndpointBody, checkSubscription, publicKeyOf } from "@/lib/admin/reminders";
import { isObject } from "@/lib/admin/wire";
import { clientFor, standInWriteQueue } from "@/lib/server/database";
import { runReminders } from "@/lib/server/taskRunners";
import { REMINDER_DELETE_SQL, REMINDER_EXISTS_SQL, REMINDER_LIST_SQL, REMINDER_UPSERT_SQL } from "@/lib/server/reminderSql";
import { readStandInList, writeStandInList } from "@/lib/server/standin";

// The owner's push subscriptions, one per browser. Talks only to the database; returns no stored value.

export class ReminderInvalidError extends Error {}
export class ReminderNotConfiguredError extends Error {}

export type ReminderService = {
  settings(): { configured: boolean; publicKey: string | null };
  isOn(body: unknown): Promise<boolean>;
  turnOn(body: unknown): Promise<void>;
  turnOff(body: unknown): Promise<void>;
  held(): Promise<Held[]>;
};

const KEY = "push_subscriptions";

export type Held = { endpoint: string; p256dh: string; auth: string };

function standInHeld(stored: unknown[]): Held[] {
  const held: Held[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { endpoint, p256dh, auth } = element;
    if (typeof endpoint === "string" && typeof p256dh === "string" && typeof auth === "string") {
      held.push({ endpoint, p256dh, auth });
    }
  }
  return held;
}

export function createReminderService(): ReminderService {
  const serialise = standInWriteQueue();

  return {
    settings() {
      const publicKey = publicKeyOf(process.env.VAPID_PUBLIC_KEY);
      return { configured: publicKey !== null, publicKey };
    },

    async isOn(body) {
      const endpoint = checkEndpointBody(body);
      if (endpoint === null) throw new ReminderInvalidError("invalid");
      return runReminders("read", async (setting, path) => {
        if (path !== null) {
          return standInHeld(await readStandInList(path, KEY)).some((entry) => entry.endpoint === endpoint);
        }
        const rows = await clientFor(setting).unsafe<{ found: number }[]>(REMINDER_EXISTS_SQL, [endpoint]);
        return rows.length > 0;
      });
    },

    async turnOn(body) {
      const subscription = checkSubscription(body);
      if (subscription === null) throw new ReminderInvalidError("invalid");
      if (publicKeyOf(process.env.VAPID_PUBLIC_KEY) === null) throw new ReminderNotConfiguredError("not-configured");
      const { endpoint } = subscription;
      const { p256dh, auth } = subscription.keys;
      await runReminders("write", async (setting, path) => {
        if (path !== null) {
          await serialise(async () => {
            const held = standInHeld(await readStandInList(path, KEY)).filter((entry) => entry.endpoint !== endpoint);
            await writeStandInList(path, KEY, [...held, { endpoint, p256dh, auth }]);
          });
          return;
        }
        await clientFor(setting).unsafe(REMINDER_UPSERT_SQL, [endpoint, p256dh, auth]);
      });
    },

    async held() {
      return runReminders("read", async (setting, path) => {
        if (path !== null) return standInHeld(await readStandInList(path, KEY));
        const rows = await clientFor(setting).unsafe<Held[]>(REMINDER_LIST_SQL);
        return rows.map((row) => ({ endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth }));
      });
    },

    async turnOff(body) {
      const endpoint = checkEndpointBody(body);
      if (endpoint === null) throw new ReminderInvalidError("invalid");
      await runReminders("write", async (setting, path) => {
        if (path !== null) {
          await serialise(async () => {
            const held = standInHeld(await readStandInList(path, KEY));
            await writeStandInList(
              path,
              KEY,
              held.filter((entry) => entry.endpoint !== endpoint),
            );
          });
          return;
        }
        await clientFor(setting).unsafe(REMINDER_DELETE_SQL, [endpoint]);
      });
    },
  };
}
