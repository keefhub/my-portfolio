# CLAUDE.md

Personal portfolio + blog for Keith Lim — `https://thegoldenpothos.xyz`.

Next.js 16.2.6 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS v4 ·
Framer Motion · public pages are static pages that read Supabase on the server and keep the last good copy until the owner publishes; only sign-in (Auth.js, `next-auth` v5) and the admin panel run on the server · served by Vercel · the panel's content lives in Supabase PostgreSQL, reached with `postgres` · uploaded images live in Supabase Storage, reached with `fetch`.

Import alias: `@/*` → `./src/*`.

For deep architecture — component tree, state flow, CSS token catalog, extension
points — read [Reference.md](Reference.md). This file is the always-loaded
summary; that one is the on-demand detail.

---

## Commands

| Command             | Purpose                                              |
| ------------------- | ---------------------------------------------------- |
| `npm run dev`       | Dev server (Turbopack)                               |
| `npm run build`     | Production build; public pages static (kept copy), the panel and sign-in routes dynamic |
| `npm run typecheck` | `tsc --noEmit`                                       |
| `npm run lint`      | `eslint .`                                           |
| `npm run lint:new`  | ESLint minus the known `ThemeProvider.tsx:25` error; the pipeline's lint gate |
| `npm run test:e2e`  | Build once, then every Playwright spec in `e2e/` as its own isolated run (own port, own copy of `.next`, own stand-ins; `E2E_CONCURRENCY`, default 3, at a time; logs in `.run-logs/e2e-isolated/`) — slow, optional, on request only; not a gate, not in CI |
| `npx playwright test e2e/<slug>.spec.ts` | One feature's own spec against the built site served by `next start` (build first) |

`npm run factory -- <command>` is the conveyor CLI (`dispatch`, `red`, `gate`, `commit`, `step`, `revise`, `complete`, `check-tree`, `discard`, `stop`, `brief`, `close`, `log`; [docs/factory/conveyor.md](docs/factory/conveyor.md), one section per command).

The pipeline's own commands (`check:task`, `step:packet`, `check:spec`, `verify`) are in
[.claude/repo-profile.md](.claude/repo-profile.md) § Verification commands.

**`npm run build` is the real verification gate.** It is the only step that runs
the full Next build, so it is the only step that catches server/client boundary
violations, `generateStaticParams` gaps, a public page that became dynamic, and
anything else that is legal TypeScript but illegal in the build. `typecheck`
passing does not mean the site builds.

> **Known pre-existing lint failure:** `ThemeProvider.tsx:25` trips
> `react-hooks/set-state-in-effect`. It predates this config and is unrelated to
> most changes — do not treat it as caused by your edit, and do not "fix" it as a
> drive-by. `npm run lint` currently exits 1 because of it.

---

## Routes

Every public route is a static page kept by Vercel (the landing page reads the published profile; the blog list and each post read the published posts). Only the admin panel, `/api/auth/*` and `/api/admin/*` run on the server.

