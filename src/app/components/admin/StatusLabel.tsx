import { TriangleAlert, type LucideIcon } from "lucide-react";
import controls from "./controls.module.css";

export type StatusKind = "failed";
export type StatusTone = "danger" | "warning" | "success";

export const STATUS_LOOKS: Record<StatusKind, { tone: StatusTone; icon: LucideIcon }> = {
  failed: { tone: "danger", icon: TriangleAlert },
};

/** An icon and words in the status colour; the words come from the caller. */
export function StatusLabel(props: {
  kind: StatusKind;
  text: string;
  live?: "alert" | "status";
}): React.JSX.Element {
  const look = STATUS_LOOKS[props.kind];
  const Icon = look.icon;
  return (
    <p
      className={controls.status}
      data-tone={look.tone}
      data-kind={props.kind}
      role={props.live}
    >
      <Icon size={16} aria-hidden="true" className={controls.icon} />
      <span>{props.text}</span>
    </p>
  );
}

export default StatusLabel;
