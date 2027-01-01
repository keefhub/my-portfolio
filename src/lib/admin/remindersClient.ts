import { checkSubscription, REMINDERS_URL } from "@/lib/admin/reminders";
import { request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type RemindersStore = {
  settings(): Promise<{ configured: boolean; publicKey: string | null }>;
  isOn(endpoint: string): Promise<boolean>;
  turnOn(subscription: PushSubscriptionJSON): Promise<void>;
  turnOff(endpoint: string): Promise<void>;
};

async function send(method: string, body?: unknown): Promise<unknown> {
  const reply = await request(REMINDERS_URL, method, body);
  if (reply.status !== 200) throw requestFailure();
  return reply.body;
}

function readSubscribed(value: unknown): boolean {
  if (!isObject(value) || !hasOnlyKeys(value, ["subscribed"]) || typeof value.subscribed !== "boolean") {
    throw requestFailure();
  }
  return value.subscribed;
}

export function createHttpRemindersStore(): RemindersStore {
  return {
    async settings() {
      const value = await send("GET");
      if (!isObject(value) || !hasOnlyKeys(value, ["configured", "publicKey"])) throw requestFailure();
      const { configured, publicKey } = value;
      if (typeof configured !== "boolean" || (publicKey !== null && typeof publicKey !== "string")) {
        throw requestFailure();
      }
      return { configured, publicKey };
    },
    async isOn(endpoint) {
      return readSubscribed(await send("POST", { endpoint }));
    },
    async turnOn(subscription) {
      const checked = checkSubscription(subscription);
      if (checked === null) throw requestFailure();
      readSubscribed(await send("PUT", checked));
    },
    async turnOff(endpoint) {
      readSubscribed(await send("DELETE", { endpoint }));
    },
  };
}