| URL             | Source                                                       |
| --------------- | ------------------------------------------------------------ |
| `/`             | [src/app/page.tsx](src/app/page.tsx) — single-page scroll; a static page that reads the published profile through `src/lib/server/publicProfile.ts` and the published Experience entries through `src/lib/server/publicExperience.ts` and the published tech stack through `src/lib/server/publicTechStack.ts` and the published projects through `src/lib/server/publicProjects.ts` and the published certifications through `src/lib/server/publicCertifications.ts` (`revalidate = false`) |
| `/blog/`        | [src/app/blog/page.tsx](src/app/blog/page.tsx) — a static page that reads the published posts through `src/lib/server/publicPosts.ts` (`revalidate = false`) |
| `/blog/<slug>/` | [src/app/blog/[slug]/page.tsx](src/app/blog/[slug]/page.tsx) — a static page that reads the published posts through `src/lib/server/publicPosts.ts` (`revalidate = false`); a post address is rendered on its first visit and kept, so a new slug needs no build |
| `/rss.xml`      | [src/app/rss.xml/route.ts](src/app/rss.xml/route.ts) — a static page that reads the published posts through `src/lib/server/publicPosts.ts` (renewed by Publish, `force-static`, drafts never listed) |
| `/sitemap.xml`  | [src/app/sitemap.ts](src/app/sitemap.ts) — a static page that reads the published posts through `src/lib/server/publicPosts.ts` (renewed by Publish, `force-static`, drafts never listed) |
| `/robots.txt`   | [src/app/robots.ts](src/app/robots.ts)                        |
| `/bright-warm-greenhouse/` | [src/app/bright-warm-greenhouse/page.tsx](src/app/bright-warm-greenhouse/page.tsx) — owner-only admin panel (`AdminPanel`, client component), dynamic; `noindex`, not in the sitemap or `robots.txt` |
| `/api/auth/*` | [src/app/api/auth/[...nextauth]/route.ts](src/app/api/auth/[...nextauth]/route.ts) — the Auth.js handlers, including the Google return address `/api/auth/callback/google`, registered without a trailing slash; dynamic, with `/api/admin/*` and the admin panel the only other server routes |
| `/api/admin/profile/` | [src/app/api/admin/profile/route.ts](src/app/api/admin/profile/route.ts) — the owner-only JSON entry point for the profile (`GET`, `PUT`), dynamic; it decides access with `getPanelState()` before any database call and talks to the database only through `src/lib/server/` |
| `/api/admin/images/` | [src/app/api/admin/images/route.ts](src/app/api/admin/images/route.ts) — the owner-only image list, upload registration and delete (GET, POST, DELETE); the owner check and the image-id pattern run before any storage or database call; GET ?usage=1 answers where each image is used (owner-only, read-only) |
| `/api/admin/images/upload/` | [src/app/api/admin/images/upload/route.ts](src/app/api/admin/images/upload/route.ts) — the owner-only request for a one-file upload address (POST); the browser then sends the file straight to storage |
| `/api/admin/experience/` | [src/app/api/admin/experience/route.ts](src/app/api/admin/experience/route.ts) — the owner-only experience list (GET, POST, PUT?id=, PATCH, DELETE?id=); the owner check and the entry-id pattern run before any database call, and the list logic is the generic service in `src/lib/server/listStore.ts` |
| `/api/admin/projects/` | [src/app/api/admin/projects/route.ts](src/app/api/admin/projects/route.ts) — the owner-only projects list (GET, POST, PUT?id=, PATCH, DELETE?id=); the owner check and the entry-id pattern run before any database call, and the list logic is the generic service in `src/lib/server/listStore.ts` |
| `/api/admin/certifications/` | [src/app/api/admin/certifications/route.ts](src/app/api/admin/certifications/route.ts) — the owner-only certifications list (GET, POST, PUT?id=, PATCH, DELETE?id=); the owner check and the entry-id pattern run before any database call, and the list logic is the generic service in `src/lib/server/listStore.ts` |
| `/api/admin/tech-stack/` | [src/app/api/admin/tech-stack/route.ts](src/app/api/admin/tech-stack/route.ts) — the owner-only tech stack list (GET, POST, PUT?id=, PATCH, DELETE?id=); each category is one record that holds its items, the owner check and the entry-id pattern run before any database call, and the list logic is the generic service in `src/lib/server/listStore.ts` |
| `/api/admin/blog-posts/` | [src/app/api/admin/blog-posts/route.ts](src/app/api/admin/blog-posts/route.ts) — the owner-only blog posts store (GET, GET?slug=, POST, PUT?id=, DELETE?id=); a post is keyed by its unique slug, drafts are returned only here, the owner check runs before any body or database call, and the logic is the post service in `src/lib/server/postStore.ts` |
| `/api/admin/blog-posts/published/` | [src/app/api/admin/blog-posts/published/route.ts](src/app/api/admin/blog-posts/published/route.ts) — the one public read (GET, GET?slug=): published posts only, no sign-in, no cookie read, dynamic; no public page calls it yet; it sits under `src/app/api/admin/` because the mechanical gate allows no other new route path |
| `/api/admin/publish/` | [src/app/api/admin/publish/route.ts](src/app/api/admin/publish/route.ts) — the owner-only Publish (POST, no body); the owner check runs first, then one profile read, then every kept read is marked stale with `revalidateTag` (stale-while-revalidate, `src/lib/server/keptRead.ts`); a failed read replies 503 and refreshes nothing; dynamic |
| `/api/admin/publish/status/` | [src/app/api/admin/publish/status/route.ts](src/app/api/admin/publish/status/route.ts) — the owner-only read of the last Publish time and the not-live changes (GET only), dynamic; the owner check runs first, before any database call |
| `/api/admin/history/` | [src/app/api/admin/history/route.ts](src/app/api/admin/history/route.ts) — the owner-only list of an entry's or post's saved versions and the restore of one (GET, POST), dynamic; the owner check runs first, before the query or body is read and before any database call |
| `/api/admin/history/profile/` | [src/app/api/admin/history/profile/route.ts](src/app/api/admin/history/profile/route.ts) — the owner-only list of the profile's saved versions and the restore of one (GET, POST), dynamic; the owner check runs first, before the body is read and before any database call |
| `/api/admin/history/study-notes/` | [src/app/api/admin/history/study-notes/route.ts](src/app/api/admin/history/study-notes/route.ts) — the owner-only list of a note's saved versions (GET with `?id=`) and the restore of one (POST), dynamic; the owner check runs first, before the query or body is read and before any database call |
| `/api/admin/study-notes/` | [src/app/api/admin/study-notes/route.ts](src/app/api/admin/study-notes/route.ts) — the owner-only notes store (GET, GET?id=, POST, PUT?id=, DELETE?id=); the owner check runs first, before the body or any database call; the list answer carries id, title and course only; dynamic |
| `/api/admin/study-notes/searching/` | [src/app/api/admin/study-notes/searching/route.ts](src/app/api/admin/study-notes/searching/route.ts) — the owner-only searching status (GET) and set-up of one note or rebuild of all (POST, `?id=` for one); the owner check runs first, before anything is read, stored or sent; dynamic |
| `/api/admin/study-notes/ask/` | [src/app/api/admin/study-notes/ask/route.ts](src/app/api/admin/study-notes/ask/route.ts) — the owner-only question route (POST only); the owner check runs first, before the body is read or anything is sent; it embeds the question, reads the matching pieces of searchable notes and asks the answer service to write an answer from them (with courses picked and no matching piece, the pieces of those courses' most recent searchable notes, at most 5 notes, are sent instead and the answer service decides whether they cover the question); a follow-up also carries the 10 most recent earlier turns of the same chat, which go to the answer service with the question (never to the search service, which gets only the earlier questions), and the answer is sent back word by word; the route itself stores nothing, the browser saves each finished turn through `/api/admin/study-notes/chats/`, a failed or cut-off answer is never stored, and a follow-up in a saved chat carries `chatId` so its turns are read from the saved chat (the same 10 most recent earlier turns); optional courses (any number of them) limit the question to the notes of those courses (matched as the notes list matches courses) and no blog post is read when a course is picked; when none of the picked courses has a note the answer is course-empty before anything is sent; with no course the question also searches the blog posts, drafts included, which are set up for searching first when they changed (only a post's title and text are sent); with no course the question also searches the tasks, which are set up for searching first when they changed (only a task's title, description, checklist items and notes are sent); dynamic |
| `/api/admin/study-notes/chats/` | [src/app/api/admin/study-notes/chats/route.ts](src/app/api/admin/study-notes/chats/route.ts) — the owner-only saved Ask chats (GET for the list, GET?id= for one chat with its turns, POST to save a finished turn into a new or existing chat, DELETE?id=); the owner check runs first, before the query or body is read and before any database call; chats are kept in the `ask_chats` and `ask_chat_turns` tables (created by a migration and on first use) until the owner deletes them; nothing is sent to an outside service and nothing is counted; dynamic |
| `/api/admin/study-notes/usage/` | [src/app/api/admin/study-notes/usage/route.ts](src/app/api/admin/study-notes/usage/route.ts) — the owner-only usage counts (GET only); the owner check runs first, before any count is read; it answers the number of questions asked today and this month (UTC days) and the study requests of the same two spans; counts only, never a limit, never stored with any wording; dynamic |
| `/api/admin/study-notes/study/` | [src/app/api/admin/study-notes/study/route.ts](src/app/api/admin/study-notes/study/route.ts) — the owner-only study material route (POST only); the owner check runs first, before the body is read or anything is sent; it writes up to 10 quiz questions or flashcards from the owner's notes, for a course, a topic or both: with a topic it embeds the topic and reads the matching pieces of searchable notes, with a course and no topic it takes that course's most recent searchable notes, and the answer service writes the items from those pieces alone; every item names the note it came from; blog posts are never used; nothing is stored; dynamic |
| `/api/admin/study-notes/summary/` | [src/app/api/admin/study-notes/summary/route.ts](src/app/api/admin/study-notes/summary/route.ts) — the owner-only summary route (POST only); the owner check runs first, before the body is read or anything is sent; it writes one summary of the owner's notes, for a course, a topic or both: with a topic it embeds the topic and reads the matching pieces of searchable notes, with a course and no topic it takes that course's most recent searchable notes, and the answer service writes the summary from those pieces alone; the reply lists the notes the summary used, each once; blog posts are never used; nothing is stored; dynamic |
| `/api/admin/assistant/` | [src/app/api/admin/assistant/route.ts](src/app/api/admin/assistant/route.ts) — the owner-only Overview assistant (`POST` only, body `{ "instruction": text }`); the owner check runs first, before the body or any database call; it reads the board's tag names and the server's clock, sends the instruction to the answer service (model `claude-sonnet-5-5`) and replies with a checked proposal or a plain message; a proposal is to add a task, to change one named task (the old and new value of every field) or to delete one named task, to add, change or delete one named certification, to add, change or delete one named experience entry, project or tech stack category, to change the profile (a `profile-edit` proposal with the old and new value), to add (always a draft), change or delete one named blog post (`post-add`, `post-edit`, `post-delete`), or to add, change or delete one named study note (`note-add`, `note-edit`, `note-delete`); to find the named item and show its old values it also reads that section's data (for a task the tasks, tags, checklist items, sprints, repeats and links; the Certifications list; the Experience, Projects or Tech stack list; the saved profile; the blog posts; the notes' titles and courses and the text of the one matched note), all read only; the server only reads: it writes nothing and never publishes, and the browser saves an approved change through that section's existing owner-only route; for a subscription instruction it also reads the subscriptions (read only) to find the named one and show its old values, a subscription change is `sub-add`, `sub-edit` or `sub-delete`, and it writes nothing and never publishes; dynamic |
| `/api/admin/tasks/columns/` | [src/app/api/admin/tasks/columns/route.ts](src/app/api/admin/tasks/columns/route.ts) — the owner-only columns of the Tasks board (GET, POST, PUT?id=, DELETE?id=); the owner check runs first, before the body or any database call; the first read sets up the starting columns "To do", "In progress" and "Done" once; a name is trimmed, 1 to 60 characters and unique ignoring capitals; nothing about it is published or on any public page; dynamic |
| `/api/admin/tasks/` | [src/app/api/admin/tasks/route.ts](src/app/api/admin/tasks/route.ts) — the owner-only tasks store (GET, POST, PUT?id=, DELETE?id=); the owner check runs first, before the body or any database call; a task has a title, a Markdown description, a priority and an optional due date and an optional points estimate (a whole number from 0 to 999, in the body as points; left out on a change it keeps the stored estimate, null clears it; the server answers 400 points-invalid for any other number) and sits in a column; a delete removes one task for good, only after the owner confirms it in the panel, a task already gone answers 404; dynamic |
| `/api/admin/tasks/move/` | [src/app/api/admin/tasks/move/route.ts](src/app/api/admin/tasks/move/route.ts) — the owner-only move of a task (`POST`, body `id`, `columnId` and a place `index`, or null for the bottom); the owner check runs first, before the body or any database call; it renumbers the board's places in one transaction and answers the tasks in board order; dynamic |
| `/api/admin/tasks/done-column/` | [src/app/api/admin/tasks/done-column/route.ts](src/app/api/admin/tasks/done-column/route.ts) — the owner-only done column of the Tasks board (`GET` for the marked column's id or null, `PUT` with the body `columnId`, a column id or null, to mark, move or clear it); the owner check runs first, before the body or any database call; one `PUT` moves the mark, clears the finish date of every task outside the new done column and gives today's Singapore day to the tasks in it that have none, and answers the board's tasks in board order; a body that is not exactly `columnId` is 400 `invalid`, an unknown column 404 `column-not-found`; nothing about it is published or on any public page; dynamic |
| `/api/admin/tasks/repeats/` | [src/app/api/admin/tasks/repeats/route.ts](src/app/api/admin/tasks/repeats/route.ts) — the owner-only read of the tasks' repeats (`GET` only); the owner check runs first, before any database call; tasks whose period is none are left out; it writes nothing; nothing about it is published or on any public page; dynamic |
| `/api/admin/tasks/sprints/` | [src/app/api/admin/tasks/sprints/route.ts](src/app/api/admin/tasks/sprints/route.ts) — the owner-only sprints (`GET` for the sprints and which task is in which, `POST` to add one, `DELETE?id=`); the owner check runs first, before the body, the query or any database call; a sprint has a name of 1 to 100 characters unique ignoring capitals, a start day and an end day not before it; a task is put in a sprint through the optional `sprintId` body key of the tasks route; nothing about it is published or on any public page; dynamic |
| `/api/admin/tasks/links/` | [src/app/api/admin/tasks/links/route.ts](src/app/api/admin/tasks/links/route.ts) — the owner-only links of tasks to study notes and posts (`GET` for the links, `GET ?choices=1` for the notes and posts a task can be linked to, `POST` to add one, `DELETE?id=`); the owner check runs first, before the body, the query or any database call; a link is a kind (note or post), the note's id or the post's address and the title as it was when linked, a task holds at most 50 and the same original once; titles are read through the existing note and post services and a deleted original leaves the link reading "No longer available"; nothing about it is published or on any public page; dynamic |
| `/api/admin/tasks/tags/` | [src/app/api/admin/tasks/tags/route.ts](src/app/api/admin/tasks/tags/route.ts) — the owner-only tags and the links between tasks and tags (GET, POST, PUT?id=, DELETE?id=, PATCH?taskId=); the owner check runs first, before the body, the query or any database call; the tag name is 1 to 30 characters, unique ignoring capitals, with one of eight colours; a task's tags are replaced in one atomic save; nothing about it is published or on any public page; dynamic |
| `/api/admin/tasks/checklist/` | [src/app/api/admin/tasks/checklist/route.ts](src/app/api/admin/tasks/checklist/route.ts) — the owner-only checklist items of tasks (GET, POST, PUT?id=, PATCH?id=, DELETE?id=); the owner check runs first, before the body, the query or any database call; an item is one line of text of 1 to 200 characters and a done flag, a task holds at most 100 items, and a delete of a task removes its items; nothing about it is published or on any public page; dynamic |
| `/api/admin/tasks/notes/` | [src/app/api/admin/tasks/notes/route.ts](src/app/api/admin/tasks/notes/route.ts) — the owner-only dated notes of tasks (GET, POST, PUT?id=, DELETE?id=); the owner check runs first, before the body, the query or any database call; a note is plain text of 1 to 5000 characters with the Singapore day it was added and an edited flag, a task holds at most 200 notes, notes list newest first, and a delete of a task removes its notes; nothing about it is published or on any public page; dynamic |
| `/api/admin/tasks/time/` | [src/app/api/admin/tasks/time/route.ts](src/app/api/admin/tasks/time/route.ts) — the owner-only time tracking of tasks (GET, POST, PUT?taskId=, DELETE?taskId=, DELETE?id=); the owner check runs first, before the body, the query or any database call; GET answers every entry, every running timer and the server's clock; a timer is kept by its stored start so it survives a reload, a task has at most one timer and at most 500 entries, an entry is 0 or more whole minutes with a date (a hand entry 1 to 1440 minutes and not after today's Singapore day), a stopped timer is one entry dated the Singapore day it started, entries list newest first, and a delete of a task removes its entries and its timer; nothing about it is published or on any public page; dynamic |
| `/api/admin/subscriptions/` | [src/app/api/admin/subscriptions/route.ts](src/app/api/admin/subscriptions/route.ts) — the owner-only subscriptions list (GET, POST, PUT?id=, DELETE?id=); the owner check runs first, before the body or any database call, and the entry-id pattern runs before any database call; a change replaces the six values with the add rules; a delete removes one subscription for good, only after the owner confirms it in the panel, and a subscription already gone answers 404; nothing is published and no saved version is kept; a subscription has a name (1 to 100 characters), a price (0 to 1,000,000 with at most two decimals), a currency (SGD, USD, EUR, GBP, MYR, AUD or JPY), a billing period (monthly or yearly) and a renewal day, with a renewal month for a yearly one; the list is ordered by name ignoring capitals; dynamic |
| `/api/admin/subscriptions/tags/` | [src/app/api/admin/subscriptions/tags/route.ts](src/app/api/admin/subscriptions/tags/route.ts) — the owner-only subscription tags (GET, POST, PUT?id=, DELETE?id=, PATCH?subscriptionId=); the owner check runs first, before the body or any database call; a tag has a name of 1 to 30 characters, unique ignoring capitals; GET answers `tags` and `links` (one link per tagged subscription); `PATCH?subscriptionId=` with `{ tagId }` (a tag id, or null to clear) sets, replaces or clears the one tag of a subscription (400 `invalid`, 404 `not-found` or `tag-not-found`); nothing is published and no saved version is kept; dynamic |
| `/api/admin/reminders/` | [src/app/api/admin/reminders/route.ts](src/app/api/admin/reminders/route.ts) — the owner-only browser reminder subscriptions (`GET` the settings, no database call, `POST` a read-only check, `PUT` save; 409 `not-configured` with no key, `DELETE`); the owner check runs first, before the body or any database call; every reply is `no-store`; the endpoint travels in the body, never in an address; nothing about it is published or on any public page; dynamic |
| `/api/admin/reminders/daily/` | [src/app/api/admin/reminders/daily/route.ts](src/app/api/admin/reminders/daily/route.ts) — the daily task reminder (`GET` only), called once a day at 00:00 UTC (08:00 in Singapore) by Vercel's scheduler (`crons` in `vercel.json`); it accepts only the request that carries `CRON_SECRET` as a bearer secret, never the owner's sign-in; it sends one notification of the tasks that are overdue or due today, which also names the subscriptions that renew in 3 days or today (named by `renewalsDueOf` of `src/lib/admin/dailyReminder.ts`; a line is the name and "renews in 3 days" or "renews today", no price or currency), to each browser with reminders on, a day with renewals and no due tasks still sends one notification, at most one on a Singapore day, and answers one word and never a title, a name or a date; dynamic |

