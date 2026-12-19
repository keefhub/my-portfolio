# Intent: Blog posts carry tags, and visitors filter the blog by tag

- **Slug:** `blog-tags-and-filter`
- **Owner:** the site owner (Keith Lim)
- **Status:** draft

## 1. Goal

Every published blog post carries at least one tag, and a visitor to the blog can narrow the list to the posts of one tag, from a row of tag choices on the blog page or by clicking a tag on a post, with an address they can share. It is wanted so readers can find the posts on the subject they came for, and so the owner's posts stay consistently labelled.

## 2. Business context

### 2.1 The problem today

Tags are optional: a post may be published with none, and the tags a post has are shown on its card and page but do nothing. A reader who wants only the posts on one subject has to scan the whole list.

### 2.2 Why now, and what success looks like

The blog is growing, and the list is now long enough that scanning it is tedious. Success: from the blog page, one click shows only the posts with a chosen tag, a link to that view opens the same view for someone else, and no post can go live without a tag.

### 2.3 Users and their situation

Visitors to the public blog, on phone or desktop, who browse by subject. The owner, alone, writes and publishes posts in the admin panel (Blog posts), by hand or through the Overview assistant's drafts.

### 2.4 Business rules

- A post cannot be published, or saved as published, unless it has at least one tag; this applies to the panel editor and to any change the assistant proposes.
- A draft may be saved with no tags, so autosave of a fresh draft keeps working.
- Posts already published with no tags stay on the public blog unchanged; they appear only under the "All" view, and the next save of one as published requires a tag.
- Filtering is by one tag at a time, with an "All" choice that shows every published post.
- Tags that differ only in capital letters count as one tag for filtering and for the list of choices.
- The filtered view has its own address (for example `/blog/?tag=react`) that opens the same view when shared; clicking a tag on a post card or post page opens the blog filtered to that tag.
- Only tags of published posts are ever offered or shown publicly.
- Filtering changes nothing about what is published, and the public blog still changes only when the owner presses Publish.

### 2.5 What happens when it goes wrong

A draft's tag appearing publicly would reveal unpublished work. A filter that shows an empty or broken page for an unknown tag would look like the blog is broken. The blog turning into a page that runs on the server per visit would break the site's rule that public pages are kept copies renewed only by Publish. The feed or sitemap changing because of the filter would mislead subscribers and search engines.

## 3. Non-goals

- No choosing several tags at once.
- No separate page per tag and no tag pages in the sitemap.
- No tag management screen (renaming or merging tags across posts).
- No change to the RSS feed or the sitemap.
- No tag filtering in the admin panel's Blog posts list.
- No filtering of anything other than blog posts (projects, experience and the rest are untouched).

## 4. Pre-approved decisions

None. The feature needs no new dependency, environment variable, external service, data store, sign-in or hosting change; tags are already stored with each post.

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | None | | | |
| Other choice the agent would otherwise guess | None | | | |

## 5. Hard constraints

- Saving a post as published with no tags is refused by the server, whatever the client sends, and the panel says a tag is needed.
- A draft with no tags can still be saved, autosave included.
- No tag that belongs only to drafts, and no draft, ever appears on any public page, in the filter choices or in a filtered view.
- `/blog/` stays a kept static page renewed only by Publish or a deploy: it never reads cookies, headers or the request on the server, and the build still lists it as static.
- An unknown, empty or misspelled tag in the address shows every published post with a short note that no posts have that tag; it never shows an empty or broken page.
- The RSS feed and the sitemap list exactly the same posts as before.
- Already published untagged posts stay visible on the blog under "All".
- No new dependency is added.

## 6. Definition of done

- [ ] In the admin panel, trying to publish a post with no tags is refused with a message that at least one tag is needed, and the post stays unpublished.
- [ ] In the admin panel, a draft with no tags saves.
- [ ] The public blog page shows an "All" choice and one choice per tag used by the published posts, and no tag used only by drafts.
- [ ] Choosing a tag shows only the published posts with that tag, ignoring capital letters, and the address changes to carry the tag.
- [ ] Opening a blog address that carries a tag shows that tag's posts directly.
- [ ] Clicking a tag on a post card or on a post's own page opens the blog filtered to that tag.
- [ ] Choosing "All" shows every published post again, including untagged ones.
- [ ] Opening the blog with an unknown tag shows every published post and a note that no posts have that tag.
- [ ] The production build still lists `/blog/` as a static page.

## 7. Human-only items

- Adding tags to already published untagged posts, if the owner wants them to show under a tag filter.
- Pressing Publish after merge so the live blog shows the filter with the current posts.

## 8. Notes for the agent (optional)

- Inferred, not said by the owner: §2.1–2.3 were filled from the feature text and the standing docs; the case-insensitive matching and the unknown-tag fallback were proposed and accepted in the interview.
- Tags already exist on posts (`parseTags` in `src/lib/admin/blogposts.ts`, shown by `BlogCard.tsx` and `BlogArticle.tsx`); reuse them. The assistant's post proposals (`assistantPosts`) already suggest tags for drafts.
- Reading the tag from the address must happen in the browser (a client component under a Suspense boundary), never on the server, to keep `/blog/` static (Invariant 1). Client components import types from `@/lib/blog/types` only (Invariant 3).
- Style against the CSS tokens in `globals.css`.
- One owner, small site: no scale concerns.
