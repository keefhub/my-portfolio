import "server-only";
import { dueItemsOf, reminderPayloadOf, renewalsDueOf } from "@/lib/admin/dailyReminder";
import { clientFor, standInWriteQueue } from "@/lib/server/database";
import { runDailyReminder } from "@/lib/server/taskRunners";
import { createPushSender, type PushSender } from "@/lib/server/pushSender";
import { REMINDER_CLAIM_SQL } from "@/lib/server/reminderSql";
import { createReminderService } from "@/lib/server/reminderStore";
import { readStandInValue, writeStandInValue } from "@/lib/server/standin";
import { createTaskDoneColumnService } from "@/lib/server/taskDoneColumnStore";
import { finishDay } from "@/lib/server/taskFinish";
import { createSubscriptionService } from "@/lib/server/subscriptionStore";
import { createTaskService } from "@/lib/server/taskStore";

// The daily run: find what is due, claim the Singapore day once, send one message per browser, drop the gone ones.

export type DailyResult = "sent" | "nothing-due" | "already-sent" | "no-browsers" | "not-set-up";

const LAST_SENT_KEY = "reminder_last_sent_on";

export function createDailyReminderService(sender: PushSender = createPushSender()): { run(): Promise<DailyResult> } {
  const reminders = createReminderService();
  const tasks = createTaskService();
  const doneColumn = createTaskDoneColumnService();
  const subscriptions = createSubscriptionService();
  const serialise = standInWriteQueue();

  return {
    async run() {
      const { publicKey } = reminders.settings();
      if (publicKey === null || !(await sender.ready())) return "not-set-up";

      const day = await runDailyReminder("read", async (_setting, path) => finishDay(path));
      const { doneColumnId } = await doneColumn.get();
      const taskItems = dueItemsOf(await tasks.list(), doneColumnId, day);
      // A subscription read that fails leaves the task part to go out alone.
      const renewals = renewalsDueOf(await Promise.resolve().then(() => subscriptions.list()).catch(() => []), day);
      const payload = reminderPayloadOf(taskItems, renewals);
      if (payload === null) return "nothing-due";

      const browsers = await reminders.held();
      if (browsers.length === 0) return "no-browsers";

      const claimed = await runDailyReminder("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = await readStandInValue(path, LAST_SENT_KEY);
            if (typeof stored === "string" && stored >= day) return false;
            await writeStandInValue(path, LAST_SENT_KEY, day);
            return true;
          });
        }
        const rows = await clientFor(setting).unsafe<{ claimed: number }[]>(REMINDER_CLAIM_SQL, [day]);
        return rows.length > 0;
      });
      if (!claimed) return "already-sent";

      const text = JSON.stringify(payload);
      for (const browser of browsers) {
        const outcome = await sender.send(publicKey, browser, text);
        if (outcome === "gone") await reminders.turnOff({ endpoint: browser.endpoint }).catch(() => undefined);
      }
      return "sent";
    },
  };
}