The landing page (`/`) is a multi-section scroll with anchor nav — Hero, About,
Experience, TechStack, Projects, Certifications. It is not routed; the sections
are components on one page.

---

## Invariants — breaking these breaks the site

**1. Public pages are static pages that keep the last good copy; only sign-in, the panel and Publish run on a server.**
`next.config.ts` has no `output`. A public page reads Supabase on the server through `src/lib/server/publicProfile.ts` (the profile), `src/lib/server/publicExperience.ts` (the Experience entries), `src/lib/server/publicTechStack.ts` (the tech stack), `src/lib/server/publicProjects.ts` (the Projects) and `src/lib/server/publicCertifications.ts` (the certifications); each later slice adds its own read and declares `export const revalidate = false`, so Vercel keeps the last good copy and only the owner's Publish (`/api/admin/publish/`, which marks the kept reads stale) or a code deploy renews it. Every public read goes through `src/lib/server/keptRead.ts`: Publish, after the owner check and one profile read, marks it stale with `revalidateTag(tag, "max")` (stale-while-revalidate), so a page whose renewal cannot read the database keeps serving the previous copy and the last good copy is never lost; Publish never uses `revalidatePath`, which would expire a page at once. There is no timer and no middleware. The panel page is dynamic, and the API routes are two families only: `/api/auth/*` and
`/api/admin/*`. A public page, layout or metadata route never calls `auth()`
or reads cookies or headers (it would silently stop being a kept page). Only
`src/app/bright-warm-greenhouse/**`, `src/app/api/auth/**` and `src/app/api/admin/**` import `@/lib/auth`. The blog pages read the published posts through `src/lib/server/publicPosts.ts` (read through `src/lib/server/keptRead.ts` and marked stale by Publish with `revalidateTag`); `generateStaticParams` returns none and `dynamicParams` is left at its default, and the Publish route renews them. `/rss.xml` and `/sitemap.xml` read the same kept read, and Publish marks them stale the same way. Public route handlers stay
`export const dynamic = "force-static"`; the Auth.js handler at `/api/auth/[...nextauth]` and the
`/api/admin/*` entry points are the dynamic handlers. `/api/admin/*` is called at its slashed address.

**2. `trailingSlash: true` is load-bearing in three places.**
[next.config.ts](next.config.ts), [vercel.json](vercel.json), and
`absoluteUrl()` in [src/lib/site.ts](src/lib/site.ts) must agree. Each route is emitted as a
directory (`blog/<slug>/`), and the host redirects to the slashed form, so flipping this in one
file leaves URLs unmatched or redirecting to the wrong form. `/api/auth/callback/google` receives a
redirect to its slashed form and Auth.js accepts it. Do not change it in one file alone.
`vercel.json` also holds the build command and the `/rss.xml` content type; there is no
catch-all rewrite, so an unknown URL reaches the framework's 404 page.

**3. Never import the blog barrel from a client component.**
Blog data is read only on the server, through `src/lib/server/publicPosts.ts`; `src/lib/blog/posts.ts` no longer exists,
and the barrel [src/lib/blog/index.ts](src/lib/blog/index.ts) no longer touches the filesystem.

