import "server-only";
import { sendNotification } from "web-push";
import { privateKeyOf } from "@/lib/admin/dailyReminder";
import { SITE_URL } from "@/lib/site";
import { createReceivedLog, readMarker } from "@/lib/server/standInMarkers";
import { standInPath } from "@/lib/server/standin";

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushOutcome = "sent" | "gone" | "failed";
export type PushSender = {
  ready(): Promise<boolean>;
  send(publicKey: string, target: PushTarget, payload: string): Promise<PushOutcome>;
};

function outcomeOf(status: number): PushOutcome {
  if (status >= 200 && status <= 299) return "sent";
  if (status === 404 || status === 410) return "gone";
  return "failed";
}

function statusOf(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const status = (error as { statusCode?: unknown }).statusCode;
  return typeof status === "number" ? status : null;
}

async function standInStatus(directory: string, endpoint: string): Promise<number> {
  const text = (await readMarker(directory, "answers")) ?? "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (line.trim() === "") continue;
    const space = line.indexOf(" ");
    const first = space === -1 ? line : line.slice(0, space);
    if (!/^\d+$/.test(first)) continue;
    if (space !== -1 && line.slice(space + 1) === endpoint) return Number(first);
  }
  return 201;
}

export function createPushSender(): PushSender {
  const log = createReceivedLog();
  return {
    async ready() {
      try {
        const directory = standInPath(process.env.VAPID_PRIVATE_KEY);
        if (directory !== null) return (await readMarker(directory, "unset")) === null;
        return privateKeyOf(process.env.VAPID_PRIVATE_KEY) !== null;
      } catch {
        return false;
      }
    },
    async send(publicKey, target, payload) {
      try {
        const directory = standInPath(process.env.VAPID_PRIVATE_KEY);
        if (directory !== null) {
          const status = await standInStatus(directory, target.endpoint);
          await log(directory, JSON.stringify({ endpoint: target.endpoint, status, payload: JSON.parse(payload) }) + "\n");
          return outcomeOf(status);
        }
        const privateKey = privateKeyOf(process.env.VAPID_PRIVATE_KEY);
        if (privateKey === null) return "failed";
        const result = await sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, payload, {
          TTL: 43200,
          urgency: "normal",
          timeout: 8000,
          vapidDetails: { subject: SITE_URL, publicKey, privateKey },
        });
        return outcomeOf(result.statusCode);
      } catch (error) {
        const status = statusOf(error);
        return status === null ? "failed" : outcomeOf(status);
      }
    },
  };
}
