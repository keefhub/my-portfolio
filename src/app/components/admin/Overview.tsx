"use client";

import {
  anyUnavailable,
  COUNT_MESSAGES,
  entriesLabel,
  type CountsState,
} from "@/lib/admin/counts";
import { isCounted, type AdminSection, type SectionId } from "@/lib/admin/sections";
import { changeLabel, PUBLISH_STATUS_MESSAGES, type NotLiveChange } from "@/lib/admin/publishStatus";
import type { MyTasksSummary } from "@/lib/admin/taskOverview";
import AssistantChat from "./AssistantChat";
import MyTasksCard from "./MyTasksCard";
import { ErrorMessage } from "./formParts";
import { usePublishStatus } from "./PublishStatus";
import styles from "./panel.module.css";

export function Overview(props: {
  sections: readonly AdminSection[];
  counts: CountsState;
  onOpen: (id: SectionId) => void;
  onOpenChange: (change: NotLiveChange) => void;
  loadMyTasks: () => Promise<MyTasksSummary>;
}): React.JSX.Element {
  const { sections, counts, onOpen, onOpenChange, loadMyTasks } = props;
  const { state } = usePublishStatus();
  const changes = state.phase === "ready" ? state.status.changes : [];
  return (
    <div className={styles.overview}>
      <h2 className={styles.heading}>Overview</h2>
      <p className={styles.text}>Welcome back. Pick a section to edit your site.</p>
      {anyUnavailable(counts) && (
        <ErrorMessage text={COUNT_MESSAGES.unavailable} />
      )}
      {changes.length > 0 && (
        <>
          <h3 className={styles.heading}>{PUBLISH_STATUS_MESSAGES.heading}</h3>
          <ul aria-label={PUBLISH_STATUS_MESSAGES.listLabel} className={styles.notLiveList}>
            {changes.map((change) => (
              <li key={`${change.section}:${change.id}`} className={styles.notLiveItem}>
                <button type="button" className={styles.notLiveButton} onClick={() => onOpenChange(change)}>
                  {changeLabel(change)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <MyTasksCard load={loadMyTasks} onOpen={() => onOpen("tasks")} />
      <AssistantChat />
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
