# Delete A Task After Confirming

```gherkin
Feature: Delete a task after confirming
  As the site owner
  I want to delete a task after a confirmation
  So that finished or mistaken tasks go for good and nothing is removed by accident

  Scenario: Owner confirms and the task is gone for good
    Given the owner is signed in and the board has a task "Renew passport" in the column "To do"
    When the owner chooses "Delete" on "Renew passport"
    Then the owner should see a confirmation asking whether to delete "Renew passport" permanently
    When the owner confirms
    Then "Renew passport" should no longer appear on the board
    And after the owner reloads the page "Renew passport" should still be gone

  Scenario: Owner cancels and nothing changes
    Given the board has a task "Renew passport" in the column "To do"
    And the owner has chosen "Delete" on "Renew passport"
    When the owner cancels the confirmation
    Then "Renew passport" should still appear in "To do" with every field unchanged
    And after the owner reloads the page "Renew passport" should still be there

  Scenario: Deleting a task leaves the other tasks in place
    Given the column "To do" holds "Renew passport", "Book dentist" and "Pay rent" in that order
    When the owner deletes "Book dentist" and confirms
    Then "To do" should show "Renew passport" then "Pay rent"
    And the other columns should be unchanged

  Scenario: Owner deletes the last task in a column
    Given the column "Done" holds only the task "Old errand"
    When the owner deletes "Old errand" and confirms
    Then the owner should see "Done" with no tasks
    And the owner should be able to remove the column "Done"

  Scenario: Delete fails and the task stays
    Given the board has a task "Renew passport"
    And the connection to the server is lost
    When the owner deletes "Renew passport" and confirms
    Then the owner should see a message that the task could not be deleted
    And "Renew passport" should still appear on the board
    And the owner should be able to try again

  Scenario: Owner confirms twice quickly
    Given the board has a task "Renew passport"
    When the owner confirms the deletion twice in quick succession
    Then "Renew passport" should be gone
    And the owner should not see an error
    And no other task should be deleted

  Scenario: A task deleted in another tab does not break the first tab
    Given the owner has the board open in two tabs, both showing "Renew passport"
    And the owner has deleted "Renew passport" in the first tab
    When the owner deletes "Renew passport" in the second tab and confirms
    Then "Renew passport" should disappear from the second tab
    And the owner should not see an error

  Scenario: Reloading with the confirmation open deletes nothing
    Given the owner has chosen "Delete" on "Renew passport" and the confirmation is showing
    When the owner reloads the page or goes back and returns to the board
    Then the confirmation should be gone
    And "Renew passport" should still appear on the board

  Scenario: A visitor cannot delete a task
    Given a visitor, or a signed-in Google account that is not the owner's
    When they send a request to delete a task without the owner's sign-in
    Then the request should be refused
    And the task should still exist for the owner
```

## Assumptions

1. The confirmation names the task by its title and says the deletion is permanent; the first focus is on the cancel choice, so a stray key press does not delete. [auto]
2. A delete removes the task only. Everything that later slices attach to a task (checklist items, notes, time entries, links) is removed with it, and each of those slices carries its own scenario for that. This slice proves it for the task fields that exist now. [auto]
3. Deleting asks for confirmation every time, including a task with no description and a task already in the done column. [auto]
4. There is no undo and no bin: the delete is permanent, as the intent states. [human: intent §2.4]
5. Deleting a task that is already gone (a second confirm, or a second tab) counts as success from the owner's point of view and shows no error. [auto]
6. After a delete the remaining tasks in the column keep their order and nothing else on the board moves. [auto]
7. Deleting a task never removes its column or any tag, because those are not part of the task. [auto]
8. A failed delete keeps the task on the board and keeps the confirmation usable for a retry; no task disappears from the screen before the server has removed it. [auto]
9. Cancelling by the cancel choice, the Escape key or a click outside the confirmation all count as cancelling. [auto]
10. The delete choice and its confirmation are reachable by keyboard and fit a 375 px screen in the light and dark themes, with no sideways scrolling. [human: intent §5]
11. The owner-only refusal covers a request sent without the panel, and the owner check runs before anything is read or removed. [human: intent §5]
12. Edge-case sweep, categories with no further scenario: [auto]
    - Boundaries: N/A — a delete has no typed value or size limit; the only boundary, the last task in a column, has its own scenario.
    - Invalid input: N/A — the owner types nothing; a request naming a task id that is malformed or unknown is refused or treated as already gone (assumption 5) and removes no other task.
    - Navigation: covered by the scenario "Reloading with the confirmation open deletes nothing"; nothing is deleted until the owner confirms.
    - Offline and time: the lost-connection case has its own scenario; N/A for time — a delete has no date, no expiry and no time-dependent behaviour.
    - Duplicates: covered by "Owner confirms twice quickly" and the two-tabs scenario; two tasks with the same title are told apart by identity, so deleting one never removes the other.

## Out of Scope

- Deleting several tasks at once
- Undo, a bin or restoring a deleted task
- Version history of tasks (not asked for)
- Deleting a column, a tag or a sprint (their own slices)
- Notifying another person (the board has one user)

## Deferred

- Proof that checklist items, notes, time entries and links are removed with the task: deferred to the slices that add them, because those do not exist yet
