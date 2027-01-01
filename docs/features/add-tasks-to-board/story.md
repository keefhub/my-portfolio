# Add Tasks To The Board

```gherkin
Feature: Add and change a task with its main fields
  As the site owner
  I want to add a task with a title, a Markdown description, a priority and a due date
  And I want to change those fields on a task that already exists
  So that I can write down what I need to do, correct it later and find it on the board

  Scenario: Owner adds a task with every main field
    Given the owner is viewing the Tasks board with the columns "To do", "In progress" and "Done"
    When the owner chooses "Add task" in "To do"
    And types the title "Renew passport"
    And types the description "Book the **appointment** first"
    And chooses the priority "High"
    And chooses the due date 20 December 2026
    And saves
    Then the owner should see a task "Renew passport" at the bottom of "To do", marked "High" and due 20 Dec 2026
    And after reloading the page the task should still be there in "To do"
    And opening the task should show the title, the priority "High", the due date 20 Dec 2026 and the description with "appointment" in bold

  Scenario: Owner adds a task with only a title
    Given the owner is viewing the Tasks board
    When the owner adds a task with the title "Water the pothos" and nothing else
    Then the owner should see the task "Water the pothos" in the column it was added to
    And its priority should be "Medium"
    And it should show no due date and no description
    And after reloading the page the task should look the same

  Scenario: Owner changes the fields of an existing task
    Given the Tasks board holds the task "Renew passport" in "To do", marked "High", due 20 Dec 2026, with the description "Book the **appointment** first"
    When the owner opens the task
    And changes the title to "Renew passport and visa", the priority to "Urgent", the due date to 5 Jan 2027 and the description to "Bring the *old* passport"
    And saves
    Then the owner should see "Renew passport and visa" in the same place in "To do", marked "Urgent" and due 5 Jan 2027
    And after reloading the page opening the task should show the new title, priority, due date and the description with "old" in italics
    And no other task should have changed

  Scenario: Owner clears the due date and the description of a task
    Given the Tasks board holds the task "Renew passport" with a due date and a description
    When the owner opens the task, clears the due date and the description, and saves
    Then the task should show no due date and no description
    And after reloading the page the task should still show none

  Scenario Outline: Owner's task is refused when adding or changing
    Given the owner is viewing the Tasks board, which holds the task "Renew passport"
    When the owner tries to <action> a task with <input>
    Then the owner should see "<message>"
    And nothing should be stored, so no task is added and "Renew passport" keeps its earlier fields
    And the form should still hold everything the owner typed

    Examples:
      | action | input                               | message                                          |
      | add    | the title "   "                     | A task needs a title.                            |
      | change | the title cleared to "   "          | A task needs a title.                            |
      | add    | a title of 201 characters           | A task title can have at most 200 characters.    |
      | change | a title of 201 characters           | A task title can have at most 200 characters.    |
      | add    | a description of 10001 characters   | A description can have at most 10000 characters. |
      | change | a description of 10001 characters   | A description can have at most 10000 characters. |
      | add    | the due date typed as "31 Feb 2026" | Choose a real date for the due date.             |
      | change | the due date typed as "31 Feb 2026" | Choose a real date for the due date.             |

  Scenario Outline: A failed save keeps the owner's task and says so
    Given the owner is <action> a task and has filled in the title, description, priority and due date
    And the database cannot be reached
    When the owner saves
    Then the owner should see "The task could not be saved. Try again."
    And the form should still hold every field the owner filled in
    And the board should show no new task and no changed task

    Examples:
      | action                        |
      | adding                        |
      | changing |

  Scenario: Owner cannot remove a column that still holds tasks
    Given the Tasks board has a column "To do" holding the tasks "Renew passport" and "Water the pothos"
    When the owner chooses "Remove" on "To do" and confirms
    Then the owner should see "This column still holds tasks. Move them to another column first."
    And the column "To do" should remain with both tasks in the same order
    And after reloading the page the column and both tasks should still be there

  Scenario Outline: Owner adds a task on a phone and in the dark theme
    Given the owner opens the Tasks board at 375px in the <theme> theme
    When the owner adds a task with a title, a description, a priority and a due date, then opens it and changes the title
    Then every field of the form should be reachable and readable against the <theme> theme
    And the page should not scroll sideways
    And the task should appear in its column with the changed title

    Examples:
      | theme |
      | light |
      | dark  |

  Scenario: Nobody but the owner can see or add tasks
    Given a visitor who is not signed in, and a user signed in with another Google account
    When either of them tries to read, add or change a task
    Then each request should be refused
    And no task title or description should be shown to them
    And no public page, feed or sitemap should contain the title "Renew passport"
```

## Assumptions

1. A task has a title (required), a description (optional, Markdown), a priority and an optional due date. Tags, estimate, checklist, notes, time, sprint and links belong to later stories. The owner can change the title, description, priority and due date of an existing task by opening it; the same rules, limits and messages as when adding apply, and changing a task never moves it or changes its column or order. Later stories add their own fields to the same opened task. [auto]
2. The title is trimmed and has 1 to 200 characters. The description has at most 10000 characters. Two tasks may share a title, since a routine task can repeat by name. [auto]
3. Priority is one of Low, Medium, High and Urgent, and a task added without a choice is Medium. [auto]
4. The due date is a calendar date chosen with the panel's date picker, with no time of day. A past date is allowed, because the owner may write down something already late. [auto]
5. "Add task" sits in each column. A new task goes at the bottom of the column it was added in, and the order of the existing tasks does not change. With no column on the board there is no "Add task", and the empty-board message from the columns story still applies. [auto]
6. The description is shown as formatted Markdown when the task is opened, and as the typed text in the form. Raw HTML is shown as the panel's other Markdown shows it, because only the owner writes tasks. [auto]
7. A task is stored with the column it sits in. A column that holds at least one task cannot be removed, whether or not the owner confirms, and the message tells the owner what to do. An empty column is removed as before. [human: intent §2.4, §5]
8. A refused or failed save keeps everything the owner typed, shows the message in the form and stores nothing. [human: intent §5]
9. Only the verified owner account may read, add or change tasks, and the server refuses every other request, including one sent without the panel. No task is part of Publish or the "not live" list. [human: intent §2.4, §5]
10. The form is checked in the light and the dark theme at 1280 px and 375 px, using only the panel's own tokens. [human: intent §5]
11. Categories with no further scenario. Empty and zero state: a column with no task keeps the empty look from the columns story. Boundaries: the length limits in the outline, and the board is one person's list so the number of tasks is not capped. Duplicates: same titles are allowed (assumption 2), a change to a title another task already has is allowed, and a double tap on Save adds or changes one task once because Save is off while saving. State conflicts: a task in a column that another tab already removed is refused like any failed save, and a column holding a task cannot be removed, so a changed task always has its column. Navigation: a refresh with an unsaved form loses it, as the panel's other forms do. Offline and time: the due date is a plain date and no clock is read. Two tabs: the last save of a changed task wins, and this stays at one person. Changing a task to the values it already has is a normal save that changes nothing visible. [auto]

## Out of Scope

- Tags, checklists, dated notes, time, estimates, sprints and links on a task (later stories)
- Moving a task to another column or reordering it
- Deleting a task
- Showing a task as overdue, due today or finished
- A recurring task
- Filters, and tasks in the panel's global search or on the Overview
- Any other person, sharing or second account

## Deferred

- A time of day on a due date, because the intent counts days only
