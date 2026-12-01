# Blog List With A Featured Post And Readable Posts

```gherkin
Feature: Blog list with a featured post, and posts that stay readable on a phone
  As a visitor reading the blog on a phone or a laptop
  I want one featured post shown first, followed by the other posts as rows, and posts whose code and tables never push the page sideways
  So that I can find a post quickly and read it in full

  Scenario: Visitor sees the featured post first, followed by the other posts as rows
    Given the owner has published three posts and marked "Growing pothos from cuttings" as featured
    When the visitor opens the blog list
    Then "Growing pothos from cuttings" should be shown first, as the featured post
    And the other two posts should follow as rows, each with its title, date and tags
    And every post should be shown exactly once

  Scenario: Visitor opens the blog list when no post is featured
    Given the owner has published three posts and marked none as featured
    When the visitor opens the blog list
    Then no featured post should be shown
    And all three posts should be shown as rows, newest first

  Scenario: Visitor opens the blog list when several posts are marked featured
    Given the owner has published three posts and marked two of them as featured
    When the visitor opens the blog list
    Then only the newest of the two marked posts should be shown as the featured post
    And the other marked post should be shown as a row with the unmarked post
    And every post should be shown exactly once

  Scenario: Visitor opens the blog list when no post is published
    Given the owner has published no posts
    When the visitor opens the blog list
    Then the visitor should see "No posts yet — check back soon!"
    And no featured post should be shown

  Scenario Outline: Visitor opens a blog page on a phone with very long text
    Given the owner has published a post whose title, tag and body each contain a very long unbroken word
    When the visitor opens the <page> on a phone <width> wide
    Then the whole page should scroll only up and down
    And the long text should be fully reachable without being cut off

    Examples:
      | page      | width |
      | blog list | 360px |
      | blog list | 430px |
      | blog post | 360px |
      | blog post | 390px |
      | blog post | 430px |

  Scenario Outline: Visitor reads a post with a code block or a table wider than the phone
    Given the owner has published a post that contains a <content> wider than the screen
    When the visitor opens the post on a phone 360px wide
    Then the <content> should scroll sideways inside its own box
    And the rest of the page should not scroll sideways

    Examples:
      | content    |
      | code block |
      | table      |

  Scenario: Owner previews a post in the panel and it still reads the same
    Given the owner is signed in and has a post open in the Blog posts editor
    When the owner opens the post's preview in the admin panel
    Then the post body should render with the same readable styling as the public post page
    And a long code block or table should scroll sideways inside its own box
    And the admin panel's own look and behaviour should be unchanged

  Scenario: Visitor reads the blog in light and dark mode
    Given the owner has published posts
    When the visitor opens the blog list and a post, first in light mode and then in dark mode
    Then post titles should be in the serif heading font, the body text in the body font, and dates, tags and code in the monospace font
    And every title, date, tag, link and body text should have at least 4.5:1 contrast against its background in both modes
```

## Assumptions

1. The featured post is the newest published post that is marked featured; other marked posts appear as ordinary rows, so none is hidden. [auto]
2. Rows are ordered newest first, as the list is today, and a post is never shown twice (once as featured and once as a row). [auto]
3. A row shows the post's title, date and tags; the featured post may also show its excerpt and cover image when the post has them. No other content is added. [auto]
4. The empty-list message keeps today's wording, "No posts yet — check back soon!", and the page heading and intro line keep today's text. [auto]
5. The two section labels "Featured" and "All Posts" may stay or be dropped by the design, as long as the featured post is clearly the first item. [auto]
6. Widths 360, 390 and 430px are the phone widths checked. Long unbroken text wraps within its box; only code blocks and tables scroll sideways, inside their own box. [human: intent §5, §6]
7. The post page reads the same in the owner's post preview in the admin panel, because the preview shares the post body; the panel's own look is not changed. [human: intent §5]
8. Every published post stays shown with its full text reachable by tapping, with nothing hidden behind hover. [human: intent §5]
9. Taxonomy sweep. Empty and zero state: scenarios 2 and 4. Boundaries: scenario 5 (long text) and scenario 3 (several featured); the number of posts has no limit and the list is not paged, as today. Invalid input: N/A, the visitor enters nothing. Duplicates: scenarios 1 and 3 (a post is never shown twice). State and lifecycle: N/A, drafts and unpublished changes are never public and Publish behaviour is unchanged (intent §3). Persistence failure: N/A, no data is written, and the kept copy behaviour of the public pages is unchanged. Navigation: a post address that does not exist keeps showing the site's not-found page, unchanged. Offline and time: N/A, dates keep the UTC format used today. Presentation and scale: scenarios 5, 6 and 8; hover-only effects apply only where hover exists, tap targets are at least 44px, and motion collapses under reduced motion. Multi-actor: N/A, the page is read-only and the same for every visitor. [auto]

## Out of Scope

- Any change to how posts are written, saved, previewed or published, or to the admin panel's look
- New post fields, categories, search, tag pages or paging
- Changes to the RSS feed, the sitemap or post addresses
- The landing page sections and the header and footer, which other stories cover

## Deferred

- Letting the owner choose which of several featured posts leads the list, deferred until the owner asks for it
