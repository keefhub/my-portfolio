import styles from "./subscriptions.module.css";

export type SwatchRow = { key: string; colour: string; text: React.ReactNode };

/** A list of chart rows, each with a swatch in the given colour and its text. */
export default function BudgetSwatchList(props: { label: string; rows: readonly SwatchRow[] }): React.JSX.Element {
  return (
    <ul aria-label={props.label} className={styles.budgetList}>
      {props.rows.map((row) => (
        <li key={row.key} className={styles.budgetItem}>
          <span aria-hidden="true" className={styles.budgetSwatch} style={{ background: row.colour }} />
          {row.text}
        </li>
      ))}
    </ul>
  );
}
