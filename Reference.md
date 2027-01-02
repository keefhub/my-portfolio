# my-portfolio — AI Agent Reference

> Deep reference, read on demand. For the always-loaded summary — commands,
> invariants, conventions, skill routing — see [CLAUDE.md](CLAUDE.md).

## Project Identity

| Key           | Value                                                   |
| ------------- | ------------------------------------------------------- |
| **Domain**    | Portfolio / resume site                                 |
| **URL**       | `https://thegoldenpothos.xyz`                           |
| **Framework** | Next.js 16.2.6 (App Router) + React 19                  |
| **Styling**   | Tailwind CSS v4 + CSS custom properties (design tokens) |
| **Animation** | Framer Motion 12.7                                      |
| **Icons**     | lucide-react 0.503                                      |
| **Fonts**     | Geist (sans), Geist Mono, Fraunces (headings), via `next/font` |
| **Content**   | Blog posts saved in the panel (Supabase), rendered by unified/remark/rehype |
| **Deploy**    | Vercel (Git integration; public pages are static kept copies, sign-in, the panel and Publish on the server) |
| **Output**    | `trailingSlash: true`; public pages static (kept copy), no separate export folder |

---

## Architecture

### Route Map

The public routes are static pages kept by Vercel (the landing page reads the published profile). The admin panel, `/api/auth/*` and `/api/admin/*` run on the server.

| URL             | Source                        | Notes                             |
| --------------- | ----------------------------- | --------------------------------- |
| `/`             | `src/app/page.tsx`            | Multi-section scroll landing page |
| `/blog/`        | `src/app/blog/page.tsx`       | Post index                        |
| `/blog/<slug>/` | `src/app/blog/[slug]/page.tsx`| a post address is rendered on its first visit and kept (`generateStaticParams` returns none) |
| `/rss.xml`      | `src/app/rss.xml/route.ts`    | `dynamic = "force-static"`; reads the published posts through src/lib/server/publicPosts.ts; renewed by Publish |
| `/sitemap.xml`  | `src/app/sitemap.ts`          | Next metadata route; reads the published posts through src/lib/server/publicPosts.ts; renewed by Publish |
| `/robots.txt`   | `src/app/robots.ts`           | Next metadata route               |
| `/bright-warm-greenhouse/` | `src/app/bright-warm-greenhouse/page.tsx` | Owner-only admin panel; `noindex`; renders `AdminPanel` |
| `/api/auth/*`   | `src/app/api/auth/[...nextauth]/route.ts` | The Auth.js handlers; dynamic.    |
| `/api/admin/*`  | `src/app/api/admin/**`        | The owner-only JSON routes and the one public published-posts read; dynamic. |
| `/api/admin/publish/` | `src/app/api/admin/publish/route.ts` | Owner-only Publish (POST): owner check, a profile read as reachability probe, then `refreshPublishedSite()` marks every kept read stale (`keptRead`, stale-while-revalidate); dynamic. |

### Landing Page (`/`)

```
page.tsx            ← multi-section scroll, anchor-linked (not routed)
├── Header          ← sticky nav + scrollspy + mobile drawer + theme toggle
├── Hero            ← left-aligned text column and a tilted polaroid photo; reads the published profile
├── AboutMe         ← bio text only from the published profile
├── ExperienceTimeline ← left rail with in-place "Show details", showing the published Experience entries
├── TechStack       ← category cards with a chip for each tool (icon and name), always visible
├── Projects        ← cards that grow with their content, showing the published projects
├── Certifications  ← published certifications as link badges; hidden when there are none
└── Footer          ← published profile's links + back-to-top FAB
```

### Blog (`/blog`)

```
blog/layout.tsx     ← shared blog chrome
├── blog/page.tsx        → BlogIndex → BlogCard   (one featured card, then rows; server components)
└── blog/[slug]/page.tsx → BlogArticle              (server component)
    └── PostBody (blog/PostBody.tsx, hookless; the .prose wrapper, also used by the admin preview)
        ↑ published posts read from the database through src/lib/server/publicPosts.ts
```

### Data Flow

```
User scrolls → IntersectionObserver (ScrollSpy) → Header activeSection state
User clicks nav link → scrollIntoView({ behavior: "smooth" })
Project cards show every text and link at once; there is no per-card state
User toggles theme → ThemeContext → localStorage + data-theme attr on <html>
```

