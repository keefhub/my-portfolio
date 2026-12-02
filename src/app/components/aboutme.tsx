"use client";

import { MotionConfig, motion } from "framer-motion";
import type { PublicProfile } from "@/lib/publicProfile";

export default function AboutMe({ profile }: { profile: PublicProfile }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <motion.div
          className="text-left wrap-anywhere min-w-0 max-w-[65ch]"
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-50px" }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        >
          <h2 className="text-3xl sm:text-4xl font-bold text-[var(--foreground)] mb-6">
            About Me
          </h2>
          <div className="space-y-4 text-[var(--foreground-soft)] leading-relaxed">
            {profile.about.map((paragraph, i) => (
              <p key={i}>{paragraph}</p>
            ))}
          </div>
        </motion.div>
      </div>
    </MotionConfig>
  );
}
