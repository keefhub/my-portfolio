import Image from "next/image";
import type { PublicCertification } from "@/lib/publicCertifications";

const CARD =
  "flex flex-col items-center gap-3 min-h-11 min-w-0 p-4 sm:p-6 text-center rounded-[var(--radius-xl)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]";
const LINK_CARD =
  " group transition-[translate,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-lg)]";
const BADGE = "relative shrink-0 transition-transform duration-300";
const BADGE_LINK = " group-hover:scale-110";

export default function Certifications({
  entries,
}: {
  entries: PublicCertification[];
}) {
  if (entries.length === 0) return null;
  return (
    <section className="py-16">
      <h2 className="text-3xl sm:text-4xl font-bold text-center mb-12 text-[var(--foreground)]">
        Certifications
      </h2>
      <div className="max-w-4xl mx-auto grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6 px-4 sm:px-6">
        {entries.map((cert, index) => {
          const linked = cert.url !== "";
          const body = (
            <>
              {cert.icon !== "" && (
                <div className={BADGE + (linked ? BADGE_LINK : "")}>
                  <Image
                    src={cert.icon}
                    alt={`${cert.name} certification badge`}
                    width={72}
                    height={72}
                    className="h-12 w-12 sm:h-16 sm:w-16 object-contain"
                  />
                </div>
              )}
              <p className="min-w-0 max-w-full wrap-anywhere text-sm font-semibold leading-snug text-[var(--foreground)]">
                {cert.name}
              </p>
              {linked && (
                <span className="min-w-0 max-w-full wrap-anywhere text-sm font-medium text-[var(--accent-primary)] group-hover:underline">
                  View Credential<span aria-hidden="true">{" ↗"}</span>
                </span>
              )}
            </>
          );
          return linked ? (
            <a
              key={index}
              href={cert.url}
              target="_blank"
              rel="noopener noreferrer"
              className={CARD + LINK_CARD}
            >
              {body}
            </a>
          ) : (
            <div key={index} className={CARD}>
              {body}
            </div>
          );
        })}
      </div>
    </section>
  );
}
