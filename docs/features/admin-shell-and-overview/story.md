# Admin Top Bar, Menu And Overview Status Labels

```gherkin
Feature: The admin top bar, menu and Overview show what matters first
  As the site owner
  I want Publish to stand out, a menu with icons, and my overdue, due-soon and in-progress tasks told apart at a glance
  So that I find the next thing to do without reading every line of the Overview

  Scenario: Owner sees Publish as the only filled button in the top bar
    Given the owner is signed in and has opened the Overview at a desk
    When the owner looks at the top bar
    Then the "Publish" button should be the only button filled with the strong ink colour
    And the Publish status should sit beside the button, not under it
    And the top bar should stay in view while the page scrolls

  Scenario: Owner sees an icon beside every section in the menu
    Given the owner is signed in and has opened the side menu
    When the owner reads the list of sections
    Then each section name should have an icon beside it
    And "Sign out" should be in the menu
    And choosing a section should open it as before

  Scenario: Owner reads My tasks groups by colour, icon, word and count
    Given the board has 2 overdue tasks, 3 tasks due this week and 4 tasks in progress
    When the owner opens the Overview
    Then "Overdue" should show in red, in bold, with an alert icon and the count "2"
    And "Due this week" should show in orange, in bold, with its own icon and the count "3"
    And "In progress" should show in green, in bold, with its own icon and the count "4"
    And each group should still list its first five task titles and offer "Open Tasks"

  Scenario: Owner reads the groups without relying on colour
    Given the board has tasks in all three groups
    When the owner views the Overview in greyscale
    Then each group should still be told apart by its word, its icon and its count

  Scenario: Owner sees the same groups in the dark theme
    Given the owner has switched to the dark theme
    When the owner opens the Overview
    Then "Overdue", "Due this week" and "In progress" should keep their words, icons and counts
    And each label should read clearly against the dark background

  Scenario: Owner cannot read the tasks
    Given the tasks cannot be loaded
    When the owner opens the Overview
    Then the owner should see "Your tasks could not be loaded."
    And no group should show a count of zero in its place

  Scenario: Owner uses the Overview on a 390 pixel phone
    Given the owner is signed in on a phone 390 pixels wide
    When the owner opens the Overview
    Then "Publish" should sit on its own row with its status beside it
    And the page should not scroll sideways, down to 375 pixels wide
    And every section card should open its section from "Open"
    And the owner should still be able to reach the menu, "Publish" and "Sign out"
```

## Assumptions

1. The Overview keeps its present order of parts (page title, My tasks beside the Assistant, then the section cards); only their look and the icons and labels change, so nothing the Overview does is added or removed. [auto]
2. Overdue, Due this week and In progress keep today's counting rules, including the Singapore day and the rule that a finished task is never counted. [human: intent §3]
3. The three status colours and the icon style come from the shared tokens and the status style added by the earlier slice "Shared type, button kinds and status styles", and this slice only applies them to My tasks; the contrast figures are checked there, and here only that My tasks uses them. [auto]
4. Publish keeps its present behaviour, its status text and its failure message; only its place and fill change, and the other top bar controls become the quieter button kinds from the earlier slice. [auto]
5. Sign out moves into the menu on every screen width, so the top bar holds only the title area, Publish, its status and the theme control. [auto]
6. The empty My tasks case (a group with no tasks) keeps today's wording and shows the group with its word, icon and a count of 0; only an unreadable list shows the "could not be loaded" message. [auto]
7. Two panel tabs open at once need no new rule, because the Overview works its figures out each time it opens and stores nothing. [auto]
8. The existing end-to-end specs that read the old Overview, top bar and menu markup are updated to the new layout while checking the same behaviour; none is deleted, skipped or loosened. [human: intent §4]
9. Sweep of the remaining edge-case categories. Boundaries: N/A — the owner types and stores nothing here; the only size case is the 375 pixel width, covered by the phone scenario, and a group with no tasks is settled by assumption 6. Invalid input: N/A — the top bar, menu and Overview take no typed input. Duplicates: N/A — nothing is created or saved on these screens, and pressing Publish twice keeps today's behaviour (assumption 4). Navigation: N/A beyond the menu scenario — choosing a section opens it as before, and the keyboard and touch reach of the menu, Publish and Sign out is part of the phone scenario's reachability line. Offline and time: N/A — the Overview works its figures out each time it opens, a board left open past midnight keeps today's behaviour, and an unreadable list is covered by the "could not be loaded" scenario. [auto]

## Out of Scope

- The Tasks board look, the due labels on task cards and "Coming up soon" on Subscriptions (their own slices)
- Moving any create or edit form into a window
- Changing wording such as New, Add, Remove and Delete
- Any change to the sign-in card, the panel's font, the palette apart from the status colours, or the public site
- Any new section, setting, data or route, and any change to what the Assistant can do

## Deferred

None.
