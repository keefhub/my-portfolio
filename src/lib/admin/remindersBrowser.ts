import { REMINDER_SCOPE, REMINDER_WORKER_PATH } from "@/lib/admin/reminders";

type Permission = "granted" | "denied" | "default";

const WAIT_MS = 10000;

export function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function currentPermission(): Permission {
  return Notification.permission;
}

export async function askPermission(): Promise<Permission> {
  return Notification.requestPermission();
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(REMINDER_SCOPE);
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

function waitForActive(registration: ServiceWorkerRegistration): Promise<void> {
  if (registration.active) return Promise.resolve();
  const worker = registration.installing ?? registration.waiting;
  return new Promise<void>((resolve, reject) => {
    if (!worker) {
      reject(new Error("no worker"));
      return;
    }
    const timer = setTimeout(() => {
      worker.removeEventListener("statechange", onChange);
      reject(new Error("worker timeout"));
    }, WAIT_MS);
    function onChange(): void {
      if (worker!.state === "activated") {
        clearTimeout(timer);
        worker!.removeEventListener("statechange", onChange);
        resolve();
      } else if (worker!.state === "redundant") {
        clearTimeout(timer);
        worker!.removeEventListener("statechange", onChange);
        reject(new Error("worker redundant"));
      }
    }
    worker.addEventListener("statechange", onChange);
    onChange();
  });
}

export async function subscribeHere(publicKey: string): Promise<PushSubscription> {
  const registration = await navigator.serviceWorker.register(REMINDER_WORKER_PATH, { scope: REMINDER_SCOPE });
  await waitForActive(registration);
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
}

export async function unsubscribeHere(): Promise<void> {
  try {
    const subscription = await currentSubscription();
    if (subscription) await subscription.unsubscribe();
  } catch {
    /* best effort */
  }
}
