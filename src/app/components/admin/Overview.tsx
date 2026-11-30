import {
  anyUnavailable,
  COUNT_MESSAGES,
  entriesLabel,
  type CountsState,
} from "@/lib/admin/counts";
import { isCounted, type AdminSection, type SectionId } from "@/lib/admin/sections";
import styles from "./panel.module.css";

export function Overview(props: {
  sections: readonly AdminSection[];
  counts: CountsState;
  onOpen: (id: SectionId) => void;
}): React.JSX.Element {
  const { sections, counts, onOpen } = props;
  return (
    <div className={styles.overview}>
      <h2 className={styles.heading}>Overview</h2>
      <p className={styles.text}>Welcome back. Pick a section to edit your site.</p>
      {anyUnavailable(counts) && (
        <p role="alert" className={styles.alert}>
          {COUNT_MESSAGES.unavailable}
        </p>
      )}
      <ul aria-label="Section overview" className={styles.cards}>
        {sections
          .filter((s) => s.id !== "overview")
          .map((s) => (
            <li key={s.id} className={styles.card}>
              <h3 className={styles.cardTitle}>{s.label}</h3>
              <p className={styles.text}>{s.description}</p>
              {isCounted(s.id) && <p className={styles.text}>{entriesLabel(counts, s.id)}</p>}
              <button
                type="button"
                className={styles.cardButton}
                onClick={() => onOpen(s.id)}
              >
                {`Open ${s.label}`}
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
