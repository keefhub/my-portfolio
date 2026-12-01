# Intent: The public site is redesigned mobile-first in the golden-pothos look

- **Slug:** `greenhouse-redesign`
- **Owner:** Keith Lim (site owner)
- **Status:** ready

## 1. Goal

The public site at thegoldenpothos.xyz, meaning the landing page and the blog, fits and reads well on a
phone and looks considered on a laptop. It follows the owner's approved proposal, "thegoldenpothos,
redesigned for the phone first" (https://claude.ai/artifact/WrZf1DeGwpf4T5eAPLtdfi). The look is a
calm pastel palette taken from the golden pothos plant, warm serif headings, and the owner's photo
shown as a tilted polaroid. Every piece of content the site publishes today is still shown, and
nothing is hidden behind hover or cut off by a fixed-size box.

## 2. Business context

### 2.1 The problem today

The site does not fit a phone's screen. Experience and project details are inside fixed-size flip
cards, so longer text is cut off and the details are hidden behind a tap that visitors don't know to
make. Sections have large blank gaps above them. Certification links only appear on mouse hover, so
phone visitors never see them. The pastel blue and rose used for links and buttons are too faint to
read comfortably, at about 2:1 contrast against the page. The site is the owner's professional
first impression, and on a phone it currently looks unfinished.

### 2.2 Why now, and what success looks like

The site's content is now managed and published from the admin panel, so the public pages are the
remaining weak point. Visitors such as recruiters, hiring managers and peers often open it on a
phone. Success means that on any phone from 360 to 430px wide the whole page scrolls only up and
down, every published entry can be read in full, and the owner is happy to send the link from
their phone.

### 2.3 Users and their situation

- Visitors (hiring managers, recruiters, peers, search visitors): skim the landing page, often on a
  phone, and read blog posts. They never sign in.
- The owner: checks the result on the SIT site (sit.thegoldenpothos.xyz, from `develop`) before merging
  to production; edits content only in the admin panel, which this goal leaves alone.

### 2.4 Business rules

- Everything published today stays visible: each profile field, Experience entry, tech stack
  category and item, project, certification, link and blog post that the site shows now.
- Content still comes only from what the owner publishes in the admin panel. The redesign adds no
  text, role, location or other content of its own.
- The admin panel stays as it is today, in both look and behaviour.
- Light and dark mode both remain, along with the visitor's ability to switch between them.
- Only the owner puts anything on the live site, by merging the pull request.

### 2.5 What happens when it goes wrong

The worst outcome is that a recruiter opens the site and something is missing, cut off or
unreadable: a lost job entry, a hidden link, white text on a pale button, or a dark-mode page with
invisible text. The second worst is that the redesign changes the admin panel or reaches the live
site without the owner's merge.

## 3. Non-goals

- No changes to the admin panel's look, layout or behaviour.
- No new content fields: no role or location line and no "now" section. The polaroid caption shows
  the owner's name only.
- No change to what content exists, how it is stored, or how Publish works.
- No new pages or sections beyond what the site has today.
- No changes to hosting, sign-in, the database or image storage.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | The Fraunces heading font from Google Fonts, loaded the same way as the existing Geist font: fetched at build time and served from the site itself | Gives headings, the owner's name and post titles the warm serif from the approved proposal | Keeping Geist everywhere was ruled out because the design depends on the serif headings | No cost. Adds one font download to each build, the same as Geist does today |
| Data store, sign-in or hosting change | None | | | |
| Other choice the agent would otherwise guess | Rename the colour variables `--accent-blue` and `--accent-rose` (and their related variants) to neutral names, and update `CLAUDE.md`, `Reference.md` and every reference to them | Once the colours are green and gold, the old names would be misleading | Keeping the old names with new values was ruled out because "blue" would hold green | The standing docs are edited. The admin panel must keep its current look despite the rename (§5) |

## 5. Hard constraints

