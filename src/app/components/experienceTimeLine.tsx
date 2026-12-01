"use client";

import { useId, useState } from "react";
import type { PublicExperienceEntry } from "@/lib/publicExperience";

function Entry({ item }: { item: PublicExperienceEntry }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const panelId = useId();
  const hasDetails = item.details.length > 0;

  return (
    <li className="relative pb-10 last:pb-0 min-w-0">
      <span
        aria-hidden="true"
        className="absolute h-3 w-3 rounded-full bg-[var(--accent-primary)] ring-4 ring-[var(--background)] left-[-31px] top-[4px]"
      />
      {(item.year !== "" || item.duration !== "") && (
        <p className="text-sm flex flex-wrap gap-x-3 gap-y-1 min-w-0 wrap-anywhere">
          {item.year !== "" && (
            <span className="font-mono font-semibold text-[var(--accent-secondary-ink)] min-w-0 wrap-anywhere">
              {item.year}
            </span>
          )}
          {item.duration !== "" && (
            <span className="font-mono text-[var(--muted)] min-w-0 wrap-anywhere">
              {item.duration}
            </span>
          )}
        </p>
      )}
      <h3
        id={titleId}
        className="mt-1 text-lg sm:text-xl font-semibold leading-snug text-[var(--foreground)] wrap-anywhere"
      >
        {item.title}
      </h3>
      {item.company !== "" && (
        <p className="mt-1 font-medium text-[var(--accent-primary)] wrap-anywhere">
          {item.company}
        </p>
      )}
      {item.description !== "" && (
        <p className="mt-2 leading-relaxed text-[var(--foreground-soft)] wrap-anywhere">
          {item.description}
        </p>
      )}
      {hasDetails && (
        <>
          <button
            type="button"
            aria-expanded={open ? "true" : "false"}
            aria-controls={panelId}
            aria-describedby={titleId}
            onClick={() => setOpen((v) => !v)}
            className="mt-2 inline-flex items-center gap-2 min-h-11 min-w-11 font-medium text-[var(--accent-primary)] hover:underline"
          >
            {open ? "Hide details" : "Show details"}
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ overflow: "visible" }}
              className={`shrink-0 ${open ? "rotate-180" : ""}`}
            >
              <path d="M3 6l5 5 5-5" />
            </svg>
          </button>
          <div id={panelId} hidden={!open}>
            <ul className="mt-2 list-disc pl-5 space-y-2">
              {item.details.map((d, i) => (
                <li
                  key={i}
                  className="leading-relaxed text-[var(--foreground-soft)] wrap-anywhere"
                >
                  {d}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </li>
  );
}

export default function ExperienceTimeline({
  entries,
}: {
  entries: PublicExperienceEntry[];
}) {
  if (entries.length === 0) return null;

  return (
    <div className="pb-8">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 md:px-8">
        <h2 className="text-3xl sm:text-4xl font-bold mb-10 text-left text-[var(--foreground)]">
          Experience
        </h2>
        <ol
          aria-label="Experience timeline"
          className="max-w-3xl ml-1.5 pl-6 border-l-2 border-solid border-[var(--accent-primary)]"
        >
          {entries.map((item, i) => (
            <Entry key={i} item={item} />
          ))}
        </ol>
      </div>
    </div>
  );
}
