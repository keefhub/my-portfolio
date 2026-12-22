"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import {
  burndownTitle,
  burndownTodayText,
  BURNDOWN_MESSAGES,
  BURNDOWN_SECTION_LABEL,
  BURNDOWN_TABLE_LABEL,
  numberText,
  type Burndown,
  type BurndownState,
} from "@/lib/admin/taskBurndown";
import { sprintRangeText, type TaskSprint } from "@/lib/admin/taskSprints";
import { buttonProps, Notice, plainTextStyle } from "./formParts";
import styles from "./taskBoard.module.css";

const BurndownChart = dynamic(() => import("./BurndownChart"), {
  ssr: false,
  loading: () => <p className={styles.note}>{BURNDOWN_MESSAGES.chartLoading}</p>,
});

const cellStyle: React.CSSProperties = {
  ...plainTextStyle,
  border: "1px solid var(--border)",
  padding: "4px 8px",
  textAlign: "left",
};

function DaysTable(props: { burndown: Burndown }): React.JSX.Element {
  return (
    <table
      aria-label={BURNDOWN_TABLE_LABEL}
      style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse" }}
    >
      <thead>
        <tr>
          <th scope="col" style={cellStyle}>Day</th>
          <th scope="col" style={cellStyle}>Points left</th>
          <th scope="col" style={cellStyle}>Ideal</th>
        </tr>
      </thead>
      <tbody>
        {props.burndown.days.map((day) => (
          <tr key={day.day}>
            <th scope="row" style={cellStyle}>{day.label}</th>
            <td style={cellStyle}>{day.left === null ? BURNDOWN_MESSAGES.notYet : numberText(day.left)}</td>
            <td style={cellStyle}>{numberText(day.ideal)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function BurndownPanel(props: {
  sprint: TaskSprint;
  state: BurndownState;
  onClose: () => void;
}): React.JSX.Element {
  const { sprint, state, onClose } = props;
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (section !== null && typeof section.scrollIntoView === "function") section.scrollIntoView({ block: "nearest" });
    headingRef.current?.focus();
  }, []);

  let body: React.JSX.Element | null = null;
  if (state.status === "loading") {
    body = (
      <p role="status" className={styles.note}>
        {BURNDOWN_MESSAGES.loading}
      </p>
    );
  } else if (state.status === "failed") {
    body = <Notice kind="alert" text={BURNDOWN_MESSAGES.failed} />;
  } else if (state.burndown.taskCount === 0) {
    body = <p className={styles.note}>{BURNDOWN_MESSAGES.noTasks}</p>;
  } else if (state.burndown.tooLong) {
    body = <p className={styles.note}>{BURNDOWN_MESSAGES.tooLong}</p>;
  } else {
    const { burndown } = state;
    body = (
      <>
        <p className={styles.note}>{burndownTodayText(burndown.today)}</p>
        {burndown.hasUnestimated ? <p className={styles.note}>{BURNDOWN_MESSAGES.unestimated}</p> : null}
        <p className={styles.note}>{BURNDOWN_MESSAGES.legend}</p>
        <BurndownChart burndown={burndown} />
        <DaysTable burndown={burndown} />
      </>
    );
  }

  return (
    <section
      ref={sectionRef}
      aria-label={BURNDOWN_SECTION_LABEL}
      style={{
        marginTop: 16,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        minWidth: 0,
        boxSizing: "border-box",
        border: "1px solid var(--border)",
        padding: 12,
        background: "var(--surface)",
        overflowWrap: "anywhere",
      }}
    >
      <h3 ref={headingRef} tabIndex={-1} className={styles.columnName} style={{ margin: 0, color: "var(--foreground)" }}>
        {burndownTitle(sprint.name)}
      </h3>
      <p className={styles.note}>{sprintRangeText(sprint)}</p>
      <div>
        <button type="button" {...buttonProps("secondary")} onClick={onClose}>
          {BURNDOWN_MESSAGES.close}
        </button>
      </div>
      {body}
    </section>
  );
}
