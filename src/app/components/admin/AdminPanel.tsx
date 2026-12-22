"use client";

import { useEffect, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useFormStatus } from "react-dom";
import { signInAction, signOutAction } from "@/app/bright-warm-greenhouse/actions";
import type { PanelState } from "@/lib/admin/access";
import { countsOf, loadImageCount, loadLists, type CountsState, type ImageCount } from "@/lib/admin/counts";
import { listsFromRaw, type ListScreenHooks, type SearchIndex, type SearchItem, type SearchOpenRequest } from "@/lib/admin/search";
import { BAR_MESSAGES } from "@/lib/admin/bottomBar";
import { ADMIN_SECTIONS, DEFAULT_SECTION, type CountedId, type SectionId } from "@/lib/admin/sections";
import type { NotLiveChange } from "@/lib/admin/publishStatus";
import { useTheme } from "../ThemeProvider";
import BottomBarPicker from "./BottomBarPicker";
import { useBottomBar } from "./useBottomBar";
import BlogPostsEditor from "./BlogPostsEditor";
import CertificationsEditor from "./CertificationsEditor";
import ExperienceEditor from "./ExperienceEditor";
import ImageLibrary from "./ImageLibrary";
import KnowledgeBase from "./KnowledgeBase";
import ProfileEditor from "./ProfileEditor";
import ProjectsEditor from "./ProjectsEditor";
import { LeaveGuardProvider, useLeaveGuard } from "./LeaveGuard";
import { Overview } from "./Overview";
import { BottomBar, MenuSheet, SideMenu } from "./PanelNav";
import PublishButton from "./PublishButton";
import { buttonClass, buttonProps } from "./formParts";
import { PublishStatusProvider } from "./PublishStatus";
import SearchBar from "./SearchBar";
import styles from "./panel.module.css";
import ReminderToggle from "./ReminderToggle";
import SubscriptionsSection from "./SubscriptionsSection";
import TaskBoard from "./TaskBoard";
import { loadMyTasks } from "@/lib/admin/loadMyTasks";
import TechStackEditor from "./TechStackEditor";

const submitStyle: React.CSSProperties = {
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
  color: "var(--accent-secondary-ink)",
  margin: 0,
};

function SubmitButton({ label }: { label: string }): React.JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      style={{ ...submitStyle, opacity: pending ? 0.6 : 1 }}
      disabled={pending}
    >
      {label}
    </button>
  );
}

function SignOutForm(): React.JSX.Element {
  const guard = useLeaveGuard();
  const onSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    if (!guard.isDirty()) return;
    const form = event.currentTarget;
    event.preventDefault();
    guard.confirmLeave(() => form.requestSubmit());
  };
  return (
    <form action={signOutAction} onSubmit={onSubmit}>
      <SubmitButton label="Sign out" />
    </form>
  );
}

