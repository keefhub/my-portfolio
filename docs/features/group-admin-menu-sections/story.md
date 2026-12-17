# Group Admin Menu Sections

```gherkin
Feature: Group the admin menu sections under two headings
  As the site owner
  I want the panel's sections listed under "Site content" and "Personal"
  So that I can find a section by its heading instead of scanning one long list

  Scenario: Owner sees the desktop side menu in two headed groups
    Given the owner is signed in to the admin panel on a desktop
    When the owner looks at the side menu
    Then the heading "Site content" should appear above Overview, Profile, Experience, Projects, Certifications, Tech stack, Posts and Images, in that order
    And the heading "Personal" should appear below them, above Knowledge base, Tasks and Subscriptions, in that order
    And every section should appear under exactly one heading

  Scenario: Owner sees the same two groups in the phone's Menu sheet
    Given the owner is signed in to the admin panel on a phone
    When the owner taps "Menu" on the bottom bar
    Then the sheet should show the heading "Site content" above Overview, Profile, Experience, Projects, Certifications, Tech stack, Posts and Images, in that order
    And the sheet should show the heading "Personal" above Knowledge base, Tasks and Subscriptions, in that order
    And the sheet should still show "Sign out"

  Scenario: Owner opens a section from under its heading
    Given the owner is signed in to the admin panel
    And the side menu shows the "Personal" group
    When the owner chooses "Tasks"
    Then the Tasks section should open
    And "Tasks" should be marked as the current section under "Personal"
    And no other section should be marked as current

  Scenario: Entry counts still show beside the grouped sections
    Given the owner has 3 experience entries and 5 uploaded images
    When the owner looks at the side menu and then at the phone's Menu sheet
    Then "Experience" should show the count 3 under "Site content"
    And "Images" should show the count 5 under "Site content"
    And "Knowledge base", "Tasks" and "Subscriptions" should show no count

  Scenario: A count that cannot be read does not remove a section from its group
    Given the owner's counts cannot be read
    When the owner looks at the side menu
    Then every section should still appear under its heading
    And each section should still open when chosen

  Scenario: The phone's bottom bar is not changed by the grouping
    Given the owner is signed in to the admin panel on a phone
    When the owner looks at the bottom bar
    Then it should show Overview, Profile, Posts, Images and then Menu
    And it should show no group headings

  Scenario: Visitors see no change on the public site
    Given a visitor opens the home page and the blog
    When the pages load
    Then they should show no "Site content" or "Personal" heading
    And their content should be the same as before the grouping
```

## Assumptions

1. The two groups and their members and order are exactly those the owner named; the groups are fixed and the owner cannot change them. [human: intent §2.4]
2. The headings are plain labels in the list, not buttons: nothing collapses, and every section is always visible in the side menu and the Menu sheet. [auto]
3. The side menu and the Menu sheet use the same grouped list, so one scenario of each shows the same order. [auto]
4. The bottom bar keeps today's four sections and Menu in this slice; choosing the bar is a later slice. [auto]
5. A section's count and current-section mark behave as today; only their position under a heading changes. [human: intent §5]
6. "Sign out" in the Menu sheet stays where it is, after the groups. [auto]
7. The headings are read by a screen reader as headings of their own list groups, and the current section keeps its non-colour mark. [auto]
8. At 375 pixels wide the headings and the longest section name fit with no sideways scroll. [auto]
9. Empty and zero state: N/A beyond the unreadable-counts scenario. The groups are fixed and always hold their sections, and a count of zero shows as today. [auto]
10. Boundaries: N/A — the list has a fixed number of sections and two fixed headings; there is no size, length or count limit to cross. [auto]
11. Invalid input: N/A — the owner types and sends nothing here; the grouped list takes no input. [auto]
12. Duplicates: N/A — each section appears under exactly one heading (first scenario), and the owner cannot add, copy or rename a section or group. [auto]
13. State and lifecycle: N/A — nothing is stored and no section can be added or removed while the menu is open; the grouping is the same on every load and in every open tab. [auto]
14. Navigation and interruption: N/A beyond the open-a-section scenario. Opening a section from the Menu sheet closes the sheet as today, and there is nothing unsaved in the grouping to lose. [auto]
15. Offline and time: N/A — the grouping is fixed and needs no clock or network; a count that cannot be read is covered by its own scenario. [auto]
16. Persistence failure: N/A beyond the unreadable-counts scenario; the grouping itself is stored nowhere and cannot fail to save or load. [auto]

## Out of Scope

- The owner reordering, renaming or hiding groups or sections (intent §3)
- Choosing the phone's bottom bar sections, and the default bar's fallback rules (later slices)
- Collapsing or searching inside the groups
- Any change to the public site, Publish, global search or the sections themselves

## Deferred

None.
