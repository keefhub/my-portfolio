# A Tasks Section With Columns

```gherkin
Feature: A Tasks section with columns
  As the site owner
  I want a Tasks section in the admin panel with a board of columns I can add, rename and remove
  So that I have a private place to organise my to-dos

  Scenario Outline: Owner opens Tasks for the first time and sees the starting columns
    Given the owner is signed in and has never opened Tasks
    And the owner opens the panel at <width> in the <theme> theme
    When the owner chooses "Tasks" in the menu
    Then the owner should see the columns "To do", "In progress" and "Done", in that order
    And the page should not scroll sideways
    And the columns should be readable against the <theme> theme

    Examples:
      | width  | theme |
      | 1280px | light |
      | 375px  | dark  |

  Scenario: Owner adds a column
    Given the owner is viewing the Tasks board with three columns
    When the owner chooses "Add column", types "Waiting" and saves
    Then the owner should see a fourth column "Waiting" after "Done"
    And after reloading the page the board should still show "Waiting" in the same place

  Scenario: Owner renames a column
    Given the Tasks board has a column "In progress"
    When the owner renames it to "Doing" and saves
    Then the owner should see the column "Doing" in the same place
    And no column named "In progress" should remain
    And after reloading the page the column should still be named "Doing"

  Scenario: Owner removes an empty column after confirming
    Given the Tasks board has an empty column "Waiting"
    When the owner chooses "Remove" on "Waiting"
    Then the owner should be asked to confirm
    And after the owner confirms, the column "Waiting" should be gone, also after a reload
    But if the owner cancels instead, the column "Waiting" should remain unchanged

  Scenario Outline: Owner's column name is refused
    Given the Tasks board has columns "To do", "In progress" and "Done"
    When the owner tries to add a column named <name>
    Then the owner should see "<message>"
    And no column should be added
    And the name field should still hold what the owner typed

    Examples:
      | name                          | message                                  |
      | "   "                         | A column needs a name.                   |
      | "to DO"                       | A column with this name already exists.  |
      | a name of 61 characters       | A column name can have at most 60 characters. |

  Scenario: A failed save keeps the owner's column and says so
    Given the owner is adding a column and has typed "Waiting"
    And the database cannot be reached
    When the owner saves
    Then the owner should see "The column could not be saved. Try again."
    And the name field should still hold "Waiting"
    And the existing columns should be unchanged

  Scenario: Nobody but the owner can see or change the board
    Given a visitor who is not signed in, and a user signed in with another Google account
    When either of them tries to read or change the columns of the Tasks board
    Then each request should be refused
    And no column name should be shown to them
    And no public page, feed or sitemap should contain a column name
```

## Assumptions

1. The first time the board is read with no column stored, it starts with "To do", "In progress" and "Done", in that order. An empty board is a dead start. [auto]
2. A new column goes at the end. Names are trimmed, are compared ignoring capital letters, must be unique and are 1 to 60 characters. [auto]
3. Removing a column asks the owner to confirm, even when it is empty, for the same reason a delete elsewhere in the panel does. [auto]
4. Removing a column that holds tasks is refused. That case first exists when tasks exist, so the later slice that adds tasks owns its scenario, and this story only removes empty columns. [auto]
5. The owner can remove every column. An empty board shows "No columns yet" and an "Add column" button. The starting columns are not added again after the owner has had a board, so the first-use rule of assumption 1 is stored as done. [auto]
6. Reordering columns, a colour for a column and a limit on how many tasks a column holds are not asked for; columns keep the order in which they were added. [auto]
7. A rename or add that fails keeps the input in the form, shows the failure message above and changes nothing stored. [human: intent §5]
8. Only the verified owner account may read or change columns, and the server refuses everyone else. [human: intent §2.4, §5]
9. Tasks is a new menu item in the panel, shown with the other sections in the side menu and the phone menu. It is loaded by the panel only, so public pages load no board code. [human: intent §5]
10. Categories with no further scenario. Empty and zero state: assumption 5. Boundaries: the 60-character limit in the outline; the largest board is a handful of columns for one person. Duplicates: the same-name row of the outline; a double tap on Save adds one column. State conflicts: no mode or retired state exists yet. Navigation: a deep link opens the Tasks section as any section does. Offline and time: nothing here depends on a clock. Two tabs: the last save wins, as for other panel lists, and this stays at one person. [auto]
11. The board is checked in the light and the dark theme at 1280 px and 375 px, using only the panel's own tokens. [human: intent §5]

## Out of Scope

- Tasks, their fields, and the refusal to remove a column that holds tasks (stories after this one)
- Which column means finished (a later story)
- Reordering columns by dragging
- Any other person, sharing or second account
- Tasks in the panel's global search, in Publish or on any public page

## Deferred

- Reordering and colouring columns, because the intent does not ask for them
- A "no columns" repair other than adding a column, because one person can add one in a click
