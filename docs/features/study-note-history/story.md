# Restore An Earlier Version Of A Note

```gherkin
Feature: Restore an earlier version of a note
  As the site owner studying from my notes
  I want to see the last saves of a note and restore one
  So that I can get back text I changed or removed by mistake

  Scenario: Owner restores an earlier save of a note
    Given the owner is signed in to the panel
    And the owner has a note titled "Binary trees" in the course "COMP2521"
    And the note was saved three times, as "Binary trees", "Binary trees and heaps" and "Trees, heaps and graphs"
    And the owner has another note titled "Sorting"
    When the owner opens the note, chooses "History", chooses "Restore" on the save titled "Binary trees" and chooses "Confirm restore"
    Then the owner should see "Save restored"
    And the note should show the title and the text of the save titled "Binary trees"
    And the note should be shown as searchable
    And the note "Sorting" should be unchanged

  Scenario: Owner sees only the last 20 saves of a note
    Given the owner has a note that was saved 22 times
    When the owner opens the note and chooses "History"
    Then the owner should see 20 saves
    And the newest save should be marked "Current"
    And the two oldest saves should not be listed

  Scenario: Owner opens the history of a note that has no recorded saves
    Given the owner has a note that was stored before saves were kept
    When the owner opens the note and chooses "History"
    Then the owner should see "No earlier saves yet"
    And the owner should not see a "Restore" button

  Scenario Outline: Owner reads the saves of a note on a phone
    Given the owner is using a screen 375 pixels wide in the <theme> theme
    And the owner has a note that was saved three times
    When the owner opens the note and chooses "History"
    Then each save should show its time, its title and a "Restore" button, except the newest, which shows "Current"
    And the page should not scroll sideways

    Examples:
      | theme |
      | light |
      | dark  |

  Scenario: Searching cannot be set up after a restore
    Given the owner has a note that was saved three times
    And the search service is not answering
    When the owner restores the first save and chooses "Confirm restore"
    Then the owner should see "Save restored"
    And the note should show the restored title and text
    And the note should be shown as not yet searchable

  Scenario Outline: Someone other than the owner asks for a note's saves
    Given the owner has a note that was saved three times
    And the person asking is <person>
    When the person asks for the saves of the note, or asks to restore one
    Then the request should be refused
    And no text of the note should be shown
    And the note should be unchanged

    Examples:
      | person                                                    |
      | signed out                                                |
      | signed in with a Google account that is not the owner's   |

  Scenario: Owner restores a save of a note that was deleted in another tab
    Given the owner has the history of a note open in one browser tab
    And the owner deleted the same note in a second tab
    When the owner chooses "Restore" on a save and chooses "Confirm restore" in the first tab
    Then the owner should see "The save could not be restored. Try again, and check that you are signed in as the owner."
    And the note should not appear in the list of notes
```

## Assumptions

1. The History control, its wording and its restore flow are the ones the Posts, Experience, Projects, Certifications, Tech stack and Profile sections already have: a "History" button on an existing note, a list of saves with the UTC time and the title of each, "Current" on the newest, "Restore" then "Confirm restore" or "Cancel restore", and "Save restored" afterwards. [auto]
2. A note's first save, every later save that changes the note's title, course or text, and every restore are each recorded as one save; saving a note without a change records nothing; creating a note records its first save. [auto]
3. Only the last 20 saves of each note are kept, counting a restore as a save; when a 21st is recorded the oldest is dropped, and recording a save for one note never drops a save of another. [human: intent §2.4]
4. A restore writes the chosen save's title, course and text back through the same save the Notes editor uses, so it records a new newest save and leaves the earlier saves in the list. It changes no other note, and a restored course label changes the list of courses only as an ordinary edit of the label would. [human: intent §5]
5. A restore is a save, so the note's old searchable pieces are removed and new ones are set up from the restored text, the same as after an ordinary edit. If that fails, the restored note is still saved and shown as not yet searchable, the old text is not used, and the owner can rebuild searching as for any note. [human: intent §5]
6. Only the restored note's text goes to DeepInfra, and only to set up searching, as after any save. Nothing else leaves the site, and no question or answer is involved. [human: intent §5]
7. The History control appears only on a note that already exists; a note that is still being created has none. Opening another note, leaving the editor or saving closes the history. [auto]
8. When the editor has unsaved changes, the confirmation says so ("Restore this save? Your unsaved changes will be lost."); "Cancel restore" closes the confirmation and changes nothing. A reload while a confirmation is open restores nothing. [auto]
9. Deleting a note also deletes its saves, so a deleted note cannot be restored and a note created later never inherits its saves. [auto]
10. Notes have no Draft or Published state and no Publish step, so a restore does not change the count of changes not yet live, the Overview or the public site. [auto]
11. A note saved only once lists that one save marked "Current", with no "Restore" button. [auto]
12. Times are shown in UTC, in the same form the other History lists use. [auto]
13. A failed load of the saves shows "The history could not be loaded."; a failed restore keeps the editor as it was and shows the failure notice in the last scenario. Neither retries by itself. [auto]
14. There is one owner, so two tabs or two people editing at once is not designed for beyond what the other sections do: the next save from either tab wins and no merge is attempted. [auto]
15. A note's title and course can be long: they wrap in the list of saves and never widen the page. [auto]
16. The restore needs a working server, so with no connection a restore fails with the notice above; the note and the editor stay as they were. [auto]
17. The notes list, the Notes editor with their save, and the not-yet-searchable status with its rebuild, come from the two earlier slices of this feature, whose specs do not exist yet; this story uses their names ("Knowledge base", "Notes", "searchable", "not yet searchable"). [auto]
18. The panel screens added here read correctly in the light and dark themes using only the colour tokens, and the public site, the blog, the feeds and the sitemap are untouched and never carry a note's text or saves. [human: intent §5]
19. Invalid and malformed input: N/A — History has no field the owner types into; the owner only chooses a save from the list, and what a restore writes back was already accepted when that save was made. [auto]
20. A double tap on "Confirm restore", or a second tap while the restore is still running, records one save and one restore, not two; once the restore finishes the confirmation is closed. Restoring again afterwards is a new, separate restore and records a new save. [auto]

## Out of Scope

- Comparing two saves side by side or showing what changed between them
- Restoring part of a note, or restoring a deleted note
- Naming, pinning or protecting a save so it is kept beyond 20
- History for questions and answers, which are never stored
- History for blog posts in the knowledge base; the Posts section keeps its own
- Exporting or downloading the saves of a note

## Deferred

- A trash that keeps deleted notes for a while, because the owner ruled that a delete is permanent
- A view of what changed between saves, until the owner finds restoring a whole save too blunt