- At every width from 360px to 430px, no landing-page or blog page scrolls sideways.
- Every Experience entry, project, certification, tech stack item, link and published blog post that is
  shown today is still shown, with its full text reachable by tapping, without hover.
- No text is clipped by a fixed-height box.
- All body text, links and button labels meet WCAG AA contrast (4.5:1) against their background, in light
  and in dark mode.
- The admin panel at `/bright-warm-greenhouse/` looks and behaves as it does today.
- The public pages remain static kept copies, as `CLAUDE.md` invariant 1 requires.
- All six `CLAUDE.md` invariants and the "Never violate" rules hold: styling uses the CSS tokens only,
  with no raw colours in components and no Tailwind `dark:` variants.
- Dark mode is applied before the first paint, with no flash of the light theme.
- The profile photo appears as a tilted polaroid with a square (1:1) crop, captioned with the owner's
  name only. If no photo is published, no empty polaroid is shown.
- Nothing is pushed to `develop`, `main` or `master`. The run ends in a pull request into `develop`, which
  the owner merges.

## 6. Definition of done

- [ ] At 360, 390 and 430px wide, the landing page, the blog list and a blog post each have no sideways scroll.
- [ ] Every Experience entry's full description and details, and every project's full description and links, can be read on a phone without hover and without being cut off.
- [ ] Every certification that has a link shows that link visibly, without hover.
- [ ] Links, buttons and text measure at least 4.5:1 contrast in light and dark mode.
- [ ] Headings use Fraunces, body text uses Geist, and dates, tags and code use Geist Mono.
- [ ] The colours match the golden-pothos palette in the proposal, in both light and dark mode.
- [ ] The profile photo is shown as a polaroid tilted about −3°, with a square photo and the owner's name as its caption, on phone and desktop.
- [ ] With no photo published, no polaroid appears.
- [ ] Experience is a timeline with a rail on the left, where each entry's details open in place. Projects are cards that grow with their content. On desktop the hero has the name on the left and the polaroid on the right.
- [ ] The blog list shows one featured post (when one is marked featured) followed by a list of rows. Code blocks and tables in a post scroll inside their own box on a phone.
- [ ] Switching the theme works, and loading in dark mode shows no light flash.
- [ ] The admin panel's pages look the same as before the change, in light and dark mode.
- [ ] `npm run build` passes, and the public pages are still built as static pages.

## 7. Human-only items

- Look at the SIT site on a real phone and judge whether it matches the proposal and feels right.
- Merge the pull request into `develop`, and later promote it to `master`.
- Publish a square-friendly profile photo in the panel if the current one crops badly to 1:1.

## 8. Notes for the agent (optional)

- The visual source of truth is the proposal page (https://claude.ai/artifact/WrZf1DeGwpf4T5eAPLtdfi).
  Its palette values, type and section-by-section notes apply, except that its "Software engineer ·
  Singapore" line and the "Singapore" polaroid caption are dropped (§3).
- Palette (light / dark): paper `#f7f5ef`/`#121714`, ink `#1f2a22`/`#e7ece6`, pothos `#356b44`/`#8fc79c`,
  leaf wash `#d6e7d3`/`#23382a`, gold `#8a6d12`/`#e3c96b`, gold wash `#f3e6b3`/`#3a3320`, blush wash
  `#f4dcd4`/`#3a2622`, line `#dcd8cb`/`#2a352d`.
- The polaroid is the only rotated object, at a fixed −3°. Its paper is warm off-white, also in dark mode
  but slightly dimmed, with soft green-tinted shadows.
- The admin panel shares the global tokens today. To keep its look while renaming the tokens (§4), it
  needs its own tokens with the current values, or the equivalent.
- `ThemeProvider.tsx:25` is a known lint error. Leave it alone.
- Use `@media (hover:hover)` for hover-only effects. Use 44px minimum tap targets. Remove the duplicate
  skip-link and focus blocks in `globals.css`.
