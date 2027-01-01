// The package ships no types; this declares only the one call the daily reminder makes.
declare module "web-push" {
  export type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };
  export type SendOptions = {
    TTL?: number;
    urgency?: "very-low" | "low" | "normal" | "high";
    timeout?: number;
    vapidDetails?: { subject: string; publicKey: string; privateKey: string };
  };
  export type SendResult = { statusCode: number; body: string; headers: Record<string, string> };
  export function sendNotification(subscription: PushSubscriptionInput, payload: string, options?: SendOptions): Promise<SendResult>;
}
