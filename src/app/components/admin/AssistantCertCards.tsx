"use client";

import type { CertAddProposal, CertDeletion, CertEditProposal, CertProblems } from "@/lib/admin/assistantCert";
import { CERT_ASSISTANT_MESSAGES } from "@/lib/admin/assistantCert";
import { certificationBadgeText, certificationLinkText } from "@/lib/admin/certifications";
import type { CertificationContent } from "@/lib/admin/certifications";
import { NONE_TEXT } from "@/lib/admin/list";
import styles from "./panel.module.css";

type FieldKey = "name" | "icon" | "url";
const FIELDS: Array<{ key: FieldKey; label: string }> = [
  { key: "name", label: "Name" },
  { key: "url", label: "Link" },
  { key: "icon", label: "Badge" },
];

function valueOf(content: CertificationContent, key: FieldKey): string {
  if (key === "name") return content.name.trim() === "" ? NONE_TEXT : content.name;
  if (key === "url") return certificationLinkText(content);
  return certificationBadgeText(content, null);
}

function Buttons(props: { disabled: boolean; approveOff?: boolean; onApprove(): void; onReject(): void }): React.JSX.Element {
  return (
    <div className={styles.assistantActions}>
      <button type="button" className={styles.cardButton} disabled={props.disabled || props.approveOff === true} onClick={props.onApprove}>
        Approve
      </button>
      <button type="button" className={styles.cardButton} disabled={props.disabled} onClick={props.onReject}>
        Reject
      </button>
    </div>
  );
}

function Problem(props: { problems: CertProblems; field: FieldKey }): React.JSX.Element | null {
  const message = props.problems[props.field];
  return message === undefined ? null : <p className={styles.assistantFieldLine}>{`Problem: ${message}`}</p>;
}

export function CertAddCard(props: {
  proposal: CertAddProposal;
  state: "pending" | "added" | "rejected";
  busy: boolean;
  onApprove(): void;
  onReject(): void;
}): React.JSX.Element {
  const { proposal, state, busy, onApprove, onReject } = props;
  const settled = state !== "pending";
  const { content, problems } = proposal;
  const hasProblem = Object.keys(problems).length > 0;
  const title = content.name.trim() === "" ? "Add a certification" : `Add the certification "${content.name}"`;
  return (
    <div role="group" aria-label="Proposed certification" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{title}</p>
      {FIELDS.map((field) => (
        <div key={field.key} role="group" aria-label={field.label} className={styles.assistantCertField}>
          <p className={styles.assistantFieldLine}>{valueOf(content, field.key)}</p>
          <Problem problems={problems} field={field.key} />
        </div>
      ))}
      {proposal.duplicate && (
        <p className={styles.assistantFieldLine}>{`A certification named "${content.name}" is already in the list.`}</p>
      )}
      {settled && <p className={styles.text}>{state === "added" ? "Saved" : "Rejected"}</p>}
      <Buttons disabled={busy || settled} approveOff={hasProblem} onApprove={onApprove} onReject={onReject} />
    </div>
  );
}

const EDIT_STATE_TEXT = { saved: "Saved", rejected: "Rejected", stale: "Out of date" } as const;

export function CertEditCard(props: {
  edit: CertEditProposal;
  state: "pending" | "saved" | "rejected" | "stale";
  busy: boolean;
  onApprove(): void;
  onReject(): void;
}): React.JSX.Element {
  const { edit, state, busy, onApprove, onReject } = props;
  const settled = state !== "pending";
  const hasProblem = Object.keys(edit.problems).length > 0;
  return (
    <div role="group" aria-label="Proposed certification change" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Change to the certification "${edit.before.name}"`}</p>
      {FIELDS.map((field) => {
        const before = valueOf(edit.before, field.key);
        const after = valueOf(edit.after, field.key);
        const changed = edit.before[field.key] !== edit.after[field.key];
        return (
          <div key={field.key} role="group" aria-label={field.label} className={styles.assistantCertField}>
            {changed ? (
              <>
                <p className={styles.assistantFieldLine}>{`Before: ${before}`}</p>
                <p className={styles.assistantFieldLine}>{`After: ${after}`}</p>
                <Problem problems={edit.problems} field={field.key} />
              </>
            ) : (
              <p className={styles.assistantFieldLine}>{`Unchanged: ${before}`}</p>
            )}
          </div>
        );
      })}
      {settled && <p className={styles.text}>{EDIT_STATE_TEXT[state]}</p>}
      <Buttons disabled={busy || settled} approveOff={hasProblem} onApprove={onApprove} onReject={onReject} />
    </div>
  );
}

const DELETE_STATE_TEXT = { deleted: "Deleted", cancelled: "Cancelled", rejected: "Rejected", stale: "Out of date" } as const;

export function CertDeleteCard(props: {
  deletion: CertDeletion;
  state: "pending" | "confirming" | "deleted" | "cancelled" | "rejected" | "stale";
  busy: boolean;
  onApprove(): void;
  onReject(): void;
  onConfirm(): void;
  onCancel(): void;
}): React.JSX.Element {
  const { deletion, state, busy, onApprove, onReject, onConfirm, onCancel } = props;
  const { before } = deletion;
  const settled = state !== "pending" && state !== "confirming";
  const rows = [
    { label: "Link", value: certificationLinkText(before) },
    { label: "Badge", value: certificationBadgeText(before, null) },
  ];
  return (
    <div role="group" aria-label="Proposed certification deletion" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Delete the certification "${before.name}"`}</p>
      <dl className={styles.assistantRows}>
        {rows.map((row) => (
          <div key={row.label} className={styles.assistantRow}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {state === "confirming" && (
        <div role="group" aria-label="Confirm deletion" className={styles.assistantCertConfirm}>
          <p className={styles.assistantFieldLine}>{CERT_ASSISTANT_MESSAGES.confirm(before.name)}</p>
          <div className={styles.assistantActions}>
            <button type="button" className={styles.cardButton} disabled={busy} onClick={onConfirm}>
              Confirm delete
            </button>
            <button type="button" className={styles.cardButton} disabled={busy} onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {settled && <p className={styles.text}>{DELETE_STATE_TEXT[state]}</p>}
      <Buttons disabled={busy || state !== "pending"} onApprove={onApprove} onReject={onReject} />
    </div>
  );
}