Tasks board columns: `TaskBoard` -> `src/lib/admin/taskColumnsClient.ts` (browser store; name rules shared from `src/lib/admin/taskColumns.ts`) -> `/api/admin/tasks/columns/` (`src/app/api/admin/tasks/columns/route.ts`, owner check first) -> `src/lib/server/taskColumnStore.ts` (SQL in `src/lib/server/taskSql.ts`). The first read sets up the starting columns once.
Tasks: `TaskBoard` -> `src/lib/admin/tasksClient.ts` (browser store; rules shared from `src/lib/admin/tasks.ts`) -> `/api/admin/tasks/` (`src/app/api/admin/tasks/route.ts`, owner check first) -> `src/lib/server/taskStore.ts` -> the `tasks` table. A task is stored with its column and shown in its stored place (the column's position, else creation order); a task is moved by drag and drop, the keyboard or the move controls of the opened task, through `BoardDnd` (`src/app/components/admin/BoardDnd.tsx`, the only file that imports `@dnd-kit`: the context, `SortableCard`, `ColumnItem`), `src/lib/admin/taskMoveClient.ts` (`taskMoveClient`), `/api/admin/tasks/move/`, `src/lib/server/taskMoveStore.ts` (`taskMoveStore`) and the rule `taskMove` shared from `src/lib/admin/taskMove.ts`; a column that holds a task cannot be removed. Deleting: a task is deleted after a confirmation in the panel, for good; the Delete button of an opened task asks first, and deleting a task that is already gone is not an error.
Task tags: `TaskBoard` -> `src/lib/admin/taskTagsClient.ts` (browser store; rules from `src/lib/admin/taskTags.ts`) -> `/api/admin/tasks/tags/` (`src/app/api/admin/tasks/tags/route.ts`, owner check first) -> `src/lib/server/taskTagStore.ts` (SQL in `src/lib/server/taskTagSql.ts`) -> the `task_tags` and `task_tag_links` tables.
Task checklists: `TaskBoard` -> `src/lib/admin/taskChecklistClient.ts` (browser store; rules from `src/lib/admin/taskChecklist.ts`) -> `/api/admin/tasks/checklist/` (`src/app/api/admin/tasks/checklist/route.ts`, owner check first) -> `src/lib/server/taskChecklistStore.ts` (SQL in `src/lib/server/taskChecklistSql.ts`) -> the `task_checklist_items` table.
Task notes: `TaskBoard` -> `src/lib/admin/taskNotesClient.ts` (browser store; rules from `src/lib/admin/taskNotes.ts`, which re-exports the shared Singapore-day helper `src/lib/admin/singaporeDay.ts`) -> `/api/admin/tasks/notes/` (`src/app/api/admin/tasks/notes/route.ts`, owner check first) -> `src/lib/server/taskNoteStore.ts` (SQL in `src/lib/server/taskNoteSql.ts`) -> the `task_notes` table.
Task time: `TaskBoard` -> `src/lib/admin/taskTimeClient.ts` (browser store; rules from `src/lib/admin/taskTime.ts`, which uses the shared Singapore-day helper `src/lib/admin/singaporeDay.ts`) -> `/api/admin/tasks/time/` (`src/app/api/admin/tasks/time/route.ts`, owner check first) -> `src/lib/server/taskTimeStore.ts` (SQL in `src/lib/server/taskTimeSql.ts`) -> the `task_time_entries` and `task_timers` tables.
Task points: `TaskBoard` -> `src/lib/admin/tasksClient.ts` (browser store; the rules `pointsFromText`, `pointsText` and `columnPoints` are in `src/lib/admin/tasks.ts`) -> `/api/admin/tasks/` (`src/app/api/admin/tasks/route.ts`, owner check first; the move answer of `/api/admin/tasks/move/` carries it too) -> `src/lib/server/taskStore.ts` (SQL in `src/lib/server/taskSql.ts`) -> the `points` column of the `tasks` table
Done column: `TaskBoard` -> `src/lib/admin/taskDoneColumnClient.ts` (browser store; the finished texts are `finishedCardText` and `finishedDetailsText` in `src/lib/admin/tasks.ts`) -> `/api/admin/tasks/done-column/` (`src/app/api/admin/tasks/done-column/route.ts`, owner check first) -> `src/lib/server/taskDoneColumnStore.ts` (the Singapore day from `src/lib/server/taskFinish.ts`, which uses the shared helper `src/lib/admin/singaporeDay.ts`; SQL in `src/lib/server/taskSql.ts`) -> the `done_column_id` column of `task_board` and the `finished_on` column of `tasks` (the `finishedOn` key of a task; the task and move services in `src/lib/server/taskStore.ts` and `src/lib/server/taskMoveStore.ts` give and take it when a task enters or leaves the done column). A later slice reads `finishedOn` and `doneColumnId` from there.
Task repeats: `TaskForm` (the Repeats select) and `TaskDetails` (the `Repeats: ` line) -> `TaskBoard` -> `src/lib/admin/taskRepeatsClient.ts` (browser store) -> `/api/admin/tasks/repeats/` (`src/app/api/admin/tasks/repeats/route.ts`, GET only, owner check first) -> `src/lib/server/taskRepeatStore.ts` (SQL in `src/lib/server/taskSql.ts`) -> the `task_repeats` table (`task_id`, `period`, `copied`; stand-in key `task_repeats`). The choice is saved with the task through the optional `repeats` body key of `/api/admin/tasks/` (`taskStore`). The values and `nextDueDate` are in `src/lib/admin/taskRepeat.ts` (`taskRepeat`). The copy is made by `taskMoveStore` in the move's transaction, using the finish day it reuses from `finishDay` (`src/lib/server/taskFinish.ts`), once per task (the `copied` flag).
Task sprints: `SprintPanel` (the selector, the list, the form and the delete confirmation), `TaskForm` (the Sprint select) and `BoardDnd` (the `Sprint: ` card line) -> `TaskBoard` -> `src/lib/admin/taskSprintsClient.ts` (browser store) -> `/api/admin/tasks/sprints/` (`src/app/api/admin/tasks/sprints/route.ts`, owner check first) -> `src/lib/server/taskSprintStore.ts` (SQL in `src/lib/server/taskSql.ts`) -> the `task_sprints` and `task_sprint_links` tables (stand-in keys of the same names); the task is put in a sprint through the optional `sprintId` body key of `/api/admin/tasks/` (`taskStore`); the rules, texts, `tasksInView` and `translateMove` (the move of a shown task turned into a place among all tasks) are in `src/lib/admin/taskSprints.ts` (`taskSprints`); a recurring copy has no membership.
Sprint burndown: `SprintPanel` (the `Burndown` button, shown while a sprint is shown) -> `TaskBoard` (it reads `tasksStore`, `sprintsStore` and `timeStore` again at each press; no route, table or setting of its own) -> `src/lib/admin/taskBurndown.ts` (`buildBurndown`, `burndownToday`, which uses `singaporeDay`, and the texts) -> `BurndownPanel` (the section: the texts and the table of days; it loads the chart with `next/dynamic`) -> `BurndownChart` (the only importer of `recharts`).
Task links: `TaskLinks` (the Links group of an opened task: the list, the picker and the remove confirmation) and `BoardDnd` (the `1 link` card line) -> `TaskBoard` (the `onOpenNote` and `onOpenPost` props, which `AdminPanel` fulfils through its post and note requests and `KnowledgeBase`'s `openNoteId`) -> `src/lib/admin/taskLinksClient.ts` (browser store) -> `/api/admin/tasks/links/` (`src/app/api/admin/tasks/links/route.ts`, owner check first) -> `src/lib/server/taskLinkStore.ts` (SQL in `src/lib/server/taskSql.ts`; titles and choices through `createNoteService` and `createPostService`) -> the `task_links` table (stand-in key of the same name); the rules and texts are in `src/lib/admin/taskLinks.ts` (`taskLinks`); the recurring copy copies the links in `taskRepeatStore`, and a task delete removes them.
Task due labels: `BoardDnd` (the `Overdue` or `Due today` card line, after the due-date line) -> `TaskBoard` (reads the server's clock once in its load, `timeData.now`, through `burndownToday` into the state `dueToday`, and passes each card `dueState(task, doneColumnId, dueToday)`; no request, route, table or setting of its own) -> `src/lib/admin/taskDue.ts` (`dueState`, `dueLabel`: a plain comparison of day texts, finished tasks excluded) -> `src/lib/admin/singaporeDay.ts` (the only place the Singapore day is computed).
Task filters: `TaskFilters` (the `Filters` button, the panel with Tag, Priority, Overdue and Search tasks, the count and `Clear filters`) -> `TaskBoard` (keeps the chosen values in the state `filters`, drops a deleted tag with `effectiveFilters`, narrows the tasks of the shown sprint with `filterTasks`, passes `dueState(task, doneColumnId, dueToday) === "overdue"` for the Overdue filter, and moves through `translateMove(tasks, shownTasks, ...)` so a hidden task keeps its place; no request, route, table or setting of its own) -> `src/lib/admin/taskFilter.ts` (`filterTasks`, `effectiveFilters`, `filtersActive`, `filterCountText`).
My tasks card: `AdminPanel` (imports `loadMyTasks` with the board and passes it to `Overview`) -> `Overview` (shows `MyTasksCard` between the Not live list and the section cards) -> `MyTasksCard` (loads once when it is mounted through the given loader and shows `Loading your tasks`, `Your tasks could not be loaded.`, `Nothing needs you right now` or the three groups with their counts, the first five titles and `and N more`, then `Open Tasks`) <- `TaskBoard` (`loadMyTasks`: starts the tasks and the server's clock together and reads the columns only when a task exists (it never reads the done column and writes nothing), turns the clock into today with `burndownToday` and hands `dueState(task, null, today) === "overdue"` to `summariseMyTasks`) -> `src/lib/admin/taskOverview.ts` (`summariseMyTasks`, `weekEnd` through `shiftDay`, the texts); no request, route, table or setting of its own.
Reminders: AdminPanel renders ReminderToggle below TaskBoard in the Tasks section -> ReminderToggle (reads the settings once through remindersClient, checks the entry only when the browser holds a push subscription, and on a click asks permission, registers /reminder-worker.js with the panel's scope through remindersBrowser, subscribes with the public key and saves) -> the reminders route -> reminderStore (the only reader of VAPID_PUBLIC_KEY) -> the push_subscriptions table; and the daily reminder (the daily route, called by Vercel's scheduler with CRON_SECRET) sends to the held subscriptions through dailyReminderStore and pushSender (the only reader of VAPID_PRIVATE_KEY), once on a Singapore day; it also names the subscriptions renewing in 3 days or today through renewalsDueOf, read by dailyReminderStore from the subscriptions store.

### Key Architectural Decisions

- **Landing page is anchor-scrolled, the blog is routed**: `/` is one page of sections; `/blog` and `/blog/<slug>` are real routes
- **Mixed server/client components**: 8 of 17 are `"use client"`. The landing-page sections are client (animation + state); the blog tree and metadata routes are server components
- **Kept-copy public pages**: public pages read Supabase on the server and Vercel keeps the last good copy (`revalidate = false`); only the owner's Publish (`/api/admin/publish/`, which marks the `keptRead` reads stale, stale-while-revalidate) or a deploy renews it. No middleware, no timer. The blog pages read the published posts through `src/lib/server/publicPosts.ts` (read through `keptRead` and marked stale by Publish with `revalidateTag`); a post address is rendered on its first visit and kept. Public route handlers stay `dynamic = "force-static"`. Only sign-in (`/api/auth/*`) and the panel (`/api/admin/*` and the panel page) are dynamic
- **Content**: content lives only in the database and is refreshed when the owner presses Publish; the repository holds no copy of the profile, experience, tech stack, projects, certifications or posts.
- **`trailingSlash: true`**: Each route is emitted as a directory (`blog/<slug>/`) and the host redirects the unslashed form to the slashed one. Coupled to `vercel.json` and `absoluteUrl()` in `src/lib/site.ts` — change all three together
- **Published-posts pipeline**: posts are saved in the panel, stored in Supabase, and read by `src/lib/server/publicPosts.ts`; the Markdown is rendered on the server and kept until Publish
- **CSS variables for theming**: Light/dark tokens in `:root` / `[data-theme="dark"]`
- **Project cards**: grow with their content; nothing is hidden behind a tap or hover

---

## Frontend / UI

### Component Tree

```
RootLayout
├── inline <script> (FOUC prevention for dark mode)
├── ThemeProvider (Context + localStorage sync)
└── Home (page)
    ├── Skip-to-content link (<a href="#main-content">)
    ├── Header
    │   ├── Brand logo (🌿 thegoldenpothos)
    │   ├── Desktop nav links [About, Experience, Projects, Certifications] (About and Experience each shown only when it has published content), then Blog. Those section links render on the home page only (their anchors exist only there); on the blog pages the same header shows Home (to `/`) and Blog instead, in the desktop bar and the phone drawer
    │   ├── Dark mode toggle button (Sun/Moon icon)
    │   └── Mobile hamburger → AnimatePresence drawer
    ├── Hero
    │   ├── Left-aligned text column, no background orbs
    │   ├── Greeting, Name, Tagline
    │   ├── CTAs ["View My Work" → #projects, "About Me" → #about]
    │   ├── Social links [GitHub, LinkedIn, Email, Resume PDF]
    │   └── Polaroid (tilted, square photo, caption with the name; right from 768 px, below the text on a phone; shown only when a photo is published)
    ├── AboutMe
    │   └── Bio paragraphs, text only, at most 65 characters wide; shown only when there is About text
    ├── ExperienceTimeline
    │   ├── Left rail at every width; each entry shows its year, duration, title, company and description
    │   ├── Entries with detail points have a native button, "Show details" / "Hide details"
    │   └── The button opens the detail points in place, each entry independently, closed on every load
    ├── TechStack
    │   └── Category cards with a chip for each tool (icon and name), always visible; one column on a phone, two from 640 px (hidden when empty)
    ├── Projects
    │   └── Grid of cards that grow with their content (1→2→3 cols), each with its title, short description, description lines, tags and links
    ├── Certifications
    │   └── Badge grid (2 columns on a phone, 3 from 640 px, 4 from 1024 px); each card with a link is the link and shows "View Credential" always visible; hover lift and scale only on devices that can hover
    └── Footer
        ├── Brand + copyright
        ├── Social links
        └── Back-to-top FAB (AnimatePresence, scroll threshold 400px)
```

Admin panel (`/bright-warm-greenhouse/`, separate from the landing page):

```
AdminPanel ("use client", src/app/components/admin/AdminPanel.tsx)
├── loading screen (first render, avoids hydration mismatch)
├── signed-out: "Sign in with Google" form (Auth.js) + failure alert
├── signed-in, not allowed: message, Sign out
└── signed-in, owner: OwnerShell (in AdminPanel.tsx), root section[aria-label="Admin"] with class cmsPanelShell
    (styles in src/app/components/admin/panel.module.css, panel-only): top bar (h1 "Admin", theme toggle,
    Publish), side menu, one <main> content area; the shell reads the five lists through loadLists() (src/lib/admin/counts.ts) and derives both the per-section counts and the search index from it
    └── LeaveGuard (src/app/components/admin/LeaveGuard.tsx): a context provider around the owner shell; every exit
        from an editor with unsaved changes asks "Leave without saving?" (Stay / Leave without saving) in an
        alertdialog, and the browser's own prompt covers reload and closing the tab; state rules in
        src/lib/admin/saveState.ts. It holds one in-memory flag for the panel page (nothing is stored); the
        shell's menu, bottom bar, sheet, Overview cards, search results and Sign out, and the list's Cancel,
        all go through it; the browser's own prompt on reload and close shows while "Unsaved changes" shows
    └── SaveIndicator (src/app/components/admin/SaveIndicator.tsx): "Unsaved changes" / "Saved" beside an editor's
        heading, announced politely
    └── HistoryPanel (src/app/components/admin/HistoryPanel.tsx): opened by the "History" button that ListEditor
        shows above the form of an existing entry when it was given `search`; lists the saves of the open entry
        (UTC time, title, a Draft/Published status for posts, "Current" on the newest) read through
        src/lib/admin/historyClient.ts from GET /api/admin/history/; "Restore" asks inline for a confirmation, then
        POST /api/admin/history/ writes the chosen save back through the normal update and the editor reloads the
        entry and shows "Saved". The server keeps the last 20 saves of each entry and post in the `entry_versions`
        table (created on first use, filled by the write functions of src/lib/server/database.ts and noteDatabase.ts, built in
        src/lib/server/historySql.ts), next to `publish_state`
        `ProfileEditor` also opens it through its History button; it then reads /api/admin/history/profile/
        (the profile's saves, titled by headline), shows "No saved versions yet." when there are none, and a
        restore writes back through the normal profile save; the profile's saves are kept in `entry_versions`
        too (kind `profile`)
        `NotesEditor` also opens it through its History button on an existing note; it then reads
        /api/admin/history/study-notes/ (the note's saves, titled by their title), shows "No earlier saves yet"
        when there are none, and a restore writes back through the normal note save, shows "Save restored", and
        starts the same searching set-up as a save; the note's saves are kept in `entry_versions` too (kind
        `study_notes`)
    └── SearchBar (src/app/components/admin/SearchBar.tsx, styles in searchBar.module.css): the top bar's
        "Search entries" combobox; matches entry titles across every section from the shell's list reads (no new
        request), lists at most 8 results with their section and status, opens with the "/" shortcut, closes with
        Escape, and shows a "Search" button below 768 px; opening a result shows that section with the entry's
        editor open
        src/lib/admin/search.ts: pure matching (case-insensitive substring of the title) and the index types;
        the section editors pass ListEditor two optional props, `search` (reports the section's entries to the
        shell after each load and change) and `openEntryId` (opens that entry's editor once the list has loaded)
    └── SideMenu (src/app/components/admin/PanelNav.tsx, "use client"): nav "Admin sections" listing
        ADMIN_SECTIONS (src/lib/admin/sections.ts), grouped under the headings "Site content" and "Personal"
        (SECTION_GROUPS, groupedSections; each group an h2 plus its own list), with each list section's entry count, current item marked
        aria-current="page", then Sign out
    └── BottomBar and MenuSheet (PanelNav.tsx), below 768 px only: a bottom bar (nav "Main sections") that renders the owner's
        saved list of 1 to 4 sections (default Overview, Profile, Posts, Images), always followed by Menu; the rules and sentences
        of the bar live in `src/lib/admin/bottomBar.ts`; and a "All sections" dialog sheet with every section under the same two headings, its count and Sign out;
        the sheet closes on a choice, Escape or a tap outside, and focus returns to Menu; the sheet's "Customize bottom bar" button opens
        `BottomBarPicker` (BottomBarPicker.tsx, a dialog that edits a copy of the bar and saves with Save), and the hook `useBottomBar`
        (useBottomBar.ts, called once by AdminPanel) supplies the shown bar
    └── Overview (src/app/components/admin/Overview.tsx), the "Overview" menu item and the opening screen: one card
        per section with its count and an "Open <section>" button; when changes are not live it also shows a
        "Not live" list (labelled "Not live changes", items "<Section>: <title>" or "Profile") whose items open
        their editors through the same open request as a search result
        └── MyTasksCard (src/app/components/admin/MyTasksCard.tsx): the My tasks card at the top of the Overview's cards: the three groups, the empty line, the error line and Open Tasks, shown by Overview
        └── AssistantChat (src/app/components/admin/AssistantChat.tsx): the chat below the My tasks card: the instruction box, the proposal card with Approve and Reject; it holds the open conversation (the earlier turns, the open card, a replaced card) and sends the turns with each message through assistantClient.ts; `src/lib/admin/assistantThread.ts` holds the request rules, the 10-turn and 9,000-byte limits and the header codec (`x-assistant-turn`); also AssistantChangeCards.tsx (the change card and the deletion card), assistantEdit.ts and assistantEditApprove.ts; also AssistantListCards.tsx (the add, change and deletion cards of a certification, an Experience entry, a project, a tech stack category or a subscription), assistantLists.ts, assistantListKinds.ts, assistantListSections.ts and assistantListApprove.ts, with one descriptor per section built on assistantSectionKit.ts (assistantSectionExperience.ts, assistantSectionProjects.ts, assistantSectionTechStack.ts, assistantSectionCertifications.ts, assistantSectionSubscriptions.ts with its store in assistantSubscriptionStore.ts) and approved through assistantSectionApprove.ts; imports assistantClient.ts and assistantApprove.ts; also AssistantProfileCard.tsx (the change card of the profile), assistantProfile.ts and assistantProfileApprove.ts; also AssistantPostCards.tsx (the cards of blog posts), assistantPosts.ts and assistantPostApprove.ts; also AssistantNoteCards.tsx (the cards of study notes), assistantNotes.ts and assistantNoteApprove.ts; every card is built from AssistantCardParts.tsx, every approval goes through assistantApproveCore.ts, and the server reads the model reply once through assistantParse.ts, with the steps every reader shares (emoji and typed-in checks, finding the named record, the not-found and nothing-to-change replies) in assistantReader.ts; the which-one and which-section question rules are in `src/lib/admin/assistantQuestion.ts` (`QUESTION_REASONS`, `isQuestionReply`, `resolvePick`, `pickFrom`, `askFamily`), the `ask` reason is part of `MESSAGE_REASONS`, and `assistantStore.ts` has a pick step that resolves the owner's reply to a which-one question with no request to Anthropic; the list fields are read in assistantListFields.ts, a task's state in assistantTaskState.ts and the task reply guards in assistantTaskWire.ts; `src/lib/admin/assistantSuggest.ts` holds the rule for the "Suggested" mark and the wire guard of `suggested`, and also `missingFacts` and the list subjects, `assistantQuestion.ts` holds `missingQuestion` (the question for a missing title, company, start month or category name; `missingFacts` takes an optional list of the keys to check, and a profile change carries `suggested` for the headline and about text the owner did not type and asks for a named name, email, resume link or social link address that was not given), and a post add carries `suggested` for the title, address, date, excerpt, tags and body the owner did not type (and a post change for its excerpt), and a note add carries `suggested` for the title and the text the owner did not type and asks for a course not given (naming the courses the notes use), and a subscription add carries `suggested` for the name wording and a monthly period the owner did not state and asks for a price, currency, renewal day (and a yearly plan's month) not given, and a list section may declare `suggestDefaults` and `askAmong` for this, and a list add carries `suggested` for the description, detail lines, tech names and tool names the owner did not type, and `src/lib/server/assistantTaskSummary.ts` the read of the 30 most recently changed tasks, the column names and the sprint names A note add or change may name a main topic (`mainTopic`), matched on the server against the main topics of the notes it already reads (none or only a sub topic is an `ask` question, several an `ambiguous` one resolved by a reply with no request to Anthropic); a refused placement is marked and cannot be approved, and a note delete of a main topic carries its sub topic count.
    └── PublishButton (src/app/components/admin/PublishButton.tsx), in the top bar: POST /api/admin/publish/ via publishSite() (src/lib/admin/publish.ts); "Publishing…" while it runs,
        then a status or an alert message; one press at a time; under the button sit the two status lines
        (the not-live count and the last Publish time in UTC) from PublishStatus
    └── PublishStatus (src/app/components/admin/PublishStatus.tsx): the provider reads GET /api/admin/publish/status/
        on load, after every successful save, reorder or delete (the window event admin-content-changed) and
        after a successful Publish, and shows the count and the UTC time in a polite live region under Publish;
        the time of the last successful Publish is kept in the `publish_state` table (created on first use,
        written by the Publish route), and the status route compares it with each table's `updated_at`
    └── ImageLibrary (src/app/components/admin/ImageLibrary.tsx), the "Images" menu item: a grid of cards
        (preview, name, size, dimensions measured in the browser, and where the image is used), Copy address,
        inline Confirm delete; a `Drop area` and its `Browse` button upload at once (PNG/JPEG/WebP/SVG, at most
        5 MB, one image at a time, same limits as before); where an image is used comes from
        GET /api/admin/images/?usage=1, answered by src/lib/server/imageUsageStore.ts over the pure
        src/lib/admin/imageUsage.ts (owner-only, read-only, matched by image id, requested after the list so a
        failure never hides it); the side menu and the "All sections" sheet show the image count, read once at
        page load and refreshed by the screen after each of its loads
    └── ProfileEditor (src/app/components/admin/ProfileEditor.tsx), the "Profile" menu item: one form for
        name, headline, about paragraphs, photo (uploaded image or repo path), email, resume link, social links;
        errors beside fields; the form pattern the later editors reuse; it shows the "Saved" / "Unsaved changes"
        indicator in its heading row and reports its state to the leave guard; once a profile is stored it
        autosaves through useAutosave (the same checks and the same request as Save, the form stays open, "Saved"
        is the only signal, a refused or failed autosave does not repeat until the owner types); a profile that
        was never stored is created only by Save, and the public site changes only on Publish
    └── useAutosave (src/app/components/admin/useAutosave.ts, "use client" hook): Autosave timer; waits
        AUTOSAVE_DELAY_MS (src/lib/admin/saveState.ts), two seconds, after the owner's last change, then runs the
        editor's own routine once; cleared by any change, by `cancel()` and by unmount
    └── ExperienceEditor (src/app/components/admin/ExperienceEditor.tsx), the "Experience" menu item: the
        fields for one entry, inside the shared ListEditor<T> (ListEditor.tsx: a table of entries ordered by
        position, one column set per section via `columns`, an Actions cell with a "Drag <entry>" handle (pointer drag,
        mouse and touch, landing line shown while dragging), Edit, Move up/down, Delete and an inline "Confirm
        delete"; every move saves through one optimistic path that restores the order on failure and returns focus; at 768 px and up a fixed-layout table, below it each row is a card, styles in
        entryList.module.css; Add button in a toolbar above the table; one write at a time; it shows the "Saved" / "Unsaved changes" indicator in its heading row and reports its state to the leave guard) with shared form pieces in
        formParts.tsx. Projects, certifications and tech stack reuse ListEditor with their own fields.
        An existing entry or post autosaves through useAutosave: the same checks and the same request as Save, the
        form stays open and the owner's text is untouched, "Saved" is the only signal, a refused or failed autosave
        does not repeat until the owner types, a new entry is created only by Save, and the public site changes
        only on Publish.
        The form holds Title, Company, a "Dates" group (the Start month control, the checkbox "I still work here"
        and the End month control, which is absent while the box is ticked), Description and Details; a line
        "Current wording: ..." shows only when the old year and duration text could not be recognised as months.
        An entry's stored `data` carries `startMonth`, `endMonth` and `current` only when it has a start month; the
        generated `year` and `duration` are written on Save; the recognition of old text lives in
        `experienceEditorFromData` in src/lib/admin/experience.ts.
        └── MonthPicker (src/app/components/admin/MonthPicker.tsx): the month control of an entry, a button that
            opens a 3 by 4 month grid on PickerSurface with PickerHeader for the year; unavailable months are
            `aria-disabled` and say why; keyboard: arrows, Home, End, Page keys, Enter, Escape; today and every
            month are UTC through src/lib/admin/months.ts
    └── ProjectsEditor (src/app/components/admin/ProjectsEditor.tsx), the "Projects" menu item: ListEditor with
        title, short description, paragraphs, tech names, GitHub and demo links; new projects are added last
        (ListEditor's optional emptyText, listLabel and newPosition props)
    └── CertificationsEditor (src/app/components/admin/CertificationsEditor.tsx), the "Certifications" menu
        item: ListEditor (addLabel "Add certification") with name, credential link and badge (uploaded image or
        repo path, via the profile's photoSelection)
    └── TechStackEditor (src/app/components/admin/TechStackEditor.tsx), the "Tech stack" menu item: ListEditor of
        categories (rowDetails lists each item), each with items {name, icon} edited in the form; item moves are
        stored on Save, a confirmed item removal in an edit form saves at once (ListEditor's saveNow)
    └── BlogPostsEditor (src/app/components/admin/BlogPostsEditor.tsx), the "Blog posts" menu item: ListEditor
        (not movable; ordered by date, newest first) over a slug-keyed create-only store; a Visual or Markdown
        body, stored as Markdown, title, excerpt, date, tags, Draft/Published, featured, cover image (uploaded
        or path) and alt text; a taken slug is refused and nothing is overwritten
        └── PostBodyField (src/app/components/admin/PostBodyField.tsx): the Body field with a Visual/Markdown
            switch (only one view mounted); a post opens Visual only when it has no raw HTML and its text written
            back renders the same, otherwise Markdown with a note; the chosen view is kept across Preview and reset
            on every other open; an outside body change (history restore) reloads the editor; a load failure falls
            back to Markdown with a message
            back to Markdown with a message; an "Insert image" button beside the view switch (outside the
            "Formatting" toolbar, in both views, disabled while saving) opens the picker; the stored form is the
            ordinary Markdown image, so nothing public changes
            └── PostImagePicker (src/app/components/admin/PostImagePicker.tsx): a dialog over PickerSurface that
                lists listImages() on every opening and inserts one Markdown image per opening
            └── src/lib/admin/postImages.ts: the pure image-line and placement rules (Markdown view)
            └── PostBodyVisual (src/app/components/admin/PostBodyVisual.tsx): the Milkdown editor (commonmark,
                history) with a formatting toolbar and link form; the only importer of `@milkdown/*`, loaded through
                a dynamic import() only when a post form is opened, so no public page and no other panel screen
                downloads it; not editable while a save is in flight; exposes an `insertImage` handle that adds an
                image paragraph in one transaction
            └── src/lib/admin/postBody.ts: the raw-HTML scan, the render-equality check and the link-address rule
        └── PostPreview (src/app/components/admin/PostPreview.tsx): "Preview" in the post form swaps the fields
            for the body rendered by @/lib/markdown inside PostBody (the same converter the blog uses through
            src/lib/blog/markdown.ts); "Back to form" returns with nothing lost or saved (ListEditor's hideFormActions)
        └── DatePicker (src/app/components/admin/DatePicker.tsx): the Date control of a post, a button that opens
            a calendar; Monday-first six-week grid; keyboard: arrows, Home, End, Page keys, Enter, Escape; today
            and every shown date are UTC through src/lib/admin/calendar.ts; the stored text stays YYYY-MM-DD. A new
            post starts on today's UTC date (newBlogPost in src/lib/admin/blogposts.ts)
            └── PickerSurface (src/app/components/admin/PickerSurface.tsx): the generic popover from 768 px and
                bottom sheet below it, with PickerHeader; no date logic, used by both DatePicker and MonthPicker;
                styles in picker.module.css
    └── KnowledgeBase (src/app/components/admin/KnowledgeBase.tsx), the "Knowledge base" menu item: holds the Notes, Ask and
        Study areas behind a group of three buttons, "Notes" (the default), "Ask" and "Study"; choosing a source in an answer switches to Notes
        and opens that note; above the areas it shows UsageLine (src/app/components/admin/UsageLine.tsx), the usage region with the lines Questions today (UTC), Questions this month (UTC), Study requests today (UTC) and Study requests this month (UTC), read when the section opens and again after each answered or not-covered question; when the counts cannot be read it shows Usage could not be loaded. instead of any figure; the Study button opens StudyPanel (src/app/components/admin/StudyPanel.tsx) behind the same leave guard, and the usage line is read again after each study result through onGenerated
        └── NotesEditor (src/app/components/admin/NotesEditor.tsx), the Notes area: the study notes
            screen, a list grouped by course, an add and edit form with an explicit Save (no autosave) and the leave
            guard, and an inline delete question; a dedicated screen, not ListEditor; styles in notes.module.css; each row shows a status word
            ("Searchable", "Not yet searchable" or "Setting up searching"), a summary line ("N of M notes searchable") and the "Rebuild searching" button
            an existing note's form also has a "History" button that opens the HistoryPanel above it; the open editor shows no searching
            status (the list row does, after Cancel); its openNoteId prop opens that note on mount, as a click on its title would
        └── AskPanel (src/app/components/admin/AskPanel.tsx): the Ask area: a question box, the answer written from the
            notes, its sources (each opens the note in the Notes area), and the plain messages for a failure, a question
            too long and a question the notes do not cover; a chat thread of finished turns (one list item per turn, oldest first), the turn being written shown growing in a region named Reply being written, sources added at the end of each answer, and a New chat button that empties the thread; each finished turn is saved as a chat (ask_chats) until the owner deletes it, and a chat reopened from the Past chats list shows a source that is gone as No longer available; a follow-up in a saved chat sends chatId; a Courses dropdown in the composer at the bottom (a button that opens a filterable multi-select list of the courses the notes use, read when the area opens, with Clear and Done, and the picked courses as chips with a Remove button each); the question box sends on Enter (Shift+Enter for a new line, Enter adds a line on a touch screen); styles in ask.module.css and, in the answer, the line Asked about with the
            picked courses in the order picked, or All courses; the pick is not stored; a source that is a post shows Post: Published or Post: Draft beside its title and opens that post in the Posts section through onOpenPost; it calls onAnswered after an answered or not-covered result so that the usage line is read again
            └── ChatList (src/app/components/admin/ChatList.tsx): the Past chats button in the New chat row and, when open, the list of saved Ask chats in the order the server lists them, each name reopening that chat in the thread and a delete with a confirm step; it uses the chats store that AskPanel builds with createHttpChatsStore (src/lib/admin/chatsClient.ts, chatsClient), which talks to /api/admin/study-notes/chats/; sources whose note or post is gone show No longer available and no button
            └── CoursePicker (src/app/components/admin/CoursePicker.tsx): the Courses group of the Ask form (props groups, picked, onChange, disabled): a trigger button (Courses: All courses, or Courses (N)) that opens a popover with the Filter courses combobox (its text is kept here, cleared on close), the Course options listbox (multi-select options; arrow keys move, Enter toggles, Escape closes), the No course matches line and Clear and Done; the Picked courses chips with a Remove button each stay visible; it holds no request and no store
            └── ChatThread (src/app/components/admin/ChatThread.tsx): the Chat list of finished turns and the turn being written (Reply being written, aria-busy); each answer's Sources list is made of SourceRow items, a button that opens the note or post, or No longer available and no button when the source is gone; it holds no state and no request
            └── useAskChat (src/app/components/admin/useAskChat.ts): the hook that holds the chat (turns, the turn being written, chatId, the shown message, busy and the list refresh key) and its actions (submit, openChat, newChat, resetChat); it builds the ask store and the chats store (createHttpAskStore, createHttpChatsStore), saves each finished turn before the question box is emptied, and exports chatsStore for ChatList
        └── StudyPanel (src/app/components/admin/StudyPanel.tsx): the Study area: a choice of Quiz questions or Flashcards, a Course choice (radio buttons: All courses, then each course the notes use), a Topic field and a Generate button (disabled and reading Generating while a request runs); the set of up to 10 items, each with its prompt, a Show answer button that reveals that item's answer, and its source note, which opens in the Notes area through onOpenNote; the plain messages Choose a course or type a topic., Keep the topic to 200 characters or fewer., Your notes do not cover this., Study material is not set up yet. and Study material could not be generated. Try again in a moment.; nothing is stored and a set is gone after a reload or after leaving Study; a second section with a Summarise button writes a summary of the same course or topic (the Kind choice is ignored) and shows it through SummaryView (src/app/components/admin/SummaryView.tsx): the summary as plain text and a Sources list whose notes open in the Notes area through onOpenNote; its plain messages are Your notes do not cover this., The summary could not be written. Summaries are not set up yet. and The summary could not be written. Try again in a moment.; nothing is stored
    └── TaskBoard (src/app/components/admin/TaskBoard.tsx), the "Tasks" menu item: the columns screen with add, rename and confirm-remove; styles in taskBoard.module.css
        ├── TaskForm (src/app/components/admin/TaskForm.tsx): the New task and Change task form, with the Points field
        ├── TaskModal (src/app/components/admin/TaskModal.tsx): the dialog over a scrim an opened task lives in; rendered by BoardColumn inside the task's own column (a fixed overlay, not a portal); focus is kept inside and goes back to the card; Escape or a press on the scrim closes it only while the task is just being viewed
        ├── TaskDetails (src/app/components/admin/TaskDetails.tsx): the read view of an opened task: a header (column, title, Close), a property bar (priority, due date, points, tags), a main column (description, checklist, notes), a side column (time, links, move) and a footer (Edit task, Edit tags, Delete)
        ├── TaskChecklist (src/app/components/admin/TaskChecklist.tsx): the checklist of an opened task, shown by TaskDetails
        ├── TaskNotes (src/app/components/admin/TaskNotes.tsx): the dated notes of an opened task, shown by TaskDetails
        ├── TaskTime (src/app/components/admin/TaskTime.tsx): the timer, the hand form and the entry list of an opened task, shown by TaskDetails
        ├── BoardDnd (src/app/components/admin/BoardDnd.tsx): the drag-and-drop context with SortableCard and ColumnItem; the only file that imports @dnd-kit
        ├── SprintPanel (src/app/components/admin/SprintPanel.tsx): the sprint panel above the columns: the Show sprint selector, Add sprint and its form, the list of sprints with Delete and its confirmation, and the view note
        ├── BurndownPanel (src/app/components/admin/BurndownPanel.tsx): the Burndown section below the columns: the texts, the table of days and Close burndown
        ├── BurndownChart (src/app/components/admin/BurndownChart.tsx): the line chart; the only file that imports recharts
        ├── TaskLinks (src/app/components/admin/TaskLinks.tsx): the Links group of an opened task: the list of links, the Add link picker and the remove confirmation, shown by TaskDetails
        ├── TaskFilters (src/app/components/admin/TaskFilters.tsx): the Filters button of the toolbar, its panel (Tag, Priority, Overdue, Search tasks), the count and Clear filters, shown by TaskBoard
        ├── TagParts (src/app/components/admin/TagParts.tsx): the chip, the chip group and the tag form
        ├── TagManager (src/app/components/admin/TagManager.tsx): the Manage tags area
        └── TaskTagsEditor (src/app/components/admin/TaskTagsEditor.tsx): the task's tag editor
        ├── ReminderToggle (src/app/components/admin/ReminderToggle.tsx): the Task reminders row below the board: status line, one button, alert line
        ├── remindersClient (src/lib/admin/remindersClient.ts): the browser store of the reminders route (the only fetch of the reminder code)
        ├── remindersBrowser (src/lib/admin/remindersBrowser.ts): the push APIs: support, permission, registration, subscription
        ├── reminders (src/lib/admin/reminders.ts): the texts, the key and body rules and the view helpers
        ├── dailyReminder (src/lib/admin/dailyReminder.ts): the due rule, the notification text and the secret rules of the daily reminder; renewalsDueOf also names the subscriptions renewing in 3 days or today, read by dailyReminderStore from the subscriptions store
```

Styled with inline `var(--token)` values only; the panel code imports `src/lib/admin` (the server modules in
`src/lib/server` are reached only through the API routes), and no public page may import these modules.

### Navigation Flow

```
#hero (default)
  ↓ Scroll / Nav click
#about → #experience → #projects → #certifications
                                     ↓ Footer
              ↺ Scroll-to-top FAB → #hero
```

### User Interactions

| Trigger                       | Action                                              | Feedback                   |
| ----------------------------- | --------------------------------------------------- | -------------------------- |
| Scroll past 20px              | Header gets `glass` + shadow                        | 400ms transition           |
| Click nav link                | Scroll spy updates active pill                      | Spring animation on pill   |
| Click theme toggle            | `localStorage.setItem("theme")` + `data-theme` attr | 180° rotate icon           |
| Hover project card (hover devices only) | Card lifts | 300ms transition |
| Hover certification link (hover devices only) | Card lifts and badge scales up; "View Credential" is always visible | 300ms transition |
| Scroll past 400px             | Back-to-top FAB appears                             | AnimatePresence Fade+Scale |
| Resize < 768px                | Desktop nav → hamburger menu                        | 250ms slide-down drawer    |

---

## Backend / API

**The public pages read Supabase on the server** (the kept copies; the blog through `src/lib/server/publicPosts.ts`); see the
Blog Subsystem section for the blog data layer. The server pieces serve the owner's panel only:

- Sign-in is Auth.js; the owner is the verified Google email in `ADMIN_EMAIL`.
- The owner-only routes under `/api/admin/` check the owner before any database or storage call.
- Content is stored in Supabase PostgreSQL, reached with `postgres`; uploaded images live in Supabase Storage, reached with `fetch`.
- The test run uses stand-ins for Google and for Supabase.
- `DEEPINFRA_API_KEY` is the search service's key (DeepInfra), read in `src/lib/server/embedding.ts` only; in the test run it is `stand-in:` followed by a directory.
- `VAPID_PRIVATE_KEY` is the push key's private half, read in `src/lib/server/pushSender.ts` only; `CRON_SECRET` is the scheduler's secret, read in `src/lib/server/cronAuth.ts` only; in the test run the first is `stand-in:` followed by a directory.
- `ANTHROPIC_API_KEY` is the answer service's key (Anthropic's Claude API), read in `src/lib/server/answer.ts` only; in the test run it is `stand-in:` followed by a directory.

Portfolio data is embedded as TypeScript constants in each component file:

- the projects come from the saved list (`publicProjects.ts`, read by `page.tsx`)
- the Experience entries come from the saved list (`publicExperience.ts`, read by `page.tsx`)
- the tech stack comes from the saved list (`publicTechStack.ts`, read by `page.tsx`)
- the certifications come from the saved list (`publicCertifications.ts`, read by `page.tsx`)
- the social links in `hero.tsx` and `footer.tsx` come from the saved profile (`publicProfile.ts`)

Blog data comes from the published posts saved in the panel, read through `src/lib/server/publicPosts.ts`.

The study notes are served by the owner-only route `/api/admin/study-notes/` (GET, GET?id=, POST, PUT?id=, DELETE?id=;
dynamic; the owner check runs first, before the body or any database call; the list answer carries id, title, course and parentId
only). A note may sit under one main topic through `parent_id` (a sub topic; at most 50 sub topics per main topic, a sub topic's course is always its main topic's, a note that holds sub topics cannot be a sub topic, answered 409 with a problem code; a delete of it needs the confirmed sub topic count and removes its sub topics with it, a different count is 409 `sub-topics-changed`; the rules are in `src/lib/admin/noteTopics.ts`, checked inside the write's transaction); the link is never in a saved version, search, Ask or Publish. Its logic is `src/lib/server/noteStore.ts` (with the SQL in `noteSql.ts`), and the panel reaches it through
`src/lib/admin/notesClient.ts`; no public page reads notes.

A note's saves have their own owner-only route `/api/admin/history/study-notes/` (GET with `?id=`, POST; dynamic; the owner check runs first,
before the query or body is read and before any database call). Its logic is `createNoteHistoryService` in `src/lib/server/historyStore.ts`;
the note write statements record each changed save in `entry_versions` (kind `study_notes`) in the same statement as the note, and a restore
writes back through the normal note save. The screen then sets searching up again from the restored text, as after a save.

Searching has its own owner-only route `/api/admin/study-notes/searching/` (GET answers each note's status; POST with `?id=` sets up
one note, POST without it rebuilds all; dynamic; the owner check runs first). Its logic is `src/lib/server/noteSearchStore.ts`, which cuts a note
along its headings with `src/lib/server/noteParts.ts` and asks DeepInfra for the numbers through `src/lib/server/embedding.ts`; the panel
reaches it through `createHttpSearchStore` in `src/lib/admin/notesClient.ts`. A note's title, text and heading paths are the one data flow to
DeepInfra. The browser saves a note first and asks for the set-up after, so a search failure never costs a note.

Questions have their own owner-only route `/api/admin/study-notes/ask/` (POST only; dynamic; the owner check runs first, before the body is read
or anything is sent). Its logic is `src/lib/server/askStore.ts`: it embeds the question through `src/lib/server/embedding.ts` (the question
side sends a short search instruction in front of the question, notes are embedded without one), reads the matching pieces of searchable
notes with one hybrid statement (words and meaning together; `readNoteMatches` in `src/lib/server/noteDatabase.ts`, the SQL in `src/lib/server/noteSearchSql.ts`), keeps the pieces of at most 5 notes and asks the
answer service, Anthropic's Claude API reached with `fetch` from `src/lib/server/answer.ts`, to write an answer from those pieces alone. The panel
reaches it through the Ask area. The one data flow: the question goes to the search service; the question and the matching pieces (heading path
and text only) go to the answer service; the ask route itself stores and logs nothing; the browser saves each finished turn (answered or not covered, never a failed or cut-off one) through the owner-only route /api/admin/study-notes/chats/ (GET, GET?id=, POST, DELETE?id=; dynamic; owner check first), whose logic is src/lib/server/chatStore.ts (SQL in chatSql.ts): chats and their turns are kept in the ask_chats and ask_chat_turns tables (created by a migration and on first use; a turn is removed with its chat) until the owner deletes them, and are listed in the Past chats list. A follow-up in a saved chat carries chatId instead of turns (both together is a 400, an unknown chat a 404): the route reads the newest ASK_TURN_CAP saved turns of that chat. A follow-up also carries turns (at most ASK_TURN_CAP = 10, each an object with question and answer, checked in src/lib/admin/ask.ts): the 10 most recent earlier turns of the same chat go to the answer service as alternating user and assistant messages before the usual Question and Notes message; the search text is the questions of the last 3 earlier turns plus the follow-up (answers are never searched); a body with stream: true gets a streamed reply (application/x-ndjson, one JSON line per text piece, then one final line), any other body gets the JSON reply. A question may name courses (courses in the body, labels compared as the notes list compares courses; the earlier course key is read as a list of one). askStore.ts then reads the notes list, keeps the ids of the notes of those courses and passes them to readNoteMatches as noteIds, which the statement applies before it ranks and limits; a list whose courses have no notes answers course-empty before the search service is called; the course labels are never sent to either outside service and are never stored; a question with courses reads no post. With no course the blog posts, drafts included, are searched too: before the question is embedded, postSearchStore.ts (readyPostSearch) sets up every post whose stored fingerprint no longer matches its current title and text, cutting it like a note and storing its pieces in the post_search_parts table; readNoteMatches is then called with includePosts, so one statement ranks notes and posts together; a post that cannot be set up makes the whole question unavailable; a post's source carries its slug, title and status (Published or Draft) and no course; a question that names a course reads no post.

Ask from tasks: `readyTaskSearch` in `src/lib/server/taskSearchStore.ts` sets the tasks up at question time (only when no course is picked) through `src/lib/server/taskSearchDatabase.ts` and `src/lib/server/taskSearchText.ts`. The text is the description, checklist items and notes under the title as heading path, at most 32 pieces. `readNoteMatches` is called with `includeTasks` and runs `NOTE_TASK_MATCHES_SQL`. A task source is `{ id, title, kind: "task" }`, shown with the label Task, and `onOpenTask` opens the Tasks section on it (`taskRequest` in `AdminPanel`, `openTaskId` in `TaskBoard`). Study never reads tasks. Nothing about a task is published.

Usage counts have their own owner-only route /api/admin/study-notes/usage/ (GET only; dynamic; the owner check runs first, before any count is read; no-store). The server counts a question when its answer is delivered: askStore.ts awaits recordUse("question") (usageStore.ts) after an answered or not-covered outcome, waiting at most one second for the write and never failing the answer; recordUse accepts the kinds question and study so that a study slice only calls it. The counts are kept in the usage_counts table, one row for each UTC day and kind, created by a migration and by a first-use step of its own in database.ts; the stand-in keeps them in a file next to the stand-in database file. The route returns the four figures and the browser reads them through usageClient.ts. Only a count is kept, never the wording of a question or an answer.

Study material has its own owner-only route /api/admin/study-notes/study/ (POST only; dynamic; the owner check runs first, before the body is read or anything is sent; no-store). Its logic is src/lib/server/studyStore.ts: it reads the notes list and keeps the ids of the chosen course's notes; with a topic it embeds the topic through embedding.ts (the same short search instruction as a question) and reads the matching pieces with readNoteMatches (never posts), with a course and no topic it takes that course's newest searchable notes (readNoteSearchStates, readNoteRecord, splitNote); it keeps at most 5 notes, 12 pieces and 16000 characters and asks studyFromParts in answer.ts to write at most 10 items, each citing a piece number that the store maps back to its note. The reply is read strictly: any reply that is not of the agreed shape is a plain failure and no part of a set is shown. Study requests are counted with recordUse("study") once the reply was read; nothing is stored or logged. The browser reads the reply through studyClient.ts.

Summaries have their own owner-only route /api/admin/study-notes/summary/ (POST only; dynamic; the owner check runs first, before the body is read or anything is sent; no-store). Its logic is src/lib/server/summaryStore.ts, which keeps its own copy of the note choice, the search and the piece budget of studyStore.ts: it reads the notes list and keeps the ids of the chosen course's notes; with a topic it embeds the topic through embedding.ts (the same short search instruction as a question) and reads the matching pieces with readNoteMatches (never posts), with a course and no topic it takes that course's newest searchable notes (readNoteSearchStates, readNoteRecord, splitNote); it keeps at most 5 notes, 12 pieces and 16000 characters and asks summaryFromParts in answer.ts to write one summary that cites the numbers of the pieces it used, which the store maps back to the notes it lists, each once. The reply is read strictly: any reply that is not of the agreed shape, a summary with no sources included, is a plain failure and no part of a summary is shown. Summary requests are counted with recordUse("study") once the reply was read; nothing is stored or logged. The browser reads the reply through summaryClient.ts.

### Subscriptions

The Subscriptions section (menu id `subscriptions`, after Tasks) is `SubscriptionsSection` (`src/app/components/admin/SubscriptionsSection.tsx`), mounted by the panel through its `ADMIN_SECTIONS` row. Data flow: `SubscriptionsSection` -> `subscriptionsClient` (`src/lib/admin/subscriptionsClient.ts`, the browser store) -> the owner-only route `/api/admin/subscriptions/` (GET, POST; the owner check first) -> `subscriptionStore` (`src/lib/server/subscriptionStore.ts`, the service with its own first-use runner) -> the `subscriptions` table through `subscriptionSql` (`src/lib/server/subscriptionSql.ts`), or the stand-in file key `subscriptions` in the test run. The rules (types, currency and period lists, `checkSubscription`, display text, messages) are in `src/lib/admin/subscriptions.ts`, shared by the browser and the server. Nothing about it is published, searched, counted or sent to an outside service.

Subscription tags: `SubscriptionsSection` -> `useSubscriptionTags` -> `subscriptionTagsClient` -> the owner-only route `/api/admin/subscriptions/tags/` -> `subscriptionTagStore` (own first-use step `subscriptionTags`, marker `subscriptionTagsUnreachable`) -> the `subscription_tags` table through `subscriptionTagSql`, or the stand-in key `subscription_tags`. The name rule is `checkTagName` of `src/lib/admin/taskTags.ts` through `checkSubscriptionTagName`. Tags are never published, searched, counted or sent to an outside service. A subscription's tag: `SubscriptionEntry` shows `tagLineText` and hosts `SubscriptionTagChoice`; `useSubscriptionTags.setTag` -> `subscriptionTagsClient.setForSubscription` -> `PATCH` on the tags route -> `subscriptionTagStore.setTag` -> the `subscription_tag_links` table (stand-in key `subscription_tag_links`); `tagOfSubscription` resolves a link to a tag, and a link to a missing tag counts as Untagged. The subscriptions route, store and `SubscriptionsSection`'s list code never read or write a tag. The tag filter: `SubscriptionsSection` holds the filter choice in React state, `effectiveChoice` and `filterSubscriptions` of `subscriptionFilter.ts` give the shown rows, `SubscriptionTagFilter` draws the choices, count line and empty message; the totals read the whole list; nothing is fetched or stored.

Subscription payment: the rules are in `src/lib/admin/subscriptionPayment.ts`; `SubscriptionsSection` -> `useSubscriptionPayments` -> `subscriptionPaymentClient` -> the owner-only route `/api/admin/subscriptions/payment/` -> `subscriptionPaymentStore` -> the `subscription_payments` table (stand-in key `subscription_payments`). `SubscriptionPaymentChoice` is the form's native select and `SubscriptionEntry` shows the `Payment:` line. `SubscriptionsSection` saves the subscription first through its own route and the payment second, only when the choice differs from the stored one; `SpendingArea` reports card changes (`onCardsChange`) so the payments and cards are read again. The subscriptions, tags and cards routes never read or write a payer. The Monthly budget pie and the Yearly spending bars take each subscription's monthly price (a yearly one whole, in its renewal month) off the card or Cash that pays it, through `chargeCents` of `src/lib/admin/subscriptionTotals.ts`, never below zero and only where an amount is recorded; the Subscriptions slice, the monthly totals and the spend pie by tag are unchanged; with no payments loaded the charts draw as before. When the payments cannot be read the charts draw as before and say 'The payments could not be loaded, so nothing is taken off a card or Cash.' The assistant path: To set how a subscription is paid the server also reads the payment links and the spending cards (read only), so a typed payment is matched on the server by `matchPayer` of `src/lib/admin/subscriptionPayment.ts`; the owner's typed payment wording goes to the answer service as part of the typed instruction and no stored card name, id or payment is sent; a card name that matches no single card is one `ask` question built on the server that names the cards of the proposal's currency, Cash and Not set; a card of another currency is a marked row problem and cannot be approved; Approve saves the six values through the subscriptions route and then the payment through the payment route (a failed payment save leaves the subscription saved and says so); a change that names no payment sends no payment request; nothing is published and no saved version is kept. In code: the payment row and `resolve` of `assistantSectionSubscriptions.ts`, `readPayersForAssistant`, the follow-up of `assistantSubscriptionStore.ts` carried by `SectionApprove.followUp`, and the `partial` result shown as the card state "Saved without all its parts". Subscription tags through the assistant: tags and a subscription's tag are proposed and saved through the existing tags route after Approve (a delete after Approve and a confirmation); the server reads the tags and links only to find them and to name the subscriptions that lose a tag, none of it is sent to the answer service, nothing is published and no saved version is kept.

Assistant spending cards: a card is one more list section of the assistant's kit (`src/lib/admin/assistantSectionSpendingCards.ts`), proposed and saved through the existing cards route after Approve (a delete after Approve and a separate confirmation); the server reads the cards, the payment links and the repayments (`readMoneyData`, read only) only to find a card and to name what goes with a deleted one (its monthly amounts, its repayments, the payment links of the subscriptions it pays; the subscriptions are kept), none of it is sent to the answer service; an added card or subscription with no currency named takes SGD, marked "Suggested"; a card's currency is never changed; nothing is published and no saved version is kept.

Assistant friend repayments: a repayment is one more list section of the assistant's kit (`src/lib/admin/assistantSectionSpendingOffsets.ts`, key `spending-offsets`, saved by `offsetApprove` of `assistantMoneyApprove.ts`), proposed and saved through the existing repayments route after Approve (a delete after Approve and a separate confirmation); the server reads the repayments through `readMoneyData` (read only) to find one by its note and to show its old values, the typed card is matched by `matchSource` and the typed month by `monthOfWords`, none of it is sent to the answer service; a month the owner did not name is the current Singapore month, marked "Suggested"; the repayment takes its card's currency (Cash the income's); nothing is published and no saved version is kept.

Assistant subscription questions: `answerFamily` (`src/lib/admin/assistantAnswers.ts`, kind `sub-question`, added to `ASSISTANT_FAMILIES`) answers one of eight read questions (`monthly-total`, `renewals`, `card-month`, `income`, `left-over`, `tags`, `cards`, `repayments`); the model only names the question and copies the typed card and month words, the server reads the data fresh (`readMoneyData`, `readSpendingAmounts`) and writes the answer with the screen's own modules (`monthlyTotals`, `nextRenewal`, `isComingUp`, `buildMonthPie`, `amountText`, `sortTags`); a figure is one per currency and never added or converted, a month with no amount reads "none recorded" and never zero, an answer is a plain message with the reason `answer` (at most 1,500 characters, a longer list ends "and N more."), nothing stored is sent to the answer service, and an answer saves, publishes and changes nothing and has no Approve.

Assistant income and spending: `moneyFamily` (`src/lib/admin/assistantMoney.ts`) proposes setting the monthly income (`income-set`) and recording a card's or Cash's amount for a month (`spend-set`); the server only reads (the income through `readMoneyData`, a month's amounts through `readSpendingAmounts`) and sends no stored figure, card name or id to the answer service; the browser saves an approved change through the existing income and spending routes after Approve (`src/lib/admin/assistantMoneyApprove.ts`); a currency not named is SGD and a month not named is the current Singapore month, each marked "Suggested"; nothing is published and no saved version is kept.

Assistant values in everyday wording: a value may be worked out from the owner's words and is then marked with those words (`Worked out from "<words>"`), which replaces the exact-words rule. Each reply family declares what each field is (`facts`, typed by `FactsOf`), and `readFacts` (`src/lib/admin/assistantWorkedOut.ts`) decides whether a value is copied, worked out, suggested, absent or not understood, with `assistantNumbers.ts`, `assistantDay.ts`, `assistantMonth.ts` and `assistantWordFit.ts` reading the words; `checkDraftedText` (`assistantDraft.ts`) checks figures and links of drafted text and `factQuestion` (`assistantQuestion.ts`) names what was not understood. The model's `from` entries (taken off its reply by `assistantParse.ts`) quote the words; a proposal reply carries `marks` only when something was worked out, and only `AssistantCardParts.tsx` shows them. Nothing is stored and no route, table or setting was added.

Subscription spend pie: `SubscriptionsSection` builds the budget with `buildBudget` of `src/lib/admin/subscriptionBudget.ts` from the subscriptions, `useSubscriptionTags` and `useSubscriptionIncome`; `SubscriptionBudget` writes the text list, the total and the notes and loads `SubscriptionPie` (the second file that imports `recharts`) with `next/dynamic` only when a slice exists; `SLICE_KINDS` and `BUDGET_NOTES` are the registries the Left over slice extends; nothing is fetched or stored.
Monthly budget pie: `SpendingArea` (`src/app/components/admin/SpendingArea.tsx`, mounted by `SubscriptionsSection`, the one owner of `useSpending` and the month and year choices) builds the monthly budget pie with `buildMonthPie` of `src/lib/admin/spendingFigures.ts` (the slice kinds, colours and note texts `SOURCE_KINDS` and `SPENDING_NOTES` live in `src/lib/admin/budgetSlices.ts`, shared with the tag pie; the swatch legends of all three charts are `BudgetSwatchList.tsx`) from the subscriptions, the plain income and `useSpending`'s cards and the pie's year of amounts; `MonthlyBudget` writes the month choice, the list and the notes and loads `MonthlyBudgetPie` (the third file that imports `recharts`) with `next/dynamic` only when a slice exists; nothing is fetched or stored.
Yearly spending bars: `SpendingArea` builds the yearly spending bars with `buildYearBars` of `src/lib/admin/spendingFigures.ts` (reusing `SOURCE_KINDS` and `SPENDING_NOTES` of `budgetSlices.ts`) from the subscriptions, the plain income and `useSpending`'s cards and the chart's year of amounts; `YearlySpending` writes the year choice, the two lists and the notes and loads `YearlySpendingBars` (the fourth file that imports `recharts`) with `next/dynamic` only when something is to be drawn; nothing is fetched or stored.
Subscription pie left over: `buildBudget` of `src/lib/admin/subscriptionBudget.ts` adds the `left-over` entry of `SLICE_KINDS` (label "Left over", drawn last, shares taken of the income) and the `over-income` and `income-unreadable` entries of `BUDGET_NOTES`; it is worked out in the browser, and nothing is fetched or stored.

Income: `SubscriptionsSection` -> `useSubscriptionIncome` -> `subscriptionIncomeClient` -> the owner-only route `/api/admin/subscriptions/income/` -> `subscriptionIncomeStore` (own first-use step `subscriptionIncome`, marker `subscriptionIncomeUnreachable`) -> the `subscription_income` table through `subscriptionIncomeSql`, or the stand-in key `subscription_income`; the rule is `checkIncome` of `src/lib/admin/subscriptionIncome.ts`, run by the form and the server; `SubscriptionIncome` draws the block after the monthly totals and `amountText` of `subscriptions.ts` formats it; it is never published, searched, counted or sent to an outside service.

Change and delete: a stored entry is a `SubscriptionEntry` (the subscription plus its `id`). The browser store gains `change(id, subscription)` and `remove(id)` (a 404 is reported as `SubscriptionGone`, a known 400 as `SubscriptionRejected`), which call the route's `PUT ?id=` and `DELETE ?id=`; each begins with the owner check and the entry-id pattern, then the service's `change` (the add body check, then an `update` of the six columns, or the same replacement in the stand-in list; no row means 404) and `remove` (`delete … where id = $1`). The section shows Edit and Delete on each entry: Edit opens the add form pre-filled, Delete opens an in-place confirmation. No saved version is written and nothing is published.

Monthly totals: `SubscriptionTotals` (`src/app/components/admin/SubscriptionTotals.tsx`) is the block `SubscriptionsSection` renders above its entries from the loaded list through `monthlyTotals` (`src/lib/admin/subscriptionTotals.ts`): one total per currency that has a subscription, in the order SGD, USD, EUR, GBP, MYR, AUD, JPY, a yearly price counted as a twelfth and the sum rounded once, half up, to two decimals. It calls no route and stores nothing.

Next renewal: `subscriptionRenewal` (`src/lib/admin/subscriptionRenewal.ts`: `nextRenewal`, `isComingUp`, `renewalDateText`) and `subscriptionClock` (`src/lib/admin/subscriptionClock.ts`: `readSingaporeToday`) are what `SubscriptionsSection` and `SubscriptionEntry` use for the "Renews D Mon YYYY" line and the "Coming up soon" mark. The mark shows for a renewal today and the 7 days after it; a renewal day a month lacks falls on that month's last day. The clock call goes only to the existing time route; nothing is stored.

Spending cards: `SubscriptionsSection` -> `SpendingArea` -> `useSpending` -> `spendingClient` -> the owner-only route `/api/admin/subscriptions/cards/` -> `spendingStore` (own first-use step `spending`, marker `spendingUnreachable`) -> the `spending_cards` table through `spendingSql`, or the stand-in key `spending_cards`; the rules are `checkCard` and `checkCardRename` of `src/lib/admin/spending.ts` over `checkTagName` with a 60-character limit; `SpendingCards` draws the area with Cash as a constant first row. Monthly amounts: `SubscriptionsSection` -> `SpendingArea` -> `useSpending` (per-year cache) -> `spendingClient` -> the owner-only route `/api/admin/subscriptions/spending/` -> `spendingStore` (`createSpendingAmountService`, the same `spending` first-use step) -> the `spending_amounts` table through `spendingSql`, or the stand-in key `spending_amounts`; the rule is `checkMoneyAmount` of `src/lib/admin/moneyAmount.ts` (also behind `checkIncome`) and `checkSpendingEntry` of `src/lib/admin/spending.ts`; `MonthlySpending` draws the area with Cash first. Cards and amounts are never published, searched, counted or sent to an outside service. Repayments: `SpendingArea` -> `useSpending` -> `spendingClient` -> `/api/admin/subscriptions/spending-offsets/` -> `spendingStore` (`createSpendingOffsetService`) -> the `spending_offsets` table through `spendingSql`, or the stand-in key `spending_offsets`; never published, searched, counted or sent anywhere. The Monthly budget pie and the Yearly spending bars take a card's or Cash's repayments for a month off its recorded amount through `offsetCents` of `src/lib/admin/spendingOffsets.ts`, after the paid subscriptions, never below zero and only where an amount is recorded; `SpendingArea` hands them the held list when it is ready, else none; the bill, the monthly totals and the spend pie by tag are unchanged; with the repayments unreadable the charts draw as before and say "The repayments could not be loaded, so nothing is taken off a card or Cash." (Try again of the Repayments area reads them again); nothing is stored or added.

---

## Blog Subsystem

### Pipeline

```
posts saved in the panel (Supabase table, one record per slug)
  ↓ Publish expires the tag and renews the /blog layout
  ↓ publicPosts.ts: one cached read of the published set  (src/lib/server/publicPosts.ts)
  ↓ pure mapper: published only, tolerant, sorted, reading time  (src/lib/publicPosts.ts)
  ↓ unified pipeline; every table is wrapped in div.table-scroll, a scroll box  (src/lib/blog/markdown.ts)
  →  HTML rendered into BlogArticle, kept until the next Publish
```

### Modules

| File          | Role                                                                       |
| ------------- | -------------------------------------------------------------------------- |
| `src/lib/server/publicPosts.ts` | Server-only. The cached read of the published posts and its refresh. |
| `src/lib/publicPosts.ts` | Pure mapper from stored records to the view type; `readingMinutes`. |
| `src/lib/blog/types.ts`    | `BlogFrontmatter`, `BlogPost`, `BlogPostLite`, `formatDate()`. **Client-safe.** |
| `src/lib/blog/markdown.ts` | `markdownToHtml()` — the unified/remark/rehype pipeline                      |
| `src/lib/blog/rss.ts`      | `generateRssFeed()`                                                         |
| `src/lib/blog/index.ts`    | Barrel. No filesystem access.            |

> **Import rule:** client components import from `@/lib/blog/types` only.

### Behaviors worth knowing

- **`readingTime` is computed** from the body when the post is mapped.
- **A draft** is never public: it is filtered in the SQL, in the mapper and in the tests.
- **A post saved but not published** is not found: both pages read the cached published set, never the live table.
- **`formatDate()` pins `timeZone: "UTC"`.** Without it, HTML and the
  client re-render disagree across timezone boundaries → hydration mismatch.
- **Raw HTML in posts is trusted** and parsed by `rehype-raw` into real elements, because only the owner writes posts.
  If untrusted Markdown is ever rendered, add `rehype-sanitize` after `rehype-raw`.

### List vs. detail

`loadPublishedPosts()` returns every published post with its body in one kept read; the list page uses the card fields only and the post page finds its slug in the same set.

---

## State & Data

### React State (all local, per component)

| Component            | State           | Type                | Purpose                         |
| -------------------- | --------------- | ------------------- | ------------------------------- |
| `Header`             | `activeSection` | `string`            | Current section from ScrollSpy  |
| `Header`             | `isOpen`        | `boolean`           | Mobile menu open/closed         |
| `Header`             | `scrolled`      | `boolean`           | Scroll > 20px (glass effect)    |
| ExperienceTimeline | open entries | per-entry boolean | Which entries show their details |
| `Footer`             | `showFab`       | `boolean`           | Scroll > 400px (FAB visibility) |
| `ThemeProvider`      | `theme`         | `"light" \| "dark"` | Current theme                   |

### Persistence

| Data             | Storage        | Key       |
| ---------------- | -------------- | --------- |
| Theme preference | `localStorage` | `"theme"` |
| Study notes      | Supabase PostgreSQL | `study_notes` table (created by a migration and on first use; the stand-in file keeps them under the key `study_notes`) |
| Study note parts | Supabase PostgreSQL | `study_note_parts` table (created by a migration and by its own first-use step; the stand-in file keeps them under the key `study_note_parts`) |
| Post search parts | Supabase PostgreSQL | `post_search_parts` table (created by a migration and by its own first-use step; the stand-in file keeps them under the key `post_search_parts`) |
| Task search parts | Supabase PostgreSQL | `task_search_parts` table (created by a migration and by its own first-use step; the stand-in file keeps them under the key `task_search_parts`) |
| Usage counts | Supabase PostgreSQL | `usage_counts` table (created by a migration and by its own first-use step; the stand-in keeps the rows in the `.usage.json` file next to the database file) |

### Data Models

```typescript
interface Project {
  title: string;
  shortDesc: string;
  description: string[];
  tech: string[];
  github: string;
  demo: string;
}

interface ExperienceItem {
  year: string;
  title: string;
  company: string;
  duration: string;
  description: string;
  details: string[];
}

interface TechCategory {
  category: string;
  tools: Tool[];
}
interface Tool {
  name: string;
  icon: string;
}

interface PublicCertification {  // src/lib/publicCertifications.ts
  name: string;
  icon: string;
  url: string;
}
```

---

## CSS / Styling Architecture

### Design Tokens (CSS Custom Properties)

| Token Group     | Variables                                                      | Used By                          |
| --------------- | -------------------------------------------------------------- | -------------------------------- |
| **Background**  | `--background`, `--background-alt`                             | Page, sections                   |
| **Foreground**  | `--foreground`, `--foreground-soft`, `--muted`, `--muted-soft` | Text hierarchy                   |
| **Accent Primary** | `--accent-primary`, `--accent-primary-light`, `--accent-primary-subtle` | Links, buttons, active states |
| **Accent Secondary** | `--accent-secondary`, `--accent-secondary-ink`, `--accent-secondary-light`, `--accent-secondary-subtle` | Second accent; gold text uses `-ink` |
| **On accent / wash** | `--on-accent-primary`, `--wash-blush` | Label on a primary fill; blush wash (text on it uses `--foreground`) |
| **Surfaces**    | `--surface`, `--surface-alt`, `--surface-elevated`             | Cards, glass elements            |
| **Borders**     | `--border`, `--border-strong`                                  | Dividers, card borders           |
| **Shadows**     | `--shadow-sm/md/lg`, `--shadow-glow-primary/secondary`                 | Elevation, hover glows           |
| **Polaroid** | `--polaroid-paper`, `--polaroid-ink`, `--shadow-polaroid` | Hero photo frame: paper (stays a light off-white in dark mode), caption ink and shadow |
| **Radii**       | `--radius-sm/md/lg/xl/2xl`                                     | Card and button rounding         |

### Admin scope

The admin panel's tokens are re-declared with their pre-redesign values under `html:has([data-admin-root])` (and `html[data-theme="dark"]:has([data-admin-root])`), so the panel keeps its look.

### Utility Classes (in `globals.css`)

| Class                                                                    | Purpose                                  |
| ------------------------------------------------------------------------ | ---------------------------------------- |
| `.glass`                                                                 | Backdrop blur + translucent surface      |
| `.animate-fade-in-up`, `.animate-fade-in`, `.animate-float`              | Pre-defined keyframe classes             |
| `.stagger-children > *`                                                  | Staggered child animation (up to 8)      |
| `.polaroid` | The tilted paper frame around the hero photo (fixed −3°, paper, ink and shadow from the polaroid tokens) |
| `.section-divider`                                                       | Gradient line separator between sections |
| `.skip-link`                                                             | Accessibility skip-to-content            |
| `.animate-gradient-shift`                                                | Animated background gradient             |

### Keyframe Animations

`fadeInUp`, `fadeInDown`, `fadeIn`, `float`, `pulse-glow`, `shimmer`, `gradient-shift`, `orbit`

---

## Accessibility Features

- Skip-to-content link (`page.tsx`)
- `aria-label` on all interactive elements
- `aria-expanded` on the Experience timeline's native `Show details` button and the mobile menu
- `aria-controls="mobile-menu"` on hamburger
- Keyboard navigation: Enter/Space come from the Experience timeline's native `Show details` button; the project links are plain links in the tab order
- `Esc` closes mobile menu
- `prefers-reduced-motion` media query disables all animations
- `*:focus-visible` global focus ring
- Semantic HTML: `<header>`, `<nav>`, `<main>`, `<footer>`, `<section>`
- `role="banner"`, `role="navigation"`, `role="menu"`, `role="button"`
- Body scroll locked when mobile menu open

---

## Extension Points

### Adding a New Section

1. Create a new component file in `src/app/components/` (e.g., `testimonials.tsx`)
2. Import and mount it in `src/app/page.tsx` within `<main>`, wrapped in a `<section>` with an `id`
3. Add the section `id` to the `sections` array in `header.tsx` for ScrollSpy + nav link
4. If adding data, define the interface locally or in a shared types file (`src/types/`)
5. Follow existing patterns: Framer Motion `whileInView` + `viewport={{ once: true }}` for scroll animations

### Adding a New Project

Open the admin panel's Projects section, add the project there, and press Publish. The landing page shows it when the next visitor arrives (`publicProjects.ts`, read by `page.tsx`).

### Adding a Blog Post

Open the admin panel's Blog posts section, write and save the post (leave "draft" off), and press Publish. The post appears on `/blog/` and at its own address, with no build (`src/lib/server/publicPosts.ts`). A draft stays hidden.

### Adding a New Certification

Add the certification in the panel (Certifications menu) and press Publish. There is no file to edit; upload the badge in the panel, or place a PNG in `public/certs/` and enter its path (for example `/certs/aws.png`).

### Adding a New Tech Stack Category

Add the category in the admin panel's Tech stack section, then press Publish.

### Adding a New Experience Entry

Add the entry in the admin panel's Experience section, then press Publish.

### Adding Dark Mode Enhancements

Update `[data-theme="dark"]` block in `globals.css` to add new token overrides.

### Performance Patterns

- **Image loading**: Use `next/image` with `sizes` attribute + `priority` for above-fold
- **IntersectionObserver**: ScrollSpy uses rootMargin to avoid premature triggers
- **Animation triggers**: `whileInView` + `viewport={{ once: true }}` prevents re-animation
- **Body scroll lock**: Applied only when mobile menu open to prevent background scroll

### Conventions

| Convention         | Standard                                                       |
| ------------------ | -------------------------------------------------------------- |
| File naming        | `kebab-case.tsx` for components                                |
| Exports            | `export default function ComponentName()`                      |
| Client components  | `"use client"` directive at top                                |
| CSS                | Tailwind utility classes + CSS vars for design tokens          |
| Imports path alias | `@/*` → `./src/*`                                              |
| Animations         | Framer Motion `motion.div` + CSS `@keyframes` for simple loops |
| Responsive         | Mobile-first, breakpoints: `sm:640` `md:768` `lg:1024`         |

---

## Content removed from the repository

The repository holds no copy of the content, and the old text can be read from history.

| Content | Commit | What changed |
| --- | --- | --- |
| Profile | 58b1d9f | `hero.tsx`, `aboutme.tsx`, `footer.tsx`, `header.tsx` and `page.tsx` rewritten to read the published profile |
| Experience | 21b2aae | `experienceTimeLine.tsx` rewritten to read the published entries |
| Tech stack | b61ba7b | `techstack.tsx` and `header.tsx` rewritten to read the published tech stack |
| Projects | adda6c3 | `project.tsx` and `header.tsx` rewritten to read the published projects |
| Certifications | b057997 | `certifications.tsx` and `header.tsx` rewritten to read the published certifications |
| Blog posts | 7a142c7 | deleted: the two post files in the post folder and the post loader `src/lib/blog/posts.ts`; the blog pages rewritten to read the published posts |

List a commit's changed files with `git show --stat --format= <commit>` and read an old file with `git show <commit>^:<path>`.

---

## Deployment

```
next build          → public pages are static pages that read the database and are kept by Vercel; panel and sign-in routes dynamic
git push            → Vercel builds (vercel.json: `npm run build`) and deploys
```

`master` is Vercel's production branch (thegoldenpothos.xyz); `develop` is served at
sit.thegoldenpothos.xyz (a domain assigned to that branch). Other branches get preview URLs, which the
admin panel treats as SIT (any host that is neither production nor local, `environmentFor()`).
Sign-in does not work on preview addresses, because Google allows fixed return addresses only.

`next.config.ts`:

```typescript
const nextConfig: NextConfig = {
  trailingSlash: true, // each route is emitted as a directory (blog/<slug>/)
  images: { unoptimized: true },
};
```

`vercel.json` mirrors it with `"trailingSlash": true` and `"cleanUrls": false`,
plus an explicit `application/rss+xml` Content-Type header for `/rss.xml` and the security headers of every
route. Its Content-Security-Policy lets the browser connect to any Supabase project address, because the image
library uploads a file straight from the browser to Supabase Storage (`src/lib/admin/imagesClient.ts`).
`absoluteUrl()` in `src/lib/site.ts` appends the same trailing slash to canonical,
OG, RSS, and sitemap URLs — while deliberately *not* slashing file paths like
`/rss.xml`. These three must stay in agreement.

---

## Known Limitations

| Issue                                          | Impact                                       |
| ---------------------------------------------- | -------------------------------------------- |
| All landing-page sections are `"use client"`   | Larger JS bundle on `/` than the blog routes |
| Images unoptimized (free-plan constraint, CLAUDE.md Invariant 6) | No WebP/AVIF, no responsive srcset           |
| No loading / error boundaries                  | No fallback UI for failures                  |
| No analytics                                   | No visitor insights                          |
| Content lives only in the database | A paused Supabase project cannot be edited or published until it is restored; the site keeps the last published copy |
| No search / filtering on projects or posts     | Fine at current volume, may not scale        |
| No page transitions                            | Hard page jump between sections              |
| No unit-test framework | Playwright specs in `e2e/` run against the built site; `npm run build` is the gate |
| `ThemeProvider` trips `set-state-in-effect`    | `npm run lint` exits 1 on a clean tree       |