- Client components import types from `@/lib/blog/types` — **that path only** (the gate's barrel check stays).
- Server components may use `@/lib/blog`.

**4. Format dates with `timeZone: "UTC"`.**
Use `formatDate()` from [src/lib/blog/types.ts](src/lib/blog/types.ts). `"2026-05-15"`
parses as UTC midnight, so formatting in a local zone renders a different day on
either side of UTC — the kept page's HTML then disagrees with the client
re-render and React reports a hydration mismatch.

**5. The origin lives in one constant.**
`SITE_URL` in [src/lib/site.ts](src/lib/site.ts). Build absolute URLs with
`absoluteUrl()`. Never hardcode `https://thegoldenpothos.xyz` in a page or
component.

**6. Images are unoptimized.**
`images.unoptimized: true` keeps the bill at $0: Vercel's image optimisation has a monthly allowance. No WebP/AVIF
conversion, no responsive `srcset`. Size and compress assets before committing.

---

## Conventions

**Server-first components.** 9 of 17 components are server components. Add
`"use client"` only when the file needs state, effects, event handlers, or
browser APIs. Blog components ([src/app/components/blog/](src/app/components/blog/))
are server components — keep them that way.

**Theming is CSS custom properties, not Tailwind dark variants.** Tokens are
defined on `:root` and overridden under `[data-theme="dark"]` in
[src/app/globals.css](src/app/globals.css) — `--background`, `--foreground`,
`--surface`, `--accent-primary`, `--accent-secondary`, `--border`, `--shadow-*`. Style
against these tokens. Gold text uses `--accent-secondary-ink`; `--accent-secondary` is for fills and borders. A label on an `--accent-primary` fill uses `--on-accent-primary`. The admin panel keeps its own look through the token block keyed on `html:has([data-admin-root])` in `globals.css`; do not delete or edit it without checking the panel's look. The fonts are Geist, Geist Mono and Fraunces (headings), loaded by `next/font/google` with their variables on `<html>`. An inline script in
[src/app/layout.tsx](src/app/layout.tsx) sets `data-theme` before paint to
prevent FOUC; `<html>` carries `suppressHydrationWarning` for that reason.

**Admin modules.** [src/lib/admin/](src/lib/admin/) (owner decision, section list, the editors' rules and browser stores) serves only the admin panel
at `/bright-warm-greenhouse/`. Never import it from a public page, layout or server component: the public site loads no sign-in or database code. The owner is the verified Google email in `ADMIN_EMAIL`,
decided on the server by `src/lib/admin/access.ts` and `src/lib/auth.ts`; the panel's access no longer
depends on database rules.
`src/lib/server/` holds the server-only modules (the SQL text, the database connection, the stand-in, the
profile store, the storage module and the image store); `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are read
in one file there (`src/lib/server/storage.ts`). It is imported by `src/app/api/admin/**` and, for `publicProfile.ts`, `publicExperience.ts`, `publicTechStack.ts`, `publicProjects.ts` and `publicCertifications.ts` only, by `src/app/page.tsx`, and, for `publicPosts.ts` only, by `src/app/blog/page.tsx` and `src/app/blog/[slug]/page.tsx`, `src/app/rss.xml/route.ts` and `src/app/sitemap.ts`; never by a
client component, a layout or any other public file. The owner decision stays in `src/lib/admin/access.ts` and `src/lib/auth.ts`. The shared list pattern is `ListEditor.tsx` with the browser store `createHttpListStore` (`src/lib/admin/listClient.ts`), the server `createListService` (`src/lib/server/listStore.ts`) and the list SQL (`src/lib/server/listSql.ts`); each later list slice adds its table name, a route file and an editor.

**Content storage.** The profile, the images, the experience entries and the projects are stored in Supabase. The certifications are stored in Supabase the same way. The tech stack is stored in Supabase the same way. A tech stack tool's icon is optional: an empty icon is valid in the editor, the assistant and the public tech stack, which shows the tool without an icon. The blog posts are stored in Supabase the same way; a post is keyed by its slug. The landing page shows the published profile, and the blog pages show the published posts. Nothing else holds the panel's content and no second backend exists. Content lives only in the database and is refreshed on the public site when the owner presses Publish; the repository holds no copy of the profile, experience, tech stack, projects, certifications or posts, with one owner-approved exception: `supabase/migrations/20261202010000_seed_site_content.sql` (fills empty tables only; already applied) and `20261202020000_merge_site_content.sql` (adds or refreshes, matching entries already there by name and never deleting anything) are a starting copy of the content (the blog excluded) for an environment such as SIT. The time of the last successful Publish is kept in the `publish_state` table, created on first use, and Publish records it. The last 20 saves of each entry and post are kept in the `entry_versions` table, created on first use; a restore writes through the normal save and changes the public site only at Publish. The last 20 saves of the profile are kept in the same `entry_versions` table, and a profile restore writes through the normal save and changes the public site only at Publish. The study notes are stored in Supabase in the `study_notes` table (created by a migration and on first use), appear only in the admin panel's Knowledge base section, are not published and not tracked by Publish. The last 20 saves of each note are kept in the same `entry_versions` table (kind `study_notes`, written in the same statement as the note); a restore writes through the normal save, is set up for searching again like any saved note, changes no public page and is not a change to publish. A note's title, text and heading paths (and nothing else) are sent to the search service when the note is set up for searching; the numbers that come back are stored in the `study_note_parts` table (created by a migration and on first use, apart from the shared schema step, with a foreign key to `study_notes` so a delete removes them), and a part counts as searchable only while its stored fingerprint matches the note's current title and text. The title and text of every blog post, drafts included, are also sent to the search service when a question that names no course is asked and the post changed or was never set up; the numbers that come back are stored in the post_search_parts table (created by a migration and on first use, with no foreign key to blog_posts), a post's pieces count only while their stored fingerprint matches the post's current title and text, a post's excerpt, tags, cover, date and slug are never sent, and asking changes no post and no public page. A question asked in the Ask area goes to the search service (with a short instruction in front of it) and, with the matching note pieces (heading path and text only), to the answer service (`src/lib/server/answer.ts`); Ask chats (each finished turn's question, courses, answer and sources) are saved in the `ask_chats` and `ask_chat_turns` tables (created by a migration and on first use, a turn removed with its chat), are kept until the owner deletes them, are never published, never sent anywhere but the follow-up turns described here and never logged, and a failed or cut-off answer is never stored; a follow-up also sends the 10 most recent earlier turns of the same chat (questions and answers) to the answer service. How many questions were answered is kept as a count for each UTC day and kind of request (a question, a study request) in the usage_counts table (created by a migration and on first use, with no foreign key and no wording of any question or answer); it is shown in the Knowledge base section's usage line, is only ever counted up, never limits, warns or refuses a question, and a count that cannot be saved or read never fails an answer. A study request (quiz questions or flashcards) in the Study area sends the topic, when one is typed, to the search service (with the same short instruction) and, with the matching note pieces (heading path and text only), to the answer service; with a course and no topic no search request is made and the pieces come from that course's searchable notes; blog posts are never used and no course label is sent; a set is never stored or logged and lives only in the open page; a study request is counted as a study request in the usage_counts table once the answer service's reply was read, never as a question. A summary request (the Summarise button of the Study area) sends the topic, when one is typed, to the search service (with the same short instruction) and, with the matching note pieces (heading path and text only), to the answer service, as a study request does; blog posts are never used and no course label is sent; the summary and the notes it lists live only in the open page and are never stored or logged; a summary request is counted as a study request in the usage_counts table once the answer service's reply was read, never as a question. The task board's columns are stored in Supabase in the `task_columns` table, with a one-row `task_board` table that records that the starting columns were set up (both created by a migration and on first use, with their own first-use step so a failure there reaches no other call); they appear only in the admin panel's Tasks section, are not published, not tracked by Publish, not in global search or the menu counts, and on no public page, feed or sitemap. The tasks are stored in the `tasks` table (created by a migration and on first use, with a foreign key to `task_columns` that refuses the removal of a column that still holds tasks), appear only in the admin panel's Tasks section, are not published, not tracked by Publish and not sent to any outside service except for Ask, as set out above; a task's place is kept in the table's `position` column (null for a task never moved, then its creation order counts), the board order is the order of the table by place and creation order, and the Tasks section loads the drag-and-drop packages, which no public page loads. The task tags are stored in Supabase in the `task_tags` table and the `task_tag_links` table (created by a migration and on first use, with their own first-use step; both links reference `tasks` and `task_tags` with `on delete cascade`), appear only in the admin panel's Tasks section, are not published, not tracked by Publish, have no saved versions, are not sent to any outside service and are on no public page, feed or sitemap. The task checklist items are stored in Supabase in the `task_checklist_items` table (created by a migration and on first use, with its own first-use step; it references `tasks` with `on delete cascade`), appear only in the admin panel's Tasks section, are not published, not tracked by Publish, have no saved versions, are not sent to any outside service except for Ask, as set out above, and are on no public page, feed or sitemap. The task notes are stored in Supabase in the `task_notes` table (created by a migration and on first use, with its own first-use step; it references `tasks` with `on delete cascade`), appear only in the admin panel's Tasks section, are not published, not tracked by Publish, have no saved versions, are not sent to any outside service except for Ask, as set out above, and are on no public page, feed or sitemap. The task time entries are stored in Supabase in the `task_time_entries` table and the running timers in the `task_timers` table (created by a migration and on first use, with their own first-use step; both reference `tasks` with `on delete cascade`), appear only in the admin panel's Tasks section, are not published, not tracked by Publish, have no saved versions, are not sent to any outside service and are on no public page, feed or sitemap. The task points estimate is the `points` column of the `tasks` table (an integer from 0 to 999 or none; added by `supabase/migrations/20261208070000_task_points.sql` and on first use by `src/lib/server/taskSql.ts`; an older task has none), appears only in the admin panel's Tasks section (the task form, the card, the opened task and each column's total, which the browser adds up), is not published, not tracked by Publish, has no saved versions, is not sent to any outside service and is on no public page, feed or sitemap. The task finish date is the `finished_on` column of the `tasks` table (a Singapore day or none, the key `finishedOn` of a task on the wire, set only by the server and shown on the card and in the opened task) and the done column is the `done_column_id` column of the `task_board` table (with `done_decided`, which records that the starting default, "Done" marked when it exists and nothing was marked, was applied once by the app); added by `supabase/migrations/20261208080000_task_done_column.sql` and on first use by `src/lib/server/taskSql.ts` (the stand-in value is `task_done_column`); a task has a finish date exactly when it is in the done column; they appear only in the admin panel's Tasks section, are not published, not tracked by Publish, have no saved versions, are not sent to any outside service and are on no public page, feed or sitemap; the Singapore day comes only from `src/lib/admin/singaporeDay.ts`. A task's Repeats choice and whether it already made its copy are stored in Supabase in the `task_repeats` table (created by a migration and on first use, with a foreign key to `tasks` with `on delete cascade`; stand-in key `task_repeats`), saved with the task through the optional `repeats` body key of `/api/admin/tasks/`; when a task enters the done column through a move, the move service makes one copy of it (title, description, priority, points, tags, unticked checklist items, next due date, no notes or time) in the same transaction, once per task (the `copied` flag), in the first column other than the done column; they appear only in the admin panel's Tasks section, are not published, not tracked by Publish, have no saved versions, are not sent to any outside service and are on no public page, feed or sitemap. The task sprints are stored in Supabase in the `task_sprints` table and the `task_sprint_links` table (created by a migration and on first use, with the task runner's first-use step; the links reference `tasks` and `task_sprints` with `on delete cascade`; stand-in keys `task_sprints` and `task_sprint_links`), saved with the task through the optional `sprintId` body key of `/api/admin/tasks/`, appear only in the admin panel's Tasks section, are not published, not tracked by Publish, have no saved versions, are not sent to any outside service and are on no public page, feed or sitemap. The sprint burndown (the Burndown button of the Tasks section, shown while a sprint is shown) is worked out in the browser each time it is opened from the tasks, the sprints and the server's clock that the existing owner-only routes `/api/admin/tasks/`, `/api/admin/tasks/sprints/` and `/api/admin/tasks/time/` already answer: it stores nothing, adds no table, no route and no migration, is not published, not tracked by Publish and not sent to any outside service, and is on no public page, feed or sitemap; a task with no estimate counts as 1 point on it only, and its days are Singapore days. The chart is drawn by Recharts (the dependency `recharts` 3.11.3, owner-approved), imported only by `src/app/components/admin/BurndownChart.tsx` and loaded with `next/dynamic` by `BurndownPanel.tsx` only when a burndown is shown, so no public page loads it. The task links are stored in Supabase in the `task_links` table (created by a migration and on first use, with the task runner's first-use step; each row holds the kind, the note's id or the post's address and the title as it was when linked, and references `tasks` with `on delete cascade`; stand-in key `task_links`), read with the titles of the notes and posts through their existing server modules, copied to the next copy of a recurring task, appear only in the admin panel's Tasks section, are not published, not tracked by Publish, have no saved versions, are not sent to any outside service and are on no public page, feed or sitemap. The task due labels (`Overdue` and `Due today`, one line on a task card) are worked out in the browser each time the Tasks section loads, from the task's due date, its column and finished day and today's Singapore day, which is taken from the server's clock that the existing owner-only time route already answers and turned into a day by `src/lib/admin/singaporeDay.ts` only; `src/lib/admin/taskDue.ts` holds the rule, a finished task shows neither label, a board left open past midnight in Singapore keeps its labels until it is reloaded, and the labels store nothing, add no table, no route and no migration, are not published, not tracked by Publish and not sent to any outside service, and are on no public page, feed or sitemap. The task filters (a Filters button in the Tasks section's toolbar that opens a panel with a tag, a priority, Overdue and a Search tasks box, with the count N of M tasks and a Clear filters button beside the button) work in the browser on the tasks the board has already loaded and hide cards on screen only: they never change, move or delete a task, are lost on a reload or when the section is reopened, store nothing, add no table, no route and no migration, send nothing to any outside service, are not published, not tracked by Publish and are on no public page, feed or sitemap; src/lib/admin/taskFilter.ts holds the rules, the Overdue filter reuses the rule of src/lib/admin/taskDue.ts, the text filter reads only a task's title and description, and a task hidden by a filter keeps its place when another task is moved. The My tasks card (a card in the admin panel's Overview, above the section cards, that shows Overdue, Due this week and In progress with their counts, the first five titles of each and a button, Open Tasks, that opens the Tasks section) is worked out in the browser each time the Overview opens, from the columns, the tasks and the server's clock that the existing owner-only task routes already answer, with no timer and no refresh while the Overview stays open; it stores nothing, adds no table, no route, no migration, no setting and no dependency, is not published, not tracked by Publish, not in global search, the menu counts or the Not live list and not sent to any outside service, and is on no public page, feed or sitemap; src/lib/admin/taskOverview.ts holds the rules (Due this week is today through the sixth day after today in Singapore days, worked out on day texts with shiftDay of src/lib/admin/calendar.ts, Overdue is the rule of src/lib/admin/taskDue.ts handed in by the board's loader, In progress is an unfinished task in a column that is not the first column), a finished task is never counted, and a count that cannot be read shows "Your tasks could not be loaded." and never zero. The title, description, checklist items and notes of every task are also sent to the search service when a question that names no course is asked and the task changed or was never set up (a task's tags, priority, due date, points, column, finish date, sprint, links, time and a note's date are never sent); the numbers that come back are stored in the `task_search_parts` table (created by a migration and on first use with its own first-use step, with no foreign key to tasks), a task's pieces count only while their stored fingerprint matches the task's current title, description, checklist items and notes, the matching pieces (heading path and text only) go to the answer service with the question, a question that names a course and every Study request never read or send a task, a task source is listed in an answer as the task's title marked Task and a saved Ask chat keeps only its id, title and kind, and the pieces are never published, never shown, never logged and on no public page, feed or sitemap. The push subscriptions are stored in Supabase in the `push_subscriptions` table (created by a migration and on first use), each row holding one browser's endpoint and keys, written through the reminders route and `src/lib/server/reminderStore.ts`; the worker file `public/reminder-worker.js` has the scope `/bright-warm-greenhouse/` and is registered only by the admin panel when the owner turns reminders on; they are not published, not tracked by Publish, never shown, logged or returned, no public page loads it, and the daily reminder sends to them through `src/lib/server/dailyReminderStore.ts`. The subscriptions are stored in Supabase in the `subscriptions` table (created by `supabase/migrations/20261212000000_subscriptions.sql` and on first use, with its own first-use step; stand-in key `subscriptions`), appear only in the admin panel's Subscriptions section, are not published, not tracked by Publish, not in global search or the menu counts, not sent to any outside service except that the daily reminder names a subscription that renews in 3 days or today in the notification to the owner's own browsers (nothing else about it leaves the site), and on no public page, feed or sitemap. A change or a delete of a subscription writes no saved version. The monthly totals of the Subscriptions section are worked out in the browser each time the section loads or its list changes, from the loaded subscriptions, by `src/lib/admin/subscriptionTotals.ts`, one total per currency that has a subscription in the order SGD, USD, EUR, GBP, MYR, AUD, JPY, a yearly price counted as a twelfth and the sum rounded once to two decimals; they store nothing, add no table, route or migration, never add amounts of different currencies, are not published, not in global search, Ask, the menu counts or the Overview, and are on no public page, feed or sitemap. The next renewal of each subscription ("Renews 17 Jun 2026") and the mark "Coming up soon" on a renewal today or within the next 7 days are worked out in the browser each time the Subscriptions section loads, by `src/lib/admin/subscriptionRenewal.ts`, from the loaded subscriptions and today's Singapore day, which is taken from the server's clock that the existing owner-only time route already answers (read by `src/lib/admin/subscriptionClock.ts`); a renewal day a month lacks falls on that month's last day; they store nothing, add no table, route or migration, show nothing when the clock cannot be read, are not published, not in global search, Ask, the menu counts or the Overview, and the daily reminder works out its own next renewal on the server with the same `nextRenewal` rule, and are on no public page, feed or sitemap. The subscription tags are stored in Supabase in the `subscription_tags` table (created by `supabase/migrations/20261213010000_subscription_tags.sql` and on first use, with its own first-use step; stand-in key `subscription_tags`), appear only in the admin panel's Subscriptions section, are not published, not tracked by Publish, not in global search, Ask, the menu counts or the Overview, have no saved versions, are not sent to any outside service and are on no public page, feed or sitemap. A subscription's tag is a link stored in the `subscription_tag_links` table (created by `supabase/migrations/20261213020000_subscription_tag_links.sql` and on first use, in the tags' own first-use step, `subscription_id` the primary key with `on delete cascade` on both references; stand-in key `subscription_tag_links`): a subscription has at most one tag, deleting a tag or a subscription removes only the link, the subscriptions route never reads or writes a tag, and a link is not published, has no saved versions, is not in global search, Ask, the menu counts or the Overview, and is sent to no outside service. The subscription tag filter (the tag buttons, Untagged and Clear filter of the Subscriptions section) is worked out in the browser on the loaded subscriptions, tags and links by `src/lib/admin/subscriptionFilter.ts`, hides rows on screen only, is lost on a reload, stores nothing, adds no table, route or migration, leaves the monthly totals counting every subscription, is not published, not in global search, Ask, the menu counts or the Overview, is sent to no outside service, and is on no public page, feed or sitemap.

The Overview assistant proposes changes for tasks, certifications, experience entries, projects, tech stack categories, the profile, blog posts (drafts only), study notes and subscriptions. One request per instruction goes to Anthropic (model `claude-sonnet-5-5`, built in `src/lib/server/answer.ts`) and carries only the assistant's fixed instruction text, today's weekday and Singapore date, the names of the board's tags and the owner's typed instruction (no task, column or note, and nothing read from any other section); the chat is kept only in the open page and is never stored, logged or published. The server only reads: it writes nothing and never publishes; every approved change is saved by the browser through that section's existing owner-only route after Approve (and after a separate confirmation for a delete), an approved task through the existing task, tag and checklist routes; nothing is published, and a saved note is set up for searching like any note; no public page loads it. To change or delete a named task the server also reads the board's tasks, tags, checklist items, sprints, repeat choices and links (and the notes' and posts' titles that the link service reads for the task's links; the full list of linkable ones only when a link is added) to find the task by its title and to show its old values, and none of that is sent to Anthropic; a change is saved by the browser after Approve and a delete after a separate confirmation, through the existing task routes. To add, change or delete a named certification the server also reads the Certifications list (names, links and badges) to find the certification by its name and to show its old values, and none of that is sent to Anthropic; an add or a change is saved by the browser after Approve and a delete after Approve and a separate confirmation, through the existing Certifications route, with the saved versions that route records, and nothing is published. To add, change or delete a named entry of the Experience, Projects and Tech stack lists the server also reads that list (titles, companies, names, links and tools) to find the entry by its name and to show its old values, and none of that is sent to Anthropic; an add or a change is saved by the browser after Approve and a delete after Approve and a separate confirmation, through the existing section routes, with the saved versions those routes record, a tool is saved without an icon, and nothing is published. To change the profile the server also reads the saved profile (read only) to show its old and new value, and the saved profile is read on the server and none of it is sent to Anthropic; a profile change is a `profile-edit` proposal built by `assistantProfile`, an approved change is saved by the browser after Approve through the existing Profile route with the saved version that route records, the photo is never set by the assistant, and nothing is published. To add, change or delete a named blog post the server also reads the posts (titles, addresses and the rest of each post) to find the post by its title or address and to show its old values, and none of the post text is sent to Anthropic; a post change is built by `assistantPosts`, an add (always a draft) or a change is saved by the browser after Approve and a delete after the owner presses Delete, through the existing Blog posts route with the saved versions that route records, the assistant never publishes or unpublishes a post and never sets a cover image, and nothing is published. To add, change or delete a named study note the server also reads the notes (titles and courses, and the text of the one matched note) to find the note by its title and to show its old values, and none of the note text is sent to Anthropic; a note change is built by `assistantNotes`, an add or a change is saved by the browser after Approve and a delete after the owner presses Delete, through the existing Knowledge base route with the saved versions that route records, a saved note is set up for searching by the existing searching route as a typed note is, the assistant adds no outside call, never publishes, and a note is not part of Publish. To add, change or delete a named subscription the server also reads the subscriptions (name, price, currency, billing period and renewal day, read only) to find the subscription by its name and to show its old values, and no stored subscription name, price or id is sent to Anthropic; subscriptions are proposed by the assistant as a section of the list code (`assistantSectionSubscriptions.ts`), an add or a change is saved by the browser after Approve and a delete after Approve and a separate confirmation, through the existing Subscriptions route (which keeps no saved version), a value the section cannot hold is shown marked and cannot be approved, the assistant adds no outside call, never publishes, and a subscription is not part of Publish.

**Settings.** The site reads twelve settings by name: `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`,
`ADMIN_EMAIL`, `POSTGRES_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DEEPINFRA_API_KEY`, `ANTHROPIC_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `CRON_SECRET`. The owner sets them in Vercel for Production and SIT; they are never in the repo.
`POSTGRES_URL` is the connection string of Supabase's transaction pooler (the value Vercel's Supabase integration sets; its query options are dropped before connecting), a secret with the password inside;
the app creates its table on first use (from `src/lib/server/sql.ts`), and a free project that has paused shows
"The profile could not be loaded." until the owner restores it in Supabase. In the test run it is `stand-in:`
followed by a temporary file (`playwright.config.ts`).
`SUPABASE_URL` is the Supabase project's address (only its origin is used); `SUPABASE_SERVICE_ROLE_KEY` is the
project's service key, a secret that bypasses every access rule, read in `src/lib/server/storage.ts` only, never
sent to the browser or logged. Both are set in Vercel for Production and SIT. The app creates the `images` bucket
(public read, 5 MB limit, the four image types) and the `images` table on first use; a free project that has
paused shows "The images could not be loaded.". In the test run `SUPABASE_URL` is `stand-in:` followed by a
temporary directory and the key is unset (`playwright.config.ts`).
`DEEPINFRA_API_KEY` is the key of the search service (DeepInfra, model `Qwen/Qwen3-Embedding-8B`), a secret read in
`src/lib/server/embedding.ts` only, never sent to the browser or logged, set by the owner in Vercel for Production and SIT.
In the test run it is `stand-in:` followed by a temporary directory (`playwright.config.ts`); without it the notes are
still saved and show "Not yet searchable".
`ANTHROPIC_API_KEY` is the key of the answer service (Anthropic's Claude API, model `claude-haiku-5-5`), a secret read in
`src/lib/server/answer.ts` only, never sent to the browser or logged, set by the owner in Vercel for Production and SIT;
in the test run it is `stand-in:` followed by a temporary directory (`playwright.config.ts`); without it a question shows
"Answers are not available right now. Your notes are saved." and the notes are untouched. The Google
sign-in app lists three return addresses: `https://thegoldenpothos.xyz/api/auth/callback/google`,
`https://sit.thegoldenpothos.xyz/api/auth/callback/google` and `http://localhost:3000/api/auth/callback/google`. The Overview assistant uses the model `claude-sonnet-5-5` with the same key, while Ask, study and summary stay on `claude-haiku-5-5`.

The three reminder settings are optional and each has one reader: `VAPID_PUBLIC_KEY` (the public half of the push key) only in `src/lib/server/reminderStore.ts`, `VAPID_PRIVATE_KEY` (the private half) only in `src/lib/server/pushSender.ts` and `CRON_SECRET` (the scheduler's secret) only in `src/lib/server/cronAuth.ts`; the owner sets them in Vercel for Production and SIT, never in the repo, and reminders are off until all three are set. In the test run `VAPID_PRIVATE_KEY` is `stand-in:` followed by a temporary directory and `CRON_SECRET` is a per-run value (`playwright.config.ts`).

**Database migrations.** Schema SQL lives in [supabase/migrations/](supabase/migrations/) and reaches Supabase only through
[.github/workflows/database.yml](.github/workflows/database.yml), never by hand: a merge into `develop` applies it to the SIT database
(GitHub environment `sit`) and a merge into `master` applies it to production (environment `production`). The workflow runs on every
push, so a deploy that failed is retried by the next one. Rules:
- A schema change is a **new** file named `<YYYYMMDDHHMMSS>_<snake_case>.sql` (the Supabase CLI skips any other name without failing; the
  workflow rejects it). Never edit a migration once it is merged, because environments that already ran it will not run it again.
- Keep every statement safe to run twice (`if not exists`), because the app still creates its tables on first use
  (`src/lib/server/*Sql.ts`). A change to a table's shape goes in both places until that runtime step is retired.
- A migration that carries content (a seed) runs on every environment, production included, and works on a database that already holds
  content. It matches existing entries by their name (title, category, name), never by id, because each environment holds ids a migration
  cannot know. It replaces what it matches and adds what is missing, and it never deletes. Read its header before setting up an
  environment whose content you want to keep: matching entries, and the profile photo, are replaced.
- The one secret, `SUPABASE_DB_URL` (Supabase's Session pooler string, port 5432), is set per GitHub environment by the owner, never in the
  repo and never read by the site. `pipeline.yml` stays free of secrets and environments.
- To try a migration before merging: `npx supabase@3.5.0 db push --remote "<url of a scratch Postgres>"`; the workflow's Validate job
  does the same on a throwaway Postgres for every pull request. The Validate job's database image is `pgvector/pgvector:pg17` because the notes migration creates the vector extension.

**Metadata** is centralized in [src/app/layout.tsx](src/app/layout.tsx) with a
`%s | thegoldenpothos` title template. Blog posts add their own via
`generateMetadata`.

---

## Blog authoring

Posts are written and saved in the admin panel (Blog posts) and a post is shown on `/blog/` and its own address after the owner presses Publish. A draft is never public. The repository holds no post files.

Markdown runs through unified: remark-parse → remark-gfm → remark-rehype →
rehype-raw → rehype-slug → rehype-autolink-headings → rehype-highlight
([src/lib/markdown.ts](src/lib/markdown.ts), re-exported by `src/lib/blog/markdown.ts`; client-safe, so the admin preview imports `@/lib/markdown` directly). Raw HTML in posts is
parsed as real elements and **is trusted** because only the owner writes posts.
If untrusted markdown is ever rendered, add `rehype-sanitize` after
`rehype-raw`.

---

## Which skill to use

Skills auto-activate from the prompt. This table is the tiebreaker when two look
plausible.

| Situation                                                                | Skill                        |
| ------------------------------------------------------------------------ | ---------------------------- |
| Something that used to work is broken; an error, stack trace, regression | `bugfix`                     |
| Capturing a defect observation before anyone diagnoses it                | `write-bug-report`           |
| A rough feature idea that needs stories + acceptance criteria            | `user-story-creator`         |
| **Existing** UI looks generic/dated and should be upgraded               | `redesign-existing-projects` |
| A **new** section/page/component being designed from scratch             | `design-taste-frontend`      |

The design pair splits on existing vs. new: reworking what is already on the
page is `redesign-existing-projects`; adding something that does not exist yet is
`design-taste-frontend`.

Requirement docs land in [requirement/](requirement/), specs in [spec/](spec/).
Those two folders are `user-story-creator` output. The feature pipeline below
uses `docs/` instead and never touches them.

| Situation                                                                  | Skill                |
| -------------------------------------------------------------------------- | -------------------- |
| A plain-language feature ask to split and give edge cases, with the user    | `help-discover-this` |
| Take a vetted story to a pull request (spec, build, push, PR)               | `run-this`           |
| One story → `spec.md` + `impact.md` (also run by `run-this`)                | `spec-this`          |
| Build a spec's tasks (also run by `run-this`)                               | `do-this`            |
| Re-review a spec that was edited by hand                                    | `enhance-this-spec`  |
| A feature in plain words, one short interview, then hands-off to a reviewed pull request | `ship-this` |
| A goal stated once, run hands-off to one pull request                       | `agentic-intent` → `agentic-discover` → `agentic-run` |
| Check an autonomous goal's definition of done                               | `agentic-accept`     |
| Optional read-only audit of a branch (bugs + security; maintainability)     | `thermos`            |

---

## Never violate (feature pipeline reviewers enforce these)

- The six **Invariants** above — public pages are static kept copies renewed only by Publish or a deploy, with only sign-in, the panel and Publish on a server, `trailingSlash` in three places, no `@/lib/blog` barrel in client components, UTC date formatting, one `SITE_URL`, unoptimized images.
- **Style against the CSS tokens in `globals.css`.** No raw colour values, no Tailwind `dark:` variants.
- **A new dependency, devDependency or workflow file needs the owner's approval and an entry in `docs/approved-dependencies.json`.** `e2e/repo-policy.spec.ts` enforces it, together with the settings list, the secret scan and the public-import rules.
- **Never `git add -A`, `git add .`, or `git commit -a`.** Stage explicit paths.
- **Playwright is the only test runner.** Specs live in `e2e/` and run against the built site (`next start`). Don't add Vitest, Jest or another runner without asking.
- **Run only the feature's own e2e spec** (`npx playwright test e2e/<slug>.spec.ts`) — at feature completion and before pushing to `develop`. Never the full suite as a gate (too slow), and never e2e in CI.
- **Models: orchestrators Opus (the chat session and `factory-orchestrator`), workers Sonnet except the designer (`pipeline-designer`, Opus, owner's ruling), file/code search Haiku.** Every other dispatched worker passes `model: sonnet`; every search goes to the `code-search` agent with `model: haiku`, never to `Explore` or `general-purpose`. Don't raise a worker's tier. See the profile's Models section.
- **Never commit or push to `develop`, `main` or `master`.** `master` is Vercel's production branch and deploys the live site. Work on a feature branch and open a pull request into `develop`; a human merges. `scripts/guard-bash.sh`, wired in `.claude/settings.json`, refuses direct pushes, force pushes, `git add -A`, `git commit -a`, `--no-verify`, `.env` access and a pull request to any other base.
- **No secret values in the repo, pages or logs.** Settings are named, never valued. Never read, print or edit `.env*`; tests generate their own per-run values.

---

# AI Agent Implementation Workflow

Features are implemented one at a time from stories in [docs/features/](docs/features/), driven by
AI coding agents. Follow this loop for any task that says "implement the next feature," "continue
implementation," "run this story," or similar. A one-off bug fix, content edit or unrelated request is
not part of the loop: make the change (`bugfix` for defects) and commit it on a feature branch.

## Models, sessions and escalation

The chat session orchestrates; leaf subagents do the work. Roles and the escalation chain are in
[.claude/repo-profile.md](.claude/repo-profile.md) § Model roles and escalation.

- **The orchestrators run on Opus (the chat session and the `factory-orchestrator` agent), the designer on Opus, and every other worker on Sonnet.**
  `.claude/settings.json` sets Opus for the session; lookups go to the `code-search` agent (Haiku); the worker agent definitions in `.claude/agents/` and the
  conveyor's station table say `sonnet`.
- **The chat session starts a run; the `factory-orchestrator` agent (Opus) runs the build through the conveyor.**
  `npm run factory -- step` runs one task end to end and starts each worker headlessly, so the chat
  session does not dispatch them. Neither writes production code or tests; the session asks the user.
- **Workers are handed paths, never pasted text.** The spec writer gets the path of `story.md`; a
  task's workers get the path of its step packet (`npm run step:packet`), which is the Step and its
  test rows copied out of `spec.md`. The orchestrator does not read the story, the spec or a packet,
  so its context stays small across a whole feature.
- **One worker writes the tests, another makes them pass, a third reviews.** Independence comes from
  a fresh context, not from a stronger model.
- **State is on disk.** The `Factory-*` commit trailers, `docs/features/<slug>/events.jsonl` and
  `.run-logs/<slug>/` (reports, briefs, `stop.md`) make a run resumable, and `log.md` is rendered from them:
  if a session dies or its context grows too large, start a new one and run the same command.
- **The pipeline runs without the user.** An implementer makes its own implementation choices and
  reports them. A product question (what the visitor sees, what content is published) is decided by
  the spec writer and recorded in the spec as `[auto]`; a task blocked on the spec triggers an
  automatic spec revision, at most twice per feature. The user is asked only at a stop condition (the
  profile lists them), and audits the `[auto]` decisions in the pull request.

## Source of truth

- This file is the orientation map. Read it before searching the repo; [Reference.md](Reference.md) is the on-demand deep detail.
- [docs/features/OVERVIEW.md](docs/features/OVERVIEW.md) §1–3 (Product Overview, Confirmed Requirements, Assumptions to Confirm) are standing context — re-read them before implementing any feature.
- The design system is the token set in [src/app/globals.css](src/app/globals.css), described in `Reference.md`.
- Each `docs/features/<slug>/story.md` is one unit of work; its Gherkin scenarios are the acceptance criteria.
- [.claude/repo-profile.md](.claude/repo-profile.md) holds the pipeline's repo facts — verification commands, behavioral gate, layers, known-dirty paths, gate risk tiers.

## Pipeline

```
plain-language requirement
  → /help-discover-this "<requirement>"   impact analysis + feature split → docs/requirements/<slug>.md
  → /help-discover-this <feature-slug>    edge cases brainstormed with the user → docs/features/<slug>/story.md
  → /run-this <feature-slug>              the chat session orchestrates the rest, handing each stage a path:
      /spec-this                          story.md → spec writer → two reviewers, once → spec.md + impact.md
      /do-this                            spec.md §8 → per task: packet, tests, implementation, gate, commit; one feature review
      pull request                        one pull request into develop; a human merges
```

Outside the main line: `/enhance-this-spec` re-reviews a spec that was edited by hand, and `/thermos`
audits a branch.

- **`/help-discover-this`** is the only interactive way a new `story.md` gets written. Never hand-author a story, and never run `/spec-this` against a prose requirement. It never writes code or commits. When a story is vetted it offers `/run-this`. The other way a story gets written is `/agentic-discover`, which works from a ready intent file (see Autonomous runs).
- **`/run-this`** chooses the next stage from what is on disk (no `spec.md` → the spec stage; a spec with no `docs(<slug>): mark implementation complete` commit → the build stage; otherwise the pull request), pushes after each stage with a plain `git push`, and opens one pull request into `develop` when every slug is complete. It never merges. `local` turns pushing and the pull request off. `/spec-this` and `/do-this` can also be run on their own.
- **`/spec-this`** hands the story path to the `pipeline-spec-writer` subagent, which writes `spec.md` + `impact.md` (§8 is the implementation plan). The orchestrator then dispatches two read-only reviewers, once, and hands their reports back to the writer as paths. Thin features (≤2 scenarios, no new storage key or module boundary) get a short note and no review.
- **`/do-this`** starts the `factory-orchestrator` agent, which builds the whole feature on the conveyor, task by task. Per task `npm run factory -- step` writes the packet, has the test author write failing tests, checks they fail, has the implementer make them pass, runs the mechanical gate (`npm run check:task`) and commits; a failed task stops with a draft pull request, and a blocked one goes to `npm run factory -- revise` (at most two spec revisions, then a stop). A risk reviewer reviews a task before its commit only when its Step says `Risk: high` or the task escalated. `npm run factory -- complete` then runs the build and **the feature's own e2e spec** (never the full suite) and one feature review, each with at most one completion fix limited to the last Step's own files, and ends with the `mark implementation complete` commit. It needs a clean working tree. The limits and the stop tokens are in code (`scripts/factory/`), documented command by command in `docs/factory/conveyor.md`.
- **Four checks, no more:** locked tests, the mechanical gate, the risk review of a high-risk task, and the feature review (the profile § Gate risk tiers). `/thermos` and `/enhance-this-spec` are deeper reviews you run by hand when you want one; an autonomous run (`/ship-this`, `/agentic-run`) also runs the thermos review itself before its pull request.
- **Decisions are recorded, not asked.** The spec writer tags each question it settled `[auto]` in the spec's Decisions; audit them with `grep -rn '\[auto' docs/features/`. A decision that narrows a capability the intent or story names is tagged `[auto: narrows …]` and listed first in the pull request; one that narrows the definition of done stops the build for the owner ([docs/factory/decisions.md](docs/factory/decisions.md)). A decision never drops or weakens a scenario of the story. A user's ruling is recorded as `[human]`.
- **E2E is the feature's own spec only.** Behavioural checks are Playwright tests in `e2e/<slug>.spec.ts` (`E2E-NN:` titles) against the built site. Run `npx playwright test e2e/<slug>.spec.ts` at feature completion and before pushing to `develop`. The full suite (`npm run test:e2e`) is optional, on request, and never in CI. `compiler` and `manual` checks cover the rest; `manual` ones are reported as pending.

## Implementation order

Populated by `/help-discover-this` and `/agentic-discover` as features are added — keep it in sync with `docs/features/OVERVIEW.md` §4.

| Order | Feature story | Why it goes here |
| ----- | ------------- | ---------------- |
| 1 | [admin-sign-in](docs/features/admin-sign-in/story.md) | The gate every other slice sits behind; carries the Firebase dependency, emulator set-up and the route |
| 2 | [admin-owner-only-access](docs/features/admin-owner-only-access/story.md) | Rules must exist before any editor writes; shows the placeholder state to the owner |
| 3 | [manage-profile](docs/features/manage-profile/story.md) | Simplest editor (one record); fixes the form and save pattern |
| 4 | [manage-experience](docs/features/manage-experience/story.md) | First list; fixes the reorder and confirm-delete pattern the next three reuse |
| 5 | [manage-projects](docs/features/manage-projects/story.md) | Reuses the list pattern; no new dependency |
| 6 | [manage-certifications](docs/features/manage-certifications/story.md) | Reuses the list pattern |
| 7 | [manage-tech-stack](docs/features/manage-tech-stack/story.md) | Reuses the list pattern, plus nested items |
| 8 | [manage-blog-posts](docs/features/manage-blog-posts/story.md) | Most rules (unique slug, dates, draft, status list), so after the pattern is settled |
| 9 | [preview-blog-post](docs/features/preview-blog-post/story.md) | Needs the post editor to preview from |
| 10 | [manage-image-library](docs/features/manage-image-library/story.md) | Builds right after admin-owner-only-access (decomposition Run order 3): storage rules and uploads must exist before any editor can pick an uploaded image; needs the owner-only rules pattern from that slice |
| 11 | [owner-google-sign-in](docs/features/owner-google-sign-in/story.md) | The gate everything else sits behind; lifts the static export for the panel, adds Auth.js, proves the `/api/auth/*` callback under `trailingSlash: true` early, and amends the standing docs the lift makes false |
| 12 | [owner-edits-profile](docs/features/owner-edits-profile/story.md) | Simplest editor (one record); first use of the database, so it fixes the server entry point, the owner-only check, the empty and unreachable states |
| 13 | [owner-uploads-images](docs/features/owner-uploads-images/story.md) | Storage and the owner-only upload pattern must exist before any editor can pick an uploaded image; adds the picker to the profile photo |
| 14 | [owner-manages-experience](docs/features/owner-manages-experience/story.md) | First list; fixes the reorder and confirm-delete pattern the next three reuse |
| 15 | [owner-manages-projects](docs/features/owner-manages-projects/story.md) | Reuses the list pattern; no new dependency |
| 16 | [owner-manages-certifications](docs/features/owner-manages-certifications/story.md) | Reuses the list pattern; badge uses the image picker |
| 17 | [owner-manages-tech-stack](docs/features/owner-manages-tech-stack/story.md) | Reuses the list pattern, plus nested items; icons use the picker |
| 18 | [owner-manages-blog-posts](docs/features/owner-manages-blog-posts/story.md) | Most rules (unique slug, draft, status list, public read of published posts); cover uses the picker |
| 19 | [owner-previews-blog-post](docs/features/owner-previews-blog-post/story.md) | Needs the post editor to preview from |
| 20 | [retire-firebase](docs/features/retire-firebase/story.md) | Last, because every other slice removes only what it replaces; this one deletes what is left and checks the whole |
| 21 | [owner-publishes-profile](docs/features/owner-publishes-profile/story.md) | First, because it carries what every later slice reuses: the Publish button and its owner-only endpoint, the public read with its kept copy, the hidden-when-empty rule with the menu link, and the amendment of the rules the switch makes false |
| 22 | [owner-publishes-experience](docs/features/owner-publishes-experience/story.md) | First list section; reuses Publish and the kept copy, settles how an ordered list reaches a public component |
| 23 | [owner-publishes-tech-stack](docs/features/owner-publishes-tech-stack/story.md) | Shares the Experience section's page block (Decision 5); nested items and icons from the image library |
| 24 | [owner-publishes-projects](docs/features/owner-publishes-projects/story.md) | Reuses the list pattern; no menu rule of its own beyond the shared one |
| 25 | [owner-publishes-certifications](docs/features/owner-publishes-certifications/story.md) | Reuses the list pattern; proves the whole section and its menu link disappear (§6 line 5) |
| 26 | [owner-publishes-blog-posts](docs/features/owner-publishes-blog-posts/story.md) | Most rules (draft, unknown address, new addresses without a build); the rendered body comes from the database |
| 27 | [owner-publishes-posts-to-feeds](docs/features/owner-publishes-posts-to-feeds/story.md) | Needs published posts to read; small and separately demonstrable |
| 28 | [site-survives-database-outage](docs/features/site-survives-database-outage/story.md) | Needs every public page to read the database first; hardens and proves the kept copy across all of them |
| 29 | [retire-repo-content](docs/features/retire-repo-content/story.md) | Last, because every other slice removes only what it replaces; this one checks that nothing is left and amends the remaining docs |
| 30 | [cms-panel-shell](docs/features/cms-panel-shell/story.md) | Everything else sits inside the new shell; carries the first layout test update and the 375 px and theme rules |
| 31 | [cms-entry-lists](docs/features/cms-entry-lists/story.md) | The list is the way into every editor; search, reorder, save state and tracking all need it |
| 32 | [cms-reorder-entries](docs/features/cms-reorder-entries/story.md) | Reorder acts on the list rows |
| 33 | [cms-global-search](docs/features/cms-global-search/story.md) | Opens entries from the list, needs the lists to exist |
| 34 | [cms-editor-save-state](docs/features/cms-editor-save-state/story.md) | Autosave, the calendar and the visual editor all report through the editor's save bar |
| 35 | [cms-autosave](docs/features/cms-autosave/story.md) | Needs the save state and leave guard to show and protect what it does |
| 36 | [cms-publish-tracking](docs/features/cms-publish-tracking/story.md) | Needs the shell's top bar and the lists' edit times; kept ahead of history, which also changes edit times |
| 37 | [cms-entry-history](docs/features/cms-entry-history/story.md) | Every save path, autosave included, must exist before it records versions |
| 38 | [cms-profile-history](docs/features/cms-profile-history/story.md) | Reuses the version table and history panel |
| 39 | [cms-post-date-calendar](docs/features/cms-post-date-calendar/story.md) | Introduces the picker (phone bottom sheet) that the month picker reuses |
| 40 | [cms-experience-months](docs/features/cms-experience-months/story.md) | Reuses the picker; carries the only data shape change (c) |
| 41 | [cms-post-visual-editor](docs/features/cms-post-visual-editor/story.md) | Needs autosave and the save state to behave with the editor; brings the only new dependency |
| 42 | [cms-post-library-images](docs/features/cms-post-library-images/story.md) | Needs the editor body to insert into |
| 43 | [cms-image-gallery](docs/features/cms-image-gallery/story.md) | Independent of the editors; last because it only needs the shell |
| 44 | [golden-pothos-site-frame](docs/features/golden-pothos-site-frame/story.md) | First: carries the tokens, rename, fonts, admin-scoped tokens and doc amendments that every later slice builds on |
| 45 | [hero-polaroid-and-about](docs/features/hero-polaroid-and-about/story.md) | Top of the page, the most visible change; needs only the new tokens |
| 46 | [experience-rail-timeline](docs/features/experience-rail-timeline/story.md) | Replaces the first fixed-size flip cards; needs only the new tokens |
| 47 | [project-cards-that-grow](docs/features/project-cards-that-grow/story.md) | Same hazard as Experience, separate section |
| 48 | [certifications-and-tech-stack-readable](docs/features/certifications-and-tech-stack-readable/story.md) | Last landing sections; small |
| 49 | [blog-featured-and-readable-posts](docs/features/blog-featured-and-readable-posts/story.md) | Separate route family; also checks the admin preview still renders posts |
| 50 | [study-notes-by-course](docs/features/study-notes-by-course/story.md) | Everything else in the knowledge base needs notes to exist; first use of the new section, the owner-only note route and the notes table |
| 51 | [notes-searchable-by-meaning](docs/features/notes-searchable-by-meaning/story.md) | Notes must be searchable before any question; carries the vector extension, the embedding service and the migration risk early, and the save-first-then-search rule |
| 52 | [study-note-history](docs/features/study-note-history/story.md) | Needs notes, and its restore must make the restored note searchable again |
| 53 | [ask-notes-with-sources](docs/features/ask-notes-with-sources/story.md) | The core of the goal; needs searchable notes; carries the Claude service and the "not covered" rule |
| 54 | [ask-within-one-course](docs/features/ask-within-one-course/story.md) | Narrows the question the previous slice answers |
| 55 | [ask-about-blog-posts](docs/features/ask-about-blog-posts/story.md) | Adds posts to the same search; the course scope must already exist so a one-course question can exclude posts |
| 56 | [question-usage-counts](docs/features/question-usage-counts/story.md) | Needs a question to count; study requests then record their use through it |
| 57 | [quiz-and-flashcards-from-notes](docs/features/quiz-and-flashcards-from-notes/story.md) | Reuses the search, the scope and the usage count |
| 58 | [summaries-from-notes](docs/features/summaries-from-notes/story.md) | Reuses the study route from the previous slice |
| 59 | [ask-several-courses](docs/features/ask-several-courses/story.md) | Smallest, and it stands on its own; it settles the course shape (a set) before a conversation has to carry it |
| 60 | [ask-follow-ups-in-a-chat](docs/features/ask-follow-ups-in-a-chat/story.md) | Turns the single answer into a thread; it settles what a turn is and what is sent for a follow-up before anything is stored |
| 61 | [saved-ask-conversations](docs/features/saved-ask-conversations/story.md) | Stores the thread whose shape the two slices before it fixed; the only slice with a new table, and it amends the "never stored" rule |
| 62 | [task-board-columns](docs/features/task-board-columns/story.md) | The section, its menu entry, the owner-only route pattern and the first tables; every other task-board slice sits inside it |
| 63 | [add-tasks-to-board](docs/features/add-tasks-to-board/story.md) | Tasks must exist before anything attaches to them; also makes "a column holding tasks cannot be removed" testable |
| 64 | [delete-a-task](docs/features/delete-a-task/story.md) | Early on purpose: every later child table must cascade on delete, so the delete exists to prove it |
| 65 | [tag-tasks](docs/features/tag-tasks/story.md) | Needed by the filters and carried on a recurring copy |
| 66 | [move-tasks-between-columns](docs/features/move-tasks-between-columns/story.md) | Brings the one drag-and-drop dependency; the done column and sprints build on moving |
| 67 | [task-checklists](docs/features/task-checklists/story.md) | Needed by recurring copies (items unticked) and Ask |
| 68 | [task-dated-notes](docs/features/task-dated-notes/story.md) | Needed by Ask; a recurring copy must not carry them |
| 69 | [task-time-tracking](docs/features/task-time-tracking/story.md) | Independent of the rest; a recurring copy must not carry its time |
| 70 | [task-estimates-and-points](docs/features/task-estimates-and-points/story.md) | The burndown counts points |
| 71 | [mark-a-done-column](docs/features/mark-a-done-column/story.md) | Finished state is needed by recurring, overdue, burndown and the Overview |
| 72 | [recurring-tasks](docs/features/recurring-tasks/story.md) | Needs finished state, checklist and tags to copy |
| 73 | [task-sprints](docs/features/task-sprints/story.md) | Needs tasks and a board to filter |
| 74 | [sprint-burndown](docs/features/sprint-burndown/story.md) | Needs sprints, points and finished state |
| 75 | [link-tasks-to-notes-and-posts](docs/features/link-tasks-to-notes-and-posts/story.md) | Reads study notes and posts; independent of the other task slices |
| 76 | [show-overdue-tasks](docs/features/show-overdue-tasks/story.md) | Introduces the Singapore day helper that the filter, card and reminder reuse; excludes finished tasks |
| 77 | [filter-the-board](docs/features/filter-the-board/story.md) | Needs tags and overdue |
| 78 | [overview-my-tasks-card](docs/features/overview-my-tasks-card/story.md) | Needs overdue, due this week and finished state |
| 79 | [turn-on-task-reminders](docs/features/turn-on-task-reminders/story.md) | Carries the service worker, the push key and the subscriptions; the sender needs a subscription to send to |
| 80 | [send-the-daily-task-reminder](docs/features/send-the-daily-task-reminder/story.md) | Needs subscriptions and the Singapore due-day rule; carries the cron and `web-push` |
| 81 | [ask-from-tasks](docs/features/ask-from-tasks/story.md) | Last, because task text is only complete once checklists and notes exist, and it amends rule 10 |
| 82 | [assistant-adds-task](docs/features/assistant-adds-task/story.md) | Carries everything the others reuse: the chat, the owner-only route, the Sonnet call and its stand-in, the proposal card, Approve and Reject, the failure message, and the amendments to the standing rules |
| 83 | [assistant-edits-and-deletes-tasks](docs/features/assistant-edits-and-deletes-tasks/story.md) | Settles the edit (old and new) and delete-confirm patterns on the section the first slice already covers |
| 84 | [assistant-manages-certifications](docs/features/assistant-manages-certifications/story.md) | First list section; reuses the edit and delete patterns, and proves saved versions and "public site unchanged until Publish" |
| 85 | [assistant-manages-other-lists](docs/features/assistant-manages-other-lists/story.md) | Same pattern across experience, projects and tech stack; small once certifications exist |
| 86 | [assistant-edits-profile](docs/features/assistant-edits-profile/story.md) | One record, edit only; reuses the list edit pattern |
| 87 | [assistant-drafts-blog-posts](docs/features/assistant-drafts-blog-posts/story.md) | Adds the draft rule and the post slug rule; independent of the two slices before it |
| 88 | [assistant-writes-study-notes](docs/features/assistant-writes-study-notes/story.md) | Last; a note save triggers the searching set-up, which the proposal must not bypass |
| 89 | [add-subscriptions](docs/features/add-subscriptions/story.md) | Carries the table, owner-only route, menu entry and form that every other subscriptions slice sits on |
| 90 | [change-and-delete-subscriptions](docs/features/change-and-delete-subscriptions/story.md) | Completes the store the assistant saves through; proves the confirmed-delete rule |
| 91 | [subscription-monthly-totals](docs/features/subscription-monthly-totals/story.md) | Needs rows to total; independent of renewals |
| 92 | [subscription-renewals-coming-up](docs/features/subscription-renewals-coming-up/story.md) | Introduces the next-renewal rule (month-end) that the reminder reuses |
| 93 | [subscription-renewal-reminders](docs/features/subscription-renewal-reminders/story.md) | Needs the next-renewal rule and extends the daily reminder |
| 94 | [assistant-manages-subscriptions](docs/features/assistant-manages-subscriptions/story.md) | Last: needs add, change and delete routes to save through |
| 95 | [manage-subscription-tags](docs/features/manage-subscription-tags/story.md) | First: carries the tag table, the owner-only tags route and the tag area every later slice uses |
| 96 | [tag-a-subscription](docs/features/tag-a-subscription/story.md) | Needs tags to exist; settles the link table so the assistant's six-value change cannot clear a tag |
| 97 | [filter-subscriptions-by-tag](docs/features/filter-subscriptions-by-tag/story.md) | Needs tagged subscriptions to filter |
| 98 | [set-monthly-income](docs/features/set-monthly-income/story.md) | Independent of tags; must exist before the chart can show income |
| 99 | [subscription-spend-pie](docs/features/subscription-spend-pie/story.md) | Needs tags on subscriptions and the income currency; brings the chart, the Recharts use and the standing-rule amendment |
| 100 | [subscription-pie-left-over](docs/features/subscription-pie-left-over/story.md) | Adds the Left over slice and over-budget message on the chart that exists |

Do not reorder or skip features without an explicit user request. Do not implement scenarios beyond what's written.

## Autonomous runs

An alternative to the interactive loop above, for a goal the user states once and does not want to be
asked about again (for example in a cloud session). Every rule in "Never violate" still holds, and the
guard hook is unchanged.

```
/ship-this "<feature>"      the usual way in: a short interview, then the skills below, hands-off, to a pull request
/agentic-intent <slug>      the user is interviewed once; writes docs/requirements/<slug>-intent.md
/agentic-discover <slug>    decomposes the goal, writes the stories ([auto] / [human: intent §N])
/agentic-run <slug>         design (one for the whole goal), spec, build, acceptance, thermos review; one branch, one pull request into develop
/agentic-accept <slug>      the intent's definition of done as end-to-end tests (run by /agentic-run)
```

- **The intent file is the user's whole input.** Its "Pre-approved decisions" (§4) are the only approvals an autonomous run may treat as the user's: a new dependency, an external service, or any other choice the pipeline would otherwise stop and ask about. Anything not listed still stops the run. Secret values are never in the file and never set by an agent (§7).
- **The agent decides what it would have asked.** Those decisions are tagged `[auto]`; what the intent rules is tagged `[human: intent §N]` and is never overridden. A story's non-goals and hard constraints (intent §3, §5) bind every slice. Append to the order table and `OVERVIEW.md`; never reorder.
- **One branch, one pull request.** All slices are committed on one feature branch, in order; the pull request targets `develop` and has a section per slice. A stop no intent decision settles (a task failed twice, two spec revisions used up, a failed feature review or intent acceptance, a rejected push) ends the run in a **draft** pull request carrying the failure digest and the pending slices; re-running the same command resumes from disk. A human merges.
- **Never** per-slice branches, stacked pull requests, a secret in the repo, a loosened test to pass a stop, or anything marked ready while acceptance or the thermos review is red or unrun.

## Per-feature loop

`/run-this <slug>` runs these in order; each can also be run on its own.

1. **Check status and the tree.** `git log --oneline --grep="^feat(<slug>)"` confirms the feature isn't already committed. The branch is a feature branch and the working tree is clean, apart from a story that was just written.
2. **`/spec-this <slug>`** → `docs/features/<slug>/spec.md` and `impact.md`, committed. Open questions are decided and tagged `[auto]`.
3. **`/do-this <slug>`** → runs every task of Section 8 in one session, then Completion. If the session dies, run the same command: the commit trailers say where to resume (`npm run factory -- brief <slug>`).
   - **Finishes** (every task ticked, `docs(<slug>): mark implementation complete` committed) → next feature. Report any `manual` checks left pending; they were never run.
   - **Blocked task.** A worker reports `BLOCKED` or a Stop-if condition → `npm run factory -- revise` has the spec writer decide it, commits the revised spec and discards the task's work, and the task restarts. No question to the user.
   - **Stops.** The reasons are listed in `docs/factory/conveyor.md` § Stops; each ends in a draft pull request and the run asks the user. Do not retry blindly. An answer that changes what is built goes in through `/spec-this <slug> revise`, then `/do-this <slug>`.
   - **Feature review.** After the last task, the build and the feature's own spec, one reviewer checks the whole feature's diff against the spec, including the tasks that had no reviewer. Blocking findings are fixed before the feature is marked complete.
4. **Pull request** → one pull request into `develop`, opened by `/run-this`, following `.github/pull_request_template.md`. A human merges.

Never let a failing build reach git history. Progress is derived from `git log` commit prefixes, not a status file.
