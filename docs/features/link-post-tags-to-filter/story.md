# Link Post Tags To The Blog Filter

```gherkin
Feature: Tags on posts open the blog filtered to that tag
  As a visitor reading the blog
  I want to click a tag on a post card or on a post's own page
  So that I see the other posts on the same subject

  Scenario: Visitor clicks a tag on a post card
    Given the published post "Hooks in practice" has the tags "React" and "TypeScript"
    And the visitor is on the blog page showing every post
    When the visitor clicks the tag "React" on the card of "Hooks in practice"
    Then the visitor should see the blog showing only the published posts tagged "React"
    And the address should carry the tag "React"

  Scenario: Visitor clicks a tag on a post's own page
    Given the visitor is reading the published post "Hooks in practice" tagged "React"
    When the visitor clicks the tag "React"
    Then the visitor should see the blog showing only the published posts tagged "React"
    And "Hooks in practice" should be among them

  Scenario: Clicking a tag on a card does not open the post
    Given the visitor is on the blog page showing every post
    When the visitor clicks a tag on the card of "Hooks in practice"
    Then the visitor should not be taken to the page of "Hooks in practice"

  Scenario: A tag spelled with different capitals opens the same posts
    Given the published post "Hooks in practice" is tagged "React"
    And the published post "State notes" is tagged "react"
    When the visitor clicks the tag "React" on the card of "Hooks in practice"
    Then the visitor should see both "Hooks in practice" and "State notes"

  Scenario: Visitor clicks a tag with punctuation in it
    Given the published post "Pointers" is tagged "C++"
    When the visitor clicks the tag "C++" on its page
    Then the visitor should see the blog showing "Pointers"
    And the blog should not show the note that no posts have that tag

  Scenario: Visitor goes back after following a tag
    Given the visitor opened the published post "Hooks in practice"
    And the visitor clicked its tag "React"
    When the visitor goes back in the browser
    Then the visitor should see the page of "Hooks in practice" again

  Scenario: Posts without tags show no tag links
    Given the published post "Old note" has no tags
    When the visitor opens its card and its page
    Then the visitor should see no tag on either

  Scenario: Following a tag link leaves the feed and the sitemap unchanged
    Given the feed and the sitemap list the published posts
    When the visitor follows the tag "React" from a post card
    Then the feed should list exactly the same posts as before
    And the sitemap should list exactly the same posts as before
```

## Assumptions

1. The tag links point to the filtered view that the blog filter slice builds, so this slice assumes that view, its address and its "no posts have that tag" note already exist.
2. A post's tags keep the spelling the owner saved; the link carries that spelling, and matching ignoring capitals is the filter's job. [auto]
3. A tag on a card is its own link, so clicking it never also opens the post; the rest of the card still opens the post. [auto]
4. Tags show on cards and pages of published posts only, because only published posts are public, so a draft's tag can never be reached from a link. [auto]
5. A tag link opens the blog in the same tab as an ordinary link, so the browser's back button returns to the card or post page the visitor came from. [auto]
6. A tag with punctuation or spaces is encoded in the address, and the filter reads it back as the same tag. [auto]
7. Tags stay plain text as they are today where a post has none; no empty tag area is drawn. [auto]
8. Following a tag link changes nothing that is published, and the RSS feed and the sitemap list exactly the posts they listed before. [human: intent §5]
9. Tag links need no script beyond what the filter already uses: they are ordinary links to the blog address. [auto]
10. Edge-case sweep of the ten categories: (1) Empty: covered by the post-without-tags scenario. (2) Boundaries: N/A — a link carries one tag, and the number of tags and their length are limited by the post editor, not here. (3) Invalid input: covered by the punctuation scenario; N/A for typed input, because a visitor types nothing here. (4) Duplicates: covered by the capitals scenario. (5) State and lifecycle: N/A — only published posts are public (Assumption 4); a tag removed from a post after the page was kept shows on the kept page until the owner publishes, and the filter then simply finds no match and shows its note. (6) Persistence failure: N/A — a tag link reads and saves nothing. (7) Navigation: covered by the back-button scenario and the card-click scenario. (8) Offline and time: N/A — an ordinary link needs no script or clock; offline, the browser's own error shows as for any link. (9) Presentation and scale: N/A — tags wrap on small screens as they do today; a post with many tags only shows more links. (10) Multi-actor and permissions: N/A — every visitor sees the same kept page and no sign-in is involved. [auto]

## Out of Scope

- Choosing several tags at once
- A separate page for each tag, and tag pages in the sitemap
- Changing the blog's tag choice row or the filter itself (the filter slice owns them)
- Any change to the RSS feed or the sitemap
- Tag links in the admin panel's Blog posts list or preview
- Renaming or merging tags

## Deferred

- Showing how many posts each tag has next to a tag link, deferred until the owner asks for it
