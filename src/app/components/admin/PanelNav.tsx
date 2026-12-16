"use client";

import { useEffect, useRef } from "react";
import {
  Award,
  BookOpen,
  Briefcase,
  CreditCard,
  FileText,
  FolderKanban,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  ListChecks,
  Menu as MenuIcon,
  User,
  type LucideIcon,
} from "lucide-react";
import { countLabel, type CountsState } from "@/lib/admin/counts";
import { ADMIN_SECTIONS, groupedSections, hasMenuCount, type AdminSection, type SectionId } from "@/lib/admin/sections";
import styles from "./panel.module.css";

function SectionList(props: {
  sections: readonly AdminSection[];
  current: SectionId;
  counts: CountsState;
  onSelect: (id: SectionId) => void;
  idPrefix: string;
}): React.JSX.Element {
  const { sections, current, counts, onSelect, idPrefix } = props;
  return (
    <nav aria-label="Admin sections">
      {groupedSections(sections).map(({ group, sections: groupSections }) => {
        const headingId = `${idPrefix}group-${group.id}`;
        return (
          <div key={group.id} className={styles.menuGroup}>
            <h2 id={headingId} className={styles.menuGroupHeading}>
              {group.heading}
            </h2>
            <ul className={styles.menuList} aria-labelledby={headingId}>
              {groupSections.map((s) => {
                const isCurrent = s.id === current;
                const countId = `${idPrefix}${s.id}`;
                return (
                  <li key={s.id} className={styles.menuItem}>
                    <button
                      type="button"
                      className={isCurrent ? `${styles.menuButton} ${styles.menuButtonCurrent}` : styles.menuButton}
                      aria-current={isCurrent ? "page" : undefined}
                      aria-describedby={hasMenuCount(s.id) ? countId : undefined}
                      onClick={() => onSelect(s.id)}
                    >
                      {s.label}
                    </button>
                    {hasMenuCount(s.id) && (
                      <span id={countId} className={styles.menuCount}>
                        {countLabel(counts, s.id)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export function SideMenu(props: {
  sections: readonly AdminSection[];
  current: SectionId;
  counts: CountsState;
  onSelect: (id: SectionId) => void;
  footer: React.ReactNode;
}): React.JSX.Element {
  const { sections, current, counts, onSelect, footer } = props;
  return (
    <aside className={styles.side}>
      <SectionList sections={sections} current={current} counts={counts} onSelect={onSelect} idPrefix="count-" />
      {footer}
    </aside>
  );
}

const BAR_ICONS: Record<SectionId, LucideIcon> = {
  overview: LayoutDashboard,
  profile: User,
  "blog-posts": FileText,
  images: ImageIcon,
  experience: Briefcase,
  projects: FolderKanban,
  certifications: Award,
  "tech-stack": Layers,
  "knowledge-base": BookOpen,
  tasks: ListChecks,
  subscriptions: CreditCard,
};

export function BottomBar(props: {
  bar: readonly SectionId[];
  current: SectionId;
  onSelect: (id: SectionId) => void;
  menuOpen: boolean;
  onMenu: () => void;
  menuRef: React.Ref<HTMLButtonElement>;
}): React.JSX.Element {
  const { bar, current, onSelect, menuOpen, onMenu, menuRef } = props;
  return (
    <nav aria-label="Main sections" className={styles.bar}>
      {bar.map((id) => {
        const Icon = BAR_ICONS[id];
        const label = ADMIN_SECTIONS.find((s) => s.id === id)?.label ?? id;
        const isCurrent = id === current;
        return (
          <button
            key={id}
            type="button"
            className={isCurrent ? `${styles.barButton} ${styles.barButtonCurrent}` : styles.barButton}
            aria-current={isCurrent ? "page" : undefined}
            onClick={() => onSelect(id)}
          >
            <Icon size={20} aria-hidden="true" />
            {label}
          </button>
        );
      })}
      <button
        type="button"
        ref={menuRef}
        className={styles.barButton}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={onMenu}
      >
        <MenuIcon size={20} aria-hidden="true" />
        Menu
      </button>
    </nav>
  );
}

export function MenuSheet(props: {
  sections: readonly AdminSection[];
  current: SectionId;
  counts: CountsState;
  onSelect: (id: SectionId) => void;
  onClose: () => void;
  onCustomize: () => void;
  footer: React.ReactNode;
}): React.JSX.Element {
  const { sections, current, counts, onSelect, onClose, onCustomize, footer } = props;
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-label="All sections" className={styles.sheet}>
        <button type="button" ref={closeRef} className={styles.sheetClose} onClick={onClose}>
          Close menu
        </button>
        <SectionList
          sections={sections}
          current={current}
          counts={counts}
          onSelect={onSelect}
          idPrefix="sheet-count-"
        />
        <button type="button" className={styles.sheetClose} onClick={onCustomize}>
          Customize bottom bar
        </button>
        {footer}
      </div>
    </>
  );
}
