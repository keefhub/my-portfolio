# CMS Publish Tracking

```gherkin
Feature: See how many saved changes are not yet live
  As the site owner
  I want the panel to show how many saved changes the public site does not have yet, and when I last published
  So that I know whether to press Publish and never wonder what is live

  Scenario: Owner sees the count of saved changes that are not live next to Publish
    Given the owner last published at 10:00 UTC
    And the owner has saved the Experience entry "Acme" and the post "Hello world" since then
    When the owner opens the panel at 1280 pixels wide
    Then the owner should see "2 changes not live" next to "Publish"

  Scenario: Owner sees which changes are not live on the Overview at phone width
    Given the owner last published at 10:00 UTC
    And the owner has saved the project "Portfolio" and the profile since then
    When the owner opens "Overview" at 375 pixels wide
    Then the owner should see "Not live" listing "Projects: Portfolio" and "Profile"
    And each item should open its editor when chosen
    And the page should not scroll sideways

  Scenario: Owner publishes and the panel shows nothing waiting, also after a reload
    Given the owner has 2 saved changes that are not live
    When the owner chooses "Publish" and it succeeds
    Then the owner should see "No changes waiting" and "Last published" with the time in UTC
    And after the owner reloads the page the owner should see the same count and the same time
    And the same time should show when the owner opens the panel on another device

  Scenario: Owner presses Publish and it fails
    Given the owner has 2 saved changes that are not live
    And the last publish time is 10:00 UTC
    When the owner chooses "Publish" and the site cannot be refreshed
    Then the owner should see a message that Publish failed
    And the owner should still see "2 changes not live"
    And the last publish time should still be 10:00 UTC

  Scenario: Owner opens the panel before the first Publish after this update
    Given no Publish has been recorded yet
    And the site has 6 saved entries and posts
    When the owner opens "Overview"
    Then the owner should see "Not published since this update"
    And the owner should see "6 changes not live"

  Scenario: Signed-out visitor or another account sees no publish information
    Given a visitor is signed out, or signed in with an account that is not the owner's
    When the visitor opens the panel's address or asks for the not-live changes directly
    Then the visitor should see no count, no titles and no publish time
    And the request for the not-live changes should be refused

  Scenario: The panel cannot tell what is not live
    Given the owner has saved changes
    When the owner opens the panel and the last publish time cannot be read
    Then the owner should see "The not-live count could not be loaded"
    And the owner should not see "No changes waiting"
```

## Assumptions

1. An entry, post or the profile counts as not live when it was last saved after the last successful Publish. A reorder and a restore of an earlier version are saves, so they count. [auto]
2. Each item counts once, however many times it was saved since the last Publish. [auto]
3. A draft post that was saved counts as not live, because Publish would renew the blog pages; the draft stays hidden from visitors either way. [auto]
4. The last publish time is recorded only after a Publish succeeds, in the database, so it survives a reload and shows on every device. A failed Publish records nothing. [auto]
5. Before the first Publish after this update there is no recorded time. The panel shows "Not published since this update" and counts every entry, post and the profile as not live. [auto]
6. The count and the Overview list cover the profile, Experience, Projects, Certifications, Tech stack and Posts. Images are not counted, because they are not published content. [auto]
7. A deleted entry is not counted and not listed, because it leaves nothing to compare. Publish still removes it from the public site. [auto]
8. The last publish time is shown in UTC, so the same time appears in any browser time zone. [human: intent §5]
9. The count is read from the server when the panel loads and after each save, restore, reorder, delete or Publish. It stays correct after a reload or on another device. [human: intent §2.4]
10. The wording "changes not live", "No changes waiting", "Last published" and "Not published since this update" is the interface text; the spec may change it if it clashes with the shell's wording. [auto]
11. Saving, autosaving and restoring never change a public page, `/rss.xml` or `/sitemap.xml`; only the existing Publish does. This slice adds a read of the publish time and a write of it after success, and nothing else about Publish changes. [human: intent §5]
12. If two tabs or devices save at once, the last save wins and the count reflects the stored state. [auto]
13. The count sits next to Publish on every panel screen at 1280 and 375 pixels wide, uses only the tokens in `globals.css` in both themes, and its change is announced to screen readers as a status message. [human: intent §5]
14. Edge-case sweep. Empty and zero state: covered by the "No changes waiting" and first-Publish scenarios. Boundaries: the wording is "1 change not live" for one item and "N changes not live" for more, and a count of zero reads "No changes waiting". Invalid input: N/A, the owner types nothing here; the not-live request takes no input beyond the owner's session. Duplicates: covered by assumption 2. Lifecycle: covered by assumption 7 for a deleted entry and assumption 3 for a draft post. Persistence failure: covered by the failed-Publish scenario and the unreadable-count scenario. Navigation and interruption: N/A, nothing is held in the browser; the stored count is read again after a reload, as the reload scenario shows. Offline and time: the publish time is shown in UTC (assumption 8); a lost connection behaves as the unreadable-count scenario. Presentation and scale: covered by the 375 pixel scenario and assumption 13. Multi-actor and permissions: covered by the signed-out scenario and assumption 12. [auto]

## Out of Scope

- Scheduled publishing
- Publishing a single item instead of everything
- Undoing a Publish
- Showing what changed inside each item, such as a side-by-side comparison
- History and restore of earlier versions (its own feature)
- Any change to what visitors see

## Deferred

- Counting deleted entries as changes waiting — deferred, needs a record of deletions that the approved storage does not include
- A list of past Publish times — deferred, only the latest time is kept
