import Image from "next/image";
import type { PublicTechCategory } from "@/lib/publicTechStack";

export default function TechStack({
  categories,
}: {
  categories: PublicTechCategory[];
}) {
  if (categories.length === 0) return null;
  return (
    <section className="py-16" id="tech">
      <h2 className="text-3xl sm:text-4xl font-bold text-center text-[var(--foreground)] mb-12">
        Tech Stack
      </h2>
      <ul
        aria-label="Tech stack categories"
        className="mx-auto max-w-6xl px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 items-start"
      >
        {categories.map((section, sectionIndex) => (
          <li
            key={sectionIndex}
            className="min-w-0 flex flex-col gap-4 p-5 sm:p-6 rounded-[var(--radius-xl)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-md)] transition-shadow duration-300 hover:shadow-[var(--shadow-lg)]"
          >
            <h3
              id={`tech-category-${sectionIndex}`}
              className="min-w-0 wrap-anywhere text-lg font-semibold leading-snug text-[var(--foreground)]"
            >
              {section.category}
            </h3>
            <ul
              aria-labelledby={`tech-category-${sectionIndex}`}
              className="flex flex-wrap gap-2"
            >
              {section.tools.map((tool, toolIndex) => (
                <li
                  key={toolIndex}
                  className="inline-flex min-w-0 max-w-full items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary-subtle)]"
                >
                  {tool.icon !== "" && (
                    <Image
                      src={tool.icon}
                      alt={`${tool.name} icon`}
                      width={24}
                      height={24}
                      className="h-6 w-6 shrink-0 object-contain"
                    />
                  )}
                  <p className="min-w-0 wrap-anywhere font-mono text-xs leading-snug text-[var(--foreground)]">
                    {tool.name}
                  </p>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
