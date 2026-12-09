# A private task board in the admin panel: intent acceptance

- **Intent:** `docs/requirements/task-board-intent.md`

Intent lines are numbered in order: `§5.n` is the n-th hard constraint, `§6.n` the n-th definition-of-done line, `§7.n` the n-th human-only item. Tests are in `e2e/task-board-acceptance.spec.ts` and run against the built site served by `next start`, with the stand-in database, search, answer and push services of `playwright.config.ts` and a signed session cookie for the owner and for another account. Run: `npx playwright test e2e/task-board-acceptance.spec.ts`.

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | The Tasks section shows the columns; the owner adds, renames and removes one; removing a column that holds tasks is refused with a message | E2E-ACC-01 | automated |
| §6.2 | A task added with title, markdown description, priority, due date and tag shows every field after a reload | E2E-ACC-02 | automated |
| §6.3 | Changing title, description, priority, due date and tags of an existing task survives a reload | E2E-ACC-03 | automated |
| §6.4 | Tags are created, renamed, recoloured and deleted; a deleted tag leaves every task | E2E-ACC-04 | automated |
| §6.5 | A task moves between columns by keyboard drag at desktop width and by on-screen controls at 375 px, reorders within a column, and keeps its place after a reload | E2E-ACC-05 | automated |
| §6.5 | A task is dragged with the mouse pointer to another column and within a column and keeps its place after a reload | E2E-ACC-34 | automated |
| §6.5 | Drag with a finger on a real phone touch screen | — | manual: the feel of a real touch drag on a real phone cannot be judged by a headless browser; pointer drag, keyboard drag and on-screen controls are automated |
| §6.6 | Checklist items are added, ticked, unticked, edited and removed and the done count shows on the task and the card | E2E-ACC-06 | automated |
| §6.7 | Dated notes are added, edited (marked edited) and deleted, always listed newest first, also after a reload | E2E-ACC-07 | automated |
| §6.8 | A timer starts (a second start is refused), stops with the elapsed minutes, hand time is added, and the total shows after a reload | E2E-ACC-08 | automated |
| §6.9 | A points estimate is kept and each column shows its points total; an out-of-range estimate is refused | E2E-ACC-09 | automated |
| §6.10 | A sprint is created on the screen, tasks are put in it, the board shows only that sprint, and the burndown shows points left per Singapore day | E2E-ACC-10 | automated |
| §6.11 | A task links to a study note and a draft post and each link opens the original in the panel; the same original twice is refused | E2E-ACC-11 | automated |
| §6.12 | Finishing a daily, weekly or monthly task makes exactly one fresh copy with the next due date (title, description, tags, priority, estimate, links, unticked checklist; no notes, time or sprint); a plain task makes none | E2E-ACC-12 | automated |
| §6.13 | Delete asks first; cancel changes nothing; confirm removes the task and its checklist, notes, time and links and leaves another task's untouched | E2E-ACC-13 | automated |
| §6.14 | The board filters by tag, priority, overdue and text; the filters combine and clear | E2E-ACC-14 | automated |
| §6.15 | The Overview shows a My tasks card with overdue, due this week and in-progress titles and Open Tasks opens the board | E2E-ACC-15 | automated |
| §6.16 | A task due yesterday in Singapore time is overdue and one due today is not, also while UTC is still the day before | E2E-ACC-16 | automated |
| §6.17 | The owner turns reminders on and off for the browser (stand-in push objects); the daily run sends that browser one notification with titles, due dates and the board link | E2E-ACC-17 | automated |
| §6.17 | When nothing is overdue or due the run sends nothing; a request without `CRON_SECRET`, with a wrong one, or with the owner's cookie is refused | E2E-ACC-18 | automated |
| §6.17 | A real notification reaches a real browser from the real browser push service | — | manual: real push delivery is not reachable from the test run; the stand-in push service and the encrypted-send path are what the tests observe |
| §6.18 | An Ask question that names no course is answered from a task's text and lists it as a task source that opens the task | E2E-ACC-19 | automated |
| §6.18 | A question limited to a course never reads or sends tasks | E2E-ACC-20 | automated |
| §6.18 | Answers from the real search and answer services with real pgvector ranking | — | manual: real DeepInfra, Anthropic and pgvector are not reachable; the stand-in services are observed |
| §6.19 | Every task route and the reminder routes refuse a visitor (401) and another account (403) for every method, and no public page, feed, sitemap or public script holds a task title | E2E-ACC-21 | automated |
| §6.20 | The Overview, board, opened task, task form, filters, tag manager, sprint view and burndown fit 375 px without sideways scrolling in both themes | E2E-ACC-22 | automated |
| §6.20 | The screens look right to a person in both themes | — | manual: visual judgement; only width and text contrast are automated |
| §5.1 | A visitor and another Google account are refused every read and write on tasks, columns, tags, checklists, notes, time, sprints, links and push subscriptions, a request without the panel included, and the stored data is byte-for-byte unchanged | E2E-ACC-23 | automated (negative) |
| §5.1 | Sign-in with the real Google account | — | manual: real Google sign-in is not reachable; the signed session cookie stands in for it |
| §5.2 | Public pages, feeds, sitemap and robots.txt hold no task, tag, sprint or subscription data and public scripts carry no board, drag-and-drop, chart, push or service-worker code | E2E-ACC-24 | automated (negative) |
| §5.3 | Task text goes only to the search and answer services and only for a no-course question; tags, priority, due date, column, sprint, time and estimate are never sent; a course question sends no task text; the reminder holds titles and due dates only; the server code names no other outside host | E2E-ACC-25 | automated (negative) |
| §5.4 | A failed save keeps the typed input and says so, a failed move puts the task back, a failed delete or move at the server changes nothing, and removing a column that holds tasks is refused | E2E-ACC-26 | automated (negative) |
| §5.5 | No reminder without a subscription; a burst of triggers on one Singapore day sends one; the next day sends the next; none when nothing is due or all is finished; refused triggers send nothing; only opted-in browsers receive it | E2E-ACC-27 | automated (negative) |
| §5.6 | Finishing a recurring task twice (concurrent requests, two tabs, finish, undo, finish) never makes a second copy | E2E-ACC-28 | automated (negative) |
| §5.7 | Overdue, due today, due this week, the reminder's due set and the finish day use Singapore days when UTC is a day behind | E2E-ACC-29 | automated (negative) |
| §5.8 | The dependencies, the one daily cron and the settings read are exactly the approved set and no paid service package is present | E2E-ACC-30 | automated (negative) |
| §5.8 | The Vercel and Supabase accounts stay on the free plans | — | manual: billing state is only visible in the vendors' dashboards (§7.4) |
| §5.9 | No secret value of the run or the owner's email is in the repository, any public page, the panel page, a refusal or an error answer | E2E-ACC-31 | automated (negative) |
| §5.9 | No secret value of the run or the owner's email is written to the server's own log after refusals, errors and database failures (the test starts a second `next start` with its output in a file and searches it) | E2E-ACC-35 | automated (negative) |
| §5.10 | The Overview card and Tasks screen fit 375 px and their text has at least 4.5:1 contrast in both themes | E2E-ACC-33 | automated (negative) |
| §5.11 | The public pages answer as before, with no Tasks link, route, sitemap entry or robots.txt line | E2E-ACC-32 | automated (negative) |
| §7.1 | Generate the push key pair and set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in Vercel | — | manual: human-only secret set in Vercel |
| §7.2 | Choose and set `CRON_SECRET` in Vercel | — | manual: human-only secret set in Vercel |
| §7.3 | Turn reminders on in a real browser, allow notifications and confirm a real reminder arrives at 08:00 Singapore time | — | manual: real push delivery and a real clock |
| §7.4 | Check the daily cron is listed in the Vercel dashboard and the project stays on the free plan | — | manual: vendor dashboard |
| §7.5 | Merge into `develop`, check SIT, promote to production | — | manual: human decision |

## Test fixes

None.

## Open findings

None.
