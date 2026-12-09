# Link A Task To Notes And Posts

```gherkin
Feature: Link a task to study notes and posts
  As the site owner
  I want to link a task to my study notes and blog posts, drafts included, and open each from the task
  So that the source of the work is one click away

  Scenario: Owner links a task to a study note and a draft post and opens each
    Given the owner has the study note "Binary trees" and the draft post "Notes on caching"
    And the task "Write caching summary" shows "No links yet"
    When the owner links the task to "Binary trees" and to "Notes on caching"
    Then the task should list "Binary trees" marked as a note and "Notes on caching" marked as a post
    And after a reload both links should still be listed
    When the owner opens the link "Notes on caching"
    Then the panel should show the post "Notes on caching" in the Posts section
    When the owner goes back to the task and opens the link "Binary trees"
    Then the panel should show the note "Binary trees" in the Knowledge base section

  Scenario: Owner links the same note to a task a second time
    Given the task "Write caching summary" is already linked to the note "Binary trees"
    When the owner tries to link the task to "Binary trees" again
    Then the owner should see "This task is already linked to Binary trees."
    And the task should still list one link to "Binary trees"

  Scenario: Original of a link is deleted later
    Given the task "Write caching summary" is linked to the post "Notes on caching"
    When the owner deletes the post "Notes on caching" in the Posts section
    And the owner opens the task "Write caching summary"
    Then the link should read "Notes on caching" followed by "No longer available"
    And the link should still be on the task
    When the owner removes that link and confirms
    Then the task should show "No links yet"

  Scenario: Owner removes a link after confirming and the original stays
    Given the task "Write caching summary" is linked to the note "Binary trees"
    When the owner chooses to remove the link "Binary trees"
    Then the owner should be asked to confirm
    When the owner cancels
    Then the task should still list the link "Binary trees"
    When the owner chooses to remove the link again and confirms
    Then the task should show "No links yet"
    And the note "Binary trees" should still be in the Knowledge base

  Scenario: Owner's new link fails to save
    Given the owner is linking the task "Write caching summary" to the note "Binary trees"
    When saving the link fails
    Then the owner should see a message that the link was not saved
    And the choice "Binary trees" should still be selected in the picker
    And the task should still show "No links yet"

  Scenario: Deleting a task takes its links with it and leaves the originals
    Given the task "Write caching summary" is linked to the note "Binary trees" and the post "Notes on caching"
    When the owner deletes the task and confirms
    Then the task should be gone after a reload
    And the note "Binary trees" and the post "Notes on caching" should still exist

  Scenario: Owner opens the link picker with no notes and no posts
    Given the owner has no study notes and no blog posts
    When the owner chooses to add a link to the task "Write caching summary"
    Then the owner should see "You have no notes or posts to link yet."
    And no link should be added
  Scenario: A repeating task's next copy keeps the same links
    Given the task "Write caching summary" repeats weekly and is linked to the note "Binary trees" and the post "Notes on caching"
    When the owner finishes the task and the next copy appears
    Then the new copy should list "Binary trees" marked as a note and "Notes on caching" marked as a post
    And the finished task should still list both links

  Scenario: Nobody but the owner can read or change a task's links
    Given the task "Write caching summary" is linked to the note "Binary trees"
    When a request without the owner's sign-in asks for the task's links
    Then it should be refused and no link should be shown
    When a request without the owner's sign-in tries to add or remove a link
    Then it should be refused
    And the task should still list one link to "Binary trees"
```

## Assumptions

1. A task's links sit in its detail view, below the fields the earlier task slices added; the board card shows a short count such as "2 links" only when the task has at least one. [auto]
2. The picker lists the owner's study notes and all blog posts, drafts included, each marked "Note" or "Post" and searchable by title; picking one adds one link. [human: intent §2.4]
3. A link shows the original's current title, so a rename of the note or post shows on the link at the next load; the link follows the note's id and the post's address. If a post's address is changed, the link shows "No longer available". [auto]
4. Opening a link goes to the original inside the panel (the Posts section for a post, the Knowledge base section for a note); it never opens a public page, because a draft has none. [human: intent §2.4]
5. A task is linked at most once to the same note or post; the second attempt is refused with the message shown, and a note and a post that share a title are told apart by their mark. [auto]
6. A task holds at most 50 links; the 51st is refused with "A task can hold at most 50 links." This is a one-owner limit that keeps the detail view usable at 375 px. [auto]
7. When the original is gone the link stays and reads "No longer available" until the owner removes it; nothing is dropped silently. [human: intent §5]
8. Removing a link asks for confirmation in the same words and way as deleting a task; cancel changes nothing. Removing a link never changes the note or post. [human: intent §5]
9. Each add and remove is saved at once; a failed one keeps the owner's choice in the picker and says so. [human: intent §5]
10. Adding twice by a double tap on the add control makes one link, because the control is disabled while the first save is in flight. [auto]
11. A link holds only the kind and which note or post it points at. No link text, title or note content is sent to any outside service, and nothing of a link appears on a public page, feed or sitemap. [human: intent §5]
12. The earlier task slices provide the task's detail view, the confirm dialog and task deletion; this slice adds the links to that deletion. The study notes and the posts already exist as the panel's own sections. [auto]
13. The links list and picker work at 375 px wide with no sideways scrolling, long titles wrap, and both read correctly in the light and dark themes. [human: intent §5]
14. Edge-case sweep, categories without a further scenario: boundaries: the 50-link limit of assumption 6 refuses the 51st with its message and adds nothing; invalid input: N/A — the picker offers only existing notes and posts and the owner types nothing but a search, which matches or finds nothing; navigation: opening a link leaves the task, and coming back shows the same links, while an unsaved pick in the picker is dropped when the owner leaves and nothing half-saved remains [auto]; offline and time: a link saved while the connection is down fails as in the failed-save scenario and keeps the choice, and a link has no date or time so no day boundary applies [auto]; presentation: assumption 13; permissions: the owner-only scenario above.
15. A repeating task's next copy gets its own copies of the finished task's links, one for each note or post, including any that read "No longer available"; removing a link from one never changes the other. [human: intent §2.4]

## Out of Scope

- Links shown on a note or a post back to the tasks that link to it
- Linking a task to anything else: another task, an image, a web address, a course
- Reordering links or giving a link a label
- Two browser tabs changing the same task's links at once: the last save wins
- Showing linked titles in the Overview, filters or global search

## Deferred

- Linking a whole course at once: not asked for in the intent
- Sending linked titles to Ask: the Ask-from-tasks slice owns what leaves the site, and it sends only task text
