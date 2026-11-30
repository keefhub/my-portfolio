"use client";

import { useEffect, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useFormStatus } from "react-dom";
import { signInAction, signOutAction } from "@/app/bright-warm-greenhouse/actions";
import type { PanelState } from "@/lib/admin/access";
import { loadCounts, type CountsState } from "@/lib/admin/counts";
import { ADMIN_SECTIONS, DEFAULT_SECTION, type SectionId } from "@/lib/admin/sections";
import { useTheme } from "../ThemeProvider";
import BlogPostsEditor from "./BlogPostsEditor";
import CertificationsEditor from "./CertificationsEditor";
import ExperienceEditor from "./ExperienceEditor";
import ImageLibrary from "./ImageLibrary";
import ProfileEditor from "./ProfileEditor";
import ProjectsEditor from "./ProjectsEditor";
import { Overview } from "./Overview";
import { BottomBar, MenuSheet, SideMenu } from "./PanelNav";
import PublishButton from "./PublishButton";
import styles from "./panel.module.css";
import TechStackEditor from "./TechStackEditor";

const buttonStyle: React.CSSProperties = {
  width: "100%",
  minHeight: 44,
  background: "var(--surface-alt)",
  border: "1px solid var(--border-strong)",
  color: "var(--foreground)",
  borderRadius: "var(--radius-md)",
  padding: "0 16px",
  cursor: "pointer",
};

const messageStyle: React.CSSProperties = {
  color: "var(--accent-rose)",
  margin: 0,
};

function SubmitButton({ label }: { label: string }): React.JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      style={{ ...buttonStyle, opacity: pending ? 0.6 : 1 }}
      disabled={pending}
    >
      {label}
    </button>
  );
}

function SignOutForm(): React.JSX.Element {
  return (
    <form action={signOutAction}>
      <SubmitButton label="Sign out" />
    </form>
  );
}

function OwnerShell(): React.JSX.Element {
  const [selected, setSelected] = useState<SectionId>(DEFAULT_SECTION);
  const [counts, setCounts] = useState<CountsState>({ phase: "loading" });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const readId = useRef(0);
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    readId.current += 1;
    const mine = readId.current;
    void loadCounts().then((result) => {
      if (readId.current !== mine) return;
      setCounts({ phase: "ready", counts: result });
    });
  }, [selected]);

  useEffect(() => {
    return () => {
      readId.current += 1;
    };
  }, []);

  const closeSheet = (): void => {
    setMenuOpen(false);
    menuRef.current?.focus();
  };

  const dark = theme === "dark";

  return (
    <section aria-label="Admin" className={styles.cmsPanelShell}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>Admin</h1>
        <button
          type="button"
          className={styles.themeToggle}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={toggleTheme}
        >
          {dark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
        </button>
        <PublishButton />
      </header>
      <SideMenu
        sections={ADMIN_SECTIONS}
        current={selected}
        counts={counts}
        onSelect={setSelected}
        footer={<SignOutForm />}
      />
      <main className={styles.main}>
        {selected === "overview" && (
          <Overview sections={ADMIN_SECTIONS} counts={counts} onOpen={setSelected} />
        )}
        {selected === "profile" && <ProfileEditor />}
        {selected === "images" && <ImageLibrary />}
        {selected === "experience" && <ExperienceEditor />}
        {selected === "projects" && <ProjectsEditor />}
        {selected === "certifications" && <CertificationsEditor />}
        {selected === "tech-stack" && <TechStackEditor />}
        {selected === "blog-posts" && <BlogPostsEditor />}
      </main>
      <BottomBar
        sections={ADMIN_SECTIONS}
        current={selected}
        onSelect={setSelected}
        menuOpen={menuOpen}
        onMenu={() => setMenuOpen(true)}
        menuRef={menuRef}
      />
      {menuOpen && (
        <MenuSheet
          sections={ADMIN_SECTIONS}
          current={selected}
          counts={counts}
          onSelect={(id) => {
            setSelected(id);
            closeSheet();
          }}
          onClose={closeSheet}
          footer={<SignOutForm />}
        />
      )}
    </section>
  );
}

export default function AdminPanel(props: {
  state: PanelState;
  failed: boolean;
}): React.JSX.Element {
  const { state, failed } = props;

  if (state !== "signed-out" && state !== "not-allowed") {
    return <OwnerShell />;
  }

  const body =
    state === "signed-out" ? (
      <>
        <form action={signInAction}>
          <SubmitButton label="Sign in with Google" />
        </form>
        {failed && (
          <p role="alert" style={messageStyle}>
            Sign-in was not completed.
          </p>
        )}
      </>
    ) : (
      <>
        <p role="alert" style={messageStyle}>
          This account is not allowed to use the admin panel.
        </p>
        <SignOutForm />
      </>
    );

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        background: "var(--background)",
      }}
    >
      <section
        aria-label="Admin"
        style={{
          width: "100%",
          maxWidth: "28rem",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-xl)",
          boxShadow: "var(--shadow-md)",
          padding: 24,
          display: "flex",
          flexDirection: "column",
          gap: 16,
          boxSizing: "border-box",
        }}
      >
        <h1 style={{ margin: 0, color: "var(--foreground)" }}>Admin</h1>
        {body}
      </section>
    </main>
  );
}
