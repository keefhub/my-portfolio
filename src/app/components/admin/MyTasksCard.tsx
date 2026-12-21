"use client";

import { useEffect, useState } from "react";
import {
  MY_TASKS_TEXTS,
  MY_TASKS_LIST_LIMIT,
  moreText,
  shownTitles,
  type MyTasksSummary,
} from "@/lib/admin/taskOverview";
import { ErrorMessage } from "./formParts";
import styles from "./panel.module.css";
import StatusLabel, { type StatusKind } from "./StatusLabel";

type CardState = { status: "loading" } | { status: "failed" } | { status: "ready"; summary: MyTasksSummary };

export default function MyTasksCard(props: {
  load: () => Promise<MyTasksSummary>;
  onOpen: () => void;
}): React.JSX.Element {
  const { load, onOpen } = props;
  const [state, setState] = useState<CardState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    load().then(
      (summary) => {
        if (active) setState({ status: "ready", summary });
      },
      () => {
        if (active) setState({ status: "failed" });
      },
    );
    return () => {
      active = false;
    };
  }, [load]);

  const groups =
    state.status === "ready"
      ? [
          { kind: "overdue" as StatusKind, label: MY_TASKS_TEXTS.overdue, list: state.summary.overdue },
          { kind: "due-this-week" as StatusKind, label: MY_TASKS_TEXTS.dueThisWeek, list: state.summary.dueThisWeek },
          { kind: "in-progress" as StatusKind, label: MY_TASKS_TEXTS.inProgress, list: state.summary.inProgress },
        ]
      : [];

  return (
    <div role="group" aria-label={MY_TASKS_TEXTS.label} className={styles.myTasksCard}>
      <h3 className={styles.cardTitle}>{MY_TASKS_TEXTS.label}</h3>
      {state.status === "loading" && <p className={styles.myTasksText}>{MY_TASKS_TEXTS.loading}</p>}
      {state.status === "failed" && (
        <ErrorMessage text={MY_TASKS_TEXTS.failed} />
      )}
      {state.status === "ready" && state.summary.empty && <p className={styles.myTasksText}>{MY_TASKS_TEXTS.empty}</p>}
      {state.status === "ready" && !state.summary.empty && (
        <div className={styles.myTasksGroups}>
          {groups.map(({ kind, label, list }) => (
            <div key={label} className={styles.myTasksGroup}>
              <h4 className={styles.myTasksHeading}><StatusLabel as="span" kind={kind} text={label} count={list.length} /></h4>
              {list.length > 0 && (
                <ul aria-label={`${label} task titles`} className={styles.myTasksList}>
                  {shownTitles(list).map((task) => (
                    <li key={task.id} className={styles.myTasksText}>
                      {task.title}
                    </li>
                  ))}
                </ul>
              )}
              {list.length > MY_TASKS_LIST_LIMIT && (
                <p className={styles.myTasksText}>{moreText(list.length - MY_TASKS_LIST_LIMIT)}</p>
              )}
            </div>
          ))}
        </div>
      )}
      <button type="button" className={styles.cardButton} onClick={onOpen}>
        {MY_TASKS_TEXTS.open}
      </button>
    </div>
  );
}
