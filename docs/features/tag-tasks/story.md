# Tag Tasks

```gherkin
Feature: Tag tasks
  As the site owner
  I want coloured tags that I create, rename, recolour, delete and put on tasks
  So that I can group my to-dos by theme

  Scenario: Owner creates a tag and puts it on a task
    Given the owner is signed in to the panel and no tags exist yet
    And the board has a task titled "Renew passport"
    When the owner opens "Renew passport", sees "No tags yet", creates a tag named "Admin" in the second colour and adds it to the task
    Then "Renew passport" should show the tag "Admin" in the second colour
    And after the owner reloads the page "Renew passport" should still show "Admin" in the second colour

  Scenario: Owner takes a tag off one task and keeps it on another
    Given the tag "Admin" is on the tasks "Renew passport" and "File taxes"
    When the owner removes "Admin" from "Renew passport"
    Then "Renew passport" should show no "Admin" tag
    And "File taxes" should still show "Admin"
    And "Admin" should still be in the tag list

  Scenario: Owner renames and recolours a tag
    Given the tag "Admin" is on the tasks "Renew passport" and "File taxes"
    When the owner renames "Admin" to "Paperwork" and chooses the fifth colour
    Then both tasks should show "Paperwork" in the fifth colour
    And no task should show "Admin"
    And after the owner reloads the page both tasks should still show "Paperwork" in the fifth colour

  Scenario: Owner deletes a tag and it leaves every task
    Given the tag "Paperwork" is on the tasks "Renew passport" and "File taxes"
    When the owner chooses to delete "Paperwork" and confirms
    Then "Paperwork" should be gone from the tag list
    And neither task should show "Paperwork"
    And both tasks should still be on the board with their other details unchanged

  Scenario Outline: Owner enters a tag name that is refused
    Given the tag "Admin" exists
    When the owner tries to save a tag named "<name>"
    Then the owner should see "<message>"
    And no tag should be added or changed
    And the name the owner typed should still be in the field

    Examples:
      | name                                       | message                          |
      |                                            | A tag needs a name               |
      | admin                                      | A tag with that name already exists |
      | A name that is much longer than allowed ok | A tag name can be at most 30 characters |

  Scenario: A tag save fails and the owner keeps what they typed
    Given the owner is creating a tag named "Errands" in the third colour
    And the save will fail
    When the owner saves the tag
    Then the owner should see that the tag could not be saved
    And the name "Errands" and the third colour should still be in the form
    And no tag named "Errands" should be in the tag list

  Scenario: A visitor cannot see or change tags
    Given a visitor who is not signed in, or a Google account that is not the owner's
    When they ask the site for the tags, or try to create, change, delete or put a tag on a task
    Then the site should refuse every request
    And no tag name or colour should be shown
    And no public page, feed or sitemap should mention any tag
```

## Assumptions

1. A tag has a name and one colour from a fixed set of eight; the colours are named by number in the story and styled from the panel's own colour tokens, light and dark. [auto]
2. A tag name is trimmed, one to 30 characters, and unique ignoring upper and lower case, so "admin" is refused while "Admin" exists. [auto]
3. Tags are managed in one place on the Tasks section, and the same tag list is used to add a tag to or remove it from a task. The owner can also create a tag while editing a task. [auto]
4. A task may carry any number of tags; there is no cap beyond what the panel lists. [auto]
5. Deleting a tag asks for confirmation and states how many tasks carry it; cancelling changes nothing. The tag is removed from every task in the same step, so a failed delete leaves both the tag and its tasks as they were. [auto]
6. Deleting a tag never deletes or alters a task except to drop that tag; renaming or recolouring never reorders or moves tasks. [auto]
7. A tag is shown by its name as well as its colour, so colour is never the only signal. [auto]
8. A failed save of a tag or of a task's tags keeps the owner's input and says so, and nothing is lost without a confirmed delete. [human: intent §5]
9. Tags are stored with the task data, are never sent to the search or answer services and never appear on a public page (intent §2.4, §5). [human: intent §5]
10. Tags are not part of Publish and have no saved versions. [human: intent §3]
11. Two browser tabs on the same board are not handled specially: the last save wins, and a tag deleted in one tab disappears from the other on its next load. [auto]
12. Add-tasks-to-board has no spec yet; this story assumes it provides a task detail where tags can be shown and edited, and a board card that can show a task's tags. [auto]
13. Every screen added here works at 375 px wide with no sideways scrolling, and a long tag name is cut with its full text still reachable. [human: intent §5]

14. Edge-case sweep, categories with no further scenario. Empty and zero state: covered by "No tags yet" in the first scenario. Boundaries: covered by the 30-character name rule and assumption 4 (no cap on tags per task). Invalid input: covered by the refused-name outline. Duplicates: covered by the case-insensitive name rule; putting a tag on a task that already has it changes nothing and shows it once. Persistence failure: covered by the failed-save scenario and assumption 8. Presentation: assumptions 7 and 13. Permissions: the visitor scenario. The three below are closed here. [auto]
    - State and lifecycle: N/A as a scenario. A tag deleted while a task's tag picker is open is dropped from the picker on its next load (assumption 11), and a save that names a tag that no longer exists is refused with the failed-save message, adding nothing. Deleting a task removes its tag links and leaves the tag in the list.
    - Navigation and interruption: N/A as a scenario. A tag form or tag change is saved only when the owner presses save; leaving the Tasks section, reloading or going back with it unsaved discards it silently, as the panel's other small forms do, and a saved change is never lost by leaving.
    - Offline and time: N/A as a scenario. A tag has no date, time or time zone, so no time rule applies; with no connection a save fails like any failed save (the failed-save scenario) and keeps what the owner typed.

## Out of Scope

- Filtering the board by tag (a later feature)
- Sharing, assigning or nesting tags
- Merging two tags into one
- Tags on columns, sprints or notes
- Showing which tasks use a tag from the notes or posts side

## Deferred

- Reordering tags in the list: tags show in the order they were created until someone asks for more
- Choosing a custom colour: the fixed set of eight keeps the panel's look consistent
