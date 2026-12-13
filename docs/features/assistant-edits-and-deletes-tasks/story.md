# Assistant Edits And Deletes Tasks

```gherkin
Feature: Change or delete a named task from the Overview chat
  As the site owner
  I want to reword, re-date or re-tag a task, or delete it, by typing one sentence in the Overview chat
  So that routine task changes need no hunting through the board, and nothing changes until I approve what I was shown

  Scenario: Owner changes a named task's due date and tags and approves
    Given the owner is signed in and the Tasks board holds one task titled "Finish the SIT checks" due "2026-12-14" with the tag "infra"
    When the owner types "move Finish the SIT checks to 2026-12-18 and add the tag release" in the Overview chat
    Then the chat should show a proposed change to the task "Finish the SIT checks"
    And the proposal should show the due date as "2026-12-14" before and "2026-12-18" after
    And the proposal should show the tags as "infra" before and "infra, release" after
    And the proposal should show every field the instruction did not mention as unchanged
    And the task should still hold "2026-12-14" and the tag "infra" until the owner presses Approve
    When the owner presses Approve
    Then the Tasks board should show "Finish the SIT checks" due "2026-12-18" with the tags "infra" and "release"

  Scenario: Owner rejects a proposed change to a task
    Given the chat shows a proposed new due date for the task "Finish the SIT checks"
    When the owner presses Reject
    Then the task "Finish the SIT checks" should keep every field it had before the instruction
    And the chat should show that nothing was changed

  Scenario Outline: Instruction does not point at exactly one task
    Given the Tasks board holds <board>
    When the owner types "<instruction>" in the Overview chat
    Then the chat should say "<answer>"
    And the chat should show no proposed change
    And no task should change
    And no task should be created in its place

    Examples:
      | board                                                | instruction                          | answer                                                                    |
      | the tasks "Write SIT report" and "Review SIT report" | set the SIT report to high priority  | which task is meant, listing "Write SIT report" and "Review SIT report"   |
      | no task about "invoices"                             | change the invoices task to 5 points | no task matching "invoices" was found                                     |

  Scenario: Owner changes a task's description, checklist and sprint and approves
    Given the Tasks board holds a task "Plan the release" with an empty description, no checklist items and no sprint, and a sprint "Sprint 3" exists
    When the owner types "on Plan the release, describe it as a dry run first, add a checklist item Tag the build and put it in Sprint 3" in the Overview chat
    Then the proposal should show the description as empty before and "a dry run first" after
    And the proposal should show the checklist as empty before and "Tag the build" after
    And the proposal should show the sprint as none before and "Sprint 3" after
    When the owner presses Approve
    Then the opened task "Plan the release" should show that description, the unticked checklist item "Tag the build" and the sprint "Sprint 3"

  Scenario: Owner deletes a named task and confirms
    Given the Tasks board holds one task titled "Renew the domain" in the column "To do"
    When the owner types "delete the Renew the domain task" in the Overview chat
    Then the chat should show a proposed deletion naming the task "Renew the domain" with its due date, priority and column
    And the task "Renew the domain" should still be on the board
    When the owner confirms the deletion
    Then the task "Renew the domain" should no longer be on the Tasks board

  Scenario: Owner cancels a proposed deletion
    Given the chat shows a proposed deletion of the task "Renew the domain"
    When the owner cancels
    Then the task "Renew the domain" should still be on the Tasks board with every field unchanged
    And the chat should show that nothing was deleted

  Scenario: Task was changed in another tab before the owner approved the change
    Given the chat shows a proposed new due date for the task "Finish the SIT checks"
    And the owner has since changed that task's priority in another browser tab
    When the owner presses Approve
    Then the chat should say that the task changed since the proposal was made and nothing was saved
    And the task should keep the priority set in the other tab and its old due date

  Scenario: Task was removed from the board before the owner approved the change
    Given the chat shows a proposed change to the task "Finish the SIT checks"
    And the owner has since deleted that task in another browser tab
    When the owner presses Approve
    Then the chat should say that the task no longer exists and nothing was saved
    And no task should be created in its place
```

## Assumptions

1. The chat, the owner-only route, the proposal card with Approve and Reject, the plain failure message when the answer service is unavailable, the stand-in answer service and the rule that nothing outside the listed sections is changed all come from `assistant-adds-task`; this story adds only editing and deleting existing tasks. [auto]
2. A task is named by words from its title; a match is found by the assistant reading the board's tasks, and a title that matches exactly one task is taken as that task. [auto]
3. When the instruction matches zero or several tasks the assistant asks or says so and proposes nothing; it never picks one (decomposition Decision 7). [auto]
4. An edit proposal lists every task field with its old and new value, and fields the instruction does not mention are shown as unchanged and are saved with their current values. [auto]
5. A relative date such as "Friday" is turned into a full date in Singapore days before it is shown, and the card shows the full date. [auto]
6. A delete shows the named task with its due date, priority and column, and needs a separate confirm press; Approve on an edit never deletes. [human: intent §2.4]
7. A task is saved or removed through the existing owner-only task routes, so the existing validation applies unchanged; a delete removes the task for good together with its checklist items, notes and time, as the board's own delete does. [human: intent §5]
8. The owner moving a task to a column or marking it finished is not an instruction the assistant handles here; a finish date is set only by the board's done column, never by the assistant. [auto]
9. The chat is not stored; reloading the page clears the proposal, and nothing is saved by a reload. [auto]
10. The tasks the assistant reads to find the named task, and the instruction, go to Anthropic only, and the assistant never publishes. [human: intent §2.4]
11. A proposal is checked against the task as it is when Approve or the delete confirmation is pressed: if the task no longer exists, or any field differs from the "before" values the card showed, nothing is saved or deleted and the chat says so in plain words; the owner asks again for a fresh proposal. This matches the profile and other-lists stories (a change approved after the entry changed elsewhere is refused, not overwritten). [auto]
12. A proposal or answer that breaks the task rules (a title over its length limit, points outside 0 to 999) is never shown with an Approve button; the chat says plainly what was wrong. [auto]
13. Description, checklist items, sprint, links to notes and posts and the repeat choice are task fields like the others: the card shows each old and new, they are saved through the same existing task routes, and a checklist or link change is shown as the full list before and after. This replaces the earlier deferral of checklist items and sprint membership. [auto]
14. Taxonomy sweep. Empty and zero: an empty board gives the "no task found" answer; empty fields show as "empty" or "none". Boundaries: title, description, checklist item and points limits are the board's own (assumption 12). Invalid input: assumption 12. Duplicates: several matches are asked about, never guessed (assumption 3); a checklist item with the same text as one already there is allowed, as the board allows it. State conflicts: assumption 11 and the last two scenarios. Persistence failure and an unavailable answer service: `assistant-adds-task` settles the plain message and "nothing saved"; the same holds here. Navigation: assumption 9. Offline and time: relative dates become Singapore days (assumption 5); there is no offline mode. Presentation: the card is readable at 375 pixels wide like every panel screen, long lists wrap. Multi-actor: only the owner, checked before anything is read or sent, as `assistant-adds-task` builds. [auto]

## Out of Scope

- Creating tasks from the chat (covered by `assistant-adds-task`)
- Editing or deleting a column, a sprint itself, a tag's name or colour, a note or a time entry
- Changing several tasks in one instruction
- Undoing an approved edit or delete from the chat
- Publishing, and any change to the public site
- Any other section (certifications, the other lists, the profile, posts, study notes)

## Deferred

- Changing or deleting several tasks at once — deferred, needs a card that lists many changes and approves them together
