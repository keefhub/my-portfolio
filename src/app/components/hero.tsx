"use client";

import { MotionConfig, motion } from "framer-motion";
import Image from "next/image";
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

function Polaroid({ profile }: { profile: PublicProfile }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="w-[78%] mx-auto md:w-full md:max-w-[25rem] md:ml-auto md:mr-0"
    >
      <figure className="polaroid m-0">
        <div className="relative aspect-square overflow-hidden">
          <Image
            src={profile.photo}
            alt={"Portrait of " + profile.name}
            fill
            sizes="(max-width: 768px) 78vw, 400px"
            className="object-cover"
            priority
          />
        </div>
        <figcaption className="font-heading font-semibold text-[1.125rem] md:text-[1.25rem] text-[var(--polaroid-ink)] text-left wrap-anywhere min-w-0 pt-4 pb-5">
          {profile.name}
        </figcaption>
      </figure>
    </motion.div>
  );
}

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
  const hasPhoto = profile.photo !== "";

  return (
    <MotionConfig reducedMotion="user">
      <section
        id="hero"
        className="relative overflow-x-clip pt-28 pb-16 md:min-h-[85svh] flex flex-col justify-center"
      >
        <div className="relative z-10 w-full min-w-0 max-w-6xl mx-auto px-4 sm:px-6 md:px-8">
          <div
            className={
              hasPhoto
                ? "grid grid-cols-1 gap-12 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:gap-16 md:items-center"
                : "grid grid-cols-1"
            }
          >
            <div
              className={`min-w-0 text-left ${hasPhoto ? "" : "max-w-3xl"}`}
            >
              <motion.p
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.6,
                  delay: 0.1,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="text-lg sm:text-xl text-[var(--accent-primary)] font-medium mb-4 tracking-wide"
              >
                👋 Hi there, I&apos;m
              </motion.p>

              <motion.h1
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.6,
                  delay: 0.2,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="text-[clamp(2.5rem,11vw,6rem)] font-extrabold mb-6 pb-[0.12em] leading-[1.05] tracking-tight text-balance text-[var(--foreground)] wrap-anywhere"
              >
                {profile.name}
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.6,
                  delay: 0.35,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="text-lg sm:text-xl md:text-2xl text-[var(--muted)] mb-10 max-w-[42rem] leading-relaxed wrap-anywhere"
              >
                {profile.headline}
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.6,
                  delay: 0.5,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="flex flex-wrap gap-4 mb-14"
              >
                <a
                  href="#projects"
                  className="group inline-flex items-center gap-2 min-h-12 px-7 bg-[var(--accent-primary)] text-[var(--on-accent-primary)] font-semibold rounded-full transition-all duration-300 hover:shadow-[var(--shadow-glow-primary)] hover:-translate-y-0.5"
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
                    className="inline-flex items-center min-h-12 px-7 border-2 border-[var(--border-strong)] text-[var(--foreground)] font-semibold rounded-full hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors duration-300"
                  >
                    About Me
                  </a>
                )}
              </motion.div>

              {socialLinks.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.6,
                    delay: 0.65,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  {socialLinks.map(({ kind, href, label }, i) => {
                    const Icon = ICONS[kind];
                    return (
                      <a
                        key={i}
                        href={href}
                        target={href.startsWith("http") ? "_blank" : undefined}
                        rel={
                          href.startsWith("http")
                            ? "noopener noreferrer"
                            : undefined
                        }
                        className="inline-flex items-center justify-center min-h-11 min-w-11 text-[var(--muted)] hover:text-[var(--accent-primary)] transition-colors duration-300 rounded-full hover:bg-[var(--accent-primary-subtle)]"
                        aria-label={label}
                      >
                        <motion.span
                          className="inline-flex"
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: 0.75 + i * 0.08, duration: 0.4 }}
                        >
                          <Icon size={22} />
                        </motion.span>
                      </a>
                    );
                  })}
                </motion.div>
              )}
            </div>

            {hasPhoto && <Polaroid profile={profile} />}
          </div>

          {hasAbout && (
            <div className="mt-12 flex justify-center">
              <motion.button
                onClick={scrollToAbout}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 1.2, duration: 0.5 }}
                className="flex flex-col items-center gap-2 min-h-11 min-w-11 cursor-pointer group"
                aria-label="Scroll to About section"
              >
                <span className="text-xs text-[var(--muted-soft)] tracking-widest uppercase">
                  Scroll
                </span>
                <motion.span
                  animate={{ y: [0, 6, 0] }}
                  transition={{
                    repeat: Infinity,
                    duration: 2,
                    ease: "easeInOut",
                  }}
                  className="text-[var(--muted)] group-hover:text-[var(--accent-primary)] transition-colors"
                >
                  <ArrowDown size={22} />
                </motion.span>
              </motion.button>
            </div>
          )}
        </div>
      </section>
    </MotionConfig>
  );
}
