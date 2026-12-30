# Production release checklist: `develop` → `master`

Prepared 2026-12-30 against `develop` at `301c248`. Production (`master`) is at `53d279f`, 2026-08-10.

This is the first release of the database-backed site. `master` still holds the old static site, with no
migrations folder and no `vercel.json`. The merge has no conflicts and its result equals `develop` exactly.

**Status: not ready. B2 and B4 in section 1 are still open.**

## 1. Blockers

- [x] **B1. The production address.** Done 2026-12-30: `thegoldenpothos.xyz` used to redirect to `www.`, which would
  have broken Google sign-in. It now answers directly, so the return address will match the documented one.
- [ ] **B2. Image upload was blocked by the security header.** Fixed in `vercel.json`: `connect-src` now allows
  `https://*.supabase.co`. Still to do: merge the fix into `develop` and upload one image on SIT.
- [x] **B3. Production content.** The owner confirmed on 2026-12-30 that the production database is empty, so script 3
  has nothing to overwrite.
- [ ] **B4. Avoid a blank first page.** Vercel's build and the migrations start together on the merge, and nothing
  makes the build wait. A build against an empty database succeeds, and it also *keeps* the empty result: in a test,
  rebuilding after the scripts had run still gave a blank page, because the kept reads outlive a rebuild. The kept
  reads are stored per `POSTGRES_URL`, so the first build must not see the real one.
  **Fix, before the merge (Vercel):**
  - [ ] leave `POSTGRES_URL` unset for Production until step 5 of section 5;
  - [ ] turn off automatic assignment of the production domain (Settings → Environments → Production).

## 2. Should fix

- [x] `Access-Control-Allow-Origin` in `vercel.json` named the `.dev` domain; it now names the site's own address.
- [ ] `next` 16.2.6 has published advisories, rated critical overall; npm's fix is 16.5.3. Some do not apply (no
  middleware, image optimisation off). The Server Actions denial of service is the relevant one, because the sign-in
  page is public. The version bump needs the owner's approval. Production dependencies in total: 1 critical, 7 high,
  2 moderate.
- [x] `NEXT_PUBLIC_STAGING` is now documented and approved, so the policy tests that failed on it pass.
- [ ] Four older tests fail on `develop` because of the `blueprints/` folder added in pull request #55, not because of
  the site: two find its Markdown files, two its throwaway `localhost` database address. A fifth, `customizable-admin-navigation-acceptance` ACC-17, fails because it compares `vercel.json` and the
  approved list with an old commit. They are not a merge gate.
- [ ] The security header shows images only from the site itself and Supabase. A badge or a post image linked from
  another address will not appear; upload it to the image library instead.
- [ ] The two old posts, `/blog/hello-world/` and `/blog/building-portfolio-nextjs/`, are in no migration and will
  return 404. Re-enter them in the panel or accept it. Old text: `git show origin/master:content/blog/<slug>.md`.
- [ ] The "Code Scanning" workflow is disabled for inactivity. Re-enable it in GitHub → Actions.

## 3. Accounts and settings (owner)

These could not be read from the repository or this session.

**Supabase (production project)**

- [ ] It is a separate project from SIT, is not paused, and runs Postgres 15 or later (script 29 needs it).
- [ ] The `vector` extension is available (scripts 5, 6 and 23).
- [ ] A backup is taken just before the merge, if the database holds anything:
  `pg_dump "<session pooler url>" -Fc -f before-release.dump`

**GitHub**

- [ ] Environment `production` has the secret `SUPABASE_DB_URL`: the *production* Session pooler string, port 5432.
- [ ] Optional: a required reviewer on `production`, to approve the migrations by hand.

**Google sign-in app**

- [ ] `https://thegoldenpothos.xyz/api/auth/callback/google` is a listed return address.
- [ ] The app is published, or the owner's account is a test user.

**Vercel, Production scope**

