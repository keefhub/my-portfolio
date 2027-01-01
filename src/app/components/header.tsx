"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useState,
  useRef,
  useMemo,
  useCallback,
  type KeyboardEvent,
} from "react";
import { Menu, X, Sun, Moon } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useTheme } from "./ThemeProvider";

const allSections = [
  "about",
  "experience",
  "projects",
  "certifications",
] as const;

export default function Header({
  showAbout = true,
  showExperience = true,
  showProjects = true,
  showCertifications = true,
}: {
  showAbout?: boolean;
  showExperience?: boolean;
  showProjects?: boolean;
  showCertifications?: boolean;
}) {
  const sections = useMemo(
    () =>
      allSections.filter(
        (id) =>
          (showAbout || id !== "about") &&
          (showExperience || id !== "experience") &&
          (showProjects || id !== "projects") &&
          (showCertifications || id !== "certifications"),
      ),
    [showAbout, showExperience, showProjects, showCertifications],
  );
  const [activeSection, setActiveSection] = useState<string>("");
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const pathname = usePathname();
  const isHome = pathname === "/";
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Detect scroll for glass effect
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // ScrollSpy
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        }
      },
      { rootMargin: "-45% 0px -54% 0px", threshold: 0 },
    );

    sections.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [sections]);

  // Escape to close
  useEffect(() => {
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [isOpen]);

  // Lock body scroll when mobile menu open
  useEffect(() => {
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  const closeMenu = useCallback(() => setIsOpen(false), []);

  const linkBase =
    "relative inline-flex min-h-11 min-w-11 items-center justify-center px-2 py-2 text-sm font-medium transition-colors duration-300";
  const linkActive = "text-[var(--accent-primary)]";
  const linkInactive = "text-[var(--muted)] hover:text-[var(--foreground)]";

  const NavLink = ({
    id,
    mobile = false,
  }: {
    id: string;
    mobile?: boolean;
  }) => {
    const isActive = isHome && activeSection === id;
    const label = id.charAt(0).toUpperCase() + id.slice(1);
    const className = `${linkBase} ${isActive ? linkActive : linkInactive} ${
      mobile ? "min-h-12 w-full justify-start px-4 py-3 text-base" : ""
    }`;
    const pill = isActive && !mobile && (
      <motion.span
        layoutId="active-pill"
        className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-0.5 w-5 rounded-full bg-[var(--accent-primary)]"
        transition={{ type: "spring", stiffness: 400, damping: 30 }}
      />
    );

    // Section links are rendered on the home page only (see the callers).
    return (
      <a
        href={`#${id}`}
        className={className}
        onClick={mobile ? closeMenu : undefined}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
            if (mobile) closeMenu();
          }
        }}
      >
        {label}
        {pill}
      </a>
    );
  };

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-50 transition-all duration-400 ${
          scrolled ? "glass shadow-sm" : "bg-transparent"
        }`}
        role="banner"
      >
        <nav
          className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between"
          role="navigation"
          aria-label="Main navigation"
        >
          {/* Brand */}
          {isHome ? (
            <a
              href="#"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 text-lg font-bold text-[var(--foreground)] hover:opacity-80 transition-opacity shrink-0"
              aria-label="thegoldenpothos — Back to top"
            >
              <span className="text-xl">🌿</span>
              <span className="hidden sm:inline font-heading text-[var(--foreground)]">
                thegoldenpothos
              </span>
              <span className="sm:hidden font-heading text-[var(--foreground)]">tgp</span>
            </a>
          ) : (
            <Link
              href="/"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 text-lg font-bold text-[var(--foreground)] hover:opacity-80 transition-opacity shrink-0"
              aria-label="thegoldenpothos — Back to home"
            >
              <span className="text-xl">🌿</span>
              <span className="hidden sm:inline font-heading text-[var(--foreground)]">
                thegoldenpothos
              </span>
              <span className="sm:hidden font-heading text-[var(--foreground)]">tgp</span>
            </Link>
          )}

          {/* Desktop Nav */}
          <div className="hidden md:flex items-center gap-1">
            {isHome && sections.map((id) => <NavLink key={id} id={id} />)}
            {/* The section anchors exist only on the home page; elsewhere the way back is a visible Home link. */}
            {!isHome && (
              <Link
                href="/"
                className={`${linkBase} text-[var(--muted)] hover:text-[var(--foreground)]`}
              >
                Home
              </Link>
            )}
            {/* Blog link */}
            <Link
              href="/blog"
              className={`${linkBase} text-[var(--muted)] hover:text-[var(--foreground)]`}
            >
              Blog
            </Link>
            <div className="w-px h-5 bg-[var(--border)] mx-3" />
            <button
              onClick={toggleTheme}
              className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 rounded-full hover:bg-[var(--accent-primary-subtle)] transition-colors"
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            >
              <motion.div
                initial={false}
                animate={{ rotate: theme === "dark" ? 180 : 0 }}
                transition={{ duration: 0.4, ease: "easeInOut" }}
              >
                {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
              </motion.div>
            </button>
          </div>

          {/* Mobile toggles */}
          <div className="md:hidden flex items-center gap-1">
            <button
              onClick={toggleTheme}
              className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 rounded-full hover:bg-[var(--accent-primary-subtle)] transition-colors"
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            >
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <button
              ref={buttonRef}
              onClick={() => setIsOpen(!isOpen)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 rounded-lg hover:bg-[var(--accent-primary-subtle)] transition-colors"
              aria-label={
                isOpen ? "Close navigation menu" : "Open navigation menu"
              }
              aria-expanded={isOpen}
              aria-controls="mobile-menu"
            >
              {isOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </nav>
      </header>

      {/* Mobile overlay */}
      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="fixed inset-0 z-40 bg-[var(--foreground)]/30 backdrop-blur-sm md:hidden"
              onClick={closeMenu}
              aria-hidden="true"
            />
            <motion.div
              id="mobile-menu"
              ref={menuRef}
              role="menu"
              aria-label="Mobile navigation"
              initial={{ opacity: 0, y: -16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="fixed top-[3.75rem] inset-x-0 z-50 md:hidden glass rounded-b-2xl shadow-lg p-2"
            >
              <div className="flex flex-col gap-1">
                {isHome &&
                  sections.map((id) => <NavLink key={id} id={id} mobile />)}
                {!isHome && (
                  <Link
                    href="/"
                    className={`${linkBase} min-h-12 w-full justify-start px-4 py-3 text-base text-[var(--muted)] hover:text-[var(--foreground)]`}
                    onClick={closeMenu}
                  >
                    Home
                  </Link>
                )}
                <Link
                  href="/blog"
                  className={`${linkBase} min-h-12 w-full justify-start px-4 py-3 text-base text-[var(--muted)] hover:text-[var(--foreground)]`}
                  onClick={closeMenu}
                >
                  Blog
                </Link>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
