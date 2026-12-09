export const REMINDER_WORKER_PATH = "/reminder-worker.js";
export const REMINDER_SCOPE = "/bright-warm-greenhouse/";
export const REMINDERS_URL = "/api/admin/reminders/";
export const ENDPOINT_LIMIT = 2048;

export const REMINDER_TEXTS = {
  checking: "Checking reminders in this browser",
  on: "Reminders are on in this browser",
  off: "Reminders are off in this browser",
  turnOn: "Turn on reminders",
  turnOff: "Turn off reminders",
  blocked: "This browser is blocking notifications. Allow them in the browser's site settings, then try again.",
  unsupported: "Reminders are not supported in this browser.",
  notSetUp: "Reminders are not set up for the site yet.",
  onFailed: "Reminders could not be turned on. Try again.",
  offFailed: "Reminders could not be turned off. Try again.",
  checkFailed: "Reminders could not be checked in this browser. Reload the page to try again.",
} as const;

export type PushSubscriptionBody = {
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
};

export type ReminderView = "checking" | "on" | "off" | "unsupported" | "not-set-up" | "check-failed";

const KEY_PATTERN = /^B[A-Za-z0-9_-]{86}$/;
const ENDPOINT_PATTERN = /^https:\/\/[\x21-\x7e]+$/;
const P256DH_PATTERN = /^[A-Za-z0-9_-]{80,100}$/;
const AUTH_PATTERN = /^[A-Za-z0-9_-]{16,32}$/;

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function endpointOk(value: unknown): value is string {
  return typeof value === "string" && value.length <= ENDPOINT_LIMIT && ENDPOINT_PATTERN.test(value);
}

export function publicKeyOf(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  return KEY_PATTERN.test(trimmed) ? trimmed : null;
}

export function checkSubscription(body: unknown): PushSubscriptionBody | null {
  if (!plain(body) || !onlyKeys(body, ["endpoint", "expirationTime", "keys"])) return null;
  if (!endpointOk(body.endpoint)) return null;
  let expirationTime: number | null = null;
  if ("expirationTime" in body && body.expirationTime !== undefined) {
    const value = body.expirationTime;
    if (value === null) expirationTime = null;
    else if (typeof value === "number" && Number.isFinite(value)) expirationTime = value;
    else return null;
  }
  const keys = body.keys;
  if (!plain(keys) || Object.keys(keys).length !== 2) return null;
  const { p256dh, auth } = keys;
  if (typeof p256dh !== "string" || !P256DH_PATTERN.test(p256dh)) return null;
  if (typeof auth !== "string" || !AUTH_PATTERN.test(auth)) return null;
  return { endpoint: body.endpoint, expirationTime, keys: { p256dh, auth } };
}

export function checkEndpointBody(body: unknown): string | null {
  if (!plain(body) || Object.keys(body).length !== 1 || !endpointOk(body.endpoint)) return null;
  return body.endpoint;
}

export function viewLine(view: ReminderView): string {
  switch (view) {
    case "checking":
      return REMINDER_TEXTS.checking;
    case "on":
      return REMINDER_TEXTS.on;
    case "off":
      return REMINDER_TEXTS.off;
    case "unsupported":
      return REMINDER_TEXTS.unsupported;
    case "not-set-up":
      return REMINDER_TEXTS.notSetUp;
    case "check-failed":
      return REMINDER_TEXTS.checkFailed;
  }
}

export function viewOffer(view: ReminderView): "turn-on" | "turn-off" | null {
  if (view === "on") return "turn-off";
  if (view === "off") return "turn-on";
  return null;
}
