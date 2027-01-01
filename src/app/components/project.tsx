import type { PublicProject } from "@/lib/publicProjects";

const LINK_CLASS =
  "inline-flex items-center gap-1.5 min-h-11 min-w-11 px-4 min-w-0 wrap-anywhere font-medium text-[var(--accent-primary)] border border-[var(--accent-primary)] rounded-[var(--radius-md)] hover:underline";

export default function ProjectCards({
  projects,
}: {
  projects: PublicProject[];
}) {
  if (projects.length === 0) return null;

  return (
    <section className="py-16">
      <h2 className="text-3xl sm:text-4xl font-bold text-center mb-12 text-[var(--foreground)]">
        Projects
      </h2>
      <ul
        aria-label="Project cards"
        className="mx-auto max-w-6xl px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 items-start"
      >
        {projects.map((project, index) => {
          const titleId = `project-title-${index}`;
          return (
            <li
              key={index}
              className="min-w-0 flex flex-col gap-3 p-5 sm:p-6 rounded-[var(--radius-xl)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-md)] transition-[translate,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-lg)]"
            >
              <h3
                id={titleId}
                className="min-w-0 wrap-anywhere text-lg font-semibold leading-snug text-[var(--foreground)]"
              >
                {project.title}
              </h3>
              {project.shortDesc.trim() !== "" && (
                <p className="min-w-0 wrap-anywhere leading-relaxed text-[var(--foreground-soft)]">
                  {project.shortDesc}
                </p>
              )}
              {project.description.length > 0 && (
                <ul className="min-w-0 list-disc pl-5 space-y-1.5 marker:text-[var(--accent-secondary-ink)]">
                  {project.description.map((line, i) => (
                    <li
                      key={i}
                      className="min-w-0 wrap-anywhere leading-relaxed text-[var(--foreground-soft)]"
                    >
                      {line}
                    </li>
                  ))}
                </ul>
              )}
              {project.tech.length > 0 && (
                <ul
                  aria-label="Technologies"
                  className="min-w-0 flex flex-wrap gap-2"
                >
                  {project.tech.map((t, i) => (
                    <li
                      key={i}
                      className="min-w-0 wrap-anywhere font-mono text-xs px-2.5 py-1 rounded-[var(--radius-sm)] text-[var(--accent-primary)] bg-[var(--accent-primary-subtle)]"
                    >
                      {t}
                    </li>
                  ))}
                </ul>
              )}
              {(project.github !== "" || project.demo !== "") && (
                <div className="min-w-0 flex flex-wrap gap-3">
                  {project.github !== "" && (
                    <a
                      href={project.github}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={titleId}
                      className={LINK_CLASS}
                    >
                      GitHub<span aria-hidden="true"> ↗</span>
                    </a>
                  )}
                  {project.demo !== "" && (
                    <a
                      href={project.demo}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={titleId}
                      className={LINK_CLASS}
                    >
                      Live Demo<span aria-hidden="true"> ↗</span>
                    </a>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
