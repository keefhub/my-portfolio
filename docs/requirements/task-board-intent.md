# Intent: A private task board in the admin panel

- **Slug:** `task-board`
- **Owner:** Keith Lim, the site owner and the only user of this feature
- **Status:** ready

## 1. Goal

Give the owner a private, Jira-like board inside the admin panel where every one of their to-dos
lives, so nothing is forgotten or found late. Tasks sit in columns the owner names and arranges,
carry the detail the owner needs to do them (description, tags, priority, due date, checklist,
dated notes, time spent, estimate, sprint, links to their own notes and posts), repeat when they
are routine, show up on the panel's Overview when they need attention, and reach the owner as one
morning reminder in the browser when something is due. Nothing about it is ever visible on the
public site.

## 2. Business context

### 2.1 The problem today

The owner's to-dos are scattered across paper, phone notes and other apps. Things get forgotten or
found late, and nothing sits next to the site, study notes and blog posts the owner already works on
in the panel. There is no single list of what needs doing, no view of what is overdue, and no
reminder.

### 2.2 Why now, and what success looks like

The owner already works in the admin panel every day for the site and for study, so a board there is
the easiest place to form the habit of keeping every to-do in one place.

A month after it ships the owner opens the board most days, every to-do lives there, and no due date
was missed because the task was written somewhere else.

### 2.3 Users and their situation

One user: the site owner, signed in to the admin panel at a desk or on a phone, several times a day,
adding, moving and finishing tasks, and planning the day from the Overview and the morning reminder.
Nobody else uses it. Visitors to the public site are not affected and cannot see any of it.

### 2.4 Business rules

- Only the owner (the one verified Google account the panel already allows) may see, add, change,
  move or delete tasks, columns, tags, checklists, notes on a task, time entries and sprints.
- The owner adds, renames and removes the board's columns and orders tasks within and between them.
- A task delete asks for confirmation and is permanent, removing its checklist, notes, time entries
  and links with it.
- A column that still holds tasks cannot be removed until its tasks are moved elsewhere.
- Notes on a task are dated; the owner can add, edit and delete them.
- A recurring task (daily, weekly or monthly) creates its next copy, with the next due date, when the
  owner finishes it, and not before. The copy is fresh: same title, description, tags, priority,
  estimate, links and checklist items unticked; no notes, no time, not in a sprint.
- "Overdue", "due today" and the morning reminder count days in Singapore time.
- The morning reminder is sent at most once a day, at 08:00 Singapore time, only when at least one
  task is overdue or due that day, and only to browsers where the owner turned reminders on.
- A reminder holds task titles, due dates and a link to the board, and nothing else of a task.
- A task may link to the owner's study notes and blog posts (drafts too); each link opens the
  original in the panel.
- Task text (title, description, checklist items and notes on a task) may be sent to DeepInfra
  (search) and Anthropic (answers), and to no other service, so Ask can answer from it. Tags,
  priority, due date, column, time, estimate and sprint are not sent. Tasks are searched only for a
  question that names no course, the same rule blog posts follow. This amends standing rule 10 in
  `docs/features/OVERVIEW.md` §2 for task text only (owner ruling, this interview).
- Everything stays on free plans; no paid service is added.

### 2.5 What happens when it goes wrong

The owner's four worst outcomes, all of which must never happen:

- **Tasks seen by others:** a visitor or another Google account sees or changes any task, or a task
  appears on a public page, feed or sitemap.
- **Losing tasks:** a task, checklist item, note, time entry or link disappears without the owner
  deleting it, for example after a failed save or a column removal.
- **Push spam or strangers:** more than one reminder a day, a reminder with nothing due, or anyone
  but the owner able to trigger or receive one.
- **A bill:** anything that moves the site off the free plans of Vercel or Supabase or adds a paid
  service.

## 3. Non-goals

