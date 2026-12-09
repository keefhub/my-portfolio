# Dated Notes On A Task

```gherkin
Feature: Keep dated notes on a task
  As the site owner
  I want to add, edit and delete dated notes on a task
  So that I keep what I learn while working on it, in the order it happened

  Scenario: Owner adds notes to a task that has none
    Given the owner has opened the task "Renew passport" in the Tasks section
    And the task shows "No notes yet"
    When the owner adds the note "Office closes at 5pm" on 8 December 2026
    And later adds the note "Bring the old passport" on 9 December 2026
    Then the task should list "Bring the old passport" above "Office closes at 5pm"
    And each note should show the date it was added, 9 Dec 2026 and 8 Dec 2026
    And after reloading the page the notes should be listed in the same order with the same dates

  Scenario: Two notes added on the same day keep the order they were added in
    Given the task "Renew passport" has the note "Office closes at 5pm" added today
    When the owner adds the note "Take two photos" today
    Then the task should list "Take two photos" above "Office closes at 5pm"

  Scenario: Owner edits a note
    Given the task "Renew passport" has the note "Office closes at 5pm" dated 8 Dec 2026
    When the owner changes the note to "Office closes at 4pm on Fridays" and saves it
    Then the note should read "Office closes at 4pm on Fridays"
    And it should still show the date 8 Dec 2026
    And it should show that it was edited
    And it should keep its place in the list

  Scenario Outline: Owner enters note text that is not accepted
    Given the owner has opened the task "Renew passport" with one note
    When the owner adds the note text "<text>"
    Then the owner should see "<message>"
    And the task should still hold one note
    And the field should still hold what the owner typed

    Examples:
      | text                         | message                                       |
      | (nothing)                    | Write something for the note.                 |
      | (only spaces)                | Write something for the note.                 |
      | (more than 5000 characters)  | A note can be at most 5000 characters long.   |

  Scenario: Owner deletes a note after confirming
    Given the task "Renew passport" has the notes "Bring the old passport" and "Office closes at 5pm"
    When the owner chooses to delete "Bring the old passport"
    Then the owner should be asked to confirm
    When the owner cancels
    Then the task should still list both notes
    When the owner chooses to delete "Bring the old passport" again and confirms
    Then the task should list only "Office closes at 5pm"

  Scenario: Owner's note fails to save
    Given the task "Renew passport" has the note "Office closes at 5pm"
    And the owner is typing the new note "Bring the old passport"
    When saving the note fails
    Then the owner should see a message that the note was not saved
    And the text "Bring the old passport" should still be in the field
    And the task should still hold only "Office closes at 5pm"

  Scenario: A request without the owner's sign-in cannot touch notes
    Given the task "Renew passport" has the note "Office closes at 5pm"
    When a request without the owner's sign-in, or from a different signed-in account, tries to read, add, edit or delete a note on that task
    Then every one of those requests should be refused
    And the task should still hold only "Office closes at 5pm"
    And the note text should not appear in the refusal

  Scenario: Deleting a task takes its notes with it
    Given the task "Renew passport" has the notes "Bring the old passport" and "Office closes at 5pm"
    When the owner deletes the task "Renew passport" and confirms
    Then the task and both of its notes should be gone after a reload
```

## Assumptions

1. The notes sit in the task's detail view, below the checklist, newest first everywhere. A note shows its date, its text and, once changed, an "Edited" marker. The board card does not show notes. [auto]
2. A note's date is the day it was added, counted as a Singapore day and shown as a calendar date. The owner cannot change it. Notes added on the same day are ordered by the time they were added, newest first. [auto]
3. A note is plain text with line breaks kept, trimmed of leading and trailing spaces, with 1 to 5000 characters. The same text may be added twice. [auto]
4. A task holds at most 200 notes; the 201st is refused with "A task can hold at most 200 notes." This one-owner limit keeps the detail view usable at 375 px. [auto]
5. Editing a note keeps its date and its place in the list and adds the "Edited" marker. An edit that leaves the text unchanged adds no marker. [auto]
6. Deleting a note asks for confirmation, in the same words and way as deleting a task or a checklist item; cancel leaves everything unchanged. [human: intent §2.4, §5]
7. Each add, edit and delete is saved at once. A refused or failed one keeps what the owner typed, shows the message beside the field and stores nothing. A double tap on Add makes one note, because Add is off while saving. [human: intent §5]
8. Only the verified owner account may read, add, change or delete a note, and the server refuses every other request, including one sent without the panel. No note is on a public page, in Publish or in the "not live" list. [human: intent §5]
9. A note never leaves the site in this slice; sending note text to Ask is settled by the later Ask slice. [human: intent §5]
10. The earlier task slices provide the detail view, the confirm dialog and the deletion of a task; this slice adds the notes to that deletion. A repeated copy of a routine task carries no notes, which the recurring-task slice settles. [human: intent §2.4]
11. Categories with no further scenario. Boundaries: the text limits are in the outline and assumption 4. Duplicates: same text allowed (assumption 3). State conflicts: a note in a task that another tab already deleted is refused like any failed save. Navigation: a refresh with unsaved text loses it, as the panel's other forms do. Offline and time: a note's date is read once when it is added and never changes. Presentation: long text wraps and long unbroken words break inside the card at 375 px, and the form is checked in the light and the dark theme at 1280 px and 375 px using only the panel's tokens. Two tabs: the last save wins, which is enough for one person. [auto]

## Out of Scope

- Formatting in notes (Markdown, links, images) and attaching files
- Choosing or changing a note's date by hand
- Reordering notes, pinning a note or an oldest-first switch
- Searching, filtering or showing notes on the board card, the Overview or a reminder
- Version history of a note

## Deferred

- Note text in Ask answers: deferred to the Ask-from-tasks slice, which owns what leaves the site
- Leaving notes off a repeated copy of a routine task: deferred to the recurring-task slice
