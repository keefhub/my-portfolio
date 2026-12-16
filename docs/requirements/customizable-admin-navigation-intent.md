# Intent: Customizable admin navigation

- **Slug:** `customizable-admin-navigation`
- **Owner:** Keith (site owner)
- **Status:** ready

## 1. Goal

The admin panel's navigation fits how the owner works. On a phone, the owner chooses which sections (one to
four) sit on the bottom bar and in what order, and that choice follows them to every device. On a desktop, the
side menu is easier to scan because its sections are shown in two headed groups, the site's content and the
owner's personal tools, instead of one long list of eleven.

## 2. Business context

### 2.1 The problem today

The phone's bottom bar is fixed to Overview, Profile, Posts and Images, but the owner uses other sections most
often on a phone (such as Tasks or Subscriptions) and has to open the Menu every time. On a desktop, the side
menu is one flat list of eleven sections that mixes public-site content with personal tools, so finding a
section takes longer than it should.

### 2.2 Why now, and what success looks like

The panel has grown from site editing into personal tools (knowledge base, tasks, subscriptions), so the fixed
bar and the flat list no longer fit. Success: the owner reaches their most-used sections from the phone's bar in
one tap, sees the same bar on every device, and finds a section in the desktop menu by its group heading.

### 2.3 Users and their situation

Only the site owner, signed in to the admin panel, on a phone (bottom bar and Menu sheet) and on a desktop (side
menu), several times a day. Visitors to the public site are not affected.

### 2.4 Business rules

- The owner chooses 1 to 4 sections for the bottom bar, from any of the panel's sections, in the owner's own order.
- The Menu button is always the last button on the bottom bar and cannot be removed.
- Until the owner saves a choice, or when the saved choice cannot be read, the bar shows today's default: Overview, Profile, Posts, Images.
- The bar choice is saved for the owner and is the same on every device and browser.
- If saving the bar choice fails, the panel says it was not saved and the bar keeps its previous layout.
- The desktop side menu shows the sections under two headings: "Site content" (Overview, Profile, Experience, Projects, Certifications, Tech stack, Posts, Images) and "Personal" (Knowledge base, Tasks, Subscriptions).
- The phone's Menu sheet lists the sections under the same two headings.
- Only the signed-in owner may read or change the bar choice.

### 2.5 What happens when it goes wrong

The worst outcomes: a section becoming unreachable, the menu losing its counts or current-section highlight,
someone other than the owner reading or changing the layout, or the public site changing. None of these may
happen.

## 3. Non-goals

- The owner reordering or renaming the side menu's sections or groups (the groups are fixed).
- Hiding sections from the side menu or the Menu sheet.
- More than four sections, or zero sections, on the bottom bar.
- Any change to the public site, Publish, global search, or the sections themselves.
- Customizing anything else about the panel (themes, icons, labels).

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | One new small store in Supabase for the owner's bottom-bar choice, added by a new migration and on first use, like the other panel settings, read and written through a new owner-only route under `/api/admin/` | The owner chose that the same bar shows on every device | Saving in each browser only (owner ruled it out: layout would differ per device) | One more table in Supabase; never published |
| Other choice the agent would otherwise guess | None | | | |

## 5. Hard constraints

- Only the signed-in owner can read or change the bar choice; anyone else gets no access, and no public page reads it.
- The public site (home page, blog, feeds, sitemap) is unchanged and nothing about the bar choice is published or tracked by Publish.
- Every section is always reachable from the side menu and from the Menu sheet, whatever is on the bar.
- The side menu and the Menu sheet keep their entry counts and current-section highlight.
- The bottom bar never shows fewer than 1 or more than 4 sections besides Menu, and Menu is always last.
- A bar choice that cannot be read shows the default bar; a save that fails changes nothing and says so.
- No new dependency, setting or outside service is added.

## 6. Definition of done

- [ ] On a desktop, the side menu shows the heading "Site content" above Overview, Profile, Experience, Projects, Certifications, Tech stack, Posts and Images, and the heading "Personal" above Knowledge base, Tasks and Subscriptions, in that order.
- [ ] On a phone, the Menu sheet shows the same two headings with the same sections.
- [ ] With no saved choice, the phone's bottom bar shows Overview, Profile, Posts, Images and then Menu.
- [ ] On a phone, the owner picks 1 to 4 sections and their order, saves, and the bottom bar shows exactly those sections in that order, followed by Menu.
- [ ] After a reload, in another browser, the bottom bar shows the saved choice.
- [ ] The owner cannot save zero or more than four sections.
- [ ] When the saved choice cannot be read, the bottom bar shows the default; when a save fails, the panel says it was not saved and the bar is unchanged.
- [ ] A request to the bar-choice route without the owner's sign-in is refused, and the public pages are unchanged.
- [ ] The side menu's counts and current-section highlight still show after the regrouping.

## 7. Human-only items

- Checking the new layout on the owner's real phone and desktop after the merge to `develop` (SIT).

## 8. Notes for the agent (optional)

- Inferred, not said by the owner: problem, why now and users (§2.1–2.3) were written from the feature text; where and how the owner picks the bar sections (for example a setting reached from the Menu sheet) is the agent's choice.
- The current bar is driven by the `onBar` flags in `src/lib/admin/sections.ts` and rendered by `BottomBar` in `src/app/components/admin/PanelNav.tsx`; `SideMenu` and `MenuSheet` share `SectionList`.
- Follow the existing one-row settings precedent (for example the monthly income: one-row table, migration plus first-use step, owner-only route, stand-in key) for the stored choice.
- The admin panel's layout tests may assert the current flat menu and fixed bar; update them for the new groups and default.
- One owner, so no concurrency concerns: the last save wins.
