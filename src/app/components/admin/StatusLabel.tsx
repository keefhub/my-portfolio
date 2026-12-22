import { CalendarClock, CircleDot, Clock, TriangleAlert, type LucideIcon } from "lucide-react";
import controls from "./controls.module.css";

export type StatusKind = "failed" | "overdue" | "due-today" | "due-this-week" | "in-progress" | "coming-up";
export type StatusTone = "danger" | "warning" | "success";

export const STATUS_LOOKS: Record<StatusKind, { tone: StatusTone; icon: LucideIcon }> = {
  failed: { tone: "danger", icon: TriangleAlert },
  overdue: { tone: "danger", icon: TriangleAlert },
  "due-today": { tone: "warning", icon: Clock },
  "due-this-week": { tone: "warning", icon: CalendarClock },
  "in-progress": { tone: "success", icon: CircleDot },
  "coming-up": { tone: "warning", icon: CalendarClock },
};

/** An icon and words in the status colour; the words come from the caller. */
export function StatusLabel(props: {
  kind: StatusKind;
  text: string;
  count?: number;
  as?: "p" | "span";
  live?: "alert" | "status";
}): React.JSX.Element {
  const look = STATUS_LOOKS[props.kind];
  const Icon = look.icon;
  const Tag = props.as ?? "p";
  return (
    <Tag
      className={controls.status}
      data-tone={look.tone}
      data-kind={props.kind}
      role={props.live}
    >
      <Icon size={16} aria-hidden="true" className={controls.icon} />
      <span>{props.text}</span>
      {props.count !== undefined && (
        <>
          {" "}
          <span className={controls.countPill}>{props.count}</span>
        </>
      )}
    </Tag>
  );
}

export default StatusLabel;
