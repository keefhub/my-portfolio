# Keep Study Notes By Course

```gherkin
Feature: Keep study notes by course
  As the site owner, signed in to the admin panel
  I want to write my study notes, group them by course, and edit or delete them
  So that all my notes are in one private place that nobody else can see

  Scenario: Owner adds a note and sees it under its course
    Given the owner is signed in and has opened "Knowledge base"
    And the owner already has a note in the course "MATH201"
    When the owner chooses "Add note", enters the title "Week 1 - Big O", the course "COMP101" and the text "Big O describes how running time grows with input size.", and chooses "Save"
    Then the owner should see "Note saved"
    And the list of notes should show "Week 1 - Big O" under the course "COMP101", apart from the notes of "MATH201"
    And opening "Week 1 - Big O" should show the text exactly as the owner typed it

  Scenario: Owner edits a note and the old text is gone
    Given the owner has the note "Week 1 - Big O" in the course "COMP101" with the text "Big O describes how running time grows with input size."
    And the owner has the note "Limits" in the course "MATH201"
    When the owner opens "Week 1 - Big O", changes the text to "Big O gives an upper bound on growth.", and chooses "Save"
    Then the owner should see "Note saved"
    And opening "Week 1 - Big O" should show "Big O gives an upper bound on growth." and not "how running time grows"
    And the note "Limits" should still have its own text unchanged

  Scenario: Owner deletes the only note after confirming
    Given the owner has exactly one note, "Week 1 - Big O"
    And the owner has chosen "Delete" for it and is asked to confirm the delete of "Week 1 - Big O" with the words "This cannot be undone."
    When the owner chooses "Confirm delete"
    Then the owner should see "Note deleted"
    And the list should say "No notes yet."
    And after the owner reloads the page the note should still be gone

  Scenario Outline: Owner is told what to fix when a note is not valid
    Given the owner is adding a note with the title "Week 1 - Big O", the course "COMP101" and the text "Big O describes how running time grows with input size."
    When the owner replaces the <field> with <entry> and chooses "Save"
    Then the owner should see "<message>"
    And no note should be added to the list
    And everything else the owner typed should still be in the form

    Examples:
      | field  | entry                         | message                                          |
      | title  | nothing                       | Enter a title                                    |
      | title  | only spaces                   | Enter a title                                    |
      | title  | 201 characters                | Enter a title of 200 characters or fewer         |
      | course | nothing                       | Enter a course                                   |
      | course | 101 characters                | Enter a course of 100 characters or fewer        |
      | text   | nothing                       | Enter the note text                              |
      | text   | 100001 characters             | Enter note text of 100,000 characters or fewer   |

  Scenario Outline: Owner sees a plain message when the notes cannot be reached
    Given the notes cannot be reached
    When the owner <action>
    Then the owner should see "<message>"
    And <outcome>

    Examples:
      | action                  | message                                                                       | outcome                                                              |
      | opens "Knowledge base"  | The notes could not be loaded.                                                | the list should not say "No notes yet."                              |
      | saves a new note        | The note could not be saved. Try again, and check that you are signed in as the owner. | the title, course and text the owner typed should still be in the form |

  Scenario Outline: Nobody but the owner can read or change the notes
    Given the owner has saved a note whose text contains "violet-heron-42"
    When <visitor> tries to <action>
    Then the request should be refused
    And nothing returned should contain "violet-heron-42"
    And the owner's notes should be unchanged

    Examples:
      | visitor                                                   | action                  |
      | a visitor who is not signed in                            | read the notes          |
      | a visitor who is not signed in                            | add a note              |
      | a visitor who is not signed in                            | change a note           |
      | a visitor who is not signed in                            | delete a note           |
      | someone signed in with a Google account that is not the owner's | read the notes    |
      | someone signed in with a Google account that is not the owner's | add a note        |
      | someone signed in with a Google account that is not the owner's | change a note     |
      | someone signed in with a Google account that is not the owner's | delete a note     |

  Scenario Outline: A note never appears on a public page
    Given the owner has saved a note whose text contains "violet-heron-42"
    When a visitor opens the <page>
    Then the page should open as it did before the note was saved
    And the page should not contain "violet-heron-42"

    Examples:
      | page          |
      | home page     |
      | blog list     |
      | RSS feed      |
      | sitemap       |

  Scenario Outline: Owner reads and writes notes on a phone in both themes
    Given the screen is 375 pixels wide and the <theme> theme is on
    And the owner has a note whose title is a single 120-character word and whose text contains a single 300-character word
    When the owner opens "Knowledge base" and then opens that note
    Then the list and the note form should show their full text by wrapping it
    And the page should not scroll sideways
    And every label and button should be readable against its background

    Examples:
      | theme |
      | light |
      | dark  |
```

