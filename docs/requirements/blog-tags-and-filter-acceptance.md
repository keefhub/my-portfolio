# Blog tags and filter: intent acceptance
- **Intent:** `docs/requirements/blog-tags-and-filter-intent.md`
## Coverage
| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | Publishing a post with no tags is refused in the panel with the tag message and the post stays unpublished | E2E-ACC-01 | automated |
| §6.2 | A draft with no tags saves in the panel | E2E-ACC-02 | automated |
| §6.3 | The blog shows All and one choice per published tag, none from drafts | E2E-ACC-03 | automated |
| §6.4 | Choosing a tag shows only its posts (capitals ignored) and the address carries the tag | E2E-ACC-04 | automated |
| §6.5 | Opening an address with a tag shows that tag's posts directly | E2E-ACC-05 | automated |
| §6.6 | Clicking a tag on a card or a post page opens the blog filtered to it | E2E-ACC-06 | automated |
| §6.7 | Choosing All shows every published post, untagged included | E2E-ACC-07 | automated |
| §6.8 | An unknown tag shows every post with a "no posts have that tag" note | E2E-ACC-08 | automated |
| §6.9 | `/blog/` is still a static page (prerendered file, identical for every address) | E2E-ACC-09 | automated |
| §5.1 | Published with no tags is refused by the server (missing, empty, blank tags) and the panel says a tag is needed | E2E-ACC-10 | automated (negative) |
| §5.2 | A tagless draft still saves, by the route and by autosave | E2E-ACC-11 | automated (negative) |
| §5.3 | A draft and a draft-only tag appear nowhere public: not in choices, not as a known tag, not on its own address | E2E-ACC-12 | automated (negative) |
| §5.4 | `/blog/` is the same kept page for any query or cookie | E2E-ACC-13 | automated (negative) |
| §5.5 | An unknown, empty or misspelled tag shows all posts with a note, not an empty page | E2E-ACC-14 | automated (negative) |
| §5.6 | The feed and sitemap list the same posts, with no tag address, after filtering | E2E-ACC-15 | automated (negative) |
| §5.7 | A published untagged post stays visible under All | E2E-ACC-16 | automated (negative) |
| §5.8 | `package.json` dependencies equal the base branch's | E2E-ACC-17 | automated (negative) |
## Test fixes
None.
## Open findings
None.
