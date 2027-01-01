# Filter Blog By Tag

```gherkin
Feature: Narrow the blog to one tag
  As a visitor to the blog
  I want to show only the posts with one tag
  So that I can find the posts on the subject I came for and share that view

  Scenario: Visitor sees All and one choice per tag of the published posts
    Given the published posts carry the tags "React" and "Coffee"
    And a draft carries the tag "Secret"
    When the visitor opens the blog
    Then the visitor should see the choices "All", "React" and "Coffee"
    And "All" should be the chosen one
    And the visitor should not see "Secret" anywhere on the page

  Scenario: Visitor chooses a tag and sees only its posts
    Given the published posts "Hooks in practice" and "Cold brew notes" carry the tags "React" and "Coffee" respectively
    When the visitor chooses "React"
    Then the visitor should see "Hooks in practice"
    And the visitor should not see "Cold brew notes"
    And the address should carry the tag "react"

  Scenario: Tags that differ only in capital letters are one choice
    Given one published post is tagged "React" and another is tagged "react"
    When the visitor opens the blog
    Then the visitor should see one choice for that tag
    And choosing it should show both posts

  Scenario: Visitor opens a shared address that carries a tag
    Given published posts carry the tag "React"
    When the visitor opens the blog at the address that carries the tag "REACT"
    Then the visitor should see only the posts tagged "React"
    And the choice "React" should be the chosen one

  Scenario Outline: Visitor opens the blog with a tag no published post has
    Given the published posts carry the tags "React" and "Coffee"
    When the visitor opens the blog at the address that carries the tag "<tag>"
    Then the visitor should see every published post
    And the visitor should see a note that no posts have that tag
    And "All" should be the chosen one

    Examples:
      | tag     |
      | Rust    |
      | Reakt   |
      | (empty) |

  Scenario: A tag used only by drafts is not a known tag
    Given a draft carries the tag "Secret" and no published post has it
    When the visitor opens the blog at the address that carries the tag "Secret"
    Then the visitor should see every published post
    And the visitor should see a note that no posts have that tag
    And the visitor should not see the draft

  Scenario: Visitor chooses All and sees every post including untagged ones
    Given a published post has no tags
    And the visitor has chosen the tag "React"
    When the visitor chooses "All"
    Then the visitor should see every published post
    And the visitor should see the untagged post
    And the address should no longer carry a tag

  Scenario: Visitor goes back after choosing a tag
    Given the visitor opened the blog and then chose "React"
    When the visitor goes back in the browser
    Then the visitor should see every published post
    And "All" should be the chosen one

  Scenario: The blog stays a kept page that is the same for every visitor
    Given the owner has published posts with tags
    When the production site is built
    Then the blog should be listed as a static page
    And two visitors who open the blog at the same address should receive the same page
    And opening the blog at an address that carries a tag should change nothing on the server

  Scenario: The feed and the sitemap are the same with or without a tag
    Given published posts carry different tags and a draft carries the tag "Secret"
    When the visitor opens the feed and the sitemap, and then the blog at the address that carries the tag "React"
    Then the feed and the sitemap should list exactly the published posts they listed before
    And the draft should not appear in either
```

## Assumptions

1. Only published posts are read for the choices and the filtered view, so a draft's tag can never be offered or shown (intent §5). [human: intent §5]
2. Matching ignores capital letters and surrounding spaces; a choice shows the spelling of the first post that uses the tag. [auto]
3. An empty tag in the address ("/blog/?tag=") is treated like an unknown tag: every post and the note. [human: intent §5]
4. The choices are ordered by how many published posts use each tag, most first, then alphabetically; "All" is always first. [auto]
5. When no published post has a tag, only "All" is shown. [auto]
6. A filtered view keeps the page's normal layout: the featured post is shown only when it has the chosen tag, and otherwise the matching posts are listed. [auto]
7. The note is one short line above the list, for example "No posts have the tag "Rust". Showing all posts." [auto]
8. Choices are links to the slashed address `/blog/?tag=<tag>` and "All" is `/blog/`, so each is shareable, works with the browser's back button and is readable by a screen reader as a link with the chosen one marked. [auto]
9. The blog stays a kept page renewed only by Publish; the tag is read in the visitor's browser, so the first paint shows every post for a moment before a tag address narrows it. [human: intent §5]
10. The RSS feed and the sitemap are unchanged and list the same posts as before. [human: intent §5]
11. Published posts that were saved with no tags stay on the blog and show only under "All". [human: intent §5]
12. A very long tag name wraps inside its choice and never makes the page scroll sideways on a phone; the row of choices wraps onto more lines. [auto]
13. Nothing about the filter is stored, and a failed read of the posts keeps the blog's existing error behaviour. [auto]

14. Edge-case sweep, all ten categories closed. 1 Empty: no published posts or no tags (assumption 5, 11, unknown-tag outline). 2 Boundaries: very long tag (assumption 12); no tag-count limit to test. 3 Invalid: unknown, empty or misspelled tag in the address (outline). 4 Duplicates: tags differing only in capitals (scenario 3). 5 State and lifecycle: a tag used only by drafts (scenario 6); a post unpublished after Publish keeps showing until the next Publish, by design. 6 Persistence failure: the existing error behaviour (assumption 13). 7 Navigation: back button, shared address (scenarios). 8 Offline and time: N/A — the page is a kept copy and the filter runs on it in the browser; nothing time-based. 9 Presentation and scale: choices wrap on a phone (assumption 12); one owner, a small post count. 10 Multi-actor and permissions: N/A — public read-only page, the same for every visitor (static-page scenario); no concurrent writes. [auto]

## Out of Scope

- Choosing several tags at once
- A separate page per tag, and tag pages in the sitemap
- Renaming or merging tags across posts
- Any change to the RSS feed or the sitemap
- Tag filtering in the admin panel's Blog posts list
- Filtering anything other than blog posts
- Making the tags on a post card or post page open the filtered blog (the next slice)
- Requiring a tag to publish a post (a separate slice)

## Deferred

- Showing how many posts each tag has next to its choice — deferred until the owner asks
- Rendering the filtered view on the server for visitors without script — deferred, because it would make the blog run per visit
