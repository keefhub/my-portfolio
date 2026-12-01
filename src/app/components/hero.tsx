"use client";

import { motion } from "framer-motion";
import {
  ArrowDown,
  Github,
  Linkedin,
  Mail,
  FileText,
  Link as LinkIcon,
} from "lucide-react";
import {
  contactLinks,
  type ContactKind,
  type PublicProfile,
} from "@/lib/publicProfile";

const ICONS = {
  github: Github,
  linkedin: Linkedin,
  mail: Mail,
  file: FileText,
  link: LinkIcon,
} satisfies Record<ContactKind, typeof Github>;

export default function Hero({
  profile,
  hasAbout,
}: {
  profile: PublicProfile;
  hasAbout: boolean;
}) {
  const scrollToAbout = () => {
    document.getElementById("about")?.scrollIntoView({ behavior: "smooth" });
  };

  const socialLinks = contactLinks(profile, true);

  return (
    <section
      id="hero"
      className="relative min-h-screen flex items-center justify-center overflow-hidden"
    >
      {/* Animated background orbs */}
      <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
        <div className="absolute top-1/4 -left-20 w-[500px] h-[500px] bg-[var(--accent-primary)]/8 rounded-full blur-[120px] animate-float" />
        <div
          className="absolute bottom-1/4 -right-20 w-[400px] h-[400px] bg-[var(--accent-secondary)]/8 rounded-full blur-[100px] animate-float"
          style={{ animationDelay: "-3s" }}
        />
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[300px] h-[300px] bg-[var(--accent-primary-light)]/6 rounded-full blur-[80px] animate-float"
          style={{ animationDelay: "-1.5s" }}
        />
      </div>

      {/* Dot pattern overlay */}
      <div
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 30%, var(--accent-primary) 1px, transparent 1px), radial-gradient(circle at 80% 70%, var(--accent-secondary) 1px, transparent 1px)",
          backgroundSize: "60px 60px",
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full min-w-0 max-w-4xl mx-auto px-4 sm:px-6 text-center">
        {/* Greeting */}
        <motion.p
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="text-lg sm:text-xl text-[var(--accent-primary)] font-medium mb-4 tracking-wide"
        >
          👋 Hi there, I&apos;m
        </motion.p>

        {/* Name — gradient text */}
        <motion.h1
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="text-5xl sm:text-6xl md:text-8xl font-extrabold mb-6 leading-[1.05] tracking-tight text-[var(--foreground)] wrap-anywhere"
        >
          {profile.name}
        </motion.h1>

        {/* Tagline */}
        <motion.p
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="text-lg sm:text-xl md:text-2xl text-[var(--muted)] mb-10 max-w-2xl mx-auto leading-relaxed wrap-anywhere"
        >
          {profile.headline}
        </motion.p>

        {/* CTA Buttons */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-wrap items-center justify-center gap-4 mb-14"
        >
          <a
            href="#projects"
            className="group inline-flex items-center gap-2 px-7 py-3.5 bg-[var(--accent-primary)] text-[var(--on-accent-primary)] font-semibold rounded-full transition-all duration-300 hover:shadow-[var(--shadow-glow-primary)] hover:-translate-y-0.5"
          >
            View My Work
            <ArrowDown
              size={18}
              className="transition-transform duration-300 group-hover:translate-y-0.5"
            />
          </a>
          {hasAbout && (
            <a
              href="#about"
              className="inline-flex items-center gap-2 px-7 py-3.5 border-2 border-[var(--border-strong)] text-[var(--foreground)] font-semibold rounded-full hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-all duration-300 hover:-translate-y-0.5"
            >
              About Me
            </a>
          )}
        </motion.div>

        {/* Social links */}
        {socialLinks.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.6,
              delay: 0.65,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="flex items-center justify-center gap-2"
          >
            {socialLinks.map(({ kind, href, label }, i) => {
              const Icon = ICONS[kind];
              return (
                <motion.a
                  key={i}
                  href={href}
                  target={href.startsWith("http") ? "_blank" : undefined}
                  rel={
                    href.startsWith("http") ? "noopener noreferrer" : undefined
                  }
                  className="p-3 text-[var(--muted)] hover:text-[var(--accent-primary)] transition-all duration-300 rounded-full hover:bg-[var(--accent-primary-subtle)] hover:scale-110"
                  aria-label={label}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: 0.75 + i * 0.08, duration: 0.4 }}
                >
                  <Icon size={22} />
                </motion.a>
              );
            })}
          </motion.div>
        )}
      </div>

      {/* Scroll indicator */}
      {hasAbout && (
        <motion.button
          onClick={scrollToAbout}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.2, duration: 0.5 }}
          className="absolute bottom-10 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 cursor-pointer group"
          aria-label="Scroll to About section"
        >
          <span className="text-xs text-[var(--muted-soft)] tracking-widest uppercase">
            Scroll
          </span>
          <motion.span
            animate={{ y: [0, 6, 0] }}
            transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
            className="text-[var(--muted)] group-hover:text-[var(--accent-primary)] transition-colors"
          >
            <ArrowDown size={22} />
          </motion.span>
        </motion.button>
      )}
    </section>
  );
}
