import { checkSubscription, REMINDERS_URL } from "@/lib/admin/reminders";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type RemindersStore = {
  settings(): Promise<{ configured: boolean; publicKey: string | null }>;
  isOn(endpoint: string): Promise<boolean>;
  turnOn(subscription: PushSubscriptionJSON): Promise<void>;
  turnOff(endpoint: string): Promise<void>;
};

const TIMEOUT_MS = 10000;

async function send(method: string, body?: unknown): Promise<unknown> {
  const init: RequestInit = { method, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  let response: Response;
  try {
    response = await fetch(REMINDERS_URL, init);
  } catch {
    throw requestFailure();
  }
  if (response.status !== 200) throw requestFailure();
  try {
    return (await response.json()) as unknown;
  } catch {
    throw requestFailure();
  }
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
