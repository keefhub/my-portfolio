"use client";

import { saveLabel } from "@/lib/admin/formWords";
import { useEffect, useRef, useState } from "react";
import { PROFILE_HISTORY_MESSAGES } from "@/lib/admin/history";
import { restoreProfileVersion } from "@/lib/admin/historyClient";
import type { UploadedImage } from "@/lib/admin/images";
import { listImages } from "@/lib/admin/imagesClient";
import {
  PROFILE_MESSAGES,
  checkProfile,
  emptyProfile,
  photoSelection,
  profileFromData,
  type ProfileContent,
  type ProfileErrors,
} from "@/lib/admin/profile";
import { announceContentChange } from "@/lib/admin/publishStatus";
import { sameContent, saveStateOf } from "@/lib/admin/saveState";
import { FieldError, Notice, type NoticeKind, ErrorMessage, fieldProps, groupStyle, inputStyle, labelStyle, legendStyle, listStyle, statusStyle, textareaStyle, buttonProps } from "./formParts";
import HistoryPanel from "./HistoryPanel";
import { useLeaveGuard } from "./LeaveGuard";
import { EditorHeading } from "./SaveIndicator";
import { useAutosave } from "./useAutosave";

const PROFILE_URL = "/api/admin/profile/";
const REQUEST_TIMEOUT_MS = 15000;

type LoadState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; exists: boolean; form: ProfileContent; saved: ProfileContent };

type Message = { kind: NoticeKind; text: string } | null;

const rowStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
  minWidth: 0,
};

const actionStyle: React.CSSProperties = { alignSelf: "flex-start" };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readBody(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.ok) return null;
  try {
    const body: unknown = await response.json();
    return isObject(body) ? body : null;
  } catch {
    return null;
  }
}

