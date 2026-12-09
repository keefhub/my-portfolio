# Checklists On A Task

```gherkin
Feature: Keep a checklist on a task
  As the site owner
  I want a checklist on a task that shows how many steps are done
  So that I can track the small steps of a task without losing any of them

  Scenario: Owner adds checklist items to a task that has none
    Given the owner has opened the task "Renew passport" in the Tasks section
    And the task shows "No checklist items yet"
    When the owner adds the items "Book photo" and "Fill in form"
    Then the task should list "Book photo" and "Fill in form" in the order they were added
    And the checklist should show "0 of 2 done"

  Scenario: Owner ticks and unticks items and the count follows
    Given the task "Renew passport" has the items "Book photo" and "Fill in form"
    When the owner ticks "Book photo"
    Then the checklist should show "1 of 2 done"
    When the owner unticks "Book photo"
    Then the checklist should show "0 of 2 done"
    When the owner ticks "Fill in form" and reloads the page
    Then "Fill in form" should still be ticked and the checklist should show "1 of 2 done"

  Scenario: Owner edits the text of a checklist item
    Given the task "Renew passport" has the ticked item "Book photo"
    When the owner changes the item to "Book photo at the post office" and saves it
    Then the item should read "Book photo at the post office"
    And the item should still be ticked

  Scenario Outline: Owner enters checklist text that is not accepted
    Given the owner has opened the task "Renew passport" with one checklist item
    When the owner adds the item text "<text>"
    Then the owner should see "<message>"
    And the checklist should still hold one item

    Examples:
      | text                         | message                                         |
      | (nothing)                    | Write something for the item.                   |
      | (only spaces)                | Write something for the item.                   |
      | (more than 200 characters)   | An item can be at most 200 characters long.     |

  Scenario: Owner removes a checklist item after confirming
    Given the task "Renew passport" has the items "Book photo" and "Fill in form"
    When the owner chooses to remove "Book photo"
    Then the owner should be asked to confirm
    When the owner confirms
    Then the task should list only "Fill in form"
    And the checklist should show "0 of 1 done"

  Scenario: Owner's checklist change fails to save
    Given the task "Renew passport" has the item "Book photo"
    And the owner is typing the new item "Fill in form"
    When saving the new item fails
    Then the owner should see a message that the item was not saved
    And the text "Fill in form" should still be in the field
    And the checklist should still hold only "Book photo"

  Scenario: Deleting a task takes its checklist with it
    Given the task "Renew passport" has the items "Book photo" and "Fill in form"
    When the owner deletes the task "Renew passport" and confirms
    Then the task and both of its checklist items should be gone after a reload

  Scenario: Nobody but the owner can read or change checklist items
    Given the task "Renew passport" has the items "Book photo" and "Fill in form"
    When a request to read its checklist items is made without the owner's sign-in
    Then the request should be refused and no item text should be returned
    When a request to add, tick, edit or remove an item is made without the owner's sign-in
    Then the request should be refused
    And the items "Book photo" and "Fill in form" should be unchanged when the owner next opens the task
```

## Assumptions

1. The checklist sits in the task's detail view, below the fields the earlier task slice added, and the task card on the board shows the same "x of y done" line when the task has at least one item. [auto]
2. Items keep the order they were added in; reordering items is not offered. [auto]
3. An item is one line of plain text, trimmed of leading and trailing spaces, at most 200 characters; the same text may appear twice, because two steps can share a name. [auto]
4. A task holds at most 100 items; the 101st is refused with "A task can hold at most 100 checklist items." This is a one-owner limit that keeps the detail view usable at 375 px. [auto]
5. Removing an item asks for confirmation, in the same words and way as deleting a task; choosing cancel leaves the item and the count unchanged. This follows the rule that nothing of a task is lost without a confirmed delete. [human: intent §5]
6. Each tick, untick, edit, add and remove is saved at once, and a failed one keeps what the owner typed or the tick as it was before, and says so. [human: intent §5]
7. Adding twice by a double tap on the add control makes one item, because the control is disabled while the first save is in flight. [auto]
8. A checklist item never leaves the site in this slice; sending checklist text to Ask is settled by the later Ask slice. [human: intent §5]
9. The done count and the list update without a page reload, and the count is announced to screen readers when it changes. [auto]
10. The earlier task slices already provide the task's detail view, the confirm-before-delete dialog and the deletion of a task. This slice adds the checklist to that deletion. [auto]
11. Edge-case sweep, the categories not covered by a scenario above. [auto]
    - Empty and zero: covered by the first scenario ("No checklist items yet", then "0 of 2 done"); a task with no items shows no count line on the board.
    - Boundaries: covered by assumptions 3 and 4 (200 characters, 100 items).
    - Invalid input: covered by the outline; an item that is only spaces is refused like an empty one.
    - Duplicates: covered by assumptions 3 and 7.
    - State: a task in the done column keeps an editable checklist, and ticking items never moves the task between columns. The task being deleted in another tab is the last-save-wins case under Out of Scope.
    - Navigation: N/A as a leave warning, because every change is saved at once (assumption 6); text typed into the add field and not yet added is dropped when the owner leaves the task, and a reload shows the saved items and ticks only.
    - Offline and time: an offline owner meets the same message and kept text as the failed-save scenario; N/A for dates, because an item carries no date or time of its own.
    - Presentation: the checklist, its count and the confirm dialog fit at 375 px with no sideways scroll and read in both themes, styled with the existing tokens.
    - Permissions: covered by the owner-only scenario.

## Out of Scope

- Reordering checklist items, nesting them or giving an item its own due date
- Copying a checklist onto a repeated task (settled in the recurring-task slice, which unticks the items)
- Showing checklist text in search results, Ask or the Overview
- Two browser tabs editing the same checklist at once: the last save wins
- Checklist templates and "tick all" or "clear ticked" actions

## Deferred

- Checklist text in Ask answers: deferred to the Ask-from-tasks slice, which owns what leaves the site
- Filtering the board by checklist progress: not asked for in the intent
