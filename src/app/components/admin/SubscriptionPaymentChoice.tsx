import { Notice, inputStyle, labelStyle } from "@/app/components/admin/formParts";
import { PAYMENT_TEXTS, payerChoices, type PayerCard } from "@/lib/admin/subscriptionPayment";
import styles from "./subscriptions.module.css";

export default function SubscriptionPaymentChoice(props: {
  currency: string;
  cards: PayerCard[];
  value: string;
  load: "loading" | "failed" | "ready";
  onChange: (value: string) => void;
}): React.JSX.Element {
  const choices = payerChoices(props.currency, props.cards);
  const selected = choices.some((choice) => choice.value === props.value) ? props.value : "";
  return (
    <div className={styles.field}>
      <label htmlFor="subscription-payment" className={styles.label} style={labelStyle}>
        {PAYMENT_TEXTS.field}
      </label>
      <select
        id="subscription-payment"
        value={selected}
        disabled={props.load !== "ready"}
        onChange={(event) => props.onChange(event.target.value)}
        style={{ ...inputStyle, minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere" }}
      >
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
      {props.load === "failed" ? <Notice kind="alert" text={PAYMENT_TEXTS.loadFailed} /> : null}
      {props.load === "loading" ? <Notice kind="status" text={PAYMENT_TEXTS.loading} /> : null}
    </div>
  );
}
