# Autosave Of Existing Entries

```gherkin
Feature: An existing entry saves itself after the owner stops typing
  As the site owner
  I want edits to an existing entry, post or the profile to save without pressing Save
  So that short editing sessions on a phone never lose work

  Scenario: Owner stops typing in an existing entry and it saves itself
    Given the owner has opened the Projects entry "Alpha" for editing
    When the owner changes its title to "Alpha 2" and stops typing for a few seconds
    Then the owner should see "Saved" in the editor
    And the owner should see "Alpha 2" in the Projects list
    And the owner should not have chosen "Save"

  Scenario: Owner stops typing in the profile and it saves itself
    Given the owner has opened the Profile section
    When the owner changes the headline to "Software engineer" and stops typing for a few seconds
    Then the owner should see "Saved" in the editor
    When the owner reloads the page
    Then the headline field should show "Software engineer"

  Scenario: A draft post stays a draft when it saves itself
    Given the owner has opened the draft Posts entry "Hello world"
    When the owner changes its title to "Hello again" and stops typing for a few seconds
    Then the owner should see "Saved" in the editor
    And the post should still be shown as "Draft"
    And a visitor should not see "Hello again" on the public blog

  Scenario: An edit that fails a check is not saved and shows its message
    Given the owner has opened the Projects entry "Alpha" for editing
    When the owner clears the title and stops typing for a few seconds
    Then the owner should see the message that the title is required
    And the owner should see "Unsaved changes" in the editor
    And the Projects list should still show "Alpha"

  Scenario: A new entry is created only when the owner first chooses Save
    Given the owner has started a new Projects entry and typed the title "Beta"
    When the owner waits for a few seconds
    Then the owner should see "Unsaved changes" in the editor
    And the Projects list should not show "Beta"
    When the owner chooses "Save"
    Then the Projects list should show "Beta"
    When the owner changes its title to "Beta 2" and stops typing for a few seconds
    Then the owner should see "Saved" in the editor
    And the owner should see "Beta 2" in the Projects list

  Scenario: Autosave fails because the database is unreachable
    Given the owner has opened the Projects entry "Alpha" for editing
    And the entry cannot be saved because the database is unreachable
    When the owner changes its title to "Alpha 2" and stops typing for a few seconds
    Then the owner should see the message that the entry could not be saved
    And the owner should see "Unsaved changes" in the editor
    And the title field should still show "Alpha 2"
    When the owner chooses "Certifications" in the menu
    Then the owner should be asked whether to leave and lose the unsaved changes

  Scenario: A saved edit does not reach the public site until Publish
    Given the owner has published the Projects entry "Alpha"
    And the owner has changed its title to "Alpha 2" and it has saved itself
    Then a visitor should still see "Alpha" in the public Projects section
    When the owner chooses "Publish"
    Then a visitor should see "Alpha 2" in the public Projects section
```

## Assumptions

1. Autosave waits two seconds after the last keystroke. Typing again within that time restarts the wait, so one save follows a burst of typing. [human: intent §2.4] [auto]
2. Autosave applies to the Profile and to an existing entry or post of Experience, Projects, Certifications, Tech stack and Posts. [human: intent §6]
3. An autosave runs the same checks as Save and stores the same content. An edit that fails a check is not stored, shows the same message as Save, and keeps the indicator at "Unsaved changes". [human: intent §6]
4. A new entry or post is created only by its first Save. The slug of a new post is fixed at that first Save, so autosave starts after it. [human: intent §2.4, §8]
5. Autosave never changes a post's Draft or Published status. A draft stays out of the public blog, `/rss.xml` and `/sitemap.xml`. [human: intent §5]
6. The public site changes only when the owner presses Publish. Autosave and Save both leave the kept public pages as they were. [human: intent §5]
7. Changing a field and changing it back before the wait ends leaves the content equal to the last saved content, so nothing is saved and the indicator reads "Saved". [auto]
8. When an autosave fails, the owner's edits stay in the form, the indicator reads "Unsaved changes", the leave check still applies, and the owner can press Save to try again. Autosave does not retry by itself until the owner types again. [auto]
9. If the owner presses Save while an autosave is running, one save is stored. The last save wins when two saves overlap or two tabs edit the same entry. [auto, human: intent §8]
10. If the owner leaves the editor during the two-second wait, the leave check applies as for any unsaved change. Nothing is saved by the act of leaving. [auto]
11. Edge-case sweep. Empty and zero state: N/A, autosave acts only on an entry that already exists. Boundaries: covered by the unchanged-after-reverting rule in assumption 7. Invalid input: covered by the failed-check scenario. Duplicates: covered by assumption 9; a post's slug cannot change after its first Save, so autosave cannot collide with another post. Lifecycle: an entry deleted in another tab is an out-of-scope conflict (one owner). Persistence failure: covered by the unreachable-database scenario, and browser storage is not used. Navigation: covered by the last step of that scenario and by assumption 10. Offline and time: N/A, autosave computes no date; a lost connection behaves as an unreachable database. Presentation: the indicator and messages follow the shell's 375 pixel and token rules, and status is text, not colour alone. Multi-actor: N/A beyond assumption 9, one owner. [auto]
12. The panel's earlier tests are updated only where autosave changes when a value is stored, and each keeps checking the same behaviour. [human: intent §4]

## Out of Scope

- The "Saved" and "Unsaved changes" indicator and the leave check themselves (the previous story, `cms-editor-save-state`)
- The saved versions of an entry and restoring one
- How many saved changes are not yet live
- Autosave of a new entry or post before its first Save
- A setting to change the two-second wait or turn autosave off
- Merging edits when two tabs change the same entry

## Deferred

- A conflict warning when another tab or device saved the same entry first, deferred because there is one owner and the last save wins
- Saving edits to a new, never-saved entry as a draft, deferred because a new post's address is fixed at its first Save