- [ ] `AUTH_SECRET`: its own value, not SIT's
- [ ] `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`
- [ ] `ADMIN_EMAIL`: the owner's Google address
- [ ] `POSTGRES_URL`: the *production* transaction pooler. Have it ready, but **set it only in step 5 of section 5** (B4)
- [ ] `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: the *production* project
- [ ] `DEEPINFRA_API_KEY` and `ANTHROPIC_API_KEY`: search, Ask, Study and the assistant
- [ ] `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `CRON_SECRET`: optional; reminders stay off until all three are set
- [ ] `NEXT_PUBLIC_STAGING` is **not** set, or production is hidden from search engines

## 4. SQL scripts that will be deployed

All 33 files in `supabase/migrations/`, in this order. `database.yml` applies them on the merge; do not run them by
hand. A script already recorded in the production database is skipped. The workflow prints the pending list first.

Only scripts 2 and 3 write content. No script deletes rows or drops anything. Every new table has row level security
on with no policy, so only the server connection reads it.

| # | File | What it does |
| --- | --- | --- |
| 1 | `20261202000000_baseline_schema.sql` | Creates `profile`, `images`, `experience`, `projects`, `certifications`, `tech_categories`, `blog_posts`, `publish_state`, `entry_versions` |
| 2 | `20261202010000_seed_site_content.sql` | **Content.** Fills the profile and the four lists, each only if empty |
| 3 | `20261202020000_merge_site_content.sql` | **Content, overwrites.** Replaces the profile and matching entries, adds missing ones: 1 profile, 4 experience, 4 tech categories, 6 projects, 3 certifications |
| 4 | `20261205000000_study_notes.sql` | Creates `study_notes` |
| 5 | `20261206000000_note_search_parts.sql` | Enables `vector`; creates `study_note_parts` |
| 6 | `20261206010000_post_search_parts.sql` | Creates `post_search_parts` |
| 7 | `20261206020000_usage_counts.sql` | Creates `usage_counts` |
| 8 | `20261206030000_ask_chats.sql` | Creates `ask_chats`, `ask_chat_turns` |
| 9 | `20261208000000_task_columns.sql` | Creates `task_columns`, `task_board` |
| 10 | `20261208010000_tasks.sql` | Creates `tasks` |
| 11 | `20261208020000_task_tags.sql` | Creates `task_tags`, `task_tag_links` |
| 12 | `20261208030000_task_positions.sql` | Adds `tasks.position` |
| 13 | `20261208040000_task_checklist_items.sql` | Creates `task_checklist_items` |
| 14 | `20261208050000_task_notes.sql` | Creates `task_notes` |
| 15 | `20261208060000_task_time.sql` | Creates `task_time_entries`, `task_timers` |
| 16 | `20261208070000_task_points.sql` | Adds `tasks.points` |
| 17 | `20261208080000_task_done_column.sql` | Adds `tasks.finished_on`, `task_board.done_column_id`, `task_board.done_decided` |
| 18 | `20261208090000_task_repeats.sql` | Creates `task_repeats` |
| 19 | `20261208100000_task_sprints.sql` | Creates `task_sprints`, `task_sprint_links` |
| 20 | `20261208110000_task_links.sql` | Creates `task_links` |
| 21 | `20261209010000_push_subscriptions.sql` | Creates `push_subscriptions` |
| 22 | `20261209020000_reminder_runs.sql` | Creates `reminder_runs` |
| 23 | `20261209030000_task_search_parts.sql` | Creates `task_search_parts` |
| 24 | `20261212000000_subscriptions.sql` | Creates `subscriptions` |
| 25 | `20261213010000_subscription_tags.sql` | Creates `subscription_tags` |
| 26 | `20261213020000_subscription_tag_links.sql` | Creates `subscription_tag_links` |
| 27 | `20261213030000_subscription_income.sql` | Creates `subscription_income` |
| 28 | `20261215010000_spending_cards.sql` | Creates `spending_cards` |
| 29 | `20261215020000_spending_amounts.sql` | Creates `spending_amounts` (needs Postgres 15+) |
| 30 | `20261215030000_subscription_payments.sql` | Creates `subscription_payments` |
| 31 | `20261216010000_admin_bottom_bar.sql` | Creates `admin_bottom_bar` |
| 32 | `20261218010000_spending_offsets.sql` | Creates `spending_offsets` |
| 33 | `20261220010000_study_note_parent.sql` | Adds `study_notes.parent_id` and its index |