function OwnerShell(): React.JSX.Element {
  const guard = useLeaveGuard();
  const [selected, setSelected] = useState<SectionId>(DEFAULT_SECTION);
  const [counts, setCounts] = useState<CountsState>({ phase: "loading" });
  const [imageCount, setImageCount] = useState<ImageCount>("loading");
  const imageReported = useRef(false);
  const [searchIndex, setSearchIndex] = useState<SearchIndex>({ phase: "loading" });
  const [openRequest, setOpenRequest] = useState<SearchOpenRequest | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const nonceRef = useRef(0);
  const [noteRequest, setNoteRequest] = useState<{ id: string; nonce: number } | null>(null);
  const [taskRequest, setTaskRequest] = useState<{ id: string; nonce: number } | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const bar = useBottomBar();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [barNotice, setBarNotice] = useState<string | null>(null);
  const pickerOpenRef = useRef(false);
  const readId = useRef(0);
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    readId.current += 1;
    const mine = readId.current;
    void loadLists().then((result) => {
      if (readId.current !== mine) return;
      setCounts({ phase: "ready", counts: countsOf(result), images: "loading" });
      setSearchIndex({ phase: "ready", lists: listsFromRaw(result) });
    });
  }, [selected]);

  useEffect(() => {
    return () => {
      readId.current += 1;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void loadImageCount().then((count) => {
      if (alive && !imageReported.current) setImageCount(count);
    });
    return () => {
      alive = false;
    };
  }, []);

  const onImageCount = (count: number): void => {
    imageReported.current = true;
    setImageCount(count);
  };

  const shownCounts: CountsState =
    counts.phase === "ready" ? { ...counts, images: imageCount } : counts;

  const closeSheet = (): void => {
    setMenuOpen(false);
    menuRef.current?.focus();
  };

  const closePicker = (): void => {
    pickerOpenRef.current = false;
    setPickerOpen(false);
    menuRef.current?.focus();
  };

  const selectSection = (id: SectionId): void => {
    if (id === selected) return;
    guard.confirmLeave(() => {
      setBarNotice(null);
      setOpenRequest(null);
      setNoteRequest(null);
      setTaskRequest(null);
      setSelected(id);
    });
  };

  const pickResult = (item: SearchItem): void => {
    guard.confirmLeave(() => {
      nonceRef.current += 1;
      setOpenRequest({ section: item.section, id: item.id, nonce: nonceRef.current });
      setSelected(item.section);
    });
  };

  const openChange = (change: NotLiveChange): void => {
    if (change.section === "profile") {
      selectSection("profile");
      return;
    }
    pickResult({ section: change.section, sectionLabel: "", id: change.id, title: change.title, status: null });
  };

  const onOpenPost = (slug: string): void => {
    pickResult({ section: "blog-posts", sectionLabel: "", id: slug, title: "", status: null });
  };

  const onOpenNote = (id: string): void => {
    guard.confirmLeave(() => {
      nonceRef.current += 1;
      setNoteRequest({ id, nonce: nonceRef.current });
      setSelected("knowledge-base");
    });
  };

  const onOpenTask = (id: string): void => {
    guard.confirmLeave(() => {
      nonceRef.current += 1;
      setTaskRequest({ id, nonce: nonceRef.current });
      setSelected("tasks");
    });
  };

  const onSearchItems = (section: CountedId, items: SearchItem[]): void => {
    setSearchIndex((previous) =>
      previous.phase === "ready" ? { phase: "ready", lists: { ...previous.lists, [section]: items } } : previous,
    );
  };

  const screenKey = (section: CountedId): string =>
    openRequest?.section === section ? `open-${openRequest.nonce}` : "list";
  const screenProps = (section: CountedId): ListScreenHooks => ({
    openEntryId: openRequest?.section === section ? openRequest.id : null,
    onSearchItems,
  });

  const dark = theme === "dark";

  return (
    <section aria-label="Admin" data-admin-root="true" data-admin-shell="true" className={styles.cmsPanelShell}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>Admin</h1>
        <SearchBar index={searchIndex} onPick={pickResult} shortcutEnabled={!menuOpen && !pickerOpen && !guard.promptOpen} />
        <button
          type="button"
          {...buttonProps("quiet")}
          className={buttonClass("quiet", styles.themeToggle)}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={toggleTheme}
        >
          {dark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
        </button>
        <PublishButton />
      </header>
      <div className={styles.shellBody}>
      <SideMenu
        sections={ADMIN_SECTIONS}
        current={selected}
        counts={shownCounts}
        onSelect={selectSection}
        footer={<SignOutForm />}
      />
      <main className={styles.main}>
        {barNotice !== null && <p role="status">{barNotice}</p>}
        {selected === "overview" && (
          <Overview sections={ADMIN_SECTIONS} counts={shownCounts} onOpen={selectSection} onOpenChange={openChange} loadMyTasks={loadMyTasks} />
        )}
        {selected === "profile" && <ProfileEditor />}
        {selected === "images" && <ImageLibrary onCount={onImageCount} />}
        {selected === "knowledge-base" && <KnowledgeBase key={noteRequest !== null ? `note-${noteRequest.nonce}` : "knowledge-base"} onOpenPost={onOpenPost} onOpenTask={onOpenTask} openNoteId={noteRequest?.id ?? null} />}
        {selected === "tasks" && (
          <>
            <TaskBoard key={taskRequest !== null ? `task-${taskRequest.nonce}` : "tasks"} openTaskId={taskRequest?.id ?? null} onOpenNote={onOpenNote} onOpenPost={onOpenPost} />
            <ReminderToggle />
          </>
        )}
        {selected === "subscriptions" && <SubscriptionsSection />}
        {selected === "experience" && <ExperienceEditor key={screenKey("experience")} {...screenProps("experience")} />}
        {selected === "projects" && <ProjectsEditor key={screenKey("projects")} {...screenProps("projects")} />}
        {selected === "certifications" && <CertificationsEditor key={screenKey("certifications")} {...screenProps("certifications")} />}
        {selected === "tech-stack" && <TechStackEditor key={screenKey("tech-stack")} {...screenProps("tech-stack")} />}
        {selected === "blog-posts" && <BlogPostsEditor key={screenKey("blog-posts")} {...screenProps("blog-posts")} />}
      </main>
      </div>
      <BottomBar
        bar={bar.shown}
        current={selected}
        onSelect={selectSection}
        menuOpen={menuOpen}
        onMenu={() => setMenuOpen(true)}
        menuRef={menuRef}
      />
      {menuOpen && (
        <MenuSheet
          sections={ADMIN_SECTIONS}
          current={selected}
          counts={shownCounts}
          onSelect={(id) => {
            selectSection(id);
            closeSheet();
          }}
          onClose={closeSheet}
          onCustomize={() => {
            setMenuOpen(false);
            setBarNotice(null);
            if (bar.load === "failed") bar.retry();
            pickerOpenRef.current = true;
            setPickerOpen(true);
          }}
          footer={<SignOutForm />}
        />
      )}
      {pickerOpen && (
        <BottomBarPicker
          shown={bar.shown}
          load={bar.load}
          onRetry={bar.retry}
          saving={bar.saving}
          onClose={closePicker}
          onSave={async (sections) => {
            const result = await bar.save(sections);
            if (result.ok) {
              setBarNotice(BAR_MESSAGES.saved);
              if (pickerOpenRef.current) closePicker();
            }
            return result;
          }}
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
    return (
      <LeaveGuardProvider>
        <PublishStatusProvider>
          <OwnerShell />
        </PublishStatusProvider>
      </LeaveGuardProvider>
    );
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
      data-admin-root="true"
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
