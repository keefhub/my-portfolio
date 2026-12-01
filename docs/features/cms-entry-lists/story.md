# CMS Entry Lists

```gherkin
Feature: Entry lists for every content section
  As the owner
  I want each content section to show all its entries as a list with their key details
  So that I can scan my content, filter posts by status and open any entry in a few clicks

  Scenario: Owner scans the Experience entries as a table at desk width
    Given the owner is signed in on a screen 1280 pixels wide
    And the site has 3 experience entries
    When the owner opens the "Experience" section
    Then the owner should see a table with 3 rows
    And each row should show the entry's title, company and year with its duration
    And each row should offer "Edit" and "Delete"

  Scenario: Owner filters posts by status
    Given the owner is signed in
    And the site has 2 posts marked "Published" and 3 posts marked "Draft"
    When the owner opens the "Posts" section
    Then every post row should show its title, its date and the word "Draft" or "Published"
    When the owner chooses the "Draft" filter
    Then the owner should see exactly the 3 draft posts
    And none of the 3 draft posts should appear on the public blog page

  Scenario: Owner filters posts and nothing matches
    Given the owner is signed in
    And every post is marked "Published"
    When the owner opens the "Posts" section and chooses the "Draft" filter
    Then the owner should see "No draft posts."
    And the owner should see a way to show all posts again

  Scenario Outline: Owner opens a section that has no entries
    Given the owner is signed in
    And the site has no entries in "<section>"
    When the owner opens the "<section>" section
    Then the owner should see "<message>"
    And the owner should see the "<add>" button

    Examples:
      | section        | message                         | add               |
      | Projects       | No projects yet.                | Add entry         |
      | Certifications | No certifications yet.          | Add certification |
      | Tech stack     | No tech categories yet.         | Add category      |
      | Posts          | No posts yet.                   | New post          |
      | Experience     | No experience entries yet.      | Add entry         |

  Scenario: Owner reads a list on a phone
    Given the owner is signed in on a screen 375 pixels wide
    And a project has a title of 120 characters with no spaces
    When the owner opens the "Projects" section
    Then each entry should appear as a card showing its title, short description and tech
    And the long title should wrap inside its card
    And the screen should not scroll sideways

  Scenario: Owner reaches an entry's editor within three clicks
    Given the owner has just opened the admin panel
    And the site has a project titled "Portfolio site"
    When the owner chooses "Projects"
    And the owner chooses "Edit" on the row "Portfolio site"
    Then the editor for "Portfolio site" should be open
    And the owner should have used no more than three clicks since opening the panel

  Scenario Outline: Owner deletes an entry from its row after a confirmation
    Given the owner is signed in
    And the site has 2 projects, "Portfolio site" and "Blog engine"
    When the owner chooses "Delete" on the row "Portfolio site"
    Then the owner should be asked to confirm the delete
    When the owner chooses "<choice>"
    Then the Projects list should show <rows> rows
    And "Portfolio site" should be <presence>

    Examples:
      | choice         | rows | presence                 |
      | Cancel         | 2    | in the list              |
      | Confirm delete | 1    | gone from the list for good |

  Scenario: Owner sees an error when a list cannot be loaded
    Given the owner is signed in
    And the entries cannot be read from the database
    When the owner opens the "Experience" section
    Then the owner should see "The entries could not be loaded."
    And the owner should not see "No experience entries yet."
```

## Assumptions

1. Every list section (Experience, Projects, Certifications, Tech stack, Posts) gets the same list view. Profile and Images are not lists and are unchanged here. [auto]
2. Key details per row: Experience shows title, company, year and duration; Projects shows title, short description and tech; Certifications shows name and badge; Tech stack shows the category name and its item count; Posts shows title, date and status. [auto]
3. A row keeps the order the section has today. Posts keep the order of today's post list. This slice adds no new ordering. [auto]
4. A post's date in the list is shown as saved, formatted in UTC, so the same day shows in any time zone. [human: intent §5]
5. The status filter has the choices "All", "Published" and "Draft", and starts on "All". It is not kept after a reload, and it has no web address. [auto]
6. Filtering only changes what the owner sees. It never changes a post's status, and drafts stay off the public blog page, `/rss.xml` and `/sitemap.xml`. [human: intent §5]
7. Status is changed in the post editor, as today, not from the list. [auto]
8. "Three clicks" is counted from the panel's opening view: choose the section, then choose "Edit" on the row. The shell's section menu from `cms-panel-shell` is assumed to exist. [auto]
9. At 375 pixels the table becomes one card per entry, with the same details and the same "Edit" and "Delete". Cards use only the colour tokens, in both themes. [human: intent §5]
10. Delete moves to the list row and keeps its confirmation step and its permanent effect. Cancelling changes nothing. [human: intent §5]
11. The empty-state wording reuses the sentences the panel already shows. "No experience entries yet." and "No draft posts." are new and follow the same style. The "New post" and "Add entry" button labels follow today's wording and may change slightly when the spec reads the editors. [auto]
12. A failed read shows the existing message "The entries could not be loaded." and no rows, never an empty-state sentence. [auto]
13. Two browser tabs: each list shows what it loaded. The last save wins, with no conflict message. [human: intent §8]
14. Everything on this screen is visible only to the signed-in owner; a visitor or another account sees no entries, as in `cms-panel-shell`. [human: intent §5]
15. Existing earlier-feature tests that click "Edit", "Delete" and "Move up" are updated to the new row layout and still check the same behaviour. [human: intent §4]
16. Edge-case sweep closes: boundaries are the 120-character title and the pagination deferral; invalid input is N/A, since the list takes no typed input; duplicates are N/A, since two entries with the same title show as two rows; state conflicts are covered by the draft rule and the delete confirmation; navigation is covered by assumption 5 (filter not kept on reload) and a reload simply reloads the list; time is covered by assumption 4. [auto]

## Out of Scope

- Reordering by dragging or new move controls (`cms-reorder-entries`)
- Search across sections (`cms-global-search`)
- Saved or unsaved indicator and the leave guard (`cms-editor-save-state`)
- Not-live badges on rows (`cms-publish-tracking`)
- Sorting by column, text search inside a list, or pagination
- Changing a post's status from the list
- Bulk select and bulk delete
- Any change to what visitors see on public pages, `/rss.xml` or `/sitemap.xml`

## Deferred

- Pagination of long lists — deferred, the owner has a few dozen entries at most
- Keeping the status filter after a reload or in the address — deferred, a few edits a month do not need it