## 5. Release steps

1. [ ] Sections 1 and 3 are done, and the fixes are merged into `develop` and checked on SIT: sign in, upload an
   image, save, Publish.
2. [ ] The owner opens a pull request from `develop` into `master` (no other source is accepted). "Build and lint",
   "Only develop merges into master" and "Validate migrations" are green.
3. [ ] Merge it with a merge commit.
4. [ ] GitHub → Actions → "Database migrations": **Deploy to production** is green, and the pending list matches
   section 4.
5. [ ] Only then, in Vercel, set `POSTGRES_URL` for Production and redeploy the production build without the build cache.
6. [ ] Open that deployment's own address: the profile, experience, projects and certifications show. If it is blank,
   the empty result was kept: purge the project's Data Cache in Vercel's settings and redeploy. Do not promote a blank
   page.
7. [ ] Promote it to the production domain.
8. [ ] Sign in at `/bright-warm-greenhouse/`, check the content, press **Publish**, and load the home page twice (the
   first load may still show the old copy).

## 6. Checks after release

- [ ] `/`, `/blog/`, one post, `/rss.xml` and `/sitemap.xml` load, with no console errors, in light and dark, on a
  phone.
- [ ] `/robots.txt` allows crawling and names the sitemap; the home page has no `noindex`.
- [ ] `https://thegoldenpothos.xyz/` still opens without a redirect to `www`.
- [ ] Another Google account is refused by the panel.
- [ ] Signed out, `/api/admin/profile/` answers 401.
- [ ] An image uploads and displays.
- [ ] A test note becomes searchable, and Ask answers from it.
- [ ] Vercel lists the daily cron (00:00 UTC, 08:00 Singapore); if reminders are on, one arrives the next morning
  when a task or renewal is due.
- [ ] Vercel's logs show no `[database]` errors, secrets or email addresses.

## 7. Rollback

- **Site:** Vercel → Deployments → the current production deployment → Instant Rollback. The old site does not use
  the database, so it works whatever state the database is in.
- **Database:** leave the new tables; the old site ignores them. Restore the backup only if script 3 replaced content
  you need.
- **A failed migration:** that file is undone and the ones before it stay. Do not promote. Fix forward with a new
  migration through `develop`; never edit a merged one.

## 8. What was checked, and what was not

| Check | Result |
| --- | --- |
| CI on `develop` `301c248`: build and lint, validate migrations, deploy to SIT, Vercel | Pass |
| Typecheck, `lint:new` and build, run again | Pass |
| `e2e/repo-policy.spec.ts` | 8 of 8 pass, with the new check of the security headers |
| SIT database | Up to date with all 33 scripts |
| SIT public pages, feeds and signed-out refusals | Pass |
| SIT sign-in button reaches Google with SIT's return address | Pass; the sign-in itself was not completed |
| All 33 scripts on an empty scratch Postgres 16 with `vector`, through the Supabase CLI | Pass |
| Scripts on a scratch Postgres 16 holding edited content (30 of 33; it had no `vector`) | Apply twice cleanly; script 3 overwrote the edits and kept an unlisted project |
| `https://thegoldenpothos.xyz/` | Opens directly; still the old static site, as expected |
| Build against an empty database | Passes, with a blank home page (B4) |
| Then the scripts, then a rebuild that keeps the cache | Still blank (B4); correct once the cache is cleared |
| Build without `POSTGRES_URL`, then the scripts, then a rebuild with it | Correct: this is the order in section 5 |
| Build with the database unreachable | Fails, so nothing is deployed |

**Not checked:** the production database's contents, the settings in Vercel, GitHub, Google and Supabase, and
most of the feature specs.
