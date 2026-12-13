import { monthlyTotals } from "@/lib/admin/subscriptionTotals";
import type { Subscription } from "@/lib/admin/subscriptions";
import styles from "./subscriptions.module.css";

export default function SubscriptionTotals(props: {
  list: readonly Subscription[];
}): React.JSX.Element | null {
  const totals = monthlyTotals(props.list);
  if (totals.length === 0) return null;
  return (
    <div className={styles.totals}>
      <h3 className={styles.totalsHeading}>Monthly totals</h3>
      <ul aria-label="Monthly totals" className={styles.totalsList}>
        {totals.map((total) => (
          <li key={total.currency} className={styles.totalsItem}>
            {total.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
