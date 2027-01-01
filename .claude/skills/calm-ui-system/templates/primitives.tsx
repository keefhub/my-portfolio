// Calm UI system: Button, StatusLabel, CountPill, ErrorMessage, Notice, Field, Chip, Card, EmptyState, SegmentedControl.
// Styles are in components.css. Icons use lucide-react; swap in the repo's own icon set if it has one.
import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";
import { CalendarClock, CircleDot, Clock, TriangleAlert, type LucideIcon } from "lucide-react";

/* ---------- Button ---------- */

export type ButtonKind = "primary" | "secondary" | "quiet" | "addRow";

export function Button(
  props: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: ButtonKind; icon?: LucideIcon },
): React.JSX.Element {
  const { kind = "secondary", icon: Icon, children, type = "button", className, ...rest } = props;
  return (
    <button type={type} className={["btn", className].filter(Boolean).join(" ")} data-variant={kind} {...rest}>
      {Icon && <Icon size={16} aria-hidden="true" />}
      {children}
    </button>
  );
}

/* ---------- Status ---------- */

export type StatusKind = "failed" | "overdue" | "due-today" | "due-this-week" | "in-progress";
export type StatusTone = "danger" | "warning" | "success";

/** The one table every screen uses, so a status looks the same everywhere. */
export const STATUS_LOOKS: Record<StatusKind, { tone: StatusTone; icon: LucideIcon }> = {
  failed: { tone: "danger", icon: TriangleAlert },
  overdue: { tone: "danger", icon: TriangleAlert },
  "due-today": { tone: "warning", icon: Clock },
  "due-this-week": { tone: "warning", icon: CalendarClock },
  "in-progress": { tone: "success", icon: CircleDot },
};

export function CountPill(props: { count: number }): React.JSX.Element {
  return <span className="countPill">{props.count}</span>;
}

/** Icon, word and colour together. The words come from the caller. */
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
    <Tag className="status" data-tone={look.tone} data-kind={props.kind} role={props.live}>
      <Icon size={16} aria-hidden="true" />
      <span>{props.text}</span>
      {props.count !== undefined && (
        <>
          {" "}
          <CountPill count={props.count} />
        </>
      )}
    </Tag>
  );
}

/* ---------- Messages ---------- */

/** The one failure style in the product. */
export function ErrorMessage(props: { text: string; id?: string }): React.JSX.Element {
  return (
    <p role="alert" id={props.id} className="error" data-variant="error">
      {props.text}
    </p>
  );
}

/** A quiet status or help line. A success stays quiet too. */
export function Notice(props: { text: string }): React.JSX.Element {
  return (
    <p role="status" className="notice">
      {props.text}
    </p>
  );
}

/* ---------- Field ---------- */

export function Field(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  error?: string;
  type?: "text" | "email" | "number" | "date" | "url";
  required?: boolean;
  disabled?: boolean;
  multiline?: boolean;
}): React.JSX.Element {
  const id = useId();
  const helpId = props.help ? `${id}-help` : undefined;
  const errorId = props.error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined;
  const shared = {
    id,
    className: "input",
    value: props.value,
    disabled: props.disabled,
    required: props.required,
    "aria-invalid": props.error ? true : undefined,
    "aria-describedby": describedBy,
  };
  return (
    <div className="field">
      <label htmlFor={id}>
        {props.label}
        {props.required && <span className="meta"> (required)</span>}
      </label>
      {props.multiline ? (
        <textarea {...shared} rows={5} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input {...shared} type={props.type ?? "text"} onChange={(e) => props.onChange(e.target.value)} />
      )}
      {props.help && (
        <p id={helpId} className="help">
          {props.help}
        </p>
      )}
      {props.error && <ErrorMessage id={errorId} text={props.error} />}
    </div>
  );
}

/* ---------- Chip, Card, EmptyState ---------- */

export function Chip(props: { children: ReactNode; tone?: StatusTone | "marker" | "muted" }): React.JSX.Element {
  const colour =
    props.tone === "danger" || props.tone === "warning" || props.tone === "success"
      ? `var(--status-${props.tone})`
      : props.tone === "marker"
        ? "var(--accent-primary)"
        : undefined;
  return (
    <span className="chip">
      {props.tone && <span className="dot" aria-hidden="true" style={{ color: colour ?? "var(--muted)" }} />}
      {props.children}
    </span>
  );
}

export function Card(props: { children: ReactNode; clickable?: boolean; label?: string }): React.JSX.Element {
  return (
    <article className="card" data-clickable={props.clickable ? "true" : undefined} aria-label={props.label}>
      {props.children}
    </article>
  );
}

export function EmptyState(props: { sentence: string; action?: ReactNode }): React.JSX.Element {
  return (
    <div className="empty">
      <p style={{ margin: 0 }}>{props.sentence}</p>
      {props.action}
    </div>
  );
}

/* ---------- SegmentedControl ---------- */

export function SegmentedControl<T extends string>(props: {
  label: string;
  options: readonly { value: T; text: string }[];
  value: T;
  onChange: (value: T) => void;
}): React.JSX.Element {
  const index = props.options.findIndex((o) => o.value === props.value);
  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = props.options[(index + step + props.options.length) % props.options.length];
    props.onChange(next.value);
    const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]");
    tabs[(index + step + props.options.length) % props.options.length]?.focus();
  }
  return (
    <div className="segmented" role="tablist" aria-label={props.label} onKeyDown={onKeyDown}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === props.value}
          tabIndex={o.value === props.value ? 0 : -1}
          onClick={() => props.onChange(o.value)}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}
