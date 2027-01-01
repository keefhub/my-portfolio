# Intent: The admin panel works like a real CMS

- **Slug:** `cms-admin-redesign`
- **Owner:** Keith Lim, the site owner and its only author
- **Status:** ready

## 1. Goal

Make the owner-only admin panel at `/bright-warm-greenhouse/` feel and work like a real content
management system, at a desk and on a phone. The owner should see all their content at a glance and
reach any entry quickly. They should be able to tell what is live and what is still waiting for
Publish, and to write and date content without typing formats by hand. Edits should never be lost, and
earlier saves should be easy to restore. Visitors to the public site see no change.

## 2. Business context

### 2.1 The problem today

The panel is one narrow card: a stack of identical buttons, with the chosen editor opening underneath.
Every action (edit, move, delete, publish) looks the same.

- **Finding things takes too many taps.** There is no list view to scan all entries, and no way to jump
  straight to one.
- **The owner can't tell what is live.** Nothing shows whether a post is a draft, or whether saved edits
  have reached the public site yet.
- **Phone editing is awkward.** The layout is cramped and every button looks the same.
- **Dates are typed by hand.** Post dates as `YYYY-MM-DD` and Experience year and duration as free text
  cause mistakes and inconsistent wording.
- **Edits are only kept when Save is pressed.** There is no way back to an earlier version.

### 2.2 Why now, and what success looks like

Every content section is now stored in the database and published from the panel, so the panel is the
only way the owner keeps the site current. Its usability now decides how often the site gets updated.

Success a month from now:

- the owner comfortably edits and publishes from their phone, not only at a desk;
- any entry can be reached and opened for editing within three taps or clicks from opening the panel.

### 2.3 Users and their situation

- **The owner** is the only user. They edit a few times a month, at a desk or on a phone, often in short
  sessions.
- **Visitors** (recruiters, hiring managers, blog readers) do not use the panel. They must see exactly
  the same public site as before.
- **Anyone else** must not be able to get in, even if they find the panel's address.

### 2.4 Business rules

- Only the owner's Google account can see the panel's content or change anything. This is unchanged.
- Saving, autosaving and restoring an earlier version change only the saved content. The public site
  changes only when the owner presses Publish, or at a code deploy.
- A draft blog post is never public.
- An existing entry saves itself a couple of seconds after the owner stops typing, provided it passes
  its checks. A brand-new entry or post is created only when the owner first presses Save; after that it
  saves itself too.
- Each entry, post and the profile keep their last 20 saved versions; older ones are dropped. Only the
  owner can see them. Restoring a version makes it the current saved content.
- The panel remembers when the owner last published, so it can show how many saved changes are not yet
  live. That count stays correct after a reload or on another device.
- Every delete asks for confirmation first. A confirmed delete is permanent.
- Blog posts are written in a visual editor but stored as Markdown, as today.
- Experience dates are picked as months. The public year and duration text are generated from them when
  the entry is saved.

### 2.5 What happens when it goes wrong

- Unsaved edits are lost silently because the owner navigated away, reloaded or closed the tab.
- Something goes live without the owner pressing Publish, or a draft post becomes public.
- Someone other than the owner sees or changes content.
- A mis-click deletes an entry without confirmation.
- The new editor quietly changes how an existing post looks on the public site.
- Existing Experience entries change their public wording without the owner saving and publishing them.

## 3. Non-goals

- Any change to what visitors see on the public pages, `/rss.xml` or `/sitemap.xml`, for unchanged
  content.
- Scheduled publishing; Publish happens only when the owner presses it.
- Other users, invited editors or permission levels.
- Image editing, cropping, resizing or format conversion.
- A visual editor for anything other than blog post bodies.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | Milkdown (its core, Markdown preset and the plugins the editor needs) for the blog post body, loaded only in the admin panel | The owner wants a visual editor while posts stay stored as Markdown. Milkdown is built on the same Markdown parser family the site already uses, so posts survive editing best | Tiptap: Markdown is an add-on, so unusual Markdown or raw HTML may be rewritten on save. Keeping only Write/Preview: the owner wants a visual editor | Free (MIT). The panel's download grows. A post whose raw HTML the visual view cannot keep is edited in the Markdown view instead |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | Three additions to the existing Supabase database, owner-only: (a) the time of the last successful Publish; (b) a version history keeping the last 20 saves of each entry, post and the profile; (c) start month, end month and "still there" stored on each Experience entry alongside its existing year and duration text | (a) lets the panel count changes that are not yet live; (b) gives undo across saves with autosave; (c) lets month pickers replace free-text dates while the public site keeps reading the same text | (a) dropping the count, or counting only in the browser (wrong after a reload); (b) unlimited or 30-day history (grows without bound); (c) converting all entries at once and changing the public site (more to break, same result) | Stays on the free plan; history is bounded at 20 saves per item. No change to sign-in or hosting |
| Other choice the agent would otherwise guess | Tests from earlier admin features may be updated to find buttons and fields in the new layout | The redesign renames and moves controls | Keeping every old button label (would hold the design back) | Each updated test must still check the same behaviour; none is removed, skipped or weakened |

## 5. Hard constraints

- Only the owner's signed-in account can see panel content or use any admin endpoint. Signed out, or as
  another account, nothing from the database is shown.