## Assumptions

1. A note has a title, a course and its text, and stays until the owner deletes it. A delete asks for confirmation and is permanent. [human: intent §2.4]
2. Notes come only from typing or pasting in the panel. No file, slide or photo import exists. [human: intent §3]
3. Only the owner, signed in with the Google account in the owner setting, can see or use any part of the notes. A request from anyone else is refused before anything is read or changed. [human: intent §5]
4. Every notes screen works at 375 pixels wide without sideways scrolling and reads correctly in both themes, using only the colour tokens of the site. [human: OVERVIEW §2 item 9; intent §5]
5. The panel gets one new menu section, "Knowledge base", that appears in the side menu and not on the phone bottom bar. This slice puts one area in it, the notes. Later slices add Ask and Study to the same section. [auto]
6. A course is a free-text label on each note. There is no separate course list or course screen. The list of courses is the set of courses the notes use. [auto]
7. Notes are grouped by course in the list. Courses are compared ignoring letter case and spaces around the name, so "comp101" and " COMP101 " are one course, shown with the spelling of its most recently saved note. Courses are listed alphabetically, and notes inside a course are listed newest saved first. A course with no notes left does not appear. [auto]
8. Limits: a title is at most 200 characters, a course at most 100, and the text at most 100,000. Spaces around a title or course are removed before saving and before counting. Text made only of spaces counts as empty. Text is otherwise kept exactly as typed. [auto]
9. The text is shown and edited as typed, Markdown symbols included. It is not rendered or previewed. [auto]
10. A new note and an edit are saved only when the owner chooses "Save". There is no autosave for notes, because a later slice sends each saved note to an outside service and a save on every pause would multiply that. An edit with unsaved changes shows "Unsaved changes", and leaving it asks "Leave without saving?". A refresh loses unsaved text. [auto]
11. Two notes may have the same title in the same course. Saving a new note never matches an existing note by title, so one note never replaces another. [auto]
12. Choosing "Cancel" on the delete question closes it and keeps the note. [auto]
13. Notes are not drafts or published items. Publish does not touch them, and they are not counted in the Overview, the not-live count or the top-bar search. [auto]
14. A failed read always shows "The notes could not be loaded." and never "No notes yet.", so a database problem is not mistaken for an empty list. A failed save keeps the form as it was. [auto]
15. If a note was deleted somewhere else (another tab) and the owner then saves an edit to it, the save shows the failure message and does not bring the note back. Two tabs that edit the same note are not warned: the last save wins. There is one owner, so a conflict check is not built. [auto]
16. Notes are stored in the site's existing database, in a new table made by a migration and also on first use, like the other content. Nothing here sends note text to any outside service. Searching and answers come in later slices. [auto]
17. The notes screen has no time zone or offline behaviour of its own. It shows no dates, and a failed request is handled as in assumption 14. [auto]

## Out of Scope

- Importing files, PDFs, slides or photos.
- Searching, asking questions, quizzes, flashcards and summaries. They come in later slices.
- Showing whether a note is searchable.
- Earlier versions of a note and restoring one.
- Counting questions.
- Rendering Markdown or previewing a note.
- Any public view of notes: no public page, feed, sitemap entry or shared link.
- Folders, tags, pinning, or arranging notes by hand.
- Moving or renaming a whole course at once. The owner changes the course on each note.

## Deferred

- Suggesting courses already in use while the owner types a course — deferred until the owner finds typing the course name by hand error-prone.
- Filtering or finding a note inside the list — deferred until the question search exists, which covers finding what was written.
- A warning when two tabs edit the same note — deferred because there is one owner.
- Exporting notes — deferred because nobody has asked for it.
