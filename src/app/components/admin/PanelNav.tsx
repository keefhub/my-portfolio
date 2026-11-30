"use client";

import { countLabel, type CountsState } from "@/lib/admin/counts";
import { isCounted, type AdminSection, type SectionId } from "@/lib/admin/sections";
import styles from "./panel.module.css";

export function SideMenu(props: {
  sections: readonly AdminSection[];
  current: SectionId;
  counts: CountsState;
  onSelect: (id: SectionId) => void;
  footer: React.ReactNode;
}): React.JSX.Element {
  const { sections, current, counts, onSelect, footer } = props;
  return (
    <aside className={styles.side}>
      <nav aria-label="Admin sections">
        <ul className={styles.menuList}>
          {sections.map((s) => {
            const isCurrent = s.id === current;
            const countId = `count-${s.id}`;
            return (
              <li key={s.id} className={styles.menuItem}>
                <button
                  type="button"
                  className={isCurrent ? `${styles.menuButton} ${styles.menuButtonCurrent}` : styles.menuButton}
                  aria-current={isCurrent ? "page" : undefined}
                  aria-describedby={isCounted(s.id) ? countId : undefined}
                  onClick={() => onSelect(s.id)}
                >
                  {s.label}
                </button>
                {isCounted(s.id) && (
                  <span id={countId} className={styles.menuCount}>
                    {countLabel(counts, s.id)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      {footer}
    </aside>
  );
}
