# CMS Entry History

```gherkin
Feature: Open an entry's history and restore an earlier save
  As the site owner
  I want to see the last saves of an entry or post and bring one back
  So that I can undo a change, including one that autosave kept, without losing earlier work

  Scenario: Owner opens the history of an entry and sees its saves, newest first
    Given the owner is signed in and has saved the Experience entry "Senior Engineer" 3 times
    When the owner opens "History" in that entry's editor
    Then the owner should see 3 saves, each with the date and time it was saved in UTC
    And the newest save should be listed first and marked as the current one

  Scenario: Owner restores an earlier save of a blog post
    Given the owner has saved the post "Hello World" with the title "Hello" and then with the title "Hello again"
    When the owner chooses "Restore" on the save titled "Hello" and confirms
    Then the post "Hello World" should show the title "Hello" as its saved content
    And the post should show "Saved"
    And the public page for "Hello World" and "/rss.xml" should be unchanged until the owner presses "Publish"

  Scenario: The 21st save pushes the oldest save out of the history
    Given the owner has saved the project "Portfolio" 20 times and the history lists 20 saves
    When the owner saves the project "Portfolio" once more with a changed title
    Then the history should still list 20 saves
    And the oldest of the earlier saves should no longer be listed
    And the new save should be listed first

  Scenario: Saving without a change adds no save to the history
    Given the owner has opened the certification "AWS Cloud Practitioner" whose history lists 4 saves
    When the owner saves it again without changing anything
    Then the history should still list 4 saves

  Scenario: Owner is asked before a restore replaces edits that are not saved
    Given the owner has typed a new title in the post "Hello World" and the editor shows "Unsaved changes"
    When the owner chooses "Restore" on an earlier save
    Then the owner should be asked to confirm that the unsaved changes will be lost
    And if the owner cancels, the typed title should still be in the editor and nothing should be restored

  Scenario: An entry that has never been saved since history began shows an empty history
    Given the owner opens an existing entry that has not been saved since history was added
    When the owner opens "History"
    Then the owner should see "No earlier saves yet"
    And no "Restore" action should be offered

  Scenario: History that cannot be loaded says so instead of looking empty
    Given the database cannot be reached
    When the owner opens "History" for an entry
    Then the owner should see "The history could not be loaded."
    And the owner should not see "No earlier saves yet"

  Scenario: Owner opens an entry's history on a phone
    Given the owner is signed in on a screen 375 pixels wide and the Experience entry "Senior Engineer" has 3 saves
    When the owner opens "History" in that entry's editor
    Then the owner should see the 3 saves listed with their dates and times
    And the page should not scroll sideways
    And "Restore" should be reachable on each earlier save

  Scenario: Nobody but the owner can see or restore an entry's history
    Given a visitor is signed out, or signed in with a Google account that is not the owner's
    When they ask for the history of an entry, or try to restore a save, without the panel
    Then they should be refused
    And no title, text or date of any saved version should be shown to them
```

## Assumptions

1. History covers entries in Experience, Projects, Certifications and Tech stack, and blog posts. The profile has its own slice (`cms-profile-history`). [auto]
2. A save is recorded for every successful save, manual or autosave, in the same step as the save. An autosave and a manual Save with identical content add one version, not two. [auto]
3. A save whose content equals the latest version adds no version. [auto]
4. At most 20 versions are kept per entry or post; the 21st removes the oldest. [human: intent §2.4, §5]
5. Restoring a version makes its content the current saved content and records a new version; it does not publish. The not-live count and the kept public copy change only as any save does, and the public pages, `/rss.xml` and `/sitemap.xml` change only when the owner presses Publish. [human: intent §2.4, §5]
6. A restored post brings back everything saved with that version, including Draft or Published status, but never its address (slug), which stays fixed after the first save. A draft stays out of every public page and feed, also after Publish. [auto]
7. A restore asks for confirmation only because it replaces content; nothing is deleted by a restore, and the previous current content stays in history as a version. When the editor shows unsaved changes, the confirmation says they will be lost. [auto]
8. Each version shows the date and time of its save in UTC, newest first, with the current content marked; it does not show a difference between versions. [auto]
9. Deleting an entry or post also deletes its history, so a deleted item cannot be restored from history. The delete keeps its existing confirmation. [auto]
10. Concurrency: the last save wins; there is no conflict screen. [human: intent §8]
11. A version of an entry saved before this feature exists is not created retroactively. History starts empty and fills from the first save after the feature is live. [auto]
12. The history panel works at 375 pixels wide with no sideways scrolling, and uses only the tokens in `globals.css` in the light and the dark theme. [human: intent §5]
13. A restore that fails to save shows an error, keeps the current content as it was, and adds no version. [auto]
14. Edge-case sweep. Empty and zero state: covered by the "No earlier saves yet" scenario. Boundaries: covered by the 21st-save scenario (20 kept) and the unchanged-save scenario. Invalid input: N/A, history takes no typed input; a restore only offers saves the system recorded, and a request for an unknown save is refused without changing anything. Duplicates: covered by assumptions 2 and 3 (autosave and Save with identical content add one version). Lifecycle: covered by assumption 9 (a deleted entry's history goes with it) and assumption 6 (slug fixed). Persistence failure: covered by the history-could-not-be-loaded scenario and assumption 13. Navigation and interruption: covered by the unsaved-changes confirmation scenario. Offline and time: N/A beyond UTC display (assumption 8); a lost connection behaves as an unreachable database. Presentation: covered by the phone scenario and assumption 12. Multi-actor and permissions: covered by the owner-only scenario and assumption 10. [auto]

## Out of Scope

- History for the profile (`cms-profile-history`)
- Comparing two versions side by side or showing what changed
- Restoring a deleted entry or post
- Naming, pinning or deleting a single version
- Keeping more than 20 versions or a time limit on them
- Scheduled publishing or any change to what visitors see

## Deferred

- A difference view between a version and the current content, deferred until the owner asks for it; the 20-save list is enough to undo a change.
- Restoring a deleted item, deferred because a deleted item's history is dropped with it (Assumption 9).