export default function ProfileEditor(): React.JSX.Element {
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });
  const [errors, setErrors] = useState<ProfileErrors | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [imagesFailed, setImagesFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const savingRef = useRef(false);
  const mounted = useRef(true);
  const loadRef = useRef<LoadState>({ kind: "loading" });
  const inflightRef = useRef<{ promise: Promise<boolean>; sent: ProfileContent } | null>(null);
  const guard = useLeaveGuard();
  const { reportDirty } = guard;
  const unsaved = load.kind === "ready" && !sameContent(load.saved, load.form);

  useEffect(() => {
    reportDirty(unsaved);
  });

  useEffect(() => {
    loadRef.current = load;
  });

  const canAutosave =
    load.kind === "ready" && load.exists && !sameContent(load.saved, load.form);
  const autosaveWait = useAutosave({
    enabled: canAutosave,
    version: load.kind === "ready" ? load.form : null,
    onDue: () => {
      void runAutosave();
    },
  });

  useEffect(() => {
    return () => reportDirty(false);
  }, [reportDirty]);

  useEffect(() => {
    mounted.current = true;
    async function loadImages(): Promise<{ list: UploadedImage[]; failed: boolean }> {
      try {
        return { list: await listImages(), failed: false };
      } catch {
        return { list: [], failed: true };
      }
    }
    async function initialLoad(): Promise<void> {
      const imagesRequest = loadImages();
      let next: LoadState = { kind: "failed" };
      try {
        const response = await fetch(PROFILE_URL, {
          cache: "no-store",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await readBody(response);
        if (body !== null && "profile" in body) {
          const stored = body.profile;
          if (stored === null) {
            const blank = emptyProfile();
            next = { kind: "ready", exists: false, form: blank, saved: blank };
          } else if (isObject(stored)) {
            const loaded = profileFromData(stored);
            next = { kind: "ready", exists: true, form: loaded, saved: loaded };
          }
        }
      } catch {
        next = { kind: "failed" };
      }
      if (next.kind === "failed") {
        if (!mounted.current) return;
        setLoad(next);
        return;
      }
      const loaded = await imagesRequest;
      if (!mounted.current) return;
      setImages(loaded.list);
      setImagesFailed(loaded.failed);
      setLoad(next);
    }
    void initialLoad();
    return () => {
      mounted.current = false;
    };
  }, []);

  function update(patch: Partial<ProfileContent>): void {
    setLoad((cur) => (cur.kind === "ready" ? { ...cur, form: { ...cur.form, ...patch } } : cur));
  }

  async function runAutosave(): Promise<void> {
    if (savingRef.current) return;
    let waited: { promise: Promise<boolean>; sent: ProfileContent } | null = null;
    while (inflightRef.current !== null) {
      const pending = inflightRef.current;
      const ok = await pending.promise;
      if (!mounted.current) return;
      waited = ok ? null : pending;
      if (inflightRef.current === pending) break;
    }
    if (savingRef.current) return;
    const current = loadRef.current;
    if (current.kind !== "ready" || !current.exists) return;
    const latest = current.form;
    if (sameContent(current.saved, latest)) return;
    if (waited !== null && sameContent(waited.sent, latest)) return;
    const result = checkProfile(latest);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors(null);
    setMessage(null);
    const promise = (async (): Promise<boolean> => {
      try {
        const response = await fetch(PROFILE_URL, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(result.content),
          cache: "no-store",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await readBody(response);
        const stored = body !== null && isObject(body.profile);
        if (stored) announceContentChange();
        return stored;
      } catch {
        return false;
      }
    })();
    const mine = { promise, sent: latest };
    inflightRef.current = mine;
    const ok = await promise;
    if (inflightRef.current === mine) inflightRef.current = null;
    if (!mounted.current) return;
    if (ok) {
      setLoad((cur) =>
        cur.kind === "ready" ? { ...cur, exists: true, saved: latest } : cur,
      );
      setTick((n) => n + 1);
    } else {
      setMessage({ kind: "alert", text: PROFILE_MESSAGES.notSaved });
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (savingRef.current || load.kind !== "ready") return;
    autosaveWait.cancel();
    const { form } = load;
    setErrors(null);
    setMessage(null);
    const result = checkProfile(form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setMessage({ kind: "status", text: PROFILE_MESSAGES.saving });
    try {
      const inflight = inflightRef.current;
      if (inflight !== null) {
        const stored = await inflight.promise;
        if (!mounted.current) return;
        if (stored && sameContent(form, inflight.sent)) {
          setMessage({ kind: "success", text: PROFILE_MESSAGES.saved });
          setTick((n) => n + 1);
          return;
        }
      }
      const response = await fetch(PROFILE_URL, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(result.content),
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = await readBody(response);
      if (body === null || !isObject(body.profile)) throw new Error("save failed");
      announceContentChange();
      const saved = profileFromData(body.profile);
      if (!mounted.current) return;
      setLoad({ kind: "ready", exists: true, form: saved, saved });
      setMessage({ kind: "success", text: PROFILE_MESSAGES.saved });
      setTick((n) => n + 1);
    } catch {
      if (!mounted.current) return;
      setMessage({ kind: "alert", text: PROFILE_MESSAGES.notSaved });
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  async function handleRestore(versionId: string): Promise<boolean> {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setMessage(null);
    setErrors(null);
    autosaveWait.cancel();
    try {
      try {
        await inflightRef.current?.promise;
      } catch {
        // the result of an autosave in flight does not matter here
      }
      if (!mounted.current) return false;
      try {
        await restoreProfileVersion(versionId);
      } catch {
        if (!mounted.current) return false;
        setMessage({ kind: "alert", text: PROFILE_HISTORY_MESSAGES.restoreFailed });
        return false;
      }
      let reloaded: ProfileContent | null = null;
      try {
        const response = await fetch(PROFILE_URL, {
          cache: "no-store",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await readBody(response);
        if (body !== null && isObject(body.profile)) reloaded = profileFromData(body.profile);
      } catch {
        reloaded = null;
      }
      if (!mounted.current) return false;
      setTick((n) => n + 1);
      if (reloaded === null) {
        setMessage({ kind: "alert", text: PROFILE_HISTORY_MESSAGES.reloadFailed });
        return false;
      }
      const next = reloaded;
      setLoad({ kind: "ready", exists: true, form: next, saved: next });
      setMessage({ kind: "success", text: PROFILE_HISTORY_MESSAGES.restored });
      return true;
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  let content: React.JSX.Element;
  if (load.kind === "loading") {
    content = (
      <p role="status" style={statusStyle}>
        {PROFILE_MESSAGES.loading}
      </p>
    );
  } else if (load.kind === "failed") {
    content = (
      <ErrorMessage text={PROFILE_MESSAGES.loadFailed} />
    );
  } else {
    const { form } = load;
    const linkErrors = errors?.socialLinks ?? [];
    const fieldStyle: React.CSSProperties = { ...inputStyle, minWidth: 0 };
    const labelBox: React.CSSProperties = { ...labelStyle, minWidth: 0 };
    const selection = photoSelection(form.photo, images);
    content = (
      <>
        {!load.exists && (
          <p role="status" style={statusStyle}>
            {PROFILE_MESSAGES.noProfile}
          </p>
        )}
        <button
          type="button"
          {...buttonProps("secondary")} style={actionStyle}
          aria-expanded={historyOpen}
          aria-controls="profile-history-panel"
          disabled={saving}
          onClick={() => setHistoryOpen((open) => !open)}
        >
          History
        </button>
        {historyOpen && (
          <div id="profile-history-panel" style={{ minWidth: 0 }}>
            <HistoryPanel
              section="profile"
              entryId="profile"
              refreshKey={tick}
              unsaved={unsaved}
              busy={saving}
              onRestore={handleRestore}
            />
          </div>
        )}
        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}
        >
          <label style={labelBox}>
            Name
            <input
              type="text"
              style={fieldStyle}
              value={form.name}
              disabled={saving}
              onChange={(e) => update({ name: e.target.value })}
              {...fieldProps("profile-name-error", errors?.name)}
            />
          </label>
          <FieldError id="profile-name-error" text={errors?.name} />

          <label style={labelBox}>
            Headline
            <input
              type="text"
              style={fieldStyle}
              value={form.headline}
              disabled={saving}
              onChange={(e) => update({ headline: e.target.value })}
              {...fieldProps("profile-headline-error", errors?.headline)}
            />
          </label>
          <FieldError id="profile-headline-error" text={errors?.headline} />

          <fieldset style={groupStyle}>
            <legend style={legendStyle}>About</legend>
            <ul aria-label="About paragraphs" style={listStyle}>
              {form.about.map((paragraph, i) => (
                <li key={i} style={rowStyle}>
                  <textarea
                    aria-label={`About paragraph ${i + 1}`}
                    style={{ ...textareaStyle, minWidth: 0 }}
                    value={paragraph}
                    disabled={saving}
                    onChange={(e) =>
                      update({ about: form.about.map((p, j) => (j === i ? e.target.value : p)) })
                    }
                  />
                  <button
                    type="button"
                    aria-label={`Remove paragraph ${i + 1}`}
                    {...buttonProps("secondary")} style={actionStyle}
                    disabled={saving}
                    onClick={() => update({ about: form.about.filter((_, j) => j !== i) })}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              {...buttonProps("secondary")} style={actionStyle}
              disabled={saving}
              onClick={() => update({ about: [...form.about, ""] })}
            >
              Add paragraph
            </button>
          </fieldset>

          <fieldset style={groupStyle}>
            <legend style={legendStyle}>Photo</legend>
            {imagesFailed && (
              <ErrorMessage text={PROFILE_MESSAGES.imagesFailed} />
            )}
            <label htmlFor="profile-photo-image" style={labelBox}>
              Uploaded image
            </label>
            <select
              id="profile-photo-image"
              style={fieldStyle}
              value={selection.imageId}
              disabled={saving}
              onChange={(e) => {
                const chosen = images.find((i) => i.id === e.target.value);
                update({ photo: chosen ? chosen.url : "" });
              }}
            >
              <option value="">None</option>
              {images.map((image) => (
                <option key={image.id} value={image.id}>
                  {image.name}
                </option>
              ))}
            </select>
            <label style={labelBox}>
              Photo path
              <input
                type="text"
                style={fieldStyle}
                value={selection.path}
                disabled={saving}
                onChange={(e) => update({ photo: e.target.value })}
              />
            </label>
          </fieldset>

          <label style={labelBox}>
            Email
            <input
              type="text"
              style={fieldStyle}
              value={form.email}
              disabled={saving}
              onChange={(e) => update({ email: e.target.value })}
              {...fieldProps("profile-email-error", errors?.email)}
            />
          </label>
          <FieldError id="profile-email-error" text={errors?.email} />

          <label style={labelBox}>
            Resume link
            <input
              type="text"
              style={fieldStyle}
              value={form.resumeLink}
              disabled={saving}
              onChange={(e) => update({ resumeLink: e.target.value })}
              {...fieldProps("profile-resume-error", errors?.resumeLink)}
            />
          </label>
          <FieldError id="profile-resume-error" text={errors?.resumeLink} />

          <fieldset style={groupStyle}>
            <legend style={legendStyle}>Social links</legend>
            <ul aria-label="Social links" style={listStyle}>
              {form.socialLinks.map((link, i) => (
                <li key={i} style={rowStyle}>
                  <input
                    type="text"
                    aria-label={`Social link ${i + 1} label`}
                    style={fieldStyle}
                    value={link.label}
                    disabled={saving}
                    onChange={(e) =>
                      update({
                        socialLinks: form.socialLinks.map((l, j) =>
                          j === i ? { ...l, label: e.target.value } : l,
                        ),
                      })
                    }
                  />
                  <input
                    type="text"
                    aria-label={`Social link ${i + 1} address`}
                    style={fieldStyle}
                    value={link.url}
                    disabled={saving}
                    onChange={(e) =>
                      update({
                        socialLinks: form.socialLinks.map((l, j) =>
                          j === i ? { ...l, url: e.target.value } : l,
                        ),
                      })
                    }
                    {...fieldProps(`profile-link-${i}-error`, linkErrors[i])}
                  />
                  <FieldError id={`profile-link-${i}-error`} text={linkErrors[i]} />
                  <button
                    type="button"
                    aria-label={`Remove social link ${i + 1}`}
                    {...buttonProps("secondary")} style={actionStyle}
                    disabled={saving}
                    onClick={() =>
                      update({ socialLinks: form.socialLinks.filter((_, j) => j !== i) })
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              {...buttonProps("secondary")} style={actionStyle}
              disabled={saving}
              onClick={() => update({ socialLinks: [...form.socialLinks, { label: "", url: "" }] })}
            >
              Add social link
            </button>
          </fieldset>

          <button type="submit" {...buttonProps("secondary")} style={actionStyle} disabled={saving}>
            {saveLabel("profile")}
          </button>
          {message && <Notice kind={message.kind} text={message.text} />}
        </form>
      </>
    );
  }

  return (
    <section
      aria-label="Profile editor"
      style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}
    >
      <EditorHeading
        heading="Profile"
        state={load.kind === "ready" ? saveStateOf(load.saved, load.form) : null}
      />
      {content}
    </section>
  );
}