- Saving, autosaving or restoring a version never changes a public page, `/rss.xml` or `/sitemap.xml`
  until the owner presses Publish.
- A draft blog post never appears on a public page, `/rss.xml` or `/sitemap.xml`.
- No delete happens without a confirmation the owner accepted; cancelling leaves the item in place.
- Leaving an editor with unsaved changes (another section, a reload, closing the tab) always asks first.
  Choosing to stay keeps the edits.
- For unchanged content, the public pages, `/rss.xml` and `/sitemap.xml` produce the same output as
  before this run.
- Opening an existing post and saving it without edits leaves its public rendering unchanged.
- An existing Experience entry's public year and duration text change only when the owner saves that
  entry and then publishes.
- Public pages load no admin, editor or sign-in code.
- Blog posts are stored as Markdown. The repository holds no site content.
- At most 20 versions are kept per entry, post and the profile. Versions are never readable without the
  owner's sign-in.
- No new environment variable, external service or paid plan. The only new library is Milkdown.
- The panel is styled only with the colour tokens in `src/app/globals.css`, in light and dark themes.
- Dates are calculated and shown in UTC, so the same date shows wherever the browser is.
- Every panel screen works at 375 pixels wide with no sideways scrolling.
- No secret, password or `.env` value is committed or read.

## 6. Definition of done

- [ ] Signed in as the owner at 1280 pixels wide, a side menu lists Overview, Profile, Experience,
  Projects, Certifications, Tech stack, Posts and Images, with each list section's entry count.
- [ ] At 375 pixels wide, the same sections are reachable from a bottom bar and a menu, and no panel
  screen scrolls sideways.
- [ ] From opening the panel, any existing entry's editor opens within three clicks or taps.
- [ ] Typing part of an entry's title in the panel search lists it, whatever its section, and choosing
  the result opens it.
- [ ] Each list section shows all its entries with their title and key details. Posts show Draft or
  Published and can be filtered by status.
- [ ] Entries can be reordered by dragging, and with move controls using a keyboard or on a phone. After
  Publish the public site shows the new order.
- [ ] The editor shows whether the current entry has unsaved changes or is saved.
- [ ] A few seconds after the owner stops typing in an existing entry, the change is saved without
  pressing Save. An edit that fails a check is not saved and shows its message.
- [ ] Leaving an editor with unsaved changes asks first, and choosing to stay keeps the edits.
- [ ] The owner can open an entry's history, see up to its last 20 saves, and restore one. Restoring
  does not change the public site until Publish. After a 21st save, the oldest version is gone.
- [ ] Next to Publish the panel shows how many saved changes are not yet live, and the overview lists
  them. After a successful Publish this shows none plus the last publish time, also after a reload.
- [ ] When Publish fails, the panel says so and the not-live count is unchanged.
- [ ] A post body is written in a visual editor (headings, bold, italics, lists, links, code and images
  from the library), with a switch to a Markdown view. The saved post renders on its public page as
  written.
- [ ] An existing post opened and saved without edits renders the same on its public page.
- [ ] A post's date is chosen from a calendar, by mouse or keyboard, without typing it. The public page
  shows the same date whatever the browser's time zone.
- [ ] An Experience entry's start and end are chosen as months, with an "I still work here" switch. An
  end before the start and months in the future cannot be chosen. The public timeline then shows
  generated text such as "Jun 2022 – Feb 2024" or "Mar 2024 – present".
- [ ] An existing Experience entry with recognisable year and duration text opens with its months
  pre-filled. One that is not recognisable shows its current text and empty pickers. Its public text
  is unchanged until it is saved and published.
- [ ] The images section shows each image with its size, dimensions and where it is used. Uploading by
  drag and drop or by browsing keeps the existing type and 5 MB limits.
- [ ] Every panel screen reads correctly in both the light and the dark theme.
- [ ] Every test from earlier admin features still passes, checking the same behaviour as before.

## 7. Human-only items

- Try the panel on your own phone and judge whether editing and publishing there feels comfortable.
- Judge the look against the sketch, `docs/design/cms-sketch.html`.
- Before the first Publish after merging, check that each existing Experience entry's pre-filled months
  are right.
- Review the decisions the run tagged `[auto]` in the pull request, and merge it.

## 8. Notes for the agent (optional)

- The visual reference is the clickable sketch at `docs/design/cms-sketch.html`: sidebar and top bar
  with search and Publish, list tables that become cards on a phone, an editor with a side panel and a
  save bar, a calendar and month pickers that open from the bottom of the screen on a phone, and an image
  gallery. Follow its structure; it is a sketch, not a pixel spec.
- `lucide-react` is already installed for icons. Build the date and month pickers without a new library.
- Content is stored as JSON per record, and each list table already has an `updated_at` column. New keys
  need no table change, and the not-live count can compare edit times with the last publish time.
- Follow the existing list pattern (`ListEditor`, `createHttpListStore`, `createListService`) and keep
  every admin entry point under `/api/admin/*`, with the owner check first.
- Raw HTML in posts is trusted. If the visual view cannot keep a post's raw HTML unchanged, open that
  post in the Markdown view.
- A new post's slug is fixed at its first save, so autosave starts only after the first manual Save.
- One owner, a few edits a month: settle concurrency and scale the simple way (the last save wins).