- No other people: no assignees, no sharing a task or the board, no second account.
- No email or text-message reminders; reminders are browser push only.
- No iPhone push and no "add to Home Screen" app for the panel (desktop and Android browsers only).
- No reminder schedule other than the one daily 08:00 Singapore reminder.
- No links shown on a note or a post back to the tasks that link to it.
- No task data on any public page, feed or sitemap, and no task in the Publish flow.
- No import from another tracker.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | `@dnd-kit` (core, sortable and utilities packages) | Moving tasks by drag and drop, with keyboard and touch support, on desktop and at 375 px | Buttons only plus the browser's own drag: weak on phones and for keyboard use | Adds to the admin panel's code only; never loaded by public pages |
| New dependency | `recharts` (owner ruling after discovery) | Draws the sprint burndown chart with axes, tooltips and light and dark styling from the panel's tokens | A hand-drawn chart: owner asked for a library | Adds to the admin panel's code only; never loaded by public pages |
| New dependency | `web-push` | Signs and encrypts browser push notifications on the server | Writing the push encryption by hand: error-prone | Server-side only |
| New environment variable | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET` (names only; the owner sets the values in Vercel for Production and SIT) | The push key pair identifies the site to browser push services; `CRON_SECRET` lets only Vercel's scheduler trigger the daily reminder. The site's settings go from nine to twelve | Email via a mail provider: owner chose push | Values are secrets, never in the repo, never logged; until they are set, reminders are off and everything else works |
| External service or provider | Browser makers' push services (Google, Mozilla, Microsoft) carry the encrypted reminder; DeepInfra and Anthropic also receive task text for Ask (§2.4) | Delivering the reminder; answering questions about tasks | Keeping tasks out of Ask: owner chose to include them | Push payloads are end-to-end encrypted; per-question cost of Ask rises slightly with task text |
| Data store, sign-in or hosting change | New private tables in the existing Supabase database for tasks, columns, tags, checklist items, notes on a task, time entries, sprints, links and push subscriptions, added through the normal migration route and created on first use; one Vercel Cron job daily at 00:00 UTC (08:00 Singapore); a service worker file served from the site but registered only by the admin panel | Storing the board; sending the morning reminder | A calendar-driven recurrence job: owner chose "next copy when finished" | Free plans only (Vercel Hobby allows one daily cron); no new service, sign-in or host |
| Other choice the agent would otherwise guess | The reminder runs from a route under `/api/admin/` that accepts only Vercel's `CRON_SECRET`, not the owner's sign-in | The API route families stay `/api/auth/*` and `/api/admin/*` | A third route family | The cron route never returns task data |

## 5. Hard constraints

- No visitor and no Google account but the owner's can read, add, change, move or delete any task,
  column, tag, checklist item, note on a task, time entry, sprint, link or push subscription; the
  server refuses every such request without the owner's sign-in, including one sent without the panel.
- No public page, feed, sitemap or `robots.txt` contains task data, and public pages load no board,
  drag-and-drop, push or service-worker code.
- Task text is sent only to DeepInfra and Anthropic, only for Ask, only for a question that names no
  course; tags, priority, due date, column, time, estimate and sprint are never sent; nothing of a
  task is sent anywhere else except a reminder's titles and due dates through the browser push service.
- No task, checklist item, note, time entry or link is lost without the owner's confirmed delete: a
  failed save keeps the owner's input and says so, and removing a column that holds tasks is refused.
- At most one reminder is sent per day; none is sent when nothing is overdue or due that day; only
  Vercel's scheduler with `CRON_SECRET` can trigger it, and it reaches only browsers the owner turned
  reminders on in the signed-in panel.
- A recurring task creates exactly one next copy per finish; finishing it twice by mistake (two
  clicks, two tabs) never creates two copies.
- Day boundaries for overdue, due today and the reminder are Singapore days.
- No paid service is added and nothing moves the site off the free plans of Vercel or Supabase.
- No secret value or the owner's email is committed, shown in a page or logged.
- Every board screen works at 375 px wide with no sideways scrolling and reads correctly in the light
  and dark themes (standing rule 9).
- Visitors see no change to the public site.

## 6. Definition of done

- [ ] Signed in as the owner, the panel has a Tasks section showing a board with columns; the owner can add, rename and remove a column, and removing a column that still holds tasks is refused with a message.
- [ ] The owner can add a task with a title, a markdown description, a priority, a due date and tags, and after a reload it is still there with every field.
- [ ] The owner can open an existing task and change its title, description, priority, due date and tags, and after a reload the changes are still there.
- [ ] The owner can create, rename, recolour and delete tags; a deleted tag disappears from every task that had it.
- [ ] The owner can move a task to another column and reorder it within a column by dragging, and also with the keyboard or on-screen controls at 375 px; the new place survives a reload.
- [ ] The owner can add, tick, untick, edit and remove checklist items on a task and sees how many are done.
- [ ] The owner can add, edit and delete dated notes on a task, shown newest or oldest first consistently.
- [ ] The owner can start and stop a timer on a task and add time by hand; the task shows its total time after a reload.
- [ ] The owner can give a task a points estimate and see the points total per column.
- [ ] The owner can create a sprint with a name, start and end date, put tasks in it, show only that sprint on the board, and see a burndown chart of what is left over the sprint's days.
- [ ] The owner can link a task to study notes and blog posts (drafts included), and each link opens the original in the panel.
- [ ] Finishing a daily, weekly or monthly recurring task creates exactly one fresh next copy with the next due date; finishing a non-recurring task creates none.
- [ ] Deleting a task asks for confirmation; after confirming, the task and its checklist, notes, time and links are gone; after cancelling, nothing changed.
- [ ] The board filters by tag, priority, overdue and text, and the filters can be combined and cleared.
- [ ] The Overview shows a "My tasks" card with overdue, due this week and in-progress counts or lists, and it opens the board.
- [ ] A task due yesterday in Singapore time shows as overdue; one due today does not.
- [ ] The owner can turn reminders on and off for the current browser; when the daily reminder runs with a task overdue or due today, that browser receives one notification listing titles and due dates and a link; when nothing is due, nothing is sent; a request to the reminder route without `CRON_SECRET` is refused.
- [ ] An Ask question that names no course can be answered from a task's title, description, checklist or notes and lists the task as a source that opens it; a question limited to a course never uses tasks.
- [ ] Every task route refuses a request without the owner's sign-in, and no public page, feed or sitemap contains any task title.
- [ ] Every board screen works at 375 px wide without sideways scrolling, in the light and the dark theme.

## 7. Human-only items

- Generate the push key pair once and set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in Vercel for Production and SIT.
- Choose a long random value and set `CRON_SECRET` in Vercel for Production and SIT.
- After the first deploy, turn reminders on in the browser(s) you want, allow notifications when the browser asks, and confirm a real reminder arrives at 08:00 Singapore time.
- Check in the Vercel dashboard that the daily cron job is listed and the project stays on the free plan.
- Merge the pull request into `develop`, check SIT, then promote to production.

## 8. Notes for the agent (optional)

- Follow the existing panel patterns: owner check first in every `/api/admin/*` route, server-only modules in `src/lib/server/`, tables created both by a migration and on first use, browser stores in `src/lib/admin/`, the stand-in database for Playwright.
- Which column counts as "finished" for recurring tasks and for the burndown is the agent's decision (for example, the owner marks one column as the done column); record it as `[auto]`.
- Due dates are calendar dates; keep formatting with `timeZone: "UTC"` (invariant 4) and compute "today" in `Asia/Singapore` separately.
- Tag colours are token names from a fixed set added to the admin token block, never raw colour values.
- Tasks are not part of Publish, the "not live" list or the public kept reads.
- Scale is one person: no concurrency, very long lists, bulk operations or multi-user work beyond what is stated. The double-finish rule in §5 is the one concurrency case that matters.
- Version history of tasks (like posts) is not asked for; leave it out.
